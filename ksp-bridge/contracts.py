#!/usr/bin/env python3
"""
Génère des contrats KSP natifs (mod Contract Configurator) à partir de la banque de
missions DTK (quests.json). Chaque mission devient un CONTRACT_TYPE : titre, description RP,
objectif, récompenses, et ce qu'il faut avoir accompli avant qu'il soit proposé (REQUIREMENT).

La carrière reste celle du jeu. Ces missions sont à côté : facultatives, trois au plus à la fois (groupe
« DTKEnterprise »), sans avance ni pénalité. Une mission « retired » faisait double emploi avec un contrat
du jeu : elle n'est plus proposée, mais son type reste, pour qui l'a déjà acceptée.

Les objectifs viennent du champ « check » de chaque mission, jamais du texte en français. Une valeur
[a, b] vaut a dans le jeu de base (Kerbin) et b avec Real Solar System (la Terre). Le fichier contient
les missions du jeu de base, puis des correctifs ModuleManager qui ne s'appliquent qu'avec RSS.

Un contrat déjà accepté garde les conditions enregistrées dans la sauvegarde : Contract Configurator
ne relit que son type. Il ne faut donc jamais renommer ni retirer un DTK_<id>.

Usage :
    python contracts.py                 # écrit ./DTKContracts/DTKEnterprise.cfg
    python contracts.py <GameData>      # écrit directement dans <GameData>/DTKContracts/
Nécessite le mod Contract Configurator installé dans KSP.
"""
import os, re, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)      # setup_ksp.py lance ce script avec « python -I »
from quests import load_bank, title_in_ksp


EXTRAS = ("DTK.png", "DTK_scaled.png", "fr-fr.cfg")      # logos de l'agence, français du Centre de contrôle


def esc(s):
    """Une valeur CC tient sur une ligne : on neutralise retours à la ligne et accolades."""
    return re.sub(r"\s+", " ", str(s or "")).replace("{", "(").replace("}", ")").strip()


# Astres : le nom interne n'est pas le même dans le jeu de base et dans Real Solar System.
# HomeWorld() et Sun() sont résolus par Contract Configurator lui-même.
BODIES = {"home": ("HomeWorld()", "HomeWorld()"), "sun": ("Sun()", "Sun()"), "moon": ("Mun", "Moon"), "far": ("Minmus", "Mars")}
RADIUS = (600000, 6371000)      # rayon de Kerbin, de la Terre (m)


def num(v):
    return str(int(v)) if float(v).is_integer() else str(v)


def node(kind, *lines):
    """Un bloc de config : les lignes imbriquées sont des listes."""
    return [kind, "{"] + ["    " + x for l in lines if l for x in (l if isinstance(l, list) else [l])] + ["}"]


def param(name, type_, *lines):
    return node("PARAMETER", f"name = {name}", f"type = {type_}", *lines)


