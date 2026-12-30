"""
Les réglages de MechJeb pour la fusée ouverte et l'objectif demandé.

prepare() lit le vol par kRPC, calcule les réglages et dit s'ils mènent à l'objectif : rien n'est écrit dans le jeu.
apply() écrit des réglages déjà validés par le directeur, relit chacun dans MechJeb et remet les anciens au moindre écart.

Repères de l'ascension : début du virage vers 100 m/s et fin à 150 km au moins sur la vraie Terre, plus tôt si la fusée
pousse fort (wiki de Realism Overhaul, « MechJeb Ascents »). Ailleurs que sur Kerbin et la Terre, MechJeb choisit seul sa trajectoire.
"""
import math, os

import simulateur as sim
from etude import n

# Seuls ces réglages peuvent être écrits : nom -> (fenêtre de MechJeb, chemin, titre à l'écran)
KEYS = {
    "type": ("ascent_guidance", "ascent_type", "Trajectoire"),
    "altitude": ("ascent_guidance", "desired_orbit_altitude", "Altitude de l'orbite"),
    "inclinaison": ("ascent_guidance", "desired_inclination", "Inclinaison"),
    "auto": ("ascent_guidance", "classic_path.auto_path", "Virage choisi par MechJeb"),
    "virage_altitude": ("ascent_guidance", "classic_path.turn_start_altitude", "Début du virage"),
    "virage_vitesse": ("ascent_guidance", "classic_path.turn_start_velocity", "Début du virage, vitesse"),
    "virage_fin": ("ascent_guidance", "classic_path.turn_end_altitude", "Fin du virage"),
    "virage_angle": ("ascent_guidance", "classic_path.turn_end_angle", "Angle final"),
    "virage_forme": ("ascent_guidance", "classic_path.turn_shape_exponent", "Forme du virage"),
    "aoa": ("ascent_guidance", "settings.limit_angle_of_attack", "Limiter l'angle d'attaque"),
    "aoa_max": ("ascent_guidance", "settings.max_angle_of_attack", "Angle d'attaque maximal"),
    "q": ("ascent_guidance", "settings.thrust.limit_dynamic_pressure", "Limiter la pression de l'air"),
    "q_max": ("ascent_guidance", "settings.thrust.max_dynamic_pressure", "Pression de l'air maximale"),
    "acc": ("ascent_guidance", "settings.thrust.limit_acceleration", "Limiter l'accélération"),
    "acc_max": ("ascent_guidance", "settings.thrust.max_acceleration", "Accélération maximale"),
    "gaz": ("ascent_guidance", "settings.thrust.limit_throttle", "Brider les gaz"),
    "etages": ("ascent_guidance", "settings.autostage", "Étages automatiques"),
    "etage_fin": ("ascent_guidance", "settings.staging.autostage_limit", "Dernier étage déclenché"),
    "sans_circulariser": ("ascent_guidance", "settings.skip_circularization", "Sauter la mise en orbite finale"),
    "panneaux": ("ascent_guidance", "settings.autodeploy_solar_panels", "Déployer les panneaux solaires"),
    "antennes": ("ascent_guidance", "settings.auto_deploy_antennas", "Déployer les antennes"),
    "temps": ("maneuver_planner", "autowarp", "Accélérer le temps pendant les attentes"),
    "avance": ("maneuver_planner", "lead_time", "Retour au temps normal avant la poussée"),
    "poser": ("landing_guidance", "touchdown_speed", "Vitesse au toucher"),
    "parachutes": ("landing_guidance", "deploy_chutes", "Ouvrir les parachutes"),
    "parachutes_etage": ("landing_guidance", "limit_chutes_stage", "Parachutes jusqu'à l'étage"),
    "trains": ("landing_guidance", "deploy_gears", "Sortir les jambes"),
    "rcs": ("landing_guidance", "rcs_adjustment", "Corriger au RCS"),
}
WINDOWS = {"ascent_guidance": "l'ascension guidée", "maneuver_planner": "le planificateur de manœuvres", "landing_guidance": "l'atterrissage guidé"}
KINDS = {"ascension": "l'ascension", "manoeuvres": "les manœuvres", "atterrissage": "l'atterrissage"}
KIND_OF = {"ascent": "ascension", "exec_node": "manoeuvres", "land": "atterrissage"}
GROUND = ("pre_launch", "landed", "splashed")


