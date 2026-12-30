"""Client du mod natif DTK (DTKEnterprise.dll).

Le mod ouvre un serveur HTTP LOCAL dans KSP (http://127.0.0.1:8900) qui sait ÉCRIRE
dans le jeu — ce que kRPC ne peut pas. Ce module parle à ce serveur.

Si le mod n'est pas installé / KSP pas lancé, tout échoue proprement :
`connected()` renvoie False et le pont continue en lecture seule comme avant.

Actions (encadrées et plafonnées côté mod) :
    dtkmod.apply("funds", 25000, "récompense contrat DTK")
    dtkmod.apply("science", 12)
    dtkmod.apply("reputation", 3)
    dtkmod.state()        # état réel {funds, science, reputation, vessels, ...}
"""
import configparser
import json
import os
import re
import urllib.request

BASE = "http://127.0.0.1:8900"
KINDS = ("funds", "science", "reputation")
CONFIG_PATH = os.environ.get("DTK_CONFIG_FILE") or os.path.join(os.path.dirname(__file__), "config.ini")


def _valid_token(token):
    return bool(re.fullmatch(r"[0-9a-fA-F]{64}", (token or "").strip()))


def _load_token():
    """Lit le jeton du mod natif dans le dossier GameData de l'installation KSP active."""
    token = os.environ.get("DTK_KSP_TOKEN")
    if token:
        token = token.strip()
        if not _valid_token(token):
            raise RuntimeError("jeton KSP invalide")
        return token

    cfg = configparser.ConfigParser()
    cfg.read(CONFIG_PATH, encoding="utf-8")
    token_path = os.environ.get("DTK_KSP_TOKEN_FILE") or cfg.get("ksp", "token_file", fallback="").strip()
    if not token_path:
        data_dir = os.environ.get("DTK_DATA_DIR")
        appdata = os.environ.get("APPDATA")
        candidates = [os.path.join(data_dir, "bridge.token")] if data_dir else []
        if appdata:
            candidates.append(os.path.join(appdata, "DTK Enterprise", "donnees", "bridge.token"))
        token_path = next((path for path in candidates if os.path.isfile(path)), "")
    root = os.environ.get("KSP_ROOT") or cfg.get("ksp", "ksp_root", fallback="").strip()

    # L'écran d'accueil DTK mémorise l'installation choisie, même si config.ini est vide.
    if not root:
        choice_path = os.environ.get("DTK_CHOICE_FILE")
        if choice_path:
            try:
                with open(choice_path, "r", encoding="utf-8") as stream:
                    root = str(json.load(stream).get("root") or "").strip()
            except (OSError, ValueError, AttributeError):
                root = ""

    # Même détection Steam/CKAN/GOG/Epic que le reste du pont, sans imposer une config manuelle.
    if not token_path and not root:
        try:
            import kspfind
            root = kspfind.resolve_root()
        except Exception:
            root = ""
    if not token_path and root:
        token_path = os.path.join(root, "GameData", "DTKEnterprise", "bridge.token")
    if not token_path or not os.path.isfile(token_path):
        raise RuntimeError("jeton KSP absent : installation KSP introuvable ou mod non initialisé")
    with open(token_path, "r", encoding="utf-8") as stream:
        token = stream.read().strip()
    if not _valid_token(token):
        raise RuntimeError("jeton KSP invalide")
    return token


def _call(path, payload=None, timeout=3):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"}
    if path != "/ping":
        headers["Authorization"] = "Bearer " + _load_token()
    req = urllib.request.Request(
        BASE + path,
        data=data,
        headers=headers,
        method="POST" if data is not None else "GET",
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def ping(timeout=1.5):
    """Renvoie l'info du mod s'il répond, sinon None."""
    try:
        return _call("/ping", None, timeout)
    except Exception:
        return None


def connected():
    """True si le mod natif répond à une route protégée, pas seulement au ping public."""
    if ping() is None:
        return False
    try:
        _call("/state", None, 3.5)
        return True
    except Exception:
        return False


def state(timeout=3):
    """État réel du jeu (lecture), ou None si le mod ne répond pas."""
    try:
        return _call("/state", None, timeout)
    except Exception:
        return None


def vessel(timeout=4):
    """La fusée ouverte dans le hangar ou en vol, avec les chiffres de KSP. None si rien d'ouvert ou mod trop ancien."""
    try:
        v = _call("/vessel", None, timeout)
        return v if v.get("ok") else None
    except Exception:
        return None


def parts(timeout=3):
    """{folder, parts} : les pièces utilisables en ce moment, d'après le jeu. None s'il ne répond pas ou mod trop ancien."""
    try:
        v = _call("/parts", None, timeout)
        return v if v.get("ok") and v.get("parts") else None
    except Exception:
        return None


def apply(kind, delta, reason=None):
    """Écrit dans le jeu : kind in {funds, science, reputation}, delta signé.

    Renvoie le JSON du mod ({ok, applied, ...}) ou {error: ...} si indisponible.
    Le montant est PLAFONNÉ côté mod (anti-déséquilibre).
    """
    if kind not in KINDS:
        return {"error": "type inconnu : %s" % kind}
    try:
        return _call("/" + kind, {"delta": float(delta), "reason": reason or ""})
    except Exception as e:
        return {"error": "mod natif injoignable (%s)" % e}


if __name__ == "__main__":
    # Petit test manuel : python dtkmod.py
    info = ping()
    if not info:
        print("Mod natif NON détecté sur", BASE, "— lance KSP avec DTKEnterprise.dll installé.")
    else:
        print("Mod natif détecté :", info)
        print("État :", json.dumps(state(), ensure_ascii=False, indent=2))
