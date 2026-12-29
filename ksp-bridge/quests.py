"""
Banque de quêtes DTK + sélecteur.

La banque (quests.json) est écrite à l'avance : beaucoup de quêtes, rangées par
« directions » RP et par paliers (stage). L'IA/jeu n'invente rien en direct ; il
PIOCHE les quêtes les plus logiques selon ta progression (quêtes faites) et l'état
de ta partie KSP. Les quêtes DTK s'ajoutent aux contrats RP-1, sans les remplacer.

Progression suivie dans dtk_progress.json : {done:[ids], accepted:[ids]}.
"""
import json, os, re, shutil, zlib

import kspfind

HERE = os.path.dirname(os.path.abspath(__file__))
BANK = os.path.join(HERE, "quests.json")
DATA = os.environ.get("DTK_DATA_DIR") or HERE   # l'application Windows range les données du joueur à part
PROGRESS = os.path.join(DATA, "dtk_progress.json")


def has_rss(root):
    """Vraie échelle (Real Solar System) installée ? Les missions visent alors la Terre, la Lune et Mars."""
    return os.path.isdir(os.path.join(root or "", "GameData", "RealSolarSystem"))


def world_text(s, rss):
    """« {base|RSS} » : une valeur par monde. Mun et Kerbin changent aussi de nom dans RSS."""
    s = re.sub(r"\{([^{}|]*)\|([^{}|]*)\}", lambda m: m.group(2 if rss else 1), s)
    return re.sub(r"\bKerbin\b", "la Terre", re.sub(r"\bMun\b", "la Lune", s)) if rss else s


def _world(o, rss):
    if isinstance(o, str):
        return world_text(o, rss)
    if isinstance(o, dict):
        return {k: v if k == "check" else _world(v, rss) for k, v in o.items()}   # « check » : lu par contracts.py
    return [_world(x, rss) for x in o] if isinstance(o, list) else o


def load_bank(path=BANK, rss=False):
    with open(path, "r", encoding="utf-8") as f:
        return _world(json.load(f), rss)


def _progress_file(name):
    name += str((kspfind.read_choice().get("fresh") or {}).get(name, ""))   # partie recréée sous le même nom : missions à zéro
    return os.path.join(DATA, "dtk_progress_%s_%08x.json" % (re.sub(r"[^A-Za-z0-9-]", "_", name)[:40], zlib.crc32(name.encode("utf-8"))))


def progress_path(save_name):
    """Une progression par partie KSP. L'ancien fichier unique revient à la première partie suivie."""
    if not save_name:
        return PROGRESS
    p = _progress_file(save_name)
    old = (kspfind.read_choice().get("renamed") or {}).get(save_name)   # dossier renommé dans KSP
    if old and old != save_name and not os.path.exists(p):
        src = _progress_file(old)
        if os.path.exists(src):
            shutil.copyfile(src, p)
    if not os.path.exists(p) and os.path.exists(PROGRESS):
        os.replace(PROGRESS, p)
    return p


def load_progress(path=PROGRESS):
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                p = json.load(f)
        except (OSError, ValueError):
            p = {}
    else:
        p = {}
    p.setdefault("done", [])
    p.setdefault("accepted", [])
    return p


def save_progress(p, path=PROGRESS):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(p, f, ensure_ascii=False, indent=2)


def _by_id(bank):
    return {q["id"]: q for q in bank["quests"]}


def base_milestone_for(bank, quest):
    """Jalon de carrière du jeu (RP-1/KSP) auquel la quête DTK se rattache, par palier."""
    ms = bank.get("base_milestones", [])
    if not ms:
        return None
    cand = [m for m in ms if m.get("stage", 0) <= quest["stage"]]
    return (cand[-1] if cand else ms[0])


def current_tier(bank, progress):
    """Palier courant = palier le plus haut déjà accompli + 1 (1 par défaut)."""
    idx = _by_id(bank)
    done_stages = [idx[i]["stage"] for i in progress.get("done", []) if i in idx]
    return (max(done_stages) + 1) if done_stages else 1


def available(bank, progress):
    """Quêtes dont tous les prérequis sont faits et qui ne sont pas déjà accomplies."""
    done = set(progress.get("done", []))
    out = []
    for q in bank["quests"]:
        if q["id"] in done:
            continue
        if all(r in done for r in q.get("requires", [])):
            out.append(q)
    return out


def _capability_bonus(q, state):
    """Petit bonus si l'état KSP suggère que la quête est faisable/pertinente maintenant."""
    if not state:
        return 0
    save = (state.get("data") or {}).get("save") or {}
    sits = {v.get("situation") for v in save.get("vessels", [])}
    orbited = "ORBITING" in sits
    b = 0
    # Si le joueur a déjà atteint l'orbite, pousser un peu les quêtes au-delà du suborbital.
    if orbited and q["direction"] != "orbite":
        b += 1
    if not orbited and q["stage"] <= 2:
        b += 1
    return b


