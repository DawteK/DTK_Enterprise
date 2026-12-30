"""
Le bureau des plans : une fusée complète, dessinée pièce par pièce, que le directeur construit lui-même dans KSP.

Le code choisit les pièces parmi celles de l'entreprise, les empile par leurs vrais points d'attache (partsindex.py),
vérifie l'ensemble avec simulateur.py et refuse un plan qui ne tient pas. L'IA ne fait que le présenter.
Rien n'est écrit dans KSP : ni fichier de vaisseau, ni lancement.
"""
import math, re, time

import etude
import simulateur as sim

DIAM = {0: .625, 1: 1.25, 2: 2.5, 3: 3.75, 4: 5.0}       # taille d'un point d'attache, quand le profil de la pièce ne tranche pas
LIMITS = {0: (18, 20, 30), 1: (140, 36, 255)}            # niveau du pas de tir et du hangar : tonnes, mètres, pièces
BUDGET_S = 7                                             # le serveur attend 12 s : on rend la meilleure fusée trouvée avant
MIN_TWR, MIN_TWR_UP = 1.3, .8
n = etude.n


# ---------- la forme d'une pièce ----------
def node(p, side):
    """« top », ou « bottom01 » sur quelques pièces."""
    at = p.get("nodes") or {}
    return at.get(side) or next((at[k] for k in sorted(at) if k.startswith(side)), None)


def width(p, side):
    """Le diamètre à ce bout de la pièce. La taille du point d'attache le donne quand le profil la confirme ; sinon le profil décide,
    car KSP écrit parfois 1 par défaut (le bouclier de 0,625 m). Une capsule finit souvent plus étroite que son profil ne le dit."""
    prof = [sim.WIDTH[x] for x in p.get("prof") or [] if x in sim.WIDTH]
    at = node(p, side)
    d = DIAM.get(at[3]) if at and at[3] is not None else None
    return d if d and (d in prof or not prof or p.get("cmd")) else prof[0] if prof else None


def joins(p, side, d):
    """Ce bout de la pièce est-il au diamètre d ?"""
    return abs((width(p, side) or 0) - d) < .01


def span(p):
    """(haut, bas) de la pièce, en mètres depuis son origine. Au bout de la pile, la boîte mesurée par le jeu remplace un point absent."""
    top, bottom, box = node(p, "top"), node(p, "bottom"), p.get("box")
    d = width(p, "bottom") or width(p, "top") or 1.25
    hi = top[1] if top else box[1] + box[4] / 2 if box else bottom[1] + d * .6 if bottom else None
    lo = bottom[1] if bottom else box[1] - box[4] / 2 if box else top[1] - d if top else None
    return hi, lo


def shape(p):
    if p.get("chute"): return "parachute"
    if p.get("cmd"): return "capsule" if p.get("crew") else "sonde"
    if p.get("shield"): return "bouclier"
    if p.get("dec"): return "separateur"
    if p.get("isp"): return "poudre" if "SolidFuel" in p["fuel"] else "moteur"
    if p.get("lift"): return "aileron"
    return "reservoir" if etude._tank(p) else "piece"


def fits(up, low):
    """Pourquoi ces deux pièces ne s'empilent pas ; vide si tout va bien."""
    if not node(up, "bottom"): return f"{up['title']} n'a pas de point d'attache en bas"
    if not node(low, "top"): return f"{low['title']} n'a pas de point d'attache en haut"
    a, b = width(up, "bottom"), width(low, "top")
    if a and b and not joins(low, "top", a): return f"{up['title']} mesure {n(a, 3).rstrip('0')} m en bas et {low['title']} {n(b, 3).rstrip('0')} m en haut"
    return ""


