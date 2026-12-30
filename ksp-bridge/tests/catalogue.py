"""Un petit catalogue d'essai, écrit ici : valeurs publiques des pièces de base, points d'attache relevés dans des vaisseaux enregistrés par KSP."""
import os
import partsindex

LFO = lambda x: " RESOURCE { name = LiquidFuel\n maxAmount = %g }\n RESOURCE { name = Oxidizer\n maxAmount = %g }" % (x * .9, x * 1.1)
NODE = lambda side, y, size=1: " node_stack_%s = 0.0, %g, 0.0, 0.0, 1.0, 0.0, %d\n" % (side, y, size)
FLANK = " attachRules = 1,1,1,1,0\n"


def part(name, title, cat, mass, cost, prof, body):
    return "PART\n{\n name = %s\n title = %s\n category = %s\n mass = %s\n cost = %s\n rescaleFactor = 1\n bulkheadProfiles = %s\n%s\n}\n" % (name, title, cat, mass, cost, prof, body)


def motor(thrust, vac, sea, fuel, more=""):
    mix = "".join(" PROPELLANT { name = %s\n ratio = %s }\n" % x for x in fuel)
    return " MODULE { name = ModuleEngines\n maxThrust = %s\n%s atmosphereCurve {\n key = 0 %s\n key = 1 %s\n } }\n%s" % (thrust, mix, vac, sea, more)


SF, LF, GIMBAL = [("SolidFuel", 1)], [("LiquidFuel", .9), ("Oxidizer", 1.1)], " MODULE { name = ModuleGimbal }"
solid = lambda x: " RESOURCE { name = SolidFuel\n maxAmount = %g }\n" % x
CFG = "".join((
    part("mk1pod_v2", "Mk1 Command Pod", "Pods", .8, 600, "size1, srf", " CrewCapacity = 1\n" + NODE("top", .6423756, 0) + NODE("bottom", -.4050379) + " MODULE { name = ModuleCommand }\n MODULE { name = ModuleReactionWheel }"),
    # Ancienne écriture, dixièmes et facteur par défaut : -0.120649 × 0,1 × 1,25
    part("parachuteSingle", "Mk16 Parachute", "Utility", .1, 422, "size0, srf", " scale = 0.1\n" + NODE("bottom", -.120649, 0) + " MODULE { name = ModuleParachute }").replace(" rescaleFactor = 1\n", ""),
    part("solidBooster_sm_v2", 'RT-5 "Flea" Solid Fuel Booster', "Engine", .45, 200, "size1, srf", FLANK + NODE("top", .59) + NODE("bottom", -.9) + solid(140) + motor(192, 165, 140, SF)),
    part("solidBooster_v2", 'RT-10 "Hammer" Solid Fuel Booster', "Engine", .75, 400, "size1, srf", FLANK + NODE("top", 1.28183746) + NODE("bottom", -1.56208) + solid(375) + motor(227, 195, 170, SF)),
    part("solidBooster1-1", 'BACC "Thumper" Solid Fuel Booster', "Engine", 1.5, 850, "size1, srf", FLANK + NODE("top", 3.92) + NODE("bottom", -3.914617) + solid(820) + motor(300, 210, 175, SF)),
    part("Decoupler_1", "TD-12 Decoupler", "Coupling", .04, 200, "size1", NODE("top", .05) + NODE("bottom", -.05) + " MODULE { name = ModuleDecouple }"),
    part("HeatShield1", "Heat Shield (1.25m)", "Thermal", .1, 300, "size1", NODE("top", .05) + NODE("bottom", -.1) + " RESOURCE { name = Ablator\n maxAmount = 200 }\n MODULE { name = ModuleAblator }"),
    part("fuelTankSmallFlat", "FL-T100 Fuel Tank", "FuelTank", .0625, 150, "size1, srf", FLANK + NODE("top", .3125) + NODE("bottom", -.3125) + LFO(50)),
    part("fuelTank", "FL-T400 Fuel Tank", "FuelTank", .25, 500, "size1, srf", FLANK + " scale = 0.1\n" + NODE("top", 7.8538) + NODE("bottom", -7.3) + LFO(200)).replace(" rescaleFactor = 1\n", ""),
    part("fuelTank_long", "FL-T800 Fuel Tank", "FuelTank", .5, 800, "size1, srf", FLANK + NODE("top", 1.875) + NODE("bottom", -1.8875) + LFO(400)),
    part("liquidEngine_v2", 'LV-T30 "Reliant" Liquid Fuel Engine', "Engine", 1.25, 1100, "size1", NODE("top", 0) + NODE("bottom", -1.63) + motor(240, 310, 265, LF)),
    part("liquidEngine2_v2", 'LV-T45 "Swivel" Liquid Fuel Engine', "Engine", 1.5, 1200, "size1", NODE("top", 0) + NODE("bottom", -1.63) + motor(215, 320, 250, LF, GIMBAL)),
    part("liquidEngine3_v2", 'LV-909 "Terrier" Liquid Fuel Engine', "Engine", .5, 390, "size1", NODE("top", 0) + NODE("bottom", -.81781) + motor(60, 345, 85, LF, GIMBAL)),
    part("Rockomax8BW", "Rockomax X200-8 Fuel Tank", "FuelTank", .5, 800, "size2, srf", FLANK + NODE("top", .455, 2) + NODE("bottom", -.455, 2) + LFO(400)),
    part("basicFin", "Basic Fin", "Aero", .01, 25, "srf", " attachRules = 0,1,0,1,1\n node_attach = 0.0, 0.0, 0.0, 1.0, 0.0, 0.0\n MODULE { name = ModuleLiftingSurface\n deflectionLiftCoeff = 0.12 }"),
)) + "".join("RESOURCE_DEFINITION\n{\n name = %s\n density = %s\n}\n" % x for x in (("SolidFuel", .0075), ("LiquidFuel", .005), ("Oxidizer", .005), ("Ablator", .001)))
START = {"mk1pod.v2", "parachuteSingle", "solidBooster.sm.v2", "basicFin", "Decoupler.1"}
EARLY = START | {"solidBooster.v2"}


def index(folder):
    gd = os.path.join(folder, "GameData"); os.makedirs(gd, exist_ok=True)
    with open(os.path.join(gd, "a.cfg"), "w", encoding="utf-8") as f: f.write(CFG)
    return partsindex.build_index(gd, os.path.join(folder, "i.json"))[0]
