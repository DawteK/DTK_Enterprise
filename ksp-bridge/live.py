"""
Lecture en direct de KSP via le mod kRPC (optionnel).
Si kRPC n'est pas installé/lancé, read_live() renvoie None sans planter :
le pont fonctionne alors avec le seul fichier .craft.

Mod kRPC : à installer dans KSP (GameData/kRPC) et à démarrer dans le jeu
(fenêtre kRPC -> Start server). Côté Python : pip install krpc.
"""

def read_live(address="127.0.0.1", rpc_port=50000, stream_port=50001):
    try:
        import krpc
    except ImportError:
        return {"available": False, "reason": "module python 'krpc' non installé (pip install krpc)"}
    try:
        conn = krpc.connect(name="DTK Bridge", address=address, rpc_port=rpc_port, stream_port=stream_port)
    except Exception as e:
        return {"available": False, "reason": "serveur kRPC injoignable dans KSP (" + str(e)[:80] + ")"}

    out = {"available": True}
    sc = conn.space_center
    # Carrière : fonds / science / réputation (absents en bac à sable -> ignorés)
    for attr in ("funds", "science", "reputation"):
        try: out[attr] = round(float(getattr(sc, attr)), 1)
        except Exception: pass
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
    try: conn.close()
    except Exception: pass
    return out


def summary_fr(live):
    if not live or not live.get("available"):
        return ""
    if "vessel" not in live:
        bits = ["Au centre spatial (aucun vaisseau en vol)."]
        if "funds" in live: bits.append(f"Fonds : {live['funds']:.0f}")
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
    return ", ".join(bits) + "."


if __name__ == "__main__":
    import json
    r = read_live()
    print(json.dumps(r, ensure_ascii=False, indent=2))
    print(summary_fr(r))
