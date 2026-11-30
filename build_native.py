"""Rebuild the project JNI libraries with the Android NDK."""
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "libs/iperf/src"
CPP = ROOT / "app/src/main/cpp"
MODULES = """cjson dscp iperf_api iperf_auth iperf_client_api iperf_error iperf_locale
iperf_pthread iperf_sctp iperf_server_api iperf_tcp iperf_time iperf_udp iperf_util
net tcp_info timer units""".split()
TARGETS = {"arm64-v8a": "aarch64-linux-android26", "armeabi-v7a": "armv7a-linux-androideabi26",
           "x86_64": "x86_64-linux-android26"}


def main():
    ndk = Path(os.environ["ANDROID_NDK_HOME"])
    tool = "clang.exe" if os.name == "nt" else "clang"
    clang = next((ndk / "toolchains/llvm/prebuilt").glob("*/bin/" + tool))
    for abi, target in TARGETS.items():
        out = ROOT / "app/src/main/jniLibs" / abi
        out.mkdir(exist_ok=True, parents=True)
        common = [clang, "--target=" + target, "-fPIC", "-O2"]
        link = ["-shared", "-Wl,-z,max-page-size=16384"]
        subprocess.run([*common, *link, CPP / "trace.c", "-o", out / "libwftrace.so"], check=True)
        with tempfile.TemporaryDirectory() as tmp:
            objects = []
            for name in MODULES:
                obj = Path(tmp) / (name + ".o")
                subprocess.run([*common, "-D_GNU_SOURCE", "-I", SRC, "-Dsocket=wf_socket",
                                "-Dclose=wf_close", "-Dwrite=wf_write", "-c", SRC / (name + ".c"),
                                "-o", obj], check=True)
                objects.append(obj)
            subprocess.run([*common, *link, "-Wl,--no-undefined", "-I", SRC, "-D_GNU_SOURCE",
                            CPP / "iperf_bridge.c", *objects, "-landroid", "-lm",
                            "-o", out / "libwfiperf.so"], check=True)


if __name__ == "__main__":
    main()
