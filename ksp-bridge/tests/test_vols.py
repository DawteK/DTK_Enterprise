"""python -m unittest discover -s ksp-bridge/tests
Les relevés du journal des vols, et ce que la sauvegarde date elle-même."""
import os, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..")); sys.path.insert(0, os.path.dirname(__file__))
import kspfind, save, vols
from test_krpc import Strict, krpc
if krpc:
    from krpc.ksp import spacecenter as sc
    from krpc.services import krpc as core

# Les noms viennent d'une vraie sauvegarde publique de KSP.
SFS = """GAME
{
	Mode = CAREER
	launchID = 20
	PARAMETERS
	{
		preset = Normal
	}
	SCENARIO
	{
		name = ProgressTracking
		Progress
		{
			FirstLaunch
			{
				completedManned = 232.5
			}
			ReachedSpace
			{
				completedManned = 830.5
				vessel
				{
					name = Untitled Space Craft
				}
				crew
				{
					crews = Valentina Kerman
				}
			}
			RecordsAltitude
			{
				completed = 830.5
				record = 70000
			}
			Kerbin
			{
				reached = 328.0
				Orbit
				{
					completedManned = 16749.6
					completedUnmanned = 12000.0
					vessel
					{
						name = Orbit I
					}
				}
				Landing
				{
				}
			}
		}
	}
	FLIGHTSTATE
	{
		UT = 60700.25
		activeVessel = 0
		VESSEL
		{
			name = Orbit I
			sit = ORBITING
			PART
			{
				launchID = 7
			}
		}
	}
}
"""


class Vols(unittest.TestCase):
    def test_sauvegarde(self):
        p = os.path.join(tempfile.mkdtemp(), "persistent.sfs")
        with open(p, "w", encoding="utf-8") as f: f.write(SFS)
        s = save.read_save(p)
        self.assertEqual((s["launch_id"], s["ut"]), (20, 60700.25))
        self.assertEqual([(f["what"], f["body"], f["ut"], f["vessel"], f["crew"]) for f in s["firsts"]],
                         [("FirstLaunch", "", 232.5, "", []), ("ReachedSpace", "", 830.5, "Untitled Space Craft", ["Valentina Kerman"]), ("Orbit", "Kerbin", 12000.0, "Orbit I", [])])
        with open(p, "w", encoding="utf-8") as f: f.write(SFS.replace("	launchID = 20\n", ""))
        self.assertIsNone(save.read_save(p)["launch_id"])        # surtout pas celui d'une pièce

    def test_calendrier(self):
        d = tempfile.mkdtemp()
        self.assertEqual(kspfind.calendar(d, False)["day"], 21600); self.assertEqual(kspfind.calendar(d, True)["day"], 86400)
        e = tempfile.mkdtemp()
        with open(os.path.join(e, "settings.cfg"), "w") as f: f.write("KERBIN_TIME = False\n")
        self.assertEqual(kspfind.calendar(e, False)["day"], 86400)

    @unittest.skipUnless(krpc, "bibliothèque krpc absente")
    def test_releve(self):
        S = lambda cls, **v: Strict(cls, [], **v)
        body = S(sc.CelestialBody, name="Kerbin", reference_frame=None, has_atmosphere=True, atmosphere_depth=70000.0)
        orbit = S(sc.Orbit, body=body, apoapsis_altitude=9e4, periapsis_altitude=8e4)
        flight = S(sc.Flight, mean_altitude=500.0, surface_altitude=430.0, speed=120.0, vertical_speed=110.0)
        res = S(sc.Resources, max=lambda n: 50.0, amount=lambda n: 25.0)
        def ship(i, kind): 
            v = S(sc.Vessel, name="V%d" % i, type=kind, situation=sc.VesselSituation.flying, met=10.0, orbit=orbit, flight=lambda f=None: flight, resources=res,
                  parts=S(sc.Parts, all=[1, 2, 3]), control=S(sc.Control, current_stage=2), crew=[S(sc.CrewMember, name="Jeb")])
            v.__dict__["_object_id"] = i
            return v
        a, b = ship(1, sc.VesselType.ship), ship(2, sc.VesselType.debris)
        class Conn: space_center = S(sc.SpaceCenter, ut=1000.0, active_vessel=a, vessels=[a, b]); krpc = S(core.KRPC, game_scene=core.GameScene.flight)
        o = vols.Watch(Conn).read()
        self.assertEqual((o["scene"], o["ut"], len(o["vessels"])), ("flight", 1000.0, 1))
        self.assertEqual(o["vessels"][0], {"id": 1, "name": "V1", "type": "ship", "sit": "flying", "body": "Kerbin", "met": 10.0, "launch": 990.0})
        self.assertEqual(o["active"], {"id": 1, "alt": 500, "ground": 430, "speed": 120.0, "vs": 110.0, "ap": 90000, "pe": 80000, "air": 70000.0, "parts": 3, "stage": 2, "crew": ["Jeb"], "power": 0.5})
        self.assertTrue({n for n in vols.JUNK} <= {t.name for t in sc.VesselType})


if __name__ == "__main__":
    unittest.main()
