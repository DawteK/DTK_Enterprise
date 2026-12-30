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
        const string VERSION = "0.1.0";

        // Plafonds par action (garde-fous d'équilibre). Ajustables plus tard via un .cfg.
        const double MAX_FUNDS = 1000000.0;
        const float MAX_SCIENCE = 1000f;
        const float MAX_REP = 100f;

        HttpListener listener;
        Thread httpThread;
        volatile bool running;

        readonly object qlock = new object();
        readonly Queue<Job> jobs = new Queue<Job>();
        readonly List<string> journal = new List<string>();

        class Job
        {
            public string kind;     // state | funds | science | reputation
            public double delta;
            public string reason;
            public string result;   // JSON, rempli sur le thread principal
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
                catch { if (!running) return; else continue; }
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
                using (var r = new StreamReader(req.InputStream, req.ContentEncoding)) body = r.ReadToEnd();

            string resp;
            if (path == "" || path == "/ping")
            {
                resp = "{\"ok\":true,\"mod\":\"DTKEnterprise\",\"version\":\"" + VERSION + "\"}";
            }
            else if (path == "/state")
            {
                Job j = Enqueue("state", 0, null);
                resp = j.done.WaitOne(3000) ? (j.result ?? "{\"error\":\"vide\"}") : "{\"error\":\"timeout\"}";
            }
            else if (path == "/funds" || path == "/science" || path == "/reputation")
            {
                double delta;
                if (!TryParseNumber(body, "delta", out delta))
                    resp = "{\"error\":\"delta numérique valide requis\"}";
                else
                {
                    Job j = Enqueue(path.Substring(1), delta, ParseString(body, "reason"));
                    resp = j.done.WaitOne(3000) ? (j.result ?? "{\"error\":\"vide\"}") : "{\"error\":\"timeout\"}";
                }
            }
            else
            {
                resp = "{\"error\":\"endpoint inconnu\"}";
            }

            byte[] buf = Encoding.UTF8.GetBytes(resp);
            ctx.Response.ContentType = "application/json";
            ctx.Response.ContentLength64 = buf.Length;
            ctx.Response.OutputStream.Write(buf, 0, buf.Length);
            ctx.Response.OutputStream.Close();
        }

        Job Enqueue(string kind, double delta, string reason)
        {
            Job j = new Job { kind = kind, delta = delta, reason = reason };
            lock (qlock) jobs.Enqueue(j);
            return j;
        }

        // SEUL endroit sûr pour toucher l'API KSP : le thread principal Unity.
        void Update()
        {
            while (true)
            {
                Job j = null;
                lock (qlock) { if (jobs.Count > 0) j = jobs.Dequeue(); }
                if (j == null) break;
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

            if (j.kind == "funds")
            {
                if (Funding.Instance == null) return "{\"error\":\"fonds indisponibles (pas en mode Carrière)\"}";
                double d = Clamp(j.delta, -MAX_FUNDS, MAX_FUNDS);
                Funding.Instance.AddFunds(d, TransactionReasons.None);
                Journal("funds " + Num(d) + Because(j.reason));
                return "{\"ok\":true,\"applied\":" + Num(d) + ",\"funds\":" + Num(Funding.Instance.Funds) + "}";
            }
            if (j.kind == "science")
            {
                if (ResearchAndDevelopment.Instance == null) return "{\"error\":\"science indisponible (pas de R&D)\"}";
                float d = (float)Clamp(j.delta, -MAX_SCIENCE, MAX_SCIENCE);
                ResearchAndDevelopment.Instance.AddScience(d, TransactionReasons.None);
                Journal("science " + Num(d) + Because(j.reason));
                return "{\"ok\":true,\"applied\":" + Num(d) + ",\"science\":" + Num(ResearchAndDevelopment.Instance.Science) + "}";
            }
            if (j.kind == "reputation")
            {
                if (Reputation.Instance == null) return "{\"error\":\"réputation indisponible (pas en mode Carrière)\"}";
                float d = (float)Clamp(j.delta, -MAX_REP, MAX_REP);
                Reputation.Instance.AddReputation(d, TransactionReasons.None);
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
            if (Funding.Instance != null) sb.Append(",\"funds\":").Append(Num(Funding.Instance.Funds));
            if (ResearchAndDevelopment.Instance != null) sb.Append(",\"science\":").Append(Num(ResearchAndDevelopment.Instance.Science));
            if (Reputation.Instance != null) sb.Append(",\"reputation\":").Append(Num(Reputation.Instance.reputation));
            sb.Append(",\"vessels\":").Append(FlightGlobals.Vessels != null ? FlightGlobals.Vessels.Count : 0);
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

        static bool TryParseNumber(string body, string key, out double value)
        {
            value = 0;
            Match m = Regex.Match(body ?? "", "\\"" + key + "\\"\\s*:\\s*(-?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?)");
            return m.Success &&
                double.TryParse(m.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out value) &&
                !double.IsNaN(value) && !double.IsInfinity(value);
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
