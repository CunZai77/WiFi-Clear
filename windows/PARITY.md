# Android to Windows feature matrix

Inventory from Android's Overview, Channels, Networks, Roaming and Toolbox pages, the 25 entries in `professional.js`, the suite and field workflows, and the native bridge in `MainActivity.java`. The baseline is Windows Preview 2. The adaptation column describes the Windows delivery path. The verification notes below record what actually ships in this workspace.

| Android feature | Preview 2 | Windows adaptation |
| --- | --- | --- |
| Overview and connection details | SSID, BSSID, quality, scan RSSI, channel, link speeds, security, IPv4 and gateways | Keep Native Wi-Fi and label live link data separately from scan observations. Include adapter, IPv6, DNS and prefixes through IP Helper. |
| Radio, PHY, MLO, channel widths and connection metadata | Basic PHY, channel and privacy | Display only fields Windows or a bounded IE parser can substantiate. Driver-specific MLO, radio chain and width details may be absent. |
| Nearby Wi-Fi, search, sort, bands, saved selection, AP detail and vendor labels | BSSID and available-network tables | Filter SSID, BSSID, vendor and band. Keep Windows signal ordering and use offline longest-prefix vendor matching. AP detail, custom sort and pinned selection belong to the design. |
| Scan permission, completion, cache and freshness | Request and wait for ACM completion, show cache status | Track request, subscription and notification outcomes independently. Treat BSS host timestamps as observation evidence. Windows may report cached or mixed results even after a completion event. |
| Channels, charts, overlay and two recommendations by band and width | Occupancy table and 2.4 GHz 1/6/11 shortlist | Provide occupancy data and graph. Preserve qualified estimates until reliable width data and regional eligibility are available. |
| Wi-Fi View and signal tone | Absent | Display a sampled link-quality chart and timestamp ages for individual scan observations. Audible guidance and persistent AP-specific trends remain open. |
| Roaming and diagnostic correlation | Absent | The connection result includes BSSID. Recording transitions and correlating them with Ping require additional WLAN monitoring and physical verification. |
| Continuous Ping, statistics, trend and history | Absent | Native ICMP, timestamps, explicit failure codes, cancellation, bounded history, CSV. |
| Tracert | Absent | Bounded IPv4 ICMP TTL path with per-hop results. |
| Connectivity suite and Network Health | DNS address lookup only | Resolve a user-selected endpoint, inspect the Windows best route, then run ICMP or one TCP connectivity check. IP configuration can also be read independently. Android's staged gateway, DNS, HTTPS and site checks remain open. |
| DNS records and resolver diagnostics | Host lookup only | Windows resolver plus typed A, AAAA, CNAME, MX, TXT, NS, SOA, SRV and PTR queries. |
| IPv4 subnet and IP type, local and public IP | IPv4 prefix | Extend offline subnet input to dotted masks. Separate local adapter details and address classification from opt-in public IP lookups. |
| Speed test and paired LAN benchmarks | Absent | User starts upload or download against an explicit iPerf3 server. A separately installed trusted Windows client can run under a bounded process. Public HTTP speed tests and automatic paired runs are separate work. |
| TCP port checks | Absent | One explicitly chosen endpoint and port per run for normal connectivity diagnostics. |
| Discovery, aliases and camera clues | Absent | Read the Windows local neighbor cache with address, interface, state and OUI results. Active discovery, service enumeration, camera clues and alias history remain open. |
| SSH and Telnet, terminal history and saved commands | Absent | Separate terminal integration. Preserve SSH host verification, never persist credentials, and explicitly document plaintext Telnet if brought over. |
| MAC lookup | Absent | Embedded Android OUI table with distinct unknown, multicast and locally administered outcomes. |
| PoE budget | Absent | Offline standard and supply calculator. Multi-device allocations remain a UI extension. |
| Bridge and Fresnel clearance | Absent | Offline path geometry and free-space loss from user-entered distance and frequency. |
| Camera storage, focal length and bandwidth | Absent | Offline engineering calculators are independent of camera hardware. |
| Camera optical review | Absent | Android-specific capture workflow. Windows camera adaptation needs a separate capability and permission model. |
| AP interference and local interference sampling | 2.4 GHz count estimate | Windows BSS overlap and occupancy estimates. A Wi-Fi NIC alone cannot characterize non-Wi-Fi spectrum or airtime. |
| Site acceptance and coverage projects | Absent | Native samples and probes can feed the report model. Project persistence, threshold checks and floor-plan UI remain open. |
| Site requirements worksheet | Absent | The Android worksheet for area, installation, application, capacity and power is portable as a local form. Project and export integration remain open. |
| Floor-plan/manual survey, attenuation | Absent | Manual surveyed points, floor plans, two-point loss and reports are portable workflow features. No Android project import or map editor in this pass. |
| AR Walk Survey, camera, pose and calibrated sensor readings | Absent | ARCore, mobile pose, camera overlays and Android calibration are unavailable through the Windows WLAN API. Honest unavailable state until a separately supported sensor stack exists, with manual surveying as the desktop counterpart. |
| Exports, reports, projects, tool history and glossary | Absent | Native tool result and Ping CSV exports. HTML report centre, JSON project exchange, glossary and cross-session history remain design and data work. |
| Settings, appearance and locales | System English, Simplified and Traditional Chinese | Add Windows UI language selection where implemented. Android supplies eight translation assets for the web design. Theme parity follows the design. |

