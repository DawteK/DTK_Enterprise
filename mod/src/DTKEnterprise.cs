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
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using Contracts;
using KSP.Localization;
using KSP.UI.Screens;
using UnityEngine;

namespace DTKEnterprise
{
    // once:true + DontDestroyOnLoad => le serveur vit pendant toute la session KSP, toutes scènes.
    [KSPAddon(KSPAddon.Startup.MainMenu, true)]
    public class DTKMod : MonoBehaviour
    {
        const string PREFIX = "http://127.0.0.1:8900/";
        const string VERSION = "0.6.0";

        // Plafonds par action (garde-fous d'équilibre). Ajustables plus tard via un .cfg.
        const double MAX_FUNDS = 1000000.0;
        const float MAX_SCIENCE = 1000f;
        const float MAX_REP = 100f;
        const int MAX_BODY_BYTES = 8192;

        HttpListener listener;
        Thread httpThread;
        volatile bool running;
        string bridgeToken;
        static volatile bool sleeps; // KSP se met en pause dès que sa fenêtre n'est plus devant

        readonly object qlock = new object();
        readonly Queue<Job> jobs = new Queue<Job>();
        readonly List<string> journal = new List<string>();

        class Job
        {
            public string kind;     // state | vessel | funds | science | reputation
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
            try { RealNames(); } catch (Exception e) { Log("textes du jeu inchangés : " + e.Message); }
        }

        // Real Solar System renomme les astres, mais des textes du jeu gardent « Kerbin » et « Mun » écrits en
        // toutes lettres, dont ceux des contrats. On les corrige en mémoire : aucun fichier n'est modifié.
        static void RealNames()
        {
            if (!AssemblyLoader.loadedAssemblies.Any(a => a.name == "RealSolarSystem") && !Directory.Exists(Path.Combine(KSPUtil.ApplicationRootPath, "GameData/RealSolarSystem"))) return;
            bool fr = Localizer.CurrentLanguage == "fr-fr";
            if (!fr && Localizer.CurrentLanguage != "en-us") return;
            Dictionary<string, string> tags = Localizer.Tags;
            int n = 0;
            foreach (string key in tags.Keys.Where(k => k.StartsWith("#autoLOC")).ToList())
            {
                string old = tags[key];
                if (old == null || (old.IndexOf("Kerbin", StringComparison.Ordinal) < 0 && old.IndexOf("Mun", StringComparison.Ordinal) < 0)) continue;
                string now = Regex.Replace(old, fr ? @"\b([Ll]a )?Kerbin\b" : @"\bKerbin\b", fr ? "la Terre" : "Earth");
                now = Regex.Replace(now, fr ? @"\b([Ll]a )?Mun\b" : @"\b([Tt]he )?Mun\b", fr ? "la Lune" : "the Moon");
                if (now == old) continue;
                tags[key] = now;
                if (Localizer.GetStringByTag(key) != old) n++;   // compté seulement si le jeu rend bien le nouveau texte
            }
            Log("Real Solar System : " + n + " textes du jeu parlent maintenant de la Terre et de la Lune");
        }

        // Contract Configurator montre d'avance toutes les missions d'un mod, même celles pas encore débloquées.
        // Les missions DTK arrivent une par une, comme dans la carrière : on cache celles que rien ne propose encore.
        // Ses classes sont lues par réflexion : le mod marche aussi sans lui, ou s'il change.
        void HideLocked()
        {
            MissionControl mc = MissionControl.Instance;
            if (mc == null || mc.scrollListContracts == null || hideFailed) return;
            int hidden = 0;
            try
            {
                for (int i = 0; i < mc.scrollListContracts.Count; i++)
                {
                    object data = mc.scrollListContracts.GetUilistItemAt(i).Data;
                    object type = Field(data, "contractType"), line = Field(data, "listItemTransform");
                    if ((Field(Field(data, "group"), "name") as string) == "DTKEnterprise" && line is Transform && Field(data, "childContracts") is IEnumerable children)
                    {
                        // Rien à proposer pour l'instant : pas de rubrique DTK vide non plus.
                        bool any = children.Cast<object>().Any(c => Field(c, "contract") != null);
                        if (((Transform)line).gameObject.activeSelf != any) ((Transform)line).gameObject.SetActive(any);
                        continue;
                    }
                    if (type == null || !(line is Transform) || !((Field(type, "name") as string) ?? "").StartsWith("DTK_")) continue;
                    // La ligne est rangée dans un support que Contract Configurator n'ouvre ni ne ferme lui-même.
                    GameObject box = ((Transform)line).gameObject;
                    bool show = Field(data, "contract") != null;
                    if (box.GetComponent<MCListItem>() != null) continue;
                    if (box.activeSelf != show) box.SetActive(show);
                    if (!show) hidden++;
                }
                if (hidden > 0 && !hideSaid) { hideSaid = true; Log(hidden + " missions DTK pas encore débloquées, cachées au Centre de contrôle"); }
            }
            catch (Exception e) { hideFailed = true; Log("missions à venir laissées visibles : " + e.Message); }
        }
        bool hideFailed, hideSaid;