def group(g, rss, title, define="", others=()):
    """Un vaisseau et tout ce qu'il doit réussir. g : une entrée de « check » dans quests.json."""
    w = 1 if rss else 0
    pick = lambda v: v[w] if isinstance(v, list) else v           # [jeu de base, RSS] ou une seule valeur
    m = lambda v: num(pick(v) * 1000)                             # km -> m
    body = lambda o: "targetBody = " + BODIES[o.get("body", "home")][w]
    back = g.get("home") or g.get("deorbit")                      # la mission continue après l'orbite : étape acquise
    keep = "disableOnStateChange = true"
    bodies = lambda o: re.sub(r"= (\w+\(\))$", r"= [ \1 ]", body(o))   # ReachState attend une liste d'astres
    out = []
    if g.get("new", True):
        out.append(param("NouveauVaisseau", "NewVessel", "title = Vaisseau lancé après avoir accepté le contrat"))
    for i, o in enumerate(others):
        out.append(param(f"AutreQue{i + 1}", "IsNotVessel", f"vessel = {o}", f"title = Différent du satellite {i + 1}", "hidden = true"))
    if g.get("crew"):
        out.append(param("Equipage", "HasCrew", f"minCrew = {g['crew']}", f"title = Au moins {g['crew']} Kerbal{'s' if g['crew'] > 1 else ''} à bord"))
    if g.get("passengers"):
        out.append(param("Passager", "HasPassengers", "title = Le passager du contrat est à bord"))
    if g.get("uncrewed"):
        out.append(param("SansEquipage", "HasCrew", "minCrew = 0", "maxCrew = 0", "title = Sans équipage"))
    if g.get("capacity"):
        out.append(param("Places", "HasCrewCapacity", f"minCapacity = {g['capacity']}", f"title = Au moins {g['capacity']} place{'s' if g['capacity'] > 1 else ''} d'équipage"))
    for k, kind, t in (("antenna", "Antenna", "Une antenne"), ("power", "Generator", "De quoi produire de l'électricité"), ("lab", "Laboratory", "Un laboratoire")):
        if g.get(k):
            out.append(param(kind, "PartValidation", f"partModuleType = {kind}", f"title = {t}"))
    if "mass_min" in g or "mass_max" in g:
        lo, hi = pick(g.get("mass_min")), pick(g.get("mass_max"))
        out.append(param("Masse", "VesselMass", f"minMass = {num(lo)}" if lo else None, f"maxMass = {num(hi)}" if hi else None,
                         "title = " + (f"Au moins {num(lo)} tonnes" if lo else f"{num(hi)} tonne au plus")))
    o = g.get("orbit")
    if o:
        per = o["period"][w] if "period" in o else None
        out.append(param("Orbite", "Orbit", body(o), "title = Atteindre l'orbite demandée",
                         f"minPeA = {m(o['pe'])}" if "pe" in o else None, f"minApA = {m(o['ap_min'])}" if "ap_min" in o else None,
                         f"maxApA = {m(o['ap'])}" if "ap" in o else None, f"maxEccentricity = {o['ecc']}" if "ecc" in o else None,
                         f"minInclination = {num(pick(o['inc_min']))}" if "inc_min" in o else None,
                         f"maxInclination = {num(pick(o['inc_max']))}" if "inc_max" in o else None,
                         [f"minPeriod = {per[0]}", f"maxPeriod = {per[1]}"] if per else None,
                         keep if back or o.get("lock") else None))
    r = pick(g.get("reach"))
    if r:
        t = "Se poser" if r.get("landed") else f"Dépasser {r['speed']} m/s par rapport au sol" if "speed" in r else f"Passer à moins de {num(pick(r['alt_max']))} km" if "alt_max" in r else f"Dépasser {num(pick(r['alt']))} km d'altitude" if "alt" in r else "Rejoindre l'astre visé"
        out.append(param("Destination", "ReachState", bodies(r), "title = " + t, "situation = LANDED" if r.get("landed") else None,
                         f"minAltitude = {m(r['alt'])}" if "alt" in r else None, f"maxAltitude = {m(r['alt_max'])}" if "alt_max" in r else None,
                         [f"minSpeed = {r['speed']}", "speedMode = Surface"] if "speed" in r else None, keep))
    sci = g.get("science") or []
    for i, c in enumerate(sci[w] if sci and isinstance(sci[0], list) else sci):
        t = "Compte rendu de sortie dans le vide" if c.get("experiment") else {"FlyingHigh": "Données de la haute atmosphère", "InSpaceLow": "Données de l'orbite basse", "SrfLanded": "Données prises au sol"}.get(c.get("situation"), "Données prises dans l'espace")
        t += {"Transmit": ", transmises", "Recover": ", rapportées"}.get(c["method"], ", transmises ou rapportées")
        out.append(param(f"Science{i + 1}", "CollectScience", body(c), "title = " + t, *[f"{k} = {c[k]}" for k in ("situation", "location", "experiment") if k in c], f"recoveryMethod = {c['method']}"))
    if g.get("rendezvous"):
        out.append(param("Approche", "Rendezvous", f"distance = {g['rendezvous']}", f"title = Approcher à moins de {g['rendezvous']} m"))
    if g.get("dock"):
        out.append(param("Amarrage", "Docking", "title = " + g["dock"]))
    if g.get("deorbit"):
        out.append(param("Desorbitation", "ReachState", bodies({}), "situation = SUB_ORBITAL", "title = Quitter l'orbite", keep, "completeInSequence = true"))
    if g.get("splash"):
        out.append(param("Amerrissage", "ReachState", bodies({}), "situation = SPLASHED", "title = Se poser dans l'eau", "completeInSequence = true"))
    if g.get("home"):
        out.append(param("Retour", "ReturnHome", "title = Revenir se poser", "completeInSequence = true"))
    return param("Vaisseau" + (define.rsplit(" ", 1)[1] if define else ""), "VesselParameterGroup", "title = " + title, f"define = {define}" if define else None,
                 f"duration = {pick(g['hold'])}" if g.get("hold") else None, "hideChildren = true" if len(others) > 3 else None, *out)