def layout(pile, fins=None):
    """Pose chaque pièce : le point du bas de l'une touche le point du haut de la suivante, comme dans KSP.
    pile : [{name, p, n}] de haut en bas. Rend les pièces placées, la base de la fusée à zéro."""
    out, y = [], None
    for x in pile:
        for _ in range(x.get("n", 1)):
            p = x["p"]; hi, lo = span(p)
            o = 0.0 if y is None else y - node(p, "top")[1]
            out.append({"name": x["name"], "p": p, "y": o, "hi": o + hi, "lo": o + lo, "wt": width(p, "top") or width(p, "bottom") or 1.25, "wb": width(p, "bottom") or width(p, "top") or 1.25, "limit": x.get("limit", 1)})
            y = o + node(p, "bottom")[1] if node(p, "bottom") else None
    base = min(i["lo"] for i in out)
    for i in out:
        for k in ("y", "hi", "lo"): i[k] -= base
    if fins:
        # Le bas de l'aileron s'aligne sur le bas du corps du premier étage, jamais sur la tuyère.
        body = next((i for i in reversed(out) if shape(i["p"]) in ("reservoir", "poudre")), None)
        if body:
            p, box = fins["p"], fins["p"].get("box") or [0, 0, 0, .6, .7, .05]
            lo = body["lo"] + (.12 * (body["hi"] - body["lo"]) if shape(body["p"]) == "poudre" else 0)
            out.append({"name": fins["name"], "p": p, "n": fins["n"], "fin": True, "on": body["p"]["title"], "lo": lo, "hi": lo + min(box[4], body["hi"] - lo), "y": lo + box[4] / 2, "wt": body["wb"], "wb": body["wb"], "out": max(box[3], box[5]), "limit": 1})
    return out


# ---------- les contrôles ----------
def balance(placed, dens):
    """Masse contre surface, vues de côté. Pour chaque état du vol, étages largués un à un, la distance entre le centre de masse et
    le centre de la silhouette, en diamètres ; positive, l'air redresse la fusée. Rend [au départ, après chaque séparation], au pire de plein ou vide.
    La silhouette découpée est la règle prudente des fusées-modèles : elle place l'appui de l'air plus haut qu'il n'est."""
    def state(l):
        gap, cut = [], max((k for k, i in enumerate(l) if i["p"].get("dec") == "pile" and any(x["p"].get("isp") for x in l[k:])), default=-1)
        for empty in (False, True):
            m = my = a = ay = 0
            for k, i in enumerate(l):
                q, p = i.get("n", 1), i["p"]
                w = (p.get("mass", 0) if empty and k > cut else sim.wet(p, dens)) * q
                c, h = (i["hi"] + i["lo"]) / 2, i["hi"] - i["lo"]
                s = h * i["out"] * .7 * q / 2 if i.get("fin") else h * (i["wt"] + i["wb"]) / 2
                m += w; my += w * c; a += s; ay += s * c
            gap.append((my / m - ay / a) / max(i["wb"] for i in l))
        return min(gap), l[:cut] if cut > 0 else []
    out, l = [], placed
    while l and any(i["p"].get("isp") for i in l):
        g, l = state(l); out.append(g)
    return out


def order(pile):
    """L'ordre des étages, du premier appui sur Espace au dernier. Un séparateur part avec le moteur qu'il libère."""
    out, up = [], list(reversed(pile))
    fire = [x for x in up if x["p"].get("isp") or x["p"].get("dec")]
    cur = []
    for x in fire:
        if x["p"].get("dec") and cur: out.append(cur); cur = []
        if x["p"].get("isp") and any(y["p"].get("isp") for y in cur): out.append(cur); cur = []
        cur.append(x)
    if cur: out.append(cur)
    chutes = [x for x in pile if x["p"].get("chute")]
    return out + ([chutes] if chutes else [])


