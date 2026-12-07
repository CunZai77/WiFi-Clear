#!/usr/bin/env python3
"""Cross-build the portable Windows x64 preview with LLVM-MinGW (UCRT)."""

import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

WEBVIEW_SDK_SHA256 = "1c0dacac84b70109b3fd42f90c53a0ba942abc3a87590d7a4e0ccd86e4a06cf4"
ASSET_TYPES = {
    ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8", ".woff2": "font/woff2", ".svg": "image/svg+xml",
    ".png": "image/png", ".webp": "image/webp", ".tsv": "text/plain; charset=utf-8",
}


def run(*command, cwd=None, env=None):
    subprocess.run(command, cwd=cwd, env=env, check=True)


def write_digest(path):
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    Path(str(path) + ".sha256").write_text(f"{digest}  {path.name}\n", encoding="ascii")
    print(f"{digest}  {path}")


def copy_icon(icon, destination):
    data = icon.read_bytes()
    if len(data) < 6:
        raise ValueError("The Windows icon is not an ICO file")
    reserved, kind, count = struct.unpack_from("<HHH", data)
    table_end = 6 + count * 16
    if reserved or kind != 1 or not count or table_end > len(data):
        raise ValueError("Invalid Windows icon directory")
    sizes = set()
    for width, height, _, _, _, bits, size, offset in struct.iter_unpack("<BBBBHHII", data[6:table_end]):
        if width != height or bits != 32 or not size or offset < table_end or offset + size > len(data):
            raise ValueError("Windows icon frames must be square 32-bit images")
        sizes.add(width or 256)
    if not {16, 20, 24, 32, 48, 256} <= sizes:
        raise ValueError("Windows icon must contain 16, 20, 24, 32, 48 and 256 px frames")
    destination.write_bytes(data)


def archive_file(archive, path, name):
    # Fixed metadata makes the archive independent of checkout and build times.
    entry = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    entry.create_system = 3
    entry.external_attr = 0o100644 << 16
    archive.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)


def verify_executable(binary):
    image = binary.read_bytes()
    pe_offset, = struct.unpack_from("<I", image, 0x3C)
    header = image[pe_offset:]
    if header[:6] != b"PE\0\0\x64\x86" or struct.unpack_from("<H", header, 24)[0] != 0x20B:
        raise ValueError("Expected a Windows x64 PE32+ executable")
    subsystem, flags = struct.unpack_from("<HH", header, 24 + 68)
    if subsystem != 2 or flags & 0xC160 != 0xC160:
        raise ValueError(f"Expected Windows GUI with ASLR, high-entropy VA, DEP, CFG and terminal-server awareness, got {flags:#06x}")
    if struct.unpack_from("<HH", header, 24 + 48) != (6, 0):
        raise ValueError("The Windows loader compatibility baseline requires PE subsystem version 6.0")
    image_base, = struct.unpack_from("<Q", header, 24 + 24)
    sections, = struct.unpack_from("<H", header, 6)
    optional_size, = struct.unpack_from("<H", header, 20)

    def read_rva(rva, size):
        for index in range(sections):
            offset = 24 + optional_size + index * 40
            address, raw_size, raw_offset = struct.unpack_from("<III", header, offset + 12)
            if address <= rva and rva + size <= address + raw_size:
                start = raw_offset + rva - address
                if start + size <= len(image):
                    return image[start:start + size]
        raise ValueError(f"PE directory is not backed by a section at RVA {rva:#x}")

    def directory(index):
        return struct.unpack_from("<II", header, 24 + 112 + index * 8)

    relocations = read_rva(*directory(5))
    cursor = 0
    has_dir64 = False
    while cursor < len(relocations):
        page, block_size = struct.unpack_from("<II", relocations, cursor)
        if page % 4096 or block_size < 8 or block_size % 2 or cursor + block_size > len(relocations):
            raise ValueError("Invalid PE base relocation block")
        records = relocations[cursor + 8:cursor + block_size]
        has_dir64 |= any(kind >> 12 == 10 for kind, in struct.iter_unpack("<H", records))
        cursor += block_size
    if not has_dir64:
        raise ValueError("PE image has no x64 relocations for ASLR")
    config = read_rva(*directory(10))
    if len(config) < 148:
        raise ValueError("PE image has no CFG load configuration")
    check, dispatch, function_table, function_count, guard_flags = struct.unpack_from("<QQQQI", config, 112)
    if not check or not dispatch or not function_count or guard_flags & 0x500 != 0x500:
        raise ValueError("CFG instrumentation or the valid-target table is missing from the load configuration")
    entry_size = 4 + (guard_flags >> 28)
    table = read_rva(function_table - image_base, function_count * entry_size)
    for index in range(function_count):
        target, = struct.unpack_from("<I", table, index * entry_size)
        read_rva(target, 1)


