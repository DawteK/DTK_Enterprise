"""
Index des pièces : ce que vaut chaque pièce dans CETTE installation de KSP (masse, réservoirs,
poussée, impulsion, séparateur, parachute, prix, titres français et anglais).

La source la plus sûre est GameData/ModuleManager.ConfigCache : Module Manager y range les pièces
telles que le jeu les charge, modifications des mods comprises. Sans ce fichier, on lit les .cfg.
La traînée vient de deux fichiers du jeu : PartDatabase.cfg (forme de chaque pièce) et Physics.cfg.
Résultat gardé dans parts_index.json, refait seulement quand la source change.
"""
import json, os, re, time

VERSION = 7   # à augmenter quand on lit de nouveaux champs : l'index est alors reconstruit tout seul
CACHE = "ModuleManager.ConfigCache"
_WANT = ("PART", "RESOURCE_DEFINITION", "Localization")
_BRACE = re.compile(r"([{}])")
# Ces modules changent masse, carburant ou poussée pièce par pièce : la fiche ne dit alors pas tout.
_VARY = ("ModuleB9PartSwitch", "ModuleFuelTanks", "ModuleEngineConfigs", "ProceduralPart", "FSfuelSwitch", "InterstellarFuelSwitch")


class Node:
    __slots__ = ("tag", "v", "c")

    def __init__(self, tag):
        self.tag, self.v, self.c = tag, {}, []

    def get(self, key, default=None):
        return self.v.get(key, default)

    def num(self, key, default=None):
        try: return float(self.v[key])
        except (KeyError, ValueError): return default

    def all(self, tag):
        return [c for c in self.c if c.tag == tag]


def nodes(text):
    """Les blocs utiles d'un fichier KSP. Le commentaire d'un titre est gardé : KSP y écrit le nom anglais."""
    stack, pending, skip = [], "", 0
    for raw in text.splitlines():
        s = raw.strip()
        if not s or s.startswith("//"):
            continue
        s, _, note = s.partition("//")
        for tok in _BRACE.split(s) if "{" in s or "}" in s else (s,):
            tok = tok.strip()
            if not tok:
                continue
            if tok == "{":
                if stack or (not skip and pending in _WANT):
                    n = Node(pending)
                    if stack: stack[-1].c.append(n)
                    stack.append(n)
                elif pending != "UrlConfig":      # enveloppe de Module Manager : on regarde dedans
                    skip += 1
                pending = ""
            elif tok == "}":
                if stack:
                    n = stack.pop()
                    if not stack: yield n
                elif skip:
                    skip -= 1
            elif "=" in tok:
                if stack:
                    k, _, v = tok.partition("=")
                    k = k.strip()
                    stack[-1].v.setdefault(k, v.strip())
                    if k == "title" and "=" in note:
                        stack[-1].v["title_en"] = note.split("=", 1)[1].strip()
                    elif k == "key":              # courbes : plusieurs lignes du même nom
                        stack[-1].c.append(v.strip())
            else:
                pending = tok


def _curve(engine):
    """Impulsion selon la pression : [[0, vide], [1, niveau de la mer], ...]."""
    for c in engine.c:
        if isinstance(c, Node) and c.tag == "atmosphereCurve":
            points = []
            for raw in c.c:
                if not isinstance(raw, str):
                    continue
                try:
                    values = [float(x) for x in raw.split()[:2]]
                except (TypeError, ValueError):
                    continue
                if len(values) == 2 and all(map(lambda x: x > 0, (values[1],))) and values[0] >= 0:
                    points.append(values)
            points.sort(key=lambda x: x[0])
            # Une courbe exploitable doit contenir au moins deux pressions distinctes.
            if len(points) < 2 or any(b[0] <= a[0] for a, b in zip(points, points[1:])):
                return []
            return points
    return []


