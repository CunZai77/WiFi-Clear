# Windows desktop integration

The desktop design was developed by Claude and integrated with the native host by Codex. The Windows build generates its UI from the Android assets with Windows-only bridge, adjustments and translations. Build from the repository root using Node.js and the pinned Microsoft WebView2 SDK.

    node windows/ui/build.cjs
    node windows/ui/build.cjs --check
    python3 windows/build.py --output build/windows-preview --webview-sdk /path/to/Microsoft.Web.WebView2.1.0.4370.26.nupkg --ui-assets windows/ui/app --tests

Extract the ZIP and keep the WebView2 loader beside WiFi-Clear.exe. Microsoft Evergreen supplies the desktop UI. On systems without a usable Runtime the app opens the native window, which can also be selected with `--native`.

The production bundle excludes the preview document, mock bridge and regression binaries. The [wire contract](WEBVIEW.md) lists supported native operations. The [parity matrix](PARITY.md) records UI adaptations and hardware limitations.

## Verification

- The build checks the x64 GUI PE type and the DllCharacteristics bits for ASLR, high-entropy VA, DEP and terminal-server awareness. Clang applies stack protection to the C and C++ application objects. The linker preserves its default PE subsystem version for loader compatibility.
- The Windows bridge unit test checks the exact origin, local paths, job data, reject cases, export frames and limits. The diagnostics binary exercises loopback ICMPv4 and ICMPv6, TCP, the test iPerf3 subprocess and a real 10 MiB file.
- The browser integration test renders the production asset bundle with a fixture transport and exercises the toolbox, floor-plan import and Windows message shapes. It stores screenshots in a local build directory.
- Microsoft Windows PE can verify native executable loading and Win32 fallback behavior. Evergreen rendering and native picker behavior require a supported Windows desktop. Actual scan timing, roaming and location consent require a physical WLAN adapter. [WebView2 supported environments](https://learn.microsoft.com/en-us/microsoft-edge/webview2/#supported-windows-versions)
