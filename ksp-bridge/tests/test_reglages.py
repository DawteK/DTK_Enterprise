"""Les réglages MechJeb : calculés d'après la fusée et l'astre, écrits, relus, et refusés quand l'objectif est hors de portée.
Faux MechJeb, mais noms et types vérifiés sur la vraie bibliothèque kRPC. Ce n'est pas une preuve en jeu."""
import inspect, json, os, sys, tempfile, unittest
from types import SimpleNamespace as NS
from unittest import mock
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import mechjeb, reglages
try:
    import krpc
    from krpc.ksp import mechjeb as mj, spacecenter as sc
except ImportError:
    krpc = None

EARTH = dict(name="Earth", equatorial_radius=6371e3, gravitational_parameter=3.986e14, atmosphere_depth=140e3, has_atmosphere=True, rotational_speed=7.29e-5, sphere_of_influence=9.2e8)
KERBIN = dict(name="Kerbin", equatorial_radius=600e3, gravitational_parameter=3.5316e12, atmosphere_depth=70e3, has_atmosphere=True, rotational_speed=2.9e-4, sphere_of_influence=8.4e7)
MUN = dict(name="Mun", equatorial_radius=200e3, gravitational_parameter=6.514e10, atmosphere_depth=0.0, has_atmosphere=False, rotational_speed=4.5e-5, sphere_of_influence=2.4e6)


class Live:
    """Objet kRPC factice qui garde ce qu'on écrit. Nom inconnu ou mauvais type : échec, comme dans le jeu."""
    def __init__(self, cls, log, **v): self.__dict__.update(_c=cls, _l=log, _v=v)
    def __getattr__(self, k):
        if not hasattr(self._c, k): raise AttributeError(self._c.__name__ + "." + k)
        if k in self._v: return self._v[k]
        p = inspect.getattr_static(self._c, k)
        if isinstance(p, property): return {"bool": False, "float": 0.0, "int": 0}.get(str(p.fget.__annotations__["return"]).split(".")[-1].strip("'>"), None)
        return lambda *a: self._l.append(k)
    def __setattr__(self, k, x):
        p = inspect.getattr_static(self._c, k)
        assert isinstance(p, property) and p.fset, k + " ne s'écrit pas"
        want = str(p.fset.__annotations__["value"]).split(".")[-1].strip("'>")
        if want in ("bool", "float", "int"): assert type(x).__name__ == want, f"{k} attend {want}, reçu {x!r}"
        if k in self._v.get("deaf", ()): return
        self._l.append(k); self._v[k] = x


