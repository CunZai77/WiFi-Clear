# iOS coverage

The iOS app shows the same pages as Android (`app/src/main/assets`, loaded in a WKWebView through the same `window.Android` bridge). This table lists each Android page and tool, the iOS interface that backs it, the entitlement or Info.plist key it needs, and what iOS cannot do.

**Status**
- **Yes**: works on iOS through public interfaces.
- **Partly**: the parts iOS allows work. The missing readings say "此设备不提供" (Not provided on this device) and are never estimated.
- **No**: impossible through public interfaces.

**Optional system Wi-Fi source.** Nearby networks, RSSI, channel and link rate go through a replaceable `RadioSource`.
- The default source is `UnavailableRadioSource`.
- If the signed app can use the system Wi-Fi manager (`MobileWiFi.framework`, opened at run time with `dlopen`/`dlsym`), `MobileWiFiRadioSource` feeds the same fields Android uses.
- That needs the system Wi-Fi entitlements in `WiFiClear-SystemWiFi.entitlements` and a provisioning profile that carries them.
- Whether a real device returns data is **unverified**. Open Settings → 权限与数据来源 on the phone to see the actual result.

## Pages

| Android page | iOS interface | Entitlement / Info.plist | Status |
| --- | --- | --- | --- |
| Overview: Wi-Fi name, BSSID | `NEHotspotNetwork.fetchCurrent` | `com.apple.developer.networking.wifi-info`; precise location permission (`NSLocationWhenInUseUsageDescription`) | Yes, with both. Without them: "Wi-Fi 名称读不到". |
| Overview: IP, gateway, DNS, connectivity | `getifaddrs` (en0), `sysctl(NET_RT_FLAGS)`, `res_getservers` (libresolv), `NWPathMonitor(.wifi)` | none | Yes. "Validated" means the Wi-Fi path is satisfied. iOS has no captive-portal or validation flag for apps. |
| Overview: manufacturer (OUI) | bundled `oui.tsv` | none | Yes (needs a BSSID). |
| Overview: signal, link rate, channel, band, width | none public | (optional source: system Wi-Fi entitlements) | Partly: "此设备不提供". |
| Overview: channel suggestion | needs a scan | (optional source) | Partly: explains that iOS gives no scan results. |
| Channels | needs a scan | (optional source) | No (public API). The page shows an explanation and a self-check button, not an empty chart. |
| Networks (nearby list, details) | needs a scan | (optional source) | No (public API). Same explanation. |
| Roaming monitor | `fetchCurrent` BSSID every 1 s, plus ping probes to the gateway | wifi-info + location | Partly: detects BSSID changes and probe loss or latency. No RSSI trend. |
| Settings: appearance, 8 languages, author | `overrideUserInterfaceStyle`, `traitCollection`, `Locale.preferredLanguages` | none | Yes |
| Settings: system settings | `UIApplication.openSettingsURLString` (the app's own page) | none | Yes |
| Settings: 权限与数据来源 (self-check) | `embedded.mobileprovision` parsing; `SecTaskCopyValueForEntitlement` (looked up at run time); `fetchCurrent`; radio source probe; SSDP send | none (shows what is present) | Yes (iOS only) |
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
- **The public API cannot do** a Wi-Fi scan, RSSI, channel, band, width or link rate. That affects Channels, Networks, the signal parts of Overview and Roaming, and the radio tools. Without a working system source they say "此设备不提供".
- **Needs an extra entitlement:** SSDP (`com.apple.developer.networking.multicast`). The Wi-Fi name needs `com.apple.developer.networking.wifi-info`.
- **Not implemented in this phase:** the AR survey (ARKit).
