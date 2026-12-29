/*
 * DTK Enterprise — mod natif KSP (v2, Phase 1+2 : lecture + ÉCRITURE encadrée).
 *
 * Ce que kRPC ne pouvait pas faire : ÉCRIRE dans l'économie du jeu. Ici, le mod ouvre un
 * petit serveur HTTP LOCAL (127.0.0.1:8900) que le pont/serveur DTK appelle pour :
 *   - lire l'état réel  (GET  /state)
 *   - créditer/débiter   (POST /funds       {"delta": 25000, "reason": "..."} )
 *   - ajouter de la science (POST /science  {"delta": 12} )
 *   - ajuster la réputation (POST /reputation {"delta": 3} )
 *
 * SÛRETÉ (volontairement strict) :
 *   - n'écoute QUE sur 127.0.0.1 (jamais exposé au réseau) ;
 *   - toute écriture à l'API KSP se fait sur le THREAD PRINCIPAL Unity (obligatoire) ;
 *   - fonds/réputation seulement en mode Carrière, science seulement si la R&D existe ;
 *   - chaque action est PLAFONNÉE (pas de montant délirant qui casse l'équilibre) ;
 *   - chaque action est journalisée (log KSP + journal interne renvoyé dans /state).
 *
 * Se compile contre les DLL de TON install KSP (voir mod/DTKEnterprise.csproj + README).
 */
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using UnityEngine;

namespace DTKEnterprise
{
    // once:true + DontDestroyOnLoad => le serveur vit pendant toute la session KSP, toutes scènes.
    [KSPAddon(KSPAddon.Startup.MainMenu, true)]
    public class DTKMod : MonoBehaviour
    {
        const string PREFIX = "http://127.0.0.1:8900/";
        const string VERSION = "0.3.1";

        // Plafonds par action (garde-fous d'équilibre). Ajustables plus tard via un .cfg.
        const double MAX_FUNDS = 1000000.0;
        const float MAX_SCIENCE = 1000f;
        const float MAX_REP = 100f;

        HttpListener listener;
        Thread httpThread;
        volatile bool running;
        static volatile bool sleeps; // KSP se met en pause dès que sa fenêtre n'est plus devant

        readonly object qlock = new object();
        readonly Queue<Job> jobs = new Queue<Job>();
        readonly List<string> journal = new List<string>();

        class Job
        {
            public string kind;     // state | funds | science | reputation
            public double delta;
            public string reason;
            public string save;     // dossier de la partie visée : on n'écrit dans aucune autre
            public string result;   // JSON, rempli sur le thread principal
            public int taken;       // 0 = en file, 1 = pris par le thread principal, 2 = abandonné
            public readonly ManualResetEvent done = new ManualResetEvent(false);
        }

        void Awake()
        {
            DontDestroyOnLoad(gameObject);
            StartServer();
        }

        void StartServer()
        {
            try
            {
                listener = new HttpListener();
                listener.Prefixes.Add(PREFIX);
                listener.Start();
                running = true;
                httpThread = new Thread(Loop) { IsBackground = true, Name = "DTK-HTTP" };
                httpThread.Start();
                Log("serveur local démarré sur " + PREFIX);
            }
            catch (Exception e)
            {
                Log("impossible de démarrer le serveur local : " + e.Message);
            }
        }

        void Loop()
        {
            while (running)
            {
                HttpListenerContext ctx = null;
                try { ctx = listener.GetContext(); }
                catch { if (!running) return; Thread.Sleep(200); continue; }
                try { Handle(ctx); }
                catch (Exception e) { Log("erreur requête : " + e.Message); }
            }
        }

