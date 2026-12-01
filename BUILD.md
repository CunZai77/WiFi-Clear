# Building WiFi Clear

The Android app combines a native Java activity with a local HTML interface. The source for the interface lives in `app/src/main/assets`. The build transpiles it for older Android WebViews and packages the generated files together with the Java classes and native libraries.

## Build an APK

Install Python 3.9+, Node.js 22+ with npm, a JDK (tested with JDK 21), Android SDK Platform 36 and Android SDK Build-Tools 36.0.0. Set `ANDROID_HOME` to the SDK directory and make `javac`, `node` and `python` available in your shell.

From the root of a fresh checkout, run

```sh
npm ci
npm test
python build.py
```

The output is `output/WiFi-Clear-unsigned.apk`. Sign it with your own Android signing key using the SDK's `apksigner` before installation. Android requires the same signing identity to update an existing installation. The signed package published by the maintainer is available on the [release page](https://github.com/CunZai77/WiFi-Clear/releases/tag/v1.1.5).

For a split SDK installation, use `python build.py --help` to set the build-tools directory, platform JAR and D8 JAR individually.

## Build a test variant

The same sources can be packaged as a separate app that installs next to the official one. `--application-id` renames the manifest package with aapt2, so the Java package, `R` and the JNI symbols stay `cn.wificlear.app`. `--version-name` replaces the version name and keeps the version code. `--label-suffix` is appended to the launcher label; `QUALIFIER=TEXT` sets it for one `res/values-QUALIFIER` folder (`default=` for `res/values`). `--output-name` names the file in `output/`. Without these options the build is unchanged.

```sh
python build.py --application-id cn.wificlear.app.test --version-name "1.1.5-test.$(git rev-parse --short HEAD)" \
  --label-suffix " Test" --label-suffix "zh= 测试" --label-suffix "b+zh+Hant= 測試" --label-suffix "ja= テスト" \
  --label-suffix "ko= 테스트" --label-suffix "ru= Тест" --output-name WiFi-Clear-test-unsigned.apk
```

Sign it with a key of its own, never the release key.

## Source and dependencies

| Directory | Contents |
| --- | --- |
| `app/src/main/java` | Android Wi-Fi APIs, network diagnostics, camera and survey activities |
| `app/src/main/assets` | UI, charts, Chinese glossary, report generation and manufacturer lookup data |
| `app/src/main/cpp` | Native traceroute and Wi-Fi-bound iPerf3 bridge |
| `app/src/main/jniLibs` | Prebuilt project libraries for arm64-v8a, armeabi-v7a and x86_64 used by the default build |
| `libs` | ARCore 1.53.0, Android-compatible JSch 2.28.7, iPerf3 source and upstream notices |
| `third_party/wireshark` | Original manufacturer registry (IEEE MA-L, MA-M, MA-S) used to produce the offline lookup table |
| `tests` | JavaScript regression checks, a Java DNS packet test and a Java manufacturer-table test |

ARCore's classes, Android resources and native libraries are extracted from its AAR during the build. The project-specific native libraries are taken from the release build. The default build therefore needs no NDK. To rebuild those two libraries from source, set `ANDROID_NDK_HOME` and run `python build_native.py` before `python build.py`.

## DNS packet regression test

With a JDK available, create a temporary output directory and run

```sh
javac --release 8 -d build/dns-tests app/src/main/java/cn/wificlear/app/DeviceNameDns.java tests/DeviceNameDnsTest.java
java -cp build/dns-tests cn.wificlear.app.DeviceNameDnsTest
```

## Manufacturer table

`app/src/main/assets/oui.tsv` is generated from `third_party/wireshark/manuf` by `node tools/oui/build-oui.cjs`; [the registry README](third_party/wireshark/README.md) explains how to refresh it. Its Java reader has a test of its own:

```sh
javac --release 8 -d build/java-tests app/src/main/java/cn/wificlear/app/OuiTable.java tests/OuiTableTest.java
java -cp build/java-tests cn.wificlear.app.OuiTableTest
```
