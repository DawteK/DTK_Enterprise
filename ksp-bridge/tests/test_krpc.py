"""python -m unittest discover -s ksp-bridge/tests
Le pont utilise-t-il des noms qui existent vraiment dans la bibliothèque kRPC installée ?"""
import inspect, json, os, sys, tempfile, unittest
from unittest import mock
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import kspfind, live, mechjeb
try:
    import krpc
    from krpc.ksp import mechjeb as mj, spacecenter as sc
except ImportError:
    krpc = None


class Strict:
    """Objet kRPC factice : lire, écrire ou appeler un nom inconnu échoue, comme dans le jeu."""
    def __init__(self, cls, log, **values):
        self.__dict__.update(_cls=cls, _log=log, _v=values)
    def _known(self, name):
        if not hasattr(self._cls, name):
            raise AttributeError(self._cls.__name__ + "." + name)
    def __getattr__(self, name):
        self._known(name)
        if name in self._v:
            return self._v[name]
        return lambda *a: self._log.append((name,) + a)
    def __setattr__(self, name, value):
        self._known(name)
        self._log.append((name, value))


@unittest.skipUnless(krpc, "bibliothèque krpc absente")
class Krpc(unittest.TestCase):
    def connect(self, situation="pre_launch", available=True):
        self.log = []
        S = lambda cls, **v: Strict(cls, self.log, **v)
        body = S(sc.CelestialBody, name="Kerbin", reference_frame=None)
        orbit = S(sc.Orbit, body=body, apoapsis_altitude=9e4, periapsis_altitude=8e4)
        v = S(sc.Vessel, name="Kerbal X", type=sc.VesselType.ship, situation=getattr(sc.VesselSituation, situation), met=1, mass=2000, thrust=0,
              orbit=orbit, flight=lambda frame=None: S(sc.Flight, mean_altitude=70, speed=1), parts=S(sc.Parts, all=[1, 2]), control=S(sc.Control))
        space = S(sc.SpaceCenter, ut=10, warp_rate=1, warp_mode=sc.WarpMode.rails, funds=1, science=2, reputation=3, active_vessel=v, vessels=[v])
        ascent = S(mj.AscentGuidance, enabled=False, settings=S(mj.AscentSettings))
        m = S(mj.MechJeb, available=available, ready=True, ascent_guidance=ascent, maneuver_planner=S(mj.ManeuverPlanner), landing_guidance=S(mj.LandingGuidance))
        real = inspect.signature(krpc.connect)
        def connect(*a, **k):
            real.bind(*a, **k)   # un argument disparu de la bibliothèque doit faire échouer l'essai
            return mock.Mock(space_center=space, mech_jeb=m)
        return mock.patch.object(krpc, "connect", connect)

    def test_live(self):
        with self.connect("orbiting"):
            r = live.read_live()
        self.assertTrue(r["available"])
        self.assertEqual((r["vessel"], r["situation"], r["body"], r["part_count"], r["warp_mode"]), ("Kerbal X", "orbiting", "Kerbin", 2, "rails"))
        self.assertEqual(r["vessels_all"][0]["type"], "ship")

    def test_contrats(self):
        P = lambda t, ok: Strict(sc.ContractParameter, [], title=t, completed=ok)
        C = lambda t, kind, end=0: Strict(sc.Contract, [], title="<b>%s</b>" % t, type=kind, synopsis="But", funds_completion=10.0, reputation_completion=1.0,
                                          parameters=[P("Un", True), P("Deux", False)], date_finished=end)
        def read(ut, watch=(), **kinds):
            m = Strict(sc.ContractManager, [], **{k + "_contracts": kinds.get(k, []) for k in ("active", "offered", "completed", "failed")})
            return live.read_contracts(Strict(sc.SpaceCenter, [], ut=ut, contract_manager=m), watch)
        live._last_contracts = 0.0
        self.assertIsNone(read(5))                                                   # menu principal
        r = read(10, active=[C("Tester", "PartTest")], offered=[C("Explorer", "ExplorationContract")])
        self.assertEqual((r["active"][0]["title"], r["active"][0]["steps"]), ("Tester", [{"title": "Un", "done": True}, {"title": "Deux", "done": False}]))
        self.assertEqual((r["offered"][0]["main"], "steps" in r["offered"][0], r["ended"]), (True, False, []))
        new, old = C("Tester", "PartTest", 15), C("Autre", "PartTest", 3)
        self.assertEqual(read(20, ["Tester", "Autre"], offered=[C("X", "Y")], completed=[old, new])["ended"], [{"title": "Tester", "ok": True}])

    def test_ascent(self):
        with self.connect():
            ok, msg = mechjeb.do_action("ascent", {"altitude_m": 100000, "inclination": 5})
        self.assertTrue(ok, msg)
        self.assertEqual(self.log, [("desired_orbit_altitude", 100000), ("desired_inclination", 5), ("autostage", True), ("enabled", True), ("activate_next_stage",)])
        with self.connect("flying"):
            self.assertTrue(mechjeb.do_action("ascent")[0])
        self.assertNotIn(("activate_next_stage",), self.log)   # en vol, on ne largue rien

    def test_others(self):
        for action, call in (("exec_node", "execute_all_nodes"), ("land", "land_somewhere"), ("abort", "abort_autoland")):
            with self.connect("flying"):
                ok, msg = mechjeb.do_action(action)
                self.assertTrue(mechjeb.status()["ok"])
            self.assertTrue(ok, msg)
            self.assertIn((call,), self.log)
        with self.connect(available=False):
            self.assertIn("MechJeb n'est pas installé", mechjeb.do_action("land")[1])


class Ckan(unittest.TestCase):
    def test_dossier_connu_de_ckan(self):
        d = tempfile.mkdtemp()
        base = d if os.name == "nt" else os.path.join(d, ".local", "share")
        for n in ("Un", "Deux"):
            os.makedirs(os.path.join(d, n, "GameData"))
        os.makedirs(os.path.join(base, "CKAN"))
        with open(os.path.join(base, "CKAN", "config.json"), "w", encoding="utf-8") as f:
            json.dump({"AutoStartInstance": "b", "GameInstances": [{"Name": "a", "Path": os.path.join(d, "Un"), "Game": "KSP"}, {"Name": "b", "Path": os.path.join(d, "Deux"), "Game": "KSP"}, {"Name": "c", "Path": "x", "Game": "KSP2"}]}, f)
        with mock.patch.dict(os.environ, {"LOCALAPPDATA": d}), mock.patch.object(os.path, "expanduser", lambda p: d):
            self.assertEqual([os.path.basename(p) for p in kspfind._ckan_dirs()], ["Deux", "Un"])


if __name__ == "__main__":
    unittest.main()
