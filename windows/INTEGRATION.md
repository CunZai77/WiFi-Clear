# Windows desktop integration

The desktop design was developed by Claude and integrated with the native host by Codex. The Windows build generates its UI from the Android assets with Windows-only bridge, adjustments and translations. Build from the repository root using Node.js and the pinned Microsoft WebView2 SDK.

    node windows/ui/build.cjs
    node windows/ui/build.cjs --check
    python3 windows/build.py --output build/windows-preview --webview-sdk /path/to/Microsoft.Web.WebView2.1.0.4370.26.nupkg --ui-assets windows/ui/app --tests

Extract the ZIP and keep the WebView2 loader beside WiFi-Clear.exe. Microsoft Evergreen supplies the desktop UI. On systems without a usable Runtime the app opens the native window, which can also be selected with `--native`.

The production bundle excludes the preview document, mock bridge and regression binaries. The [wire contract](WEBVIEW.md) lists supported native operations. The [parity matrix](PARITY.md) records UI adaptations and hardware limitations.

## Verification

- Clang applies Control Flow Guard and stack protection to C and C++ application objects. The build checks the x64 GUI PE type, DllCharacteristics, DIR64 relocations, CFG load configuration and the valid-target table. It preserves subsystem version 6.0 for loader compatibility. Prebuilt libraries retain their own instrumentation. CFG enforcement depends on Windows policy and loader support. [Microsoft Control Flow Guard guidance](https://learn.microsoft.com/en-us/windows/win32/secbp/control-flow-guard)
- The Windows bridge unit test checks the exact origin, local paths, job data, reject cases, export frames and limits. The diagnostics binary exercises loopback ICMPv4 and ICMPv6, TCP, the test iPerf3 subprocess and a real 10 MiB file.
- The browser integration test renders the production asset bundle with a fixture transport and exercises the toolbox, floor-plan import and Windows message shapes. It stores screenshots in a local build directory.
- Microsoft Windows PE can verify native executable loading and Win32 fallback behavior. Evergreen rendering and native picker behavior require a supported Windows desktop. Actual scan timing, roaming and location consent require a physical WLAN adapter. [WebView2 supported environments](https://learn.microsoft.com/en-us/microsoft-edge/webview2/#supported-windows-versions)
- The native diagnostics tests cover SSDP response framing and cancellation before sending traffic. Full mDNS and SSDP browsing require an authorized LAN with a supported physical adapter. The desktop terminal uses the OS client and console. In-window terminal rendering would require a reviewed native VT renderer with ConPTY support on the Windows versions where it is offered. [Windows pseudoconsole](https://learn.microsoft.com/en-us/windows/console/creating-a-pseudoconsole-session)
