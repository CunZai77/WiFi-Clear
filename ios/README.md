# WiFi 明白 for iOS

The iOS app is a thin native shell around the same interface Android ships. A `WKWebView` loads `app/src/main/assets` straight from the repository; the files are referenced from the Xcode project, not copied. Swift provides the same `window.Android` bridge methods and callbacks as `MainActivity`.

Platform differences live in the page's code: `window.Android.platform === 'ios'`, and `data.radio` flags for readings iOS does not provide. Native strings come from Android's `res/values*/strings.xml`, so translations stay in one place.

- iOS 16 or later, iPhone only, portrait, edge to edge. The safe-area insets reach the page as `--sys-top` / `--sys-bottom`, as on Android.
- Bundle ID: `cn.wificlear.app.ios`. A re-signing tool can change it.
- What works on iOS and what does not: [COVERAGE.md](COVERAGE.md).

## Build

There is no need for a Mac locally. `.github/workflows/ios.yml` runs on GitHub's macOS runners for pushes to `ios/**` branches and for manual runs. It does not run for Android branches. It uses the newest Xcode on the runner (26.3 at the time of writing), because the hotspot extension APIs need the iOS 26 SDK. The app itself still runs on iOS 16; the extensions only load on iOS 26 or later.

Each run:

1. Generates the Xcode project from `ios/project.yml` with XcodeGen. If `ios/WiFiClear.xcodeproj` is committed, the run checks that it matches the generated one.
2. Runs the unit tests on an iPhone simulator.
3. Builds Release for devices with `CODE_SIGNING_ALLOWED=NO` and packages two **unsigned IPAs** (artifact `WiFi-Clear-iOS-unsigned-ipa`, with SHA-256 files and the entitlements files):
   - `WiFi-Clear-iOS-<version>-<build>-<sha>-unsigned.ipa`: the app alone. One provisioning profile signs it, as before.
   - `…-hotspot-ext-unsigned.ipa`: the app plus the two iOS 26 hotspot extensions in `WiFiClear.app/Extensions/`. See "Hotspot extensions" below before signing it.
   - Each IPA's Info.plist carries `WFCBuildVariant` and `WFCBuildCommit`, which the self-check shows.
4. Builds Debug for the simulator, launches it and saves screenshots: overview, toolbox, Ping, settings, self-check (top, hotspot section, and after tapping "turn on hotspot extensions"), channels, networks (artifact `WiFi-Clear-iOS-simulator-screenshots`).

On a Mac: `brew install xcodegen && cd ios && xcodegen generate && open WiFiClear.xcodeproj`.

The iPerf3 client is compiled from `libs/iperf` by a build phase (`ios/iperf/build-iperf.sh`). SSH uses SwiftNIO SSH through Swift Package Manager.

## Signing with an enterprise certificate

The IPAs are unsigned. Sign them with your tool (for example a re-sign script, `fastlane resign`, or a signing service) using the enterprise certificate and a provisioning profile for the bundle ID. The signing tool takes the entitlements from the provisioning profile; the entitlements files here tell you what to ask the profile to contain.

