"""
Lecture d'un fichier .craft de KSP 1 (format ConfigNode texte, hiérarchique).
On en tire : nom du vaisseau, version, liste des pièces (par nom de base + nombre),
nombre d'étages, et les ressources embarquées. Enrichi par partsindex si dispo
(titres lisibles, masses, poussée -> masse totale et TWR estimés).

Aucune dépendance externe : parseur ConfigNode maison.
"""
import re
from collections import OrderedDict


def parse_confignode(text):
    """Parse le format ConfigNode de KSP en dict imbriqué.
    Les clés répétées deviennent des listes. Les sous-noeuds (NAME { ... }) aussi."""
    # On tokenise ligne à ligne ; les accolades peuvent être en fin de ligne ou seules.
    tokens = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("//"):
            continue
        # séparer les accolades collées à du texte
        while line:
            if line[0] in "{}":
                tokens.append(line[0]); line = line[1:].strip()
            elif "{" in line or "}" in line:
                i = min([p for p in (line.find("{"), line.find("}")) if p != -1])
                head = line[:i].strip()
                if head:
                    tokens.append(head)
                tokens.append(line[i]); line = line[i+1:].strip()
            else:
                tokens.append(line); line = ""

    pos = 0

    def node():
        nonlocal pos
        d = OrderedDict()
        while pos < len(tokens):
            tok = tokens[pos]
            if tok == "}":
                pos += 1
                break
            # sous-noeud : "NOM" suivi de "{"
            if pos + 1 < len(tokens) and tokens[pos+1] == "{":
                key = tok; pos += 2
                child = node()
                _add(d, key, child)
            elif "=" in tok:
                k, _, v = tok.partition("=")
                _add(d, k.strip(), v.strip())
                pos += 1
            else:
                pos += 1  # jeton isolé sans sens : on saute
        return d

    def _add(d, k, v):
        if k in d:
            if not isinstance(d[k], list):
                d[k] = [d[k]]
            d[k].append(v)
        else:
            d[k] = v

    return node()


def _base_part_name(part_field):
    """'parachuteLarge_4294312400' -> 'parachuteLarge' ; enlève le suffixe d'instance numérique."""
    if not part_field:
        return part_field
    m = re.match(r"^(.*?)[_](\d+)$", part_field)
    return m.group(1) if m else part_field


def read_craft(path, index=None):
    """Lit un .craft et renvoie un résumé structuré.
    index : dict optionnel nom_base -> {title, category, mass, maxThrust} (voir partsindex)."""
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        text = f.read()
    root = parse_confignode(text)

    ship = root.get("ship", "Vaisseau sans nom")
    version = root.get("version", "?")
    parts = root.get("PART", [])
    if isinstance(parts, dict):
        parts = [parts]

    counts = OrderedDict()
    stages = set()
    resources = {}
    for p in parts:
        base = _base_part_name(p.get("part", ""))
        counts[base] = counts.get(base, 0) + 1
        for key in ("istg", "stg"):
            v = p.get(key)
            if v is not None:
                try: stages.add(int(v))
                except ValueError: pass
        res = p.get("RESOURCE", [])
        if isinstance(res, dict): res = [res]
        for r in res:
            name = r.get("name")
            amt = r.get("amount")
            if name and amt:
                try: resources[name] = resources.get(name, 0.0) + float(amt)
                except ValueError: pass

    n_stages = (max(stages) + 1) if stages else None

    enriched = []
    total_mass = 0.0
    total_thrust = 0.0
    for base, n in counts.items():
        info = (index or {}).get(base, {})
        title = info.get("title", base)
        cat = info.get("category", "")
        mass = info.get("mass")
        thr = info.get("maxThrust")
        if mass is not None:
            try: total_mass += float(mass) * n
            except (TypeError, ValueError): pass
        if thr:
            try: total_thrust += float(thr) * n
            except (TypeError, ValueError): pass
        enriched.append({"name": base, "title": title, "category": cat, "count": n,
                         "mass": mass, "maxThrust": thr})

    # On ne donne masse/TWR que si des pièces ont vraiment été reconnues (sinon valeurs trompeuses).
    have_mass = (index is not None) and (total_mass > 0)
    # masse des ressources (approx : densités standard carburant KSP ~ 5 kg/u LF/Ox)
    res_mass = 0.0
    for name, amt in resources.items():
        res_mass += amt * _RES_DENSITY.get(name, 0.0)
    wet_mass = (total_mass + res_mass) if have_mass else None

    twr = None
    if wet_mass and total_thrust:
        twr = round(total_thrust / (wet_mass * 9.81), 2)

    return {
        "ship": ship, "version": version,
        "part_count": sum(counts.values()),
        "stages": n_stages,
        "parts": enriched,
        "resources": resources,
        "dry_mass_t": round(total_mass, 2) if have_mass else None,
        "wet_mass_t": round(wet_mass, 2) if wet_mass else None,
        "thrust_kN": round(total_thrust, 1) if total_thrust else None,
        "twr_asl": twr,
    }


# densités (t par unité) des ressources courantes de KSP stock
_RES_DENSITY = {
    "LiquidFuel": 0.005, "Oxidizer": 0.005, "MonoPropellant": 0.004,
    "SolidFuel": 0.0075, "XenonGas": 0.0001, "Ore": 0.010,
}


def summary_fr(c):
    """Résumé court et lisible, prêt à injecter dans un prompt RP (français)."""
    bits = [f"Vaisseau « {c['ship']} » : {c['part_count']} pièces"]
    if c.get("stages"):
        bits.append(f"{c['stages']} étage(s)")
    if c.get("wet_mass_t"):
        bits.append(f"masse ~{c['wet_mass_t']} t")
    if c.get("thrust_kN"):
        bits.append(f"poussée ~{c['thrust_kN']} kN")
    if c.get("twr_asl"):
        bits.append(f"TWR décollage ~{c['twr_asl']}")
    head = ", ".join(bits) + "."
    # top pièces par catégorie lisible
    tops = sorted(c["parts"], key=lambda p: -p["count"])[:8]
    lst = "; ".join(f"{p['count']}× {p['title']}" for p in tops)
    return head + " Pièces principales : " + lst + "."


if __name__ == "__main__":
    import sys, json
    if len(sys.argv) > 1:
        print(json.dumps(read_craft(sys.argv[1]), ensure_ascii=False, indent=2))
    else:
        print("usage: python craft.py chemin/vers/fichier.craft")
