"""python -m unittest discover -s ksp-bridge/tests"""
import json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import atelier, partsindex, save

def part(name, title, cat, mass, extra=""):
    return "PART\n{\n name = %s\n title = #autoLOC_1 //#autoLOC_1 = %s\n category = %s\n mass = %s\n rescaleFactor = 1\n bulkheadProfiles = size1, srf\n%s\n}\n" % (name, title, cat, mass, extra)
def booster(name, title, mass, thrust, fuel, isp):
    return part(name, title, "Engine", mass, """ node_stack_top = 0.0, 0.8, 0.0, 0.0, 1.0, 0.0
 node_stack_bottom = 0.0, -0.8, 0.0, 0.0, -1.0, 0.0
 MODULE { name = ModuleEngines
  maxThrust = %s
  PROPELLANT { name = SolidFuel
   ratio = 1.0 }
  atmosphereCurve
  {
   key = 0 %s
   key = 1 100
  } }
 RESOURCE
 {
  name = SolidFuel
  amount = %s
  maxAmount = %s
 }""" % (thrust, isp, fuel, fuel))
CFG = (part("mk1pod_v2", "Mk1 Command Pod", "Pods", 0.84, " CrewCapacity = 1")
       + part("parachuteSingle", "Mk16 Parachute", "Utility", 0.1, " MODULE { name = ModuleParachute }")
       + booster("solidBooster_sm_v2", 'RT-5 "Flea"', 0.45, 192, 140, 165)
       + booster("solidBooster_v2", 'RT-10 "Hammer"', 0.75, 227, 375, 195))
SFS = """GAME { Mode = CAREER
 SCENARIO { name = Funding
  funds = 28360 }
 SCENARIO { name = ResearchAndDevelopment
  sci = 0
  Tech
  {
   id = start
   state = Available
   cost = 0
   part = mk1pod.v2
   part = parachuteSingle
   part = solidBooster.sm.v2
  } } }"""

class Atelier(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        os.makedirs(os.path.join(self.d, "GameData"))
        with open(os.path.join(self.d, "GameData", "p.cfg"), "w", encoding="utf-8") as f: f.write(CFG)
        self.out = os.path.join(self.d, "i.json")
        partsindex.build_index(os.path.join(self.d, "GameData"), out=self.out)
        self.index = partsindex.load_index(self.out)

    def test_index(self):
        p = self.index["solidBooster.sm.v2"]
        self.assertEqual((p["title"], p["isp"], p["res"], p["h"]), ('RT-5 "Flea"', 165.0, {"SolidFuel": 140.0}, 1.6))
        self.assertEqual(self.index["_v"], partsindex.VERSION)

    def test_pieces_debloquees(self):
        f = os.path.join(self.d, "persistent.sfs")
        with open(f, "w", encoding="utf-8") as h: h.write(SFS)
        s = save.read_save(f)
        self.assertEqual(s["parts"], ["mk1pod.v2", "parachuteSingle", "solidBooster.sm.v2"])
        w = atelier.workshop(set(s["parts"]), self.index)
        self.assertEqual(w["total"], 3)
        self.assertEqual([(r["engine"], r["locked"]) for r in w["rockets"]], [('RT-5 "Flea"', False), ('RT-10 "Hammer"', True)])
        self.assertAlmostEqual(w["rockets"][0]["dv"], 910, delta=2)
        self.assertAlmostEqual(w["rockets"][1]["dv"], 1873, delta=3)

    def test_bac_a_sable_et_vide(self):
        self.assertFalse(any(r["locked"] for r in atelier.workshop(None, self.index)["rockets"]))
        self.assertEqual(atelier.workshop(set(), self.index)["rockets"], [])
        self.assertIsNone(atelier.workshop(None, None))

if __name__ == "__main__":
    unittest.main()
