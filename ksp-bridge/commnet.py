"""
Le réseau de communication : quels engins sont reliés, lesquels servent de relais, et quelle part de la planète ils voient.

Trois sources, jamais devinées : la sauvegarde (antennes de chaque engin, position), l'index des pièces (antenne relais ou
simple), et kRPC quand le jeu tourne (liaisons réelles, positions du moment). Sans le jeu, l'état des liaisons reste inconnu.

Couverture : la part de la surface d'où au moins un relais est à plus de 5° au-dessus de l'horizon. C'est une vue géométrique :
ni relief, ni portée des antennes. La moyenne sur une journée suit chaque orbite pendant un tour de la planète.
"""
import math

ELEVATION = math.radians(5)
# rayon (m), constante de gravitation (m³/s²), jour sidéral (s) ; kRPC donne ceux de la partie quand il répond
KERBIN, EARTH = (600000.0, 3.5316e12, 21549.425), (6371000.0, 3.986004418e14, 86164.1)
HOME = ("Kerbin", "Earth")
JUNK = ("spaceobject", "asteroid", "comet", "debris", "unknown", "flag", "eva", "deployed", "dropped")
STEPS = 96


def junk(kind):
    return (kind or "").lower().startswith(JUNK)


def angle(radius, distance):
    """Demi-ouverture, vue du centre de la planète, de la zone qui voit le satellite (radians)."""
    if distance <= radius: return 0.0
    return max(0.0, math.acos(radius * math.cos(ELEVATION) / distance) - ELEVATION)


def vector(lat, lon):
    a, b = math.radians(lat), math.radians(lon)
    return math.cos(a) * math.cos(b), math.cos(a) * math.sin(b), math.sin(a)


