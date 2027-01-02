"""
Lecture du fichier de sauvegarde KSP (persistent.sfs) : fonds, science, réputation,
et la liste des vaisseaux existants avec leur situation. Marche même sans kRPC :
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


def _split(text):
    """Un bloc : (ses propres lignes, {sous-bloc: contenu}), sans descendre plus bas."""
    own, subs, i = "", {}, 0
    for m in re.finditer(r"([^\s{}]+)\s*\{", text):
        if m.start() < i:
            continue       # à l'intérieur du sous-bloc précédent
        own += text[i:m.start()]
        depth, j = 1, m.end()
        while j < len(text) and depth:
            depth += {"{": 1, "}": -1}.get(text[j], 0); j += 1
        subs[m.group(1)], i = text[m.end():j-1], j
    return own + text[i:], subs


# Les premières de la carrière, telles que KSP les date (scénario ProgressTracking) : nœuds généraux, puis nœuds d'un astre.
_FIRSTS = {"FirstLaunch", "FirstCrewToSurvive", "ReachedSpace"}
_BODY_FIRSTS = {"Flyby", "Orbit", "Escape", "Suborbit", "Landing", "Splashdown", "ReturnFromFlyBy", "ReturnFromOrbit", "ReturnFromSurface",
                "Rendezvous", "Docking", "Spacewalk", "SurfaceEVA", "FlagPlant", "StationConstruction", "BaseConstruction"}

def _progress(block):
    out = []
    def add(what, body, node):
        top, sub = _split(node)
        dates = [d for d in (_num(top, k) for k in ("completed", "completedManned", "completedUnmanned")) if d is not None]
        if dates:
            out.append({"what": what, "body": body, "ut": min(dates), "vessel": _first(sub.get("vessel", ""), "name") or "", "crew": re.findall(r"(?m)^\s*crews\s*=\s*(.+?)\s*$", sub.get("crew", ""))})
    for prog in _blocks(block, "Progress"):
        for name, node in _split(prog)[1].items():
            if name in _FIRSTS: add(name, "", node)
            elif not name.startswith("Records"):
                for what, sub in _split(node)[1].items():
                    if what in _BODY_FIRSTS: add(what, name, sub)
        break
    return sorted(out, key=lambda f: f["ut"])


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


def _radio(vessel):
    """Position, orbite (angles en degrés, anomalie moyenne en radians) et antennes d'un engin : [pièce, peut émettre]."""
    orbit = next(_blocks(vessel, "ORBIT"), "")
    out = {k: _num(vessel, k) for k in ("lat", "lon", "alt")}
    out.update({k.lower(): _num(orbit, k) for k in ("SMA", "ECC", "INC", "LPE", "MNA", "EPH", "REF")})
    out["comm"] = [[_first(p, "name"), (_first(m, "canComm") or "True").lower() != "false"] for p in _blocks(vessel, "PART")
                   for m in _blocks(p, "MODULE") if (_first(m, "name") or "").startswith("ModuleDataTransmitter")]
    return out


def read_save(path, max_vessels=40):
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        text = f.read()

    out = {"mode": _first(text[:20000], "Mode") or ""}
    # Compteur de lancements du jeu : le prochain numéro qu'il donnera. Chaque pièce en porte un aussi, d'où la recherche dans l'en-tête seul.
    out["launch_id"] = _num(re.split(r"\b(?:PARAMETERS|SCENARIO|FLIGHTSTATE)\b", text, maxsplit=1)[0], "launchID")
    # Fonds / science / réputation : on cible le bon SCENARIO pour éviter les faux positifs
    for block in _blocks(text, "SCENARIO"):
        nm = _first(block, "name")
        if nm == "Funding" and out.get("funds") is None:
            out["funds"] = _num(block, "funds")
        elif nm == "ResearchAndDevelopment" and out.get("science") is None:
            out["science"] = _num(block, "sci")
            # Pièces débloquées : chaque technologie recherchée liste les siennes. Absent en Bac à sable.
            out["parts"] = sorted({m.strip() for t in _blocks(block, "Tech")
                                   for m in re.findall(r"^\s*part\s*=\s*(.+)$", t, re.M)})
            # Selon la difficulté, une technologie recherchée donne ses pièces sans achat, même non listées ici.
            if re.search(r"(?mi)^\s*BypassEntryPurchaseAfterResearch\s*=\s*True", text):
                out["techs"] = sorted({_first(t, "id") for t in _blocks(block, "Tech") if _first(t, "id")})
        elif nm == "ScenarioUpgradeableFacilities":      # niveau des bâtiments : 0, 0.5 ou 1
            out["sites"] = {k: _num(b, "lvl") for k in ("LaunchPad", "VehicleAssemblyBuilding") for b in _blocks(block, "SpaceCenter/" + k)}
        elif nm == "ProgressTracking":
            out["firsts"] = _progress(block)
        elif nm == "Reputation" and out.get("reputation") is None:
            rep = _num(block, "rep")   # le nom réel dans persistent.sfs
            out["reputation"] = rep if rep is not None else _num(block, "reputation")

    active_idx = None
    vessels = []
    # Le réseau : où est chaque engin, quelles antennes il porte et si elles sont déployées (commnet.py). Coupé dans la difficulté ?
    net = out["net"] = {"ut": None, "on": (_first(text, "EnableCommNet") or "True").lower() != "false", "craft": []}
    for fs in _blocks(text, "FLIGHTSTATE"):
        ai = _first(fs, "activeVessel")
        out["ut"] = net["ut"] = _num(fs, "UT")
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
            net["craft"].append(dict(vessels[-1], **_radio(vb)))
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

    # Contrats DTK (DTK_<id>). KSP range les contrats finis dans CONTRACT_FINISHED, et Contract Configurator
    # garde ses offres dans son propre scénario. Une mission reprise après un échec y est plusieurs fois :
    # on rend son état le plus utile, et le nombre d'échecs.
    order = ["Completed", "Active", "Offered", "Failed", "DeadlineExpired"]
    best, failed = {}, {}
    for cs in [*_blocks(text, "CONTRACTS"), *(b for b in _blocks(text, "SCENARIO") if _first(b, "name") == "ContractPreLoader")]:
        for c in [*_blocks(cs, "CONTRACT"), *_blocks(cs, "CONTRACT_FINISHED")]:
            m, state = re.search(r"(?m)^\s*subtype\s*=\s*DTK_(\w+)", c), _first(c, "state")
            if not m or state not in order:
                continue
            qid = m.group(1)
            if qid not in best or order.index(state) < order.index(best[qid]):
                best[qid] = state
            if state in ("Failed", "DeadlineExpired"):
                failed[qid] = failed.get(qid, 0) + 1
    out["contracts"] = [dict({"id": i, "state": s}, **({"failed": failed[i]} if i in failed else {})) for i, s in best.items()]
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
    econ = []
    if s.get("funds") is not None: econ.append(f"caisse {s['funds']:.0f} $")
    if s.get("science") is not None: econ.append(f"science {s['science']:.0f}")
    if s.get("reputation") is not None: econ.append(f"réputation {s['reputation']:.0f}")
    if econ:
        bits.append("Programme : " + ", ".join(econ))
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
