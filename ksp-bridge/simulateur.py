"""
Le calcul des fusées, le même pour toute l'équipe : masse, delta-v par étage, poussée/poids, et un tir
à la verticale simulé seconde par seconde. Les pièces viennent de l'index (donc du jeu et de ses mods).

Exact, aux arrondis près : masses, delta-v dans le vide (Tsiolkovski), poussée selon la pression.
Estimé : la traînée, avec la méthode et les valeurs du jeu (surface de chaque face des pièces, courbes selon
la vitesse). Le vol réel penche, oscille et chauffe : l'altitude est donc donnée comme une fourchette.
Rien n'est écrit dans KSP.
"""
import math, re

G0 = 9.80665
DENS = {"LiquidFuel": .005, "Oxidizer": .005, "SolidFuel": .0075, "MonoPropellant": .004, "XenonGas": .0001, "Ore": .01, "Ablator": .001}   # t par unité, si le jeu ne les donne pas
# L'air de Kerbin est celui de la Terre, tassé à 80 % en hauteur. orbit : ordre de grandeur admis pour une orbite basse.
WORLDS = {False: {"name": "Kerbin", "R": 600e3, "mu": 3.5316e12, "squash": .8, "top": 70e3, "orbit": 3400},
          True: {"name": "la Terre", "R": 6371e3, "mu": 3.986004e14, "squash": 1.0, "top": 140e3, "orbit": 9400}}
CD = (.55, .2)      # sans les fichiers de traînée du jeu : une fusée large, une fusée fine
MARGIN = (1.6, 1.0) # avec eux : un vol imparfait, puis un vol parfaitement droit
WIDTH = {"size0": .625, "size1": 1.25, "size1p5": 1.875, "size2": 2.5, "size3": 3.75, "size4": 5, "mk1": 1.25, "mk2": 2.5, "mk3": 3.75}
_ISA = [(0, 288.15, -.0065), (11000, 216.65, 0), (20000, 216.65, .001), (32000, 228.65, .0028), (47000, 270.65, 0), (51000, 270.65, -.0028), (71000, 214.65, -.002)]


def _layers():
    out, p = [], 101325.0
    for i, (h, t, k) in enumerate(_ISA):
        out.append((h, t, k, p))
        if i + 1 < len(_ISA): p = _p(_ISA[i + 1][0], h, t, k, p)
    return out


def _p(z, h, t, k, p):
    return p * (math.exp(-.0341632 * (z - h) / t) if not k else (1 + k * (z - h) / t) ** (-.0341632 / k))


_LAYERS = _layers()


def air(h, world):
    """Pression (atmosphères), densité (kg/m³) et vitesse du son (m/s) à cette altitude."""
    if h >= world["top"]:
        return 0.0, 0.0, 300.0
    z = max(0.0, h) / world["squash"]
    l = next(x for x in reversed(_LAYERS) if z >= x[0])
    z = min(z, 1e5)
    p, t = _p(z, *l), max(180.0, l[1] + l[2] * (z - l[0]))
    return p / 101325, p / (287.053 * t), math.sqrt(1.4 * 287.053 * t)


def curve(keys, x):
    """Une courbe de KSP : entre deux points, un polynôme qui respecte leurs pentes."""
    if x <= keys[0][0]: return keys[0][1]
    for (a, y, _, out), (b, z, inn, _) in zip(keys, keys[1:]):
        if x <= b:
            w = b - a; t = (x - a) / w; t2, t3 = t * t, t * t * t
            return (2 * t3 - 3 * t2 + 1) * y + (t3 - 2 * t2 + t) * w * out + (3 * t2 - 2 * t3) * z + (t3 - t2) * w * inn
    return keys[-1][1]