## Windows integration

Window controls, localization and renderer state sit outside the feature APIs in `diagnostics.h` and `wlan.h`. The WebView2 host adapts these typed results to Android-compatible callbacks. The bridge adds explicit Windows scan, observation and route fields and omits readings Windows cannot supply. [WebView2 host and wire contract](WEBVIEW.md)

| Backend API | Mapping for the desktop host |
| --- | --- |
| `read_wifi(preferred, scan, link_only)` | `refresh` and `scan` return a typed snapshot. A native GUID selects the WLAN adapter. `link_only` skips BSS and IP reads for periodic samples. `Snapshot.scan`, `scan_error`, `scan_subscription_error`, `scan_wait_error`, `scan_reason`, `scan_observations` and `AccessPoint.age_ms` can accompany the existing connection and network fields. |
| `ping`, `trace`, `check_tcp` | Dispatch on a native worker thread. Translate `Probe.sequence`, `status`, optional `rtt_ms`, `address`, `time_ms` and `sent` into rows. A trace sequence is a TTL. Count zero requests continuous Ping. Set the job's atomic stop flag on Stop, view teardown or navigation. |
| `query_dns`, `read_ip_configuration`, `read_route`, `read_neighbors` | Read typed result structs and preserve native errors. The route is Windows' selected route to the resolved address. It does not bind other tools to the Wi-Fi dropdown adapter. Neighbor rows are passive cached observations. |
| `benchmark` | Native-only executable selection. The bridge supplies an explicit target, port, duration and direction. The request may use a host-held, user-approved binary path. Result includes a summary and intervals, and cancellation closes the process job. |
| `lookup_vendor`, `subnet`, `calculators.h` | Serve offline results with validated inputs. OUI manufacturer names are assignment holders, with explicit local and multicast flags available to the host. The web view may reuse Android's existing offline calculators. |
| `ping_csv`, `save_utf8` | Export structured Ping rows or tagged text through a native save action. The host selects the destination through a dialog. Publish status to the UI after write completion. |

WebView2 Evergreen requires an installed Runtime. Microsoft documents preinstallation on Windows 11 and broad coverage on Windows 10, with exceptions. Runtime detection and a native fallback preserve portable startup. A bundled Fixed Version has a larger payload and moves security updates to the packager. [Microsoft Runtime distribution guide](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)

Map a dedicated HTTPS app origin to packaged assets, deny cross-origin resource access, and keep user-writable configuration and exports outside that mapping. Verify the exact approved main document for each incoming message, deny external and frame navigation, cancel new windows and permission prompts, enforce local-only resource requests and a restrictive CSP, and expose a typed message allowlist with validated arguments and bounded cancellation. Keep host objects and arbitrary script, shell, URL and filesystem entry points off the bridge. Export through a native save dialog. [Microsoft WebView2 security guide](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/security)

The desktop host uses the same APIs as the Win32 fallback. The private preview integrates Claude's desktop UI with the restricted bridge. The separate embedded fixture exercises initialization and bridge behavior when a supported Windows Runtime is available. [Integrated preview coverage and pending checks](INTEGRATION.md)

## Verification scope

The local build exercises the existing Windows loader workaround with the default PE subsystem version and dynamic WLAN loading. The model and GUI regression binaries cover offline calculators, navigation and loopback diagnostics. The test-only iPerf executable checks command arguments, process handling, upload/download decoding and cancellation. A real iPerf3 client/server, a location-gated Windows 11 system and a physical adapter are needed to validate throughput, permission behavior and Realtek driver notification timing.
