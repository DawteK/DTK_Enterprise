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
import urllib.request

BASE = "http://127.0.0.1:8900"
KINDS = ("funds", "science", "reputation")
CONFIG_PATH = os.path.join(os.path.dirname(__file__), "config.ini")


def _load_token():
    """Lit le jeton créé par le mod dans GameData/DTKEnterprise/bridge.token."""
    token = os.environ.get("DTK_KSP_TOKEN")
    if token:
        token = token.strip()
        if len(token) != 64:
            raise RuntimeError("jeton KSP invalide")
        return token

    token_path = os.environ.get("DTK_KSP_TOKEN_FILE")
    if not token_path:
        cfg = configparser.ConfigParser()
        cfg.read(CONFIG_PATH, encoding="utf-8")
        token_path = cfg.get("ksp", "token_file", fallback="").strip() or None
        root = os.environ.get("KSP_ROOT") or cfg.get("ksp", "ksp_root", fallback="")
        if not token_path and root:
            token_path = os.path.join(root, "GameData", "DTKEnterprise", "bridge.token")
    if not token_path or not os.path.isfile(token_path):
        raise RuntimeError("jeton KSP absent : configure ksp_root ou DTK_KSP_TOKEN_FILE")
    with open(token_path, "r", encoding="utf-8") as stream:
        token = stream.read().strip()
    if len(token) != 64:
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
    """True si le mod natif tourne (KSP lancé + DLL chargée)."""
    return ping() is not None


def state():
    """État réel du jeu (lecture), ou None si le mod ne répond pas."""
    try:
        return _call("/state", None, 3)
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
