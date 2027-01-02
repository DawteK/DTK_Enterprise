"""
Lecture du fichier de sauvegarde KSP (persistent.sfs) : mode de jeu (Carrière /
Science / Bac à sable), fonds, science, réputation, arbre techno débloqué
(nœuds + pièces), et la liste des vaisseaux existants avec leur situation. Marche même sans kRPC :
c'est la source "tous les fichiers / en direct" quand le jeu écrit sa sauvegarde.

Extraction par balayage ciblé (pas de parse complet du fichier, qui peut faire plusieurs Mo).
"""
import re


def _blocks(text, name):
    """Rend le contenu de chaque bloc `name { ... }` en suivant la profondeur d'accolades."""
    i, n = 0, len(text)
    pat = re.compile(r"\b" + re.escape(name) + r"\b\s*\{")
    while True:
        m = pat.search(text, i)
        if not m:
            return
        start = m.end()
        depth, j = 1, start
        while j < n and depth:
            c = text[j]
            if c == "{": depth += 1
            elif c == "}": depth -= 1
            j += 1
        yield text[start:j-1]
        i = j


def _first(text, key):
    m = re.search(r"(?m)^\s*" + re.escape(key) + r"\s*=\s*(.+?)\s*$", text)
    return m.group(1) if m else None


def _num(text, key):
    v = _first(text, key)
    if v is None:
        return None
    try:
        return float(v)
    except ValueError:
        return None


# Modes KSP -> code normalisé + libellé FR.
_MODE_MAP = {
    "CAREER": ("CAREER", "Carrière"),
    "SCIENCE_SANDBOX": ("SCIENCE", "Science"),
    "SANDBOX": ("SANDBOX", "Bac à sable"),
}


def _read_mode(text):
    """Mode de jeu lu dans le bloc GAME (clé `Mode`), ou None si introuvable."""
    for gb in _blocks(text, "GAME"):
        raw = _first(gb, "Mode")
        if raw:
            code, label = _MODE_MAP.get(raw.strip().upper(), (None, None))
            if code:
                return {"code": code, "label": label, "raw": raw.strip()}
        break  # le premier bloc GAME porte le mode
    return None


def _read_tech(rd_text):
    """Arbre techno débloqué, lu dans le SCENARIO ResearchAndDevelopment.
    Chaque nœud acheté y figure comme un bloc `Tech { id = ... part = ... }`.
    On renvoie la liste des nœuds et la liste des pièces réellement débloquées
    (pour répondre, plus tard, à « as-tu la pièce ? » sans inventer)."""
    nodes, parts = [], []
    for tb in _blocks(rd_text, "Tech"):
        tid = _first(tb, "id")
        if not tid:
            continue
        nodes.append(tid.strip())
        for m in re.finditer(r"(?m)^\s*part\s*=\s*(.+?)\s*$", tb):
            parts.append(m.group(1).strip())
    uniq_parts = sorted(set(parts))
    return {
        "nodes": sorted(set(nodes)),
        "node_count": len(set(nodes)),
        "parts": uniq_parts,
        "part_count": len(uniq_parts),
    }


