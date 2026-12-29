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

import craft as craftmod
import atelier as ateliermod
import partsindex
import live as livemod
import save as savemod
import rp as rpmod
import quests as questsmod
import mechjeb as mjmod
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
    """'ascent 200 0' -> ('ascent', {altitude_m:200000, inclination:0}). 'land'/'exec_node'/'abort' -> (.,{})"""
    toks = (spec or "").split()
    if not toks:
        return (None, {})
    action = toks[0]
    params = {}
    if action == "ascent":
        if len(toks) > 1:
            try: params["altitude_m"] = float(toks[1]) * 1000.0
            except ValueError: pass
        if len(toks) > 2:
            try: params["inclination"] = float(toks[2])
            except ValueError: pass
    return (action, params)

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
        action, params = _parse_fly(args.propose)
        if action not in mjmod.ACTIONS:
            print("Action inconnue. Choix :", ", ".join(mjmod.ACTIONS)); return
        label = mjmod.ACTIONS[action] + (f" — {round(params.get('altitude_m',0)/1000)} km, inc {params.get('inclination',0)}°" if action == "ascent" else "")
        _pending_write({"action": action, "params": params, "label": label, "status": "pending", "at": time.time()})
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
                              "current": default_save(cfg, root)[0] or ""})   # partie suivie avant que chacune soit reliée


_index = {"path": None, "mt": 0, "val": None, "busy": False}
def parts_index(cfg):
    """Index des pièces, relu seulement s'il change. Absent ou d'une ancienne version : construit
    en arrière-plan, car parcourir un gros GameData peut prendre du temps."""
    path = cfg_get(cfg, "ksp", "index_file", "KSP_INDEX", "parts_index.json")
    try: mt = os.path.getmtime(path)
    except OSError: mt = 0
    if (path, mt) != (_index["path"], _index["mt"]):
        _index.update(path=path, mt=mt, val=partsindex.load_index(path) if mt else None)
        _cache.clear()   # les plans déjà lus l'ont été sans ces masses
    gd = os.path.join(ksp_root(cfg) or "", "GameData")
    if (_index["val"] or {}).get("_v") != partsindex.VERSION and not _index["busy"] and os.path.isdir(gd):
        _index["busy"] = True   # une seule tentative par lancement
        threading.Thread(target=partsindex.build_index, args=(gd, path), daemon=True).start()
    return _index["val"]


_shop = {"key": None, "val": None}
def _workshop(s, index, root):
    """Atelier recalculé seulement quand les pièces débloquées ou l'index changent."""
    if not index or index.get("_v") != partsindex.VERSION:
        return None
    parts = None if s.get("mode") == "SANDBOX" else s.get("parts")
    if parts is None and s.get("mode") != "SANDBOX":
        return None
    key = (id(index), None if parts is None else tuple(parts))
    if key != _shop["key"]:
        w = ateliermod.workshop(None if parts is None else set(parts), index)
        if w: w["rss"] = questsmod.has_rss(root)
        _shop.update(key=key, val=w)
    return _shop["val"]