def _funds_of(state):
    """Fonds réels KSP, ou None si inconnus."""
    if not state:
        return None
    return ((state.get("data") or {}).get("save") or {}).get("funds")


def select(bank, progress, state=None, n=3):
    """Choisit jusqu'à n quêtes, COHÉRENTES avec la progression réelle :
    - jamais plus d'un palier au-dessus de ce qui est déjà accompli (pas de quête hors de portée) ;
    - quand les fonds réels sont bas, on pousse les quêtes qui rapportent de l'argent ;
    - diversité de directions."""
    tier = current_tier(bank, progress)
    cap = tier + 1                                # cohérence : rien de plus d'un palier au-dessus
    avail = [q for q in available(bank, progress) if q["stage"] <= cap]
    if not avail:                                 # repli : si tout est au-delà du cap, on reprend tout
        avail = available(bank, progress)
    recent_dirs = set()
    acc = set(progress.get("accepted", []))
    idx = _by_id(bank)
    for i in acc:
        if i in idx:
            recent_dirs.add(idx[i]["direction"])
    funds = _funds_of(state)
    short_on_cash = (funds is not None and funds < 20000)

    def score(q):
        s = -abs(q["stage"] - tier) * 3          # proximité du palier
        s += _capability_bonus(q, state)
        if short_on_cash and q.get("rewards", {}).get("funds"):
            s += 1.5                              # à court d'argent -> privilégier ce qui en rapporte
        if q["direction"] in recent_dirs:
            s -= 1                                # éviter de reproposer la même direction
        s -= q["stage"] * 0.1                     # léger biais : avancer dans l'ordre
        return s

    ranked = sorted(avail, key=score, reverse=True)
    chosen, seen_dir = [], set()
    for q in ranked:                              # 1er passage : une par direction
        if q["direction"] in seen_dir:
            continue
        chosen.append(q); seen_dir.add(q["direction"])
        if len(chosen) >= n:
            return chosen
    for q in ranked:                              # 2e passage : compléter si besoin
        if q not in chosen:
            chosen.append(q)
        if len(chosen) >= n:
            break
    return chosen


def briefing_fr(q, bank, short=False):
    d = bank["directions"].get(q["direction"], q["direction"])
    if short:
        return f"[{d}] {q['title']} — {q['ksp_objective']}"
    rw = q.get("rewards", {})
    parts = []
    if rw.get("funds"): parts.append(f"+{rw['funds']} fonds")
    if rw.get("rep"): parts.append(f"+{rw['rep']} réputation")
    if rw.get("science"): parts.append(f"+{rw['science']} science")
    if rw.get("moral"): parts.append(f"+{rw['moral']} moral")
    mstone = base_milestone_for(bank, q)
    mline = f"  S'inscrit dans (jeu de base) : {mstone['title']}\n" if mstone else ""
    return (f"« {q['title']} » [{d}] — proposée par {q['giver']}\n"
            f"  Contexte : {q['rp']}\n"
            f"  Objectif KSP : {q['ksp_objective']}\n"
            + mline +
            f"  Récompenses : {', '.join(parts) or '—'}\n"
            f"  En cas d'échec : {q['consequences_fail']}\n"
            f"  (id: {q['id']})")


def proposals_text(bank, progress, state=None, n=3):
    chosen = select(bank, progress, state, n)
    if not chosen:
        return "", []
    lines = [briefing_fr(q, bank, short=True) for q in chosen]
    return "Missions DTK envisageables : " + " | ".join(lines) + ".", chosen


if __name__ == "__main__":
    import sys
    bank = load_bank(); prog = load_progress()
    if len(sys.argv) > 1 and sys.argv[1] == "--done" and len(sys.argv) > 2:
        qid = sys.argv[2]
        if qid not in prog["done"]:
            prog["done"].append(qid); save_progress(prog)
        print("Marquée accomplie :", qid)
    elif len(sys.argv) > 1 and sys.argv[1] == "--accept" and len(sys.argv) > 2:
        qid = sys.argv[2]
        if qid not in prog["accepted"]:
            prog["accepted"].append(qid); save_progress(prog)
        print("Acceptée :", qid)
    else:
        print(f"Palier courant : {current_tier(bank, prog)} | faites : {len(prog['done'])}/{len(bank['quests'])}\n")
        for q in select(bank, prog, None, 3):
            print(briefing_fr(q, bank)); print()