def check(pile, placed, s, ctx, crew):
    """[(gravité, phrase)] : « non » interdit le plan, « attention » s'affiche, « oui » est un point vérifié."""
    out, free = [], ctx.get("unlocked")
    parts = sum(i.get("n", 1) for i in placed)
    no = lambda ok, good, bad: out.append(("oui", good) if ok else ("non", bad))
    locked = sorted({i["p"]["title"] for i in placed if free is not None and i["name"] not in free})
    no(not locked, "Toutes les pièces sont disponibles à l'atelier.", "Pièces pas encore disponibles : " + ", ".join(locked) + ".")
    bad = [w for a, b in zip(pile, pile[1:]) for w in [fits(a["p"], b["p"])] if w] + [w for x in pile if x.get("n", 1) > 1 for w in [fits(x["p"], x["p"])] if w]
    no(not bad, "Chaque pièce s'emboîte sur la suivante, au même diamètre.", "Ne s'emboîte pas : " + " ; ".join(bad) + ".")
    cap = LIMITS.get(ctx.get("pad"))
    height = max(i["hi"] for i in placed)
    if cap: no(s["mass"] <= cap[0] and height <= cap[1], f"Le pas de tir accepte {cap[0]} t et {cap[1]} m.", f"Trop lourde ou trop haute pour le pas de tir ({cap[0]} t et {cap[1]} m au plus).")
    cap = LIMITS.get(ctx.get("vab"))
    if cap: no(parts <= cap[2], f"{parts} pièces, sur {cap[2]} permises.", f"{parts} pièces, le hangar en accepte {cap[2]}.")
    if crew: no(any(x["p"].get("chute") and not x["p"].get("drogue") for x in pile), "Un parachute ramène l'équipage.", "Aucun parachute capable de poser l'équipage : un parachute de freinage ne suffit pas.")
    motors = [k for k, x in enumerate(pile) if x["p"].get("isp")]
    no(all(any(y["p"].get("dec") for y in pile[a:b]) for a, b in zip(motors, motors[1:])), "Un séparateur se trouve entre deux moteurs." if len(motors) > 1 else "Un seul moteur à allumer.", "Deux moteurs sans séparateur entre eux.")
    twr = s["stages"][0]["twr"] if s["stages"] else 0
    no(s.get("lifts") and twr >= MIN_TWR, f"Poussée au départ : {n(twr, 1)} fois son poids.", "Elle ne décolle pas franchement.")
    # L'air doit pousser derrière le centre de masse, sinon la fusée se retourne.
    gaps = balance(placed, ctx["index"].get("_dens") or {})
    helped = any(x["p"].get("gimbal") or x["p"].get("wheel") for x in pile)
    if min(gaps) < (-.75 if helped else 0): out.append(("non", "Elle risque de se retourner : trop de surface à l'avant."))
    elif gaps[0] < 0: out.append(("attention", "Équilibre juste : garde le SAS allumé et vole droit."))
    elif min(gaps) < 0: out.append(("attention", "Stable au départ ; après une séparation, l'équilibre est plus juste : garde le SAS allumé."))
    else: out.append(("oui", "Stable : le poids est devant l'appui de l'air, pleine comme vide."))
    return out


# ---------- le choix de la fusée ----------
def _all(ctx):
    free = ctx.get("unlocked")
    return [{"name": k, "p": p} for k, p in etude._parts(ctx["index"]) if (free is None or k in free) and p.get("mass") and not p.get("vary")]


def _keep(l, k):
    """Les meilleurs compromis entre delta-v et prix : une fusée plus chère qui ne donne pas plus ne sert à rien."""
    out, top = [], 0
    for x in sorted(l, key=lambda x: (x["cost"], -x["dv"])):
        if x["dv"] > top * 1.02: out.append(x); top = x["dv"]
    return out[-k:]


cost = lambda pile: sum(x["p"].get("cost", 0) * x.get("n", 1) for x in pile)
flat = lambda pile, fins=None: [dict(x, n=x.get("n", 1)) for x in pile] + ([dict(fins, side=True)] if fins else [])


def _items(pile, fins=None):
    items = sim.stack(flat(pile, fins))
    for i, x in zip(items, flat(pile, fins)): i["limit"] = x.get("limit", 1)
    return items


