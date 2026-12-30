"""python -m unittest discover -s ksp-bridge/tests : le réseau, sur des cas dont la réponse se calcule à la main."""
import json, math, os, sys, tempfile, unittest
from unittest import mock
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import commnet as c, live, partsindex, save

INDEX = {"HighGainAntenna5.v2": {"title": "HG-5", "antenna": [5e6, "RELAY"]}, "longAntenna": {"title": "Communotron 16", "antenna": [5e5, "DIRECT"]}}

def vessel(name, lat, lon, alt, sma, inc, lpe, mna, part="HighGainAntenna5.v2", can="True", kind="Relay", sit="ORBITING", ecc=0):
    return """VESSEL { name = %s
 type = %s
 sit = %s
 lat = %s
 lon = %s
 alt = %s
 ORBIT { SMA = %s
  ECC = %s
  INC = %s
  LPE = %s
  LAN = 12
  MNA = %s
  EPH = 100
  REF = 1 }
 PART { name = %s
  MODULE { name = ModuleDataTransmitter
   canComm = %s } } }
""" % (name, kind, sit, lat, lon, alt, sma, ecc, inc, lpe, mna, part, can)

def read(*vessels, on="True"):
    f = os.path.join(tempfile.mkdtemp(), "persistent.sfs")
    with open(f, "w", encoding="utf-8") as h: h.write("GAME { Mode = CAREER\n PARAMETERS { DIFFICULTY {\n EnableCommNet = %s\n } }\n FLIGHTSTATE { UT = 100\n %s } }" % (on, "".join(vessels)))
    return save.read_save(f)["net"]