        void Handle(HttpListenerContext ctx)
        {
            HttpListenerRequest req = ctx.Request;
            string path = (req.Url.AbsolutePath ?? "").TrimEnd('/');
            string body = "";
            if (req.HasEntityBody)
                using (var r = new StreamReader(req.InputStream, Encoding.UTF8)) body = r.ReadToEnd();

            string resp;
            // Un navigateur envoie toujours Origin sur un POST : aucun site web ne doit pouvoir écrire ici.
            if (!string.IsNullOrEmpty(req.Headers["Origin"]))
            {
                resp = "{\"error\":\"origine refusée\"}";
            }
            else if (path == "" || path == "/ping")
            {
                resp = "{\"ok\":true,\"mod\":\"DTKEnterprise\",\"version\":\"" + VERSION + "\"}";
            }
            else if (path == "/state")
            {
                Job j = Enqueue("state", 0, null, null);
                resp = Wait(j);
            }
            else if (path == "/funds" || path == "/science" || path == "/reputation")
            {
                Job j = Enqueue(path.Substring(1), ParseNumber(body, "delta"), ParseString(body, "reason"), ParseString(body, "save"));
                resp = Wait(j);
            }
            else
            {
                resp = "{\"error\":\"endpoint inconnu\"}";
            }

            byte[] buf = Encoding.UTF8.GetBytes(resp);
            ctx.Response.KeepAlive = false; // une connexion par demande : rien de périmé si KSP redémarre
            ctx.Response.ContentType = "application/json";
            ctx.Response.ContentLength64 = buf.Length;
            ctx.Response.OutputStream.Write(buf, 0, buf.Length);
            ctx.Response.OutputStream.Close();
        }

        // Si KSP est figé (chargement), on ABANDONNE la demande : elle ne doit pas s'appliquer
        // plus tard, alors que le directeur a déjà lu « échec » et peut-être recommencé.
        static string Wait(Job j)
        {
            if (!j.done.WaitOne(3000))
            {
                if (Interlocked.CompareExchange(ref j.taken, 2, 0) == 0)
                    return "{\"error\":\"timeout\",\"cancelled\":true" + (sleeps ? ",\"sleeps\":true}" : "}");
                if (!j.done.WaitOne(1000)) return "{\"error\":\"timeout\"}";
            }
            return j.result ?? "{\"error\":\"vide\"}";
        }

        Job Enqueue(string kind, double delta, string reason, string save)
        {
            Job j = new Job { kind = kind, delta = delta, reason = reason, save = save };
            lock (qlock) jobs.Enqueue(j);
            return j;
        }

        // SEUL endroit sûr pour toucher l'API KSP : le thread principal Unity.
        void Update()
        {
            sleeps = !Application.runInBackground;
            while (true)
            {
                Job j = null;
                lock (qlock) { if (jobs.Count > 0) j = jobs.Dequeue(); }
                if (j == null) break;
                if (Interlocked.CompareExchange(ref j.taken, 1, 0) != 0) continue; // abandonnée entre-temps
                try { j.result = Execute(j); }
                catch (Exception e) { j.result = "{\"error\":\"" + Esc(e.Message) + "\"}"; }
                j.done.Set();
            }
        }

        string Execute(Job j)
        {
            Game game = HighLogic.CurrentGame;
            if (game == null) return "{\"error\":\"aucune partie chargée\"}";
            string mode = game.Mode.ToString();

            if (j.kind == "state") return StateJson(game, mode);

            // Vérifié ici, sur le thread du jeu : le joueur a pu changer de partie depuis la validation.
            if (!string.IsNullOrEmpty(j.save) && !string.Equals(j.save, HighLogic.SaveFolder, StringComparison.OrdinalIgnoreCase))
                return "{\"error\":\"une autre sauvegarde est ouverte dans KSP\"}";

            if (j.kind == "funds")
            {
                if (Funding.Instance == null) return "{\"error\":\"fonds indisponibles (pas en mode Carrière)\"}";
                double before = Funding.Instance.Funds;
                double d = Clamp(j.delta, -Math.Min(MAX_FUNDS, Math.Max(0, before)), MAX_FUNDS);
                Funding.Instance.AddFunds(d, TransactionReasons.None);
                d = Math.Round(Funding.Instance.Funds - before, 2); // effet réel, pas la demande
                Journal("funds " + Num(d) + Because(j.reason));
                return "{\"ok\":true,\"applied\":" + Num(d) + ",\"funds\":" + Num(Funding.Instance.Funds) + "}";
            }
            if (j.kind == "science")
            {
                if (ResearchAndDevelopment.Instance == null) return "{\"error\":\"science indisponible (pas de R&D)\"}";
                float before = ResearchAndDevelopment.Instance.Science;
                double d = Clamp(j.delta, -Math.Min(MAX_SCIENCE, Math.Max(0f, before)), MAX_SCIENCE);
                ResearchAndDevelopment.Instance.AddScience((float)d, TransactionReasons.None);
                d = Math.Round(ResearchAndDevelopment.Instance.Science - before, 2);
                Journal("science " + Num(d) + Because(j.reason));
                return "{\"ok\":true,\"applied\":" + Num(d) + ",\"science\":" + Num(ResearchAndDevelopment.Instance.Science) + "}";
            }
            if (j.kind == "reputation")
            {
                if (Reputation.Instance == null) return "{\"error\":\"réputation indisponible (pas en mode Carrière)\"}";
                float before = Reputation.Instance.reputation;
                double d = Clamp(j.delta, -MAX_REP, MAX_REP);
                Reputation.Instance.AddReputation((float)d, TransactionReasons.None);
                d = Math.Round(Reputation.Instance.reputation - before, 2); // KSP peut amortir les gains de réputation
                Journal("reputation " + Num(d) + Because(j.reason));
                return "{\"ok\":true,\"applied\":" + Num(d) + ",\"reputation\":" + Num(Reputation.Instance.reputation) + "}";
            }
            return "{\"error\":\"action inconnue\"}";
        }