def goals(q, rss):
    """Les paramètres (et ce qu'il faut faire apparaître) d'une mission dans un monde donné."""
    w, L, total, k = 1 if rss else 0, [], sum(g.get("count", 1) for g in q["check"]), 0
    for g in q["check"]:
        if g.get("rescue"):
            r = g["rescue"]
            L += node("BEHAVIOUR", "name = KerbalBloque", "type = SpawnKerbal",
                      node("KERBAL", "targetBody = HomeWorld()", "owned = false", "addToRoster = true",
                           node("ORBIT", f"SMA = {RADIUS[w] + r['alt'][w] * 1000}", "ECC = 0", f"INC = {r['inc'][w]}", "LPE = 0", "LAN = 0", "MNA = 0", "EPH = 0", "REF = 1")))
            L += param("Sauvetage", "RecoverKerbal", "index = 0", "count = 1", "title = Ramener le Kerbal bloqué et récupérer sa capsule au sol")
            continue
        if g.get("passengers"):
            L += node("BEHAVIOUR", "name = PassagerDuContrat", "type = SpawnPassengers", f"count = {g['passengers']}")
        names = []
        for _ in range(g.get("count", 1)):
            k += 1
            # Un nom par satellite, pour qu'un même satellite ne compte pas deux fois. Jamais « DTK_ » ici : save.py s'en sert pour reconnaître la mission.
            define = f"DTK {q['id']} {k}" if total > 1 else ""
            L += group(g, rss, f"Satellite {k} sur {total}" if total > 1 else "Le vaisseau de la mission", define, names)
            names = names + [define]
    return L


PRESTIGE = {1: "Trivial", 2: "Significant", 3: "Exceptional"}
MAX_AT_ONCE = 3      # proposées et acceptées ensemble
# Ce que le joueur doit avoir accompli dans sa carrière (« after » dans quests.json), suivi par KSP lui-même.
MILESTONES = {"launch": ("Avoir déjà lancé une fusée", "type = FirstLaunch"),
              "space": ("Être déjà allé dans l'espace", "type = ReachSpace"),
              "orbit": ("Avoir déjà placé un vaisseau en orbite", "type = Orbit", "targetBody = HomeWorld()"),
              "dock": ("Avoir déjà amarré deux vaisseaux en orbite", "type = Docking", "targetBody = HomeWorld()"),
              "moon": ("Avoir déjà survolé {}", "type = FlyBy", "targetBody = {}")}


def texts(q):
    free = "Demande facultative, à côté de ta carrière : la rater ou l'abandonner ne coûte rien."
    who = f"Demandé par : {q['client']}. " if q.get("client") else ""
    return {"title": esc(title_in_ksp(q)), "description": f"{who}{esc(q['rp'])} {free}",
            "genericDescription": f"{who}{esc(q['rp'])} Objectif : {esc(q['ksp_objective'])} {free}", "synopsis": esc(q["ksp_objective"]),
            "completedMessage": f"Mission accomplie pour DTK Enterprise : {esc(q['title'])}."}


def pad_level(q, rss):
    """Le niveau du pas de tir (18 t, 140 t, puis sans limite) pour la charge demandée. Une fusée vers l'orbite
    pèse environ 10 fois sa charge autour de Kerbin, 25 fois autour de la Terre : ordre de grandeur, volontairement prudent."""
    lo = [g["mass_min"][rss] if isinstance(g["mass_min"], list) else g["mass_min"] for g in q["check"] if "mass_min" in g]
    rocket = max(lo, default=0) * (25 if rss else 10)
    return 1 + (rocket > 18) + (rocket > 140)


def needs(q, bank, rss):
    """Quand proposer la mission. Contract Configurator peut revérifier ces points sur un contrat déjà
    accepté et le faire échouer : on le lui interdit."""
    never = "checkOnActiveContract = false"
    if q.get("retired"):        # « Any » sans condition n'est jamais vrai
        return node("REQUIREMENT", "name = Retiree", "type = Any", "title = Remplacée par un contrat de ta carrière", never)
    titles, L = {x["id"]: esc(x["title"]) for x in bank["quests"]}, []
    def need(name, title, *lines):
        L.extend(node("REQUIREMENT", f"name = {name}", f"title = {title}", *lines, never))
    if q.get("after"):
        title, *lines = MILESTONES[q["after"]]
        need("Etape", title.format("la Lune" if rss else "Mun"), *[x.format(BODIES["moon"][rss]) for x in lines])
    if q.get("record"):
        need("Record", f"Être déjà monté à {q['record']} km", "type = AltitudeRecord", f"minAltitude = {q['record'] * 1000}")
    if q.get("crewed"):
        need("PiloteRevenu", "Avoir déjà ramené un Kerbal en vie", "type = FirstCrewToSurvive")
    # Le matériel : les pièces demandées sont débloquées, et le pas de tir supporte la fusée qu'il faut.
    for k, kind, t in (("antenna", "Antenna", "une antenne"), ("power", "Generator", "de quoi produire de l'électricité")):
        if any(g.get(k) for g in q["check"]):
            need(kind, f"Avoir débloqué {t}", "type = PartModuleTypeUnlocked", f"partModuleType = {kind}")
    pad = pad_level(q, rss)
    if pad > 1:
        need("PasDeTir", f"Pas de tir de niveau {pad}", "type = Facility", "facility = LaunchPad", f"minLevel = {pad}")
    for i, req in enumerate(q["requires"]):
        L += node("REQUIREMENT", f"name = Prereq{i}", "type = CompleteContract", f"contractType = DTK_{req}", f"title = Réussir « {titles[req]} »", never)
    return L


