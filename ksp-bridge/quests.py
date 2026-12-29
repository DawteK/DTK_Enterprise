"""
Banque de quêtes DTK + sélecteur.

La banque (quests.json) est écrite à l'avance : une campagne en chapitres. Chaque chapitre a
une mission clé (« key ») qui ouvre le suivant ; les autres sont facultatives. L'IA n'invente
rien : elle présente d'abord ce qui est accepté dans KSP, puis la prochaine mission clé.
Les quêtes DTK s'ajoutent aux contrats du jeu, sans les remplacer.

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


def is_key(bank, q):
    return bank["chapters"][q["chapter"] - 1]["key"] == q["id"]


def states(state):
    """L'état des contrats DTK dans KSP, par mission : {id: "Active"}."""
    save = ((state or {}).get("data") or {}).get("save") or {}
    return {c["id"]: c.get("state") for c in save.get("contracts") or []}


def with_save(progress, state):
    """La progression, complétée tout de suite par les contrats réussis dans la sauvegarde."""
    new = [i for i, s in states(state).items() if s == "Completed" and i not in progress["done"]]
    return dict(progress, done=progress["done"] + new)


def available(bank, progress):
    """Quêtes dont tous les prérequis sont faits et qui ne sont pas déjà accomplies."""
    done = set(progress.get("done", []))
    return [q for q in bank["quests"] if q["id"] not in done and done.issuperset(q["requires"])]


def current_chapter(bank, progress):
    """Le premier chapitre dont la mission clé reste à réussir, ou le dernier quand tout est ouvert."""
    return next((c for c in bank["chapters"] if c["key"] not in progress["done"]), bank["chapters"][-1])


def path_to(bank, qid, done):
    """Ce qu'il reste à réussir pour débloquer une mission, elle comprise."""
    if qid in done:
        return set()
    return {qid}.union(*(path_to(bank, r, done) for r in _by_id(bank)[qid]["requires"]))


def campaign(bank, progress):
    """L'avancement par chapitre, tel que la page l'affiche."""
    now, done = current_chapter(bank, progress), set(progress["done"])
    out = []
    for c in bank["chapters"]:
        ids = [q["id"] for q in bank["quests"] if q["chapter"] == c["n"]]
        out.append({"n": c["n"], "title": c["title"], "key": _by_id(bank)[c["key"]]["title"], "total": len(ids),
                    "done": len(done.intersection(ids)), "open": c["n"] <= now["n"]})
    return {"chapter": now["n"], "chapters": out}


def select(bank, progress, state=None, n=3):
    """Les n missions à montrer : celles acceptées dans KSP (toutes), puis la suite de la mission clé
    du chapitre, puis les facultatives, en commençant par le chapitre en cours."""
    ks, now = states(state), current_chapter(bank, progress)
    active = [q for q in bank["quests"] if ks.get(q["id"]) == "Active"]
    main = path_to(bank, now["key"], set(progress["done"]))
    funds = (((state or {}).get("data") or {}).get("save") or {}).get("funds")
    short = funds is not None and funds < 20000        # à court d'argent : ce qui rapporte le plus d'abord
    rest = [q for q in available(bank, progress) if q not in active]
    rest.sort(key=lambda q: (q["id"] not in main, -q["chapter"], -q["rewards"]["funds"] if short else 0))
    return active + rest[:max(0, n - len(active))]


def place_fr(bank, q):
    """La place d'une mission dans la campagne. Le même texte sert dans KSP et dans DTK."""
    c = bank["chapters"][q["chapter"] - 1]
    if not is_key(bank, q):
        return f"Mission facultative du chapitre {c['n']}, « {c['title']} »."
    if c["n"] == len(bank["chapters"]):
        return f"Mission clé du chapitre {c['n']}, « {c['title']} » : le sommet de la campagne."
    return f"Mission clé du chapitre {c['n']}, « {c['title']} » : la réussir ouvre le chapitre {c['n'] + 1}, « {bank['chapters'][c['n']]['title']} »."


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
    return (f"« {q['title']} » [{d}] — proposée par {q['giver']}\n"
            f"  Contexte : {q['rp']}\n"
            f"  Objectif KSP : {q['ksp_objective']}\n"
            f"  {place_fr(bank, q)}\n"
            f"  Récompenses : {', '.join(parts) or '—'}\n"
            f"  En cas d'échec : {q['consequences_fail']}\n"
            f"  (id: {q['id']})")


def proposals_text(bank, progress, state=None, n=3):
    chosen = select(bank, progress, state, n)
    if not chosen:
        return "", []
    ks, now, done = states(state), current_chapter(bank, progress), set(progress["done"])
    tag = lambda q: {"Active": "ACCEPTÉE dans KSP", "Offered": "offerte au Centre de contrôle de KSP"}.get(ks.get(q["id"]), "pas encore acceptée")
    lines = [f"{briefing_fr(q, bank, short=True)} ({tag(q)}{', mission clé' if is_key(bank, q) else ''})" for q in chosen]
    return (f"Campagne DTK : chapitre {now['n']} sur {len(bank['chapters'])}, « {now['title']} », {len(done)} mission{'s' if len(done) > 1 else ''} réussie{'s' if len(done) > 1 else ''} sur {len(bank['quests'])}. "
            f"Mission clé à réussir pour avancer : « {_by_id(bank)[now['key']]['title']} ». Missions du moment : " + " | ".join(lines)), chosen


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
        print(f"Chapitre en cours : {current_chapter(bank, prog)['n']} | faites : {len(prog['done'])}/{len(bank['quests'])}\n")
        for q in select(bank, prog, None, 3):
            print(briefing_fr(q, bank)); print()
