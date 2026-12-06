# iOS coverage

The iOS app shows the same pages as Android (`app/src/main/assets`, loaded in a WKWebView through the same `window.Android` bridge). This table lists each Android page and tool, the iOS interface that backs it, the entitlement or Info.plist key it needs, and what iOS cannot do.

**Status**
- **Yes**: works on iOS through public interfaces.
- **Partly**: the parts iOS allows work. The missing readings say "此设备不提供" (Not provided on this device) and are never estimated.
- **No**: impossible through public interfaces.

**Replaceable radio source.** Nearby networks, signal, channel and link rate go through `RadioSource`:
- `MobileWiFiRadioSource` (MobileWiFi.framework via `dlopen`/`dlsym`) when the system Wi-Fi manager answers. On the owner's phone (test build 1) every symbol resolved, but `WiFiManagerClientCopyDevices` returned no device: the profile has no `com.apple.wifi.manager-access`.
- Otherwise `HotspotRadioSource` (test build 2). It feeds what the iOS hotspot interfaces hand over: SSID, BSSID, relative `signalStrength` (0–1, shown as %, not dBm) and `isSecure`. There is never a channel, band, width or rate in `NEHotspotNetwork`. Until the system hands something over, every reading says "此设备不提供".

**Hotspot interfaces (test build 2).**
- `hotspot-provider` (a value of `com.apple.developer.networking.networkextension`) = iOS 26 hotspot helper app extensions: `NEHotspotManager` plus an `NEHotspotEvaluationProvider` and an `NEHotspotAuthenticationProvider` ExtensionKit extension (points `com.apple.networkextension.hotspot-evaluation` / `-authentication`).
- The evaluation provider may get `filterScanList` (the nearby list, typically while Settings > Wi-Fi is open) and `evaluate`. Apple DTS says on the forums that it also needs `com.apple.developer.networking.HotspotHelper`, which this profile lacks, so the list is expected to stay empty.
- The authentication provider gets `authenticate` / `maintain` for SSIDs in `evaluatedSSIDs` (the current network, added when the user turns the extensions on). That is the realistic source of a relative signal for the current network with this profile. Unverified until the owner tries it.
- `NEHotspotHelper.register` (deprecated in iOS 26) needs `com.apple.developer.networking.HotspotHelper`. With this profile it returns false; it is probed only.
- `NEHotspotConfigurationManager` (HotspotConfiguration) only lists networks the app itself configured: no nearby data.

## Pages

| Android page | iOS interface | Entitlement / Info.plist | Status |
| --- | --- | --- | --- |
| Overview: Wi-Fi name, BSSID, security type | `NEHotspotNetwork.fetchCurrent` (Apple: fills SSID, BSSID and security type only) | `com.apple.developer.networking.wifi-info`; precise location permission (`NSLocationWhenInUseUsageDescription`) | Yes, confirmed on the owner's phone (test build 1). Without them: "Wi-Fi 名称读不到". |
| Overview: IP, gateway, DNS, connectivity | `getifaddrs` (en0), `sysctl(NET_RT_FLAGS)`, `res_getservers` (libresolv), `NWPathMonitor(.wifi)` | none | Yes. "Validated" means the Wi-Fi path is satisfied. iOS has no captive-portal or validation flag for apps. |
| Overview: manufacturer (OUI) | bundled `oui.tsv`, looked up from the fetchCurrent BSSID | none | Yes: shown in the header line and the connection details. |
| Overview: signal | hotspot authentication / evaluation extension or NEHotspotHelper (`signalStrength` 0–1) | `networkextension: hotspot-provider` (+ HotspotHelper for the evaluation list) | Partly: a relative % once an extension has reported the current BSSID; never dBm. Otherwise "此设备不提供". |
| Overview: link rate, channel, band, width | none public (MobileWiFi with `com.apple.wifi.manager-access`) | not in this profile | No: "此设备不提供". |
| Overview: channel suggestion | needs a scan | (optional source) | Partly: explains that iOS gives no scan results. |
| Channels | needs a scan with frequencies | (MobileWiFi only) | No. The hotspot list has no channel; the page says so and links to the self-check. |
| Networks (nearby list, details) | evaluation extension `filterScanList` or NEHotspotHelper | hotspot-provider (+ HotspotHelper per Apple DTS) | Partly at best: name, BSSID, relative %, secure, no channel. Expected empty with this profile; otherwise the explanation. |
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
- **With the owner's profile (`hotspot-provider`)** the iOS 26 hotspot extensions may add a relative signal for the current network and, if Apple allows the evaluation provider without HotspotHelper, a nearby list without channels. Unverified on a device.
- **Needs an extra entitlement:** SSDP (`com.apple.developer.networking.multicast`). The Wi-Fi name needs `com.apple.developer.networking.wifi-info`.
- **Not implemented in this phase:** the AR survey (ARKit).
