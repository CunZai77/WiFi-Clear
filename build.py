"""Build an unsigned APK using the checked-in native libraries and Android SDK."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZIP_STORED, ZipFile

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "app/src/main"
LIBS = ROOT / "libs"


def run(*args):
    subprocess.run([str(arg) for arg in args], cwd=ROOT, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sdk = Path(os.getenv("ANDROID_HOME") or os.getenv("ANDROID_SDK_ROOT") or ".")
    parser.add_argument("--build-tools", type=Path, default=sdk / "build-tools/36.0.0")
    parser.add_argument("--android-jar", type=Path, default=sdk / "platforms/android-36/android.jar")
    parser.add_argument("--d8-jar", type=Path)
    args = parser.parse_args()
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
            base = work / "base.apk"
            run(aapt, "link", "-o", base, "-I", android, "--manifest", SRC / "AndroidManifest.xml",
                "--auto-add-overlay", "--min-sdk-version", "26", "--target-sdk-version", "35",
                "-A", SRC / "compatAssets", "--java", generated, "--extra-packages", "com.google.ar.core",
                work / "app.zip", work / "ar.zip")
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
        result = output / "WiFi-Clear-unsigned.apk"
        run(bt / ("zipalign" + suffix), "-f", "-p", "4", base, result)
        print(result)


if __name__ == "__main__":
    main()
