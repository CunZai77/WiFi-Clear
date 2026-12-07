# Windows private preview integration

The desktop UI came from Claude's local commit `0291ed416de1333ad615ca1e727e96eeb57440f8` on `CunZai77/windows-desktop-dashboard-ui`. Commit `a60c7c7` imported its complete `windows/ui/` tree byte-for-byte. The Windows worktree then added a small integration layer beside the original Android-derived UI. The Android source tree, Claude's worktree, and the mock screenshot gallery are unchanged.

Build from the repository root with Node.js and the pinned WebView2 SDK:

    node windows/ui/build.cjs
    node windows/ui/build.cjs --check
    python3 windows/build.py --output build/windows-preview --webview-sdk /path/to/Microsoft.Web.WebView2.1.0.4370.26.nupkg --ui-assets windows/ui/app --tests

Extract the ZIP and keep `WebView2Loader.dll` beside `WiFi-Clear.exe`. An available Microsoft Evergreen Runtime opens the desktop UI. The app falls back to the native window on missing Runtime or failed initialization. The `--native` argument also opens the fallback directly.

## Windows preview coverage

| Android feature group | Integrated Windows behavior |
| --- | --- |
| Overview, channels, nearby networks, scan age, details | Windows WLAN snapshot and cache status. Physical Windows 11 location consent, Realtek notifications and driver ages still require device tests. Protected BSS entries whose authentication type was not measured show Unknown. Channel widths, IE decoding and MLO fields require separate work. |
| Ping and Tracert | Continuous or finite ICMP with stop and history. Traceroute is IPv4. Probes follow the Windows routing table, which can select Ethernet or VPN. |
| Windows diagnostic disclosure | IP configuration, OS route selection, typed DNS, one explicitly selected TCP endpoint and port, and passive neighbor cache. The browser has no sweep or active discovery path. |
| MAC lookup and offline calculators | Existing MAC, IPv4 subnet, PoE, bridge, recording storage, focal length and bandwidth workflows. |
| Signal, surveys and field acceptance | Signal history, attenuation, cache-based overlap, local floor-plan JPEG/PNG import through the browser file picker, manual measurements, and bounded ICMP site checks. Service and throughput assessment stages are explicitly skipped in site checks. |
| iPerf3 | User selects a trusted Windows client. One stream and an explicit private IPv4 server. Live Windows throughput still needs verification. |
| Reports, history and exports | The UI keeps local data and uses native save dialogs on request. Copy and file exports remain user-initiated. |
| Roaming, audio signal guidance, public-IP services, bundled HTTPS downloads, AR, optical checks, terminals, active device or camera discovery | Unavailable in this preview. The live UI omits the corresponding entry points. The mock gallery retains the design references. |

## Bridge differences for Claude

`windows/ui/BRIDGE.md` is the original design contract. The implemented host contract is in [WEBVIEW.md](WEBVIEW.md). The host interprets a single TCP port, rejects ranges, uses a short active scan cooldown, reports unavailable WLAN fields as absent and follows system routing. Unsupported shell calls are absent from the page bridge. The production index selects the WebView bridge and shows a shell-required notice if opened as a normal web page. Packaging filters out `preview.html` and the mock bridge. Browser tests inject a separate fixture API into the real generated index to exercise rendering and message shapes.

The offline VM used for native regression is Microsoft Windows PE. It can verify executable loading, typed bridge decoding and fallback behavior. Windows PE is outside Microsoft's listed WebView2 operating systems. Native Evergreen controller rendering and physical WLAN behavior remain separate verification items. [Microsoft WebView2 supported environments](https://learn.microsoft.com/en-us/microsoft-edge/webview2/#supported-windows-versions)
