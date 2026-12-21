# WiFi Clear · Windows parity development build

This portable desktop preview targets Windows 10 version 1607 or later and Windows 11 on x64. Extract the ZIP, keep the loader beside **WiFi-Clear.exe**, then open the EXE. Microsoft Evergreen WebView2 opens the desktop toolbox. The app can fall back to its Win32 interface. The unsigned EXE runs as a standard user.

To verify a download, run `Get-FileHash .\WiFi-Clear.exe -Algorithm SHA256` in PowerShell from the extracted folder and compare it with the provided EXE checksum.

The native Win32 interface is the fallback for the separate desktop design. Wi-Fi reads use Windows Native Wi-Fi. If the service or component is unavailable, the diagnostics and calculators remain usable.

- **Overview** shows the current link, samples the driver-reported quality while the page is open and separates link RSSI from matching BSS observations.
- **Nearby Wi-Fi** shows BSSID observations or Windows' SSID list. Search by SSID, BSSID or offline manufacturer label in BSSID mode. Filter by band and check the age of each BSS observation at the last cache read.
- **Channels** plots unique BSSID counts by received frequency and shows strongest RSSI in the table. The 2.4 GHz 1/6/11 shortlist uses an approximately 22 MHz overlap estimate from the visible APs. Channel width, airtime, non-Wi-Fi interference and regulatory eligibility require other data.
- **Tools** provides Windows hostname resolution and an IPv4 subnet calculator accepting CIDR or a contiguous dotted mask. Select **More diagnostics** for continuous IPv4/IPv6 Ping, IPv4 traceroute, a single-endpoint TCP check, typed DNS, adapter IP details, passive neighbor cache, MAC and IPv4 classification, and engineering calculators. Ping retains the most recent 2,048 observations for the current run and plots the most recent 120. Export Ping or trace as CSV and other diagnostic results as text.
- **Desktop toolbox** checks DNS, gateway Ping and a selected HTTPS endpoint, records roaming sessions, and runs acceptance measurements with optional HTTPS and LAN throughput stages. When you start a public IP lookup, ipify reports the exit IP and ipwho.is estimates its location and ISP. The IP remains visible if the second request fails. Speed Test opens in the no-install HTTPS mode. The visible default, `https://speed.cloudflare.com/__down?bytes=8388608`, requests 8 MiB and is editable. The test reports partial bytes if the deadline interrupts it. If Windows blocks a redirect, enter the final HTTPS URL directly. [Cloudflare measurement endpoint](https://github.com/cloudflare/speedtest/blob/main/README.md)
- **LAN inventory** reads reachable unicast neighbor-cache entries on active physical Wi-Fi or Ethernet interfaces. **Browse authorized LAN services** runs a separate two-second mDNS and SSDP browse on the connected Wi-Fi adapter or sole eligible physical adapter with a private IPv4 address. It presents observed advertisements separately and leaves any advertised URLs unopened. Camera vendor and advertising clues need independent confirmation.
- **TCP connection check** connects to one expressly entered host and up to eight distinct ports. **SSH** and **Telnet** open the corresponding Windows optional client for the entered host. The OS console handles terminal input and SSH host keys. Telnet sends plaintext. An embedded terminal requires a native VT renderer and a supported ConPTY host.
- **Reports** use a Windows save dialog and support up to 10 MiB per file, including the security header added to HTML reports.

Select the Wi-Fi adapter in the dropdown, then use **Refresh** to read the Windows cache or **Rescan Wi-Fi** to request a driver scan. If Windows denies access, use **Location settings** to turn on Location services and allow desktop app access where offered, then refresh. If the adapter or radio is disabled, check **Wi-Fi settings**, Airplane mode and the adapter's hardware switch. If Windows reports a service error, use **Services** to start **WLAN AutoConfig**, then refresh.

**Language** offers system, English, Simplified Chinese and Traditional Chinese. Reopen the app after changing the preference. See [the parity matrix](PARITY.md) for the Android inventory and remaining Windows work.

## Source and build

Build with Python 3 and the UCRT distribution of LLVM-MinGW (Clang, LLD and LLVM windres) on PATH. The build uses the committed Windows ICO. From the repository root, run:

    python3 windows/build.py

The EXE, ZIP and SHA-256 sidecars are emitted under `output/windows/parity-dev`. Use `--output` for a separate local test directory.

The optional [WebView2 development host](WEBVIEW.md) uses bundled assets and the same native APIs. The default command above produces the Win32 build.

Add `--tests` to build separate Windows model, GUI and diagnostics tests outside the ZIP. From an English Windows session, run:

    .\tests\model_test.exe
    .\tests\smoke.exe $PWD\WiFi-Clear.exe 127.0.0.1
    .\tests\diagnostics_test.exe $PWD\tests\iperf3.exe

The test iPerf3 executable is a process/JSON fixture. For live LAN throughput, explicitly select the installed x64 `usr\bin\iperf3.exe` from a fixed drive for each run. Obtain these matching versions through MSYS2 package signature validation. The app verifies the executable and both DLLs and stages only those verified bytes in a fresh local directory. The ZIP contains the parser and license. The MSYS2 binaries come from MSYS2. If installed versions differ, the built-in HTTPS test remains available.

| Installed package | License | Package SHA-256 |
| --- | --- | --- |
| [iperf3 3.22.1-1](https://packages.msys2.org/packages/iperf3?repo=msys&variant=x86_64) | BSD-3-Clause-LBNL | `e426e7560c67e8ed8aa53dc587eb6c03cb8c174b5ae136d6d5d8709993561cb1` |
| [msys2-runtime 3.6.12-1](https://packages.msys2.org/packages/msys2-runtime?variant=x86_64) | GPL-3.0-or-later | `c0dbaa624e29be6d08cf5c65609dca6c749431109e4572bf446a3ca9b4c4fd7c` |
| [libopenssl 4.1.1-2](https://packages.msys2.org/packages/libopenssl?variant=x86_64) | Apache-2.0 | `e232866ef266293ad0ec35e8281a783a91edba95427395454b21405d5615b361` |

The desktop tests one TCP stream with an explicit private IPv4 server, port and duration.

## Windows contributors

- CunZai77 leads the project and tested the Windows dashboard on real hardware.
- Claude (Anthropic) designed the Android-derived dashboard and worked on the Windows visual assets.
- GPT (OpenAI Codex) implemented Windows diagnostics, WebView2 hosting and integration, and DPI-aware window icon selection.

Windows may apply location privacy rules to the current connection, available networks, APs and scan requests. The app reports ACM completion, failure, or an unconfirmed request and counts BSS records with driver timestamps since the request. A completion event covers the adapter, with no request ID. The cache can contain a mixture of old and recent observations. A missing or invalid host timestamp appears as an unknown age. [Microsoft Wi-Fi and location changes](https://learn.microsoft.com/en-us/windows/win32/nativewifi/wi-fi-access-location-changes) · [Microsoft WlanScan](https://learn.microsoft.com/en-us/windows/win32/api/wlanapi/nf-wlanapi-wlanscan) · [Microsoft WLAN BSS timestamps](https://learn.microsoft.com/en-us/windows/win32/api/wlanapi/ns-wlanapi-wlan_bss_entry)

Copyright 2026 CunZai77 (https://github.com/CunZai77/WiFi-Clear). PolyForm Noncommercial License 1.0.0.
