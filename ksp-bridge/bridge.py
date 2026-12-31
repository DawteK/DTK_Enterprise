#!/usr/bin/env python3
"""
Pont KSP 1 <-> DTK Enterprise.

Relie ta partie Kerbal Space Program à l'IA de DTK : les personnages (secrétaire,
ingénieur en chef) savent quelle fusée tu construis et ce qui se passe en vol, pour
un RP cohérent — jouable aussi à la voix via le jeu web.

Modes :
  index   Construit l'index des pièces depuis GameData (titres, masses, poussées).
  once    Affiche l'état courant (fusée en cours + vol) une fois.
  serve   Surveille en continu et pousse l'état au serveur DTK (/api/ksp) : en jeu,
          les persos commentent ta vraie fusée. C'est le mode « on joue ».
  play    Compagnon RP en console : tu discutes avec un perso qui connaît ton KSP.

Config : ksp-bridge/config.ini (voir config.example.ini). Les variables
d'environnement du même nom (KSP_SHIPS_DIR, DTK_SERVER, ANTHROPIC_API_KEY, ...)
l'emportent. Lis le README pour l'installation.
"""
import argparse, configparser, os, sys, time, glob, json, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import commnet
import craft as craftmod
import atelier as ateliermod
import etude as etudemod
import plans as plansmod
import simulateur
import partsindex
import live as livemod
import vols
import save as savemod
import rp as rpmod
import quests as questsmod
import mechjeb as mjmod
import dtkmod
import kspfind

PENDING = os.path.join(os.environ.get("DTK_DATA_DIR") or os.path.dirname(__file__), "fly_pending.json")

