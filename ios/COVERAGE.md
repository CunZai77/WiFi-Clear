# iOS coverage

The iOS app shows the same pages as Android (`app/src/main/assets`, loaded in a WKWebView through the same `window.Android` bridge). This table lists each Android page and tool, the iOS interface that backs it, the entitlement or Info.plist key it needs, and what iOS cannot do.

**Status**
- **Yes**: works on iOS through public interfaces.
- **Partly**: the parts iOS allows work. The missing readings say "此设备不提供" (Not provided on this device) and are never estimated.
- **No**: impossible through public interfaces.

**Replaceable radio source.** Nearby networks, signal, channel and link rate go through `RadioSource`:
- `MobileWiFiRadioSource` (MobileWiFi.framework via `dlopen`/`dlsym`) when the system Wi-Fi manager answers. On the owner's phone (test build 1) every symbol resolved, but `WiFiManagerClientCopyDevices` returned no device: the profile has no `com.apple.wifi.manager-access`.
- Otherwise `HotspotRadioSource` (test build 2). It feeds what the iOS hotspot interfaces hand over: SSID, BSSID, relative `signalStrength` (0–1, shown as %, not dBm) and `isSecure`. There is never a channel, band, width or rate in `NEHotspotNetwork`. Until the system hands something over, every reading says "此设备不提供".

**Hotspot interfaces.**
- `hotspot-provider` (a value of `com.apple.developer.networking.networkextension`) = iOS 26 hotspot helper app extensions: `NEHotspotManager` plus an `NEHotspotEvaluationProvider` and an `NEHotspotAuthenticationProvider` ExtensionKit extension (points `com.apple.networkextension.hotspot-evaluation` / `-authentication`). How the system calls them, with sources: "Hotspot extension mechanism" below.
- Test build 4 offers two experiments on the self-check (details below): **A** authentication extension only with the current SSID in `evaluatedSSIDs`, **B** both extensions with our `evaluatedSSIDs` entries removed.
- `NEHotspotHelper.register` (deprecated in iOS 26) needs `com.apple.developer.networking.HotspotHelper`. With this profile it returns false; it is probed only.
- `NEHotspotConfigurationManager` (HotspotConfiguration) only lists networks the app itself configured: no nearby data.

## Hotspot extension mechanism (test build 4)

