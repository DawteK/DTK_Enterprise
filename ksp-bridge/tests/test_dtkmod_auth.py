import os
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import dtkmod


class KspTokenTests(unittest.TestCase):
    def setUp(self):
        self.old_token = os.environ.pop("DTK_KSP_TOKEN", None)
        self.old_file = os.environ.pop("DTK_KSP_TOKEN_FILE", None)

    def tearDown(self):
        os.environ.pop("DTK_KSP_TOKEN", None)
        os.environ.pop("DTK_KSP_TOKEN_FILE", None)
        if self.old_token is not None:
            os.environ["DTK_KSP_TOKEN"] = self.old_token
        if self.old_file is not None:
            os.environ["DTK_KSP_TOKEN_FILE"] = self.old_file

    def test_missing_token_fails_closed(self):
        with patch.object(dtkmod, "CONFIG_PATH", "/path/that/does/not/exist"):
            with self.assertRaisesRegex(RuntimeError, "jeton KSP absent"):
                dtkmod._load_token()

    def test_environment_token_is_used(self):
        os.environ["DTK_KSP_TOKEN"] = "a" * 64
        self.assertEqual(dtkmod._load_token(), "a" * 64)

    def test_invalid_environment_token_is_rejected(self):
        os.environ["DTK_KSP_TOKEN"] = "short"
        with self.assertRaisesRegex(RuntimeError, "jeton KSP invalide"):
            dtkmod._load_token()

    def test_token_file_is_read(self):
        import tempfile
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", delete=False) as stream:
            stream.write("b" * 64)
            token_path = stream.name
        try:
            os.environ["DTK_KSP_TOKEN_FILE"] = token_path
            self.assertEqual(dtkmod._load_token(), "b" * 64)
        finally:
            os.unlink(token_path)

    def test_configured_token_file_is_read(self):
        import tempfile
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", delete=False) as stream:
            stream.write("d" * 64)
            token_path = stream.name
        try:
            with patch.object(dtkmod, "CONFIG_PATH", "/path/that/does/not/exist"):
                with patch.object(dtkmod.configparser.ConfigParser, "get", return_value=token_path):
                    self.assertEqual(dtkmod._load_token(), "d" * 64)
        finally:
            os.unlink(token_path)

    def test_invalid_token_file_is_rejected(self):
        import tempfile
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", delete=False) as stream:
            stream.write("short")
            token_path = stream.name
        try:
            os.environ["DTK_KSP_TOKEN_FILE"] = token_path
            with self.assertRaisesRegex(RuntimeError, "jeton KSP invalide"):
                dtkmod._load_token()
        finally:
            os.unlink(token_path)

    def test_ping_does_not_require_token(self):
        class Response:
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False
            def read(self):
                return b'{"ok": true}'

        with patch.object(dtkmod.urllib.request, "urlopen", return_value=Response()) as opened:
            self.assertEqual(dtkmod.ping(), {"ok": True})
            request = opened.call_args.args[0]
            self.assertIsNone(request.get_header("Authorization"))

    def test_state_sends_bearer_token(self):
        os.environ["DTK_KSP_TOKEN"] = "c" * 64

        class Response:
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False
            def read(self):
                return b'{"ok": true}'

        with patch.object(dtkmod.urllib.request, "urlopen", return_value=Response()) as opened:
            self.assertEqual(dtkmod.state(), {"ok": True})
            request = opened.call_args.args[0]
            self.assertEqual(request.get_header("Authorization"), "Bearer " + "c" * 64)


if __name__ == "__main__":
    unittest.main()
