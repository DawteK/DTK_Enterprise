import json
import os
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import dtkmod


class KspTokenTests(unittest.TestCase):
    def setUp(self):
        self.saved = {key: os.environ.pop(key, None) for key in (
            "DTK_KSP_TOKEN", "DTK_KSP_TOKEN_FILE", "KSP_ROOT", "DTK_DATA_DIR",
            "DTK_CHOICE_FILE", "DTK_CONFIG_FILE", "APPDATA",
        )}

    def tearDown(self):
        for key in self.saved:
            os.environ.pop(key, None)
            if self.saved[key] is not None:
                os.environ[key] = self.saved[key]

    def test_environment_token_is_used(self):
        os.environ["DTK_KSP_TOKEN"] = "a" * 64
        self.assertEqual(dtkmod._load_token(), "a" * 64)

    def test_invalid_environment_token_is_rejected(self):
        os.environ["DTK_KSP_TOKEN"] = "not-a-token"
        with self.assertRaisesRegex(RuntimeError, "jeton KSP invalide"):
            dtkmod._load_token()

    def test_explicit_token_file_is_read(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "bridge.token")
            with open(path, "w", encoding="utf-8") as stream:
                stream.write("b" * 64)
            os.environ["DTK_KSP_TOKEN_FILE"] = path
            self.assertEqual(dtkmod._load_token(), "b" * 64)

    def test_token_file_is_resolved_from_dtk_data_directory(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "bridge.token")
            with open(path, "w", encoding="utf-8") as stream:
                stream.write("f" * 64)
            os.environ["DTK_DATA_DIR"] = tmp
            with patch.object(dtkmod, "CONFIG_PATH", os.path.join(tmp, "missing.ini")):
                self.assertEqual(dtkmod._load_token(), "f" * 64)

    def test_token_file_is_resolved_from_default_appdata_directory(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = os.path.join(tmp, "DTK Enterprise", "donnees")
            os.makedirs(data_dir)
            with open(os.path.join(data_dir, "bridge.token"), "w", encoding="utf-8") as stream:
                stream.write("1" * 64)
            os.environ["APPDATA"] = tmp
            with patch.object(dtkmod, "CONFIG_PATH", os.path.join(tmp, "missing.ini")):
                self.assertEqual(dtkmod._load_token(), "1" * 64)

    def test_token_file_is_resolved_from_configured_ksp_root(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = os.path.join(tmp, "KSP")
            token_dir = os.path.join(root, "GameData", "DTKEnterprise")
            os.makedirs(token_dir)
            with open(os.path.join(token_dir, "bridge.token"), "w", encoding="utf-8") as stream:
                stream.write("c" * 64)
            os.environ["KSP_ROOT"] = root
            with patch.object(dtkmod, "CONFIG_PATH", os.path.join(tmp, "missing.ini")):
                self.assertEqual(dtkmod._load_token(), "c" * 64)

    def test_token_file_is_resolved_from_active_ksp_choice(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = os.path.join(tmp, "KSP")
            token_dir = os.path.join(root, "GameData", "DTKEnterprise")
            os.makedirs(token_dir)
            with open(os.path.join(token_dir, "bridge.token"), "w", encoding="utf-8") as stream:
                stream.write("d" * 64)
            choice = os.path.join(tmp, "ksp_choice.json")
            with open(choice, "w", encoding="utf-8") as stream:
                json.dump({"root": root}, stream)
            os.environ["DTK_CHOICE_FILE"] = choice
            with patch.object(dtkmod, "CONFIG_PATH", os.path.join(tmp, "missing.ini")):
                self.assertEqual(dtkmod._load_token(), "d" * 64)

    def test_missing_token_fails_closed(self):
        with patch.object(dtkmod, "CONFIG_PATH", "/path/that/does/not/exist"):
            with patch("kspfind.resolve_root", return_value=None):
                with self.assertRaisesRegex(RuntimeError, "jeton KSP absent"):
                    dtkmod._load_token()

    def test_state_request_sends_bearer_token(self):
        os.environ["DTK_KSP_TOKEN"] = "e" * 64
        class Response:
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def read(self): return b'{"ok":true}'
        with patch("dtkmod.urllib.request.urlopen", return_value=Response()) as opened:
            self.assertEqual(dtkmod._call("/state"), {"ok": True})
        request = opened.call_args.args[0]
        self.assertEqual(request.get_header("Authorization"), "Bearer " + "e" * 64)

    def test_ping_does_not_require_a_token(self):
        class Response:
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def read(self): return b'{"ok":true}'
        with patch("dtkmod.urllib.request.urlopen", return_value=Response()) as opened:
            self.assertEqual(dtkmod._call("/ping"), {"ok": True})
        request = opened.call_args.args[0]
        self.assertIsNone(request.get_header("Authorization"))


if __name__ == "__main__":
    unittest.main()