class Refus(Exception):
    """Ce qui empêche de régler ou de partir, dit simplement."""


# ---------- lire ----------
def situation(v): return str(v.situation).split(".")[-1]


def window(mj, name):
    try:
        w = getattr(mj, name)
        if w is None: raise RuntimeError("absent")
        return w
    except Exception as e:
        raise Refus(f"MechJeb n'ouvre pas {WINDOWS[name]} sur ce vaisseau ({str(e)[:80]}). En carrière, cette fonction demande souvent une technologie à rechercher"
                    + (", et le centre de suivi amélioré" if name == "maneuver_planner" else "") + ". À vérifier dans le menu MechJeb du vol.")


def read(conn, absent):
    """Ce que le jeu dit du vaisseau actif et de l'astre."""
    try: v = conn.space_center.active_vessel
    except Exception: v = None
    if v is None: raise Refus("Aucun vaisseau en vol : MechJeb se règle une fois la fusée sur le pas de tir.")
    mj = conn.mech_jeb
    if not mj.ready: raise Refus(absent())
    b = v.orbit.body
    name = "la Terre" if b.name == "Earth" else "la Lune" if b.name == "Moon" else b.name
    f = {"vessel": v.name, "situation": situation(v), "mass": float(v.mass), "lat": abs(float(v.flight().latitude)),
         "body": {"name": name, "R": float(b.equatorial_radius), "mu": float(b.gravitational_parameter), "air": float(b.atmosphere_depth) if b.has_atmosphere else 0.0,
                  "spin": abs(float(b.rotational_speed)), "soi": float(b.sphere_of_influence)}}
    g = f["body"]["mu"] / f["body"]["R"] ** 2
    stats = mj.stage_stats
    live = [s for s in stats.vacuum if s.delta_v > 0 and s.thrust > 0]
    ground = [s for s in stats.atmosphere if s.thrust > 0 and s.start_mass > 0 and s.burn_time > 0]
    f.update(dv=sum(s.delta_v for s in live), last=min((s.stage for s in live), default=0), twr=ground[-1].thrust / (ground[-1].start_mass * g) if ground else 0.0)
    engines = [(int(e.part.stage), bool(e.throttle_locked)) for e in v.parts.engines]
    first = max((s for s, _ in engines), default=None)
    f["solid"] = bool(engines) and all(k for s, k in engines if s == first)
    f["chutes"], f["rcs"] = len(v.parts.parachutes) > 0, len(v.parts.rcs) > 0
    f["nodes"] = [float(x.remaining_delta_v) for x in v.control.nodes]
    return f


def world(body):
    """Kerbin ou la Terre, reconnus à leur taille réelle : un mod peut changer l'échelle sans changer le nom."""
    return next((w for w in sim.WORLDS.values() if body["air"] and abs(body["R"] / w["R"] - 1) < .05), None)


# ---------- calculer ----------
def number(x, low, high, what):
    if x is None or x == "": return None
    try: x = float(x)
    except (TypeError, ValueError): x = math.nan
    if not low <= x <= high: raise Refus(f"{what} : la valeur doit être entre {n(low)} et {n(high)}.")
    return x


def orbit_cost(body, alt, inc, lat):
    """Delta-v à prévoir jusqu'à cette orbite. None : astre dont on n'a pas de repère fiable."""
    w, mu, R = world(body), body["mu"], body["R"]
    if body["air"] and not w: return None
    low = body["air"] * 1.15 if body["air"] else min(alt, 1e4)
    base = w["orbit"] if w else 1.1 * math.sqrt(mu / (R + low))
    a, b = R + low, R + alt
    climb = 0 if b <= a else math.sqrt(mu / a) * (math.sqrt(2 * b / (a + b)) - 1) + math.sqrt(mu / b) * (1 - math.sqrt(2 * a / (a + b)))
    spin = body["spin"] * R * (math.cos(math.radians(lat)) - math.cos(math.radians(inc)))      # l'élan de la planète, perdu en s'inclinant
    return base + climb + max(0, spin)