def _entry(p, words):
    plain = lambda t: re.sub(r"\\u([0-9a-fA-F]{4})", lambda m: chr(int(m.group(1), 16)), t or "").strip()
    title, en = plain(words(p.get("title", ""))) or plain(p.get("title_en")) or p.get("name"), plain(p.get("title_en"))
    out = {"title": title, "category": p.get("category", "")}
    if en and en != title: out["en"] = en
    for src, dst in (("mass", "mass"), ("cost", "cost"), ("CrewCapacity", "crew")):
        if p.num(src) is not None: out[dst] = p.num(src)
    res = {r.get("name"): r.num("maxAmount", r.num("amount", 0)) for r in p.all("RESOURCE") if r.get("name")}
    if res: out["res"] = res
    mods = p.all("MODULE")
    names = [m.get("name", "") for m in mods]
    for m in mods:
        if not m.get("name", "").startswith("ModuleEngines") or "isp" in out or m.num("maxThrust") is None:
            continue
        mix = {x.get("name"): x.num("ratio", 1.0) for x in m.all("PROPELLANT") if x.get("name")}
        curve = _curve(m)
        if "IntakeAir" in mix:
            out["air"] = True                     # réacteur : sa poussée dépend de l'air et de la vitesse
            continue
        if len(curve) < 2 or curve[0][1] <= 0:
            out["engine_incomplete"] = True       # moteur détecté, données de performance insuffisantes
            continue
        out.update(maxThrust=m.num("maxThrust"), isp=curve[0][1], curve=curve, mix=mix, fuel=sorted(mix))
        if m.get("stageSeparationMotor", "").lower() == "true": out["sepmotor"] = True
    if "isp" in out: out.pop("air", None)
    if "ModuleParachute" in names or "RealChuteModule" in names: out["chute"] = True
    drag = [m.num("fullyDeployedDrag") for m in mods if m.get("name") == "ModuleParachute"]
    if drag and None not in drag and max(drag) < 300: out["drogue"] = True      # il freine de haut, il ne pose pas (170 et 100, contre 500 pour les autres)
    if "ModuleCommand" in names: out["cmd"] = True
    # Un bouclier sait aussi se larguer, mais cette étape est coupée d'origine : ce n'est pas un séparateur.
    cut = next((m for m in mods if m.get("name") == "ModuleDecouple"), None)
    if cut: out["dec" if cut.get("stagingEnabled", "").lower() != "false" else "dec_off"] = "pile"
    if "ModuleAnchoredDecoupler" in names: out["dec"] = "cote"
    if "LaunchClamp" in names: out["clamp"] = True
    radio = [[m.num("antennaPower", 0), m.get("antennaType", "DIRECT").upper()] for m in mods if m.get("name", "").startswith("ModuleDataTransmitter")]
    if radio: out["antenna"] = max(radio, key=lambda r: (r[1] == "RELAY", r[0]))
    if any(n in _VARY for n in names): out["vary"] = True
    if p.get("TechRequired"): out["tech"] = p.get("TechRequired")
    if p.get("TechHidden", "").lower() == "true": out["hidden"] = True
    prof = [x.strip() for x in p.get("bulkheadProfiles", "").split(",") if x.strip()]
    if prof: out["size"], out["prof"] = prof[0], [x for x in prof if x != "srf"]
    _geometry(p, out)
    for m in mods:
        if m.get("name") in ("ModuleLiftingSurface", "ModuleControlSurface"): out["lift"] = m.num("deflectionLiftCoeff", 0)
    for key, name in (("shield", "ModuleAblator"), ("gimbal", "ModuleGimbal"), ("wheel", "ModuleReactionWheel")):
        if name in names: out[key] = True
    return out


def _geometry(p, out):
    """Les points d'attache, en mètres depuis l'origine de la pièce : position écrite × scale × rescaleFactor (1,25 par défaut).
    Règle vérifiée au millimètre sur des vaisseaux enregistrés par KSP (tests/test_plans.py)."""
    k, nodes, look = p.num("scale", 1.0) * p.num("rescaleFactor", 1.25), {}, {}
    for m in p.all("MODULE"):          # l'aspect d'origine d'une pièce peut déplacer ses points : c'est celui qui sort de l'atelier
        if m.get("name") != "ModulePartVariants": continue
        forms = m.all("VARIANT")
        form = next((v for v in forms if v.get("name") == m.get("baseVariant")), forms[0] if forms else None)
        for x in form.all("NODES") if form else []: look.update(x.v)
    for key, v in {**p.v, **look}.items():
        if not key.startswith("node_stack_") and key != "node_attach": continue
        try: x = [float(n) for n in v.split(",")]
        except ValueError: continue
        if len(x) < 3: continue
        at = [round(n * k, 4) for n in x[:3]]
        if key == "node_attach": out["srf"] = at
        else: nodes[key[11:]] = at + [int(x[6]) if len(x) > 6 else None]
    if nodes: out["nodes"] = nodes
    if "top" in nodes and "bottom" in nodes: out["h"] = round(abs(nodes["top"][1] - nodes["bottom"][1]), 2)
    rules = [x.strip() for x in p.get("attachRules", "").split(",")]
    if len(rules) >= 4: out["rules"] = [x == "1" for x in rules[:4]]      # empilable, posable sur un flanc, accepte une pile, accepte un flanc