Sources, cited by letter:
- **[H]** `NEHotspotHelper.h`, iOS 26.2 SDK (Xcode 26.3): the state machine description at the top of the file.
- **[S]** `NetworkExtension.swiftinterface`, iOS 26.2 SDK: `NEHotspotManager`, `NEHotspotEvaluationProvider`, `NEHotspotAuthenticationProvider` declarations. It has no doc comments.
- **[M]** [NEHotspotManager](https://developer.apple.com/documentation/networkextension/nehotspotmanager) overview.
- **[E]** [evaluatedSSIDs](https://developer.apple.com/documentation/networkextension/nehotspotmanager/evaluatedssids).
- **[I]** [isEnabled](https://developer.apple.com/documentation/networkextension/nehotspotmanager/isenabled).
- **[P]** [NEHotspotAuthenticationProvider](https://developer.apple.com/documentation/networkextension/nehotspotauthenticationprovider) and [NEHotspotEvaluationProvider](https://developer.apple.com/documentation/networkextension/nehotspotevaluationprovider).
- **[F1]** Apple DTS, developer forums thread [798893](https://developer.apple.com/forums/thread/798893) (Sep 2025).
- **[F2]** Apple DTS, developer forums thread [808341](https://developer.apple.com/forums/thread/808341) (Nov 2025 – Feb 2026). The forums are not documentation.
- **[X]** Xcode 26.3 templates "Hotspot Evaluation / Authentication Provider Extension".

**When the system calls the evaluation extension.**
- The system starts the providers only while `isEnabled` is true [I].
- `filterScanList` may come "at any time" [M][H].
- `evaluate` comes "when the device initially joins a network" [M]; the header says "when a network is joined initially" [H].
- Not for SSIDs in `evaluatedSSIDs` (below) [E].
- Whether "initially" excludes rejoining a known network: no source found.

**When the system calls the authentication extension.**
- `authenticate` goes only to the provider chosen in the evaluating state: "If one or more evaluation providers indicates it can handle the network, the hotspot helper chooses the one with the highest confidence level before entering the authenticating state. If no evaluation provider instance claims the network, the state machine enters the authenticated state." [M][H]
- After a successful authentication, `maintain` comes "when the network is joined again, and also periodically while the system remains associated with the network" [H] (the docs say "periodically" [M]).
- The authentication extension handles `authenticate`, `maintain`, `presentUI` and `logoff` [P]. It "only receives information about the network the user has chosen to join" [F1].

**What `evaluatedSSIDs` means and how it was set to 1.**
- "An array of pre-evaluated Wi-Fi SSID strings. The system doesn't call NEHotspotEvaluationProvider to evaluate any Wi-Fi network whose SSID is found in this array." At most two SSIDs [E]. The swiftinterface only declares `final var evaluatedSSIDs: [String]` [S].
- Test builds 2 and 3 set it in "turn on": `evaluatedSSIDs = [current SSID]`, together with both providers, then `saveToPreferences`. That is the `evaluatedSSIDs=1` on the owner's phone.
- So with that configuration, the evaluation extension was by definition not asked about the current network [E]. It could still have received `filterScanList` [M], and `evaluate` for other networks.
- Whether a listed (pre-evaluated) SSID goes straight to the authentication extension: the docs do not say (no source found).
  - Apple DTS gives this recipe for apps without the HotspotHelper entitlement: "Do not implement an evaluation provider. Implement an authentication provider. Put the SSIDs you support in the evaluatedSSIDs property." [F1]
  - That implies listed SSIDs are handed to the authentication provider, but it is an inference.
- Test build 2 combined that list with an evaluation provider, which the recipe says not to do.

**Is the authentication extension only for networks an evaluation provider claimed, or only for captive networks?**
- For networks that go through evaluation: yes, only after a claim with confidence above none [M][H]. This app's evaluation extension always answers confidence none, so in that path the authentication extension can never be chosen.
- For pre-evaluated SSIDs: see above (DTS recipe, not documented).
- Apple describes hotspot helpers as being for "Wi-Fi networks where the user must interact with the network to gain access to the wider Internet" ([Hotspot helper](https://developer.apple.com/documentation/networkextension/hotspot-helper); [F2]).
- A rule that the system only calls them for captive networks: no source found.

**Does rejoining an ordinary WPA personal network trigger anything?**
- Through evaluation: `evaluate` is sent when a network is joined, and nothing in [H][M] restricts it by security type. With experiment B it would reach the evaluation extension if the system allows the evaluation provider at all (next point).
- Through `evaluatedSSIDs` (experiment A): no source says either way.
- No source found that rules WPA personal networks in or out. The owner's next test is the evidence.

**Is there a switch the user must turn on in Settings?** No source found. Neither [M] nor [E], [I], [P] nor [F1]/[F2] mentions one; `isEnabled` is set by the app [I].

**Does the evaluation extension need the HotspotHelper entitlement?**
- The documentation does not say.
- The Xcode templates use only `networkextension = [hotspot-provider]` [X].
- Apple DTS: "If you're product requires an evaluation provider, you will need the `com.apple.developer.networking.HotspotHelper` entitlement." [F1] The owner's profile does not have it.
- DTS also says the evaluation provider "runs in a tight sandbox that prevents it from 'exporting' the Wi-Fi scan results", and "will be able to read that [app group] container, but not write to it" [F1]. So even when it runs, its list cannot reach the app. That is why test build 4 adds Darwin notification counts, which need no container.

**Conclusion for the owner's home network.**
- With the test build 2/3 configuration nothing was expected from the evaluation extension for the current network [E].
- The authentication extension could only have been called through the undocumented pre-evaluated path [F1].
- Whether that path fires for a home WPA network is not documented.
- Experiment A in test build 4 is exactly the DTS recipe. If it still shows no authentication callback after a rejoin, the system does not use the extension for this network: Apple positions hotspot helpers for networks that need sign-in [Hotspot helper doc, F2].
- Networks that can trigger it according to the sources: a network whose SSID is in `evaluatedSSIDs` with experiment A (per [F1]); in experiment B, any joined network the evaluation provider claims, which needs HotspotHelper per [F1] and which this app never claims.

**Test build 6: `configurationInvalid`.** Test build 5 saved B but A failed twice with `NEHotspotManager.Error.configurationInvalid` (code 2) on iOS 27.3. Sources checked: the NEHotspotManager docs (the error cases have abstracts only), `saveToPreferences` ("only call this method after previously calling loadFromPreferences()", which the app does), the iOS 26 SDK swiftinterface. None states a validation rule, e.g. whether an authentication provider without an evaluation provider is accepted. The app therefore gathers device evidence: the configuration matrix (README) saves each combination and records the system's full error, then restores the previous configuration. After a failed save the app now reloads the saved configuration, which fixes the build 5 self-check that showed the unsaved A values next to mode B.

**Test build 4 changes.**
- No silent `evaluatedSSIDs` changes any more.
  - Experiment A adds the current SSID and records it as this app's entry.
  - Experiment B and "turn off" remove only this app's recorded entries.
  - Entries this app did not add stay.
- A test build 2/3 configuration (no record, evaluation provider set, current SSID listed) loses the current SSID and is saved again on the next check; the self-check shows the count and the clean-up.
- Evidence that needs no shared container:
  - Each extension posts a Darwin notification and bumps a `notify_set_state` count when its process launches, when a callback starts and when it ends.
  - A start without an end means the extension died inside the callback.
  - It also logs with os_log (subsystem `cn.wificlear.app.ios.hotspot`). The app cannot read another process's log on iOS: use Console or a sysdiagnose.
- Sharing:
  - The app and each extension read their own signed `application-groups` and `keychain-access-groups` at run time, never names from the project.
  - Each extension writes its own record to every channel it has, in a fixed order (app groups sorted, then keychain groups sorted; `TEAMID.*` becomes `TEAMID.cn.wificlear.shared`).
  - The app reads all of its channels and keeps the newest record.
  - The self-check shows which channel supplied it, whether the app's own write and read-back worked on each channel (names masked), and the extension's signed entitlements next to the app's and the extension profiles'.

## Pages

| Android page | iOS interface | Entitlement / Info.plist | Status |
| --- | --- | --- | --- |
| Overview: Wi-Fi name, BSSID, security type | `NEHotspotNetwork.fetchCurrent` (Apple: fills SSID, BSSID and security type only) | `com.apple.developer.networking.wifi-info`; precise location permission (`NSLocationWhenInUseUsageDescription`) | Yes, confirmed on the owner's phone (test build 1). Without them: "Wi-Fi 名称读不到". |
| Overview: IP, gateway, DNS, connectivity | `getifaddrs` (en0), `sysctl(NET_RT_FLAGS)`, `res_getservers` (libresolv), `NWPathMonitor(.wifi)` | none | Yes. "Validated" means the Wi-Fi path is satisfied. iOS has no captive-portal or validation flag for apps. |
| Overview: manufacturer (OUI) | bundled `oui.tsv`, looked up from the fetchCurrent BSSID | none | Yes: shown in the header line and the connection details. |
| Overview: signal | hotspot authentication extension (experiment A) or NEHotspotHelper (`signalStrength` 0–1) | `networkextension: hotspot-provider` | Partly at best: a relative % once the authentication extension has reported the current BSSID; never dBm. Otherwise "此设备不提供". |
| Overview: link rate, channel, band, width | none public (MobileWiFi with `com.apple.wifi.manager-access`) | not in this profile | No: "此设备不提供". |
| Overview: channel suggestion | needs a scan | (optional source) | Partly: explains that iOS gives no scan results. |
| Channels | needs a scan with frequencies | (MobileWiFi only) | No. The hotspot list has no channel; the page says so and links to the self-check. |
| Networks (nearby list, details) | NEHotspotHelper `filterScanList` (the evaluation extension's list cannot leave its sandbox per Apple DTS) | HotspotHelper | No with this profile; the page gives the explanation. |
| Roaming monitor | `fetchCurrent` BSSID every 1 s, plus ping probes to the gateway | wifi-info + location | Partly: detects BSSID changes and probe loss or latency. No RSSI trend. |
| Settings: appearance, 8 languages, author | `overrideUserInterfaceStyle`, `traitCollection`, `Locale.preferredLanguages` | none | Yes |
| Settings: system settings | `UIApplication.openSettingsURLString` (the app's own page) | none | Yes |
| Settings: 权限与数据来源 (self-check) | `embedded.mobileprovision` parsing; `SecTaskCopyValueForEntitlement` (looked up at run time); `fetchCurrent` with every field; MobileWiFi step by step; NEHotspotHelper, NEHotspotManager, both extensions, HotspotConfiguration; SSDP send | none (shows what is present) | Yes (iOS only); also turns the hotspot extensions on and off |
| Report export / share | `UIActivityViewController`, `UIDocumentPickerViewController(forExporting:)` | none | Yes |
| Safe area / edge to edge | `safeAreaInsets` passed to the page as `--sys-top/--sys-bottom` | none | Yes |
| Dark / light following the system | `traitCollectionDidChange` → `WifiAppearance.systemChanged` | none | Yes |

## Professional tools

| Tool (id) | iOS interface | Entitlement / Info.plist | Status |
| --- | --- | --- | --- |
| Ping (`ping`) | ICMP datagram socket (`SOCK_DGRAM`, `IPPROTO_ICMP`), bound to Wi-Fi with `IP_BOUND_IF` | none | Yes |
| Traceroute (`trace`) | ICMP echo with increasing `IP_TTL`, time-exceeded replies | none | Yes |
| Port scan (`ports`) | non-blocking TCP connect | `NSLocalNetworkUsageDescription` (LAN targets) | Yes |
| Public IP (`publicip`) | `URLSession` (cellular disabled) to ipip / ipify | none | Yes |
| Speed test (`speedtest`) | iPerf3 client to a LAN server: libiperf from `libs/iperf`, compiled for iOS at build time, sockets bound to Wi-Fi | `NSLocalNetworkUsageDescription` | Yes |
| SSH (`ssh`) | SwiftNIO SSH over a Wi-Fi-bound TCP socket; SHA-256 host-key check | `NSLocalNetworkUsageDescription` | Yes. Password login. The algorithms NIOSSH supports: Ed25519 / ECDSA host keys, AES-GCM, curve25519 / ECDH. Old RSA-only or CBC-only devices cannot connect. |
| Telnet (`telnet`) | TCP socket with Telnet option filtering | `NSLocalNetworkUsageDescription` | Yes |
| Device discovery (`discovery`) | LAN sweep (ping + TCP), reverse DNS (PTR), Bonjour `NWBrowser`, SSDP M-SEARCH | `NSLocalNetworkUsageDescription`, `NSBonjourServices`; SSDP needs `com.apple.developer.networking.multicast` | Partly: without the multicast entitlement SSDP is refused and the remaining methods still run. No ARP table, so no MAC addresses of other devices. |
| Camera clues (`cameras`) | LAN sweep of camera ports and Bonjour/SSDP, plus the optical bright-spot check (`AVCaptureSession`) | `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription` (plan images) | Yes (SSDP as above) |
| Network health (`health`) | gateway / DNS / internet probes, HTTPS check | none | Yes. Signal items say "此设备不提供". |
| Site check (`sitecheck`) | Ping, then an HTTPS check (`URLSession`), then an iPerf3 run, in sequence | `NSLocalNetworkUsageDescription` | Yes |
| MAC lookup (`mac`) | bundled `oui.tsv` | none | Yes |
| Subnet calculator (`subnet`) | page JS | none | Yes |
| PoE calculator (`poe`) | page JS | none | Yes |
| Bridge height calculator (`bridge`) | page JS | none | Yes |
| Bandwidth calculator (`bandwidth`) | page JS | none | Yes |
| Recording storage calculator (`storage`) | page JS | none | Yes |
| Camera focal length (`focal`) | page JS | none | Yes |
| Wi-Fi view (`wifiview`) | needs a scan | (optional source) | No (public API) |
| Walk test (`walk`) | needs RSSI | (optional source) | No (public API) |
| Attenuation test (`attenuation`) | needs RSSI | (optional source) | No (public API) |
| AP interference test (`aptest`) | needs a scan | (optional source) | No (public API) |
| Interference test (`interference`) | needs a scan | (optional source) | No (public API) |
| Coverage test (`coverage`) | needs RSSI | (optional source) | No (public API) |
| Acceptance test (`acceptance`) | ping / throughput parts work; RSSI and channel items need a radio reading | (optional source) | Partly |
| AR survey (`survey`) | ARKit (`ARWorldTrackingConfiguration`, plane detection) + RSSI per point | `NSCameraUsageDescription`; RSSI needs the optional source | **Not in this phase.** ARKit can do the floor plan, but the heat map would have no RSSI from the public API. Opening it shows a notice. |

## Summary

- **Public interfaces are enough for** the connection details (name and BSSID with wifi-info and location), IP / gateway / DNS, every network tool (Ping, traceroute, ports, DNS / reverse DNS, public IP, iPerf3 speed test, SSH, Telnet, discovery with Bonjour, site check), every calculator, vendor lookup, export / share, 8 languages, dark / light.
- **The public API cannot do** a Wi-Fi scan with channels, RSSI in dBm, channel, band, width or link rate. That affects Channels, the signal parts of Overview and Roaming, and the radio tools; they say "此设备不提供".
- **With the owner's profile (`hotspot-provider`)** the authentication extension (experiment A) may add a relative signal for the current network after a rejoin; whether the system calls it for a home WPA network is undocumented. No nearby list: the evaluation extension cannot export it [F1].
- **Needs an extra entitlement:** SSDP (`com.apple.developer.networking.multicast`). The Wi-Fi name needs `com.apple.developer.networking.wifi-info`.
- **Not implemented in this phase:** the AR survey (ARKit).