def _pending_read():
    try:
        with open(PENDING, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None

def _pending_write(obj):
    try:
        with open(PENDING, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, indent=2)
    except Exception:
        pass

def _parse_fly(spec):
    """'ascent 200 0' -> {action, altitude_km, inclinaison} ; 'regler atterrissage' -> {action, pour}"""
    toks = (spec or "").split()
    req = {"action": toks[0] if toks else None}
    if req["action"] == "ascent": req.update(zip(("altitude_km", "inclinaison"), toks[1:]))
    elif len(toks) > 1: req["pour"] = toks[1]
    return req

def prepare_fly(cfg, req):
    """Les réglages MechJeb pour la fusée ouverte, ou pourquoi c'est impossible."""
    save_name, save_path, _ = current_save(cfg)
    s = (save_path and _read_cached(save_path, savemod.read_save)) or {}
    index = parts_index(cfg); parts, _ = owned(s, index, save_name)
    return mjmod.prepare(req, cfg_get(cfg, "ksp", "krpc_address", "KSP_KRPC_ADDR", "127.0.0.1"), root=ksp_root(cfg), index=index, unlocked=parts)

def mode_fly(cfg, args):
    addr = cfg_get(cfg, "ksp", "krpc_address", "KSP_KRPC_ADDR", "127.0.0.1")
    server = cfg_get(cfg, "server", "url", "DTK_SERVER", "http://localhost:8787")
    if args.status:
        ok, reason = mjmod.available(addr)
        print("MechJeb :", "prêt" if ok else "indisponible — " + reason)
        st = mjmod.status(addr)
        print("État :", json.dumps(st, ensure_ascii=False))
        pend = _pending_read()
        if pend and pend.get("status") == "pending":
            print("En attente de validation :", pend.get("label"))
        return
    if args.propose:
        req = _parse_fly(args.propose)
        if req["action"] not in mjmod.ACTIONS:
            print("Action inconnue. Choix :", ", ".join(mjmod.ACTIONS)); return
        plan = prepare_fly(cfg, req) if req["action"] != "abort" else {"ok": True, "text": "", "label": mjmod.ACTIONS["abort"]}
        print(plan["text"])
        if not plan["ok"]: return
        label = plan["label"]
        _pending_write({"action": req["action"], "params": plan.get("params") or {}, "label": label, "status": "pending", "at": time.time()})
        print("Proposition enregistrée :", label)
        print("Rien n'est lancé. Valide avec :  python bridge.py fly --confirm   (ou --cancel)")
        # L'ingénieur annonce sa proposition en RP (en attente de ton feu vert).
        rpmod.push_state(server, "PROPOSITION DE L'INGÉNIEUR (à valider par le directeur) : " + label + ". Rien n'est lancé tant que le directeur n'a pas validé.", {})
        return
    if args.cancel:
        pend = _pending_read()
        if pend: pend["status"] = "cancelled"; _pending_write(pend)
        print("Proposition annulée."); return
    if args.confirm:
        pend = _pending_read()
        if not pend or pend.get("status") != "pending":
            print("Aucune proposition en attente. Fais d'abord : python bridge.py fly --propose \"ascent 200 0\""); return
        print("Validé. Exécution :", pend.get("label"))
        ok, msg = mjmod.do_action(pend["action"], pend.get("params"), addr)
        pend["status"] = "done" if ok else "failed"; pend["result"] = msg; _pending_write(pend)
        print(("✓ " if ok else "✗ ") + msg)
        if ok:
            # Compte-rendu à l'équipe : l'ingénieur confirme et demande la suite.
            rpmod.push_state(server, "COMPTE-RENDU DE L'INGÉNIEUR : " + msg + " Action validée par le directeur. L'ingénieur rend compte et demande la prochaine étape.", {})
        return
    print("Usage : fly --status | --propose \"ascent 200 0\" | --confirm | --cancel")

# Cache par (chemin -> (mtime, valeur)) : on ne reparse un fichier que s'il a changé.
_cache = {}
def _read_cached(path, parser):
    try:
        mt = os.path.getmtime(path)
    except OSError:
        return None
    hit = _cache.get(path)
    if hit and hit[0] == mt:
        return hit[1]
    try:
        val = parser(path)
    except Exception:
        val = None
    _cache[path] = (mt, val)
    return val


def cfg_get(cfg, section, key, env, default=None):
    if os.environ.get(env):
        return os.environ[env]
    if cfg.has_option(section, key):
        return cfg.get(section, key)
    return default


def load_config(path):
    cfg = configparser.ConfigParser()
    if os.path.exists(path):
        cfg.read(path, encoding="utf-8")
    for s in ("ksp", "server", "api", "bridge"):
        if not cfg.has_section(s):
            cfg.add_section(s)
    return cfg


def find_active_craft(ships_dir):
    """Le .craft le plus récemment modifié dans VAB/ et SPH/ (+ Auto-Saved Ship)."""
    if not ships_dir:
        return None
    cands = []
    for sub in ("VAB", "SPH", "."):
        cands += glob.glob(os.path.join(ships_dir, sub, "*.craft"))
    cands = [c for c in cands if os.path.isfile(c)]
    if not cands:
        return None
    return max(cands, key=os.path.getmtime)


def _derive_save_path(cfg, ships):
    p = cfg_get(cfg, "ksp", "save_file", "KSP_SAVE")
    if p:
        return p
    if ships:  # .../saves/NOM/Ships  ->  .../saves/NOM/persistent.sfs
        cand = os.path.join(os.path.dirname(ships.rstrip("/\\")), "persistent.sfs")
        if os.path.exists(cand):
            return cand
    return None


def ksp_root(cfg):
    """Dossier KSP : accueil, config.ini, dossier Ships configuré, puis détection automatique."""
    root = cfg_get(cfg, "ksp", "ksp_root", "KSP_ROOT")
    ships = cfg_get(cfg, "ksp", "ships_dir", "KSP_SHIPS_DIR")
    if not root and ships:   # .../KSP/saves/NOM/Ships
        root = os.path.dirname(os.path.dirname(os.path.dirname(ships.rstrip("/\\"))))
    return kspfind.resolve_root(root)


def current_save(cfg):
    """Partie suivie : (nom, persistent.sfs, dossier Ships). La partie choisie sur l'accueil
    prime ; sans choix, on garde l'ancien comportement (config.ini, sinon la plus récente)."""
    root, picked = ksp_root(cfg), kspfind.read_choice().get("save")
    return _save_at(root, picked) if picked else default_save(cfg, root)


def _save_at(root, name):
    d = os.path.join(root or "", "saves", name)
    return name, os.path.join(d, "persistent.sfs"), os.path.join(d, "Ships")


def default_save(cfg, root):
    """Sans choix sur l'accueil : la partie de config.ini, sinon la plus récente."""
    ships = cfg_get(cfg, "ksp", "ships_dir", "KSP_SHIPS_DIR")
    path = _derive_save_path(cfg, ships)
    if path:
        return os.path.basename(os.path.dirname(path)), path, ships
    saves = kspfind.list_saves(root)
    if not saves:
        return None, None, ships
    return _save_at(root, saves[0]["name"])


def publish_saves(cfg, server):
    """Donne à l'écran d'accueil la liste des parties KSP (ou la raison de son absence)."""
    root, typed, err = ksp_root(cfg), kspfind.read_choice().get("root"), ""
    if typed and not kspfind.is_ksp(typed):
        err = "Ce dossier ne contient pas GameData : ce n'est pas le dossier de KSP."
    elif not root:
        err = "KSP n'a pas été trouvé automatiquement."
    rpmod.push_saves(server, {"root": root or "", "error": err, "saves": kspfind.list_saves(root),
                              "current": default_save(cfg, root)[0] or "", "calc": _calc["port"]})   # partie suivie avant que chacune soit reliée


_index = {"path": None, "mt": 0, "val": None, "tried": None}
def parts_index(cfg):
    """Index des pièces, relu seulement s'il change. Absent, d'une ancienne version, ou mods changés depuis :
    construit en arrière-plan, car parcourir un gros GameData peut prendre du temps."""
    path = cfg_get(cfg, "ksp", "index_file", "KSP_INDEX", "parts_index.json")
    try: mt = os.path.getmtime(path)
    except OSError: mt = 0
    if (path, mt) != (_index["path"], _index["mt"]):
        _index.update(path=path, mt=mt, val=partsindex.load_index(path) if mt else None)
        _cache.clear()   # les plans déjà lus l'ont été sans ces masses
    gd = os.path.join(ksp_root(cfg) or "", "GameData")
    sig = partsindex.signature(gd)
    if sig and sig != _index["tried"] and ((_index["val"] or {}).get("_v"), (_index["val"] or {}).get("_sig")) != (partsindex.VERSION, sig):
        _index["tried"] = sig   # une seule tentative par état des mods
        threading.Thread(target=partsindex.build_index, args=(gd, path), daemon=True).start()
    return _index["val"]


def owned(s, index, save_name):
    """Les pièces utilisables et d'où on le sait : le jeu ouvert (mod DTK) sinon la sauvegarde. None : toutes, ou pas su."""
    if s.get("mode") == "SANDBOX": return None, "jeu"
    game = dtkmod.parts()
    if game and (game.get("folder") or "").lower() == (save_name or "").lower(): return set(game["parts"]), "jeu"
    if s.get("parts") is None: return None, ""
    techs = set(s.get("techs") or ())
    return set(s["parts"]) | {n for n, p in (index or {}).items() if techs and n[0] != "_" and "_" not in n and p.get("tech") in techs}, "sauvegarde"


_shop = {"key": None, "val": None}
def _workshop(s, index, root, parts, source):
    """Atelier recalculé seulement quand les pièces débloquées ou l'index changent."""
    if not index or index.get("_v") != partsindex.VERSION:
        return None
    if parts is None and s.get("mode") != "SANDBOX":
        return None
    key = (id(index), None if parts is None else frozenset(parts), source)
    if key != _shop["key"]:
        rss = questsmod.has_rss(root)
        w = ateliermod.workshop(parts, index, rss)
        if w: w.update(source=source, ids=sorted(parts or ())[:300], unknown=sorted(p for p in parts or () if p not in index)[:20], rss=rss, known=sum("title" in p for k, p in index.items() if k[0] != "_" and "_" not in k), exact=index.get("_src") == "jeu", aero=bool(index.get("_aero")))
        _shop.update(key=key, val=w)
    return _shop["val"]


# ---- le bureau d'études : le serveur demande un calcul, la réponse part tout de suite ----
_calc = {"port": 0}

def open_plan(cfg, which, index):
    """La fusée que le jeu a sous les yeux (mod DTK), sinon le plan nommé, sinon le dernier enregistré."""
    save_name, _, ships = current_save(cfg)
    game = dtkmod.vessel() if not which else None
    if game and (game.get("folder") or "").lower() != (save_name or "").lower(): game = None    # une autre partie est ouverte
    text, name, where = "", which, ""
    if game:
        text, name = game.get("craft") or "", game.get("name") or "sans nom"
        where = "ouverte en ce moment dans le hangar de KSP" if game.get("scene") == "editor" else "en vol ou sur le pas de tir en ce moment dans KSP"
    path = None
    if not text and (not game or game.get("landed")):
        plans = [f for sub in ("VAB", "SPH", ".") for f in glob.glob(os.path.join(ships or "", sub, "*.craft"))]
        if which or game:      # au pas de tir, KSP vient d'enregistrer le plan qu'il lance
            want = " ".join(etudemod.words(name))
            near = {f: etudemod.difflib.SequenceMatcher(None, want, " ".join(etudemod.words(os.path.splitext(os.path.basename(f))[0]))).ratio() for f in plans}
            path = max(near, key=near.get) if near and max(near.values()) >= (.75 if which else .99) else None
        else:
            path = find_active_craft(ships)
        if path:
            text = partsindex._read(path)
            if not game: where = "plan enregistré dans KSP" + ("" if which else ", le plus récent ; ce qui a changé depuis le dernier enregistrement n'y est pas")
    if not text and not game: return None
    root = craftmod.parse_confignode(text) if text else {}
    items, unknown = simulateur.craft_items(craftmod.part_nodes(root), index) if text else ([], [])
    return {"root": craftmod.part_nodes(root), "name": craftmod.ship_name(root) if text else name, "where": where, "items": items, "unknown": unknown, "game": game}


def study(cfg, req):
    return etudemod.study(req, _context(cfg))


def make_plan(cfg, req):
    """Un plan de fusée, ou sa comparaison avec la fusée ouverte dans KSP."""
    ctx = _context(cfg)
    if not req.get("comparer"): return plansmod.plan(req, ctx)
    return plansmod.compare(req["comparer"], ctx["plan"](""), ctx["index"] or {})


def _context(cfg):
    """Ce que l'entreprise possède au moment de la question."""
    save_name, save_path, _ = current_save(cfg)
    s, index, root = (save_path and _read_cached(save_path, savemod.read_save)) or {}, parts_index(cfg), ksp_root(cfg)
    parts, source = owned(s, index, save_name)      # relu à chaque question : il vient peut-être de débloquer la pièce
    shop = _workshop(s, index, root, parts, source) or {}
    level = lambda k: {0: 0, .5: 1}.get((s.get("sites") or {}).get(k))       # troisième niveau : sans limite
    return {"index": index if (index or {}).get("_v") == partsindex.VERSION else None, "rss": questsmod.has_rss(root), "funds": s.get("funds"),
            "unlocked": parts, "sure": source == "jeu", "names": shop.get("names"), "rockets": shop.get("rockets"), "plan": lambda which: open_plan(cfg, which, index),
            "pad": level("LaunchPad"), "vab": level("VehicleAssemblyBuilding")}


def serve_calc(cfg):
    """Petit serveur local, sur un port libre annoncé au serveur DTK. Il calcule et lit, il n'écrit rien."""
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            secret = os.environ.get("DTK_PONT", "")
            if self.headers.get("Origin") or self.headers.get("X-DTK-Pont", "") != secret:
                return self.send_error(403)
            try:
                size = int(self.headers.get("Content-Length") or 0)
                req = json.loads(self.rfile.read(min(size, 65536)) or b"{}")
                out = {"/reglages": prepare_fly, "/plan": make_plan}.get(self.path, study)(cfg, req)
            except Exception as e:
                print("calcul:", repr(e)[:200])
                out = {"text": "Le calcul a échoué. Aucun chiffre à donner de mémoire : le dire simplement."}
            body = json.dumps(out, ensure_ascii=False).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a): pass

    srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    srv.daemon_threads = True
    _calc["port"] = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()


