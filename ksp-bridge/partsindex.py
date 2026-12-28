"""
Index des pièces : scanne les .cfg de GameData (stock + mods comme RO/RP-1) pour
relier le nom interne d'une pièce (ex. 'liquidEngineLV909') à son vrai titre
('LV-909 "Terrier"'), sa catégorie, sa masse et sa poussée max.

Résultat mis en cache dans parts_index.json pour ne pas re-scanner à chaque fois.
"""
import os, re, json

_FIELD = re.compile(r"^\s*(name|title|category|mass|maxThrust|PhysicsSignificance)\s*=\s*(.+?)\s*$")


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
                        fields.setdefault(mm.group(1), mm.group(2))
                name = fields.get("name")
                if not name:
                    continue
                # KSP remplace les '_' par '.' dans le nom interne du .craft ; on garde les deux
                key = name.replace("_", ".")
                entry = {"title": fields.get("title", name),
                         "category": fields.get("category", "")}
                if "mass" in fields:
                    try: entry["mass"] = float(fields["mass"])
                    except ValueError: pass
                if "maxThrust" in fields:
                    try: entry["maxThrust"] = float(fields["maxThrust"])
                    except ValueError: pass
                index[name] = entry
                index[key] = entry
            scanned += 1
    with open(out, "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False)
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
