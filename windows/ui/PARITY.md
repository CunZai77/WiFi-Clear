# Android → Windows feature table

Every page, tool and system feature of the Android app (1.2.0), and what the Windows desktop version does with it.

- **Same**: the same page and behaviour; the shell supplies the data through the bridge (`BRIDGE.md`).
- **Changed**: the feature is there, in a form that suits a desktop window or Windows.
- **Not on Windows**: left out, with the reason. Its entry is removed from the interface (`desktop.js`), so no empty entry or dead button remains.

The data column names the Windows source the shell uses. Readings the owner's PC already returned in the native test build are marked ✓.

## Pages

| Android | Windows | Data on Windows |
| --- | --- | --- |
| Overview: network name, state, band, Wi-Fi generation | Same | `WlanQueryInterface(current_connection)` ✓ SSID, BSSID, PHY |
| Overview: signal console (dBm, 60 s curve, five tiers, tone) | Same; on wide windows the curve spans the console | `wlan_intf_opcode_rssi` ✓ |
| Overview: link speed and current channel | Same | `ulRxRate`/`ulTxRate` ✓, channel ✓ |
| Overview: quick row (Ping, speed, rescan, health, roaming) | Same | — |
| Overview: channel suggestion | Same | scan list ✓ |
| Overview: nearby Wi-Fi (strongest four) | Same; two columns from 1500 px | scan list ✓ |
| Overview: connection details (tap the name) | Same, plus a **connection card** beside the console on wide windows: BSSID, protocol, channel and width, security, receive/transmit rate, IPv4, gateway, DNS | ✓ all except DNS (`GetAdaptersAddresses`) |
| Channels: 2.4 / 5 / 6 GHz charts, 5 GHz low / high zoom | Same | frequency ✓; width from HT/VHT/HE/EHT operation IEs |
| Channels: recommended channels and overlap ranking, tips, show / hide APs | Same | — |
| Nearby Wi-Fi: search, sort (signal / name / channel), band filter | Same; the sort control shows its label on desktop | — |
| Nearby Wi-Fi: current connection strip, older-result marks | Same | `ullHostTimestamp` for the age |
| Network details: identity, security, rates, INFO / OPER tabs, previous / next AP | **Changed**: on wide windows a panel docked to the right of the list (non-modal, so the list stays usable; Esc or ✕ closes it); a centred sheet on narrow windows | IE blob from `WlanGetNetworkBssList` (Windows returns the full IEs, as Android 11+ does) |
| Network details: MLO tab (Wi-Fi 7 links) | Same from the IEs (Basic Multi-Link, RNR); associated-link counts from Android 14's `getAssociatedMloLinks` have no public WLAN API equivalent and read "not provided" | IEs |
| Manufacturer (OUI) | Same | bundled `oui.tsv` |
| Roaming test | Same; the text says to carry the laptop | BSSID/RSSI every ~250 ms (`WlanQueryInterface`), roaming notifications, ICMP |
| Glossary | Same; wording says PC / adapter instead of phone | — |
| Settings: dark / light / follow system | Same; follows the Windows app mode; the title bar follows too | `__wificlearHost.dark` |
| Settings: eight languages, follow system | Same; follows the Windows display language | `GetUserPreferredUILanguages` |
| Settings: scan and permissions → system settings | **Changed**: opens Windows Location settings; the Android "Wi-Fi scan throttling" tip is removed (Windows has no such setting) | `ms-settings:` |
| Settings: author, version, privacy | Same, under an **About** heading with the Windows edition and licence lines | — |
| Export report | **Changed**: a Save dialog instead of the Android share sheet | `IFileSaveDialog` |
| Permission banner | **Changed**: asks for the Windows Location permission (Windows 11 24H2 needs it for BSSIDs and scan results) | `ms-settings:privacy-location` |
| Wi-Fi off banner | Same; opens Windows Wi-Fi settings | radio state ✓ |
| — | **New**: "no wireless adapter" state | `WlanEnumInterfaces` |
| — | **New**: "cached scan" tag when Windows answers from its BSS cache | `scan_fail` / timeout |
| Floating glass tab bar | **Changed**: sidebar navigation from 851 px; the phone tab bar below that (narrow windows) | — |
| Back key | **Changed**: Esc, Alt+←, the mouse back button and the ‹ button in the top bar go back one level; at the top level nothing happens (a phone would leave the app) | — |
| Rescan | Same, plus F5 / Ctrl+R; no cooldown | `WlanScan` ✓ |
| Edge-to-edge window insets | Not needed: a desktop window has no status or gesture bar | — |
| Basic view for old Android WebView | Not needed: WebView2 is evergreen | — |

