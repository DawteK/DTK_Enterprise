import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
import partsindex


class ModInventoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.game_data = os.path.join(self.temp.name, "GameData")
        os.makedirs(self.game_data)

    def tearDown(self):
        self.temp.cleanup()

    def manifest(self, folder, filename, data):
        target = os.path.join(self.game_data, folder)
        os.makedirs(target, exist_ok=True)
        with open(os.path.join(target, filename), "w", encoding="utf-8") as stream:
            json.dump(data, stream)

    def test_only_version_manifests_identify_third_party_mods(self):
        os.makedirs(os.path.join(self.game_data, "Squad"))
        os.makedirs(os.path.join(self.game_data, "SquadExpansion"))
        os.makedirs(os.path.join(self.game_data, "ModuleManager"))
        os.makedirs(os.path.join(self.game_data, "FolderWithoutManifest"))
        self.manifest("ExampleMod", "ExampleMod.version", {
            "name": "Example Mod",
            "version": "2.4.1",
            "author": "DTK test",
        })
        result = partsindex.mod_inventory(self.game_data)
        self.assertEqual(result["official"], ["Contenu standard", "Extensions officielles"])
        self.assertEqual(result["identified"], ["Example Mod 2.4.1"])
        self.assertFalse(result["modulemanager_cache"])
        self.assertIn("manifestes .version", result["source"])

    def test_invalid_manifest_is_ignored(self):
        folder = os.path.join(self.game_data, "BrokenMod")
        os.makedirs(folder)
        with open(os.path.join(folder, "broken.version"), "w", encoding="utf-8") as stream:
            stream.write("{not valid json")
        result = partsindex.mod_inventory(self.game_data)
        self.assertEqual(result["identified"], [])


    def test_manifest_change_invalidates_index_even_with_cache(self):
        os.makedirs(os.path.join(self.game_data, "ModuleManager"))
        with open(os.path.join(self.game_data, "ModuleManager.ConfigCache"), "w", encoding="utf-8") as stream:
            stream.write("// unchanged cache")
        before = partsindex._manifest_signature(self.game_data, force=True)
        self.manifest("ExampleMod", "ExampleMod.version", {"name": "Example Mod", "version": "1.0"})
        after = partsindex._manifest_signature(self.game_data, force=True)
        self.assertNotEqual(before, after)
\n    def test_modulemanager_cache_is_reported_separately(self):
        os.makedirs(os.path.join(self.game_data, "ModuleManager"))
        with open(os.path.join(self.game_data, "ModuleManager.ConfigCache"), "w", encoding="utf-8") as stream:
            stream.write("// test cache")
        result = partsindex.mod_inventory(self.game_data)
        self.assertTrue(result["modulemanager_cache"])


if __name__ == "__main__":
    unittest.main()
