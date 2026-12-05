"""Build an unsigned APK using the checked-in native libraries and Android SDK."""
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from xml.sax.saxutils import escape
from zipfile import ZIP_STORED, ZipFile

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "app/src/main"
LIBS = ROOT / "libs"


def run(*args):
    subprocess.run([str(arg) for arg in args], cwd=ROOT, check=True)


def variant_link_args(args):
    """aapt2 link options for a renamed build; empty for the default build."""
    extra = []
    if args.application_id:
        extra += ["--rename-manifest-package", args.application_id]
    if args.version_name:
        extra += ["--version-name", args.version_name, "--replace-version"]
    return extra


def label_overlay(suffixes):
    """Map each res/values* folder that defines app_name to its suffixed label.

    suffixes holds "TEXT" (every folder) or "QUALIFIER=TEXT" (values-QUALIFIER,
    or "default" for values); a qualified suffix wins over the unqualified one.
    """
    if not suffixes:
        return {}
    general, specific = None, {}
    for item in suffixes:
        qualifier, sep, text = item.partition("=")
        if sep and re.fullmatch(r"[A-Za-z0-9+_-]+", qualifier):
            specific[qualifier] = text
        else:
            general = item
    labels = {}
    for folder in sorted((SRC / "res").glob("values*")):
        strings = folder / "strings.xml"  # values-night and values-v27 hold only styles and colours
        name = strings.is_file() and re.search(r'<string name="app_name">([^<]*)</string>', strings.read_text("utf-8"))
        if not name:
            continue
        qualifier = folder.name[len("values-"):] if folder.name != "values" else "default"
        suffix = specific.get(qualifier, general)
        if suffix is not None:
            labels[folder.name] = name.group(1) + suffix
    return labels


def android_string(text):
    """Escape text for a <string> resource."""
    return escape(text.replace("\\", "\\\\").replace("'", "\\'").replace('"', '\\"'))


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    sdk = Path(os.getenv("ANDROID_HOME") or os.getenv("ANDROID_SDK_ROOT") or ".")
    parser.add_argument("--build-tools", type=Path, default=sdk / "build-tools/36.0.0")
    parser.add_argument("--android-jar", type=Path, default=sdk / "platforms/android-36/android.jar")
    parser.add_argument("--d8-jar", type=Path)
    variant = parser.add_argument_group("variant", "Package the same sources as a separate app (e.g. a test build).")
    variant.add_argument("--application-id", help="installed package name, e.g. cn.wificlear.app.test; "
                         "the Java package, R and the JNI symbols stay cn.wificlear.app")
    variant.add_argument("--version-name", help="replaces the manifest's versionName (versionCode is kept)")
    variant.add_argument("--label-suffix", action="append", metavar="[QUALIFIER=]TEXT",
                         help="appended to the launcher label; repeat with QUALIFIER=TEXT for one res/values-QUALIFIER "
                         "folder (default= for res/values)")
    variant.add_argument("--output-name", default="WiFi-Clear-unsigned.apk", help="file name inside output/")
    return parser, parser.parse_args(argv)


def main():
    parser, args = parse_args()
    bt = args.build_tools.resolve()
    android = args.android_jar.resolve()
    suffix = ".exe" if os.name == "nt" else ""
    javac = shutil.which("javac")
    if not javac or not android.is_file():
        parser.error("Install a JDK and Android SDK platform 36, then set ANDROID_HOME.")
    java = Path(javac).with_name("java" + suffix)
    run("node", "build_compat.cjs")
    output = ROOT / "output"
    output.mkdir(exist_ok=True)
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        generated, classes, dex = [work / name for name in ("generated", "classes", "dex")]
        for folder in (generated, classes, dex):
            folder.mkdir()
        with ZipFile(LIBS / "arcore-1.53.0.aar") as dep:
            arcore = work / "arcore.jar"
            arcore.write_bytes(dep.read("classes.jar"))
            for name in dep.namelist():
                if name.startswith("res/"):
                    dep.extract(name, work)
            aapt = bt / ("aapt2" + suffix)
            run(aapt, "compile", "--dir", SRC / "res", "-o", work / "app.zip")
            run(aapt, "compile", "--dir", work / "res", "-o", work / "ar.zip")
            overlay = []
            for folder, label in label_overlay(args.label_suffix).items():
                values = work / "label/res" / folder
                values.mkdir(parents=True)
                (values / "strings.xml").write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
                    f'    <string name="app_name">{android_string(label)}</string>\n</resources>\n', "utf-8")
            if (work / "label/res").is_dir():
                run(aapt, "compile", "--dir", work / "label/res", "-o", work / "label.zip")
                overlay = ["-R", work / "label.zip"]
            base = work / "base.apk"
            run(aapt, "link", "-o", base, "-I", android, "--manifest", SRC / "AndroidManifest.xml",
                "--auto-add-overlay", "--min-sdk-version", "26", "--target-sdk-version", "35",
                "-A", SRC / "compatAssets", "--java", generated, "--extra-packages", "com.google.ar.core",
                *variant_link_args(args), work / "app.zip", work / "ar.zip", *overlay)
            jsch = LIBS / "jsch-2.28.7-android.jar"
            run(javac, "-encoding", "UTF-8", "-source", "8", "-target", "8", "-Xlint:-options",
                "-classpath", os.pathsep.join(map(str, [android, arcore, jsch])), "-d", classes,
                *(SRC / "java").rglob("*.java"), *generated.rglob("*.java"))
            run(java, "-cp", args.d8_jar or bt / "lib/d8.jar", "com.android.tools.r8.D8",
                "--min-api", "26", "--lib", android, "--output", dex,
                *classes.rglob("*.class"), arcore, jsch)
            with ZipFile(base, "a") as apk:
                for f in dex.glob("*.dex"):
                    apk.write(f, f.name)
                for f in (SRC / "jniLibs").rglob("*.so"):
                    apk.write(f, "lib/" + f.relative_to(SRC / "jniLibs").as_posix(), ZIP_STORED)
                for name in dep.namelist():
                    if name.startswith("jni/") and name.endswith(".so") and "/x86/" not in name:
                        apk.writestr("lib/" + name[4:], dep.read(name), ZIP_STORED)
        result = output / args.output_name
        # Uncompressed native libraries start on 16 KB page boundaries (Android 15+ devices with 16 KB pages, and
        # Play's requirement); the check fails the build if any entry is off. apksigner keeps this alignment.
        run(bt / ("zipalign" + suffix), "-f", "-P", "16", "4", base, result)
        run(bt / ("zipalign" + suffix), "-c", "-P", "16", "-v", "4", result)
        print(result)


if __name__ == "__main__":
    main()