def read_save(path, max_vessels=40):
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        text = f.read()

    out = {}
    # Mode de jeu : Carrière / Science / Bac à sable. Lu dans le bloc GAME (clé `Mode`).
    # C'est ce qui décide ce qui compte : en Carrière tout pèse (fonds, science, réputation),
    # en Science seule la science est une contrainte, en Bac à sable rien n'est limité.
    out["mode"] = _read_mode(text)

    # Fonds / science / réputation : on cible le bon SCENARIO pour éviter les faux positifs
    for block in _blocks(text, "SCENARIO"):
        nm = _first(block, "name")
        if nm == "Funding" and out.get("funds") is None:
            out["funds"] = _num(block, "funds")
        elif nm == "ResearchAndDevelopment" and out.get("science") is None:
            out["science"] = _num(block, "sci")
            out["tech"] = _read_tech(block)
        elif nm == "Reputation" and out.get("reputation") is None:
            out["reputation"] = _num(block, "reputation")

    # Repli si le mode n'a pas été lu explicitement : on déduit des modules présents.
    # (Funding n'existe qu'en Carrière ; R&D existe en Carrière et en Science ; rien en Bac à sable.)
    if out.get("mode") is None:
        if out.get("funds") is not None:
            out["mode"] = {"code": "CAREER", "label": "Carrière", "raw": None}
        elif out.get("science") is not None:
            out["mode"] = {"code": "SCIENCE", "label": "Science", "raw": None}
        else:
            out["mode"] = {"code": "SANDBOX", "label": "Bac à sable", "raw": None}

    active_idx = None
    vessels = []
    for fs in _blocks(text, "FLIGHTSTATE"):
        ai = _first(fs, "activeVessel")
        if ai is not None:
            try: active_idx = int(ai)
            except ValueError: pass
        for i, vb in enumerate(_blocks(fs, "VESSEL")):
            if len(vessels) >= max_vessels:
                break
            vessels.append({
                "name": _first(vb, "name") or "sans nom",
                "type": _first(vb, "type") or "",
                "situation": (_first(vb, "sit") or "").upper(),
            })
        break  # un seul FLIGHTSTATE
    out["vessels"] = vessels
    if active_idx is not None and 0 <= active_idx < len(vessels):
        out["active_vessel"] = vessels[active_idx]["name"]

    # Roster des Kerbals (astronautes) : nom, métier, état (vivant / en mission / mort).
    crew = []
    for roster in _blocks(text, "ROSTER"):
        for kb in _blocks(roster, "KERBAL"):
            ktype = (_first(kb, "type") or "").strip()
            if ktype not in ("Crew", "Tourist"):
                continue  # on ignore Applicant/Unowned (pas encore recrutés)
            crew.append({
                "name": _first(kb, "name") or "Kerbal",
                "trait": (_first(kb, "trait") or "").strip(),      # Pilot / Engineer / Scientist / Tourist
                "state": (_first(kb, "state") or "").strip(),      # Available / Assigned / Dead / Missing
                "type": ktype,
            })
        break  # un seul ROSTER
    out["crew"] = crew

    # Contrats : état des contrats DTK (ceux nommés DTK_<id>) dans le système de contrats.
    contracts = []
    seen = set()
    for cs in _blocks(text, "CONTRACTS"):
        for c in _blocks(cs, "CONTRACT"):
            m = re.search(r"DTK_([A-Za-z0-9_]+)", c)
            if not m:
                continue
            qid = m.group(1)
            state = (_first(c, "state") or "").strip()
            key = (qid, state)
            if key in seen:
                continue
            seen.add(key)
            contracts.append({"id": qid, "state": state})
    out["contracts"] = contracts
    return out


_SIT_FR = {
    "PRELAUNCH": "sur le pas de tir", "FLYING": "en vol", "SUB_ORBITAL": "suborbital",
    "ORBITING": "en orbite", "ESCAPING": "en échappement", "LANDED": "posé",
    "SPLASHED": "amerri", "DOCKED": "amarré",
}


def summary_fr(s):
    if not s:
        return ""
    bits = []
    mode = s.get("mode")
    if mode and mode.get("label"):
        bits.append(f"Mode de jeu : {mode['label']}")
    econ = []
    if s.get("funds") is not None: econ.append(f"fonds {s['funds']:.0f}")
    if s.get("science") is not None: econ.append(f"science {s['science']:.0f}")
    if s.get("reputation") is not None: econ.append(f"réputation {s['reputation']:.0f}")
    if econ:
        bits.append("Programme : " + ", ".join(econ))
    tech = s.get("tech")
    if tech and tech.get("node_count"):
        bits.append(f"Techno : {tech['node_count']} nœuds débloqués, {tech['part_count']} pièces disponibles")
    vs = s.get("vessels", [])
    if vs:
        flying = [v for v in vs if v["situation"] in ("ORBITING", "FLYING", "SUB_ORBITAL", "ESCAPING", "DOCKED")]
        bits.append(f"{len(vs)} vaisseau(x) enregistré(s)" + (f", dont {len(flying)} en vol" if flying else ""))
        show = (flying or vs)[:6]
        bits.append("notamment : " + "; ".join(
            f"{v['name']} ({_SIT_FR.get(v['situation'], v['situation'].lower() or '—')})" for v in show))
    crew = s.get("crew", [])
    if crew:
        living = [k for k in crew if k["state"] not in ("Dead", "Missing")]
        lost = [k for k in crew if k["state"] in ("Dead", "Missing")]
        assigned = [k for k in living if k["state"] == "Assigned"]
        cb = f"Astronautes : {len(living)} actif(s)"
        if assigned:
            cb += f", dont {len(assigned)} en mission"
        bits.append(cb)
        if lost:
            bits.append("DEUIL à " + "l'entreprise : " + ", ".join(k["name"] for k in lost) + " perdu(s) en mission")
    return ". ".join(bits) + ("." if bits else "")


if __name__ == "__main__":
    import sys, json
    if len(sys.argv) > 1:
        s = read_save(sys.argv[1])
        print(json.dumps(s, ensure_ascii=False, indent=2))
        print(summary_fr(s))
    else:
        print("usage: python save.py chemin/vers/persistent.sfs")
