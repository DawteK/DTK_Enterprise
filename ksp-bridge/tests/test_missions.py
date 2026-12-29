"""Les 55 missions, telles que KSP les lira, dans le jeu de base et avec Real Solar System."""
import json, os, re, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import contracts, quests, save

HERE = os.path.dirname(os.path.abspath(__file__))
CFG = os.path.join(HERE, "..", "DTKContracts", "DTKEnterprise.cfg")
# Les identifiants livrés jusqu'à la 0.5.1 : un contrat accepté échoue dans KSP si le sien disparaît.
IDS = ("sub1 orb1 kane1 sat1 client1 etat1 sci1 ring3 kane2 esp1 client2 ring20 human1 etat2 kane3 ring40 human2 kane4 sci2 orb2 promo1 atmo1 debauche1 carto1 "
       "live1 ringp3 geo1 scope1 esp2 nav1 rescue1 ringp10 mine1 sabotage1 eva1 labo1 classif1 munflyby munland megaconst ipo1 cheap1 reentry1 comsat_gov "
       "weather_agri kane_pr debris1 border1 relay_deep ringmaint1 counter_esp tourist1 sample1 minmus1 resupply1").split()
# Champs acceptés par Contract Configurator (lus dans son code) : un champ inconnu rend la mission invalide.
BASE = {"name", "type", "title", "disableOnStateChange", "completeInSequence", "hidden", "hideChildren"}
FIELDS = {"VesselParameterGroup": {"define", "duration"}, "NewVessel": set(), "IsNotVessel": {"vessel"}, "HasCrew": {"minCrew", "maxCrew"}, "HasPassengers": set(),
          "HasCrewCapacity": {"minCapacity"}, "PartValidation": {"partModuleType"}, "VesselMass": {"minMass", "maxMass"},
          "Orbit": {"targetBody", "minPeA", "minApA", "maxApA", "maxEccentricity", "minInclination", "maxInclination", "minPeriod", "maxPeriod"},
          "ReachState": {"targetBody", "situation", "minAltitude", "maxAltitude"}, "CollectScience": {"targetBody", "situation", "location", "experiment", "recoveryMethod"},
          "Rendezvous": {"distance"}, "Docking": set(), "ReturnHome": set(), "RecoverKerbal": {"index", "count"}}


def parse(text):
    root = cur = ("", [], [])
    stack, last = [], None
    for line in (l.strip() for l in text.splitlines()):
        if not line or line.startswith("//"):
            continue
        if line.endswith("{}"):
            cur[2].append((line[:-2].strip(), [], []))
        elif line == "{":
            n = (last, [], []); cur[2].append(n); stack.append(cur); cur = n
        elif line == "}":
            cur = stack.pop()
        elif " = " in line:
            cur[1].append(tuple(line.split(" = ", 1)))
        else:
            last = line
    assert not stack, "accolades"
    return root


def worlds():
    """Les missions des deux mondes : la seconde après avoir appliqué les correctifs comme ModuleManager."""
    with open(CFG, encoding="utf-8") as f:
        root = parse(f.read())
    stock = {dict(n[1])["name"][4:]: n for n in root[2] if n[0] == "CONTRACT_TYPE"}
    rss = {k: ("", list(n[1]), list(n[2])) for k, n in stock.items()}
    for n in root[2]:
        m = re.match(r"@CONTRACT_TYPE\[DTK_(\w+)\]:NEEDS\[RealSolarSystem\]$", n[0])
        if m:
            _, vals, kids = rss[m.group(1)]
            for k, v in n[1]:
                assert k[0] == "@" and k[1:] in dict(vals), k
                vals[:] = [(a, v if a == k[1:] else b) for a, b in vals]
            for c in n[2]:
                d = re.match(r"!(\w+),\*$", c[0])
                if d: kids[:] = [x for x in kids if x[0] != d.group(1)]
                else: kids.append(c)
    return {False: stock, True: rss}


def walk(n):
    for c in n[2]:
        yield c
        yield from walk(c)