def build_state(cfg):
    """Assemble l'état courant, le plus complet possible, en ne relisant que les fichiers
    qui ont changé (cache par mtime) :
      - persistent.sfs : fonds/science/réputation + vaisseaux et situations ;
      - .craft actif : fusée en cours (pièces réelles, masse, TWR) ;
      - la flotte : tous les plans .craft (VAB/SPH) ;
      - kRPC : vol en direct (toujours relu, c'est le temps réel)."""
    save_name, save_path, ships = current_save(cfg)
    index = parts_index(cfg)
    data = {"save_name": save_name}
    texts = []

    # 1) Sauvegarde (programme complet)
    if save_path:
        s = _read_cached(save_path, savemod.read_save)
        if s:
            data["save"] = {k: v for k, v in s.items() if k != "parts"}   # la page reçoit l'atelier, pas la liste brute
            try:
                data["atelier"] = _workshop(s, index, ksp_root(cfg))
            except Exception as e:
                data["atelier_note"] = str(e)[:100]
            st = savemod.summary_fr(s)
            if st: texts.append(st)

    # 2) Fusée en cours de conception (.craft actif, détail complet)
    craft_path = os.environ.get("KSP_CRAFT") or find_active_craft(ships)
    if craft_path and os.path.exists(craft_path):
        c = _read_cached(craft_path, lambda p: craftmod.read_craft(p, index=index))
        if c:
            data["craft"] = c
            data["craft_file"] = os.path.basename(craft_path)
            texts.append("Au bureau d'études : " + craftmod.summary_fr(c))

    # 3) Flotte : tous les plans .craft (noms + pièces + étages)
    fleet = []
    for sub in ("VAB", "SPH"):
        for f in sorted(glob.glob(os.path.join(ships or "", sub, "*.craft"))):
            cc = _read_cached(f, lambda p: craftmod.read_craft(p, index=index))
            if cc:
                fleet.append({"file": os.path.basename(f), "bay": sub,
                              "ship": cc["ship"], "parts": cc["part_count"], "stages": cc["stages"],
                              "mass": cc["wet_mass_t"], "thrust": cc["thrust_kN"], "twr": cc["twr_asl"]})
    if fleet:
        data["fleet"] = fleet
        names = "; ".join(f"{x['ship']} ({x['parts']} pièces)" for x in fleet[:10])
        texts.append(f"Hangar : {len(fleet)} plan(s) — " + names)

    # 4) Vol en direct (kRPC) — toujours relu
    addr = cfg_get(cfg, "ksp", "krpc_address", "KSP_KRPC_ADDR", "127.0.0.1")
    l = livemod.read_live(address=addr)
    data["live"] = l
    lt = livemod.summary_fr(l)
    if lt:
        texts.append(lt)
    elif l and not l.get("available"):
        data["live_note"] = l.get("reason")
    mt = livemod.map_summary_fr(l)
    if mt:
        texts.append(mt)

    # 5) Missions DTK : l'IA pioche dans la banque selon la progression + l'état courant
    try:
        bank = questsmod.load_bank(rss=questsmod.has_rss(ksp_root(cfg)))
        prog = questsmod.with_save(questsmod.load_progress(questsmod.progress_path(save_name)), {"data": data})
        data["campaign"] = questsmod.campaign(bank, prog)
        qtext, chosen = questsmod.proposals_text(bank, prog, {"data": data}, 3)
        if qtext:
            texts.append(qtext)
            data["quests"] = [{"id": q["id"], "title": q["title"], "direction": q["direction"],
                               "objective": q["ksp_objective"], "giver": q["giver"],
                               "rewards": {k: (q.get("rewards") or {}).get(k) for k in ("funds", "rep")},
                               "chapter": q["chapter"], "key": questsmod.is_key(bank, q)} for q in chosen]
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
    period = float(cfg_get(cfg, "bridge", "period_s", "DTK_PERIOD", "6"))
    print(f"— Pont actif. État KSP poussé vers {server} toutes les {period:.0f}s. Ctrl+C pour arrêter. —")
    addr = cfg_get(cfg, "ksp", "krpc_address", "KSP_KRPC_ADDR", "127.0.0.1")
    last = None
    last_crew = None
    last_vessels = None
    stamp_choice = kspfind.choice_stamp()
    while True:
        try:
            if kspfind.choice_stamp() != stamp_choice:   # autre partie choisie : on repart de zéro
                stamp_choice = kspfind.choice_stamp()
                last = last_crew = last_vessels = None
            publish_saves(cfg, server)
            # Pilotage : si le directeur a validé une manœuvre en RP, on l'exécute puis on rend compte.
            fly = rpmod.get_fly(server)
            if fly and fly.get("status") == "confirmed" and rpmod.start_fly(server, fly.get("id")):
                ok, msg = mjmod.do_action(fly.get("action"), fly.get("params"), addr)
                rpmod.report_fly(server, fly.get("id"), ok, msg)
                print(f"           Pilotage {'✓' if ok else '✗'} : {msg}")
            summary, data = build_state(cfg)
            # Directeur de vol : détecte les moments clés sur la carte et les signale en priorité.
            vessels = ((data.get("live") or {}).get("vessels_all")) or []
            events = livemod.flight_events(last_vessels, vessels) if last_vessels is not None else []
            last_vessels = vessels
            push_summary = ("DIRECTEUR DE VOL — " + " ".join(events) + "  " + summary) if events else summary
            if events or summary != last:
                ok = rpmod.push_state(server, push_summary, data)
                stamp = time.strftime("%H:%M:%S")
                tag = ("⚑ " + " | ".join(events)) if events else summary[:120]
                print(f"[{stamp}] {'→ envoyé' if ok else '… serveur DTK injoignable'} : {tag}")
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

            # LIEN KSP -> entreprise : l'état RÉEL des contrats KSP décide des quêtes.
            # Contrat DTK « Completed » => quête validée (débloque la suite) ; « Failed » => noté.
            contracts = ((data.get("save") or {}).get("contracts")) or []
            if contracts:
                bank = questsmod.load_bank(rss=questsmod.has_rss(ksp_root(cfg))); ppath = questsmod.progress_path(data.get("save_name")); prog = questsmod.load_progress(ppath)
                prog.setdefault("failed", [])
                titles = {q["id"]: q["title"] for q in bank["quests"]}
                known = [c for c in contracts if c["id"] in titles and c["id"] not in prog["done"]]
                won = [c["id"] for c in known if c["state"] == "Completed"]
                lost = [c["id"] for c in known if c.get("failed") and c["id"] not in won + prog["failed"]]
                first = not prog.get("read")          # première lecture de cette partie : ces résultats sont anciens
                if first or won or lost:
                    prog.update(read=True, done=prog["done"] + won, failed=[i for i in prog["failed"] + lost if i not in won])
                    questsmod.save_progress(prog, ppath)
                if won and not first:
                    names = ", ".join(f"« {titles[i]} »" for i in won)
                    now = questsmod.current_chapter(bank, prog)
                    opened = [c for c in bank["chapters"] if c["key"] in won and c["n"] < now["n"]]
                    rpmod.push_state(server, f"CONTRAT VALIDÉ DANS KSP : {names}. " + (f"Le chapitre {now['n']}, « {now['title']} », s'ouvre. " if opened else "") + "L'entreprise en tient compte : l'équipe félicite le directeur et enchaîne sur la suite logique.", {})
                    print(f"           Contrat KSP réussi -> quête validée : {', '.join(won)}")
                if lost and not first:
                    names = ", ".join(f"« {titles[i]} »" for i in lost)
                    rpmod.push_state(server, f"ÉCHEC DE CONTRAT DANS KSP : {names}. L'entreprise encaisse le revers ; l'équipe réagit et propose de réessayer.", {})
                    print(f"           Contrat KSP échoué -> noté : {', '.join(lost)}")
            wait(period, stamp_choice)
        except KeyboardInterrupt:
            print("\nArrêt du pont."); break
        except Exception as e:
            print("erreur:", str(e)[:120]); wait(period, stamp_choice)


