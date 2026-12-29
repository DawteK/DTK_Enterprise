"""
Atelier : des fusées d'essai faites uniquement avec les pièces débloquées dans la partie.

Chaque proposition est une capsule, un parachute et un propulseur (à poudre, ou un moteur
liquide avec ses réservoirs). La vitesse gagnée vient de l'équation de Tsiolkovski dans le vide :
c'est une limite haute, l'air et la pesanteur en mangent une partie. Rien n'est écrit dans KSP.
"""
import math

G0 = 9.80665
DENSITY = {"LiquidFuel": 0.005, "Oxidizer": 0.005, "SolidFuel": 0.0075, "MonoPropellant": 0.004}   # t par unité
CATS = {"Pods": "Capsules", "Engine": "Moteurs", "Propulsion": "Moteurs", "FuelTank": "Réservoirs", "Coupling": "Séparateurs",
        "Structural": "Structure", "Aero": "Aérodynamique", "Control": "Contrôle", "Ground": "Trains et pieds",
        "Science": "Science", "Communication": "Antennes", "Electrical": "Énergie", "Thermal": "Thermique",
        "Payload": "Coiffes et charge utile", "Utility": "Utilitaires", "Cargo": "Conteneurs et outils", "Robotics": "Robotique"}


def _wet(p):
    return p.get("mass", 0) + sum(n * DENSITY.get(r, 0) for r, n in (p.get("res") or {}).items())


def _rocket(engine, base, tanks, n, locked):
    parts = [engine] + [tanks] * n
    m0 = base + sum(_wet(p) for p in parts)
    m1 = base + sum(p.get("mass", 0) for p in parts)
    if m1 <= 0 or m0 <= m1:
        return None
    return {"engine": engine["title"], "tank": tanks["title"] if n else "", "tanks": n,
            "kind": "liquid" if n else "solid", "locked": locked,
            "dv": round(engine["isp"] * G0 * math.log(m0 / m1)), "twr": round(engine["maxThrust"] / (m0 * G0), 2),
            "thrust": round(engine["maxThrust"]), "mass": round(m0, 2),
            "h": round(sum(p.get("h") or 1.5 for p in parts), 1)}


def _best(engine, tanks, base, locked):
    """La meilleure fusée d'un moteur, à condition qu'elle décolle (poussée > 1,3 fois le poids)."""
    fuel = set(engine.get("fuel") or [])
    if "SolidFuel" in fuel:
        tries = [_rocket(engine, base, None, 0, locked)] if (engine.get("res") or {}).get("SolidFuel") else []
    elif fuel == {"LiquidFuel", "Oxidizer"}:
        tries = [_rocket(engine, base, t, n, locked) for t in tanks if t.get("size") == engine.get("size") for n in range(1, 7)]
    else:
        return None   # réacteurs, xénon, monergol : pas de quoi quitter le sol avec une capsule
    return max((r for r in tries if r and r["twr"] >= 1.3), key=lambda r: r["dv"], default=None)


def workshop(unlocked, index):
    """unlocked : noms des pièces débloquées, ou None si tout est permis (Bac à sable)."""
    if not index:
        return None
    have, lock = [], []
    for name, p in index.items():
        if "_" in name:
            continue   # l'index range chaque pièce sous deux écritures : on garde celle de la sauvegarde
        if p.get("hidden") or p.get("category", "none").lower() == "none":
            continue
        (have if unlocked is None or name in unlocked else lock).append(p)
    cats = {}
    for p in have:
        c = CATS.get(p.get("category"), "Autres")
        cats[c] = cats.get(c, 0) + 1
    out = {"total": len(have), "cats": sorted(cats.items(), key=lambda x: -x[1]), "rockets": []}
    pods = [p for p in have if p.get("category") == "Pods" and p.get("crew", 0) >= 1 and p.get("mass")]
    chutes = [p for p in have if p.get("chute") and p.get("mass")]
    if not pods or not chutes:
        return out
    pod, chute = min(pods, key=_wet), min(chutes, key=lambda p: p["mass"])
    out["pod"], out["chute"] = pod["title"], chute["title"]
    base = _wet(pod) + chute["mass"]
    tanks = [p for p in have if {"LiquidFuel", "Oxidizer"} <= set(p.get("res") or {}) and not p.get("isp")]
    engines = lambda ps: [p for p in ps if p.get("isp") and p.get("maxThrust") and p.get("mass")]
    mine = sorted(filter(None, (_best(e, tanks, base, False) for e in engines(have))), key=lambda r: -r["dv"])[:3]
    top = mine[0]["dv"] if mine else 0
    # Un seul aperçu de la suite : le premier propulseur à poudre pas encore débloqué qui ferait mieux.
    nxt = [r for r in (_best(e, tanks, base, True) for e in engines(lock) if "SolidFuel" in (e.get("fuel") or [])) if r and r["dv"] > top]
    out["rockets"] = sorted(mine + sorted(nxt, key=lambda r: r["dv"])[:1], key=lambda r: r["dv"])
    return out