def prepare_webview(args, source, work):
    if not args.webview_sdk:
        return ()
    sdk = args.webview_sdk.resolve()
    if hashlib.sha256(sdk.read_bytes()).hexdigest() != WEBVIEW_SDK_SHA256:
        raise ValueError("Use the pinned Microsoft.Web.WebView2 1.0.4370.26 NuGet SDK")
    with ZipFile(sdk) as package:
        for name in ("build/native/include/WebView2.h", "build/native/x64/WebView2Loader.dll", "LICENSE.txt"):
            (work / Path(name).name).write_bytes(package.read(name))
    # The SDK uses the Windows SDK casing, while LLVM-MinGW supplies eventtoken.h.
    (work / "EventToken.h").write_text("#include <eventtoken.h>\n", encoding="ascii")
    # LLVM-MinGW's __uuidof uses template specializations. Generate these from
    # the official MIDL attributes so the interface IDs stay tied to the SDK.
    midl = (work / "WebView2.h").read_text(encoding="utf-8-sig")
    iids = re.findall(r'MIDL_INTERFACE\("([0-9a-fA-F-]{36})"\)\s+(\w+)\s*:', midl)
    if len(iids) < 100:
        raise ValueError("Could not read WebView2 interface IDs from the SDK")
    with (work / "webview_uuids.inc").open("w", encoding="ascii") as output:
        for guid, interface in iids:
            major, minor, revision, clock, tail = guid.split("-")
            low = clock + tail
            bytes_ = ", ".join("0x" + low[i:i + 2] for i in range(0, len(low), 2))
            output.write(f"__CRT_UUID_DECL({interface}, 0x{major}, 0x{minor}, 0x{revision}, {bytes_})\n")
    app = (source / "tests" / "web_fixture" if args.webview_fixture else args.ui_assets).resolve()
    if not (app / "index.html").is_file():
        raise ValueError("The WebView bundle must contain index.html")
    rows = []
    with (work / "app.rc").open("a", encoding="utf-8") as resource:
        for file in sorted(app.rglob("*")):
            relative = file.relative_to(app).as_posix()
            if (file.suffix not in ASSET_TYPES or not file.is_file() or
                (file.suffix == ".html" and relative != "index.html") or file.name == "mock-bridge.js"):
                continue
            if (not re.fullmatch(r"[A-Za-z0-9_./-]{1,160}", relative) or ".." in relative or
                file.resolve() != file or file.stat().st_size > 8 * 1024 * 1024):
                raise ValueError(f"Unsupported WebView asset path or size: {relative}")
            rid = 1000 + len(rows)
            if rid >= 1256:
                raise ValueError("Too many WebView assets")
            name = f"web-{rid}.bin"
            shutil.copyfile(file, work / name)
            resource.write(f'\n{rid} RCDATA "{name}"\n')
            rows.append(f'    {{L"{relative}", L"{ASSET_TYPES[file.suffix]}", {rid}}},')
    if not rows:
        raise ValueError("No WebView assets found")
    (work / "web_assets.inc").write_text(
        f"constexpr bool fixture_build = {str(args.webview_fixture).lower()};\n"
        "constexpr Asset web_assets[] = {\n" + "\n".join(rows) + "\n};\n", encoding="ascii")
    return ("-DWIFI_WEBVIEW2", "-isystem", work, source / "webview_host.cpp",
            source / "bridge_backend.cpp", source / "bridge_protocol.cpp", source / "network_http.cpp", source / "discovery.cpp",
            "-lole32", "-lshlwapi", "-luuid", "-lwinhttp")