        // Au début, le Centre de contrôle n'accepte que deux contrats à la fois. Une demande DTK acceptée ne doit pas
        // prendre la place d'un contrat de la carrière : on la range parmi ceux que le jeu ne compte pas.
        void FreeSlots()
        {
            ContractSystem cs = ContractSystem.Instance;
            if (cs == null || cs.Contracts == null || slotsFailed) return;
            try
            {
                foreach (Contract c in cs.Contracts)
                {
                    if (c == null || c.ContractState != Contract.State.Active || c.AutoAccept) continue;
                    System.Reflection.PropertyInfo p = c.GetType().GetProperty("subType");
                    if (p == null || !((p.GetValue(c, null) as string) ?? "").StartsWith("DTK_")) continue;
                    int before = cs.GetActiveContractCount();
                    c.AutoAccept = true;
                    if (cs.GetActiveContractCount() < before) { Log("demande DTK acceptée : elle ne prend pas de place parmi les contrats"); continue; }
                    c.AutoAccept = false;      // ce KSP compte autrement : on n'y touche plus
                    slotsFailed = true; Log("places de contrats laissées telles quelles"); return;
                }
            }
            catch (Exception e) { slotsFailed = true; Log("places de contrats laissées telles quelles : " + e.Message); }
        }
        bool slotsFailed;
        float nextSlots;

        static object Field(object o, string name)
        {
            System.Reflection.FieldInfo f = o == null ? null : o.GetType().GetField(name);
            return f == null ? null : f.GetValue(o);
        }

