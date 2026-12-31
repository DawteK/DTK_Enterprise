"""
Le bureau d'études : de ce que dit le directeur (« une capsule Mk1 sur un RT-5 ») à une étude chiffrée.

Reconnaît les pièces par leur nom approché, français ou anglais, calcule avec simulateur.py et rend un
texte que tout employé peut expliquer, plus les données pour l'écran. L'IA ne calcule rien elle-même.
"""
import difflib, re, unicodedata

import simulateur as sim

_WORDS = {"un": "1", "deux": "2", "trois": "3", "quatre": "4", "cinq": "5", "dix": "10", "mark": "mk"}
_STOP = set("le la les l un une de des du d a au aux avec et en pour kerbal the of type modele modules module piece fuel liquid solid ergol ergols solide liquide "
            "carburant combustible commande command capacite taille standard petit petite gros grosse".split())
_is = lambda *keys: lambda p: all(p.get(k) for k in keys)
_solid = lambda p: bool(p.get("isp")) and "SolidFuel" in (p.get("fuel") or [])
_tank = lambda p: not p.get("isp") and bool({"LiquidFuel", "Oxidizer", "SolidFuel"} & set(p.get("res") or {}))
# Le mot qui dit le genre de pièce : (test, mots attendus dans son titre)
KINDS = {}
for _words, _test, _hint in (("capsule pod", lambda p: p.get("cmd") and p.get("crew", 0) >= 1, "pod capsule"), ("cabine cockpit", _is("crew"), "cockpit cabin cabine"),
                             ("sonde probe", lambda p: p.get("cmd") and not p.get("crew"), "probe sonde"), ("propulseur propulseurs booster boosters poudre srb", _solid, ""),
                             ("moteur moteurs engine reacteur", _is("isp"), ""), ("reservoir reservoirs tank citerne", _tank, "tank reservoir"), ("parachute parachutes", _is("chute"), ""),
                             ("decoupleur decoupleurs separateur separateurs decoupler separator", _is("dec"), ""),
                             ("aileron ailerons ailette ailettes", lambda p: p.get("category") == "Aero", "fin aileron ailette winglet")):
    for _w in _words.split(): KINDS[_w] = (_test, set(_hint.split()))