@unittest.skipUnless(krpc, "bibliothèque krpc absente")
class Reglages(unittest.TestCase):
    def game(self, body=EARTH, lat=28.6, dv=(5000, 5000), twr=1.5, situation="pre_launch", locked=False, nodes=(), chutes=1, ready=True, name="Essai", enabled=False, deaf=()):
        self.log = []
        L = lambda cls, **v: Live(cls, self.log, **v)
        g, m = body["gravitational_parameter"] / body["equatorial_radius"] ** 2, 50e3
        seg = lambda i, d: NS(stage=2 * i + 1, delta_v=d, thrust=twr * m * g, start_mass=m, burn_time=100)
        stats = NS(vacuum=[seg(i, d) for i, d in enumerate(dv)], atmosphere=[seg(i, d) for i, d in enumerate(dv)])
        engines = [L(sc.Engine, throttle_locked=locked, part=L(sc.Part, stage=2 * i + 1)) for i, _ in enumerate(dv)]
        v = L(sc.Vessel, name=name, situation=getattr(sc.VesselSituation, situation), mass=m, orbit=L(sc.Orbit, body=L(sc.CelestialBody, **body)), flight=lambda: L(sc.Flight, latitude=lat),
              parts=L(sc.Parts, engines=engines, parachutes=[1] * chutes, rcs=[]), control=L(sc.Control, nodes=[L(sc.Node, remaining_delta_v=x) for x in nodes]))
        self.thrust = L(mj.ThrustLimiter, deaf=deaf, max_dynamic_pressure=20000.0)
        self.path = L(mj.ClassicPath)
        self.settings = L(mj.AscentSettings, thrust=self.thrust, staging=L(mj.Autostaging))
        self.ag = L(mj.AscentGuidance, enabled=enabled, settings=self.settings, classic_path=self.path)
        self.lg = L(mj.LandingGuidance)
        real = inspect.signature(krpc.connect)
        def connect(*a, **k):
            real.bind(*a, **k)
            return mock.Mock(space_center=L(sc.SpaceCenter, active_vessel=v), mech_jeb=L(mj.MechJeb, available=True, ready=ready, stage_stats=stats, ascent_guidance=self.ag, landing_guidance=self.lg, maneuver_planner=L(mj.ManeuverPlanner), AscentType=mj.AscentType))
        return mock.patch.object(krpc, "connect", connect)

    def plan(self, req=None, ctx=None, **k):
        with self.game(**k): return mechjeb.prepare(req or {"action": "regler"}, **(ctx or {}))

    def test_vraie_terre(self):
        r = self.plan(); s = r["params"]["settings"]
        self.assertTrue(r["ok"], r["text"])
        self.assertEqual((s["altitude"], s["inclinaison"], s["virage_fin"], s["q_max"], s["etage_fin"], s["auto"]), (200e3, 28.6, 150e3, 35e3, 1, False))
        self.assertTrue(60 <= s["virage_vitesse"] <= 100 and 300 < s["virage_altitude"] < 3000)

    def test_kerbin_et_taille_inconnue(self):
        s = self.plan(body=KERBIN, lat=-.1, dv=(2000, 2000))["params"]["settings"]
        self.assertEqual((s["altitude"], s["inclinaison"], s["virage_fin"], s["q_max"]), (100e3, 0, 60e3, 20e3))
        r = self.plan(body=dict(KERBIN, equatorial_radius=1500e3), lat=0, dv=(2000, 2000))        # Kerbin agrandi par un mod
        self.assertTrue(r["params"]["settings"]["auto"]); self.assertNotIn("virage_fin", r["params"]["settings"]); self.assertIn("Aucun repère", r["text"])
        r = self.plan(body=MUN, situation="landed", lat=0, dv=(900,), twr=3)
        self.assertTrue(r["ok"], r["text"]); self.assertNotIn("q", r["params"]["settings"])

    def test_objectif_hors_de_portee(self):
        r = self.plan(dv=(910,), twr=4)
        self.assertFalse(r["ok"]); self.assertIn("HORS DE PORTÉE", r["text"]); self.assertIn("910", r["text"]); self.assertNotIn("params", r)
        self.assertIn("ne décolle pas", self.plan(twr=.8)["text"])
        self.assertIn("doit être entre", self.plan({"action": "ascent", "altitude_km": 100})["text"])      # dans l'air de la vraie Terre
        self.assertIn("doit être entre", self.plan({"action": "ascent", "altitude_km": "x"})["text"])
        self.assertIn("Marge très faible", self.plan(dv=(4700, 4750))["text"])
        self.assertFalse(self.plan({"action": "ascent", "inclinaison": 98}, dv=(4500, 4500))["ok"])     # une orbite polaire perd l'élan de la Terre

    def test_inclinaison_impossible(self):
        r = self.plan({"action": "ascent", "inclinaison": 0})
        self.assertEqual(r["params"]["settings"]["inclinaison"], 28.6); self.assertIn("ne s'atteint pas directement", r["text"])

    def test_refus_expliques(self):
        index = {"mumech.MJ2.AR202": {"title": "MechJeb 2 (AR202)"}}
        self.assertIn("PAS encore débloquée", self.plan(ready=False, ctx={"index": index, "unlocked": set()})["text"])
        self.assertIn("ajouter la pièce", self.plan(ready=False, ctx={"index": index, "unlocked": {"mumech.MJ2.AR202"}})["text"])
        self.assertIn("pilote déjà", self.plan(situation="flying", enabled=True)["text"])
        self.assertIn("déjà en orbite", self.plan(situation="orbiting")["text"])
        self.assertIn("poudre", self.plan(locked=True)["text"])
        root = tempfile.mkdtemp(); os.makedirs(os.path.join(root, "GameData", "RealFuels"))
        self.assertIn("PVG", self.plan(ctx={"root": root})["text"])
        with self.game():
            self.ag = None
            with mock.patch.object(reglages, "window", side_effect=reglages.Refus("technologie")): self.assertEqual(mechjeb.prepare({"action": "regler"})["text"], "technologie")

    def go(self, action, plan, **k):
        with self.game(**k): return mechjeb.do_action(action, json.loads(json.dumps(plan["params"]).replace(".0,", ",")))      # entiers, comme après le serveur

    def test_regler_ne_lance_rien(self):
        ok, msg = self.go("regler", self.plan())
        self.assertTrue(ok, msg); self.assertIn("relus", msg)
        self.assertEqual((self.ag.desired_orbit_altitude, self.thrust.max_dynamic_pressure, self.path.turn_end_altitude, self.settings.autostage), (200e3, 35e3, 150e3, True))
        self.assertFalse(self.ag.enabled); self.assertNotIn("activate_next_stage", self.log)

    def test_decoller(self):
        ok, msg = self.go("ascent", self.plan({"action": "ascent", "altitude_km": 250}))
        self.assertTrue(ok, msg); self.assertIn("250 km", msg); self.assertTrue(self.ag.enabled)
        self.assertEqual(self.log[-2:], ["enabled", "activate_next_stage"])
        self.assertTrue(self.go("ascent", self.plan({"action": "ascent"}, situation="flying"), situation="flying")[0])
        self.assertNotIn("activate_next_stage", self.log)     # en vol, on ne largue rien

    def test_reglage_refuse_par_mechjeb(self):
        ok, msg = self.go("ascent", self.plan(), deaf=("max_dynamic_pressure",))
        self.assertFalse(ok); self.assertIn("Pression de l'air maximale", msg); self.assertIn("anciens réglages sont remis", msg)
        self.assertFalse(self.ag.enabled); self.assertEqual(self.ag.desired_orbit_altitude, 0.0); self.assertNotIn("activate_next_stage", self.log)

    def test_vaisseau_change(self):
        ok, msg = self.go("ascent", self.plan(), name="Autre")
        self.assertFalse(ok); self.assertIn("changé", msg); self.assertEqual(self.log, [])

    def test_manoeuvres(self):
        self.assertIn("Aucune manœuvre", self.plan({"action": "exec_node"}, situation="orbiting")["text"])
        self.assertIn("carburant insuffisant", self.plan({"action": "exec_node"}, situation="orbiting", nodes=(3000,), dv=(500,))["text"])
        ok, msg = self.go("exec_node", self.plan({"action": "exec_node"}, situation="orbiting", nodes=(300,)), situation="orbiting")
        self.assertTrue(ok, msg); self.assertIn("execute_all_nodes", self.log)

    def test_atterrissage(self):
        self.assertIn("s'écraserait", self.plan({"action": "land"}, body=MUN, situation="orbiting", dv=(300,))["text"])
        self.assertIn("AUCUN PARACHUTE", self.plan({"action": "land"}, situation="orbiting", chutes=0)["text"])
        ok, msg = self.go("land", self.plan({"action": "land"}, body=MUN, situation="orbiting", dv=(900,)), body=MUN, situation="orbiting")
        self.assertTrue(ok, msg); self.assertEqual((self.lg.touchdown_speed, self.lg.deploy_chutes), (.5, True)); self.assertIn("land_somewhere", self.log)


if __name__ == "__main__":
    unittest.main()