def options(ctx, crew, orbit):
    """Toutes les fusées droites possibles : [{pile, dv, cost}], de la moins chère à la plus chère."""
    parts, dens, world = _all(ctx), ctx["index"].get("_dens") or {}, sim.WORLDS[bool(ctx["rss"])]
    two = lambda p: node(p, "top") and node(p, "bottom")
    kind = lambda k: [x for x in parts if shape(x["p"]) == k and not x["p"].get("drogue")]
    heads = sorted((x for x in kind("capsule" if crew else "sonde") if node(x["p"], "bottom") and (not crew or x["p"].get("crew", 0) >= crew)), key=lambda x: sim.wet(x["p"], dens))
    out, why = [], ""
    if not heads: return [], "aucune capsule assez grande n'est disponible" if crew else "aucune sonde n'est disponible : il faudrait un équipage"
    for head in heads[:3]:
        d = width(head["p"], "bottom")
        if not d: continue
        chute = min((x for x in kind("parachute") if node(head["p"], "top") and node(x["p"], "bottom") and not fits(x["p"], head["p"])), key=lambda x: x["p"]["mass"], default=None)
        if crew and not chute: why = why or f"aucun parachute ne s'emboîte sur {head['p']['title']}"; continue
        same = lambda l: [x for x in l if two(x["p"]) and joins(x["p"], "top", d) and joins(x["p"], "bottom", d)]
        dec = min(same(kind("separateur")), key=lambda x: (x["p"]["mass"], x["p"].get("cost", 0)), default=None)
        dec = dec if dec and dec["p"]["dec"] == "pile" else None
        shield = min(same(kind("bouclier")), key=lambda x: x["p"]["mass"], default=None) if orbit else None
        tanks = [x for x in same(kind("reservoir")) if {"LiquidFuel", "Oxidizer"} <= set(x["p"]["res"])]
        top = lambda l: [x for x in l if node(x["p"], "top") and joins(x["p"], "top", d)]
        solids = [x for x in top(kind("poudre")) if (x["p"].get("res") or {}).get("SolidFuel")]
        liquids = [x for x in top(kind("moteur")) if set(x["p"]["fuel"]) == {"LiquidFuel", "Oxidizer"}]
        base = ([chute] if chute else []) + [head] + ([shield] if shield else []) + ([dec] if dec else [])
        wet = [[dict(t, n=k), e] for e in liquids for t in tanks for k in range(1, 7)]
        lows, last = [[x] for x in solids] + wet, wet if orbit else [[x] for x in solids] + wet     # une orbite se finit au sommet : il faut un moteur qui se rallume, pas de la poudre
        def rate(pile):
            st = sim.stages(_items(pile), world, dens)
            if not st or st[0]["twr"] < MIN_TWR or any(x["twr_vac"] < MIN_TWR_UP for x in st[1:]): return None
            return {"pile": pile, "dv": sum(x["dv"] for x in st), "cost": cost(pile), "twr": st[0]["twr"], "count": sum(x.get("n", 1) for x in pile)}
        one = [r for r in (rate(base + l) for l in last) if r]
        out += one
        if dec:       # un second étage, qui s'allume en altitude : une tuyère large n'y gêne personne
            ups = []
            for l in last:
                if not node(l[-1]["p"], "bottom") or fits(l[-1]["p"], dec["p"]): continue
                st = sim.stages(_items(base + l), world, dens)
                if st and st[0]["twr_vac"] >= MIN_TWR_UP: ups.append({"l": l, "dv": st[0]["dv"], "cost": cost(l)})
            for u in _keep(ups, 10): out += [r for r in (rate(base + u["l"] + [dec] + l) for l in lows) if r]
        if orbit and not wet: why = why or "il faut un réservoir et un moteur à ergols liquides, qui se rallume au sommet ; la poudre seule ne suffit pas"
        if not one and not out and not why: why = "aucun moteur disponible ne fait décoller cette capsule"
    return sorted(out, key=lambda r: (r["cost"] + 25 * r["count"], -r["dv"])), why


def fins_for(ctx, pile):
    """Quatre ailerons, les plus légers qui se posent sur un flanc."""
    body = next((x["p"] for x in reversed(pile) if shape(x["p"]) in ("reservoir", "poudre")), None)
    if not body or (body.get("rules") and not body["rules"][3]): return None
    f = min((x for x in _all(ctx) if shape(x["p"]) == "aileron" and x["p"].get("srf") and (not x["p"].get("rules") or x["p"]["rules"][1])), key=lambda x: (x["p"]["mass"], x["p"].get("cost", 0)), default=None)
    return dict(f, n=4) if f else None


def _try(pile, fins, ctx):
    items = _items(pile, fins)
    return sim.study(items, ctx["rss"], ctx["index"].get("_dens"), ctx["index"].get("_aero"))


def _low(s):
    a = s.get("alt")
    return 0 if not a else 9e12 if a[0] is None else a[0]


def _tuned(pile, ctx):
    """Le limiteur du propulseur à poudre du bas : un départ trop violent gaspille sa poussée contre l'air."""
    fins, best = fins_for(ctx, pile), None
    solid = shape(pile[-1]["p"]) == "poudre"
    for k in (1, .8, .6, .5, .4) if solid else (1,):
        p = pile[:-1] + [dict(pile[-1], limit=k)]
        s = _try(p, fins, ctx)
        if not s["stages"] or s["stages"][0]["twr"] < MIN_TWR + .2 * (k < 1): break
        if best is None or _low(s) > _low(best[1]) * 1.03: best = (p, s, fins)
    return best