def ascent(f, req):
    b, notes = f["body"], []
    w = world(b)
    low = b["air"] + 10e3 if b["air"] else 10e3
    alt = number(req.get("altitude_km"), low / 1000, (b["soi"] - b["R"]) / 1000, "Altitude de l'orbite, en km")
    alt = alt * 1000 if alt else math.ceil(b["air"] * 1.4 / 1e4) * 1e4 if b["air"] else 2e4
    least = math.ceil(f["lat"] * 10) / 10 if f["lat"] > .5 else 0.0
    inc = number(req.get("inclinaison"), -180, 180, "Inclinaison, en degrés")
    if inc is None: inc = least
    elif not least <= abs(inc) <= 180 - least:
        notes.append(f"Depuis ce pas de tir, à {n(f['lat'], 1)}° de latitude, une inclinaison de {n(inc, 1)}° ne s'atteint pas directement : réglée au plus près. L'atteindre demande une manœuvre en orbite.")
        inc = math.copysign(least if abs(inc) < least else 180 - least, inc)
    if f["twr"] <= 0: raise Refus("Aucun moteur alimenté n'est prêt à s'allumer : à corriger dans le hangar avant tout réglage.")
    if f["situation"] in GROUND and f["twr"] < 1: raise Refus(f"Cette fusée ne décolle pas : elle pousse {n(f['twr'], 2)} fois son poids, il faut plus de 1. Alléger, ou pousser plus fort.")
    need = orbit_cost(b, alt, abs(inc), f["lat"])
    have = f"delta-v disponible {n(f['dv'])} m/s dans le vide"
    if f["situation"] in GROUND and need and f["dv"] < .93 * need:
        raise Refus(f"OBJECTIF HORS DE PORTÉE : une orbite à {n(alt / 1000)} km autour de {b['name']} demande environ {n(need)} m/s, cette fusée en a {n(f['dv'])}. Il en manque {n(need - f['dv'])}. "
                    "L'ascension guidée de MechJeb vise une orbite : pour un vol en cloche, il faut piloter à la main.")
    if not need: notes.append(f"Aucun repère fiable de delta-v pour quitter {b['name']} : impossible de promettre l'orbite.")
    elif f["situation"] in GROUND:
        have += f", environ {n(need)} nécessaires"
        if f["dv"] < 1.05 * need: notes.append("Marge très faible : l'orbite n'est pas garantie.")
    if f["situation"] in GROUND and f["twr"] < 1.2: notes.append(f"Décollage très lent, poussée {n(f['twr'], 2)} fois le poids.")
    if f["solid"]: notes.append("Le premier étage est à poudre : MechJeb ne peut pas réduire sa poussée, les limites de pression et d'accélération n'agiront qu'ensuite. La poussée de la poudre se règle dans le hangar.")
    s = {"type": "classic", "altitude": alt, "inclinaison": inc, "auto": not w}
    if w:
        real, twr = b["air"] > 1e5, max(1.05, f["twr"])
        speed = min(100, max(60, 130 / twr)) if real else min(70, max(40, 78 / twr))
        g = b["mu"] / b["R"] ** 2
        s.update(virage_altitude=round(speed ** 2 / (2 * (twr - 1) * g), -1), virage_vitesse=round(speed), virage_fin=min(alt, 150e3 if real else 60e3), virage_angle=0.0, virage_forme=.45 if twr < 1.4 else .4)
        s["virage_altitude"] = min(s["virage_altitude"], 3000.0)      # départ très lent : la vitesse déclenche d'abord
    if b["air"]:
        q = number(req.get("pression_max_kpa"), 5, 80, "Pression de l'air, en kPa") or (35 if w and b["air"] > 1e5 else 20)
        s.update(aoa=True, aoa_max=5.0, q=True, q_max=q * 1000)
    acc = number(req.get("acceleration_max_g"), 1.5, 12, "Accélération, en g") or 4
    s.update(acc=True, acc_max=round(acc * sim.G0, 1), gaz=False, etages=True, etage_fin=f["last"], sans_circulariser=False, panneaux=True, antennes=True, temps=True)
    return s, [have, f"poussée au départ {n(f['twr'], 2)} fois le poids"], notes


def nodes(f, req):
    notes, need = [], sum(f["nodes"])
    if f["situation"] in GROUND: raise Refus("Le vaisseau est au sol : les manœuvres se règlent une fois en vol.")
    if req.get("action") == "exec_node" and not f["nodes"]: raise Refus("Aucune manœuvre n'est planifiée sur la trajectoire. Il faut d'abord en poser une sur la carte de KSP, ou dans le planificateur de MechJeb.")
    if need > f["dv"]:
        text = f"Les manœuvres prévues demandent {n(need)} m/s, il reste {n(f['dv'])} m/s : carburant insuffisant."
        if req.get("action") == "exec_node": raise Refus(text)
        notes.append(text)
    return {"temps": True, "avance": 10.0}, [f"{len(f['nodes'])} manœuvre(s) prévue(s), {n(need)} m/s sur {n(f['dv'])} disponibles"], notes


