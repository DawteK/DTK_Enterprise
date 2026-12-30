"""
Le journal des vols, côté jeu : un relevé court par seconde en vol, un toutes les trois secondes ailleurs.
Ici on ne fait que lire. Les événements, les retours en arrière et les numéros de vol sont l'affaire de server/journal.js.
"""
import threading, time, uuid

import dtkmod
import kspfind
import live as livemod
import rp as rpmod

JUNK = {"debris", "space_object", "unknown", "flag", "deployed_science_controller", "deployed_science_part", "deployed_ground_part", "dropped_part"}
SLOW = 15      # relevés entre deux lectures complètes des engins qu'on ne pilote pas


def _try(read, default=None):
    try:
        return read()
    except Exception:
        return default


class Watch:
    """Une liaison avec le jeu. Les identifiants des vaisseaux ne valent que pour elle : « session » le dit au journal."""

    def __init__(self, conn):
        self.conn, self.session, self.known, self.air, self.turn = conn, uuid.uuid4().hex[:8], {}, {}, 0

    def vessel(self, v):
        met, ut = float(v.met), float(self.conn.space_center.ut)      # lus l'un après l'autre : leur différence est l'heure du décollage
        return {"id": v._object_id, "name": v.name, "type": v.type.name, "sit": v.situation.name, "body": v.orbit.body.name, "met": round(met, 1), "launch": round(ut - met, 1)}

    def active(self, v):
        body = v.orbit.body
        if body.name not in self.air:
            self.air[body.name] = float(body.atmosphere_depth) if body.has_atmosphere else 0
        f, o, r = v.flight(body.reference_frame), v.orbit, v.resources
        full = _try(lambda: r.max("ElectricCharge"), 0)
        return {"id": v._object_id, "alt": round(float(f.mean_altitude)), "ground": round(float(f.surface_altitude)), "speed": round(float(f.speed), 1), "vs": round(float(f.vertical_speed), 1),
                "ap": round(float(o.apoapsis_altitude)), "pe": round(float(o.periapsis_altitude)), "air": self.air[body.name], "parts": len(v.parts.all), "stage": _try(lambda: v.control.current_stage),
                "crew": _try(lambda: [k.name for k in v.crew], []), "power": round(r.amount("ElectricCharge") / full, 3) if full else None}

    def read(self):
        sc = self.conn.space_center
        out = {"session": self.session, "scene": self.conn.krpc.game_scene.name, "ut": round(float(sc.ut), 1)}
        act = _try(lambda: sc.active_vessel) if out["scene"] == "flight" else None
        self.turn += 1
        seen = {}
        for v in sc.vessels:
            i = v._object_id
            if i in self.known and self.turn % SLOW and not (act and i == act._object_id):
                seen[i] = self.known[i]
            else:
                d = _try(lambda: self.vessel(v))      # détruit entre deux lectures : il n'y est plus
                if d: seen[i] = d
        self.known = seen
        out["vessels"] = [d for d in seen.values() if d["type"] not in JUNK]
        if act:
            out["active"] = _try(lambda: self.active(act))
        return out


def _run(address, server, save_name):
    import krpc
    watch = None
    while True:
        wait = 3.0
        try:
            if watch is None:
                watch, checked, stamp = Watch(livemod.connect(krpc, address, 50000, 50001)), 0, None
            # Sans certitude sur la partie ouverte, on n'écrit rien : le journal d'une autre serait effacé à tort.
            if time.time() - checked > 10 or stamp != kspfind.choice_stamp():
                stamp, name = kspfind.choice_stamp(), save_name()
                if ((dtkmod.state(2) or {}).get("folder") or "").lower() != (name or "?").lower():
                    raise LookupError("partie ouverte non confirmée par le mod")
                checked = time.time()
            obs = watch.read()
            obs["save"] = name
            rpmod.push_flight(server, obs)
            if obs["scene"] == "flight": wait = 1.0
        except Exception:
            if watch:
                _try(watch.conn.close)
            watch = None
        time.sleep(wait)


def start(address, server, save_name):
    try:
        import krpc  # noqa: F401
    except ImportError:
        return
    threading.Thread(target=_run, args=(address, server, save_name), daemon=True).start()
