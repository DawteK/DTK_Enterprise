"""
Trouve KSP et ses parties sans rien demander au joueur, et suit la partie choisie
sur l'écran d'accueil (écrite par le serveur dans server/ksp_choice.json).
Stdlib uniquement.
"""
import glob, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CHOICE = os.environ.get("DTK_CHOICE_FILE") or os.path.join(HERE, "..", "server", "ksp_choice.json")
IGNORED = ("training", "scenarios", "missions")   # dossiers de saves/ qui ne sont pas des parties


def is_ksp(root):
    return bool(root) and os.path.isdir(os.path.join(root, "GameData"))


_calendar = {}
def calendar(root, rss):
    """Durée du jour et de l'année du calendrier du jeu, en secondes et en jours : Kerbin (6 h, 426 jours) ou la Terre."""
    if root not in _calendar:
        try:
            with open(os.path.join(root or "", "settings.cfg"), encoding="utf-8", errors="replace") as f:
                _calendar[root] = not re.search(r"(?mi)^\s*KERBIN_TIME\s*=\s*False", f.read())
        except OSError:
            _calendar[root] = True
    return {"day": 21600, "year": 426} if _calendar[root] and not rss else {"day": 86400, "year": 365}


def read_choice():
    try:
        with open(CHOICE, encoding="utf-8") as f:
            c = json.load(f)
        return c if isinstance(c, dict) else {}
    except (OSError, ValueError):
        return {}


def choice_stamp():
    try:
        return os.stat(CHOICE).st_mtime_ns
    except OSError:
        return 0


def _steam_dirs():
    out = []
    if os.name == "nt":
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as k:
                out.append(winreg.QueryValueEx(k, "SteamPath")[0])
        except OSError:
            pass
        out += [r"C:\Program Files (x86)\Steam", r"C:\Program Files\Steam"]
    home = os.path.expanduser("~")
    out += [os.path.join(home, p) for p in ("Library/Application Support/Steam", ".steam/steam", ".local/share/Steam")]
    libs = list(out)
    for d in out:   # bibliothèques Steam installées sur d'autres disques
        try:
            with open(os.path.join(d, "steamapps", "libraryfolders.vdf"), encoding="utf-8", errors="replace") as f:
                libs += [p.replace("\\\\", "\\") for p in re.findall(r'"path"\s+"([^"]+)"', f.read())]
        except OSError:
            pass
    return libs


def _ckan_dirs():
    """Dossiers KSP que le joueur a déjà donnés à CKAN, celui qu'il ouvre par défaut en premier."""
    base = os.environ.get("LOCALAPPDATA") if os.name == "nt" else os.path.join(os.path.expanduser("~"), ".local", "share")
    try:
        with open(os.path.join(base or "", "CKAN", "config.json"), encoding="utf-8-sig") as f:
            c = json.load(f)
        inst = [i for i in c.get("GameInstances") or [] if i.get("Path") and i.get("Game", "KSP") == "KSP"]
        return [i["Path"] for i in sorted(inst, key=lambda i: i.get("Name") != c.get("AutoStartInstance"))]
    except (OSError, ValueError, AttributeError, TypeError):
        return []


def find_root():
    cands = [os.path.join(d, "steamapps", "common", "Kerbal Space Program") for d in _steam_dirs()]
    if os.name == "nt":
        cands += [r"C:\GOG Games\Kerbal Space Program", r"C:\Program Files (x86)\GOG Galaxy\Games\Kerbal Space Program",
                  r"C:\Kerbal Space Program"] + glob.glob(r"C:\Program Files\Epic Games\KerbalSpaceProgram*") \
            + glob.glob(r"C:\Program Files\Epic Games\KerbalSpaceProgram*\*")
    cands += _ckan_dirs()
    return next((os.path.normpath(c) for c in cands if is_ksp(c)), None)


def resolve_root(configured=None):
    """Dossier KSP : celui saisi sur l'accueil, sinon config.ini, sinon détection."""
    typed = read_choice().get("root")
    for c in (typed, configured):
        if is_ksp(c):
            return c
    return find_root()


_heads = {}
def _head(path, mtime):
    """Titre et mode, en tête du fichier : inutile de lire plusieurs Mo pour lister les parties."""
    hit = _heads.get(path)
    if hit and hit[0] == mtime:
        return hit[1]
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            txt = f.read(20000)
    except OSError:
        return ("", "")
    def first(key):
        m = re.search(r"(?m)^\s*" + key + r"\s*=\s*(.+?)\s*$", txt)
        return m.group(1) if m else ""
    _heads[path] = (mtime, (first("Title"), first("Mode")))
    return _heads[path][1]


def _born(folder):
    """Création du dossier (0 si le système ne la donne pas) : repère une partie effacée puis recréée sous le même nom."""
    try:
        st = os.stat(folder)
    except OSError:
        return 0
    t = getattr(st, "st_birthtime", None) or (st.st_ctime if os.name == "nt" else 0)
    return int(t * 1000)


def list_saves(root):
    """Parties KSP, la plus récente en premier."""
    out = []
    d = os.path.join(root or "", "saves")
    for name in (os.listdir(d) if os.path.isdir(d) else []):
        p = os.path.join(d, name, "persistent.sfs")
        if name.lower() in IGNORED or not os.path.isfile(p):
            continue
        try:
            mt = os.path.getmtime(p)
        except OSError:
            continue
        title, mode = _head(p, mt)
        out.append({"name": name, "title": title, "mode": mode, "at": int(mt * 1000), "born": _born(os.path.join(d, name))})
    return sorted(out, key=lambda s: -s["at"])
