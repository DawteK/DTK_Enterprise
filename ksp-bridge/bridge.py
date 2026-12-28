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
import argparse, configparser, os, sys, time, glob, json

import craft as craftmod
import partsindex
import live as livemod
import save as savemod
import rp as rpmod
import quests as questsmod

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


def build_state(cfg):
    """Assemble l'état courant, le plus complet possible, en ne relisant que les fichiers
    qui ont changé (cache par mtime) :
      - persistent.sfs : fonds/science/réputation + vaisseaux et situations ;
      - .craft actif : fusée en cours (pièces réelles, masse, TWR) ;
      - la flotte : tous les plans .craft (VAB/SPH) ;
      - kRPC : vol en direct (toujours relu, c'est le temps réel)."""
    ships = cfg_get(cfg, "ksp", "ships_dir", "KSP_SHIPS_DIR")
    index = partsindex.load_index(cfg_get(cfg, "ksp", "index_file", "KSP_INDEX", "parts_index.json"))
    data = {}
    texts = []

    # 1) Sauvegarde (programme complet)
    save_path = _derive_save_path(cfg, ships)
    if save_path:
        s = _read_cached(save_path, savemod.read_save)
        if s:
            data["save"] = s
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
                              "ship": cc["ship"], "parts": cc["part_count"], "stages": cc["stages"]})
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
        bank = questsmod.load_bank()
        prog = questsmod.load_progress()
        qtext, chosen = questsmod.proposals_text(bank, prog, {"data": data}, 3)
        if qtext:
            texts.append(qtext)
            data["quests"] = [{"id": q["id"], "title": q["title"], "direction": q["direction"],
                               "objective": q["ksp_objective"], "giver": q["giver"],
                               "base_milestone": (questsmod.base_milestone_for(bank, q) or {}).get("title")} for q in chosen]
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
    model = cfg_get(cfg, "api", "model", "DTK_MODEL", "claude-3-5-haiku-latest")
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

def mode_serve(cfg):
    server = cfg_get(cfg, "server", "url", "DTK_SERVER", "http://localhost:8787")
    period = float(cfg_get(cfg, "bridge", "period_s", "DTK_PERIOD", "6"))
    print(f"— Pont actif. État KSP poussé vers {server} toutes les {period:.0f}s. Ctrl+C pour arrêter. —")
    last = None
    last_crew = None
    last_vessels = None
    while True:
        try:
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
            # Synchronise les Kerbals vers la base du personnel quand ils changent.
            crew = ((data.get("save") or {}).get("crew")) or []
            sig = json.dumps([(k["name"], k.get("state")) for k in crew], ensure_ascii=False)
            if crew and sig != last_crew:
                push_crew(server, crew)
                print(f"           {len(crew)} astronaute(s) Kerbal synchronisé(s) vers la base.")
                last_crew = sig
            time.sleep(period)
        except KeyboardInterrupt:
            print("\nArrêt du pont."); break
        except Exception as e:
            print("erreur:", str(e)[:120]); time.sleep(period)


def main():
    ap = argparse.ArgumentParser(description="Pont KSP 1 <-> DTK Enterprise")
    ap.add_argument("mode", choices=["index", "once", "serve", "play", "quests"])
    ap.add_argument("--config", default=os.path.join(os.path.dirname(__file__), "config.ini"))
    ap.add_argument("--gamedata", help="(mode index) chemin du dossier GameData de KSP")
    ap.add_argument("--done", help="(mode quests) marque une quête accomplie par son id")
    ap.add_argument("--accept", help="(mode quests) marque une quête acceptée par son id")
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
    elif args.mode == "quests":
        bank = questsmod.load_bank(); prog = questsmod.load_progress()
        if args.done:
            if args.done not in prog["done"]: prog["done"].append(args.done)
            questsmod.save_progress(prog); print("Accomplie :", args.done)
        if args.accept:
            if args.accept not in prog["accepted"]: prog["accepted"].append(args.accept)
            questsmod.save_progress(prog); print("Acceptée :", args.accept)
        if not args.done and not args.accept:
            _, data = build_state(cfg)
            print(f"Palier {questsmod.current_tier(bank, prog)} | faites : {len(prog['done'])}/{len(bank['quests'])}\n")
            for q in questsmod.select(bank, prog, {"data": data}, 3):
                print(questsmod.briefing_fr(q, bank)); print()


if __name__ == "__main__":
    main()
