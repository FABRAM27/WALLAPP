"""Checks for the isolated GitHub Pages artifact. Run with python3 tests/pages_build.py."""

from base64 import b64encode
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from build_pages import APP, ROOT, WEB, build_pages


class PagesBuild(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.output = self.root / "pages"
        for folder, names in (("app", APP), ("web", (*WEB, "VERSION"))):
            (self.root / folder).mkdir()
            for name in names:
                shutil.copyfile(ROOT / folder / name, self.root / folder / name)

    def stage(self):
        build_pages(self.root, self.output, "a" * 40)

    @patch.dict(os.environ, SOURCE_DATE_EPOCH="1704067200")
    def test_only_application_assets_with_release_and_digests(self):
        for filename in ("app/backup.json", "web/.env", "app/debug.js", "web/accounts.csv"):
            (self.root / filename).write_text("excluded")
        self.stage()
        files = {path.name: path.read_bytes() for path in self.output.iterdir()}
        self.assertEqual(set(files), set(APP + WEB))
        html = files["index.html"].decode()
        self.assertIn("Content-Security-Policy", html)
        self.assertIn("form-action 'none'", html)
        self.assertIn('rel="manifest"', html)
        for name in ("ui.js", "release.js", "style.css", "release.css"):
            digest = b64encode(sha256(files[name]).digest()).decode()
            key = sha256(files[name]).hexdigest() if name == "release.js" else "a" * 40
            self.assertIn(f'"{name}?build={key}" integrity="sha256-{digest}"', html)
        self.assertIn(b"./model.js?build=" + b"a" * 40, files["ui.js"])
        self.assertIn(b"a" * 40, files["release.js"])
        self.assertIn(b"2024-01-01T00:00:00Z", files["release.js"])
        worker = files.pop("sw.js").decode()
        self.assertNotIn("__WALLAPP_", worker)
        hashes = {name: sha256(data).hexdigest() for name, data in files.items()}
        template = (self.root / "web/sw.js").read_text()
        with_assets = template.replace("__WALLAPP_ASSETS__", json.dumps(hashes, sort_keys=True))
        cache_id = sha256(with_assets.encode()).hexdigest()
        self.assertEqual(worker, with_assets.replace("__WALLAPP_CACHE_ID__", json.dumps(cache_id)))

    def test_refuse_existing_directory(self):
        self.output.mkdir()
        (self.output / "backup.json").touch()
        with self.assertRaises(FileExistsError):
            self.stage()
        self.assertEqual(list(self.output.iterdir()), [self.output / "backup.json"])

    def test_refuse_symlink_instead_of_asset(self):
        icon = self.root / "app/icon.svg"
        icon.rename(self.root / "private")
        icon.symlink_to(self.root / "private")
        with self.assertRaisesRegex(ValueError, "regular asset"):
            self.stage()
        self.assertFalse(self.output.exists())

    def test_refuse_root_relative_import(self):
        path = self.root / "app/ui.js"
        path.write_text(path.read_text().replace("./model.js", "/model.js"))
        with self.assertRaisesRegex(ValueError, "Invalid module path"):
            self.stage()
        self.assertFalse(self.output.exists())

    def test_refuse_remote_resource(self):
        path = self.root / "app/index.html"
        path.write_text(path.read_text().replace("icon.svg", "https://example.org/icon.svg"))
        with self.assertRaisesRegex(ValueError, "Invalid resource path"):
            self.stage()
        self.assertFalse(self.output.exists())


if __name__ == "__main__":
    unittest.main()
