"""
Index des pièces : scanne les .cfg de GameData (stock + mods comme RO/RP-1) pour
relier le nom interne d'une pièce (ex. 'liquidEngineLV909') à son vrai titre
('LV-909 "Terrier"'), sa catégorie, sa masse et sa poussée max.

Résultat mis en cache dans parts_index.json pour ne pas re-scanner à chaque fois.
"""
import os, re, json

VERSION = 2   # à augmenter quand on lit de nouveaux champs : l'index est alors reconstruit tout seul
_FIELD = re.compile(r"^\s*(name|title|category|mass|maxThrust|cost|CrewCapacity|TechRequired|TechHidden|bulkheadProfiles|"
                    r"rescaleFactor|node_stack_top|node_stack_bottom)\s*=\s*(.+?)\s*$")
_RESOURCE = re.compile(r"\bRESOURCE\s*\{([^{}]*)\}")
_PROPELLANT = re.compile(r"\bPROPELLANT\s*\{([^{}]*)\}")
_ISP_VAC = re.compile(r"atmosphereCurve\s*\{[^{}]*?key\s*=\s*0\s+([\d.]+)")
_NUM = {"mass": "mass", "maxThrust": "maxThrust", "cost": "cost", "CrewCapacity": "crew"}


def _clean(value):
    """Enlève le commentaire. Les titres traduits du jeu s'écrivent « #autoLOC_1 //#autoLOC_1 = Vrai titre »."""
    left, sep, right = value.partition("//")
    if sep and left.strip().startswith("#autoLOC") and "=" in right:
        return right.split("=", 1)[1].strip()
    return left.strip()


def _in(block, key):
    m = re.search(r"\b" + key + r"\s*=\s*([^\s/]+)", block)
    return m.group(1) if m else None


def _details(block, fields):
    """Ce qu'il faut pour estimer une fusée : réservoirs, moteur, parachute, taille."""
    out = {}
    res = {}
    for r in _RESOURCE.findall(block):
        try: res[_in(r, "name")] = float(_in(r, "maxAmount") or _in(r, "amount") or 0)
        except ValueError: pass
    if res: out["res"] = res
    isp = _ISP_VAC.search(block)
    if isp and "maxThrust" in fields:
        out["isp"] = float(isp.group(1))
        out["fuel"] = sorted({n for n in (_in(x, "name") for x in _PROPELLANT.findall(block)) if n})
    if "ModuleParachute" in block: out["chute"] = True
    if fields.get("TechRequired"): out["tech"] = fields["TechRequired"]
    if fields.get("TechHidden", "").lower() == "true": out["hidden"] = True
    if fields.get("bulkheadProfiles"): out["size"] = fields["bulkheadProfiles"].split(",")[0].strip()
    try:
        top, bottom = (float(fields[k].split(",")[1]) for k in ("node_stack_top", "node_stack_bottom"))
        out["h"] = round(abs(top - bottom) * float(fields.get("rescaleFactor", 1.25)), 2)
    except (KeyError, IndexError, ValueError): pass
    return out


def _iter_part_nodes(text):
    """Rend les blocs PART { ... } d'un .cfg, en suivant la profondeur d'accolades."""
    i, n = 0, len(text)
    while True:
        m = re.search(r"\bPART\b\s*\{", text[i:])
        if not m:
            return
        start = i + m.end()  # juste après '{'
        depth = 1
        j = start
        while j < n and depth:
            ch = text[j]
            if ch == "{": depth += 1
            elif ch == "}": depth -= 1
            j += 1
        yield text[start:j-1]
        i = j


def build_index(gamedata_path, out="parts_index.json"):
    index = {}
    scanned = 0
    for root, _dirs, files in os.walk(gamedata_path):
        for fn in files:
            if not fn.endswith(".cfg"):
                continue
            path = os.path.join(root, fn)
            try:
                with open(path, "r", encoding="utf-8", errors="replace") as f:
                    text = f.read()
            except OSError:
                continue
            if "PART" not in text:
                continue
            for block in _iter_part_nodes(text):
                fields = {}
                for line in block.splitlines():
                    mm = _FIELD.match(line)
                    if mm:
                        fields.setdefault(mm.group(1), _clean(mm.group(2)))
                name = fields.get("name")
                if not name:
                    continue
                # KSP remplace les '_' par '.' dans le nom interne du .craft ; on garde les deux
                key = name.replace("_", ".")
                entry = {"title": fields.get("title", name),
                         "category": fields.get("category", "")}
                for src, dst in _NUM.items():
                    if src in fields:
                        try: entry[dst] = float(fields[src])
                        except ValueError: pass
                entry.update(_details(block, fields))
                index[name] = entry
                index[key] = entry
            scanned += 1
    index["_v"] = VERSION
    with open(out + ".tmp", "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False)
    os.replace(out + ".tmp", out)   # jamais de fichier à moitié écrit pour qui le lit pendant ce temps
    return index, scanned


def load_index(path="parts_index.json"):
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return None
    return None


if __name__ == "__main__":
    import sys
    if len(sys.argv) < 2:
        print("usage: python partsindex.py <chemin GameData>  -> crée parts_index.json")
        raise SystemExit(1)
    idx, n = build_index(sys.argv[1])
    print(f"{len(idx)} entrées depuis {n} fichiers .cfg -> parts_index.json")