## Toolbox

The toolbox keeps Android's categories (all, wireless, engineering, operations, security). On wide windows the tools are tiles in three or four columns, and a tool page has the tool list as a rail on its left.

| Tool (id) | Category | Windows | How |
| --- | --- | --- | --- |
| Device finder (`discovery`) | wireless | Same | ARP table, ping sweep, mDNS, SSDP, PTR |
| Hidden camera check (`cameras`) | security | **Changed**: LAN clues only | The optical bright-spot check is removed (below) |
| Attenuation test (`attenuation`) | wireless | Same | RSSI of the same AP at two points |
| AP interference test (`aptest`) | wireless | Same | repeated scans |
| Speed test (`speedtest`) | operations | Same | iPerf3 client (`libs/iperf` built for Windows), HTTPS download |
| Recording storage calculator (`storage`) | security | Same | page JS |
| Camera focal length (`focal`) | security | Same | page JS |
| Bandwidth calculator (`bandwidth`) | engineering | Same | page JS |
| Wi-Fi view (`wifiview`) | wireless | Same | scan list |
| Network health (`health`) | operations | Same | gateway / DNS / HTTPS probes |
| Site survey (`survey`) | wireless | Same | grid points with live RSSI, project workspace, acceptance items. Windows corrects its one-line description: Android's says "camera plane calibration, real AR track", which describes the walk test |
| Acceptance test (`acceptance`) | wireless | Same | RSSI, ping, iPerf3 |
| Coverage test (`coverage`) | wireless | Same | plan image (`pickPlanImage` → file dialog), points placed by hand, RSSI |
| Interference test (`interference`) | wireless | Same | scans |
| Public IP (`publicip`) | engineering | Same | HTTPS over the Wi-Fi adapter |
| MAC lookup (`mac`) | engineering | Same | `oui.tsv` |
| PoE calculator (`poe`) | engineering | Same | page JS |
| Bridge height calculator (`bridge`) | engineering | Same | page JS |
| Subnet calculator (`subnet`) | engineering | Same | page JS |
| Ping (`ping`) | operations | Same | `IcmpSendEcho2Ex` from the Wi-Fi address |
| Telnet (`telnet`) | operations | Same | TCP socket |
| SSH (`ssh`) | operations | Same | libssh2, password login, SHA-256 host key |
| Tracert (`trace`) | operations | Same | ICMP with increasing TTL |
| Port scan (`ports`) | operations | Same | non-blocking TCP connect |
| Tool history, report centre | — | Same | page storage; exports through Save dialogs |
| Walk test (`walk`) | wireless | **Not on Windows** | It is the camera AR survey (`SurveyActivity`): ARCore plane detection and pose tracking through a phone's rear camera while walking. A PC has no ARCore and no pose tracking, so a track cannot be measured. Measuring by hand remains in Site survey and Coverage test. Removed from the tool list, the toolbox quick row and the tool rail. |
| Optical camera check (inside `cameras`) | security | **Not on Windows** | It looks for lens glints with the phone's rear camera and flash (`CameraReviewActivity`). A laptop webcam faces the user and has no flash. The button is removed; the LAN part of the tool stays. |

## Summary

All four primary pages, the settings, export and 24 of the 25 tools work on Windows with the readings the native test build already returned (SSID, BSSID, RSSI, channel, frequency, PHY, security, rates, IPv4, gateway, nearby list). One tool and one tool action are left out: the AR walk test and the optical camera check both need a phone's rear camera and AR tracking. The Windows version adds three things a desktop needs: a no-adapter state, a cached-scan tag and a connection card on the overview.