def choose(ctx, goal, orbit, crew):
    """La fusée la moins chère qui atteint l'objectif avec sa marge. Rend (choix, meilleure sinon, raison)."""
    l, why = options(ctx, crew, orbit)
    world, end, best = sim.WORLDS[bool(ctx["rss"])], time.monotonic() + BUDGET_S, None
    if not l: return None, None, why
    if orbit: need = world["orbit"] * 1.05
    else: need = math.sqrt(2 * world["mu"] / world["R"] ** 2 * goal * 1000 * world["R"] / (world["R"] + goal * 1000))
    score = lambda t: t["s"]["gain"] if orbit else _low(t["s"])
    def good(r):
        t = _tuned(r["pile"], ctx)
        if not t: return None
        pile, s, fins = t
        placed = layout(pile, fins)
        c = check(pile, placed, s, ctx, crew)
        return None if any(g == "non" for g, _ in c) else {"pile": pile, "fins": fins, "s": s, "placed": placed, "checks": c}
    for r in [r for r in l if r["dv"] >= need]:
        if time.monotonic() > end: break
        t = good(r)
        if not t: continue
        # Une orbite se juge sur la poussée vraiment donnée dans l'air, pas sur le delta-v du vide.
        if (t["s"]["gain"] >= need and _low(t["s"]) >= 3 * world["top"]) if orbit else _low(t["s"]) >= goal * 1000: return t, None, ""
        if best is None or score(t) > score(best): best = t
    if best is None:            # rien n'approche : dire ce que l'atelier sait faire de mieux
        end = time.monotonic() + 2
        for r in sorted(l, key=lambda r: -r["dv"])[:12]:
            t = good(r)
            if t and (best is None or score(t) > score(best)): best = t
            if time.monotonic() > end: break
    return None, best, "" if best else "aucune fusée ne passe tous les contrôles avec les pièces disponibles"


def imposed(req, ctx, crew):
    """Les pièces que le directeur a citées, telles quelles ; un parachute oublié est ajouté."""
    got, notes, missing = etude.build(req["pieces"], ctx)
    if missing: return None, notes, "pièces non reconnues : " + " ; ".join(missing)
    odd = [x["p"]["title"] for x in got if x["side"] and shape(x["p"]) != "aileron" or x["p"].get("dec") == "cote"]
    if odd: return None, notes, "ce bureau ne dessine que des fusées droites, avec des ailerons ; à poser sur les flancs : " + ", ".join(odd)
    fins = next((dict(x, n=max(3, min(8, x["n"]))) for x in got if shape(x["p"]) == "aileron"), None)
    pile = [{k: x[k] for k in ("name", "p", "n")} for x in got if shape(x["p"]) != "aileron"]
    head = next((k for k, x in enumerate(pile) if x["p"].get("cmd")), None)
    if head is None: return None, notes, "il manque une capsule ou une sonde"
    if pile[head]["p"].get("crew") and not any(x["p"].get("chute") and not x["p"].get("drogue") for x in pile):
        c = min((x for x in _all(ctx) if x["p"].get("chute") and not x["p"].get("drogue") and node(x["p"], "bottom") and node(pile[0]["p"], "top") and not fits(x["p"], pile[0]["p"])), key=lambda x: x["p"]["mass"], default=None)
        if c: pile.insert(0, c); notes.append(f"{c['p']['title']} ajouté : il manquait un parachute.")
    pile.sort(key=lambda x: 0 if x["p"].get("chute") else 1)      # le parachute coiffe toujours la pile
    bad = [w for a, b in zip(pile, pile[1:]) for w in [fits(a["p"], b["p"])] if w]
    if bad: return None, notes, "ne s'emboîte pas : " + " ; ".join(bad)
    if not any(x["p"].get("isp") for x in pile): return None, notes, "il manque un moteur"
    s = _try(pile, fins, ctx)
    if not s["stages"]: return None, notes, "aucun moteur n'est alimenté"
    placed = layout(pile, fins)
    return {"pile": pile, "fins": fins, "s": s, "placed": placed, "checks": check(pile, placed, s, ctx, crew if any(x["p"].get("crew") for x in pile) else 0)}, notes, ""


# ---------- le plan, prêt à lire et à dessiner ----------
WHERE = {"parachute": "tout en haut", "capsule": "", "sonde": "", "bouclier": "sous la capsule, côté bombé vers le bas", "separateur": "flèches vers le haut", "reservoir": "", "poudre": "", "moteur": "tuyère vers le bas", "piece": ""}
ROLE = {"parachute": "Parachute", "capsule": "Capsule", "sonde": "Sonde", "bouclier": "Bouclier thermique", "separateur": "Séparateur", "reservoir": "Réservoir", "poudre": "Propulseur à poudre", "moteur": "Moteur", "aileron": "Ailerons", "piece": "Pièce"}