def main():
    ap = argparse.ArgumentParser(description="Pont KSP 1 <-> DTK Enterprise")
    ap.add_argument("mode", choices=["index", "once", "serve", "play", "quests", "fly"])
    ap.add_argument("--config", default=os.path.join(os.path.dirname(__file__), "config.ini"))
    ap.add_argument("--gamedata", help="(mode index) chemin du dossier GameData de KSP")
    ap.add_argument("--done", help="(mode quests) marque une quête accomplie par son id")
    ap.add_argument("--accept", help="(mode quests) marque une quête acceptée par son id")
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
    elif args.mode == "quests":
        bank = questsmod.load_bank(rss=questsmod.has_rss(ksp_root(cfg))); ppath = questsmod.progress_path(current_save(cfg)[0]); prog = questsmod.load_progress(ppath)
        if args.done:
            if args.done not in prog["done"]: prog["done"].append(args.done)
            questsmod.save_progress(prog, ppath); print("Accomplie :", args.done)
        if args.accept:
            if args.accept not in prog["accepted"]: prog["accepted"].append(args.accept)
            questsmod.save_progress(prog, ppath); print("Acceptée :", args.accept)
        if not args.done and not args.accept:
            _, data = build_state(cfg)
            print(f"Chapitre {questsmod.current_chapter(bank, prog)['n']} | faites : {len(prog['done'])}/{len(bank['quests'])}\n")
            for q in questsmod.select(bank, prog, {"data": data}, 3):
                print(questsmod.briefing_fr(q, bank)); print()


if __name__ == "__main__":
    main()
