"""
Pilotage MechJeb à distance, par le service MechJeb livré avec kRPC (0.8 et plus).
L'ingénieur fait le gros du travail — ascension, manœuvres, atterrissage — MAIS rien ne
s'exécute sans validation du directeur (toi). Le flux est toujours :
  proposer  ->  tu valides  ->  exécution  ->  compte-rendu.

Ce module ne fait qu'exécuter une action déjà validée, et lire l'état pour le rapport.
Il échoue proprement si kRPC ou MechJeb n'est pas là (aucune action lancée).
"""
import reglages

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
        ok = bool(conn.mech_jeb.available)
        reason = "ok" if ok else "MechJeb n'est pas installé dans KSP"
    except Exception:
        ok = False; reason = "le mod kRPC installé dans KSP ne sait pas parler à MechJeb"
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
        out["ascent_active"] = bool(mj.ascent_guidance.enabled)
    except Exception:
        pass
    try: conn.close()
    except Exception: pass
    return out


def prepare(req, address="127.0.0.1", **ctx):
    """Calcule les réglages d'une action sans rien écrire. Rend toujours {ok, text, ...}."""
    ok, reason = available(address)
    if not ok:
        return {"ok": False, "text": reason[:1].upper() + reason[1:] + "."}
    conn = None
    try:
        conn = _connect(address)
        return reglages.prepare(conn, req, **ctx)
    except Exception as e:
        return {"ok": False, "text": "Le jeu n'a pas répondu à la lecture du vaisseau (" + str(e)[:100] + "). Aucun réglage à donner de mémoire."}
    finally:
        if conn:
            try: conn.close()
            except Exception: pass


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
        if not mj.ready:
            raise RuntimeError("MechJeb ne pilote pas ce vaisseau")
        done = ""
        if action != "abort":
            # Un réglage refusé arrête tout : on ne part pas vers autre chose que ce qui a été validé.
            done = f"{reglages.apply(conn, params)} réglages appliqués et relus dans MechJeb. "
        if action == "regler":
            msg = done + "Rien n'est lancé."
        elif action == "ascent":
            mj.ascent_guidance.enabled = True
            if reglages.situation(v) == "pre_launch":
                v.control.activate_next_stage()  # allumage
            msg = done + f"Ascension lancée vers {round(params['settings']['altitude'] / 1000)} km."
        elif action == "exec_node":
            mj.maneuver_planner.execute_all_nodes()
            msg = done + "Exécution des manœuvres planifiées lancée."
        elif action == "land":
            mj.landing_guidance.land_somewhere()
            msg = done + "Descente et atterrissage automatiques enclenchés."
        elif action == "abort":
            failed = []
            for stop in (lambda: setattr(mj.ascent_guidance, "enabled", False),
                         lambda: mj.maneuver_planner.abort_node_execution(),
                         lambda: mj.landing_guidance.abort_autoland()):
                try: stop()
                except Exception as e: failed.append(str(e)[:60])
            if failed:
                raise RuntimeError("tout n'a pas pu être coupé, reprends la main dans KSP (" + failed[0] + ")")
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
        return (False, "échec de l'action : " + str(e)[:250])


# Actions reconnues + libellé lisible (pour les propositions et le garde-fou).
ACTIONS = {
    "regler": "Régler MechJeb sans rien lancer",
    "ascent": "Mise en orbite (ascension guidée)",
    "exec_node": "Exécuter les manœuvres planifiées",
    "land": "Atterrissage automatique",
    "abort": "Couper le pilote automatique",
}