def faces(items):
    """Ce que l'air touche : [surface, traînée] vers l'avant, sur les flancs, à l'arrière. Deux pièces empilées se
    cachent l'une l'autre. None s'il manque la forme d'une pièce importante."""
    front, side, back, ends = [], [], [], {}
    for i in items:
        c, n = i["p"].get("cube"), i["n"]
        if not c:
            if i["p"].get("isp") or i["p"].get("res") or i["p"].get("cmd"): return None
            continue
        side += [(c[f] * n, c[f + 1]) for f in (0, 2, 8, 10)]
        top, bottom = [c[4], c[5]], [c[6], c[7]]
        ends[id(i)] = (top, bottom)
        # n pièces semblables : empilées, seule la première a l'avant libre et la dernière l'arrière
        front.append((top, n if i.get("side") else 1)); back.append((bottom, n if i.get("side") else 1))
    for i in items:
        above = ends.get(id(i.get("over")))
        if above and id(i) in ends:
            hid = min(above[1][0], ends[id(i)][0][0])
            above[1][0] -= hid; ends[id(i)][0][0] -= hid
    return [(a[0] * k, a[1]) for a, k in front if a[0] > 0], side, [(a[0] * k, a[1]) for a, k in back if a[0] > 0]


class Drag:
    """Traînée en kN d'après les fichiers du jeu, ou d'après une surface et un coefficient moyens."""

    def __init__(self, aero, factor, cd):
        self.aero, self.factor, self.cd, self.memo = aero, factor, cd, {}

    def shape(self, items):
        self.f, self.memo = faces(items) if self.aero else None, {}
        self.a = area(items)

    def force(self, rho, v, sound):
        q = .0005 * rho * v * abs(v)
        if self.f is None: return q * self.cd * self.a
        m = round(abs(v) / sound, 2)
        if m not in self.memo:
            c = self.aero; power = curve(c["CD_POWER"], m)
            def total(l, k): return sum(a * max(0, curve(c["CD"], cd) if cd < 1 else cd) ** power for a, cd in l) * curve(c[k], m)
            self.memo[m] = (total(self.f[0], "TIP") + total(self.f[1], "SURFACE") + total(self.f[2], "TAIL")) * curve(c["MULTIPLIER"], m) * c["k"]
        return q * self.memo[m] * curve(self.aero["PSEUDOREYNOLDS"], rho * abs(v)) * self.factor


def isp_at(p, atm):
    c = p["curve"]
    for (a, x), (b, y) in zip(c, c[1:]):
        if atm <= b:
            return max(.001, x + (y - x) * (atm - a) / (b - a)) if b > a else y
    return max(.001, c[-1][1])


def wet(p, dens, res=None):
    return p.get("mass", 0) + sum(n * dens.get(r, DENS.get(r, 0)) for r, n in ((p.get("res") if res is None else res) or {}).items())


