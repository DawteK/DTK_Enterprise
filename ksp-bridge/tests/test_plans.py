"""Le bureau des plans : points d'attache, empilement, contrôles, refus honnêtes, comparaison."""
import json, os, sys, tempfile, unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import bridge, catalogue, plans, save, simulateur
from catalogue import EARLY, START

TMP = tempfile.TemporaryDirectory()
INDEX = catalogue.index(TMP.name)


def ctx(free=START, **k): return dict({"index": INDEX, "rss": False, "unlocked": free, "funds": 25000, "pad": 0, "vab": 0}, **k)
def ask(req, free=START, **k): return plans.plan(req, ctx(free, **k))


class Attaches(unittest.TestCase):
    def test_regle_mesuree_dans_de_vrais_vaisseaux(self):
        near = lambda name, side, y: self.assertAlmostEqual(INDEX[name]["nodes"][side][1], y, 3)
        near("fuelTank", "bottom", -.9125); near("fuelTank", "top", .981725)      # valeur × 0,1 × 1,25
        near("mk1pod.v2", "bottom", -.405)                                         # rescaleFactor = 1

    def test_l_aspect_d_origine_deplace_le_point(self):
        self.assertEqual(INDEX["liquidEngine3.v2"]["nodes"]["bottom"][1], -.8178)      # écrit -0,83, enregistré -0,81781 par KSP

    def test_le_petit_bouclier_ne_va_pas_sous_la_grosse_capsule(self):
        self.assertIn("0,625 m", plans.fits(INDEX["mk1pod.v2"], INDEX["HeatShield0"]))
        self.assertNotIn("dec", INDEX["HeatShield1"])

    def test_chaque_piece_touche_la_suivante(self):
        v = ask({"objectif_km": 5})["plan"]
        body = [i for i in v["draw"] if i["shape"] != "aileron"]
        for a, b in zip(body, body[1:]): self.assertAlmostEqual(a["lo"], b["hi"], 2)
        self.assertEqual(min(i["lo"] for i in v["draw"]), 0)

    def test_deux_diametres_ne_s_emboitent_pas(self):
        self.assertIn("2,5 m", plans.fits(INDEX["mk1pod.v2"], INDEX["Rockomax8BW"]))
        self.assertEqual(plans.fits(INDEX["parachuteSingle"], INDEX["mk1pod.v2"]), "")


class Plan(unittest.TestCase):
    def test_un_plan_complet_et_verifie(self):
        r = ask({"objectif_km": 5}); v = r["plan"]
        self.assertTrue(r["text"].startswith("PLAN PRÊT ET AFFICHÉ"))
        self.assertLessEqual({x["name"] for x in v["parts"]}, START)
        self.assertNotIn("non", [c[0] for c in v["checks"]])
        self.assertGreaterEqual(v["alt"][0], 5000)
        self.assertEqual(v["parts"][0]["role"], "Parachute")
        self.assertIn("ouvre", v["stages"][-1][1]); self.assertEqual(v["stages"][-1][0], 0)
        self.assertEqual(v["count"], sum(x["n"] for x in v["parts"]))
        self.assertLessEqual({i["k"] for i in v["draw"]}, set(range(1, len(v["parts"]) + 1)))
        self.assertLessEqual(v["count"], 30); self.assertLessEqual(v["mass"], 18)

    def test_les_chiffres_sont_ceux_de_la_simulation(self):
        v = ask({"objectif_km": 5})["plan"]
        items = simulateur.stack([{"name": x["name"], "p": INDEX[x["name"]], "n": x["n"], "side": x["role"] == "Ailerons"} for x in v["parts"]])
        for i in items: i["limit"] = v["limit"] if i["p"].get("isp") else 1
        self.assertAlmostEqual(simulateur.study(items, False, INDEX["_dens"], INDEX["_aero"])["mass"], v["mass"], 6)

    def test_une_orbite_garde_sa_marge_dans_l_air(self):
        r = ask({"orbite": True}, None); v = r["plan"]
        self.assertGreater(v["dv"], simulateur.WORLDS[False]["orbit"] * 1.05)
        self.assertEqual(sum("allume" in a for _, a in v["stages"]), 2)
        self.assertEqual(sum("libère" in a for _, a in v["stages"]), 2)

    def test_une_orbite_ne_finit_pas_a_la_poudre(self):
        v = ask({"orbite": True}, None)["plan"]
        self.assertIn("Terrier", next(x["title"] for x in v["parts"] if x["role"] in ("Moteur", "Propulseur à poudre")))
        self.assertIn("Heat Shield (1.25m)", [x["title"] for x in v["parts"]])
        self.assertFalse(any("Heat" in a for _, a in v["stages"]))

    def test_un_parachute_de_freinage_ne_ramene_personne(self):
        self.assertEqual(ask({"objectif_km": 5}, None)["plan"]["parts"][0]["name"], "parachuteSingle")
        self.assertNotIn("plan", ask({"objectif_km": 5}, START - {"parachuteSingle"} | {"parachuteDrogue"}))

    def test_refus_plutot_qu_un_mauvais_plan(self):
        for req, free, why in (({"orbite": True}, START, "se rallume"), ({"objectif_km": 5}, START - {"parachuteSingle"}, "parachute"),
                               ({}, START, "objectif"), ({"objectif_km": 5, "equipage": 0}, START, "sonde"), ({"objectif_km": 5}, set(), "capsule")):
            r = ask(req, free); self.assertNotIn("plan", r); self.assertTrue(r["text"].startswith("AUCUN PLAN")); self.assertIn(why, r["text"])
        self.assertNotIn("plan", ask({"objectif_km": 5}, index=None))
        self.assertNotIn("plan", ask({"objectif_km": "beaucoup"}))

    def test_ses_pieces_telles_quelles(self):
        v = ask({"pieces": [{"nom": "Mk1"}, {"nom": "RT-5"}]})["plan"]
        self.assertEqual([x["role"] for x in v["parts"]], ["Parachute", "Capsule", "Propulseur à poudre"])
        self.assertIn("ajouté", v["notes"][0])
        self.assertIn("emboîte pas", ask({"pieces": [{"nom": "Mk1"}, {"nom": "X200-8"}, {"nom": "LV-T45"}]}, None)["text"])
        self.assertNotIn("plan", ask({"pieces": [{"nom": "Mk1"}, {"nom": "RT-10"}]}))      # pas encore disponible

    def test_caisse_trop_petite_signalee(self):
        self.assertIn("caisse", ask({"objectif_km": 5}, funds=100)["plan"]["notes"][0])