        void LateUpdate() { HideLocked(); }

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
                catch { if (!running) return; Thread.Sleep(200); continue; }
                try { Handle(ctx); }
                catch (Exception e) { Log("erreur requête : " + e.Message); }
            }
        }

        void Handle(HttpListenerContext ctx)
        {
            HttpListenerRequest req = ctx.Request;
            string path = (req.Url.AbsolutePath ?? "").TrimEnd('/');
            string resp = "{\\"error\\":\\"requête invalide\\"}";
            int status = 200;

            // Refuse les appels provenant d'une page web. Les clients natifs n'envoient pas Origin.
            if (!string.IsNullOrEmpty(req.Headers["Origin"]))
            {
                status = 403;
                resp = "{\"error\":\"origine refusée\"}";
            }
            // /ping reste public pour permettre la détection du mod ; toutes les autres routes sont protégées.
            else if (path != "" && path != "/ping" && !Authorized(req.Headers["Authorization"]))
            {
                status = 401;
                resp = "{\"error\":\"authentification requise\"}";
            }
            else if (path == "" || path == "/ping")
            {
                if (req.HttpMethod != "GET") { status = 405; resp = "{\"error\":\"méthode non autorisée\"}"; }
                else resp = "{\"ok\":true,\"mod\":\"DTKEnterprise\",\"version\":\"" + VERSION + "\"}";
            }
            else if (path == "/state" || path == "/vessel" || path == "/parts")
            {
                if (req.HttpMethod != "GET")
                {
                    status = 405;
                    resp = "{\"error\":\"méthode non autorisée\"}";
                }
                else if (path == "/state") resp = Wait(Enqueue("state", 0, null, null));
                else if (path == "/vessel") resp = Wait(Enqueue("vessel", 0, null, null));
                else resp = Wait(Enqueue("parts", 0, null, null));
            }
            else if (path == "/funds" || path == "/science" || path == "/reputation")
            {
                if (req.HttpMethod != "POST")
                {
                    status = 405;
                    resp = "{\"error\":\"méthode non autorisée\"}";
                }
                else if (req.ContentLength64 > MAX_BODY_BYTES)
                {
                    status = 413;
                    resp = "{\"error\":\"corps trop volumineux\"}";
                }
                else
                {
                    string body;
                    try { body = ReadBody(req); }
                    catch (InvalidDataException e) { status = 413; resp = "{\"error\":\"" + Esc(e.Message) + "\"}"; body = null; }
                    if (body != null)
                    {
                        double delta;
                        if (!TryParseNumber(body, "delta", out delta)) { status = 400; resp = "{\"error\":\"delta numérique valide requis\"}"; }
                        else resp = Wait(Enqueue(path.Substring(1), delta, ParseString(body, "reason"), ParseString(body, "save")));
                    }
                }
            }
            else
            {
                status = 404;
                resp = "{\"error\":\"endpoint inconnu\"}";
            }

            byte[] buf = Encoding.UTF8.GetBytes(resp);
            ctx.Response.StatusCode = status;
            ctx.Response.KeepAlive = false;
            ctx.Response.ContentType = "application/json; charset=utf-8";
            ctx.Response.ContentLength64 = buf.Length;
            try { ctx.Response.OutputStream.Write(buf, 0, buf.Length); }
            finally { ctx.Response.OutputStream.Close(); }
        }

        static string ReadBody(HttpListenerRequest req)
        {
            if (req.ContentLength64 > MAX_BODY_BYTES) throw new InvalidDataException("corps trop volumineux");
            using (MemoryStream stream = new MemoryStream())
            {
                byte[] buffer = new byte[1024];
                int total = 0, read;
                while ((read = req.InputStream.Read(buffer, 0, buffer.Length)) > 0)
                {
                    total += read;
                    if (total > MAX_BODY_BYTES) throw new InvalidDataException("corps trop volumineux");
                    stream.Write(buffer, 0, read);
                }
                return req.ContentEncoding.GetString(stream.ToArray());
            }
        }

        string LoadOrCreateToken()
        {
            // Le jeton est partagé via le dossier de données utilisateur, jamais dans Program Files.
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string directory = string.IsNullOrEmpty(appData)
                ? Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location)
                : Path.Combine(appData, "DTK Enterprise", "donnees");
            Directory.CreateDirectory(directory);
            string tokenPath = Path.Combine(directory, "bridge.token");
            if (File.Exists(tokenPath))
            {
                string existing = File.ReadAllText(tokenPath, Encoding.UTF8).Trim();
                if (!Regex.IsMatch(existing, "^[0-9a-fA-F]{64}$")) throw new InvalidDataException("bridge.token invalide");
                return existing;
            }
            byte[] bytes = new byte[32];
            using (RNGCryptoServiceProvider rng = new RNGCryptoServiceProvider()) rng.GetBytes(bytes);
            string generated = BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
            try
            {
                using (FileStream stream = new FileStream(tokenPath, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                using (StreamWriter writer = new StreamWriter(stream, new UTF8Encoding(false))) writer.Write(generated);
                return generated;
            }
            catch (IOException)
            {
                if (!File.Exists(tokenPath)) throw;
                string existing = File.ReadAllText(tokenPath, Encoding.UTF8).Trim();
                if (!Regex.IsMatch(existing, "^[0-9a-fA-F]{64}$")) throw new InvalidDataException("bridge.token invalide");
                return existing;
            }
        }

        bool Authorized(string header)
        {
            if (string.IsNullOrEmpty(header) || !header.StartsWith("Bearer ", StringComparison.Ordinal)) return false;
            string supplied = header.Substring(7).Trim();
            if (bridgeToken == null || supplied.Length != bridgeToken.Length) return false;
            int diff = 0;
            for (int i = 0; i < bridgeToken.Length; i++) diff |= bridgeToken[i] ^ supplied[i];
            return diff == 0;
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
            if (Time.unscaledTime >= nextSlots) { nextSlots = Time.unscaledTime + 1f; FreeSlots(); }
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
            if (j.kind == "vessel") return VesselJson();
            if (j.kind == "parts") return PartsJson();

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

        // Les pièces utilisables en ce moment, demandées au jeu : la sauvegarde sur disque peut être en retard.
        static string PartsJson()
        {
            if (PartLoader.LoadedPartsList == null) return "{\"error\":\"pièces pas encore chargées\"}";
            if (HighLogic.CurrentGame.Mode != Game.Modes.SANDBOX && ResearchAndDevelopment.Instance == null) return "{\"error\":\"recherche pas encore chargée\"}";
            StringBuilder sb = new StringBuilder("{\"ok\":true,\"folder\":\"").Append(Esc(HighLogic.SaveFolder ?? "")).Append("\",\"parts\":[");
            bool first = true;
            foreach (AvailablePart p in PartLoader.LoadedPartsList)
            {
                if (p == null || p.category == PartCategories.none || !ResearchAndDevelopment.PartModelPurchased(p)) continue;
                sb.Append(first ? "\"" : ",\"").Append(Esc(p.name)).Append("\"");
                first = false;
            }
            return sb.Append("]}").ToString();
        }

        // La fusée ouverte dans le hangar ou pilotée en ce moment, avec le delta-v que KSP calcule lui-même.
        // Au hangar, on rend aussi son plan tel qu'il est à l'écran, même pas encore enregistré. Lecture seule.
        static string VesselJson()
        {
            StringBuilder sb = new StringBuilder("{\"ok\":true,\"folder\":\"").Append(Esc(HighLogic.SaveFolder ?? "")).Append("\"");
            VesselDeltaV dv;
            if (HighLogic.LoadedSceneIsEditor && EditorLogic.fetch != null && EditorLogic.fetch.ship != null && EditorLogic.fetch.ship.parts.Count > 0)
            {
                ShipConstruct ship = EditorLogic.fetch.ship;
                dv = ship.vesselDeltaV;
                sb.Append(",\"scene\":\"editor\",\"name\":\"").Append(Esc(ship.shipName)).Append("\",\"mass\":").Append(Num(ship.GetTotalMass()));
                sb.Append(",\"craft\":\"").Append(Esc(ship.SaveShip().ToString())).Append("\"");
            }
            else if (HighLogic.LoadedSceneIsFlight && FlightGlobals.ActiveVessel != null)
            {
                Vessel v = FlightGlobals.ActiveVessel;
                dv = v.VesselDeltaV;
                sb.Append(",\"scene\":\"flight\",\"name\":\"").Append(Esc(v.vesselName)).Append("\",\"mass\":").Append(Num(v.GetTotalMass()));
                sb.Append(",\"landed\":").Append(v.situation == Vessel.Situations.PRELAUNCH ? "true" : "false");
            }
            else return "{\"error\":\"aucune fusée ouverte\"}";
            sb.Append(",\"stages\":[");
            if (dv != null && dv.IsReady && dv.OperatingStageInfo != null)
            {
                bool first = true;
                foreach (DeltaVStageInfo s in dv.OperatingStageInfo)
                {
                    if (s.deltaVinVac < 0.5) continue;
                    sb.Append(first ? "" : ",").Append("{\"stage\":").Append(s.stage).Append(",\"vac\":").Append(Num(s.deltaVinVac)).Append(",\"asl\":").Append(Num(s.deltaVatASL));
                    sb.Append(",\"twr\":").Append(Num(s.TWRASL)).Append(",\"burn\":").Append(Num(s.stageBurnTime)).Append("}");
                    first = false;
                }
            }
            return sb.Append("]}").ToString();
        }

        void Journal(string s)
        {
            journal.Add(DateTime.Now.ToString("HH:mm:ss") + " " + s);
            if (journal.Count > 100) journal.RemoveAt(0);
            Log("action : " + s);
        }

        static string Because(string reason) { return string.IsNullOrEmpty(reason) ? "" : " (" + reason + ")"; }
        static double Clamp(double v, double a, double b) { return v < a ? a : (v > b ? b : v); }
        static string Num(double v) { return double.IsNaN(v) || double.IsInfinity(v) ? "0" : v.ToString(CultureInfo.InvariantCulture); }
        static void Log(string s) { Debug.Log("[DTKEnterprise] " + s); }
        static string Esc(string s)
        {
            s = (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", "\\n").Replace("\t", "\\t");
            return Regex.Replace(s, "[\u0000-\u001f]", " ");
        }

        static bool TryParseNumber(string body, string key, out double value)
        {
            value = 0;
            Match m = Regex.Match(body ?? "", "\"" + key + "\"\\s*:\\s*(-?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?)");
            return m.Success && double.TryParse(m.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out value)
                && !double.IsNaN(value) && !double.IsInfinity(value);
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
