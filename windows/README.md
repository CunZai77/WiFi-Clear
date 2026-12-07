# WiFi Clear · Windows Preview 2

This portable desktop preview targets Windows 10 version 1607 or later and Windows 11 on x64. Extract the ZIP, then double-click **WiFi-Clear.exe**. The EXE runs as a standard user, requires no installation or separate runtime, and is unsigned. Windows SmartScreen or your organization's policy may restrict unsigned apps.

To verify a download, run `Get-FileHash .\WiFi-Clear.exe -Algorithm SHA256` in PowerShell from the extracted folder and compare it with the provided EXE checksum.

The desktop interface uses native Win32 controls with the project icon and colors. Wi-Fi features use the WLAN component in Windows. If it fails to load, the window and its DNS and subnet tools remain available.

- **Overview** reads the selected adapter and current link. It shows the SSID, BSSID, signal quality, link rates, security, and IPv4 address and gateway when Windows provides them. RSSI and frequency come from the matching Windows scan entry.
- **Nearby Wi-Fi** switches between individual access points (BSSID, RSSI and frequency) and Windows' available network list (SSID, security and signal quality).
- **Channels** groups unique BSSIDs by reported frequency and shows the strongest RSSI. It also ranks 2.4 GHz channels 1, 6 and 11 by the count of visible BSSIDs within approximately one 22 MHz channel width of each candidate. It cannot infer channel widths, airtime, non-Wi-Fi interference, or regulatory eligibility.
- **Tools** provides a DNS lookup via the Windows resolver and an offline IPv4 CIDR calculator.

Select the Wi-Fi adapter in the dropdown, then use **Refresh** to read the Windows cache or **Rescan Wi-Fi** to request a driver scan. If Windows denies access, use **Location settings** to turn on Location services and allow desktop app access where offered, then refresh. If the adapter or radio is disabled, check **Wi-Fi settings**, Airplane mode and the adapter's hardware switch. If Windows reports a service error, use **Services** to start **WLAN AutoConfig**, then refresh.

The interface follows English or the Windows Simplified or Traditional Chinese UI language. Other Windows UI languages use English. This preview omits live history, continuous ping, iPerf3, surveys and AR, network discovery tools, exports, and the rest of the Android toolbox.

## Source and build

Based on upstream main at aae42b0. Build with Python 3, the UCRT distribution of LLVM-MinGW (Clang, LLD and LLVM windres) on PATH, and ImageMagick with SVG support. From the repository root, run:

    python3 windows/build.py

The EXE, ZIP and SHA-256 sidecars are emitted under output/windows/preview2. The ZIP contains this guide and the upstream license and notice.

The portable model test and GUI smoke test can be built from the repository root:

    c++ -std=c++17 windows/tests/model_test.cpp -o build/wifi-clear-model-test
    x86_64-w64-mingw32-clang++ -std=c++17 -static -municode windows/tests/smoke.cpp -o build/wifi-clear-smoke.exe

Create the build directory if needed. Run the model test on the build host and run the smoke test with the full EXE path as its only argument on Windows or Wine.

Windows may apply location privacy rules to the current connection, available networks, individual access points and scan requests. WiFi Clear subscribes to ACM scan completion notifications and shows when completion is unconfirmed. [Microsoft Wi-Fi and location changes](https://learn.microsoft.com/en-us/windows/win32/nativewifi/wi-fi-access-location-changes) · [Microsoft WlanScan documentation](https://learn.microsoft.com/en-us/windows/win32/api/wlanapi/nf-wlanapi-wlanscan) · [Microsoft WlanGetNetworkBssList documentation](https://learn.microsoft.com/en-us/windows/win32/api/wlanapi/nf-wlanapi-wlangetnetworkbsslist)

Copyright 2026 CunZai77 (https://github.com/CunZai77/WiFi-Clear). PolyForm Noncommercial License 1.0.0.
