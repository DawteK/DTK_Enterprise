"""
Lecture en direct de KSP via le mod kRPC (optionnel) : orbite, situation, masse,
poussée, et une estimation du delta-v vide restant (Tsiolkovski).
Si kRPC n'est pas installé/lancé, read_live() renvoie None sans planter :
le pont fonctionne alors avec le seul fichier .craft.

Mod kRPC : à installer dans KSP (GameData/kRPC) et à démarrer dans le jeu
(fenêtre kRPC -> Start server). Côté Python : pip install krpc.
"""
import math

_G0 = 9.80665  # gravité standard, pour Tsiolkovski (Δv = Isp · g0 · ln(m_pleine / m_sèche))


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
    # Delta-v vide (estimé) : ce dont le vaisseau dispose contre ce qu'exige une manœuvre.
    # Tsiolkovski sur la masse totale / masse à sec avec l'Isp vide des moteurs actifs.
    # Estimation « vaisseau entier » (pas par étage) : honnête tant que les moteurs tournent.
    try:
        dry = float(v.dry_mass)
        wet = float(v.mass)
        isp_vac = float(v.vacuum_specific_impulse)
        out["dry_mass_t"] = round(dry / 1000.0, 2)
        if isp_vac > 0 and dry > 0 and wet > dry:
            out["delta_v_vac_ms"] = round(isp_vac * _G0 * math.log(wet / dry))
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
        if "funds" in live: bits.append(f"Fonds : {live['funds']:.0f}.")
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
    if live.get("delta_v_vac_ms") is not None: bits.append(f"Δv ~{live['delta_v_vac_ms']} m/s (vide, estimé)")
    if live.get("met") is not None: bits.append(f"T+{live['met']} s")
    wr = live.get("warp_rate")
    if wr and wr > 1.5: bits.append(f"temps accéléré ×{wr:g}")
    return ", ".join(bits) + "."


if __name__ == "__main__":
    import json
    r = read_live()
    print(json.dumps(r, ensure_ascii=False, indent=2))
    print(summary_fr(r))