        string StateJson(Game game, string mode)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append("{\"ok\":true,\"mod\":\"DTKEnterprise\",\"version\":\"").Append(VERSION).Append("\"");
            sb.Append(",\"scene\":\"").Append(HighLogic.LoadedScene).Append("\"");
            sb.Append(",\"mode\":\"").Append(mode).Append("\"");
            sb.Append(",\"save\":\"").Append(Esc(game.Title ?? "")).Append("\"");
            sb.Append(",\"folder\":\"").Append(Esc(HighLogic.SaveFolder ?? "")).Append("\"");
            if (Funding.Instance != null) sb.Append(",\"funds\":").Append(Num(Funding.Instance.Funds));
            if (ResearchAndDevelopment.Instance != null) sb.Append(",\"science\":").Append(Num(ResearchAndDevelopment.Instance.Science));
            if (Reputation.Instance != null) sb.Append(",\"reputation\":").Append(Num(Reputation.Instance.reputation));
            // Selon la scène (hangar, par exemple), KSP peut ne pas avoir de FlightGlobals et lever une
            // exception : ce compteur accessoire ne doit pas rendre fonds et écriture indisponibles.
            int vessels = 0;
            try { if (FlightGlobals.Vessels != null) vessels = FlightGlobals.Vessels.Count; } catch { }
            sb.Append(",\"vessels\":").Append(vessels);
            sb.Append("}");
            return sb.ToString();
        }

        void Journal(string s)
        {
            journal.Add(DateTime.Now.ToString("HH:mm:ss") + " " + s);
            if (journal.Count > 100) journal.RemoveAt(0);
            Log("action : " + s);
        }

        static string Because(string reason) { return string.IsNullOrEmpty(reason) ? "" : " (" + reason + ")"; }
        static double Clamp(double v, double a, double b) { return v < a ? a : (v > b ? b : v); }
        static string Num(double v) { return v.ToString(CultureInfo.InvariantCulture); }
        static void Log(string s) { Debug.Log("[DTKEnterprise] " + s); }
        static string Esc(string s) { return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\""); }

        static double ParseNumber(string body, string key)
        {
            Match m = Regex.Match(body ?? "", "\"" + key + "\"\\s*:\\s*(-?[0-9]+(?:\\.[0-9]+)?)");
            double d;
            if (m.Success && double.TryParse(m.Groups[1].Value, NumberStyles.Any, CultureInfo.InvariantCulture, out d)) return d;
            return 0;
        }
        static string ParseString(string body, string key)
        {
            Match m = Regex.Match(body ?? "", "\"" + key + "\"\\s*:\\s*\"([^\"]*)\"");
            return m.Success ? m.Groups[1].Value : null;
        }

        void OnDestroy() { Stop(); }
        void OnApplicationQuit() { Stop(); }
        void Stop()
        {
            running = false;
            try { if (listener != null) listener.Stop(); } catch { }
            try { if (listener != null) listener.Close(); } catch { }
        }
    }
}
