#!/usr/bin/env python3
"""Cross-build the portable Windows x64 preview with LLVM-MinGW (UCRT)."""

import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile


def run(*command, cwd=None, env=None):
    subprocess.run(command, cwd=cwd, env=env, check=True)


def write_digest(path):
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    Path(str(path) + ".sha256").write_text(f"{digest}  {path.name}\n", encoding="ascii")
    print(f"{digest}  {path}")


def build(args):
    source = Path(__file__).resolve().parent
    root = source.parent
    output = args.output.resolve() if args.output else root / "output" / "windows" / "parity-dev"
    output.mkdir(parents=True, exist_ok=True)
    exe = output / "WiFi-Clear.exe"
    archive = output / "WiFi-Clear-1.2.0-windows-parity-dev-x64.zip"

    with tempfile.TemporaryDirectory(prefix="wifi-clear-build-") as directory:
        work = Path(directory)
        for name in ("app.rc", "app.manifest"):
            shutil.copyfile(source / name, work / name)
        shutil.copyfile(root / "app/src/main/assets/oui.tsv", work / "oui.tsv")
        run(args.magick, "-background", "none", root / "docs" / "wifi-clear-icon.svg",
            "-define", "icon:auto-resize=128,64,48,32,16", work / "wifi-clear.ico")
        env = dict(os.environ)
        for compiler in (args.cxx, args.windres):
            executable = shutil.which(compiler)
            if executable:
                env["PATH"] = str(Path(executable).resolve().parent) + os.pathsep + env.get("PATH", "")
        run(args.windres, "--codepage=65001", "--preprocessor", args.cxx,
            "--preprocessor-arg=-E", "--preprocessor-arg=-xc-header", "--preprocessor-arg=-DRC_INVOKED",
            "app.rc", "app.o", cwd=work, env=env)
        # Keep the linker's default PE subsystem version. Forcing 10.0 without
        # a suitable load-config security cookie caused 0xc000007b in Preview 1.
        run(args.cxx, "-x", "c", "-std=c11", "-O2", "-Wno-implicit-const-int-float-conversion", "-c", root / "libs/iperf/src/cjson.c",
            "-o", work / "cjson.o", cwd=work, env=env)
        run(args.cxx, "-std=c++17", "-O2", "-Wall", "-Wextra", "-Wpedantic", "-Werror",
            "-municode", "-mwindows", "-static", "-DUNICODE", "-D_UNICODE", "-DNOMINMAX",
            "-D_WIN32_WINNT=0x0A00", "-Wl,--no-insert-timestamp", "-o", work / exe.name,
            source / "main.cpp", source / "wlan.cpp", source / "diagnostics.cpp", source / "benchmark.cpp", source / "tools_panel.cpp",
            work / "app.o", work / "cjson.o", "-lws2_32", "-liphlpapi", "-ldnsapi",
            "-lcomctl32", "-lcomdlg32", "-ladvapi32", "-lgdi32", "-lshell32", cwd=work, env=env)
        shutil.copyfile(work / exe.name, exe)
        if args.tests:
            test_output = output / "tests"
            test_output.mkdir(exist_ok=True)
            common = ("-std=c++17", "-static", "-DUNICODE", "-D_UNICODE", "-DNOMINMAX", "-D_WIN32_WINNT=0x0A00")
            for name in ("model_test", "smoke", "iperf_fixture", "diagnostics_test"):
                flags = () if name == "model_test" else ("-municode",)
                extra = () if name != "diagnostics_test" else (source / "wlan.cpp", source / "diagnostics.cpp",
                    source / "benchmark.cpp", work / "cjson.o", "-lws2_32", "-liphlpapi", "-ldnsapi")
                target = "iperf3" if name == "iperf_fixture" else name
                run(args.cxx, *common, *flags, source / f"tests/{name}.cpp", *extra,
                    "-o", test_output / f"{target}.exe", cwd=work, env=env)

    with ZipFile(archive, "w", ZIP_DEFLATED, compresslevel=9) as package:
        for file in (exe, source / "README.md", source / "PARITY.md", root / "LICENSE.md", root / "NOTICE.md"):
            package.write(file, file.name)
        package.write(root / "libs/iperf/LICENSE", "licenses/iperf-LICENSE.txt")
        package.write(root / "third_party/wireshark/README.md", "licenses/oui-README.md")
    write_digest(exe)
    write_digest(archive)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cxx", default="x86_64-w64-mingw32-clang++")
    parser.add_argument("--windres", default="x86_64-w64-mingw32-windres")
    parser.add_argument("--magick", default="magick")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--tests", action="store_true", help="Build separate Windows regression binaries")
    build(parser.parse_args())