def _steps(t):
    pile, fins = t["pile"], t["fins"]
    head = next(k for k, x in enumerate(pile) if x["p"].get("cmd"))
    out = [f"Commence par {pile[head]['p']['title']} : la première pièce posée porte toutes les autres."]
    for x in reversed(pile[:head]): out.append(f"Au-dessus, sur le point d'attache du haut : {x['p']['title']}.")
    for up, x in zip(pile[head:], pile[head + 1:]):
        k, where = x.get("n", 1), WHERE[shape(x["p"])]
        out.append(f"Sous {up['p']['title']} : " + (f"{k} × {x['p']['title']}, l'un sous l'autre" if k > 1 else x["p"]["title"]) + (f", {where}" if where else "") + ".")
    if fins:
        on = next(i["on"] for i in t["placed"] if i.get("fin"))
        out.append(f"Règle la symétrie sur {fins['n']} (touche X) et l'aimant d'angle (touche C), puis pose {fins['p']['title']} tout en bas de {on}.")
    for x in pile:
        if x.get("limit", 1) < 1: out.append(f"Clic droit sur {x['p']['title']} : limiteur de poussée à {n(x['limit'] * 100)} %.")
    return out + ["Vérifie l'ordre des étages à droite de l'écran : il est rarement juste tout seul."]


def _flight(t, goal, orbit, crew):
    s, out = t["s"], ["SAS allumé avant le départ" + ("" if shape(t["pile"][-1]["p"]) == "poudre" else ", plein gaz") + ", puis Espace."]
    if orbit: out.append("Incline peu à peu vers l'est pendant la montée, coupe quand le sommet atteint l'altitude voulue, puis accélère à ce sommet.")
    else: out.append("Vole droit vers le haut, sans incliner.")
    if len(s["stages"]) > 1: out.append("Passe à l'étage suivant dès que le moteur du bas s'éteint.")
    if any(x["p"].get("dec") for x in t["pile"]) and any(x["p"].get("chute") for x in t["pile"]): out.append("Largue le dernier étage avant de redescendre : le parachute ne porte alors que " + ("la capsule." if crew else "la sonde."))
    elif crew: out.append("Sans séparateur, la capsule redescend avec le propulseur vide : l'arrivée au sol est plus rude.")
    if any(x["p"].get("chute") for x in t["pile"]): out.append("N'ouvre le parachute qu'en fin de descente, quand KSP l'indique sans danger.")
    return out


def draw(t, title, goal, orbit, crew, notes, ctx):
    placed, s, pile = t["placed"], t["s"], t["pile"]
    st = order(pile)
    when = {id(x): len(st) - 1 - k for k, l in enumerate(st) for x in l}
    rows = [dict(name=x["name"], title=x["p"]["title"], role=ROLE[shape(x["p"])], n=x.get("n", 1), stage=when.get(id(x))) for x in pile]
    if t["fins"]: rows.append(dict(name=t["fins"]["name"], title=t["fins"]["p"]["title"], role=ROLE["aileron"], n=t["fins"]["n"], stage=None))
    num, k, left = [], 0, 0
    for i in placed:                       # chaque pièce dessinée renvoie à sa ligne dans la liste
        if i.get("fin"): num.append(len(rows)); continue
        if not left: k += 1; left = rows[k - 1]["n"]
        num.append(k); left -= 1
    r = lambda x: round(x, 3)
    act = lambda x: ("allume " if x["p"].get("isp") else "libère " if x["p"].get("dec") else "ouvre ") + x["p"]["title"]
    total = cost(pile) + (t["fins"]["p"].get("cost", 0) * t["fins"]["n"] if t["fins"] else 0)
    v = etude.view(title, s, [], goal)
    return {"title": title, "goal": goal, "orbit": bool(orbit), "crew": crew, "world": v["world"], "air": v["air"], "rss": s["rss"],
            "height": r(max(i["hi"] for i in placed)), "width": r(max(i["wb"] + 2 * i.get("out", 0) for i in placed)),
            "draw": [{"k": q, "shape": shape(i["p"]), "lo": r(i["lo"]), "hi": r(i["hi"]), "wt": i["wt"], "wb": i["wb"], **({"out": r(i["out"])} if i.get("fin") else {})} for i, q in zip(placed, num)],
            "parts": rows, "steps": _steps(t), "stages": [[len(st) - 1 - k, " et ".join(act(x) for x in sorted(l, key=lambda x: not x["p"].get("dec")))] for k, l in enumerate(st)],
            "flight": _flight(t, goal, orbit, crew), "checks": [list(c) for c in t["checks"]], "notes": notes[:3],
            "mass": s["mass"], "dv": s["dv"], "twr": s["stages"][0]["twr"], "alt": s.get("alt"), "cost": total, "count": sum(i.get("n", 1) for i in placed), "limit": pile[-1].get("limit", 1),
            "exact": ctx["index"].get("_src") == "jeu", "aero": s["aero"]}