class Flight:
    """Une fusée dont le carburant se vide. items : {p, n, ign, drop, grp, res, limit, extra}
    ign : numéro d'étage où le moteur s'allume ; drop : celui où la pièce est larguée (None = jamais).
    Comme dans KSP, les étages partent du plus grand numéro. grp : réservoirs qui communiquent."""

    def __init__(self, items, dens):
        self.dens, self.items = dens, [i for i in items if not i["p"].get("clamp")]
        self.pools, self.engines = {}, []
        for k, i in enumerate(self.items):
            i["k"] = k
            for r, a in ((i["p"].get("res") if i.get("res") is None else i["res"]) or {}).items():
                key = (k, r) if r == "SolidFuel" else (i["grp"], r)
                a, d = self.pools.get(key, (0.0, i["drop"]))
                self.pools[key] = [a + ((i["p"].get("res") if i.get("res") is None else i["res"])[r]) * i["n"], i["drop"]]
            if i["p"].get("isp") and not i["p"].get("sepmotor") and i.get("ign") is not None:
                self.engines.append(i)
        self.dry = sum((i["p"].get("mass", 0) + i.get("extra", 0)) * i["n"] for i in self.items)
        nums = {i["ign"] for i in self.engines} | {i["drop"] for i in self.items if i["drop"] is not None}
        self.todo = sorted(nums, reverse=True)
        self.on, self.stage = [], None
        self.next()

    def d(self, r): return self.dens.get(r, DENS.get(r, 0))
    def mass(self): return self.dry + sum(a * self.d(r) for (_, r), (a, _) in self.pools.items())

    def next(self):
        """Étage suivant : largue, puis allume."""
        s = self.stage = self.todo.pop(0) if self.todo else 0
        gone = [i for i in self.items if i["drop"] is not None and i["drop"] >= s]
        self.items = [i for i in self.items if i not in gone]
        self.dry -= sum((i["p"].get("mass", 0) + i.get("extra", 0)) * i["n"] for i in gone)
        self.pools = {k: v for k, v in self.pools.items() if v[1] is None or v[1] < s}
        self.engines = [e for e in self.engines if e in self.items]
        self.on = [e for e in self.engines if e["ign"] >= s and self.fed(e)]

    def keys(self, e):
        return {r: ((e["k"], r) if r == "SolidFuel" else (e["grp"], r)) for r in e["p"]["mix"] if self.d(r) > 0}

    def fed(self, e):
        ks = self.keys(e)
        return bool(ks) and all(self.pools.get(k, (0,))[0] > 1e-6 for k in ks.values())

    def flow(self, e):      # débit en t/s : constant, c'est la poussée qui change avec la pression
        return e["p"]["maxThrust"] * e["n"] * e.get("limit", 1) / (e["p"]["isp"] * G0)

    def thrust(self, atm): return sum(self.flow(e) * G0 * isp_at(e["p"], atm) for e in self.on)

    def rates(self):
        out = {}
        for e in self.on:
            mix, f = e["p"]["mix"], self.flow(e)
            total = sum(q * self.d(r) for r, q in mix.items())
            for r, k in self.keys(e).items(): out[k] = out.get(k, 0) + f * mix[r] / total
        return out

    def until(self):        # secondes avant qu'un réservoir se vide
        return min((self.pools[k][0] / q for k, q in self.rates().items() if q > 0), default=0)

    def burn(self, dt):
        for k, q in self.rates().items(): self.pools[k][0] = max(0.0, self.pools[k][0] - q * dt)
        self.on = [e for e in self.on if self.fed(e)]

    def spent(self):
        """Peut-on passer à l'étage suivant ? Quand les moteurs qu'il largue sont vides, sinon quand tout est éteint."""
        if not self.todo: return False
        falls = [e for e in self.engines if e["drop"] is not None and e["drop"] >= self.todo[0]]
        return not any(e in self.on for e in (falls or self.on))


def stages(items, world, dens):
    """Bilan de chaque étage dans le vide, et poussée au sol."""
    f, g, out = Flight(items, dens), world["mu"] / world["R"] ** 2, []
    while True:
        m0, dv, t = f.mass(), 0.0, 0.0
        row = {"mass": m0, "asl": f.thrust(1.0), "vac": f.thrust(0.0), "engines": [(sum(e["n"] for e in f.on if e["p"]["title"] == t), t) for t in dict.fromkeys(e["p"]["title"] for e in f.on)]}
        while f.on and not f.spent():
            dt, F, m = f.until(), f.thrust(0.0), f.mass()
            f.burn(dt)
            dv += F / ((m - f.mass()) / dt) * math.log(m / f.mass()) if dt > 0 and m > f.mass() else 0
            t += dt
        if dv > 0:
            out.append(dict(row, end=f.mass(), dv=dv, burn=t, twr=row["asl"] / (m0 * g), twr_vac=row["vac"] / (m0 * g)))
        if not f.todo: return out
        f.next()


def area(items):
    """Surface vue de face : la pièce la plus large de la pile, plus ce qui est accroché sur les côtés."""
    a = lambda i: math.pi / 4 * WIDTH.get(i["p"].get("size"), 0 if i.get("side") else 1.25) ** 2
    side = sum(a(i) * i["n"] for i in items if i.get("side") and (i["p"].get("isp") or i["p"].get("res")))
    return max((a(i) for i in items if not i.get("side")), default=0) + min(side, sum(a(i) * i["n"] for i in items if i.get("side") and i["p"].get("isp")))


