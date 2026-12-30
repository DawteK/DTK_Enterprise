"""
Lecture en direct de KSP via le mod kRPC (optionnel).
Si kRPC n'est pas installé/lancé, read_live() renvoie None sans planter :
le pont fonctionne alors avec le seul fichier .craft.

Mod kRPC : à installer dans KSP (GameData/kRPC). Son serveur démarre avec la partie (kRPC 0.9). Côté Python : pip install krpc.
"""
import re


def connect(krpc, address, rpc_port, stream_port):
    """kRPC 0.9 n'a plus qu'un seul port ; les versions d'avant en ont deux."""
    try:
        return krpc.connect(name="DTK Bridge", address=address, port=rpc_port)
    except TypeError:
        return krpc.connect(name="DTK Bridge", address=address, rpc_port=rpc_port, stream_port=stream_port)


def _plain(s):
    """Les textes de KSP contiennent des balises de couleur."""
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s or "")).strip()


_last_contracts = 0.0    # temps du jeu à la dernière lecture : ce qui a fini depuis est nouveau

def read_contracts(sc, watch=()):
    """Les contrats que le jeu propose ou suit en ce moment, d'origine ou d'un mod. watch : titres suivis
    à la lecture précédente ; ceux qui ne sont plus acceptés sont cherchés parmi les contrats finis."""
    global _last_contracts
    m, ut = sc.contract_manager, float(sc.ut)
    def read(c, steps):
        out = {"title": _plain(c.title), "main": c.type.endswith("ExplorationContract"), "objective": _plain(c.synopsis),
               "funds": round(float(c.funds_completion)), "rep": round(float(c.reputation_completion))}
        if steps:
            out["steps"] = [{"title": _plain(p.title), "done": bool(p.completed)} for p in c.parameters[:8] if p.title]
        return out
    # Les missions DTK proposées ne sont pas ici : Contract Configurator garde ses offres à part, dans la sauvegarde.
    out = {"active": [read(c, True) for c in m.active_contracts[:12]], "offered": [read(c, False) for c in m.offered_contracts[:16]]}
    if not out["active"] and not out["offered"]:
        return None      # menu principal, ou partie sans contrats
    gone, out["ended"] = set(watch) - {c["title"] for c in out["active"]}, []
    for ok, done in ((True, m.completed_contracts), (False, m.failed_contracts)) if gone else ():
        for c in list(reversed(done))[:12]:
            t = _plain(c.title)
            if t in gone and float(c.date_finished) >= _last_contracts:
                gone.discard(t); out["ended"].append({"title": t, "ok": ok})
    _last_contracts = ut
    return out


def read_live(address="127.0.0.1", rpc_port=50000, stream_port=50001, watch=None):
    try:
        import krpc
    except ImportError:
        return {"available": False, "reason": "module python 'krpc' non installé (pip install krpc)"}
    try:
        conn = connect(krpc, address, rpc_port, stream_port)
    except Exception as e:
        if "protocol version" in str(e) or "did not answer the connection request" in str(e):
            return {"available": False, "reason": "le mod kRPC de KSP répond mal : DTK attend la version " + getattr(krpc, "__version__", "?")[:3] + ", mets-le à jour avec CKAN"}
        return {"available": False, "reason": "serveur kRPC injoignable dans KSP (" + str(e)[:80] + ")"}

    out = {"available": True}
    sc = conn.space_center
    # Temps universel + accélération du temps (time warp) : utile pour le timing des manœuvres.
    try: out["ut"] = round(float(sc.ut))
    except Exception: pass
    try:
        out["warp_rate"] = round(float(sc.warp_rate), 1)
        out["warp_mode"] = str(sc.warp_mode).replace("WarpMode.", "")
    except Exception: pass
    # Carrière : fonds / science / réputation (absents en bac à sable -> ignorés)
    for attr in ("funds", "science", "reputation"):
        try: out[attr] = round(float(getattr(sc, attr)), 1)
        except Exception: pass
    if watch is not None:
        try: out["contracts"] = read_contracts(sc, watch)
        except Exception as e: out["contracts_note"] = str(e)[:100]
    try:
        v = sc.active_vessel
    except Exception:
        try: conn.close()
        except Exception: pass
        return out  # au centre spatial / éditeur : pas de vaisseau actif
    try: out["vessel"] = v.name
    except Exception: pass
    try: out["situation"] = str(v.situation).replace("VesselSituation.", "")
    except Exception: pass
    try: out["met"] = round(float(v.met), 1)
    except Exception: pass
    try: out["mass_t"] = round(float(v.mass) / 1000.0, 2)
    except Exception: pass
    try: out["thrust_kN"] = round(float(v.thrust) / 1000.0, 1)
    except Exception: pass
    try:
        body = v.orbit.body
        out["body"] = body.name
        fl = v.flight(body.reference_frame)
        out["altitude_m"] = round(float(fl.mean_altitude))
        out["speed_ms"] = round(float(fl.speed))
    except Exception: pass
    try:
        o = v.orbit
        out["apoapsis_m"] = round(float(o.apoapsis_altitude))
        out["periapsis_m"] = round(float(o.periapsis_altitude))
    except Exception: pass
    try: out["part_count"] = len(v.parts.all)
    except Exception: pass
    # Carte : tous les vaisseaux, autour de quel astre et dans quelle situation.
    try:
        allv = []
        for vv in sc.vessels:
            try:
                allv.append({
                    "name": vv.name,
                    "type": str(vv.type).replace("VesselType.", ""),
                    "situation": str(vv.situation).replace("VesselSituation.", ""),
                    "body": vv.orbit.body.name,
                })
            except Exception:
                pass
            if len(allv) >= 40:
                break
        out["vessels_all"] = allv
    except Exception:
        pass
    try: conn.close()
    except Exception: pass
    return out