def _curves(text):
    """Physics.cfg : les courbes de traînée du jeu, [[mach, valeur, pente avant, pente après], ...]"""
    out = {}
    for tag, body in re.findall(r"(?m)^\s*DRAG_(\w+)[^\n{]*\n\s*\{([^{}]*)\}", text):
        try: out[tag] = [[float(x) for x in k.split()] for k in re.findall(r"key\s*=\s*([^\n/]+)", body)]
        except ValueError: pass
    m = [re.search(r"(?m)^\s*%s\s*=\s*([\d.]+)" % k, text) for k in ("dragMultiplier", "dragCubeMultiplier")]
    need = {"TIP", "SURFACE", "TAIL", "MULTIPLIER", "CD", "CD_POWER", "PSEUDOREYNOLDS"}
    ok = all(m) and need <= set(out) and all(len(k) == 4 for t in need for k in out[t])
    return dict(out, k=float(m[0].group(1)) * float(m[1].group(1))) if ok else None


def _cubes(text):
    """PartDatabase.cfg : pour chaque pièce, surface et traînée de ses six faces (X, X-, haut, bas, Z, Z-)."""
    out, boxes = {}, {}
    for url, body in re.findall(r"(?m)^\s*url\s*=\s*(\S+)\s*\n\s*DRAG_CUBE\s*\{([^{}]*)\}", text):
        cubes = {}
        for name, nums in re.findall(r"cube\s*=\s*([^,\n]*),([^\n]*)", body):
            try: v = [float(x) for x in nums.split(",")]
            except ValueError: continue
            if len(v) >= 18: cubes.setdefault(name.strip(), [round(v[i], 3) for f in range(6) for i in (f * 3, f * 3 + 1)])
            if len(v) >= 24: boxes.setdefault(url.rsplit("/", 1)[-1].replace("_", "."), [round(x, 3) for x in v[18:24]])      # centre et taille réelle
        best = next((cubes[n] for n in ("Default", "Clean", "0", "PACKED") if n in cubes), next(iter(cubes.values()), None))
        if best: out[url.rsplit("/", 1)[-1].replace("_", ".")] = best
    return out, boxes


def mod_inventory(gamedata):
    """Mods identifiés uniquement par leurs manifestes .version ; les dossiers seuls ne prouvent rien."""
    official = []
    for folder, label in (("Squad", "Contenu standard"), ("SquadExpansion", "Extensions officielles")):
        if os.path.isdir(os.path.join(gamedata, folder)):
            official.append(label)
    identified, seen = [], set()
    for root, _dirs, files in os.walk(gamedata):
        for fn in files:
            if not fn.lower().endswith(".version"):
                continue
            path = os.path.join(root, fn)
            try:
                with open(path, "r", encoding="utf-8-sig") as stream:
                    meta = json.load(stream)
            except (OSError, ValueError, TypeError):
                continue
            if not isinstance(meta, dict):
                continue
            name = str(meta.get("name") or meta.get("NAME") or "").strip()
            version = meta.get("version") or meta.get("VERSION")
            if isinstance(version, dict):
                version = ".".join(str(version.get(k, 0)) for k in ("MAJOR", "MINOR", "PATCH"))
            version = str(version).strip() if version is not None else ""
            author = str(meta.get("author") or meta.get("AUTHOR") or "").strip()
            if not name:
                continue
            key = (name.casefold(), version)
            if key in seen:
                continue
            seen.add(key)
            label = name + ((" " + version) if version else "")
            identified.append({"name": name, "version": version, "author": author, "label": label})
    identified.sort(key=lambda x: x["name"].casefold())
    return {
        "identified": [x["label"] for x in identified],
        "details": identified,
        "official": official,
        "modulemanager_cache": os.path.isfile(os.path.join(gamedata, CACHE)),
        "source": "manifestes .version ; les dossiers seuls ne sont pas déclarés comme mods",
    }


