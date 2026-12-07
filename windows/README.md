# WiFi Clear · Windows parity development build

This portable desktop preview targets Windows 10 version 1607 or later and Windows 11 on x64. Extract the ZIP, then double-click **WiFi-Clear.exe**. The EXE runs as a standard user, requires no installation or separate runtime, and is unsigned. Windows SmartScreen or your organization's policy may restrict unsigned apps.

To verify a download, run `Get-FileHash .\WiFi-Clear.exe -Algorithm SHA256` in PowerShell from the extracted folder and compare it with the provided EXE checksum.

The native Win32 interface is the fallback for the separate desktop design. Wi-Fi reads use Windows Native Wi-Fi. If the service or component is unavailable, the diagnostics and calculators remain usable.

- **Overview** shows the current link, samples the driver-reported quality while the page is open and separates link RSSI from matching BSS observations.
- **Nearby Wi-Fi** shows BSSID observations or Windows' SSID list. Search by SSID, BSSID or offline manufacturer label in BSSID mode. Filter by band and check the age of each BSS observation at the last cache read.
- **Channels** plots unique BSSID counts by received frequency and shows strongest RSSI in the table. The 2.4 GHz 1/6/11 shortlist uses an approximately 22 MHz overlap estimate from the visible APs. Channel width, airtime, non-Wi-Fi interference and regulatory eligibility require other data.
- **Tools** provides Windows hostname resolution and an IPv4 subnet calculator accepting CIDR or a contiguous dotted mask. Select **More diagnostics** for continuous IPv4/IPv6 Ping, IPv4 traceroute, a single-endpoint TCP check, typed DNS, adapter IP details, passive neighbor cache, MAC and IPv4 classification, and engineering calculators. Ping retains the most recent 2,048 observations for the current run and plots the most recent 120. Export Ping or trace as CSV and other diagnostic results as text.
- **iPerf3** upload and download run for 10 seconds against the specified server and port. Select an installed, trusted native Windows `iperf3.exe` when starting. The ZIP contains the result parser and its license. The iPerf3 executable and server are separate.

Select the Wi-Fi adapter in the dropdown, then use **Refresh** to read the Windows cache or **Rescan Wi-Fi** to request a driver scan. If Windows denies access, use **Location settings** to turn on Location services and allow desktop app access where offered, then refresh. If the adapter or radio is disabled, check **Wi-Fi settings**, Airplane mode and the adapter's hardware switch. If Windows reports a service error, use **Services** to start **WLAN AutoConfig**, then refresh.

**Language** offers system, English, Simplified Chinese and Traditional Chinese. Reopen the app after changing the preference. See [the parity matrix](PARITY.md) for the Android inventory and remaining Windows work.

## Source and build

Based on upstream main at aae42b0. Build with Python 3 and the UCRT distribution of LLVM-MinGW (Clang, LLD and LLVM windres) on PATH. The build uses the committed Windows ICO. From the repository root, run:

    python3 windows/build.py

The EXE, ZIP and SHA-256 sidecars are emitted under `output/windows/parity-dev`. Use `--output` for a separate local test directory.

The optional [WebView2 development host](WEBVIEW.md) uses bundled assets and the same native APIs. The default command above produces the Win32 build.

Add `--tests` to build separate Windows model, GUI and diagnostics tests outside the ZIP. From an English Windows session, run:

    .\tests\model_test.exe
    .\tests\smoke.exe $PWD\WiFi-Clear.exe 127.0.0.1
    .\tests\diagnostics_test.exe $PWD\tests\iperf3.exe

The test iPerf3 executable is a process/JSON fixture. The real throughput test requires a live iPerf3 client and server.

## Windows contributors

- CunZai77 leads the project and tested the Windows dashboard on real hardware.
- Claude (Anthropic) designed the Android-derived dashboard and worked on the Windows visual assets.
- GPT (OpenAI Codex) implemented Windows diagnostics, WebView2 hosting and integration, and DPI-aware window icon selection.

Windows may apply location privacy rules to the current connection, available networks, APs and scan requests. The app reports ACM completion, failure, or an unconfirmed request and counts BSS records with driver timestamps since the request. A completion event covers the adapter, with no request ID. The cache can contain a mixture of old and recent observations. A missing or invalid host timestamp appears as an unknown age. [Microsoft Wi-Fi and location changes](https://learn.microsoft.com/en-us/windows/win32/nativewifi/wi-fi-access-location-changes) · [Microsoft WlanScan](https://learn.microsoft.com/en-us/windows/win32/api/wlanapi/nf-wlanapi-wlanscan) · [Microsoft WLAN BSS timestamps](https://learn.microsoft.com/en-us/windows/win32/api/wlanapi/ns-wlanapi-wlan_bss_entry)

Copyright 2026 CunZai77 (https://github.com/CunZai77/WiFi-Clear). PolyForm Noncommercial License 1.0.0.