def craft_of(v, drop=0, swap=False):
    """Le vaisseau que KSP enregistrerait en suivant le plan."""
    out = []
    for i, d in enumerate(v["draw"]):
        x = v["parts"][d["k"] - 1]
        for _ in range(x["n"] if d["shape"] == "aileron" else 1):
            st = x["stage"] if x["stage"] is not None else -1
            out.append({"part": f"{x['name']}_{429000 + len(out)}", "pos": f"0,{d['lo']},0", "istg": str(st)})
    if swap: out[0]["istg"], out[-5]["istg"] = out[-5]["istg"], out[0]["istg"]
    return {"name": "Essai", "where": "ouverte au hangar", "root": out[: len(out) - drop]}


class Comparaison(unittest.TestCase):
    v = ask({"objectif_km": 5})["plan"]

    def test_conforme(self): self.assertEqual(plans.compare(self.v, craft_of(self.v), INDEX)["diff"], [])
    def test_aileron_oublie(self): self.assertEqual(plans.compare(self.v, craft_of(self.v, drop=1), INDEX)["diff"], ["Il manque 1 × Basic Fin."])
    def test_etages_inverses(self): self.assertIn("Ordre des étages", plans.compare(self.v, craft_of(self.v, swap=True), INDEX)["diff"][0])
    def test_rien_a_comparer(self): self.assertIsNone(plans.compare(self.v, None, INDEX)["diff"])


class Pont(unittest.TestCase):
    def test_route(self):
        with mock.patch.object(bridge, "_context", return_value=dict(ctx(), plan=lambda which: craft_of(Comparaison.v))):
            got = bridge.make_plan({}, {"objectif_km": 5}); self.assertEqual(got["plan"]["title"], Comparaison.v["title"])
            self.assertEqual(bridge.make_plan({}, {"comparer": got["plan"]})["diff"], [])
        self.assertLess(len(json.dumps({"comparer": got["plan"]}).encode()), 65536)

    def test_niveau_des_batiments(self):
        with tempfile.NamedTemporaryFile("w", suffix=".sfs", delete=False) as f:
            f.write("GAME\n{\n SCENARIO\n {\n  name = ScenarioUpgradeableFacilities\n  SpaceCenter/LaunchPad\n  {\n   lvl = 0.5\n  }\n  SpaceCenter/VehicleAssemblyBuilding\n  {\n   lvl = 0\n  }\n }\n}\n")
        try: self.assertEqual(save.read_save(f.name)["sites"], {"LaunchPad": .5, "VehicleAssemblyBuilding": 0})
        finally: os.unlink(f.name)


if __name__ == "__main__": unittest.main()