_SIT_CHANGE = {
    "orbiting": "a atteint l'orbite", "sub_orbital": "est en vol suborbital",
    "landed": "s'est posé", "splashed": "a amerri", "flying": "est en vol",
    "escaping": "file vers une autre sphère d'influence", "docked": "s'est amarré",
    "pre_launch": "est sur le pas de tir",
}

def flight_events(prev, curr):
    """Compare deux relevés de la carte et renvoie les moments clés, en français
    (décollage, mise en orbite, changement de sphère d'influence, atterrissage, perte).
    Fonction pure, pour que le directeur de vol réagisse en temps réel."""
    pm = {v["name"]: v for v in (prev or [])}
    cm = {v["name"]: v for v in (curr or [])}
    ev = []
    for name, c in cm.items():
        sit = (c.get("situation") or "").lower()
        body = c.get("body")
        p = pm.get(name)
        if not p:
            if sit in ("pre_launch", "flying"):
                ev.append(f"Décollage : {name} s'élance.")
            continue
        if (p.get("situation") or "").lower() != sit and sit in _SIT_CHANGE:
            around = f" autour de {body}" if body and body not in ("Kerbin", "Earth") else ""
            ev.append(f"{name} {_SIT_CHANGE[sit]}{around}.")
        if body and p.get("body") and p.get("body") != body:
            ev.append(f"{name} entre dans la sphère d'influence de {body}.")
    for name, p in pm.items():
        if name not in cm:
            ev.append(f"{name} a disparu de la carte (récupéré, ou perdu).")
    return ev


def map_summary_fr(live):
    """Résumé « carte » : répartition des vaisseaux par astre."""
    allv = (live or {}).get("vessels_all") or []
    if not allv:
        return ""
    by_body = {}
    for v in allv:
        by_body.setdefault(v.get("body") or "?", 0)
        by_body[v.get("body") or "?"] += 1
    parts = ", ".join(f"{n} autour de {b}" for b, n in sorted(by_body.items(), key=lambda x: -x[1]))
    return f"Carte : {len(allv)} engins en vol — {parts}."


def summary_fr(live):
    if not live or not live.get("available"):
        return ""
    if "vessel" not in live:
        bits = ["Au centre spatial (aucun vaisseau en vol)."]
        if "funds" in live: bits.append(f"Caisse : {live['funds']:.0f} $.")
        wr = live.get("warp_rate")
        if wr and wr > 1.5: bits.append(f"Temps accéléré ×{wr:g}.")
        return " ".join(bits)
    sit = {
        "pre_launch": "sur le pas de tir", "flying": "en vol atmosphérique",
        "sub_orbital": "en vol suborbital", "orbiting": "en orbite",
        "escaping": "en trajectoire d'échappement", "landed": "posé",
        "splashed": "amerri", "docked": "amarré",
    }.get(live.get("situation", ""), live.get("situation", ""))
    bits = [f"En direct : « {live['vessel']} » {sit}"]
    if live.get("body"): bits[-1] += f" autour de {live['body']}"
    if live.get("altitude_m") is not None: bits.append(f"altitude {live['altitude_m']} m")
    if live.get("speed_ms") is not None: bits.append(f"vitesse {live['speed_ms']} m/s")
    if live.get("apoapsis_m") is not None: bits.append(f"apoapside {live['apoapsis_m']} m")
    if live.get("periapsis_m") is not None: bits.append(f"périapside {live['periapsis_m']} m")
    if live.get("met") is not None: bits.append(f"T+{live['met']} s")
    wr = live.get("warp_rate")
    if wr and wr > 1.5: bits.append(f"temps accéléré ×{wr:g}")
    return ", ".join(bits) + "."


if __name__ == "__main__":
    import json
    r = read_live()
    print(json.dumps(r, ensure_ascii=False, indent=2))
    print(summary_fr(r))
