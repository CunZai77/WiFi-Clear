# Windows WebView2 host

The desktop host runs only bundled web assets. The Win32 application remains available when the WebView2 Runtime is absent or initialization fails, or when started with `--native`. The host has no runtime installer and launches no update process. On Windows with Microsoft Evergreen installed, the installed Runtime supplies the browser components. Microsoft manages its own Runtime updates. The bundled page loads offline. Explicit native diagnostic requests can contact the selected endpoint.

Use the stable x64 loader and C++ header from the pinned Microsoft.Web.WebView2 1.0.4370.26 NuGet package. The SDK SHA-256 is checked by the build. [Official NuGet package](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4370.26) · [Microsoft distribution guide](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)

    python3 windows/build.py --output build/windows-webview --webview-sdk /path/to/Microsoft.Web.WebView2.1.0.4370.26.nupkg --webview-fixture --tests

Extract the ZIP. Run `WiFi-Clear.exe --webview-fixture` with the Runtime installed for the local host fixture. Running the fixture build with no argument opens the native app directly. The fixture uses the actual native bridge and local loopback only. Its output ends in `WEBVIEW_FIXTURE_PASS` when all assertions complete. Run `tests\bridge_test.exe` for the transport-independent protocol assertions.

On a Windows desktop with an installed Runtime, `tests\smoke.exe C:\path\WiFi-Clear.exe 127.0.0.1 --expect-webview` checks the fixture result and clean exit. With the Runtime absent, run the same command with `--expect-fallback` to verify the Win32 tools are still usable.

For the integrated private preview, generate the assets and use `--ui-assets windows/ui/app` instead of `--webview-fixture`. The build packages `index.html` and approved static resources as EXE resources and excludes the mock bridge and preview documents. The EXE and loader DLL go side by side. The compatibility baseline remains the native build without `--webview-sdk`. [Integrated preview coverage](INTEGRATION.md)

## Wire contract

The opening document is `https://app.wificlear/index.html`. The page uses `chrome.webview.postMessage({m:"method",a:[...]})`. Operations that match Android's `startSuite` and `runProfessional` receive a single JSON configuration string. The host returns `{"event":"callback","data":value}` via `PostWebMessageAsJson`. Startup injecting the host settings seed is the only script injection. Native results are JSON data.

| Operation | Protocol and limits |
| --- | --- |
| `refresh`, `scan` | Zero arguments. Receive `onNativeData` with Android-compatible connection and network keys and `adapter` and `windowsScan` Windows diagnostics. Entries without a valid driver age omit it. A visible window refreshes from cache every three seconds. Scans have a five-second cooldown. |
| `startSuite`, `runProfessional` | One typed job. Ping accepts count 0–10,000, interval 200–5,000 ms, timeout 100–5,000 ms, and payload 16–1,464 bytes. Trace accepts up to 30 IPv4 hops. TCP accepts exactly one port. DNS allows A, AAAA, CNAME, NS, MX, TXT, PTR, SOA or SRV. Route, IP configuration and passive neighbors are read-only. iPerf3 supports one stream with bounded time, a literal private or link-local IPv4 target and a native client picker. |
| `stopSuite`, `stopProfessional` | Zero arguments and only cancel the matching job. Minimizing and losing the web view also request cancellation. One diagnostic at a time. A pending system DNS call may finish after cancellation and its result is suppressed. |
| `openSettings`, `requestPermissions` | Three fixed Windows settings destinations. No web-supplied URI, shell arguments or executable path. |
| `isSystemDark`, `systemLanguages` | Read-only synchronous compatibility methods implemented on the page from the injected state. `applyAppearance` and `applyLanguage` return state updates. The page persists its own preferences. |
| `lookupMac`, `copyText` | Offline cached registry lookup and bounded Unicode clipboard writes. |
| `share`, `exportCSV`, `exportProject`, `exportFieldReport` | Bounded text with a native Save dialog. HTML export adds a restrictive CSP. The renderer supplies no filesystem path. |

Job events use `onProEvent` or `onSuiteEvent` with a host-generated string ID, `type` of start, row or done, `kind` and operation data. Failing validation of a recognized job emits `onProFailed` or `onSuiteFailed` and `onNativeError`. Unsupported kinds such as SSH, Telnet, range scans, public-IP services and Android survey/AR are outside the host allowlist.

The host checks both the exact sender document and the active URI before dispatching. It cancels frame navigation, unrelated navigation, popups, external schemes, downloads and permission requests. Every resource request source is filtered. The host serves only manifest entries from EXE resources with a restrictive CSP, including a page policy that forbids network connections, frames, workers and executable objects. The data directory is under local app data and contains browser settings and page storage, separate from the bundle. No filesystem mapping, host object, generic COM invocation or generic process handler is exposed. [Microsoft WebView2 security guidance](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/security)

The integrated UI exposes implemented host operations and uses a renderer file picker for local floor-plan images. Field acceptance uses bounded ICMP and marks the service and throughput stages as skipped. HTTPS, public-IP services, roaming, tone, AR, terminal jobs and active discovery remain unavailable. Native probes follow Windows routing. Protected BSS entries carry `privacy:true` and `securityKnown:false` when an authentication type was unavailable, and the live UI shows Unknown. BSS widths, max link rates and MLO metadata are omitted until measured. A Windows desktop Runtime smoke test and physical WLAN verification remain pending.