def contract_type(q, bank):
    rw, deadline = q["rewards"], next((g["deadline"] for g in q["check"] if g.get("deadline")), 0)
    return "\n".join(node("CONTRACT_TYPE", f"name = DTK_{q['id']}", "group = DTKEnterprise", *[f"{k} = {v}" for k, v in texts(q).items()],
                          f"sortKey = {bank['quests'].index(q):02d}", "agent = DTK Enterprise", f"prestige = {PRESTIGE[q['level']]}",
                          "maxCompletions = 1", "maxSimultaneous = 1", f"deadline = {deadline}" if deadline else None,
                          *[f"{k} = {int(rw[r])}" for k, r in (("rewardFunds", "funds"), ("rewardReputation", "rep"), ("rewardScience", "science")) if rw.get(r)],
                          needs(q, bank, False), goals(q, False)))


def rss_patch(q, r, bank, rss_bank):
    """Vraie échelle : ModuleManager, toujours présent avec RSS, remplace textes et objectifs. Sans RSS, KSP ignore ce bloc."""
    old, new = texts(q), texts(r)
    L = [f"@CONTRACT_TYPE[DTK_{q['id']}]:NEEDS[RealSolarSystem]", "{"]
    L += [f"    @{k} = {v}" for k, v in new.items() if v != old[k]]
    L += ["    !REQUIREMENT,* {}", "    !BEHAVIOUR,* {}", "    !PARAMETER,* {}"]
    return "\n".join(L + ["    " + x for x in needs(r, rss_bank, True) + goals(r, True)] + ["}"])


def generate(bank, rss_bank):
    out = []
    out.append("// Contrats DTK Enterprise pour Contract Configurator — générés depuis quests.json.")
    out.append("// S'ajoutent aux contrats du jeu (groupe séparé). Ne pas modifier à la main : lancer contracts.py.")
    out.append("")
    # Sans logo, l'agence n'était pas reconnue par le vrai KSP, qui en prenait une autre : mêmes champs que celles de Contract Configurator.
    out += node("AGENT", "name = DTK Enterprise", "title = DTK Enterprise",
                "description = Entreprise spatiale privée. Des investisseurs et des clients lui confient des demandes, toujours facultatives : elles s'ajoutent à ta carrière sans jamais la remplacer.",
                "logoURL = DTKContracts/DTK", "logoScaledURL = DTKContracts/DTK_scaled", "mentality = NoRandomContractMentality")
    out.append("")
    out += node("CONTRACT_GROUP", "name = DTKEnterprise", "displayName = DTK Enterprise : demandes d'investisseurs (facultatif)", "agent = DTK Enterprise", f"maxSimultaneous = {MAX_AT_ONCE}")
    out.append("")
    for q, r in zip(bank["quests"], rss_bank["quests"]):
        out.append(contract_type(q, bank))
        out.append("")
        if needs(q, bank, False) != needs(r, rss_bank, True) or goals(q, False) != goals(r, True) or texts(q) != texts(r):
            out.append(rss_patch(q, r, bank, rss_bank))
            out.append("")
    return "\n".join(out)


def main():
    here, bank = os.path.join(HERE, "DTKContracts"), load_bank()
    outdir = os.path.join(sys.argv[1], "DTKContracts") if len(sys.argv) > 1 else here
    os.makedirs(outdir, exist_ok=True)
    path = os.path.join(outdir, "DTKEnterprise.cfg")
    with open(path, "w", encoding="utf-8") as f:
        f.write(generate(bank, load_bank(rss=True)))
    if outdir != here:
        for name in EXTRAS:
            shutil.copyfile(os.path.join(here, name), os.path.join(outdir, name))
    # Les contrats du jeu de base restent : un très ancien correctif les désactivait, on l'enlève.
    old = os.path.join(outdir, "DTK_NoStockContracts.cfg")
    if os.path.exists(old):
        os.remove(old)
    print(f"{len(bank['quests'])} contrats DTK générés -> {path}")


if __name__ == "__main__":
    main()
