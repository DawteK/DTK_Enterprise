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
using System.Reflection;
using System.Security.Cryptography;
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
        const int MAX_BODY_BYTES = 8192;
        const int MAX_QUEUE = 64;

        HttpListener listener;
        Thread httpThread;
        volatile bool running;
        string bridgeToken;

        readonly object qlock = new object();
        readonly Queue<Job> jobs = new Queue<Job>();
        readonly List<string> journal = new List<string>();

        class Job
        {
            public string kind;     // state | funds | science | reputation
            public double delta;
            public string reason;
            public string result;   // JSON, rempli sur le thread principal
            public volatile bool cancelled;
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
                bridgeToken = LoadOrCreateToken();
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
            if (path == "") path = "/ping";

            string origin = req.Headers["Origin"];
            if (!string.IsNullOrEmpty(origin) &&
                !string.Equals(origin, "http://127.0.0.1:8900", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(origin, "http://localhost:8900", StringComparison.OrdinalIgnoreCase))
            {
                Reply(ctx, 403, "{\"error\":\"origine refusée\"}");
                return;
            }

            if (path != "/ping" && !Authorized(req.Headers["Authorization"]))
            {
                Reply(ctx, 401, "{\"error\":\"authentification requise\"}");
                return;
            }

            if (path == "/ping" || path == "/state")
            {
                if (req.HttpMethod != "GET")
                {
                    ctx.Response.Headers["Allow"] = "GET";
                    Reply(ctx, 405, "{\"error\":\"méthode non autorisée\"}");
                    return;
                }
                if (path == "/ping")
                {
                    Reply(ctx, 200, "{\"ok\":true,\"mod\":\"DTKEnterprise\",\"version\":\"" + VERSION + "\"}");
                    return;
                }
                Job stateJob = Enqueue("state", 0, null);
                if (stateJob == null) { Reply(ctx, 503, "{\"error\":\"serveur occupé\"}"); return; }
                if (!stateJob.done.WaitOne(3000))
                {
                    stateJob.cancelled = true;
                    Reply(ctx, 504, "{\"error\":\"timeout\"}");
                    return;
                }
                Reply(ctx, 200, stateJob.result ?? "{\"error\":\"réponse vide\"}");
                return;
            }

            if (path != "/funds" && path != "/science" && path != "/reputation")
            {
                Reply(ctx, 404, "{\"error\":\"endpoint inconnu\"}");
                return;
            }
            if (req.HttpMethod != "POST")
            {
                ctx.Response.Headers["Allow"] = "POST";
                Reply(ctx, 405, "{\"error\":\"méthode non autorisée\"}");
                return;
            }

            string body;
            try { body = ReadBody(req); }
            catch (InvalidDataException e)
            {
                Reply(ctx, 413, "{\"error\":\"" + Esc(e.Message) + "\"}");
                return;
            }
            double delta;
            if (!TryParseNumber(body, "delta", out delta))
            {
                Reply(ctx, 400, "{\"error\":\"delta numérique valide requis\"}");
                return;
            }

            Job j = Enqueue(path.Substring(1), delta, ParseString(body, "reason"));
            if (j == null) { Reply(ctx, 503, "{\"error\":\"serveur occupé\"}"); return; }
            if (!j.done.WaitOne(3000))
            {
                j.cancelled = true;
                Reply(ctx, 504, "{\"error\":\"timeout; action annulée si encore en attente\"}");
                return;
            }
            string response = j.result ?? "{\"error\":\"réponse vide\"}";
            Reply(ctx, response.Contains("\"ok\":true") ? 200 : 409, response);
        }

        string LoadOrCreateToken()
        {
            string directory = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            string tokenPath = Path.Combine(directory, "bridge.token");
            if (File.Exists(tokenPath))
            {
                string existing = File.ReadAllText(tokenPath, Encoding.UTF8).Trim();
                if (existing.Length != 64) throw new InvalidDataException("bridge.token invalide");
                return existing;
            }

            byte[] bytes = new byte[32];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider())
                rng.GetBytes(bytes);
            string generated = BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
            try
            {
                using (FileStream fs = new FileStream(tokenPath, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                using (StreamWriter writer = new StreamWriter(fs, new UTF8Encoding(false)))
                    writer.Write(generated);
                return generated;
            }
            catch (IOException)
            {
                if (!File.Exists(tokenPath)) throw;
                string existing = File.ReadAllText(tokenPath, Encoding.UTF8).Trim();
                if (existing.Length != 64) throw new InvalidDataException("bridge.token invalide");
                return existing;
            }
        }

        bool Authorized(string header)
        {
            if (string.IsNullOrEmpty(header) || !header.StartsWith("Bearer ", StringComparison.Ordinal))
                return false;
            string supplied = header.Substring(7).Trim();
            if (supplied.Length != bridgeToken.Length) return false;
            int diff = 0;
            for (int i = 0; i < bridgeToken.Length; i++)
                diff |= bridgeToken[i] ^ supplied[i];
            return diff == 0;
        }

        static string ReadBody(HttpListenerRequest req)
        {
            if (req.ContentLength64 > MAX_BODY_BYTES)
                throw new InvalidDataException("corps trop volumineux");
            using (MemoryStream ms = new MemoryStream())
            {
                byte[] buffer = new byte[1024];
                int total = 0, read;
                while ((read = req.InputStream.Read(buffer, 0, buffer.Length)) > 0)
                {
                    total += read;
                    if (total > MAX_BODY_BYTES)
                        throw new InvalidDataException("corps trop volumineux");
                    ms.Write(buffer, 0, read);
                }
                return req.ContentEncoding.GetString(ms.ToArray());
            }
        }

        static void Reply(HttpListenerContext ctx, int status, string response)
        {
            byte[] buf = Encoding.UTF8.GetBytes(response);
            ctx.Response.StatusCode = status;
            ctx.Response.ContentType = "application/json; charset=utf-8";
            ctx.Response.ContentLength64 = buf.Length;
            try { ctx.Response.OutputStream.Write(buf, 0, buf.Length); }
            catch { }
            finally { try { ctx.Response.OutputStream.Close(); } catch { } }
        }

        Job Enqueue(string kind, double delta, string reason)
        {
            lock (qlock)
            {
                if (!running || jobs.Count >= MAX_QUEUE) return null;
                Job j = new Job { kind = kind, delta = delta, reason = reason };
                jobs.Enqueue(j);
                return j;
            }
        }

        // SEUL endroit sûr pour toucher l'API KSP : le thread principal Unity.
        void Update()
        {
            while (true)
            {
                Job j = null;
                lock (qlock) { if (jobs.Count > 0) j = jobs.Dequeue(); }
                if (j == null) break;
                if (j.cancelled)
                {
                    j.result = "{\"error\":\"requête expirée avant exécution\"}";
                    j.done.Set();
                    continue;
                }
                try { j.result = Execute(j); }
                catch (Exception e) { j.result = "{\"error\":\"" + Esc(e.Message) + "\"}"; }
                finally { j.done.Set(); }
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
            sb.Append(",\"save_loaded\":true");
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
            Match m = Regex.Match(body ?? "", "\"" + key + "\"\\s*:\\s*(-?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?)");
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
            lock (qlock)
            {
                if (!running) return;
                running = false;
                while (jobs.Count > 0)
                {
                    Job j = jobs.Dequeue();
                    j.cancelled = true;
                    j.result = "{\"error\":\"serveur arrêté\"}";
                    j.done.Set();
                }
            }
            try { if (listener != null) listener.Stop(); } catch { }
            try { if (listener != null) listener.Close(); } catch { }
            try { if (httpThread != null && httpThread.IsAlive) httpThread.Join(1000); } catch { }
        }
    }
}