def climb(items, world, dens, drag):
    """Tir à la verticale, plein gaz, étages enchaînés. Rend l'altitude maximale (None : la fusée ne retombe pas)."""
    f, R, mu = Flight(items, dens), world["R"], world["mu"]
    h = v = t = vmax = gmax = gain = 0.0
    burnout, track, shape, lift = None, [(0, 0)], None, None
    while t < 7200:
        while f.spent(): f.next()
        if not f.on and burnout is None and lift is not None: burnout = (t, h, v)
        if f.on: burnout = None
        if not f.on and (v <= 0 or h >= world["top"]): break
        dt = min(.05, f.until()) if f.on else .1
        atm, rho, sound = air(h, world)
        if shape != f.stage: shape = f.stage; drag.shape(f.items)
        m, T = f.mass(), f.thrust(atm)
        push = (T - drag.force(rho, v, sound)) / m
        a = push - mu / (R + h) ** 2
        if f.on: f.burn(max(dt, 1e-6))
        if h <= 0 and a <= 0 and v <= 0:
            t += dt; continue             # posée sur le pas de tir, trop lourde pour l'instant
        if lift is None: lift = t
        gmax = max(gmax, max(0.0, a) / G0)  # accélération verticale nette, après gravité et traînée
        v += a * dt; h += v * dt; t += dt; gain += T / m * dt
        vmax = max(vmax, v)
        if t - track[-1][0] >= 1: track.append((round(t, 1), round(h)))
        if h < 0: break
    e = v * v / 2 - mu / (R + h)
    top = max(0.0, h) if v <= 0 else None if e >= 0 else -mu / e - R
    return {"alt": top, "vmax": vmax, "gmax": gmax, "burnout": burnout or (t, h, v), "track": track, "lift": lift, "gain": gain}


def study(items, rss, dens=None, aero=None):
    """Tout ce qu'on sait dire d'une fusée. Altitudes : [défavorable, favorable]."""
    dens, world = dens or {}, WORLDS[bool(rss)]
    st = stages(items, world, dens)
    out = {"mass": sum((wet(i["p"], dens, i.get("res")) + i.get("extra", 0)) * i["n"] for i in items if not i["p"].get("clamp")),
           "stages": st, "dv": sum(s["dv"] for s in st), "world": world["name"], "rss": bool(rss), "aero": bool(aero and faces(items))}
    if st:
        lo, hi = (climb(items, world, dens, Drag(aero, k, c)) for k, c in zip(MARGIN, CD))
        out.update(alt=[None if r["alt"] is None else round(r["alt"]) for r in (lo, hi)], vmax=[lo["vmax"], hi["vmax"]], gmax=hi["gmax"], gain=lo["gain"], burnout=lo["burnout"], track=lo["track"], track_hi=hi["track"], lifts=lo["lift"] is not None,
                   space=reach(lo["alt"], hi["alt"], world["top"]), orbit=out["dv"] >= world["orbit"])
    return out


def reach(lo, hi, goal):
    over = lambda x: x is None or x >= goal
    return "oui" if over(lo) else "limite" if over(hi) else "non"


# ---------- de la liste de pièces, ou du plan du jeu, à une fusée calculable ----------

def stack(parts):
    """parts : de haut en bas, {p, n, side}. Un séparateur coupe la pile : ce qui est dessous part d'abord."""
    cuts = sum(1 for x in parts if x["p"].get("dec") == "pile" and not x.get("side"))
    items, level = [], 0
    for x in parts:
        if x["p"].get("dec") == "pile" and not x.get("side"): level += 1
        i = {"p": x["p"], "n": x.get("n", 1), "ign": level, "drop": level - 1 if level else None, "grp": level, "side": bool(x.get("side"))}
        if not i["side"]: i["over"] = next((o for o in reversed(items) if not o["side"]), None)
        items.append(i)
    for l in range(cuts + 1):
        side = [i for i in items if i["side"] and i["grp"] == l]
        if any(i["p"].get("isp") for i in side):
            free = any(i["p"].get("dec") for i in side)      # sans séparateur latéral, les propulseurs vides restent accrochés
            for i in side: i["grp"] = "c%d" % l; i["drop"] = l - .5 if free else i["drop"]
    return items