_followed = None
def _career(save_name):
    global _followed
    if _followed is None or _followed.name != (save_name or ""):
        _followed = questsmod.Career(save_name)
    return _followed


def build_state(cfg):
    """Assemble l'état courant, le plus complet possible, en ne relisant que les fichiers
    qui ont changé (cache par mtime) :
      - persistent.sfs : fonds/science/réputation + vaisseaux et situations ;
      - .craft actif : fusée en cours (pièces réelles, masse, TWR) ;
      - la flotte : tous les plans .craft (VAB/SPH) ;
      - kRPC : vol en direct (toujours relu, c'est le temps réel)."""
    save_name, save_path, ships = current_save(cfg)
    index, rss = parts_index(cfg), questsmod.has_rss(ksp_root(cfg))
    read_craft = lambda p: craftmod.read_craft(p, index, rss)
    data = {"save_name": save_name, "calendar": kspfind.calendar(ksp_root(cfg), rss)}
    mod_info = (index or {}).get("_mods") or {}
    data["mods"] = list(mod_info.get("identified") or [])
    data["mod_inventory"] = {
        "available": "_mods" in (index or {}),
        "official": list(mod_info.get("official") or []),
        "identified_count": len(data["mods"]),
        "modulemanager_cache": bool(mod_info.get("modulemanager_cache")),
        "source": mod_info.get("source") or "inventaire des mods non disponible",
    }
    texts = []

    # 1) Sauvegarde (programme complet)
    if save_path:
        s = _read_cached(save_path, savemod.read_save)
        if s:
            data["save"] = {k: v for k, v in s.items() if k not in ("parts", "techs", "net")}   # la page reçoit l'atelier, pas la liste brute
            try:
                data["atelier"] = _workshop(s, index, ksp_root(cfg), *owned(s, index, save_name))
            except Exception as e:
                data["atelier_note"] = str(e)[:100]
            st = savemod.summary_fr(s)
            if st: texts.append(st)

    # 2) Fusée en cours de conception (.craft actif, détail complet)
    craft_path = os.environ.get("KSP_CRAFT") or find_active_craft(ships)
    if craft_path and os.path.exists(craft_path):
        c = _read_cached(craft_path, read_craft)
        if c:
            data["craft"] = c
            data["craft_file"] = os.path.basename(craft_path)
            texts.append("Au bureau d'études : " + craftmod.summary_fr(c))

    # 3) Flotte : tous les plans .craft (noms + pièces + étages)
    fleet = []
    for sub in ("VAB", "SPH"):
        for f in sorted(glob.glob(os.path.join(ships or "", sub, "*.craft"))):
            cc = _read_cached(f, read_craft)
            if cc:
                fleet.append({"file": os.path.basename(f), "bay": sub,
                              "ship": cc["ship"], "parts": cc["part_count"], "stages": cc["stages"],
                              "mass": cc.get("wet_mass_t"), "thrust": cc.get("thrust_kN"), "twr": cc.get("twr_asl"), "dv": cc.get("dv"), "alt": cc.get("alt")})
    if fleet:
        data["fleet"] = fleet
        names = "; ".join(f"{x['ship']} ({x['parts']} pièces)" for x in fleet[:10])
        texts.append(f"Hangar : {len(fleet)} plan(s) — " + names)

    # 4) Vol en direct (kRPC) — toujours relu
    addr = cfg_get(cfg, "ksp", "krpc_address", "KSP_KRPC_ADDR", "127.0.0.1")
    career = _career(save_name)
    l = livemod.read_live(address=addr, watch=career.watch())
    contracts, net = l.pop("contracts", None), l.pop("network", None)
    if (contracts or net) and (dtkmod.state(1) or {}).get("folder", save_name or "").lower() != (save_name or "").lower():
        contracts = net = None     # le jeu a ouvert une autre partie que celle de ce bureau
    if data.get("save"):
        try: data["network"] = commnet.network(s.get("net"), net, index, owned(s, index, save_name)[0], rss)
        except Exception as e: data["network_note"] = str(e)[:100]
    data["live"] = l

    # 4 bis) Fusée active : calcul des étages fourni par KSP via le mod natif DTK.
    # On ne publie ces détails que si le jeu a bien chargé la sauvegarde suivie par ce bureau.
    try:
        active_vessel = dtkmod.vessel(timeout=2)
        if active_vessel and (active_vessel.get("folder") or "").lower() == (save_name or "").lower():
            # Exposer seulement les champs utiles au HUD : le texte .craft complet reste traité à part.
            data["vessel"] = {
                "ok": True,
                "folder": save_name,
                "scene": active_vessel.get("scene"),
                "name": active_vessel.get("name"),
                "mass": active_vessel.get("mass"),
                "landed": active_vessel.get("landed"),
                "stages": active_vessel.get("stages") or [],
            }
    except Exception as e:
        data["vessel_note"] = str(e)[:100]

    lt = livemod.summary_fr(l)
    if lt:
        texts.append(lt)
    elif l and not l.get("available"):
        data["live_note"] = l.get("reason")
    mt = livemod.map_summary_fr(l)
    if mt:
        texts.append(mt)

    # 5) Les contrats : la carrière du jeu, puis les missions DTK facultatives
    if (data.get("save") or {}).get("mode") == "CAREER":
        try:
            bank = questsmod.load_bank(rss=questsmod.has_rss(ksp_root(cfg)))
            data["quests"], data["ended"] = career.update(bank, data["save"].get("contracts"), contracts)
            data["finished"] = career.finished
            qtext = questsmod.summary_fr(data["quests"], bool(contracts))
            if qtext:
                texts.append(qtext)
        except Exception as e:
            data["quests_note"] = str(e)[:100]

    summary = "  ".join(texts) if texts else "Aucune donnée KSP pour l'instant (lance KSP, ou vérifie le dossier Ships, persistent.sfs et kRPC)."
    return summary, data