def text(v):
    """Ce que l'employé lit avant de présenter son plan."""
    alt = "" if v["orbit"] or not v["alt"] else f" Sommet ESTIMÉ {etude.span(v['alt'])}."
    return (f"PLAN PRÊT ET AFFICHÉ : « {v['title']} ». C'est un plan : le directeur construit lui-même la fusée au hangar, rien n'y a été posé.\n"
            "PIÈCES, de haut en bas : " + " | ".join(f"{x['n']} × {x['title']}" for x in v["parts"]) + ".\n"
            f"CHIFFRES : {n(v['mass'], 2)} t, {n(v['height'], 1)} m de haut, {v['count']} pièces, {n(v['cost'])} fonds, delta-v {n(v['dv'])} m/s, poussée au départ {n(v['twr'], 1)} fois son poids.{alt}\n"
            "ÉTAGES, dans l'ordre : " + " ; ".join(a for _, a in v["stages"]) + ".\nMONTAGE, à donner une étape à la fois s'il le demande : " + " ".join(f"{k}. {x}" for k, x in enumerate(v["steps"], 1)) + "\nCONTRÔLES : " + " ".join(c for _, c in v["checks"]) + ("\nREMARQUES : " + " ".join(v["notes"]) if v["notes"] else ""))


def plan(req, ctx):
    """req : {objectif_km, orbite, equipage, pieces}. Rend {text, plan} ; sans plan, le texte dit pourquoi."""
    index = ctx.get("index")
    if not index or not index.get("_v"): return {"text": "AUCUN PLAN : le catalogue des pièces n'est pas encore lu. Le dire, et réessayer dans une minute."}
    try: goal = max(0, min(100000, float(req.get("objectif_km") or 0))) or None
    except (TypeError, ValueError): goal = None
    try: crew = max(0, min(7, int(req.get("equipage", 1))))
    except (TypeError, ValueError): crew = 1
    orbit, world = bool(req.get("orbite")), sim.WORLDS[bool(ctx["rss"])]
    if req.get("pieces"):
        t, notes, why = imposed(req, ctx, crew)
        if not t: return {"text": f"AUCUN PLAN dessiné : {why}."}
        bad = [c for g, c in t["checks"] if g == "non"]
        if bad: return {"text": "AUCUN PLAN dessiné, cette fusée ne passe pas les contrôles : " + " ".join(bad) + " Dire pourquoi et proposer de la modifier."}
        if orbit and t["s"]["gain"] < world["orbit"]: notes.insert(0, f"Pas assez de delta-v pour l'orbite : {n(t['s']['gain'])} m/s, air compris, sur {n(world['orbit'])}.")
        elif orbit and "SolidFuel" in next(x for x in t["pile"] if x["p"].get("isp"))["p"]["fuel"]: notes.insert(0, "Orbite NON garantie : le dernier moteur est à poudre, il ne se rallume pas au sommet.")
        elif goal and _low(t["s"]) < goal * 1000: notes.insert(0, f"Objectif de {n(goal)} km NON garanti avec ces pièces.")
    else:
        if not goal and not orbit: return {"text": "AUCUN PLAN : il manque l'objectif. Demander au directeur quelle altitude il vise, ou s'il veut une orbite."}
        t, best, why = choose(ctx, goal, orbit, crew)
        notes = []
        if not t:
            what = "l'orbite" if orbit else n(goal) + " km"
            if not best: return {"text": f"AUCUN PLAN pour {what} : {why}. Le dire franchement."}
            s = best["s"]
            return {"text": f"AUCUN PLAN pour {what} : aucune fusée droite avec les pièces disponibles n'y arrive avec une marge sûre. La meilleure trouvée : " + ", ".join((f"{x['n']} × " if x.get("n", 1) > 1 else "") + x["p"]["title"] for x in best["pile"])
                    + f", delta-v {n(s['dv'])} m/s" + (f" sur {n(world['orbit'])} nécessaires" if orbit else f", sommet estimé {etude.span(s['alt'])}") + ". Le dire franchement et proposer un plan pour un objectif à cette portée."}
        if t and orbit and t["s"]["gain"] < world["orbit"] * 1.1: notes.append("Orbite avec peu de marge : le pilotage doit être soigné.")
    if ctx.get("funds") is not None:
        price = cost(t["pile"]) + (t["fins"]["p"].get("cost", 0) * t["fins"]["n"] if t["fins"] else 0)
        if price > ctx["funds"]: notes.insert(0, f"La caisse ne suffit pas : il manque {n(price - ctx['funds'])} fonds.")
    motor = re.sub(r"\s+(Solid Fuel Booster|Liquid Fuel (Engine|Booster)|Liquid Engine)$", "", t["pile"][-1]["p"]["title"])
    title = ("Orbite" if orbit else f"Vol à {n(goal)} km" if goal else "Fusée sur mesure") + f", {motor}"
    v = draw(t, title, goal, orbit, crew, notes, ctx)
    return {"text": text(v), "plan": v}