def landing(f, req):
    b, notes = f["body"], []
    if f["situation"] in GROUND: raise Refus("Le vaisseau est déjà au sol : l'atterrissage se règle une fois en vol.")
    fall = math.sqrt(b["mu"] / b["R"])
    if f["dv"] <= 0 and (f["situation"] in ("orbiting", "escaping") or not b["air"]): raise Refus("Plus aucun moteur alimenté : MechJeb ne peut pas freiner pour descendre.")
    if not b["air"] and f["situation"] == "orbiting" and f["dv"] < 1.05 * fall: raise Refus(f"Se poser sur {b['name']} depuis cette orbite demande au moins {n(1.05 * fall)} m/s, il en reste {n(f['dv'])} : le vaisseau s'écraserait.")
    if not b["air"] and f["dv"] < 1.3 * fall: notes.append("Peu de marge de carburant pour se poser en douceur.")
    if b["air"] and not f["chutes"]: notes.append("AUCUN PARACHUTE à bord : tout le freinage final dépend des moteurs.")
    speed = number(req.get("vitesse_toucher"), .2, 10, "Vitesse au toucher, en m/s") or .5
    return {"poser": speed, "parachutes": f["chutes"], "parachutes_etage": 0, "trains": True, "rcs": f["rcs"], "temps": True}, [f"delta-v restant {n(f['dv'])} m/s"], notes


PLANS = {"ascension": ascent, "manoeuvres": nodes, "atterrissage": landing}


def rows(s):
    """Les réglages en clair pour la carte : [titre, valeur]."""
    km, out = lambda m: n(m / 1000, 1 if m % 1000 else 0) + " km", []
    if "altitude" in s:
        out += [["Orbite", km(s["altitude"])], ["Inclinaison", n(s["inclinaison"], 1) + "°"]]
        if s["auto"]: out.append(["Virage", "choisi par MechJeb"])
        else: out += [["Début du virage", f"{n(s['virage_vitesse'])} m/s ou {km(s['virage_altitude'])}"], ["Fin du virage", km(s["virage_fin"]) + ", à plat"], ["Forme du virage", n(s["virage_forme"] * 100) + " %"]]
        if "q_max" in s: out += [["Pression de l'air", n(s["q_max"] / 1000) + " kPa au plus"], ["Angle d'attaque", n(s["aoa_max"]) + "° au plus"]]
        out += [["Accélération", n(s["acc_max"] / sim.G0, 1).removesuffix(",0") + " g au plus"], ["Étages", f"automatiques, jusqu'au n° {s['etage_fin']}"], ["Panneaux et antennes", "déployés en orbite"]]
    if "poser" in s:
        out += [["Vitesse au toucher", n(s["poser"], 1) + " m/s"], ["Parachutes", "automatiques" if s["parachutes"] else "aucun à bord"], ["Jambes", "automatiques"], ["Corrections au RCS", "automatiques" if s["rcs"] else "aucun RCS à bord"]]
    if "avance" in s: out.append(["Marge avant la poussée", n(s["avance"]) + " s"])
    if "temps" in s: out.append(["Temps accéléré", "pendant les attentes"])
    return out


def missing_part(index, unlocked):
    """MechJeb n'est pas à bord : quelle pièce poser, et est-elle débloquée ?"""
    part = next(((k, p) for k, p in (index or {}).items() if k[0] != "_" and ("mj2" in k.lower() or "mechjeb" in (p.get("title", "") + p.get("en", "")).lower())), None)
    if not part: return "MechJeb n'est pas à bord de ce vaisseau : il faut ajouter sa pièce (AR202, catégorie Contrôle) dans le hangar."
    if unlocked is not None and part[0] not in unlocked: return f"MechJeb n'est pas à bord, et sa pièce « {part[1]['title']} » n'est PAS encore débloquée en recherche : pas de pilote automatique pour l'instant."
    return f"MechJeb n'est pas à bord de ce vaisseau : ajouter la pièce « {part[1]['title']} » dans le hangar, puis revenir sur le pas de tir."