# ---- personas pour le mode console `play` (le jeu web a la base complète du personnel) ----
PERSONAS = {
    "secretaire": "Tu es Noémie Carron, secrétaire de direction de l'entreprise spatiale DTK Enterprise. "
                  "Chaleureuse, efficace, un brin complice. Tu t'adresses au directeur. Tu restes TOUJOURS en RP "
                  "(préfixe 'HRP :' seulement si le directeur l'utilise). Réponses courtes et vivantes.",
    "ingenieur": "Tu es Rafael Ortega, ingénieur en chef de DTK Enterprise, ex-propulsion. Direct, passionné, "
                 "technique mais clair. Tu commentes les choix de conception et de vol de façon crédible. Toujours en RP.",
}


def mode_play(cfg):
    key = cfg_get(cfg, "api", "anthropic_api_key", "ANTHROPIC_API_KEY")
    model = cfg_get(cfg, "api", "model", "DTK_MODEL", "claude-haiku-5-5")
    who = (cfg_get(cfg, "bridge", "character", "DTK_CHARACTER", "secretaire") or "secretaire").lower()
    persona = PERSONAS.get(who, PERSONAS["secretaire"])
    if not key:
        print("Pas de clé API (ANTHROPIC_API_KEY ou config.ini [api]). Mode play indisponible.")
        return
    print(f"— Compagnon RP ({who}). Tape ta réplique, 'quit' pour sortir. —\n")
    history = []
    while True:
        try:
            user = input("> ").strip()
        except (EOFError, KeyboardInterrupt):
            print(); break
        if user.lower() in ("quit", "exit", "q"):
            break
        summary, _ = build_state(cfg)
        system = persona + "\n\n[Contexte KSP en temps réel, à intégrer naturellement sans le réciter : " + summary + "]"
        history.append({"role": "user", "content": user})
        reply = rpmod.ask_claude(key, model, system, history[-12:])
        history.append({"role": "assistant", "content": reply})
        print("\n" + reply + "\n")


