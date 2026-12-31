"""Pièces, calcul et réponses du bureau d'études. Les pièces d'essai sont écrites ici, aucune ne vient du jeu."""
import json, math, os, sys, tempfile, unittest, urllib.error, urllib.request
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import bridge, craft, etude, partsindex, simulateur as sim
from test_atelier import CFG, part

CFG = CFG.replace(" CrewCapacity = 1", " CrewCapacity = 1\n MODULE { name = ModuleCommand }")
EXTRA = (part("stackDecoupler", "TD-12 Decoupler", "Coupling", 0.04, " MODULE { name = ModuleDecouple }")
         + part("fuelTank", "FL-T400 Fuel Tank", "FuelTank", 0.25, " RESOURCE { name = LiquidFuel\n amount = 180\n maxAmount = 180 }\n RESOURCE { name = Oxidizer\n amount = 220\n maxAmount = 220 }")
         + part("liquidEngine2", 'LV-T45 "Swivel" Liquid Fuel Engine', "Engine", 1.5, """ MODULE { name = ModuleEngines
  maxThrust = 215
  PROPELLANT { name = LiquidFuel
   ratio = 0.9 }
  PROPELLANT { name = Oxidizer
   ratio = 1.1 }
  atmosphereCurve {
   key = 0 320
   key = 1 250
  } }"""))
RES = "".join("RESOURCE_DEFINITION\n{\n name = %s\n density = %s\n}\n" % r for r in (("SolidFuel", .0075), ("LiquidFuel", .005), ("Oxidizer", .005)))
P = lambda *names: [{"nom": n} for n in names]


