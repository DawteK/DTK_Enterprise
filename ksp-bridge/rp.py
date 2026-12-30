"""
Deux usages :
1) push_state() : envoie l'état KSP au serveur DTK (/api/ksp), pour que les persos
   du jeu web (secrétaire, ingénieur) connaissent ta vraie fusée dans leurs répliques.
2) ask_claude() : appelle directement l'API Claude (ta clé) pour le mode console `play`.

Stdlib uniquement (urllib) : aucune dépendance à installer pour cette partie.
"""
import json
import os
import urllib.request
import urllib.error
import urllib.parse

# Mot de passe donné par l'application Windows à son propre pont : le serveur refuse les autres.
HEAD = {"Content-Type": "application/json"}
if os.environ.get("DTK_PONT"):
    HEAD["X-DTK-Pont"] = os.environ["DTK_PONT"]


def push_state(server_url, summary, data=None):
    url = server_url.rstrip("/") + "/api/ksp"
    body = json.dumps({"summary": summary, "data": data or {}}).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=HEAD, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=8) as r:
            return r.status == 200
    except Exception:
        return False


def push_flight(server_url, obs):
    """Un relevé pour le journal des vols (server/journal.js), qui en tire les événements."""
    req = urllib.request.Request(server_url.rstrip("/") + "/api/vols/releve", data=json.dumps(obs).encode("utf-8"), headers=HEAD, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=4) as r:
            return r.status == 200
    except Exception:
        return False


def push_saves(server_url, payload):
    """Publie la liste des parties KSP pour l'écran d'accueil."""
    req = urllib.request.Request(server_url.rstrip("/") + "/api/ksp/saves", data=json.dumps(payload).encode("utf-8"),
                                 headers=HEAD, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=8) as r:
            return r.status == 200
    except Exception:
        return False


def get_fly(server_url):
    """Lit l'état de vol courant du serveur (proposition en attente / validée / etc.)."""
    try:
        with urllib.request.urlopen(server_url.rstrip("/") + "/api/fly", timeout=6) as r:
            return json.loads(r.read().decode("utf-8"))
    except Exception:
        return None

def start_fly(server_url, fid):
    """Réserve la manœuvre validée. False (ou serveur muet) = ne rien exécuter."""
    body = json.dumps({"id": fid}).encode("utf-8")
    req = urllib.request.Request(server_url.rstrip("/") + "/api/fly/start", data=body, headers=HEAD, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=6) as r:
            return json.loads(r.read().decode("utf-8")).get("ok") is True
    except Exception:
        return False

def report_fly(server_url, fid, ok, msg):
    """Renvoie au serveur le résultat d'une manœuvre exécutée (pour le compte-rendu RP)."""
    url = server_url.rstrip("/") + "/api/fly/report"
    body = json.dumps({"id": fid, "ok": bool(ok), "msg": msg}).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=HEAD, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=8) as r:
            return r.status == 200
    except Exception:
        return False

def push_staff(server_url, sid, patch):
    """Crée/met à jour une fiche de personnel sur le serveur DTK (upsert)."""
    url = server_url.rstrip("/") + "/api/staff/" + urllib.parse.quote(sid)
    body = json.dumps(patch).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=HEAD, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=8) as r:
            return r.status == 200
    except Exception:
        return False


def ask_claude(api_key, model, system, messages, max_tokens=400):
    payload = {"model": model, "max_tokens": max_tokens, "system": system, "messages": messages}
    if model.startswith("claude-haiku-5"):   # sinon la réflexion mange le petit max_tokens
        payload["thinking"] = {"type": "disabled"}
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        "https://api.anthropic.com/v1/messages", data=body, method="POST",
        headers={"content-type": "application/json", "x-api-key": api_key,
                 "anthropic-version": "2023-06-01"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            j = json.loads(r.read().decode("utf-8"))
            parts = j.get("content", [])
            return "".join(p.get("text", "") for p in parts if p.get("type") == "text").strip()
    except urllib.error.HTTPError as e:
        try: detail = e.read().decode("utf-8")[:200]
        except Exception: detail = str(e)
        return "(API Claude : " + detail + ")"
    except Exception as e:
        return "(API Claude injoignable : " + str(e)[:120] + ")"