class Missions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.w = worlds(); cls.bank = {r: {q["id"]: q for q in quests.load_bank(rss=r)["quests"]} for r in (False, True)}

    def each(self):
        for rss, types in self.w.items():
            for i, n in types.items():
                with self.subTest(mission=i, rss=rss):
                    yield rss, i, n, [c for c in walk(n) if c[0] == "PARAMETER"]

    def test_fichier_a_jour(self):
        with open(CFG, encoding="utf-8") as f:
            self.assertEqual(f.read(), contracts.generate(quests.load_bank(), quests.load_bank(rss=True)))

    def test_identifiants_conserves(self):
        self.assertEqual(len(IDS), 55)
        for types in self.w.values():
            self.assertEqual(set(types), set(IDS))

    def test_contrats_du_jeu_intacts(self):
        with open(CFG, encoding="utf-8") as f:
            tops = {re.sub(r"\[DTK_\w+\]", "", n[0]) for n in parse(f.read())[2]}
        self.assertEqual(tops, {"CONTRACT_GROUP", "AGENT", "CONTRACT_TYPE", "@CONTRACT_TYPE:NEEDS[RealSolarSystem]"})   # aucun contrat du jeu de base n'est touché

    def test_champs_connus_et_astres(self):
        for rss, i, n, ps in self.each():
            self.assertTrue(ps)
            for p in ps:
                v = dict(p[1])
                self.assertLessEqual(set(v), BASE | FIELDS[v["type"]])
                self.assertEqual(len(v), len(p[1]))
                if "targetBody" in FIELDS[v["type"]]:
                    self.assertIn(v["targetBody"].strip("[ ]"), {"HomeWorld()", "Sun()"} | ({"Moon", "Mars"} if rss else {"Mun", "Minmus"}))
            for siblings in [n] + ps:                                    # noms uniques au même niveau
                names = [dict(c[1])["name"] for c in siblings[2]]
                self.assertEqual(len(names), len(set(names)))

    def test_textes_du_bon_monde(self):
        for rss, i, n, ps in self.each():
            t = json.dumps([n[1], [p[1] for p in ps]] + [self.bank[rss][i][k] for k in ("title", "rp", "ksp_objective")], ensure_ascii=False)
            self.assertNotRegex(t, r"[{}|]|//")
            if rss: self.assertNotRegex(t, r"Kerbin|\bMun\b|Minmus")
            else: self.assertNotRegex(t, r"\bLune\b|\bMars\b|la Terre")
            self.assertLess(len(self.bank[rss][i]["ksp_objective"]), 260)

    def test_texte_et_objectif_disent_la_meme_chose(self):
        """Chaque altitude vérifiée par KSP est écrite dans l'objectif, et l'inverse."""
        for rss, i, n, ps in self.each():
            text = self.bank[rss][i]["ksp_objective"]
            asked = {float(v) / 1000 for p in ps for k, v in p[1] if re.match(r"m(in|ax)(PeA|ApA|Altitude)$", k)}
            said = {float(x) for m in re.finditer(r"([\d ]*\d)(?: (?:et|à) (\d+))? km", text) for x in m.groups() if x}
            if i == "atmo1": self.assertEqual(said, {50, 140} if rss else {18, 70})   # seuils de la haute atmosphère
            elif i == "rescue1": self.assertEqual(said, {300} if rss else {120})
            else: self.assertEqual(asked - {140, 70}, said - {140, 70})
            if {dict(p[1])["type"] for p in ps} & {"Orbit"}:                          # une orbite reste hors de l'atmosphère
                low = [float(dict(p[1]).get("minPeA", 9e9)) for p in ps if dict(p[1])["type"] == "Orbit"]
                self.assertGreaterEqual(min(low), 140000 if rss else 70000)

    def test_communication_ne_vise_pas_la_lune(self):
        for rss, i, n, ps in self.each():
            if i in ("client1", "comsat_gov", "relay_deep"):
                self.assertEqual({dict(p[1])["targetBody"] for p in ps if "targetBody" in dict(p[1])}, {"HomeWorld()"})

    def test_objectifs_varies(self):
        """Plus de 46 missions identiques : deux missions ne demandent jamais la même chose."""
        for rss, types in self.w.items():
            seen = {}
            for i, n in types.items():
                k = json.dumps([[(a, b) for a, b in p[1] if a not in ("title", "define", "vessel")] for p in walk(n) if p[0] == "PARAMETER"] + [dict(n[1]).get("deadline")])
                self.assertNotIn(k, seen, "%s = %s" % (i, seen.get(k))); seen[k] = i

    def test_satellites_comptes(self):
        n = lambda i: sum(dict(c[1]).get("type") == "VesselParameterGroup" for c in self.w[True][i][2] if c[0] == "PARAMETER")
        self.assertEqual(n("ring3") + n("ring20"), 20)
        self.assertEqual(n("ringp3") + n("ringp10") + n("ring40"), 20)
        self.assertEqual(n("megaconst"), 12)
        for rss, i, node, ps in self.each():
            d = [dict(p[1])["define"] for p in ps if "define" in dict(p[1])]
            self.assertEqual(len(d), len(set(d)))
            self.assertFalse([x for x in d if "DTK_" in x])            # save.py y lirait une mission

    def test_campagne(self):
        """Chaque chapitre s'ouvre par la mission clé du précédent, et tout finit par se débloquer."""
        bank = quests.load_bank(); q = quests._by_id(bank); keys = [c["key"] for c in bank["chapters"]]
        self.assertEqual([x["chapter"] for x in bank["quests"]], sorted(x["chapter"] for x in bank["quests"]))
        for n, k in enumerate(keys, 1):
            self.assertEqual(q[k]["chapter"], n)
        for i, x in q.items():
            need = quests.path_to(bank, i, set())
            self.assertTrue(all(q[r]["chapter"] <= x["chapter"] for r in x["requires"]), i)
            self.assertLessEqual(set(keys[:x["chapter"] - 1]), need, i)
        for k in keys[:-1]:                                            # avancer ne force aucun détour
            self.assertLessEqual(len([i for i in quests.path_to(bank, k, set()) if q[i]["chapter"] == q[k]["chapter"]]), 2)
        done = []
        while len(done) < len(q):
            new = quests.available(bank, {"done": done})
            self.assertTrue(new); done += [x["id"] for x in new]
        funds = [q[k]["rewards"]["funds"] for k in keys]
        self.assertEqual(funds, sorted(funds))

    def test_propositions(self):
        bank = quests.load_bank(); sel = lambda done, c=(): [x["id"] for x in quests.select(bank, {"done": done}, {"data": {"save": {"contracts": list(c)}}}, 3)]
        self.assertEqual(sel([]), ["sub1", "atmo1"])
        self.assertEqual(sel(["sub1"])[0], "orb1")
        self.assertEqual(sel(["sub1", "orb1"], [{"id": "kane1", "state": "Active"}])[:2], ["kane1", "orb2"])    # l'acceptée d'abord
        c = quests.campaign(bank, {"done": ["sub1", "orb1"]})
        self.assertEqual((c["chapter"], c["chapters"][0]["done"], c["chapters"][1]["done"], c["chapters"][2]["open"]), (2, 1, 1, False))
        self.assertEqual(quests.campaign(bank, {"done": list(IDS)})["chapter"], 8)

    def test_agence_groupes_et_prerequis(self):
        with open(CFG, encoding="utf-8") as f: root = parse(f.read())
        agent = dict(next(n for n in root[2] if n[0] == "AGENT")[1])
        self.assertEqual(set(agent), {"name", "title", "description", "logoURL", "logoScaledURL", "mentality"})
        for k in ("logoURL", "logoScaledURL"):
            self.assertTrue(os.path.exists(os.path.join(os.path.dirname(CFG), "..", agent[k] + ".png")), k)
        groups = {dict(g[1])["name"] for g in next(n for n in root[2] if n[0] == "CONTRACT_GROUP")[2]}
        for rss, i, n, ps in self.each():
            v = dict(n[1])
            self.assertIn(v["group"], groups); self.assertEqual(v["agent"], agent["name"])
            req = [dict(c[1]) for c in n[2] if c[0] == "REQUIREMENT"]
            self.assertEqual([x["contractType"][4:] for x in req], self.bank[rss][i]["requires"])
            for x in req:                                              # un contrat accepté n'échoue pas si la campagne change
                self.assertEqual(x["checkOnActiveContract"], "false")
                self.assertEqual(x["title"], "Réussir « %s »" % self.bank[rss][x["contractType"][4:]]["title"])

    def test_contrats_finis_offerts_et_repris(self):
        c = lambda kind, i, st: "%s\n{\n type = ConfiguredContract\n state = %s\n subtype = DTK_%s\n}\n" % (kind, st, i)
        sfs = ("GAME\n{\nSCENARIO\n{\nname = ContractSystem\nCONTRACTS\n{\n" + c("CONTRACT", "orb1", "Active") + c("CONTRACT_FINISHED", "sub1", "Completed")
               + c("CONTRACT_FINISHED", "orb1", "Failed") + c("CONTRACT_FINISHED", "atmo1", "Declined") + "}\n}\nSCENARIO\n{\nname = ContractPreLoader\n" + c("CONTRACT", "promo1", "Offered") + "}\n}\n")
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "persistent.sfs")
            with open(p, "w", encoding="utf-8") as f: f.write(sfs)
            got = {x["id"]: x for x in save.read_save(p)["contracts"]}
        self.assertEqual(got, {"orb1": {"id": "orb1", "state": "Active", "failed": 1}, "sub1": {"id": "sub1", "state": "Completed"}, "promo1": {"id": "promo1", "state": "Offered"}})

    def test_contrat_accepte_reconnu(self):
        sfs = "GAME\n{\n SCENARIO\n {\n  CONTRACTS\n  {\n   CONTRACT\n   {\n    type = ConfiguredContract\n    state = Active\n    subtype = DTK_ring3\n    PARAM\n    {\n     name = VesselParameterGroup\n     define = DTK ring3 1\n     state = Incomplete\n    }\n   }\n  }\n }\n}\n"
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "persistent.sfs")
            with open(p, "w", encoding="utf-8") as f: f.write(sfs)
            self.assertEqual(save.read_save(p)["contracts"], [{"id": "ring3", "state": "Active"}])


if __name__ == "__main__":
    unittest.main()
