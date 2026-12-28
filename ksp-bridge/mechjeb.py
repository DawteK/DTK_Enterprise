"""
Pilotage MechJeb à distance via le mod kRPC.MechJeb (KRPC.MechJeb.dll dans GameData/kRPC).
L'ingénieur fait le gros du travail — ascension, manœuvres, atterrissage — MAIS rien ne
s'exécute sans validation du directeur (toi). Le flux est toujours :
  proposer  ->  tu valides  ->  exécution  ->  compte-rendu.

Ce module ne fait qu'exécuter une action déjà validée, et lire l'état pour le rapport.
Il échoue proprement si kRPC ou kRPC.MechJeb n'est pas là (aucune action lancée).
"""

def _connect(address="127.0.0.1"):
    import krpc
    return krpc.connect(name="DTK MechJeb", address=address)

def available(address="127.0.0.1"):
    try:
        import krpc  # noqa
    except ImportError:
        return (False, "module python 'krpc' non installé (pip install krpc)")
    try:
        conn = _connect(address)
    except Exception as e:
        return (False, "serveur kRPC injoignable dans KSP (" + str(e)[:80] + ")")
    try:
        _ = conn.mech_jeb
        ok = True; reason = "ok"
    except Exception:
        ok = False; reason = "mod kRPC.MechJeb absent (copie KRPC.MechJeb.dll dans GameData/kRPC) ou MechJeb pas installé"
    try: conn.close()
    except Exception: pass
    return (ok, reason)


def status(address="127.0.0.1"):
    """État courant pour le compte-rendu : situation, altitude, orbite, pilote auto actif."""
    try:
        conn = _connect(address)
    except Exception as e:
        return {"ok": False, "reason": str(e)[:100]}
    out = {"ok": True}
    try:
        v = conn.space_center.active_vessel
        out["vessel"] = v.name
        out["situation"] = str(v.situation).replace("VesselSituation.", "")
        o = v.orbit
        out["apoapsis_m"] = round(float(o.apoapsis_altitude))
        out["periapsis_m"] = round(float(o.periapsis_altitude))
        out["body"] = o.body.name
    except Exception:
        out["note"] = "aucun vaisseau actif"
    try:
        mj = conn.mech_jeb
        out["ascent_active"] = bool(mj.ascent_autopilot.enabled)
    except Exception:
        pass
    try: conn.close()
    except Exception: pass
    return out


def do_action(action, params=None, address="127.0.0.1"):
    """Exécute UNE action déjà validée. Renvoie (ok, message_fr)."""
    params = params or {}
    ok, reason = available(address)
    if not ok:
        return (False, reason)
    try:
        conn = _connect(address)
    except Exception as e:
        return (False, "connexion kRPC échouée : " + str(e)[:80])
    try:
        mj = conn.mech_jeb
        sc = conn.space_center
        v = sc.active_vessel
        if action == "ascent":
            alt = float(params.get("altitude_m", 100000))
            inc = float(params.get("inclination", 0))
            ap = mj.ascent_autopilot
            try: ap.desired_orbit_altitude = alt
            except Exception: pass
            try: ap.desired_inclination = inc
            except Exception: pass
            try: ap.autostage = True
            except Exception: pass
            ap.enabled = True
            try: v.control.activate_next_stage()  # allumage
            except Exception: pass
            msg = f"Ascension MechJeb lancée vers {round(alt/1000)} km, inclinaison {inc}°."
        elif action == "exec_node":
            mj.node_executor.execute_all_nodes()
            msg = "Exécution des manœuvres planifiées lancée."
        elif action == "land":
            la = mj.landing_autopilot
            la.enabled = True
            try: la.land_untargeted()
            except Exception:
                try: la.land_at_position_target()
                except Exception: pass
            msg = "Descente et atterrissage automatiques enclenchés."
        elif action == "abort":
            try: mj.ascent_autopilot.enabled = False
            except Exception: pass
            try: mj.node_executor.enabled = False
            except Exception: pass
            try: mj.landing_autopilot.enabled = False
            except Exception: pass
            msg = "Pilotage automatique coupé. Contrôle rendu au directeur."
        else:
            msg = None
            try: conn.close()
            except Exception: pass
            return (False, "action inconnue : " + str(action))
        try: conn.close()
        except Exception: pass
        return (True, msg)
    except Exception as e:
        try: conn.close()
        except Exception: pass
        return (False, "échec de l'action : " + str(e)[:100])


# Actions reconnues + libellé lisible (pour les propositions et le garde-fou).
ACTIONS = {
    "ascent": "Mise en orbite (ascension guidée)",
    "exec_node": "Exécuter les manœuvres planifiées",
    "land": "Atterrissage automatique",
    "abort": "Couper le pilote automatique",
}
