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
- **Hotspot extensions are in `WiFiClear.app/Extensions/`, not `PlugIns/`** (step-by-step re-signing below). They are ExtensionKit extensions. The signing tool must keep that folder and sign both `.appex` bundles with their own profiles, before it signs the app. A tool that only looks in `PlugIns/` drops them or leaves them unsigned. The self-check shows each `.appex` there, with its bundle ID and whether it has `embedded.mobileprovision` and `_CodeSignature`. If the package was built with extensions and they are missing, have no profile, or have not reported yet, the self-check says which in one sentence above the experiment buttons; the buttons stay usable and every attempt is recorded.
- Never commit certificates, provisioning profiles or private keys to this repository.

### Extensions without an embedded provisioning profile

Test build 4 on the owner's phone: both `.appex` bundles were in `Extensions/` with a `_CodeSignature` but no `embedded.mobileprovision`. The CI IPA has neither, so the signing tool signed the extensions without giving them profiles. What iOS does with such an extension:

- **Every extension needs its own profile.**
  - Apple: "Apple platforms, except macOS, won't run arbitrary third-party code. All execution of third-party code must be authorized by Apple. This authorization comes in the form of a provisioning profile". "App" there "encompasses apps, app extensions, App Clips, system extensions, and XPC Services".
  - On platforms other than macOS, every entitlement "must be authorized by a profile".
  - The profile is expected at `<bundle>/embedded.mobileprovision`.
  - Source: [TN3125 Inside Code Signing: Provisioning Profiles](https://developer.apple.com/documentation/technotes/tn3125-inside-code-signing-provisioning-profiles).
- **Install:** the package installed on the owner's phone. That is an observation, not a documented guarantee. Apple only says entitlements "are validated by the OS during an install or launch" ([TN2415 Entitlements Troubleshooting](https://developer.apple.com/library/archive/technotes/tn2415/_index.html)). I found no source saying which of the two steps rejects an extension without a profile.
- **Can the system call it?** Expected no, because its code and entitlements are not authorized by an embedded profile [TN3125]. TN3125 also notes that a profile can be installed on the device as a whole (Settings) instead of embedded. So a missing embedded profile does not prove the extension can never run, which is why the self-check only warns and never blocks the experiments. I found no source that describes the exact failure for an ExtensionKit extension (refused launch, or launch without entitlements).
- **Do restricted entitlements (`networkextension: hotspot-provider`, app groups, keychain groups) take effect?** Not without a profile that authorizes them [TN3125]. I found no source for ExtensionKit specifically.
- **What the self-check shows:**
  - The extensions are missing from the package.
  - They are present without an embedded profile (or signature).
  - They have profiles but have not reported their signed entitlements yet.

  The copied report states which of these it is, and the time and result of the last tap on each experiment (or "未点过").

### Re-signing with an enterprise certificate (app plus hotspot extensions)

For the hotspot-ext IPA. The main IPA has no extensions and needs only the app's profile.

1. **Three App IDs and three in-house provisioning profiles,** one per bundle and each matching its bundle ID:
   - `cn.wificlear.app.ios` (the app)
   - `cn.wificlear.app.ios.hotspot-authentication`
   - `cn.wificlear.app.ios.hotspot-evaluation`

   If you change the bundle IDs, keep the extensions' IDs prefixed by the app's.
2. **All three App IDs in the same App Group** (`com.apple.security.application-groups`, any name; the app and extensions find the group they really share at run time).
3. **Network Extensions → Hotspot Provider on both extension App IDs.** Their profiles must contain `com.apple.developer.networking.networkextension = [hotspot-provider]`. The app's profile needs it too, for `NEHotspotManager`. The app's profile should also keep `wifi-info` and `HotspotConfiguration`.
4. **Sign the extensions first, then the app,** because the app's signature seals the nested bundles. For each `.appex` in `WiFiClear.app/Extensions/` (not `PlugIns/`):
   - copy its profile to `<appex>/embedded.mobileprovision`;
   - sign it with entitlements taken from that profile (replace the wildcard team prefix, keep only the keys the bundle needs).

   Then do the same for `WiFiClear.app` with the app's profile. Leave the folder layout unchanged.
5. **Check before installing:** run `ios/tools/verify-signing.sh <signed.ipa>` on a Mac. For the app and each extension it prints the signed entitlements (`codesign -d --entitlements - --xml`) and the embedded profile's entitlements next to each other, then whether each extension shares an app group with the app and has `hotspot-provider`. It prints only bundle IDs and entitlement keys and values. Profiles are decoded with `openssl smime` (fallback `security cms -D`) so nothing is imported into a keychain.

Signing tools differ in whether they handle `Extensions/`:
- [fastlane's `resign.sh`](https://github.com/fastlane/fastlane/blob/master/sigh/lib/assets/resign.sh) (checked at commit 7600ee9, 2026-11-30) re-signs every nested `*.app` / `*.appex` at any depth, `Extensions/` included, before the app. It stops with an error if a nested bundle has no profile. Pass one profile per bundle ID: `-p cn.wificlear.app.ios=app.mobileprovision -p cn.wificlear.app.ios.hotspot-authentication=auth.mobileprovision -p cn.wificlear.app.ios.hotspot-evaluation=eval.mobileprovision` (via `fastlane sigh resign` or the script).
- A tool that only assigns profiles under `PlugIns/` will produce exactly what test build 4 showed.
- **One-tap signing apps on the phone.** These pick one certificate and change one bundle ID, with no place to choose a profile per extension. They sign the whole package with a single profile.
  - On the owner's phone (test build 4) such a tool signed both `.appex` (they have `_CodeSignature`) but embedded no profile in them.
  - Which entitlements it gave them is now visible without the extensions running: the self-check reads each `.appex` executable's code signature (LC_CODE_SIGNATURE → entitlements blob, read-only, own bundle only) and lists the keys. The entitlement table has a "file signature" column for each extension.
  - Whether a single wildcard profile embedded in each `.appex` would make the system accept them: no source found. TN3125 only says each piece of code must be authorized by a profile and the profile must allow the bundle ID and every entitlement.
  - What these tools do with `Extensions/` cannot be changed from this side. If the next self-check shows the extensions signed without `networkextension` or without a profile, use a signing path that takes one profile per bundle ID (for example fastlane on a Mac, above).

**Why the extensions stay in `Extensions/`:**
- Apple's bundle layout table lists `PlugIns/` for iOS app extensions ([Placing content in a bundle](https://developer.apple.com/documentation/bundleresources/placing-content-in-a-bundle)).
- The hotspot providers are ExtensionKit extensions: Xcode's templates derive from the ExtensionKit extension template, and Xcode embeds them in `$(EXTENSIONS_FOLDER_PATH)` = `Extensions/`.
- I found no source saying ExtensionKit discovers extensions placed in `PlugIns/` on iOS. Moving them could stop the system from finding them at all.
- So the package layout is unchanged; the fix is to sign `Extensions/` correctly (above).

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

What the app does with it (test build 4; mechanism and sources in [COVERAGE.md](COVERAGE.md#hotspot-extension-mechanism-test-build-4)):
- Nothing is enabled by default. The card at the top of Settings → 权限与数据来源 offers two experiments, each with its own button and last result:
  - **A, authentication extension only:** authentication extension set, evaluation extension unset, current SSID added to `evaluatedSSIDs`. This is the setup Apple DTS describes for apps without the HotspotHelper entitlement. Then rejoin the current Wi-Fi.
  - **B, both extensions:** this app's `evaluatedSSIDs` entries removed, so the evaluation extension is asked about networks as they are joined. DTS says it needs HotspotHelper, and its sandbox cannot hand data to the app, so B mainly shows whether it is called at all.
- Only entries this app added are ever removed from `evaluatedSSIDs`. A test build 2/3 configuration (current SSID listed next to the evaluation extension) is cleaned once on the next check.
- The evaluation extension claims nothing (confidence none, empty filtered list). The authentication extension answers "success" at once. Neither changes the connection.
- Each extension reports in three ways:
  - Darwin notification counts (launch, callback start, callback end), which need no shared container.
  - os_log under subsystem `cn.wificlear.app.ios.hotspot` (Console or sysdiagnose only).
  - Its own record (SSID, BSSID, `signalStrength`, `isSecure`, and the entitlements it was really signed with), written to every app group and keychain group it has.
- The app reads all of its own groups and keeps the newest record. No group name from the project is used: `TEAMID.*` becomes `TEAMID.cn.wificlear.shared`.
- Pages: a relative signal for the current network shows as "%" with the note "not dBm". The Channels page says that the system gave no channels.

Test build 6:
- **C, both extensions with the current SSID listed:** the configuration test build 3 saved. Each experiment shows whether its last save succeeded.
- Saving is a transaction: if `saveToPreferences` fails, the previous values are put back and the configuration is loaded again, so the self-check only shows what the system saved. This app's notes (mode, entries it added to `evaluatedSSIDs`) change only after a successful save; the mode shown is derived from the saved values.
- **配置矩阵 / configuration matrix:** one tap tries a–g below with `saveToPreferences`, records "saved" (with the values read back) or the full error (domain, code, userInfo, underlying errors), then restores the configuration from before the tap. A configuration that was not enabled is restored with `removeFromPreferences`, the call the turn-off button uses: on the phone, saving `isEnabled=false` with both providers set was refused with `configurationInvalid`, which left the device enabled after an earlier run. The restore is read back and compared with the "before" line; if it fails, nothing else is changed and a red notice (and a WARNING line in the copied report) says to use 停用热点扩展. Without a current Wi-Fi name the matrix does not run at all. The lines go into the copied report. a auth only, list empty; b auth only, current SSID listed (A); c both, list empty (B); d both, current SSID listed (C); e evaluation only, list empty; f as b with `isEnabled=false`; g as d with `safariDomains=[apple.com]`.
- Why A fails with `configurationInvalid` (`NEHotspotManager.Error` 2) is not documented: the docs, the iOS 26 SDK header and swiftinterface give the three error cases with no conditions. The matrix is the evidence.
- Counts are attributed to the saved mode in effect (a note is taken whenever it changes), and the report says per event whether it happened since the last Wi-Fi reconnect (NWPathMonitor and BSSID changes seen by the app, or en0's `ifi_lastchange`).
- Signing: the self-check tells apart "signed with entitlements (hotspot-provider in the signature) but no embedded profile" from "no profile and no such entitlement", and condenses each extension's signed keys into one line: app group count, keychain group count, hotspot-provider yes/no, application-identifier match / wildcard / mismatch against the bundle ID (never printed), total keys.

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
- **Hotspot card at the top:** when the package carries usable hotspot extensions, the page starts with the two experiments, the `evaluatedSSIDs` count (and how many this app added), "turn off" and "reset counters". Each experiment's result (success, or the system's error text, domain and code) appears under it. Once one is on, the card says what to do next: rejoin the current Wi-Fi, and for B also stay on the Wi-Fi list for ten seconds.
- **Hotspot rows**, each a conclusion with its reason: whether an extension process ever started, evaluation callbacks (count, the last list if any), authentication callbacks (count, last network and fields), and the sharing channel (app write and read-back per group, masked; where each extension record came from). Below them, the entitlements the app and each extension really have, side by side with the extension profiles.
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