def grid(step):
    """Centres des cases, du nord au sud puis d'ouest en est, avec leur part de surface."""
    out = []
    for i in range(180 // step):
        lat = 90 - step / 2 - i * step
        for j in range(360 // step):
            out.append((vector(lat, -180 + step / 2 + j * step), math.cos(math.radians(lat))))
    return out


FINE, WIDE = grid(5), grid(10)


def seen(point, zones):
    x, y, z = point
    return any(x * v[0] + y * v[1] + z * v[2] >= c for v, c in zones)


def share(zones):
    """Part de la surface couverte en ce moment, en pour cent."""
    return round(100 * sum(w for p, w in FINE if seen(p, zones)) / sum(w for _, w in FINE), 1)


def _anomaly(mean, ecc):
    """Anomalie vraie depuis l'anomalie moyenne (équation de Kepler, par Newton)."""
    mean = math.fmod(mean, 2 * math.pi)
    e = mean if ecc < .8 else math.copysign(math.pi, mean)
    for _ in range(30):
        d = (e - ecc * math.sin(e) - mean) / (1 - ecc * math.cos(e))
        e -= d
        if abs(d) < 1e-9: break
    return e, 2 * math.atan2(math.sqrt(1 + ecc) * math.sin(e / 2), math.sqrt(1 - ecc) * math.cos(e / 2))


def track(o, world):
    """Passages d'un satellite sur une journée : [(direction, cosinus de l'ouverture), ...]. None si l'orbite ne colle pas à la position."""
    radius, mu, day = world
    a, e, i = o["sma"], o["ecc"], math.radians(o["inc"])
    if a <= radius or not 0 <= e < 1: return None
    n, out, shift = math.sqrt(mu / a ** 3), [], None
    for k in range(STEPS):
        t = k * day / STEPS
        big, nu = _anomaly(math.radians(o["mean"]) + n * t, e)
        u = math.radians(o["lpe"]) + nu
        lat = math.asin(max(-1.0, min(1.0, math.sin(i) * math.sin(u))))
        lon = math.atan2(math.cos(i) * math.sin(u), math.cos(u))
        if shift is None:
            if abs(math.degrees(lat) - o["lat"]) > 3: return None
            shift = math.radians(o["lon"]) - lon
        lon += shift - 2 * math.pi * t / day
        out.append((vector(math.degrees(lat), math.degrees(lon)), math.cos(angle(radius, a * (1 - e * math.cos(big))))))
    return out


_day = {"key": None, "val": None}

def daily(orbits, world):
    """Temps de couverture sur une journée, en pour cent : moyenne de la planète et cases de 10°. Refait quand une orbite change."""
    key = (world, tuple(sorted((float("%.3g" % o["sma"]), round(o["ecc"], 2), round(o["inc"]), o["name"]) for o in orbits)))
    if key != _day["key"]:
        tracks = [t for t in (track(o, world) for o in orbits) if t]
        if len(tracks) < len(orbits): return None          # une orbite illisible : pas de moyenne, plutôt qu'une moyenne fausse
        cells = [sum(seen(p, [t[k] for t in tracks]) for k in range(STEPS)) * 100 / STEPS for p, _ in WIDE] if tracks else [0] * len(WIDE)
        _day.update(key=key, val={"avg": round(sum(c * w for c, (_, w) in zip(cells, WIDE)) / sum(w for _, w in WIDE), 1), "cells": [round(c, 1) for c in cells]})
    return _day["val"]


def antenna(craft, index):
    """(nom de la meilleure antenne relais, repliée ?) ; (None, False) s'il n'y en a pas ; None si une antenne est inconnue de l'index."""
    best, blind = None, False
    for part, ok in craft["comm"]:
        kind = (index.get(part) or {}).get("antenna")
        if not kind: blind = True
        elif kind[1] == "RELAY" and (best is None or (ok, kind[0]) > best[:2]): best = (ok, kind[0], index[part].get("title") or part)
    if best: return best[2], not best[0]
    return None if blind else (None, False)


def from_save(craft, ut, world):
    """Un engin de la sauvegarde, à l'instant où elle a été écrite. Sans orbite fiable, il reste listé mais sans position."""
    out = {"name": craft["name"], "type": craft["type"], "situation": craft["situation"], "home": craft["ref"] == 1, "body": None}
    k = [craft.get(x) for x in ("lat", "lon", "alt", "sma", "ecc", "inc", "lpe", "mna", "eph")]
    if not out["home"] or craft["situation"] != "ORBITING" or None in k or ut is None: return out
    lat, lon, alt, a, e, inc, lpe, mna, eph = k
    if a <= 0 or not a * (1 - e) * .99 <= world[0] + alt <= a * (1 + e) * 1.01: return out      # autre échelle que prévu, ou position périmée
    mean = math.degrees(math.fmod(mna + math.sqrt(world[1] / a ** 3) * (ut - eph), 2 * math.pi))
    return dict(out, lat=lat, lon=lon, r=world[0] + alt, sma=a, ecc=e, inc=inc, lpe=lpe, mean=mean)


def network(saved, live, index, owned, rss):
    """saved : `net` de save.py. live : live.read_network, ou None jeu fermé. owned : pièces utilisables, None si toutes ou pas su."""
    saved, index = saved or {"craft": []}, index or {}
    if live and not live["craft"] and saved["craft"]: live = None      # menu principal : le jeu n'a pas encore ouvert la partie
    world = tuple((live or {}).get("world") or (EARTH if rss else KERBIN))
    known = {}
    for c in saved["craft"]: known.setdefault(c["name"], []).append(c)
    craft, sats = [], []
    for v in live["craft"] if live else [from_save(c, saved.get("ut"), world) for c in saved["craft"] if not junk(c["type"])]:
        near = min(known.get(v["name"], ()), key=lambda c: abs((c.get("sma") or 0) - (v.get("sma") or 0)), default=None)
        a = antenna(near, index) if near else None
        c = {"name": v["name"], "situation": v["situation"], "body": v["body"], "home": v["home"], "link": v.get("link"), "via": v.get("via") or [],
             "relay": a and a[0], "folded": bool(a and a[1]), "read": a is not None}
        if "lat" in v:
            c.update(lat=round(v["lat"], 2), lon=round(v["lon"], 2), alt=round(v["r"] - world[0]), angle=round(math.degrees(angle(world[0], v["r"])), 2))
            if c["relay"] and not c["folded"]:
                c["serves"] = c["link"] is not False
                sats.append(v)
        craft.append(c)
    zones = [(vector(c["lat"], c["lon"]), math.cos(math.radians(c["angle"]))) for c in craft if c.get("serves")]
    ready = sorted(((p["antenna"][0], p.get("title") or n) for n, p in index.items() if owned and n in owned and isinstance(p, dict) and (p.get("antenna") or [0, 0])[1] == "RELAY"), reverse=True)
    return {"source": "jeu" if live else "sauvegarde", "on": saved.get("on", True), "earth": world[0] > 3e6, "craft": craft,
            "cover": share(zones), "day": daily(sats, world), "ready": list(dict.fromkeys(t for _, t in ready))[:4], "stock": owned is not None}