_KERBAL_ROLE = {"Pilot": "Pilote astronaute", "Engineer": "Ingénieur·e de bord",
                "Scientist": "Scientifique de mission", "Tourist": "Passager"}

def _kslug(name):
    return "k_" + "".join(c.lower() if c.isalnum() else "_" for c in name)

def push_crew(server, crew):
    """Chaque Kerbal devient un employé de DTK (fiche dans la base), décès inclus."""
    for k in crew or []:
        dead = k.get("state") in ("Dead", "Missing")
        rpmod.push_staff(server, _kslug(k["name"]), {
            "name": k["name"],
            "role": _KERBAL_ROLE.get(k.get("trait"), "Astronaute"),
            "dept": "Astronautes",
            "status": "deceased" if dead else "active",
            "kerbal": True,
            "state": k.get("state", ""),
        })

def wait(period, stamp):
    """Pause entre deux lectures, écourtée si le joueur change de partie."""
    end = time.time() + period
    while time.time() < end and kspfind.choice_stamp() == stamp:
        time.sleep(0.5)


def _follow_parent():
    """Lancé par l'application Windows : si elle s'arrête, même brutalement, le pont s'arrête aussi."""
    try:
        while sys.stdin.buffer.read(1):
            pass
    except Exception:
        pass
    os._exit(0)


