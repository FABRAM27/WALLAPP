"""Stage the offline Web edition into a fresh Pages artifact directory."""

import argparse
from base64 import b64encode
from datetime import datetime, timezone
from hashlib import sha256
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
# Publish only reviewed application files. Never copy whole directories, backups or archives.
APP = (
    "index.html", "icon.svg", "style.css", "ui.js", "calendar.js", "loans.js",
    "management.js", "model.js", "occupations.js", "occupations-ui.js", "protection.js",
    "protection-ui.js", "reporting.js", "reporting-ui.js", "schema.js", "store.js",
)
WEB = ("manifest.webmanifest", "icon-192.png", "icon-512.png", "release.css", "release.js", "sw.js")

# Match the app's static imports/re-exports, including multiline destructuring.
MODULE_PATH = re.compile(r"""^\s*(?:import|export)\s*(?:[\w$*{},\s]+\bfrom\s*)?["']([^"']+)["']""", re.M)
POLICY = (
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self'; manifest-src 'self'; worker-src 'self'; connect-src 'self'; "
    "base-uri 'none'; form-action 'none'"
)


def read_asset(directory, name):
    path = directory / name
    if directory.is_symlink() or path.is_symlink() or not path.is_file():
        raise ValueError(f"Expected a regular asset at {path}")
    return path.read_bytes()


def replace_once(text, marker, value):
    if text.count(marker) != 1:
        raise ValueError(f"Expected exactly one {marker} in template")
    return text.replace(marker, value)


def stamp_imports(name, source, query):
    def stamp(match):
        path = match[1]
        if not path.startswith("./") or not path.endswith(".js") or path[2:] not in APP + WEB:
            raise ValueError(f"Invalid module path in {name}: {path}")
        return match[0].replace(path, path + query)

    return MODULE_PATH.sub(stamp, source)


def web_index(files, query, release_query):
    html = files["index.html"].decode()
    charset = '<meta charset="utf-8">'
    html = replace_once(html, charset, charset +
                        f'<meta http-equiv="Content-Security-Policy" content="{POLICY}">' +
                        '<meta name="referrer" content="no-referrer">')
    html = replace_once(html, "</head>",
                        '<link rel="manifest" href="manifest.webmanifest">'
                        '<link rel="stylesheet" href="release.css">'
                        '<script type="module" src="release.js"></script></head>')
    # Keep the first network load tied to one revision before a worker controls the page.
    for asset in ("ui.js", "release.js", "style.css", "release.css"):
        attr = "src" if asset.endswith(".js") else "href"
        digest = b64encode(sha256(files[asset]).digest()).decode()
        suffix = release_query if asset == "release.js" else query
        html = replace_once(html, f'{attr}="{asset}"',
                            f'{attr}="{asset}{suffix}" integrity="sha256-{digest}"')
    return replace_once(html, "Opening your local ledger…",
                        "Opening your local ledger… If this message stays here, "
                        "reconnect and reload. Keep your browser data intact.")


class LocalLinks(HTMLParser):
    def __init__(self, files):
        super().__init__()
        self.files = files

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ("href", "src") and value not in self.files and not (
                key == "href" and tag == "a" and value and value.startswith("#")
            ):
                raise ValueError(f"Invalid resource path in index.html: {value}")


def validate(files, query, release_query):
    urls = set(files) | {name + query for name in files if name.endswith((".js", ".css"))}
    urls.add("release.js" + release_query)
    LocalLinks(urls).feed(files["index.html"].decode())
    manifest = json.loads(files["manifest.webmanifest"])
    if manifest["start_url"] != "./" or manifest["scope"] != "./":
        raise ValueError("Manifest must start in and be scoped to the project directory")
    icons = {icon["src"]: icon["sizes"] for icon in manifest["icons"]}
    if not icons.keys() <= files.keys():
        raise ValueError("Manifest icons must be local application assets")
    for size in (192, 512):
        name = f"icon-{size}.png"
        png = files[name]
        if (icons.get(name) != f"{size}x{size}" or not png.startswith(b"\x89PNG\r\n\x1a\n")
                or png[16:24] != size.to_bytes(4, "big") * 2):
            raise ValueError(f"Missing or incorrect manifest icon: {name}")
    for name, data in files.items():
        if not data:
            raise ValueError(f"Empty file: {name}")
        if name.endswith(".js"):
            mode = "commonjs" if name == "sw.js" else "module"
            try:
                subprocess.run(["node", "--check", f"--input-type={mode}"], input=data, check=True)
            except subprocess.CalledProcessError as exc:
                raise ValueError(f"JavaScript validation failed for {name}") from exc


def build_pages(root, output, build):
    if not re.fullmatch("[a-f0-9]{40}", build):
        raise ValueError("Expected a full lowercase Git commit SHA")
    version = read_asset(root / "web", "VERSION").decode().strip()
    if not re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", version):
        raise ValueError("Expected a major.minor.patch version in web/VERSION")
    epoch = os.environ.get("SOURCE_DATE_EPOCH")
    now = datetime.fromtimestamp(int(epoch), timezone.utc) if epoch else datetime.now(timezone.utc)
    release = {"version": version, "build": build, "date": now.strftime("%Y-%m-%dT%H:%M:%SZ")}

    files = {name: read_asset(root / "app", name) for name in APP}
    files.update({name: read_asset(root / "web", name) for name in WEB})
    files["release.js"] = replace_once(files["release.js"].decode(), "__WALLAPP_RELEASE__",
                                       json.dumps(release)).encode()
    worker = files.pop("sw.js").decode()
    query = f"?build={build}"
    for name, data in files.items():
        if name.endswith(".js"):
            files[name] = stamp_imports(name, data.decode(), query).encode()
    # A rerun of the same commit has a different deployment timestamp and SRI digest.
    release_query = "?build=" + sha256(files["release.js"]).hexdigest()
    files["index.html"] = web_index(files, query, release_query).encode()
    hashes = {name: sha256(data).hexdigest() for name, data in files.items()}
    worker = replace_once(worker, "__WALLAPP_ASSETS__", json.dumps(hashes, sort_keys=True))
    cache_id = sha256(worker.encode()).hexdigest()
    files["sw.js"] = replace_once(worker, "__WALLAPP_CACHE_ID__", json.dumps(cache_id)).encode()
    validate(files, query, release_query)

    # A previous deployment or an unrelated local file must never join the artifact.
    output.mkdir(parents=True, exist_ok=False)
    for name, data in files.items():
        (output / name).write_bytes(data)
    print(f"Staged Wallapp {version} ({build}) at {release['date']}: {len(files)} files in {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path, help="New directory for the Pages artifact")
    parser.add_argument("--build", help="Full commit SHA (defaults to HEAD)")
    args = parser.parse_args()
    sha = args.build or subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    build_pages(ROOT, args.output, sha)
