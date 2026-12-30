"""
Les contrats de la partie : ceux de la carrière KSP d'abord, puis les missions DTK, facultatives.

La carrière du jeu est la seule progression : DTK montre ce que le Centre de contrôle propose ou suit
en ce moment, jamais la suite. Les contrats d'origine sont lus en direct (kRPC), car la sauvegarde ne
contient pas leurs titres ; la dernière liste vue est gardée pour quand KSP est fermé.
Les missions DTK (quests.json) sont écrites à l'avance et viennent de contracts.py.
"""
import json, os, re, time, zlib

import kspfind

HERE = os.path.dirname(os.path.abspath(__file__))
BANK = os.path.join(HERE, "quests.json")
DATA = os.environ.get("DTK_DATA_DIR") or HERE   # l'application Windows range les données du joueur à part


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


OPTIONAL = " (facultatif)"      # dans KSP, le titre dit tout de suite qu'on peut passer son chemin


def title_in_ksp(q):
    return q["title"] + OPTIONAL


def _cache_file(name):
    name += str((kspfind.read_choice().get("fresh") or {}).get(name, ""))   # partie recréée sous le même nom : liste à zéro
    return os.path.join(DATA, "dtk_contrats_%s_%08x.json" % (re.sub(r"[^A-Za-z0-9-]", "_", name)[:40], zlib.crc32(name.encode("utf-8"))))


def _load(name):
    old = (kspfind.read_choice().get("renamed") or {}).get(name)            # dossier renommé dans KSP
    for n in filter(None, (name, old)):
        try:
            with open(_cache_file(n), encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            pass
    return []


class Career:
    """Suit les contrats d'une partie d'une lecture à l'autre, et dit ce qui vient de réussir ou d'échouer."""

    def __init__(self, save_name):
        self.name, self.seen, self.dtk, self.finished = save_name or "", None, None, []

    def watch(self):
        """Les contrats acceptés à la dernière lecture : s'ils disparaissent, le jeu dira comment ils ont fini."""
        return [c["title"] for c in self.seen or [] if c["state"] == "active"]

    def update(self, bank, saved, live=None):
        """saved : contrats DTK de la sauvegarde. live : contrats lus dans le jeu, ou None s'il est fermé.
        Rend (les contrats du moment, ce qui vient de finir)."""
        # Un contrat accepté avant cette règle garde son ancien titre.
        by_title = {t: q for q in bank["quests"] for t in (title_in_ksp(q), q["title"], "Mission clé : " + q["title"])}
        states, ended = {c["id"]: c for c in saved or []}, []
        if live:
            ended = [(by_title.get(c["title"], {}).get("title", c["title"]), c["ok"]) for c in live.get("ended", [])]
            fresh = [dict(c, state=s) for s in ("active", "offered") for c in live[s]]
            if fresh != self.seen:
                self.seen = fresh
                with open(_cache_file(self.name), "w", encoding="utf-8") as f:
                    json.dump(fresh, f, ensure_ascii=False)
        elif self.seen is None:
            self.seen = _load(self.name)
        # La sauvegarde connaît aussi la fin des missions DTK, même sans liaison directe.
        now = {i: (c["state"], c.get("failed", 0)) for i, c in states.items()}
        if self.dtk is not None:
            for q in bank["quests"]:
                (s, f), (s0, f0) = now.get(q["id"], ("", 0)), self.dtk.get(q["id"], ("", 0))
                if (s == "Completed" and s0 != s) or f > f0:
                    ended.append((q["title"], s == "Completed"))
        self.dtk = now

        out, active = [], set()
        for c in self.seen:
            q = by_title.get(c["title"])
            if q and c["state"] == "active":
                active.add(q["id"])
            elif not q:
                out.append({"id": "ksp:" + c["title"], "title": c["title"], "objective": c.get("objective", ""), "state": c["state"], "optional": False,
                            "main": bool(c.get("main")), "steps": c.get("steps", []), "rewards": {"funds": c.get("funds"), "rep": c.get("rep")}})
        for q in bank["quests"]:
            s = states.get(q["id"], {}).get("state")
            if q["id"] in active or (s == "Active" and not live) or (s == "Offered" and not q.get("retired")):
                out.append({"id": q["id"], "title": q["title"], "objective": q["ksp_objective"], "state": "active" if q["id"] in active or s == "Active" else "offered",
                            "optional": True, "main": False, "steps": [], "client": q.get("client", ""), "rewards": {k: q["rewards"].get(k) for k in ("funds", "rep")}})
        out.sort(key=lambda c: (c["state"] != "active", c["optional"], not c["main"]))

        recent = {f["title"] for f in self.finished if time.time() - f["at"] / 1000 < 600}    # kRPC puis la sauvegarde : une seule annonce
        new = [{"title": t, "ok": ok, "at": int(time.time() * 1000) + i} for i, (t, ok) in enumerate(dict(ended).items()) if t not in recent]
        self.finished = (self.finished + new)[-6:]
        return out, new


def summary_fr(contracts, live=True):
    """Ce que l'équipe sait des contrats, sans rien annoncer que le jeu ne propose pas encore."""
    funds = lambda c: f" ({c['rewards']['funds']:.0f} fonds)" if c["rewards"].get("funds") else ""
    def line(c):
        todo = [s["title"] for s in c["steps"] if not s["done"]]
        return f"« {c['title']} »{funds(c)}" + (f", de : {c['client']}" if c.get("client") else "") + (" : reste à faire " + ", ".join(todo[:5]) if todo else " : " + c["objective"] if c["objective"] else "")
    pick = lambda state, optional: [c for c in contracts if c["state"] == state and c["optional"] == optional]
    parts = []
    for label, group in (("Contrats de la carrière KSP acceptés", pick("active", False)), ("Contrats proposés au Centre de contrôle", pick("offered", False)),
                         ("Demandes d'investisseurs acceptées, facultatives", pick("active", True)), ("Demandes d'investisseurs proposées à DTK, facultatives et jamais nécessaires pour avancer", pick("offered", True))):
        if group:
            parts.append(f"{label} : " + " | ".join(line(c) for c in group[:6]) + (f" | et {len(group) - 6} de plus" if len(group) > 6 else ""))
    return ("" if live else "Contrats lus la dernière fois que KSP était ouvert. ") + ". ".join(parts) + "." if parts else ""