# ---------- la fusée construite, comparée au plan ----------
def compare(v, got, index):
    """v : un plan rendu par draw(). got : la fusée lue par bridge.open_plan. Rend {text, diff}."""
    if not got or not got.get("root"): return {"text": "Aucune fusée à comparer : rien d'ouvert au hangar et aucun plan enregistré.", "diff": None}
    clean = lambda s: s.replace("_", ".")
    parts = [(clean(x.get("part", "").rsplit("_", 1)[0]), x) for x in got["root"]]
    name = lambda k: (index.get(k) or index.get(k + ".v2") or {}).get("title", k)
    have, want, out = {}, {}, []
    for k, _ in parts: have[k] = have.get(k, 0) + 1
    for x in v["parts"]: want[clean(x["name"])] = want.get(clean(x["name"]), 0) + x["n"]
    for k in want:
        d = want[k] - have.get(k, 0)
        if d > 0: out.append(f"Il manque {d} × {name(k)}.")
        elif d < 0: out.append(f"{-d} × {name(k)} en trop.")
    out += [f"{q} × {name(k)} : pas dans le plan." for k, q in have.items() if k not in want]
    if not out:
        y = lambda x: float(x["pos"].split(",")[1])
        try:
            fins = {clean(x["name"]) for x in v["parts"] if x["role"] == ROLE["aileron"]}
            real = [k for k, _ in sorted((p for p in parts if p[0] not in fins), key=lambda p: -y(p[1]))]
            if real != [clean(x["name"]) for x in v["parts"] if clean(x["name"]) not in fins for _ in range(x["n"])]: out.append("Les pièces y sont toutes, mais pas empilées dans le même ordre.")
        except (KeyError, ValueError, IndexError): pass
        num = {}
        for k, x in parts:
            try: num[k] = max(num.get(k, -1), int(x["istg"]))
            except (KeyError, ValueError): pass
        # Les pièces d'un même étage du plan doivent partir ensemble, les autres dans l'ordre du plan. Une pièce posée à deux endroits ne se juge pas.
        lines = [x for x in v["parts"] if x["stage"] is not None and sum(y["name"] == x["name"] for y in v["parts"]) == 1 and num.get(clean(x["name"]), -1) >= 0]
        sign = lambda d: (d > 0) - (d < 0)
        for i, p in enumerate(lines):
            for q in lines[i + 1:]:
                want_, real_ = sign(p["stage"] - q["stage"]), sign(num[clean(p["name"])] - num[clean(q["name"])])
                if want_ == real_: continue
                first, then = (p, q) if want_ > 0 else (q, p)
                out.append(f"Ordre des étages : {p['title']} et {q['title']} doivent partir ensemble." if not want_ else f"Ordre des étages : {first['title']} doit partir avant {then['title']}.")
    head = f"« {got['name']} », {got['where']}, comparée au plan « {v['title']} » : "
    return {"text": head + ("tout correspond, pièces, empilement et étages." if not out else " ".join(out[:6])), "diff": out[:6], "name": got["name"]}
