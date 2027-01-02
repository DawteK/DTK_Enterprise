"""Connexion à kRPC : les deux formes de la bibliothèque, et la vraie quand elle est là (Python de l'application)."""
import os, sys, types, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import live


class Connexion(unittest.TestCase):
    def test_deux_versions(self):
        neuf = types.SimpleNamespace(connect=lambda name, address, port: ("neuf", port))
        vieux = types.SimpleNamespace(connect=lambda name, address, rpc_port, stream_port: ("vieux", rpc_port, stream_port))
        self.assertEqual(live.connect(neuf, "a", 1, 2), ("neuf", 1))
        self.assertEqual(live.connect(vieux, "a", 1, 2), ("vieux", 1, 2))

    def test_vraie_bibliotheque(self):
        try:
            import krpc  # noqa: F401
        except ImportError:
            self.skipTest("krpc absent")
        r = live.read_live(rpc_port=1, stream_port=2)      # personne n'écoute : la raison doit être le réseau, pas le code
        self.assertFalse(r["available"])
        self.assertNotIn("argument", r["reason"])
        self.assertIn("Failed to connect", r["reason"])


if __name__ == "__main__":
    unittest.main()
