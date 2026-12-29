#!/usr/bin/env python3
"""
Génère des contrats KSP natifs (mod Contract Configurator) à partir de la banque de
quêtes DTK (quests.json). Chaque quête devient un CONTRACT_TYPE : titre, description RP,
objectif, récompenses, et chaînage des prérequis (REQUIREMENT CompleteContract).

Ces contrats s'AJOUTENT à ceux de RP-1 (groupe séparé « DTKEnterprise ») — ils ne les
remplacent pas. L'objectif KSP de chaque quête est mappé au mieux vers un paramètre
ReachState (orbite / suborbital / atterrissage / survol), avec l'équipage si besoin.
Comme les objectifs sont rédigés en prose, ce mapping est une base : à ajuster en jeu
si un contrat ne se valide pas comme tu veux.

Usage :
    python contracts.py                 # écrit ./DTKContracts/DTKEnterprise.cfg
    python contracts.py <GameData>      # écrit directement dans <GameData>/DTKContracts/
Nécessite le mod Contract Configurator installé dans KSP.
"""
import json, os, sys, re

HERE = os.path.dirname(__file__)


def esc(s):
    """Une valeur CC tient sur une ligne : on neutralise retours à la ligne et accolades."""
    return re.sub(r"\s+", " ", str(s or "")).replace("{", "(").replace("}", ")").strip()


def body_of(obj):
    o = obj.lower()
    if "minmus" in o:
        return "Minmus"
    if "mun" in o:
        return "Mun"
    return "Kerbin"


def crewed(obj):
    o = obj.lower()
    return any(k in o for k in ("équipage", "equipage", "habité", "habite", "kerbal", "touriste", "passager", "sortie extravéhiculaire", "eva"))


def situation_of(obj):
    o = obj.lower()
    if "suborbital" in o or "100 km" in o or "suborbitale" in o:
        return "SUB_ORBITAL"
    if any(k in o for k in ("atterri", "poser", "pose ", "se poser", "poson")):
        return "LANDED"
    if "amerri" in o:
        return "SPLASHED"
    if "survol" in o or "échapp" in o or "echapp" in o:
        return "ESCAPING"
    # orbite, satellite, constellation, anneau, station, relais, télescope, observation...
    return "ORBITING"


def prestige_of(stage):
    return "Trivial" if stage <= 2 else ("Significant" if stage <= 4 else "Exceptional")


def contract_type(q):
    rw = q.get("rewards", {})
    body = body_of(q["ksp_objective"])
    sit = situation_of(q["ksp_objective"])
    L = []
    L.append("    CONTRACT_TYPE")
    L.append("    {")
    L.append(f"        name = DTK_{q['id']}")
    L.append("        group = DTKEnterprise")
    L.append(f"        title = {esc(q['title'])}")
    L.append(f"        description = {esc(q['rp'])}")
    L.append(f"        synopsis = {esc(q['ksp_objective'])}")
    L.append(f"        completedMessage = Mission accomplie pour DTK Enterprise : {esc(q['title'])}.")
    L.append("        agent = DTK Enterprise")
    L.append(f"        prestige = {prestige_of(q.get('stage', 1))}")
    L.append("        maxCompletions = 1")
    L.append("        maxSimultaneous = 1")
    if rw.get("funds"):
        L.append(f"        rewardFunds = {int(rw['funds'])}")
        L.append(f"        advanceFunds = {int(rw['funds'] * 0.2)}")
        L.append(f"        failureFunds = {int(rw['funds'] * 0.2)}")
    if rw.get("rep"):
        L.append(f"        rewardReputation = {int(rw['rep'])}")
        L.append(f"        failureReputation = {int(rw['rep'])}")
    if rw.get("science"):
        L.append(f"        rewardScience = {int(rw['science'])}")
    L.append("")
    # Prérequis : chaînage sur les contrats DTK précédents.
    for i, req in enumerate(q.get("requires", [])):
        L.append("        REQUIREMENT")
        L.append("        {")
        L.append(f"            name = Prereq{i}")
        L.append("            type = CompleteContract")
        L.append(f"            contractType = DTK_{req}")
        L.append("        }")
    # Objectif : paramètre ReachState (base ; à ajuster en jeu si besoin).
    L.append("        PARAMETER")
    L.append("        {")
    L.append("            name = Objectif")
    L.append("            type = ReachState")
    L.append(f"            targetBody = {body}")
    L.append(f"            situation = {sit}")
    if sit == "SUB_ORBITAL":
        L.append("            minAltitude = 100000")
    L.append(f"            notes = {esc(q['ksp_objective'])}")
    L.append("        }")
    if crewed(q["ksp_objective"]):
        L.append("        PARAMETER")
        L.append("        {")
        L.append("            name = Equipage")
        L.append("            type = HasCrew")
        L.append("            minCrew = 1")
        L.append("        }")
    L.append("    }")
    return "\n".join(L)


def generate(bank):
    out = []
    out.append("// Contrats DTK Enterprise pour Contract Configurator — générés depuis quests.json.")
    out.append("// S'ajoutent aux contrats RP-1 (groupe séparé). Mapping d'objectif = base, à ajuster en jeu.")
    out.append("")
    out.append("CONTRACT_GROUP")
    out.append("{")
    out.append("    name = DTKEnterprise")
    out.append("    displayName = DTK Enterprise")
    out.append("    agent = DTK Enterprise")
    out.append("}")
    out.append("")
    out.append("AGENT")
    out.append("{")
    out.append("    name = DTK Enterprise")
    out.append("    description = Programme spatial privé DTK Enterprise. Univers de jeu de rôle fictif.")
    out.append("}")
    out.append("")
    for q in bank["quests"]:
        out.append(contract_type(q))
        out.append("")
    return "\n".join(out)


def main():
    with open(os.path.join(HERE, "quests.json"), "r", encoding="utf-8") as f:
        bank = json.load(f)
    text = generate(bank)
    if len(sys.argv) > 1:
        outdir = os.path.join(sys.argv[1], "DTKContracts")
    else:
        outdir = os.path.join(HERE, "DTKContracts")
    os.makedirs(outdir, exist_ok=True)
    path = os.path.join(outdir, "DTKEnterprise.cfg")
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)

    # Priorité aux quêtes DTK : on neutralise les contrats du jeu de base. Patch Module Manager
    # robuste et sans nom de type en dur (@* = tous les types) : quota ramené à 0 pour chacun.
    nostock = (
        "// DTK Enterprise — laisse la priorité aux quêtes DTK en neutralisant les contrats stock.\n"
        "// Sans nom de type en dur : @* vise tous les types de contrats du jeu de base.\n"
        "// Alternative/garantie en jeu : réglages de difficulté de Contract Configurator -> désactiver les contrats stock.\n"
        "@Contracts:FINAL\n"
        "{\n"
        "    @*\n"
        "    {\n"
        "        %MaximumAvailable = 0\n"
        "        %MaximumActive = 0\n"
        "        %MaximumExistent = 0\n"
        "    }\n"
        "}\n"
    )
    nspath = os.path.join(outdir, "DTK_NoStockContracts.cfg")
    with open(nspath, "w", encoding="utf-8") as f:
        f.write(nostock)

    n = len(bank["quests"])
    print(f"{n} contrats générés -> {path}")
    print(f"Contrats stock neutralisés -> {nspath}")
    print("Installe-le : copie le dossier DTKContracts/ dans le GameData de KSP (mod Contract Configurator requis).")


if __name__ == "__main__":
    main()