def words(s):
    """« RT-5 "Flea" » et « rt 5 flea » donnent les mêmes mots."""
    s = unicodedata.normalize("NFD", str(s).lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = " ".join(_WORDS.get(w, w) for w in re.findall(r"[a-z0-9]+", re.sub(r"[-_.]", " ", s)))
    out = []
    for w in s.split():        # « r t 5 », « fl t 100 » : les lettres d'un numéro de modèle se recollent
        if re.fullmatch(r"[a-z]{0,2}\d+[a-z]?", w):
            while out and re.fullmatch(r"[a-z]{1,3}", out[-1]) and out[-1] not in _STOP: w = out.pop() + w
        out.append(w)
    return out


def _parts(index):
    return [(n, p) for n, p in index.items() if "_" not in n and not p.get("hidden") and p.get("category", "none").lower() != "none"]


def find(name, index, unlocked=None):
    """La pièce la plus proche de ce nom. Rend (nom interne, autres possibles) ou (None, suggestions)."""
    said = words(name)
    kinds = [KINDS[w] for w in said if w in KINDS]
    keys = [w for w in said if w not in KINDS and w not in _STOP]
    free = lambda n: unlocked is None or n in unlocked
    scored = []
    for n, p in _parts(index):
        title = words(p["title"]) + words(p.get("en", "")) + words(n)
        glued = "".join(title)
        each = [1.0 if k in title else .9 if len(k) >= 3 and k in glued else max((r for r in (difflib.SequenceMatcher(None, k, t).ratio() for t in title if abs(len(t) - len(k)) < 3) if r >= .82), default=0) if not re.search(r"\d", k) else 0 for k in keys]
        s = sum(each) / len(each) if each else .7
        fit = [k for k in kinds if k[0](p)]
        if kinds: s += .1 if fit else -.35
        if any(h & set(title) for _, h in fit): s += .1
        scored.append((round(s, 3), free(n), -len(p["title"]) if keys else -p.get("mass", 0), n))
    scored.sort(reverse=True)
    top = [x for x in scored if scored and x[0] >= scored[0][0] - .001]
    title = lambda x: index[x[3]]["title"]
    if not scored or scored[0][0] < .7:
        return None, [title(x) for x in scored[:3] if x[0] > .4]
    if not keys and len([x for x in top if x[1]]) != 1 and not any(k is KINDS[w] for k in kinds for w in ("capsule", "parachute", "decoupleur", "ailette")):
        return None, [title(x) for x in sorted(top, key=lambda x: not x[1])[:6]]      # « un propulseur » : lequel ?
    return top[0][3], [title(x) for x in top[1:4] if x[1] or not top[0][1]]


# ---------- le texte ----------
def n(x, d=0):
    return f"{x:,.{d}f}".replace(",", " ").replace(".", ",")


def km(m): return "plus haut que toute retombée" if m is None else n(m / 1000, 1 if m < 1e5 else 0) + " km"


def span(alt):
    lo, hi = alt
    if lo is None: return "elle ne retomberait pas : vitesse de libération dépassée"
    if hi is None: return "au moins " + km(lo)
    return "environ " + km(hi) if hi - lo < max(200, hi * .03) else f"entre {km(lo)} et {km(hi)}"


def sheet(p):
    """La fiche d'une pièce, en une ligne."""
    bits = [n(p.get("mass", 0), 3).rstrip("0").rstrip(",") + " t à vide"]
    fuel = {r: a for r, a in (p.get("res") or {}).items() if r in sim.DENS and a}
    if fuel: bits.append("réservoir " + ", ".join(f"{n(a)} {r}" for r, a in fuel.items()))
    if p.get("isp"):
        asl = sim.isp_at(p, 1.0)
        bits.append(f"poussée {n(p['maxThrust'] * asl / p['isp'])} kN au sol et {n(p['maxThrust'])} kN dans le vide, impulsion {n(asl)} s au sol et {n(p['isp'])} s dans le vide, ergols {' + '.join(p.get('fuel') or [])}")
    if p.get("air"): bits.append("moteur qui respire l'air : pas simulé ici")
    if p.get("crew"): bits.append(f"{n(p['crew'])} place(s)")
    if p.get("cost"): bits.append(n(p["cost"]) + " $")
    return ", ".join(bits)


def report(s, goal=None):
    """Les résultats de simulateur.study, en clair."""
    out = [f"Masse au décollage {n(s['mass'], 2)} t."]
    if not s["stages"]:
        return out + ["Aucun moteur alimenté : elle ne décolle pas. Il manque un moteur, ou du carburant relié à ce moteur."]
    for k, x in enumerate(s["stages"], 1):
        out.append((f"Étage {k} sur {len(s['stages'])}" if len(s["stages"]) > 1 else "Propulsion") + f" ({', '.join((str(a) + ' × ' if a > 1 else '') + t for a, t in x['engines'])}) : delta-v {n(x['dv'])} m/s dans le vide, brûle {n(x['burn'], 1)} s, "
                   f"de {n(x['mass'], 2)} t à {n(x['end'], 2)} t, poussée {n(x['asl'])} kN au sol et {n(x['vac'])} kN dans le vide, soit {n(x['twr' if k == 1 else 'twr_vac'], 2)} fois son poids" + (" au décollage." if k == 1 else " dans le vide."))
    if len(s["stages"]) > 1: out.append(f"Delta-v total {n(s['dv'])} m/s.")
    twr = s["stages"][0]["twr"]
    if twr < 1: out.append("Poussée inférieure au poids : elle reste au sol au départ. Alléger, ou pousser plus fort.")
    elif twr < 1.2: out.append("Décollage très lent : viser au moins 1,3 fois le poids.")
    if s["lifts"]:
        world, top = s["world"], sim.WORLDS[s["rss"]]["top"]
        out.append(f"Tir simulé à la verticale, plein gaz : sommet ESTIMÉ {span(s['alt'])}, vitesse maximale vers {n(s['vmax'][1])} m/s, accélération jusqu'à {n(s['gmax'], 1)} g, moteurs éteints après {n(s['burnout'][0])} s vers {km(s['burnout'][1])}.")
        out.append({"oui": f"Espace atteint : la limite est à {n(top / 1000)} km sur {world}.", "limite": f"Espace possible mais juste : la limite est à {n(top / 1000)} km sur {world}.",
                    "non": f"Espace NON atteint : la limite est à {n(top / 1000)} km sur {world}."}[s["space"]])
        need = sim.WORLDS[s["rss"]]["orbit"]
        out.append(f"Réserve de delta-v idéale : seuil indicatif d’environ {n(need)} m/s sur {world} ; la fusée en possède {n(s['dv'])}. " + ("Le budget théorique dépasse ce seuil, mais cela ne prouve pas qu’une orbite sera atteinte : les pertes et le pilotage ne sont pas simulés." if s["orbit"] else f"Le budget théorique est inférieur à ce seuil d’environ {n(need - s['dv'])} m/s. Une orbite est donc très improbable avec cette configuration."))
        if goal:
            ok = sim.reach(s["alt"][0], s["alt"][1], goal * 1000)
            out.append(f"Objectif {n(goal)} km : " + {"oui": "atteint selon l'estimation.", "limite": "juste, sans marge.", "non": "NON atteint."}[ok])
    return out


def view(title, s, parts, goal=None, notes=()):
    """Ce que la page dessine."""
    w = sim.WORLDS[s["rss"]]
    thin = lambda t: t[::max(1, len(t) // 120)] + t[-1:]
    return {"title": title, "mass": s["mass"], "dv": s["dv"], "world": w["name"], "air": w["top"], "orbit": w["orbit"], "goal": goal, "parts": parts, "notes": list(notes)[:3],
            "alt": s.get("alt"), "space": s.get("space"), "gmax": s.get("gmax"), "vmax": s.get("vmax"), "burnout": s.get("burnout"), "lifts": s.get("lifts", False),
            "track": thin(s["track"]) if s.get("track") else [], "track_hi": thin(s["track_hi"]) if s.get("track_hi") else [],
            "stages": [{"dv": x["dv"], "twr": x["twr" if k == 0 else "twr_vac"], "burn": x["burn"], "engines": x["engines"]} for k, x in enumerate(s["stages"])]}


def build(pieces, ctx):
    """La liste du directeur, de haut en bas, reconnue pièce par pièce. Rend (pièces, remarques, inconnues)."""
    index, free, got, notes, missing = ctx["index"], ctx.get("unlocked"), [], [], []
    for x in (pieces or [])[:40]:
        said = str(x.get("nom") or "")[:80]
        name, others = find(said, index, free)
        if not name:
            missing.append(f"« {said} »" + (" : préciser parmi " + ", ".join(others) if others else " : aucune pièce de ce nom au catalogue"))
            continue
        p = index[name]
        try: count = max(1, min(200, int(x.get("nombre") or 1)))
        except (TypeError, ValueError): count = 1
        got.append({"name": name, "p": p, "n": count, "side": bool(x.get("cote")) or p.get("dec") == "cote", "said": said})
        if others: notes.append(f"« {said} » compris comme {p['title']} (autres possibles : {', '.join(others)}).")
        if free is not None and name not in free:
            notes.append(f"{p['title']} : " + ("pas encore disponible à l'atelier, vérifié à l'instant." if ctx.get("sure") else "absent du dernier inventaire, qui peut être en retard. Ne pas dire qu'il ne l'a pas : le croire s'il affirme l'avoir. L'étude compte la pièce."))
        if p.get("vary"): notes.append(f"{p['title']} existe en plusieurs variantes : sa masse ou son carburant peut différer dans le hangar.")
        if p.get("air"): notes.append(f"{p['title']} est un moteur atmosphérique : il est détecté, mais sa poussée dépend de l'air, de la vitesse et de l'admission. Il n'est pas inclus dans le calcul de delta-v ni dans le tir vertical.")
        if p.get("engine_incomplete"): notes.append(f"{p['title']} est bien identifié comme moteur, mais sa courbe d'impulsion est absente ou invalide. Sa poussée et son delta-v ne sont pas calculés.")
    # Dictée de bas en haut : la capsule doit finir au-dessus des moteurs.
    pile = [x for x in got if not x["side"]]
    if pile and not pile[0]["p"].get("cmd") and pile[-1]["p"].get("cmd") and any(x["p"].get("isp") for x in pile[:-1]) and not pile[0]["p"].get("chute"): got.reverse()
    return got, notes, missing


def _compute(items, ctx):
    return sim.study(items, ctx["rss"], ctx["index"].get("_dens"), ctx["index"].get("_aero"))


def _better(got, s, ctx, goal):
    """Quoi changer : des essais vraiment calculés, jamais une intuition."""
    out, alt = [], lambda r: r["alt"][0] if r.get("alt") and r["alt"][0] is not None else 9e12 if r.get("alt") else 0
    last = next((x for x in reversed(got) if not x["side"] and x["p"].get("isp")), None)
    if last and "SolidFuel" in last["p"]["fuel"] and not any(x["side"] and x["p"].get("isp") for x in got):
        k, r = max(((k, _compute([dict(i, limit=k) for i in sim.stack(got + [{"p": last["p"], "n": 2, "side": True}])], ctx)) for k in (1, .5)), key=lambda t: alt(t[1]))
        if alt(r) > alt(s) * 1.1: out.append(f"Essai calculé : avec 2 {last['p']['title']} de plus sur les côtés" + ("" if k == 1 else ", limiteur de poussée à 50 % sur tous") + f", sommet {span(r['alt'])}, delta-v {n(r['dv'])} m/s.")
    if s["stages"][0]["twr"] > 2.5:          # un départ brutal lutte contre l'air : pousser moins fort monte parfois plus haut
        tries = [(k, _compute([dict(i, limit=k) for i in sim.stack(got)], ctx)) for k in (.4, .6, .8) if s["stages"][0]["twr"] * k > 1.3]
        k, r = max(tries, key=lambda t: alt(t[1]), default=(1, s))
        if alt(r) > alt(s) * 1.05: out.append(f"Essai calculé : avec le limiteur de poussée à {n(k * 100)} % (clic droit sur le propulseur dans le hangar), même fusée, sommet {span(r['alt'])}, sans rien dépenser.")
    for locked in (False, True):
        best = max((r for r in (ctx.get("rockets") or []) if bool(r.get("locked")) == locked and r.get("alt")), key=alt, default=None)
        if not best or alt(best) <= alt(s) * 1.1: continue
        out.append(("Prochain propulseur à débloquer en recherche : " if locked else "Meilleure fusée simple avec les pièces débloquées : ") + "une capsule, un parachute, " + (f"{best['tanks']} {best['tank']} et " if best["tanks"] else "") + f"{best['engine']}, sommet {span(best['alt'])}, delta-v {n(best['dv'])} m/s.")
    return out


def study(req, ctx):
    """req : {pieces, objectif_km} ou {fusee}. Rend {text, view}."""
    index = ctx.get("index")
    if not index or not index.get("_v"):
        return {"text": "Calcul impossible pour l'instant : le catalogue des pièces n'est pas encore lu. Aucun chiffre à donner de mémoire."}
    try: goal = float(req.get("objectif_km") or 0) or None
    except (TypeError, ValueError): goal = None
    source = "Fiches techniques à jour, modifications comprises." if index.get("_src") == "jeu" else "Fiches techniques d'origine : une pièce modifiée depuis peut différer."
    if not req.get("pieces"):
        return _open(str(req.get("fusee") or ""), ctx, goal, source)
    got, notes, missing = build(req["pieces"], ctx)
    if missing: notes.insert(0, "NON RECONNU, donc pas compté : " + " ; ".join(missing) + ".")
    if not got: return {"text": " ".join(notes) + " Rien n'a été calculé : demander quelle pièce il veut."}
    out = ["PIÈCES : " + " | ".join(f"{x['n']} × {x['p']['title']}{' (sur les côtés)' if x['side'] else ''} : {sheet(x['p'])}" for x in got) + "."]
    cost = sum(x["p"].get("cost", 0) * x["n"] for x in got)
    if not any(x["p"].get("isp") for x in got):
        return {"text": "\n".join(out + notes + ["Pas de moteur dans cette liste : seulement les fiches.", source])}
    s = _compute(sim.stack(got), ctx)
    out.append("CALCUL : " + " ".join(report(s, goal)))
    if cost: out.append(f"Prix des pièces : {n(cost)} $" + (f", caisse {n(ctx['funds'])} $." if ctx.get("funds") is not None else "."))
    if any(x["p"].get("crew") for x in got) and not any(x["p"].get("chute") for x in got): notes.append(_chute(ctx))
    if not any(x["p"].get("cmd") for x in got): notes.append("Ni capsule ni sonde : impossible à piloter telle quelle.")
    pile = [x for x in got if not x["side"]]
    motors = [k for k, x in enumerate(pile) if x["p"].get("isp")]
    if any(not any(y["p"].get("dec") for y in pile[a:b]) for a, b in zip(motors, motors[1:])): notes.append("Deux moteurs empilés sans séparateur entre eux : comptés allumés ensemble, celui du dessus brûlerait celui du dessous.")
    if s["stages"] and not s["orbit"] and not (goal and sim.reach(s["alt"][0], s["alt"][1], goal * 1000) == "oui"): out += _better(got, s, ctx, goal)
    out += notes + [source, _air(s)]
    title = " + ".join((f"{x['n']} × " if x["n"] > 1 else "") + x["p"]["title"] for x in got if x["p"].get("isp") or x["p"].get("cmd"))
    data = view(title, s, [[x["p"]["title"], x["n"], sim.wet(x["p"], index.get("_dens") or {}) * x["n"]] for x in got], goal, notes)
    data["layout"] = []
    for item in sim.stack(got):
        p = item["p"]; resources = p.get("res") or {}
        data["layout"].append({"title": p.get("title", "Pièce sans nom"), "count": item.get("n", 1), "mass": round(sim.wet(p, index.get("_dens") or {}, resources) * item.get("n", 1), 4), "side": bool(item.get("side")), "engine": bool(p.get("isp") or p.get("air") or p.get("engine_incomplete")), "command": bool(p.get("cmd")), "chute": bool(p.get("chute")), "resources": resources, "variant": bool(p.get("vary")), "air_breathing": bool(p.get("air")), "unknown_engine": bool(p.get("engine_incomplete"))})
    data["layout_kind"] = "conceptual-stack"
    data["layout_notice"] = "Assemblage conceptuel issu de la liste dictée ; aucune coordonnée KSP réelle n’est disponible."
    return {"text": "\n".join(o for o in out if o), "view": data}


def _chute(ctx):
    """Il manque sur CETTE fusée : cela ne dit rien de ce que l'atelier possède."""
    have = (ctx.get("names") or {}).get("Parachutes")
    return "Cette fusée est étudiée SANS PARACHUTE, l'équipage ne survivrait pas au retour." + (f" L'atelier en a : {', '.join(have[:4])}. À ajouter." if have else "")


def _air(s):
    if not s.get("lifts"): return ""
    return ("Traînée calculée d'après la forme des pièces" if s["aero"] else "Traînée approchée, sans la forme exacte des pièces") + " : l'altitude reste une estimation, le delta-v et les masses sont exacts à l'arrondi près. Un vol penché monte moins haut."


def _open(which, ctx, goal, source):
    """La fusée ouverte dans le jeu (lue par le mod), sinon un plan enregistré."""
    got = ctx["plan"](which)
    if not got: return {"text": "Aucune fusée au hangar ni aucun plan de ce nom. Lui demander quelles pièces il utilise."}
    out, notes = [f"FUSÉE : « {got['name']} », {got['where']}."], []
    game = got.get("game")
    if game and game.get("stages"):
        out.append("CHIFFRES DU HANGAR, ils priment : masse %s t ; " % n(game["mass"], 2) + " ; ".join(f"étage {x['stage']} : delta-v {n(x['vac'])} m/s dans le vide, {n(x['asl'])} au sol, poussée {n(x['twr'], 2)} fois le poids au sol, {n(x['burn'], 1)} s" for x in game["stages"]) + f" ; total {n(sum(x['vac'] for x in game['stages']))} m/s dans le vide.")
    if not got.get("items"): return {"text": "\n".join(out + [source])}
    s = _compute(got["items"], ctx)
    if game and game.get("stages") and abs(sum(x["vac"] for x in game["stages"]) - s["dv"]) > 50 + s["dv"] * .05:
        notes.append("Notre calcul s'écarte de celui du hangar (tuyaux de carburant, réservoirs reliés ou mod) : l'altitude estimée est à prendre avec prudence.")
    out.append("CALCUL : " + " ".join(report(s, goal)))
    if got.get("unknown"): notes.append("Pièces non comptées (inconnues du catalogue ou non reliées) : " + ", ".join(got["unknown"][:20]) + ". Les chiffres ne couvrent donc pas l'intégralité du vaisseau.")
    names = [i["p"] for i in got["items"]]
    for p in names:
        if p.get("vary"): notes.append(f"{p.get('title', 'Pièce')} : variante de réservoir, moteur ou configuration non résolue. Les chiffres utilisent la fiche de base et peuvent être faux pour la variante réellement montée.")
        if p.get("air"): notes.append(f"{p.get('title', 'Moteur')} : moteur atmosphérique détecté, mais non simulé. La poussée dépend de l'admission d'air, de la vitesse et de l'altitude.")
        if p.get("engine_incomplete"): notes.append(f"{p.get('title', 'Moteur')} : moteur détecté, mais courbe d'impulsion absente ou invalide ; performances exclues des calculs.")
    # Inventaire explicite : l'équipe doit voir chaque pièce du plan KSP, pas seulement les éléments propulsifs.
    inventory = []
    for i in got["items"]:
        p = i["p"]
        label = (f"{i.get('n', 1)} × " if i.get("n", 1) > 1 else "") + p.get("title", "Pièce sans nom")
        details = []
        if i.get("side"): details.append("montage latéral")
        if i.get("ign") is not None: details.append("istg KSP " + str(i["ign"]))
        if i.get("drop") is not None: details.append("larguée à l'étage " + str(i["drop"]))
        inventory.append(label + ((" [" + ", ".join(details) + "]") if details else ""))
    if inventory: out.append("INVENTAIRE COMPLET DES PIÈCES RECONNUES, ordre de parcours des attaches du plan KSP : " + " ; ".join(inventory) + ".")
    if any(p.get("crew") for p in names) and not any(p.get("chute") for p in names): notes.append(_chute(ctx))
    if any(p.get("chute") for p in names): notes.append("Parachute(s) détecté(s) : masse prise en compte. Le déploiement, la vitesse d'ouverture et l'atterrissage ne sont pas simulés.")
    thermal = [p for p in names if p.get("shield") or p.get("category") == "Thermal" or "ablator" in (p.get("res") or {}) or re.search(r"heat.?shield|bouclier thermique", (p.get("title", "") + " " + p.get("en", "")).lower())]
    if thermal: notes.append("Bouclier thermique/ablateur détecté : masse et ablateur embarqué pris en compte. La chauffe de rentrée, l'ablation et la protection thermique ne sont pas simulées.")
    mechjeb = [p for p in names if "mechjeb" in (p.get("title", "") + " " + p.get("en", "")).lower()]
    if mechjeb: notes.append("Module MechJeb détecté : sa masse est prise en compte, mais ses fonctions de guidage et de pilotage automatique ne sont pas simulées.")
    count = {}
    for p in names: count[p["title"]] = count.get(p["title"], 0) + 1
    out += notes + [source, _air(s)]
    weight = {p["title"]: sim.wet(p, ctx["index"].get("_dens") or {}) for p in names}
    parts = sorted(([t, c, weight[t] * c] for t, c in count.items()), key=lambda x: -x[2])
    layout = []
    for i, item in enumerate(got["items"]):
        p = item["p"]; resources = item.get("res") or p.get("res") or {}
        layout.append({"id": i, "instance": item.get("instance"), "title": p.get("title", "Pièce sans nom"), "count": item.get("n", 1),
                       "mass": round((sim.wet(p, ctx["index"].get("_dens") or {}, resources) + item.get("extra", 0)) * item.get("n", 1), 4),
                       "side": bool(item.get("side")), "ign": item.get("ign"), "drop": item.get("drop"), "stage": item.get("stage", item.get("ign")),
                       "engine": bool(p.get("isp") or p.get("air") or p.get("engine_incomplete")), "command": bool(p.get("cmd")), "chute": bool(p.get("chute")),
                       "resources": {str(k): round(float(v) * item.get("n", 1), 3) for k, v in resources.items()},
                       "variant": bool(p.get("vary")), "unknown_engine": bool(p.get("engine_incomplete")), "air_breathing": bool(p.get("air")),
                       "position": item.get("position"), "rotation": item.get("rotation"), "attach_nodes": item.get("attach_nodes") or [],
                       "surface_attach": item.get("surface_attach") or "", "links": item.get("links") or []})
    data = view(got["name"], s, parts, goal, notes)
    data["layout"] = layout
    data["layout_kind"] = "ksp-transforms" if any(x.get("position") for x in layout) else "attachment-order"
    data["layout_notice"] = ("Positions et connexions issues du fichier KSP ; dimensions détaillées non disponibles." if data["layout_kind"] == "ksp-transforms" else "Schéma d’inventaire selon l’ordre de parcours des attaches KSP ; coordonnées géométriques indisponibles.")
    return {"text": "\n".join(o for o in out if o), "view": data}