_manifest_cache = {"root": None, "at": 0.0, "value": ""}


def _manifest_signature(gamedata, force=False):
    """Parcourt les manifestes au plus toutes les 30 secondes, pas à chaque lecture KSP."""
    now = time.monotonic()
    root = os.path.abspath(gamedata)
    if not force and _manifest_cache["root"] == root and now - _manifest_cache["at"] < 30:
        return _manifest_cache["value"]
    versions = []
    try:
        for folder, _dirs, files in os.walk(gamedata):
            for fn in files:
                if fn.lower().endswith(".version"):
                    path = os.path.join(folder, fn)
                    try:
                        st = os.stat(path)
                        rel = os.path.relpath(path, gamedata).replace("\\", "/")
                        versions.append("%s:%d:%d" % (rel, st.st_mtime_ns, st.st_size))
                    except OSError:
                        continue
    except OSError:
        return ""
    value = "|".join(sorted(versions))
    _manifest_cache.update(root=root, at=now, value=value)
    return value


def signature(gamedata):
    """Change quand les configurations chargées ou les manifestes de mods changent."""
    version_sig = _manifest_signature(gamedata)
    try:
        st = os.stat(os.path.join(gamedata, CACHE))
        return "cache:%d:%d|versions:%s" % (st.st_mtime_ns, st.st_size, version_sig)
    except OSError:
        try: return "fichiers:" + ",".join(sorted(os.listdir(gamedata))) + "|versions:" + version_sig
        except OSError: return ""


def _language(gamedata):
    for f in ("buildID64.txt", "buildID.txt"):
        try:
            with open(os.path.join(os.path.dirname(gamedata.rstrip("/\\")), f), encoding="utf-8", errors="replace") as h:
                m = re.search(r"language\s*=\s*([\w-]+)", h.read())
            if m: return m.group(1).lower()
        except OSError: pass
    return ""


def _read(path):
    try:
        with open(path, "r", encoding="utf-8-sig", errors="replace") as f:
            return f.read()
    except OSError:
        return ""


def build_index(gamedata_path, out="parts_index.json"):
    sig, parts, dens, words, scanned = signature(gamedata_path), {}, {}, {}, 0
    def take(text, fresh):
        for n in nodes(text):
            if n.tag == "RESOURCE_DEFINITION":
                if n.get("name") and n.num("density") is not None: dens[n.get("name")] = n.num("density")
            elif n.tag == "Localization":
                for lang in n.c: words.setdefault(lang.tag.lower(), {}).update(lang.v)
            elif n.get("name"):
                old = parts.get(n.get("name"))
                if old and old.get("title_en"): n.v.setdefault("title_en", old.get("title_en"))
                fresh[n.get("name")] = n
    for root, _dirs, files in os.walk(gamedata_path):
        for fn in files:
            if fn.endswith(".cfg"):
                take(_read(os.path.join(root, fn)), parts)
                scanned += 1
    if sig.startswith("cache:"):
        final = {}
        take(_read(os.path.join(gamedata_path, CACHE)), final)
        if final: parts = final                    # une pièce retirée par un mod n'existe pas dans le jeu
        else: sig += ":vide"
    lang = _language(gamedata_path)
    order = [words[l] for l in (lang, "fr-fr", "en-us") if l in words] + [w for l, w in words.items()]
    def text(t):
        return next((w[t] for w in order if t in w), "") if t.startswith("#") else t
    root = os.path.dirname(os.path.abspath(gamedata_path))
    index, (cubes, boxes) = {}, _cubes(_read(os.path.join(root, "PartDatabase.cfg")))
    for name, p in parts.items():
        e = _entry(p, text)
        if name.replace("_", ".") in cubes: e["cube"] = cubes[name.replace("_", ".")]
        if name.replace("_", ".") in boxes: e["box"] = boxes[name.replace("_", ".")]
        # KSP remplace les '_' par '.' dans le nom interne du .craft ; on garde les deux
        index[name] = index[name.replace("_", ".")] = e
    index.update(_v=VERSION, _sig=signature(gamedata_path), _dens=dens, _aero=_curves(_read(os.path.join(root, "Physics.cfg"))), _src="jeu" if sig.startswith("cache:") and not sig.endswith(":vide") else "fichiers", _mods=mod_inventory(gamedata_path))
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