class Reseau(unittest.TestCase):
    def test_couverture_exacte(self):
        for r, _, _ in (c.KERBIN, c.EARTH):          # une calotte de demi-angle a couvre (1 - cos a) / 2 de la sphère
            a = c.angle(r, 3 * r)
            self.assertAlmostEqual(c.share([(c.vector(20, 50), math.cos(a))]), 50 * (1 - math.cos(a)), delta=1)
        self.assertEqual(c.share([]), 0)

    def test_moyenne_du_jour(self):
        geo = (c.EARTH[1] * (c.EARTH[2] / 2 / math.pi) ** 2) ** (1 / 3)
        o = dict(name="Géo", sma=geo, ecc=0, inc=0, lpe=0, mean=0, lat=0, lon=30)
        day = c.daily([o], c.EARTH)                 # géostationnaire : il ne bouge pas, tout ou rien
        self.assertEqual(set(day["cells"]), {0, 100})
        self.assertAlmostEqual(day["avg"], c.share([(c.vector(0, 30), math.cos(c.angle(c.EARTH[0], geo)))]), delta=3)
        polar = c.daily([dict(o, sma=7.2e6, inc=90, lat=0)], c.EARTH)["cells"]
        self.assertGreater(min(polar), 0); self.assertGreater(polar[0], polar[9 * 36] * 3)      # il repasse aux pôles à chaque tour
        self.assertIsNone(c.daily([dict(o, inc=60, lat=50)], c.EARTH))                          # position et orbite se contredisent

    def test_sauvegarde(self):
        net = read(vessel("Relais", 0, 10, 35.8e6, 42171000, 0, 0, 0), vessel("Replié", 0, 90, 35.8e6, 42171000, 0, 0, 0, can="False"),
                   vessel("Simple", 0, 90, 35.8e6, 42171000, 0, 0, 0, part="longAntenna"), vessel("Inconnu", 0, 90, 35.8e6, 42171000, 0, 0, 0, part="mod"),
                   vessel("Roche", 0, 0, 1, 1, 0, 0, 0, kind="SpaceObject"))
        n = c.network(net, None, INDEX, {"HighGainAntenna5.v2", "longAntenna"}, True)
        by = {v["name"]: v for v in n["craft"]}
        self.assertEqual(list(by), ["Relais", "Replié", "Simple", "Inconnu"])
        self.assertTrue(by["Relais"]["serves"]); self.assertIsNone(by["Relais"]["link"])        # jeu fermé : liaison inconnue, pas inventée
        self.assertTrue(by["Replié"]["folded"]); self.assertNotIn("serves", by["Replié"])
        self.assertEqual((by["Simple"]["relay"], by["Simple"]["read"], by["Inconnu"]["read"]), (None, True, False))
        self.assertEqual((n["source"], n["ready"]), ("sauvegarde", ["HG-5"])); self.assertGreater(n["cover"], 30)
        # la même partie lue à l'échelle de Kerbin ne colle pas : aucune position, aucune couverture
        k = c.network(net, None, INDEX, None, False)
        self.assertEqual((k["cover"], "lat" in k["craft"][0]), (0, False))
        self.assertFalse(read(on="False")["on"])

    def test_rien_en_orbite(self):
        n = c.network(read(vessel("Fusée", 28, -80, 70, 3e6, 0, 0, 0, sit="PRELAUNCH", kind="Ship")), None, INDEX, set(), True)
        self.assertEqual((n["cover"], n["day"]["avg"], n["ready"], len(n["craft"])), (0, 0, [], 1)); json.dumps(n)
        self.assertEqual(c.network(None, None, None, None, False)["craft"], [])

    def test_index(self):
        d = tempfile.mkdtemp(); gd = os.path.join(d, "GameData"); os.makedirs(gd)
        with open(os.path.join(gd, "a.cfg"), "w") as f: f.write("PART\n{\n name = HighGainAntenna5_v2\n title = HG-5\n MODULE\n {\n  name = ModuleDataTransmitter\n  antennaType = RELAY\n  antennaPower = 5000000\n }\n}\n")
        self.assertEqual(partsindex.build_index(gd, os.path.join(d, "i.json"))[0]["HighGainAntenna5.v2"]["antenna"], [5e6, "RELAY"])

    def test_direct(self):
        try: from krpc.ksp import spacecenter as sc
        except ImportError: self.skipTest("krpc absent")
        from test_krpc import Strict
        S = lambda cls, **v: Strict(cls, [], **v)
        R = 6371000.0
        body = S(sc.CelestialBody, name="Earth", reference_frame=None, equatorial_radius=R, gravitational_parameter=c.EARTH[1], rotational_period=c.EARTH[2])
        orbit = S(sc.Orbit, body=body, semi_major_axis=2 * R, eccentricity=0.0, inclination=math.pi / 2, argument_of_periapsis=0.0, mean_anomaly=math.radians(30))
        def ship(name, path=()):       # 30° nord, 90° est, dans les axes de kRPC
            return S(sc.Vessel, name=name, type=sc.VesselType.relay, situation=sc.VesselSituation.orbiting, orbit=orbit, position=lambda f: (0, R, math.sqrt(3) * R), comms=S(sc.Comms, control_path=list(path)))
        node = lambda n, home=False, v=None: mock.Mock(is_home=home, is_vessel=v is not None, vessel=v)
        a, b = ship("A"), ship("B")
        a = ship("A", [S(sc.CommLink, start=node("A", v=a), end=node("B", v=b)), S(sc.CommLink, start=node("B", v=b), end=node("KSC", True))])
        live._net.update(at=0, val=None)
        got = live.read_network(S(sc.SpaceCenter, vessels=[a, b]))
        live._net.update(at=0, val=None)
        self.assertEqual([(v["link"], v["via"]) for v in got["craft"]], [(True, ["B"]), (False, [])])
        self.assertAlmostEqual(got["craft"][0]["lat"], 30); self.assertAlmostEqual(got["craft"][0]["lon"], 90)
        saved = read(vessel("A", 0, 0, R, 2 * R, 90, 0, 0), vessel("B", 0, 0, R, 2 * R, 90, 0, 0))
        n = c.network(saved, got, INDEX, None, True)
        self.assertEqual([v["serves"] for v in n["craft"]], [True, False])          # un relais coupé ne couvre rien en ce moment
        self.assertEqual(n["source"], "jeu"); self.assertGreater(n["day"]["avg"], 0)


if __name__ == "__main__":
    unittest.main()
