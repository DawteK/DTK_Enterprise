"""
Lecture d'un fichier .craft de KSP 1 (format ConfigNode texte, hiérarchique).
On en tire : nom du vaisseau, version, liste des pièces (par nom de base + nombre),
nombre d'étages, et les ressources embarquées. Enrichi par partsindex si dispo
(titres lisibles, masses, poussée -> masse totale et TWR estimés).

Aucune dépendance externe : parseur ConfigNode maison.
"""
import re
from collections import OrderedDict

import simulateur as sim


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


def read_craft(path, index=None, rss=False):
    """Lit un .craft et renvoie un résumé structuré. index : voir partsindex. Les chiffres viennent de
    simulateur.py, comme partout ailleurs dans DTK."""
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        return summary(f.read(), index, rss)


def ship_name(root):
    """Les plans livrés avec KSP portent « #autoLOC_501228 //#autoLOC_501228 = Kerbal 1 »."""
    return re.sub(r"^#autoLOC_\d+\s*//\s*#autoLOC_\d+\s*=\s*", "", root.get("ship") or "") or "Vaisseau sans nom"


def part_nodes(root):
    parts = root.get("PART", [])
    return [parts] if isinstance(parts, dict) else parts


def summary(text, index=None, rss=False):
    root = parse_confignode(text)
    parts, index = part_nodes(root), index or {}
    counts, stages, resources = OrderedDict(), set(), {}
    for p in parts:
        base = _base_part_name(p.get("part", ""))
        counts[base] = counts.get(base, 0) + 1
        for key in ("istg", "stg"):
            try: stages.add(int(p[key]))
            except (KeyError, TypeError, ValueError): pass
        res = p.get("RESOURCE", [])
        for r in [res] if isinstance(res, dict) else res:
            try: resources[r["name"]] = resources.get(r["name"], 0.0) + float(r["amount"])
            except (KeyError, ValueError): pass
    info = lambda b: index.get(b) or {}
    out = {"ship": ship_name(root), "version": root.get("version", "?"),
           "part_count": sum(counts.values()), "stages": (max(stages) + 1) if stages else None, "resources": resources,
           "parts": [{"name": b, "title": info(b).get("title", b), "category": info(b).get("category", ""), "count": n,
                      "mass": info(b).get("mass"), "maxThrust": info(b).get("maxThrust")} for b, n in counts.items()]}
    # Masse, delta-v et altitude : seulement si toutes les pièces sont connues, sinon les chiffres tromperaient.
    items, unknown = sim.craft_items(parts, index) if index.get("_v") else ([], [])
    if items and not unknown:
        s = sim.study(items, rss, index.get("_dens"), index.get("_aero"))
        first = s["stages"][0] if s["stages"] else {}
        out.update(wet_mass_t=round(s["mass"], 2), thrust_kN=round(first["asl"], 1) if first else None, twr_asl=round(first["twr"], 2) if first else None,
                   dv=round(s["dv"]) if first else None, alt=s.get("alt"))
    return out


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
    if c.get("dv"):
        bits.append(f"delta-v ~{c['dv']} m/s dans le vide")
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
