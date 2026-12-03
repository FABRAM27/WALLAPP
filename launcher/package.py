"""Build the offline Windows ZIP with the local .NET Framework compiler or Mono."""

import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from time import localtime
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
MIME_TYPES = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
}
REQUIRED = {"icon.svg", "index.html", "style.css", "ui.js"}


def app_assets():
    assets = sorted((ROOT / "app").iterdir())
    for asset in assets:
        if (
            not asset.is_file()
            or asset.is_symlink()
            or asset.suffix not in MIME_TYPES
            or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", asset.name)
        ):
            raise ValueError(f"Unsupported application asset: {asset.name}")
    missing = REQUIRED - {asset.name for asset in assets}
    if missing:
        raise ValueError(f"Missing app files: {', '.join(sorted(missing))}")
    return assets


def compiler_path():
    if os.name == "nt":
        framework = Path(os.environ["WINDIR"]) / "Microsoft.NET" / "Framework"
        csc = framework / "v4.0.30319" / "csc.exe"
        if csc.is_file():
            return str(csc)
    compiler = shutil.which("mcs")
    if compiler:
        return compiler
    raise RuntimeError("Building needs the Windows .NET Framework compiler or Mono mcs.")


def build_launcher(compiler, assets, directory):
    manifest = directory / "AppAssets.cs"
    lines = [
        "using System.Collections.Generic;",
        "partial class StartWallapp {",
        "    static readonly Dictionary<string, string> Files = new Dictionary<string, string> {",
    ]
    for asset in assets:
        lines.append(f'        {{"{asset.name}", "{MIME_TYPES[asset.suffix]}"}},')
    lines.extend(["    };", "}"])
    manifest.write_text("\n".join(lines) + "\n", encoding="utf-8")
    exe = directory / "Start Wallapp.exe"
    # Both Mono and the Windows compiler accept slash-prefixed options. A
    # relative source path avoids confusion with an option on Unix.
    launcher = directory / "StartWallapp.cs"
    shutil.copyfile(ROOT / "launcher" / launcher.name, launcher)
    subprocess.run(
        [
            compiler, "/nologo", "/target:winexe", "/optimize+",
            "/reference:System.Windows.Forms.dll", "/reference:System.Drawing.dll",
            f"/out:{exe.name}", launcher.name, manifest.name,
        ],
        cwd=directory,
        check=True,
    )
    return exe


def make_package(output, compiler):
    assets = app_assets()
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="wallapp-package-", dir=output.parent) as temporary:
        directory = Path(temporary)
        exe = build_launcher(compiler, assets, directory)
        files = {f"app/{asset.name}": asset.read_bytes() for asset in assets}
        files[exe.name] = exe.read_bytes()
        files["README.md"] = (ROOT / "README.md").read_bytes()
        archive = directory / output.name
        modified = localtime()[:6]
        with ZipFile(archive, "w", compression=ZIP_DEFLATED) as zip_file:
            for name, content in files.items():
                entry = ZipInfo(name, modified)
                entry.create_system = 0
                entry.external_attr = 0x20
                zip_file.writestr(entry, content, compress_type=ZIP_DEFLATED)
        with ZipFile(archive) as zip_file:
            if set(zip_file.namelist()) != set(files) or any(
                zip_file.read(name) != content for name, content in files.items()
            ):
                raise ValueError("ZIP contents differ from the built package inputs.")
        archive.replace(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "downloads" / "Wallapp-Windows.zip")
    parser.add_argument("--compiler", help="Path to mcs or the .NET Framework csc.exe")
    args = parser.parse_args()
    compiler = shutil.which(args.compiler) if args.compiler else compiler_path()
    if not compiler:
        parser.error(f"Compiler not found: {args.compiler}")
    make_package(args.output.resolve(), str(Path(compiler).resolve()))
    print(args.output.resolve())


if __name__ == "__main__":
    main()