def mode_serve(cfg):
    if os.environ.get("DTK_APP"):
        threading.Thread(target=_follow_parent, daemon=True).start()
    server = cfg_get(cfg, "server", "url", "DTK_SERVER", "http://localhost:8787")
    serve_calc(cfg)
    period = float(cfg_get(cfg, "bridge", "period_s", "DTK_PERIOD", "6"))
    print(f"— Pont actif. État KSP poussé vers {server} toutes les {period:.0f}s. Ctrl+C pour arrêter. —")
    addr = cfg_get(cfg, "ksp", "krpc_address", "KSP_KRPC_ADDR", "127.0.0.1")
    vols.start(addr, server, lambda: current_save(cfg)[0])   # le journal des vols a son propre rythme : une lecture par seconde en vol
    last = None
    last_crew = None
    stamp_choice = kspfind.choice_stamp()
    while True:
        try:
            if kspfind.choice_stamp() != stamp_choice:   # autre partie choisie : on repart de zéro
                stamp_choice = kspfind.choice_stamp()
                last = last_crew = None
            publish_saves(cfg, server)
            # Pilotage : si le directeur a validé une manœuvre en RP, on l'exécute puis on rend compte.
            fly = rpmod.get_fly(server)
            if fly and fly.get("status") == "confirmed" and rpmod.start_fly(server, fly.get("id")):
                ok, msg = mjmod.do_action(fly.get("action"), fly.get("params"), addr)
                rpmod.report_fly(server, fly.get("id"), ok, msg)
                print(f"           Pilotage {'✓' if ok else '✗'} : {msg}")
            summary, data = build_state(cfg)
            if summary != last:
                ok = rpmod.push_state(server, summary, data)
                print(f"[{time.strftime('%H:%M:%S')}] {'→ envoyé' if ok else '… serveur DTK injoignable'} : {summary[:120]}")
                last = summary
            else:
                # Aucun changement : on rafraîchit quand même l'état (horodatage + flotte)
                # pour que le HUD du site reste « en direct », sans spammer le journal.
                rpmod.push_state(server, summary, data)
            # Synchronise les Kerbals vers la base du personnel quand ils changent.
            crew = ((data.get("save") or {}).get("crew")) or []
            sig = json.dumps([(k["name"], k.get("state")) for k in crew], ensure_ascii=False)
            if crew and sig != last_crew:
                push_crew(server, crew)
                print(f"           {len(crew)} astronaute(s) Kerbal synchronisé(s) vers la base.")
                last_crew = sig

            # Un contrat vient de finir dans KSP, d'origine ou DTK : l'équipe réagit.
            for ok, text in ((True, "CONTRAT VALIDÉ DANS KSP : %s. C'est encaissé : l'équipe félicite le directeur."),
                             (False, "ÉCHEC DE CONTRAT DANS KSP : %s. L'équipe encaisse le revers.")):
                names = ", ".join(f"« {c['title']} »" for c in data.get("ended") or [] if c["ok"] == ok)
                if names:
                    rpmod.push_state(server, text % names, {})
                    print(f"           Contrat {'réussi' if ok else 'échoué'} : {names}")
            wait(period, stamp_choice)
        except KeyboardInterrupt:
            print("\nArrêt du pont."); break
        except Exception as e:
            print("erreur:", str(e)[:120]); wait(period, stamp_choice)