def prepare(conn, req, root="", index=None, unlocked=None):
    """req : {action: regler|ascent|exec_node|land, pour, altitude_km, inclinaison, ...}. Rend {ok, text} ou {ok, text, label, rows, notes, params}."""
    action = req.get("action")
    kind = KIND_OF.get(action) or req.get("pour") or "ascension"
    try:
        if action != "regler" and action not in KIND_OF or kind not in KINDS: raise Refus("Réglage inconnu.")
        f, mj = read(conn, lambda: missing_part(index, unlocked)), conn.mech_jeb
        if kind == "ascension":
            if f["situation"] not in GROUND + ("flying", "sub_orbital"): raise Refus("Le vaisseau est déjà en orbite : l'ascension se règle avant le décollage.")
            if window(mj, "ascent_guidance").enabled: raise Refus("MechJeb pilote déjà l'ascension : changer ses réglages maintenant ferait virer la fusée. Couper d'abord le pilote automatique.")
            if os.path.isdir(os.path.join(root or "", "GameData", "RealFuels")): raise Refus("Real Fuels est installé : ses moteurs ne se rallument pas librement et demandent l'autre pilotage de MechJeb (PVG), que DTK ne règle pas encore. À régler à la main.")
        s, facts, notes = PLANS[kind](f, req)
        for w in {KEYS[k][0] for k in s}: window(mj, w)
    except Refus as e:
        return {"ok": False, "text": str(e)}
    r = rows(s)
    what = {"regler": f"Régler MechJeb pour {KINDS[kind]}", "ascent": "Régler MechJeb et décoller" if f["situation"] in GROUND else "Régler MechJeb et reprendre l'ascension", "exec_node": "Régler MechJeb et exécuter les manœuvres prévues", "land": "Régler MechJeb et atterrir"}[action]
    label = f"{what} : « {f['vessel']} »" + (f", orbite à {n(s['altitude'] / 1000)} km" if "altitude" in s else "")
    return {"ok": True, "label": label, "rows": r, "notes": notes, "params": {"vessel": f["vessel"], "situation": f["situation"], "mass": f["mass"], "settings": s},
            "text": f"Vaisseau « {f['vessel']} », astre {f['body']['name']} ; " + ", ".join(facts) + ". Réglages : " + " ; ".join(f"{a} : {b}" for a, b in r) + "." + (" À DIRE : " + " ".join(notes) if notes else "")}


# ---------- appliquer ----------
def _spot(mj, key):
    w, path, _ = KEYS[key]
    o, names = window(mj, w), path.split(".")
    for x in names[:-1]: o = getattr(o, x)
    return o, names[-1]


def _same(a, b):
    if isinstance(b, bool) or not isinstance(b, (int, float)): return a == b
    return abs(float(a) - b) <= max(1e-3, abs(b) * 1e-3)


def apply(conn, params):
    """Écrit, puis relit. Rend le nombre de réglages confirmés ; lève Refus si un seul n'a pas pris, après avoir remis les anciens."""
    mj, v, s = conn.mech_jeb, conn.space_center.active_vessel, params["settings"]
    if v.name != params["vessel"] or situation(v) != params["situation"] or params["situation"] in GROUND and abs(float(v.mass) / params["mass"] - 1) > .02:
        raise Refus("le vaisseau a changé depuis la proposition. Redemande les réglages")
    values = {k: mj.AscentType.classic if k == "type" else x for k, x in s.items()}
    old, name = [], ""
    try:
        for k, x in values.items():
            name = KEYS[k][2]
            o, a = _spot(mj, k)
            was = getattr(o, a)
            old.append((o, a, was))
            setattr(o, a, float(x) if isinstance(was, float) else x)      # le trajet par le serveur rend 100000.0 en 100000
        for k, x in values.items():
            name = KEYS[k][2]
            o, a = _spot(mj, k)
            got = getattr(o, a)
            if not _same(got, x): raise Refus(f"relu {got} au lieu de {x}")
    except Exception as e:
        lost = 0
        for o, a, x in reversed(old):
            try: setattr(o, a, x)
            except Exception: lost += 1
        raise Refus(f"MechJeb n'a pas pris le réglage « {name} » ({str(e)[:80]}). " + ("Une partie des réglages n'a pas pu être remise comme avant, vérifie la fenêtre MechJeb" if lost else "Les anciens réglages sont remis"))
    return len(values)