def build(args):
    source = Path(__file__).resolve().parent
    root = source.parent
    output = args.output.resolve() if args.output else root / "output" / "windows" / "parity-dev"
    output.mkdir(parents=True, exist_ok=True)
    exe = output / "WiFi-Clear.exe"
    name = "acceptance" if args.acceptance else "webview-fixture" if args.webview_fixture else "webview-dev" if args.ui_assets else "parity-dev"
    version_source = (source / "version.h").read_text(encoding="ascii")
    version = re.search(r'^#define WIFI_CLEAR_VERSION "([0-9.]+)"$', version_source, re.M)[1]
    if ("#define WIFI_CLEAR_VERSION_TUPLE " + version.replace(".", ",") not in version_source or
        f'#define WIFI_CLEAR_VERSION_WIDE L"{version}"' not in version_source):
        raise ValueError("Windows version metadata is inconsistent")
    archive = output / f"WiFi-Clear-{version}-windows-{name}-x64.zip"

    with tempfile.TemporaryDirectory(prefix="wifi-clear-build-") as directory:
        work = Path(directory)
        for name in ("app.rc", "version.h"):
            shutil.copyfile(source / name, work / name)
        manifest = (source / "app.manifest").read_text(encoding="utf-8")
        (work / "app.manifest").write_text(manifest.replace("@WINDOWS_VERSION@", version), encoding="utf-8")
        webview = prepare_webview(args, source, work)
        shutil.copyfile(root / "app/src/main/assets/oui.tsv", work / "oui.tsv")
        icon = args.icon or source / "ui" / "icon" / "wifi-clear.ico"
        copy_icon(icon, work / "wifi-clear.ico")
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
        run(args.cxx, "-x", "c", "-std=c11", "-O2", "-fstack-protector-strong", "-mguard=cf",
            "-DCJSON_NESTING_LIMIT=32", "-Wno-implicit-const-int-float-conversion",
            "-c", root / "libs/iperf/src/cjson.c",
            "-o", work / "cjson.o", cwd=work, env=env)
        run(args.cxx, "-std=c++17", "-O2", "-fstack-protector-strong", "-mguard=cf", "-Wall", "-Wextra", "-Wpedantic", "-Werror",
            "-municode", "-mwindows", "-static", "-DUNICODE", "-D_UNICODE", "-DNOMINMAX",
            "-D_WIN32_WINNT=0x0A00", "-Wl,--no-insert-timestamp,--dynamicbase,--high-entropy-va,--nxcompat,--tsaware,--guard-cf",
            "-o", work / exe.name,
            source / "main.cpp", source / "wlan.cpp", source / "diagnostics.cpp", source / "benchmark.cpp", source / "tools_panel.cpp",
            *webview, work / "app.o", work / "cjson.o", "-lws2_32", "-liphlpapi", "-ldnsapi",
            "-lcomctl32", "-lcomdlg32", "-ladvapi32", "-lgdi32", "-lshell32", "-lbcrypt", cwd=work, env=env)
        verify_executable(work / exe.name)
        shutil.copyfile(work / exe.name, exe)
        if webview:
            shutil.copyfile(work / "WebView2Loader.dll", output / "WebView2Loader.dll")
            shutil.copyfile(work / "LICENSE.txt", output / "WebView2-SDK-LICENSE.txt")
        if args.tests:
            test_output = output / "tests"
            test_output.mkdir(exist_ok=True)
            common = ("-std=c++17", "-static", "-DUNICODE", "-D_UNICODE", "-DNOMINMAX", "-D_WIN32_WINNT=0x0A00")
            for name in ("model_test", "smoke", "iperf_fixture", "diagnostics_test", "bridge_test"):
                if name == "bridge_test":
                    run(args.cxx, *common, source / "tests/bridge_test.cpp", source / "bridge_protocol.cpp",
                        work / "cjson.o", "-o", test_output / "bridge_test.exe", cwd=work, env=env)
                    continue
                flags = () if name == "model_test" else ("-municode",)
                extra = ("-lshell32", "-lgdi32") if name == "smoke" else ()
                if name == "diagnostics_test":
                    extra = ("-DWIFI_TEST_BENCHMARK", source / "wlan.cpp", source / "diagnostics.cpp",
                    source / "benchmark.cpp", source / "network_http.cpp", source / "discovery.cpp", work / "cjson.o",
                    "-lws2_32", "-liphlpapi", "-ldnsapi", "-lwinhttp")
                target = "iperf3" if name == "iperf_fixture" else name
                run(args.cxx, *common, *flags, source / f"tests/{name}.cpp", *extra,
                    "-o", test_output / f"{target}.exe", cwd=work, env=env)

    with ZipFile(archive, "w", ZIP_DEFLATED, compresslevel=9) as package:
        for file in (exe, source / "README.md", source / "PARITY.md", source / "WEBVIEW.md", source / "INTEGRATION.md",
                     root / "LICENSE.md", root / "NOTICE.md"):
            archive_file(package, file, file.name)
        archive_file(package, root / "libs/iperf/LICENSE", "licenses/iperf-LICENSE.txt")
        archive_file(package, root / "third_party/wireshark/README.md", "licenses/oui-README.md")
        if args.webview_sdk:
            archive_file(package, output / "WebView2Loader.dll", "WebView2Loader.dll")
            archive_file(package, output / "WebView2-SDK-LICENSE.txt", "licenses/WebView2-SDK-LICENSE.txt")
            archive_file(package, root / "app/src/main/assets/THIRD_PARTY_NOTICE.txt", "THIRD_PARTY_NOTICE.txt")
    write_digest(exe)
    write_digest(archive)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cxx", default="x86_64-w64-mingw32-clang++")
    parser.add_argument("--windres", default="x86_64-w64-mingw32-windres")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--tests", action="store_true", help="Build separate Windows regression binaries")
    parser.add_argument("--icon", type=Path, help="Use an explicit multi-size Windows ICO for this build")
    parser.add_argument("--acceptance", action="store_true", help="Name a private candidate ZIP and require a multi-size ICO")
    parser.add_argument("--webview-sdk", type=Path, help="Pinned Microsoft.Web.WebView2 1.0.4370.26 .nupkg")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--webview-fixture", action="store_true", help="Embed the local WebView host regression fixture")
    group.add_argument("--ui-assets", type=Path, help="Embed generated Windows app assets")
    args = parser.parse_args()
    if bool(args.webview_sdk) != bool(args.webview_fixture or args.ui_assets):
        parser.error("--webview-sdk requires either --webview-fixture or --ui-assets")
    if args.webview_sdk and not args.output:
        parser.error("Use --output to keep WebView development builds separate")
    if args.acceptance and not args.ui_assets:
        parser.error("--acceptance requires generated production --ui-assets")
    build(args)
