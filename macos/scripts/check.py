#!/usr/bin/env python3
"""Linux-side checks for the macOS shell. This does not compile the app."""

import os
import plistlib
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MACOS = ROOT / "macos"
ASSETS = ROOT / "app" / "src" / "main" / "assets"
MAIN = ROOT / "app" / "src" / "main" / "java" / "cn" / "wificlear" / "app" / "MainActivity.java"
SWIFT = MACOS / "WiFiClear"
PHRASE = "此设备不提供"
SYNC = ("isSystemDark", "systemLanguages")


def fail(text):
    print("FAIL", text)
    sys.exit(1)


def node_bin():
    env = os.environ.get("NODE")
    if env and Path(env).is_file():
        return env
    found = shutil.which("node")
    if found:
        return found
    home = Path.home()
    candidates = list(home.glob(".local/opt/node-*/bin/node"))
    candidates += list(home.glob(".orca/**/node"))
    for path in candidates:
        if path.is_file() and os.access(path, os.X_OK):
            return str(path)
    return None


def bridge_names():
    text = MAIN.read_text(encoding="utf-8")
    return re.findall(r"@JavascriptInterface\s+public\s+(?:[\w<>\[\]]+\s+)+(\w+)\s*\(", text)


def braces(text, label):
    count = 0
    for char in text:
        if char == "{":
            count += 1
        elif char == "}":
            count -= 1
            if count < 0:
                fail(f"{label} has an extra closing brace")
    if count != 0:
        fail(f"{label} braces are not balanced ({count})")


def oui_roundtrip():
    table = {}
    sample = None
    for line in (ASSETS / "oui.tsv").read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#") or "\t" not in line:
            continue
        name, rest = line.rsplit("\t", 1)
        prefixes = [item.upper() for item in rest.split() if item]
        if not prefixes:
            continue
        for prefix in prefixes:
            table[prefix] = name
        if sample is None and any(len(item) in (6, 7, 9) for item in prefixes):
            sample = (name, prefixes)
    if not sample:
        fail("oui.tsv has no data row")
    name, prefixes = sample
    longest = max(prefixes, key=len)
    if table.get(longest) != name:
        fail("OUI longest-prefix table did not keep the sample row")
    print(f"oui sample {longest} -> {name}")


def referenced_assets():
    html = (ASSETS / "index.html").read_text(encoding="utf-8")
    refs = re.findall(r'(?:src|href)="([^"]+)"', html)
    for ref in refs:
        path = ref.split("?", 1)[0].split("#", 1)[0]
        if not path or path.startswith(("data:", "http:", "https:", "mailto:")):
            continue
        file = ASSETS / path
        if not file.is_file():
            fail(f"index.html references missing file {path}")
    needle = 'app.js?v=1.2.0" defer></script>'
    if needle not in html:
        fail("index.html has no app.js injection point")
    print(f"page references {len(refs)} local files")


def main():
    names = bridge_names()
    if len(names) < 20:
        fail("could not read the Android bridge")
    dispatch = (SWIFT / "BridgeDispatch.swift").read_text(encoding="utf-8")
    for name in names:
        if name in SYNC:
            if name not in dispatch:
                fail(f"bridge script missing {name}")
        elif f'case "{name}"' not in (SWIFT / "WebController.swift").read_text(encoding="utf-8"):
            fail(f"missing case for {name}")
    print(f"bridge methods {len(names)}")

    phrase_files = [
        SWIFT / "Phrase.swift",
        MACOS / "web" / "gap-note.js",
        MACOS / "README.md",
        MACOS / "COVERAGE.md",
    ]
    for path in phrase_files:
        if PHRASE not in path.read_text(encoding="utf-8"):
            fail(f"{path.name} missing {PHRASE}")

    readme = (MACOS / "README.md").read_text(encoding="utf-8")
    for word in ("Xcode 16", "Personal Team", "WiFiClear.xcodeproj", "macos/app", "未在 Mac 上编译"):
        if word not in readme:
            fail(f"README missing {word}")
    if "个人" not in readme:
        fail("README missing 个人")

    project = (MACOS / "WiFiClear.xcodeproj" / "project.pbxproj").read_text(encoding="utf-8")
    for word in (
        "PBXFileSystemSynchronizedRootGroup",
        "copy-assets.sh",
        "cn.wificlear.app.macos",
        "MACOSX_DEPLOYMENT_TARGET = 13.0",
        "SDKROOT = macosx",
        "objectVersion = 77",
    ):
        if word not in project:
            fail(f"project missing {word}")
    for banned in ("IPHONEOS", "SUPPORTS_MACCATALYST", "DEVELOPMENT_TEAM"):
        if banned in project:
            fail(f"project contains {banned}")
    braces(project, "project.pbxproj")

    swift_text = "\n".join(path.read_text(encoding="utf-8") for path in SWIFT.glob("*.swift"))
    for banned in ("band6GHz", "mode11ax", "SUPPORTS_MACCATALYST", "IPHONEOS"):
        if banned in swift_text:
            fail(f"Swift contains {banned}")
    for path in SWIFT.glob("*.swift"):
        braces(path.read_text(encoding="utf-8"), path.name)

    with (MACOS / "Support" / "Info.plist").open("rb") as handle:
        info = plistlib.load(handle)
    for key in ("NSLocationUsageDescription", "NSLocationWhenInUseUsageDescription", "CFBundleDisplayName"):
        if key not in info:
            fail(f"Info.plist missing {key}")
    with (MACOS / "Support" / "WiFiClear.entitlements").open("rb") as handle:
        entitlements = plistlib.load(handle)
    if "com.apple.security.app-sandbox" in entitlements:
        fail("entitlements enable App Sandbox")

    copy = (MACOS / "scripts" / "copy-assets.sh").read_text(encoding="utf-8")
    if "app/src/main/assets" not in copy:
        fail("copy script does not point at the Android assets")
    subprocess.run(["sh", "-n", str(MACOS / "scripts" / "copy-assets.sh")], check=True)

    scheme = (MACOS / "WiFiClear.xcodeproj" / "xcshareddata" / "xcschemes" / "WiFiClear.xcscheme").read_text(encoding="utf-8")
    if "E10000000000000000000002" not in scheme or "WiFiClear.app" not in scheme:
        fail("shared scheme does not launch WiFiClear")

    referenced_assets()
    oui_roundtrip()

    binary = node_bin()
    if not binary:
        fail("node is not available for syntax checks")
    scripts = [MACOS / "web" / "gap-note.js"]
    scripts += sorted(ASSETS.rglob("*.js"))
    for path in scripts:
        subprocess.run([binary, "--check", str(path)], check=True)
    print(f"node --check {len(scripts)} scripts via {binary}")

    xcode = shutil.which("xcodebuild")
    swiftc = shutil.which("swiftc")
    print("xcodebuild", xcode or "absent")
    print("swiftc", swiftc or "absent")
    print("未在 Mac 上编译")
    print("ok")


if __name__ == "__main__":
    main()
