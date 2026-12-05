# WiFi 明白 for iOS

The iOS app is a thin native shell around the same interface Android ships. A `WKWebView` loads `app/src/main/assets` straight from the repository; the files are referenced from the Xcode project, not copied. Swift provides the same `window.Android` bridge methods and callbacks as `MainActivity`.

Platform differences live in the page's code: `window.Android.platform === 'ios'`, and `data.radio` flags for readings iOS does not provide. Native strings come from Android's `res/values*/strings.xml`, so translations stay in one place.

- iOS 16 or later, iPhone only, portrait, edge to edge. The safe-area insets reach the page as `--sys-top` / `--sys-bottom`, as on Android.
- Bundle ID: `cn.wificlear.app.ios`. A re-signing tool can change it.
- What works on iOS and what does not: [COVERAGE.md](COVERAGE.md).

## Build

There is no need for a Mac locally. `.github/workflows/ios.yml` runs on GitHub's macOS runners for pushes to `ios/**` branches and for manual runs. It does not run for Android branches. Each run:

1. Generates the Xcode project from `ios/project.yml` with XcodeGen. If `ios/WiFiClear.xcodeproj` is committed, the run checks that it matches the generated one.
2. Runs the unit tests on an iPhone simulator.
3. Builds Release for devices with `CODE_SIGNING_ALLOWED=NO` and packages `Payload/WiFiClear.app` as an **unsigned IPA**. The artifact `WiFi-Clear-iOS-unsigned-ipa` contains the IPA, its SHA-256 and both entitlements files.
4. Builds Debug for the simulator, launches it and saves screenshots: overview, toolbox, Ping, settings, self-check, channels, networks (artifact `WiFi-Clear-iOS-simulator-screenshots`).

On a Mac: `brew install xcodegen && cd ios && xcodegen generate && open WiFiClear.xcodeproj`.

The iPerf3 client is compiled from `libs/iperf` by a build phase (`ios/iperf/build-iperf.sh`). SSH uses SwiftNIO SSH through Swift Package Manager.

## Signing with an enterprise certificate

The IPA is unsigned. Sign it with your tool (for example a re-sign script, `fastlane resign`, or a signing service) using the enterprise certificate and a provisioning profile for the bundle ID. The signing tool takes the entitlements from the provisioning profile; the entitlements files here tell you what to ask the profile to contain.

| File | Contains | When to use |
| --- | --- | --- |
| `WiFiClear/WiFiClear.entitlements` | `com.apple.developer.networking.wifi-info` | Default. Any enterprise profile with "Access WiFi Information" enabled. |
| `WiFiClear/WiFiClear-SystemWiFi.entitlements` | the above plus `com.apple.developer.networking.multicast`, `com.apple.developer.networking.HotspotHelper`, `com.apple.wifi.manager-access` | Only if your profile really carries these. Multicast and HotspotHelper are granted by Apple on request; `com.apple.wifi.manager-access` is a system entitlement that ordinary profiles do not have. |

- **Wi-Fi name and BSSID:** the profile must include *Access WiFi Information* (`com.apple.developer.networking.wifi-info`), and the user must allow precise location. Without either, the app still starts and works; the overview says the Wi-Fi name cannot be read.
- **Multicast:** without `com.apple.developer.networking.multicast`, SSDP discovery is refused by the system; Bonjour and the LAN sweep still run.
- **If the app will not install or crashes at launch after signing with the system Wi-Fi file:** the profile does not allow one of those entitlements. Re-sign with `WiFiClear.entitlements`.
- Never commit certificates, provisioning profiles or private keys to this repository.

## System Wi-Fi data source (optional, unverified on devices)

Nearby networks, RSSI, channel and link rate have no public iOS API. They go through a replaceable interface (`WiFiClear/Radio/RadioSource.swift`):

- `UnavailableRadioSource` (default): every page says "此设备不提供" (Not provided on this device). No estimates, no blank screens.
- `MobileWiFiRadioSource`: at launch, on a background thread with a 6-second timeout, the app opens `/System/Library/PrivateFrameworks/MobileWiFi.framework` with `dlopen` and looks up the `WiFiManagerClient…` / `WiFiDevice…` functions with `dlsym`. No private framework is linked and no private header is included. If every step works and returns data, the pages get the same fields Android uses. Any missing symbol, refusal or timeout falls back to the default source.
- A flag in `UserDefaults` marks a probe in progress. If the app ever stops during the probe, the next launch skips it.
- There is no jailbreak detection bypass, sandbox escape, signature bypass or exploit; the app only calls functions the system already ships.

In the simulator this source is always unavailable. CI therefore only shows that the fallback works and the self-check opens. **Whether a real device returns data has not been verified.** After signing, open Settings → 权限与数据来源 (Permissions and data sources):

- It lists the entitlements in `embedded.mobileprovision` (or says it is missing) and which of the four Wi-Fi keys the running app actually has.
- For each source (Wi-Fi name/BSSID, scan, RSSI, channel, link rate, multicast) it shows available or not, with the system's answer.
- "复制结果" copies a plain-text report without location or device identifiers. The Wi-Fi name and BSSID are masked.

## Known limits

- The AR floor survey (ARKit) is not in this version; the tool shows a notice.
- DNS lookups use the system resolver and are not pinned to Wi-Fi; probes, iPerf3, SSH and Telnet sockets are bound to Wi-Fi (`IP_BOUND_IF`). HTTPS requests disallow cellular.
- "Validated" on the overview means the Wi-Fi network path is satisfied (`NWPathMonitor`); iOS has no separate validation flag for apps.
- SSH uses SwiftNIO SSH: password login, Ed25519 / ECDSA host keys, AES-GCM and curve25519 / ECDH key exchange. Devices that only offer RSA host keys or CBC ciphers cannot connect.
- Devices on the LAN are found by ping, TCP, Bonjour, reverse DNS and SSDP. iOS gives apps no ARP table, so other devices' MAC addresses are not shown.

## Layout

```
ios/
  project.yml                XcodeGen spec (targets WiFiClear, WiFiClearTests)
  WiFiClear/
    App/                     AppDelegate, CI screenshot script (Debug only)
    Web/                     WKWebView, asset scheme handler, bridge script
    Bridge/                  window.Android method dispatch
    Native/                  C networking helpers, Wi-Fi state, export, camera check
    Tools/                   professional tools, suite runner, roaming, SSH/Telnet
    Radio/                   RadioSource interface, MobileWiFi probe
    SelfCheck/               permissions and data sources
    Pure/                    platform-free code shared with the unit tests
  iperf/                     iOS build of libs/iperf
  WiFiClearTests/            unit tests
```