def craft_items(parts, index):
    """parts : les PART d'un .craft (craft.py). Rend (items, noms inconnus). Suit l'arbre des pièces depuis la capsule."""
    ids = {p.get("part"): p for p in parts}
    # Un vieux plan cite parfois l'ancienne pièce, remplacée depuis par sa version « .v2 ».
    info = {k: index.get(k.rsplit("_", 1)[0]) or index.get(k.rsplit("_", 1)[0] + ".v2") for k in ids if k}
    near = {k: [] for k in info}
    aslist = lambda x: x if isinstance(x, list) else [x] if x else []
    for k in info:
        for c in aslist(ids[k].get("link")):
            if c in near: near[k].append(c); near[c].append(k)
    order = [k for k in info if k]
    head = next((k for k in order[:1] if (info[k] or {}).get("cmd")), None) or next((k for k in order if (info[k] or {}).get("cmd")), order[0] if order else None)
    made, items, todo, seen = {}, [], [(head, None, 0, False)] if head else [], {head}
    while todo:
        k, drop, grp, side = todo.pop()
        p, raw = info[k], ids[k]
        num = lambda key, d: _float(raw.get(key), d)
        dec = p and (p.get("dec") or p.get("dec_off"))
        if dec and str(raw.get("stg_on", "True")) != "False":
            s, grp = num("istg", -1), k
            if s >= 0 and (drop is None or s > drop): drop = s      # la première coupure sur le chemin emporte tout le reste
            side = side or dec == "cote"
        if p:
            engine = next((m for m in aslist(raw.get("MODULE")) if str(m.get("name", "")).startswith("ModuleEngines")), {})
            res = {r.get("name"): _float(r.get("amount"), 0) for r in aslist(raw.get("RESOURCE"))}
            def vector(value, size):
                try:
                    values = [float(v.strip()) for v in str(value).split(",")]
                    return values if len(values) == size else None
                except (TypeError, ValueError):
                    return None
            links = [str(v) for v in aslist(raw.get("link")) if v]
            att = [str(v) for v in aslist(raw.get("attN")) if v]
            items.append({"p": p, "n": 1, "ign": num("istg", 0), "drop": drop, "grp": grp, "side": side or not str(raw.get("attN", "")) and bool(raw.get("srfN")),
                          "res": res or None, "extra": num("modMass", 0), "limit": _float(engine.get("thrustPercentage"), 100) / 100,
                          "instance": k, "position": vector(raw.get("pos"), 3), "rotation": vector(raw.get("rot"), 4),
                          "attach_nodes": att, "surface_attach": str(raw.get("srfN") or ""), "links": links, "stage": num("istg", 0)})
            made[k] = items[-1]
        for c in near[k]:
            if c not in seen: seen.add(c); todo.append((c, drop, grp, side))
    for k, i in made.items():        # qui est posé sur qui : une face collée à une autre ne freine pas
        for a in aslist(ids[k].get("attN")):
            node, _, other = str(a).partition(",")
            m = re.match(r"\s*(.+?_\d+)(?:_-?[\d.]+\||\s*$)", other)      # « nom_numéro_x|y|z »
            if node.strip() == "top" and m: i["over"] = made.get(m.group(1))
    unknown = {k.rsplit("_", 1)[0] for k in info if k and not info[k]}
    # Ne jamais laisser une pièce du fichier .craft disparaître silencieusement du bilan :
    # les éléments sans chemin d'attache depuis la capsule sont signalés et le calcul global est suspendu.
    unknown.update("non reliée au vaisseau: " + k.rsplit("_", 1)[0] for k in info if k and k not in seen)
    return items, sorted(unknown)


def _float(x, d):
    try: return float(x)
    except (TypeError, ValueError): return d
