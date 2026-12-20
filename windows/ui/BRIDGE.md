# Windows UI bridge

The desktop build assembles the Android assets with Windows-only adapters. It exposes a frozen `window.Android` compatibility object over WebView2 messaging at the exact local app document. See the [native host wire contract](../WEBVIEW.md) for operations, arguments and limits.

- `onNativeData` carries connection, nearby network and adapter details. Windows scan notification status and BSS timestamp freshness are separate. Fields unavailable to the host are absent.
- `onSuiteEvent` and `onProEvent` carry a native job ID, kind, type and typed rows. The Windows UI reuses the existing Android result views for health, acceptance, throughput, passive inventory and TCP checks.
- `onRoamEvent` carries session start, link samples, ICMP probes and the stopping reason. The shared roaming view identifies observed BSSID transitions.
- `openTerminal` launches the native Windows console with host, port, protocol and optional SSH username. Console input, credentials and remote terminal output never pass through the bridge.
- Report export transfers bounded UTF-8 chunks, then Windows presents the save dialog. Local floor-plan import uses the WebView2 file input with the existing image validation and scaling.
- The production renderer loads from EXE resources with a local-only content policy. The separate browser preview uses synthetic data and is excluded from the package.