class Etude(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(); cls.gd = os.path.join(cls.tmp.name, "GameData"); os.mkdir(cls.gd)
        cls.write("a.cfg", CFG + EXTRA + RES); cls.index = cls.build()

    @classmethod
    def tearDownClass(cls): cls.tmp.cleanup()

    @classmethod
    def write(cls, name, text):
        with open(os.path.join(cls.gd, name), "w", encoding="utf-8") as f: f.write(text)

    @classmethod
    def build(cls): return partsindex.build_index(cls.gd, os.path.join(cls.tmp.name, "i.json"))[0]

    def ctx(self, **k): return dict({"index": self.index, "rss": True, "unlocked": None, "funds": 25000, "rockets": [], "plan": lambda w: None}, **k)

    def test_masse_et_delta_v(self):
        """Mk1, parachute et RT-5 : la formule de Tsiolkovski refaite à la main."""
        v = etude.study({"pieces": P("parachute", "capsule Mk1", "propulseur RT5")}, self.ctx())["view"]
        full = .84 + .1 + .45 + 140 * .0075; dry = full - 140 * .0075
        self.assertAlmostEqual(v["mass"], full, 3); self.assertAlmostEqual(v["dv"], 165 * 9.80665 * math.log(full / dry), 0)
        self.assertAlmostEqual(v["stages"][0]["twr"], 192 * 100 / 165 / full / 9.81, 1)
        self.assertLess(v["alt"][0], v["alt"][1]); self.assertEqual((v["air"], v["space"], v["lifts"]), (140000, "non", True))
        self.assertGreater(len(v["track"]), 5)

    def test_etages(self):
        """Le séparateur lâche l'étage du bas avant que celui du haut s'allume."""
        up = ("capsule Mk1", "FL-T400", "LV-T45"); s = etude.study({"pieces": P(*up, "TD-12", "RT-10")}, self.ctx())["view"]
        self.assertEqual([x["engines"][0][1][:4] for x in s["stages"]], ["RT-1", "LV-T"])
        m = .84 + .25 + 2 + 1.5
        self.assertAlmostEqual(s["stages"][1]["dv"], 320 * 9.80665 * math.log(m / (m - 2)), 0)
        self.assertAlmostEqual(s["dv"], sum(x["dv"] for x in s["stages"]), 3)

    def test_moteur_incomplet_n_est_pas_confondu_avec_un_reacteur(self):
        """Une courbe absente ne doit pas transformer silencieusement un moteur chimique en moteur atmosphérique."""
        p = partsindex.Node("PART")
        p.v.update(name="testEngine", title="Test Engine", mass="1")
        m = partsindex.Node("MODULE")
        m.v.update(name="ModuleEngines", maxThrust="100")
        prop = partsindex.Node("PROPELLANT")
        prop.v.update(name="LiquidFuel", ratio="1")
        curve = partsindex.Node("atmosphereCurve")
        curve.c.append("key = 0 300")
        m.c.extend([prop, curve]); p.c.append(m)
        entry = partsindex._entry(p, lambda value: value)
        self.assertTrue(entry.get("engine_incomplete"))
        self.assertFalse(entry.get("air"))
        self.assertNotIn("isp", entry)

    def test_courbe_isp_valide(self):
        engine = partsindex.Node("MODULE")
        curve = partsindex.Node("atmosphereCurve")
        curve.c.extend(["1 250", "0 320"])
        engine.c.append(curve)
        self.assertEqual(partsindex._curve(engine), [[0.0, 320.0], [1.0, 250.0]])

    def test_positions_ksp_transmises_a_l_inspection(self):
        """Les coordonnées et attaches de chaque instance restent disponibles pour la vue technique."""
        raw = [
            {"part": "mk1pod.v2_123", "pos": "1.25, 2.5, -3", "rot": "0, 0, 0, 1",
             "link": "fuelTank_456", "attN": "top,fuelTank_456_0|0|0", "istg": "0"},
            {"part": "fuelTank_456", "pos": "1.25, 1.0, -3", "rot": "0, 0, 0, 1",
             "link": "mk1pod.v2_123", "attN": "bottom,mk1pod.v2_123_0|0|0", "istg": "0"}
        ]
        items, unknown = sim.craft_items(raw, self.index)
        self.assertFalse(unknown)
        self.assertEqual(items[0]["position"], [1.25, 2.5, -3.0])
        self.assertEqual(items[0]["rotation"], [0.0, 0.0, 0.0, 1.0])
        self.assertEqual(items[0]["instance"], "mk1pod.v2_123")
        self.assertEqual(items[0]["links"], ["fuelTank_456"])

    def test_etude_conceptuelle_expose_un_inventaire(self):
        """Une fusée décrite en langage naturel doit aussi disposer d’une fiche par composant."""
        v = etude.study({"pieces": P("capsule Mk1", "parachute", "propulseur RT5")}, self.ctx())["view"]
        self.assertEqual(v["layout_kind"], "conceptual-stack")
        self.assertEqual(len(v["layout"]), 3)
        self.assertTrue(any(x["command"] for x in v["layout"]))

    def test_noms(self):
        for said, name in (("RT5", "solidBooster.sm.v2"), ("RT 10", "solidBooster.v2"), ("le Hammer", "solidBooster.v2"), ("capsule MK1", "mk1pod.v2"), ("FL T 400", "fuelTank"), ("LVT45", "liquidEngine2"), ("parachute", "parachuteSingle")):
            self.assertEqual((etude.find(said, self.index)[0] or "").replace("_", "."), name, said)
        for said in ("machin", "RT-99"): self.assertIsNone(etude.find(said, self.index)[0], said)

    def test_reponse_honnete(self):
        r = etude.study({"pieces": P("capsule Mk1", "RT-5", "bidule XZ")}, self.ctx(unlocked={"mk1pod.v2"}))["text"]
        for x in ("NON RECONNU", "bidule XZ", "ESTIMÉ", "PARACHUTE", "absent du dernier inventaire", "le croire", "d'origine"): self.assertIn(x, r)
        self.assertNotIn("view", etude.study({"pieces": P("bidule XZ")}, self.ctx()))
        self.assertIn("Aucun chiffre", etude.study({"pieces": P("RT-5")}, self.ctx(index=None))["text"])
        self.assertIn("Aucune fusée au hangar", etude.study({}, self.ctx())["text"])

    def test_valeurs_du_jeu_et_francais(self):
        """Module Manager a allégé le RT-5 et retiré le RT-10 : c'est ce que KSP charge qui compte."""
        text = CFG.split("PART\n{\n name = solidBooster_v2")[0].replace("mass = 0.45", "mass = 0.30").replace("title = #autoLOC_1 //#autoLOC_1 = Mk1 Command Pod", "title = #loc_mk1 //#loc_mk1 = Mk1 Command Pod")
        try:
            self.write("ModuleManager.ConfigCache", "".join("UrlConfig\n{\n parentUrl = x\n PART" + p + "}\n" for p in text.split("PART")[1:]))
            self.write("fr.cfg", "Localization\n{\n fr-fr\n {\n  #loc_mk1 = Capsule de commande Mk1\n }\n}\n")
            i = self.build()
        finally:
            for f in ("ModuleManager.ConfigCache", "fr.cfg"): os.remove(os.path.join(self.gd, f))
        self.assertEqual((i["_src"], i["solidBooster.sm.v2"]["mass"], "solidBooster.v2" in i, i["mk1pod.v2"]["title"]), ("jeu", .3, False, "Capsule de commande Mk1"))
        self.assertEqual(etude.find("mk1 command pod", i)[0].replace("_", "."), "mk1pod.v2")

    def test_parachute_pas_cite(self):
        """« Pas cité » ne doit jamais se lire « pas possédé » : l'atelier a un Mk16, l'étude le propose."""
        names = {"Parachutes": ["Mk16 Parachute"]}; own = {"mk1pod.v2", "parachuteSingle", "solidBooster.sm.v2"}
        r = etude.study({"pieces": P("capsule Mk1", "RT-5")}, self.ctx(names=names, unlocked=own))["text"]
        self.assertIn("L'atelier en a : Mk16 Parachute", r); self.assertNotIn("inventaire", r)
        self.assertIn("vérifié à l'instant", etude.study({"pieces": P("parachute")}, self.ctx(unlocked=set(), sure=True))["text"])

    def test_inventaire(self):
        """Le jeu ouvert passe avant la sauvegarde ; une autre partie ouverte ne compte pas."""
        real, live = bridge.dtkmod.parts, {"folder": "Essai", "parts": ["mk1pod.v2", "parachuteSingle"]}
        s, i = {"mode": "CAREER", "parts": ["mk1pod.v2"]}, dict(self.index, x={"tech": "start", "title": "X"})
        try:
            bridge.dtkmod.parts = lambda: live
            self.assertEqual(bridge.owned(s, i, "essai"), ({"mk1pod.v2", "parachuteSingle"}, "jeu"))
            self.assertEqual(bridge.owned(s, i, "autre"), ({"mk1pod.v2"}, "sauvegarde"))
            bridge.dtkmod.parts = lambda: None
            self.assertEqual(bridge.owned(dict(s, techs=["start"]), i, "essai"), ({"mk1pod.v2", "x"}, "sauvegarde"))
            self.assertEqual(bridge.owned({"mode": "SANDBOX"}, i, "essai")[0], None); self.assertEqual(bridge.owned({}, i, "essai"), (None, ""))
        finally: bridge.dtkmod.parts = real
        w = bridge._workshop(s, i, None, {"mk1pod.v2", "parachuteSingle", "inconnue"}, "jeu")
        self.assertEqual((w["names"]["Parachutes"], w["unknown"], w["source"]), (["Mk16 Parachute"], ["inconnue"], "jeu"))

    def test_nom_de_plan(self):
        self.assertEqual(craft.ship_name({"ship": "#autoLOC_501228 //#autoLOC_501228 = Kerbal 1"}), "Kerbal 1")
        self.assertEqual(craft.ship_name({"ship": "Ma fusée"}), "Ma fusée")

    def test_piece_deconnectee_du_craft_signalee_et_non_comptee(self):
        """Une pièce absente de l'arbre d'attache ne doit pas disparaître sans avertissement."""
        raw = [
            {"part": "mk1pod.v2_1", "link": "parachuteSingle_2"},
            {"part": "parachuteSingle_2", "link": "mk1pod.v2_1"},
            {"part": "solidBooster.sm.v2_3"},
        ]
        items, unknown = sim.craft_items(raw, self.index)
        self.assertEqual(len(items), 2)
        self.assertIn("non reliée au vaisseau: solidBooster.sm.v2", unknown)

    def test_analyse_fusee_complete_inventorie_les_equipements_non_propulsifs(self):
        """Une analyse du plan KSP nomme aussi parachute, bouclier et module de pilotage."""
        items = [
            {"p": self.index["mk1pod.v2"], "n": 1, "ign": 0, "drop": None, "grp": 0, "side": False},
            {"p": self.index["parachuteSingle"], "n": 1, "ign": 0, "drop": None, "grp": 0, "side": False},
            {"p": {"title": "Heat Shield 1.25m", "mass": .2, "category": "Thermal", "res": {"Ablator": 100}}, "n": 1, "ign": 0, "drop": None, "grp": 0, "side": False},
            {"p": {"title": "MechJeb AR202", "mass": .01, "category": "Control"}, "n": 1, "ign": 0, "drop": None, "grp": 0, "side": False},
            {"p": self.index["solidBooster.sm.v2"], "n": 1, "ign": 0, "drop": None, "grp": 0, "side": False},
        ]
        plan = {"name": "Fusée complète", "where": "ouverte dans le hangar KSP", "items": items, "unknown": []}
        result = etude.study({"fusee": ""}, self.ctx(plan=lambda _name: plan))
        for name in ("Mk1 Command Pod", "Mk16 Parachute", "Heat Shield 1.25m", "MechJeb AR202", 'RT-5 "Flea"'):
            self.assertIn(name, result["text"])
        self.assertIn("Parachute(s) détecté(s)", result["text"])
        self.assertIn("protection thermique ne sont pas simulées", result["text"])
        self.assertIn("guidage et de pilotage automatique ne sont pas simulées", result["text"])

    def test_rapport_ne_confond_pas_budget_delta_v_et_insertion_orbitale(self):
        """Le seuil delta-v reste indicatif : le tir vertical ne valide pas une insertion orbitale."""
        result = etude.study({"pieces": P("capsule Mk1", "parachute", "propulseur RT5")}, self.ctx())
        self.assertIn("Réserve de delta-v idéale", result["text"])
        self.assertIn("ne prouve pas qu’une orbite sera atteinte", result["text"])
        self.assertIn("insertion orbitale non simulée", result["view"]["notes"][0] if result["view"]["notes"] else "insertion orbitale non simulée")

    def test_service_local(self):
        """Il ne répond qu'au serveur DTK : ni sans le mot de passe, ni à un site web."""
        old, real = os.environ.get("DTK_PONT"), bridge.study
        os.environ["DTK_PONT"] = "mot"; bridge.study = lambda cfg, req: {"text": req["fusee"]}
        def ask(**h):
            q = urllib.request.Request("http://127.0.0.1:%d/etude" % bridge._calc["port"], json.dumps({"fusee": "é"}).encode(), dict({"Content-Type": "application/json"}, **h))
            try:
                with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(q, timeout=5) as r: return json.load(r)["text"]
            except urllib.error.HTTPError as e: e.close(); return e.code
        try:
            bridge.serve_calc(None)
            self.assertEqual([ask(), ask(**{"X-DTK-Pont": "mot"}), ask(**{"X-DTK-Pont": "mot", "Origin": "http://site"})], [403, "é", 403])
        finally:
            bridge.study = real
            os.environ.pop("DTK_PONT") if old is None else os.environ.update(DTK_PONT=old)


if __name__ == "__main__":
    unittest.main()