| File | Contains | When to use |
| --- | --- | --- |
| `WiFiClear/WiFiClear.entitlements` | `wifi-info`, `HotspotConfiguration`, `networkextension: [hotspot-provider]`, `keychain-access-groups: TEAMID.cn.wificlear.shared` | Default. Every item is in the owner's current profile (keychain groups come from its `TEAMID.*`). |
| `WiFiClear/WiFiClear-SystemWiFi.entitlements` | the above plus `HotspotHelper`, `multicast`, `com.apple.wifi.manager-access` | Only with a profile that really carries these. Multicast and HotspotHelper are granted by Apple on request; `com.apple.wifi.manager-access` is a system entitlement that ordinary profiles do not have. The owner's current profile has none of the three. |
| `HotspotExtensions/HotspotExtension.entitlements` | `networkextension: [hotspot-provider]`, `keychain-access-groups: TEAMID.cn.wificlear.shared` | For both extensions in the hotspot-ext IPA (the value Xcode's "Hotspot Evaluation / Authentication Provider" templates use). |

- **Wi-Fi name and BSSID:** the profile must include *Access WiFi Information* (`com.apple.developer.networking.wifi-info`), and the user must allow precise location. Without either, the app still starts and works; the overview says the Wi-Fi name cannot be read.
- **Multicast:** without `com.apple.developer.networking.multicast`, SSDP discovery is refused by the system (errno 65 on the owner's phone); Bonjour and the LAN sweep still run.
- **If the app will not install after signing:** the profile does not allow one of the entitlements you applied. Re-sign with `WiFiClear.entitlements`, or install the main IPA instead of the hotspot-ext one.
- **Hotspot extensions are in `WiFiClear.app/Extensions/`, not `PlugIns/`.** They are ExtensionKit extensions. The signing tool must keep that folder and sign both `.appex` bundles with their own profiles, before it signs the app. A tool that only looks in `PlugIns/` drops them or leaves them unsigned. The self-check shows each `.appex` there, with its bundle ID and whether it has `embedded.mobileprovision` and `_CodeSignature`. If the package was built with extensions and they are missing or unsigned, the self-check says so in one sentence and the "turn on" button is disabled.
- Never commit certificates, provisioning profiles or private keys to this repository.

## Data sources for nearby networks and signal

None of these has a public API on iOS. They go through a replaceable interface (`WiFiClear/Radio/RadioSource.swift`), and every page says "此设备不提供" (Not provided on this device) for what is missing. No estimates, no blank screens.

### MobileWiFi (system Wi-Fi framework, unverified)

At launch, on a background thread with a 6-second timeout, the app opens `/System/Library/PrivateFrameworks/MobileWiFi.framework` with `dlopen` and looks up the `WiFiManagerClient…` / `WiFiDevice…` functions with `dlsym`. No private framework is linked and no private header is included. Any missing symbol, refusal or timeout falls back. A flag in `UserDefaults` skips the probe after an interrupted one. There is no jailbreak detection bypass, sandbox escape, signature bypass or exploit.

On the owner's phone (iOS 27.3, test build 1) all 8 symbols resolved but `WiFiManagerClientCopyDevices` returned no device, as expected without `com.apple.wifi.manager-access`. The self-check now lists each step (`dlopen`, symbols, client creation, `CopyDevices` result and device count, current record, scan) so another profile can be compared.

### Hotspot extensions (`hotspot-provider`, iOS 26+)

What the value is, from Apple's sources:
- Xcode 26.3's capability catalog (`DVTPortalCachedPortalCapabilities.json`) lists `hotspot-provider` under Network Extensions as "Hotspot Provider: Provide custom authentication for Wi-Fi hotspots" (iOS, visionOS).
- Xcode 26.3 ships "Hotspot Evaluation Provider Extension" and "Hotspot Authentication Provider Extension" templates. They are ExtensionKit extensions with `EXExtensionPointIdentifier` `com.apple.networkextension.hotspot-evaluation` / `com.apple.networkextension.hotspot-authentication`, and their only entitlement is `com.apple.developer.networking.networkextension = [hotspot-provider]`.
- The iOS 26.2 SDK (`NetworkExtension.swiftinterface`) declares `NEHotspotManager` (`isEnabled`, `evaluationProviderBundleIdentifier`, `authenticationProviderBundleIdentifier`, `evaluatedSSIDs`, `safariDomains`, `load/save/removeFromPreferences`) and the protocols `NEHotspotEvaluationProvider` / `NEHotspotAuthenticationProvider` (`start`, `stop`, `handleCommand(NEHotspotHelperCommand)`), all iOS 26.0+.
- `NEHotspotHelper.h` marks `registerWithOptions:queue:handler:` "Use NEHotspotManager API" (deprecated in iOS 26) and says registration needs `com.apple.developer.networking.HotspotHelper`.
- Apple docs: [Hotspot helper](https://developer.apple.com/documentation/networkextension/hotspot-helper), [NEHotspotManager](https://developer.apple.com/documentation/networkextension/nehotspotmanager), [NEHotspotEvaluationProvider](https://developer.apple.com/documentation/networkextension/nehotspotevaluationprovider), [NEHotspotNetwork](https://developer.apple.com/documentation/networkextension/nehotspotnetwork) (`signalStrength` is 0.0–1.0), [fetchCurrent](https://developer.apple.com/documentation/networkextension/nehotspotnetwork/fetchcurrent(completionhandler:)) (fills only SSID, BSSID and security type), [TN3111](https://developer.apple.com/documentation/technotes/tn3111-ios-wifi-api-overview).
- Apple DTS on the developer forums (not in the docs): an authentication-only hotspot helper works without `HotspotHelper`; an evaluation provider still needs it.

What the app does with it:
- The evaluation extension records `filterScanList` lists and `evaluate` networks and claims nothing: confidence none, empty filtered list.
- The authentication extension records `authenticate` / `maintain` networks and answers "success" at once.
- Each record holds SSID, BSSID, `signalStrength` and `isSecure`. The report goes to the app through an App Group container if the profile has one, otherwise a keychain item in `TEAMID.cn.wificlear.shared`.
- Nothing is enabled by default. The card at the top of Settings → 权限与数据来源, "启用热点扩展", saves an `NEHotspotManager` configuration with both extensions and the current SSID in `evaluatedSSIDs`. "停用热点扩展" removes it.
- How to trigger callbacks: open Settings > Wi-Fi for a few seconds (scan list), or disconnect and rejoin the current Wi-Fi (authenticate). The page says the same.
- Pages: a relative signal for the current network shows as "%" with the note "not dBm". A nearby list shows name, BSSID, % and security, never a channel. The Channels page says that the system gave no channels.

Signing the hotspot-ext IPA: each extension is its own bundle and needs its own App ID and provisioning profile:
- `cn.wificlear.app.ios.hotspot-evaluation` and `cn.wificlear.app.ios.hotspot-authentication`, both with Network Extensions → Hotspot Provider.
- If the signing tool re-signs the extensions with the app's profile, iOS will refuse to install. Use the main IPA then.

The extensions are compiled and packaged in CI but have never run: the simulator cannot deliver hotspot commands. Whether the system calls them with this profile is unverified until the owner tries it on the phone.

### NEHotspotHelper and HotspotConfiguration

`NEHotspotHelper.register` is called once at launch and only reports its result. It is expected to be false without `HotspotHelper`. If it ever registers, its `filterScanList` lists feed the same source.

`NEHotspotConfigurationManager.getConfiguredSSIDs` (HotspotConfiguration) lists only networks this app configured. The self-check shows its count.

### Self-check

Settings → 权限与数据来源 (Permissions and data sources):
- **Build:** whether this package was built with or without the hotspot extensions, its build number and commit. CI writes `WFCBuildVariant` (`with-extensions` / `without-extensions`) and `WFCBuildCommit` into the app's Info.plist when it packages each IPA, so the variant does not depend on what the signing tool left in the bundle. Local builds show "not marked".
- **Extensions in the bundle:** whether `Extensions/` and `PlugIns/` exist, the `.appex` bundles in each, and for each one its bundle ID and whether `embedded.mobileprovision` and `_CodeSignature` are present. Nothing else in the bundle is listed.
- **Entitlements:** those in `embedded.mobileprovision` and which ones the running app actually has. That covers the five Wi-Fi keys, the two sharing keys and every `networkextension` value, one row each.
- **Data sources**, one row each: fetchCurrent with every `NEHotspotNetwork` field as returned, MobileWiFi step by step, NEHotspotHelper, NEHotspotManager, each extension, HotspotConfiguration, scan, signal, channel, rate and multicast. The extension rows show registration, callbacks, the size of the last list and its fields.
- **Hotspot card at the top:** when the package carries usable hotspot extensions, the first thing on the page is a card with one sentence and a "启用热点扩展" button. Its result appears in the card: success, or the system's error text, domain and code (also kept as `lastAction`). Once enabled, the card shows the two steps that make the system call the extensions: rejoin the current Wi-Fi in Settings > Wi-Fi, and stay on that page for ten seconds.
- **Re-runs by itself** when the app returns to the foreground, if the self-check is open or has run before.
- **"复制结果"** always runs the check again first, then copies a short plain-text report. It holds the time, system version, build variant, the key entitlement rows, one line per data source and the hotspot extension state, without the profile's full entitlement list, location or device identifiers. Wi-Fi names and BSSIDs are masked.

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
  Shared/                    hotspot report format and store (app, extensions, tests)
  HotspotExtensions/         iOS 26 hotspot evaluation / authentication provider extensions
  iperf/                     iOS build of libs/iperf
  WiFiClearTests/            unit tests
```
