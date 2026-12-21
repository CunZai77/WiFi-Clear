# Windows desktop feature coverage

The desktop UI reuses the Android dashboards, calculators, local tool history, survey workspaces and report views. The [Windows parity matrix](../PARITY.md) describes data sources and hardware limits. The desktop edition also provides the connection card and a Windows diagnostics panel.

| Workflow | Windows desktop behavior |
| --- | --- |
| Overview, channels, network list and details | Native WLAN snapshots, driver-observation ages, qualified channel estimates and local OUI lookup. Windows Location settings are available when access is denied. |
| Wi-Fi scans | Manual requests coalesce while a scan is running. Driver notification status and freshness are reported independently. |
| Network health | Gateway Ping and optional DNS and HTTPS probes. LAN throughput runs in Speed Test or acceptance. |
| Speed Test | Manual HTTPS download with a user-defined read limit, or a single TCP iPerf3 stream to a private LAN address via the verified MSYS2 client. |
| Public IP | On request, ipify provides the IP and ipwho.is estimates the location for that exact address. |
| Device finder and camera clues | Reachable unicast entries from the Windows neighbor cache. The explicit active browse reads supported mDNS and SSDP service advertisements on one physical interface. Vendor registration and advertisements are clues that require confirmation. |
| TCP connection check | One explicitly entered host and up to eight distinct, explicitly entered ports. |
| SSH and Telnet | The Windows optional client handles the entered host in a separate interactive console. In-window terminal rendering remains unavailable. |
| Roaming | Samples the Windows Wi-Fi adapter, records BSSID transitions and runs ICMP against the selected IPv4 destination. |
| Site survey and acceptance | Local floor plans and manually placed points. Acceptance records RSSI, Ping and optional HTTPS or LAN throughput. |
| Reports | Local history and UTF-8 exports through a Windows Save dialog, up to 10 MiB per file. |
| Mobile camera and AR workflows | Optical lens inspection and AR walking are unavailable. Manual floor-plan surveying remains available. |

Driver-dependent data such as channel width, detailed information elements and MLO association information may be unavailable. The Windows controls use the desktop layout, and unsupported controls are removed from the live UI.