def main():
    ap = argparse.ArgumentParser(description="Pont KSP 1 <-> DTK Enterprise")
    ap.add_argument("mode", choices=["index", "once", "serve", "play", "fly"])
    ap.add_argument("--config", default=os.path.join(os.path.dirname(__file__), "config.ini"))
    ap.add_argument("--gamedata", help="(mode index) chemin du dossier GameData de KSP")
    ap.add_argument("--propose", help="(mode fly) propose une action MechJeb, ex: \"ascent 200 0\"")
    ap.add_argument("--confirm", action="store_true", help="(mode fly) valide et exécute la proposition en attente")
    ap.add_argument("--cancel", action="store_true", help="(mode fly) annule la proposition en attente")
    ap.add_argument("--status", action="store_true", help="(mode fly) état MechJeb + proposition en attente")
    args = ap.parse_args()
    cfg = load_config(args.config)

    if args.mode == "index":
        gd = args.gamedata or cfg_get(cfg, "ksp", "gamedata", "KSP_GAMEDATA")
        if not gd:
            print("Donne le chemin GameData : --gamedata \"...\\Kerbal Space Program\\GameData\""); return
        out = cfg_get(cfg, "ksp", "index_file", "KSP_INDEX", "parts_index.json")
        idx, n = partsindex.build_index(gd, out=out)
        print(f"{len(idx)} entrées depuis {n} fichiers .cfg -> {out}")
    elif args.mode == "once":
        summary, _ = build_state(cfg)
        print(summary)
    elif args.mode == "serve":
        mode_serve(cfg)
    elif args.mode == "play":
        mode_play(cfg)
    elif args.mode == "fly":
        mode_fly(cfg, args)


if __name__ == "__main__":
    main()
