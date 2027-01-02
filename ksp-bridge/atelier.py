"""
Atelier : compare des fusées d'essai indépendantes faites uniquement avec les pièces débloquées. Chaque ligne est une conception distincte autour d'un moteur ; les delta-v ne doivent jamais être additionnés.

Chaque proposition est une capsule, un parachute et un propulseur (à poudre, ou un moteur
liquide avec ses réservoirs). Tous les chiffres viennent de simulateur.py : la vitesse gagnée est celle du
vide, l'altitude celle d'un tir vertical estimé. Rien n'est écrit dans KSP.
"""
import simulateur as sim

CATS = {"Pods": "Capsules", "Engine": "Moteurs", "Propulsion": "Moteurs", "FuelTank": "Réservoirs", "Coupling": "Séparateurs",
        "Structural": "Structure", "Aero": "Aérodynamique", "Control": "Contrôle", "Ground": "Trains et pieds",
        "Science": "Science", "Communication": "Antennes", "Electrical": "Énergie", "Thermal": "Thermique",
        "Payload": "Coiffes et charge utile", "Utility": "Utilitaires", "Cargo": "Conteneurs et outils", "Robotics": "Robotique"}


def _rocket(engine, base, tank, n, locked, world):
    """base : la capsule et son parachute. Bilan rapide ; l'altitude vient après, pour les seules fusées retenues."""
    parts = base + ([{"p": tank, "n": n}] if n else []) + [{"p": engine}]
    st = sim.stages(sim.stack(parts), world["w"], world["dens"])
    if not st:
        return None
    return {"engine": engine["title"], "tank": tank["title"] if n else "", "tanks": n,
            "kind": "liquid" if n else "solid", "locked": locked,
            "dv": round(st[0]["dv"]), "twr": round(st[0]["twr"], 2),
            "thrust": round(st[0]["asl"]), "mass": round(st[0]["mass"], 2),
            "h": round(sum((x["p"].get("h") or 1.5) * x.get("n", 1) for x in parts[len(base):]), 1), "_parts": parts}


def _best(engine, tanks, base, locked, world):
    """La meilleure fusée d'un moteur, à condition qu'elle décolle (poussée > 1,3 fois le poids)."""
    fuel = set(engine.get("fuel") or [])
    if "SolidFuel" in fuel:
        tries = [_rocket(engine, base, None, 0, locked, world)] if (engine.get("res") or {}).get("SolidFuel") else []
    elif fuel == {"LiquidFuel", "Oxidizer"}:
        tries = [_rocket(engine, base, t, n, locked, world) for t in tanks if t.get("size") == engine.get("size") for n in range(1, 7)]
    else:
        return None   # réacteurs, xénon, monergol : pas de quoi quitter le sol avec une capsule
    return max((r for r in tries if r and r["twr"] >= 1.3), key=lambda r: r["dv"], default=None)


def workshop(unlocked, index, rss=False):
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
        cats.setdefault("Parachutes" if p.get("chute") else CATS.get(p.get("category"), "Autres"), []).append(p["title"])
    out = {"total": len(have), "cats": sorted(((c, len(l)) for c, l in cats.items()), key=lambda x: -x[1]), "names": {c: sorted(l) for c, l in cats.items()}, "rockets": []}
    pods = [p for p in have if p.get("category") == "Pods" and p.get("crew", 0) >= 1 and p.get("mass")]
    chutes = [p for p in have if p.get("chute") and not p.get("drogue") and p.get("mass")]
    if not pods or not chutes:
        return out
    world = {"w": sim.WORLDS[bool(rss)], "dens": index.get("_dens") or {}}
    pod, chute = min(pods, key=lambda p: sim.wet(p, world["dens"])), min(chutes, key=lambda p: p["mass"])
    out["pod"], out["chute"] = pod["title"], chute["title"]
    base = [{"p": chute}, {"p": pod}]
    tanks = [p for p in have if {"LiquidFuel", "Oxidizer"} <= set(p.get("res") or {}) and not p.get("isp")]
    engines = lambda ps: [p for p in ps if p.get("isp") and p.get("maxThrust") and p.get("mass")]
    mine = sorted(filter(None, (_best(e, tanks, base, False, world) for e in engines(have))), key=lambda r: -r["dv"])[:3]
    top = mine[0]["dv"] if mine else 0
    # Un seul aperçu de la suite : le premier propulseur à poudre pas encore débloqué qui ferait mieux.
    nxt = [r for r in (_best(e, tanks, base, True, world) for e in engines(lock) if "SolidFuel" in (e.get("fuel") or [])) if r and r["dv"] > top]
    out["rockets"] = sorted(mine + sorted(nxt, key=lambda r: r["dv"])[:1], key=lambda r: r["dv"])
    for r in out["rockets"]:
        r["alt"] = sim.study(sim.stack(r.pop("_parts")), rss, world["dens"], index.get("_aero")).get("alt")
    return out
