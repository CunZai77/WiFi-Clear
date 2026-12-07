# Bridge contract: Windows shell ↔ interface

The Windows interface is the Android interface (`app/src/main/assets`) plus a desktop layer. It talks to native code through the same `window.Android` object the Android app (`@JavascriptInterface` in `MainActivity.java`) and the iOS app (`ios/WiFiClear/Bridge/Bridge.swift` on the `ios/app` branch) provide. Same method names, same arguments, same JSON. Where a field or a behaviour differs on Windows, this file says so.

`app/windows/bridge-webview2.js` builds `window.Android` on top of WebView2 messaging. The shell does not build that object itself. It does four things:

1. **Before navigation**, inject the start-up state with `AddScriptToExecuteOnDocumentCreatedAsync`:
   ```js
   window.__wificlearHost = {"dark": true, "languages": "zh-CN,en-US", "version": "1.2.0", "os": "10.0.26100"};
   ```
   `dark`: Windows app mode is dark (`HKCU\...\Themes\Personalize\AppsUseLightTheme == 0`, or `UISettings` foreground colour). `languages`: the user's display languages, comma-separated BCP 47 tags, most preferred first (`GetUserPreferredUILanguages`). These two answer `isSystemDark()` and `systemLanguages()`, which must return at once.
2. **Receive calls**: `WebMessageReceived` gets `{"m": "<method>", "a": [<arguments>]}`, read with `WebMessageAsJson`. Ignore unknown methods and messages from any origin other than the app's own virtual host.
3. **Send data and events**: `PostWebMessageAsJson({"event": "<callback>", "data": <value>})`. The page calls `window[callback](data)`. Only `on…` callbacks and `appBack` are accepted. `ExecuteScriptAsync("window.onNativeData && window.onNativeData(<json>)")`, as Android does, also works.
4. **Send state changes**: `{"event": "state", "data": {"dark": false}}` when the app theme changes, `{"event": "state", "data": {"languages": "en-US"}}` when the display language changes. The page follows them when the user chose "follow system".

Run every long task (scan, ping, port scan, iPerf3, SSH…) off the UI thread. Post results back on it.

## Methods (page → shell)

| Method | Arguments | What the shell does | Answer |
| --- | --- | --- | --- |
| `refresh` | none | Called once when the page has loaded. Publish a snapshot immediately, then every 3 s while the window is not minimized (Android publishes on a 3 s timer). | `onNativeData` |
| `scan` | none | `WlanScan` on the Wi-Fi interface, then publish with `scanState:"scanning"`. On `wlan_notification_acm_scan_complete`, read `WlanGetNetworkBssList` and publish with `scanState:"idle"`. On `scan_fail`, or no notification after 10 s, publish the BSS list Windows still holds, with `scanState:"failed"` and a `message` saying the list is cached. **No cooldown**: every call starts a scan. A call while a scan is running is ignored. | `onNativeData` (+ `onNativeError` on failure) |
| `requestPermissions` | none | Open `ms-settings:privacy-location` (Windows 11 24H2 and later need Location for BSSID and scan results). | none |
| `openSettings` | `"wifi-settings"` \| `"location-settings"` \| `"app-settings"` | `ms-settings:network-wifi` (also used when no adapter is found), `ms-settings:privacy-location`, `ms-settings:privacy-location` for app settings. | none |
| `share` | report text | Save dialog (`IFileSaveDialog`, `.txt`, default name `WiFi-Clear-report-<yyyyMMdd-HHmm>.txt`). | none |
| `copyText` | text | Put the text on the clipboard (`CF_UNICODETEXT`). | none |
| `exportCSV` / `exportProject` / `exportFieldReport` | text (≤ 10 MB) | Save dialog for `.csv`, `.json` or `.html` (UTF-8 with BOM for CSV so Excel reads Chinese). | `onNativeError(text)` on failure |
| `pickPlanImage` | none | Open dialog for PNG/JPEG. Scale the image so its long side is at most 2048 px, then answer with a `data:image/jpeg;base64,…` URL (quality 0.85). Refuse while a test runs. | `onPlanImage(dataUrl)` |
| `applyAppearance` | `"system"` \| `"light"` \| `"dark"` | Match the title bar: `DwmSetWindowAttribute(DWMWA_USE_IMMERSIVE_DARK_MODE)`, and on Windows 11 `DWMWA_CAPTION_COLOR` = `#D8F0D6` light / `#15281B` dark (the page's top mist colour) and `DWMWA_TEXT_COLOR` = `#141C17` / `#EEF3EF`. Set the WebView2 `DefaultBackgroundColor` to `#F3F7F4` / `#0C100E` so no white flash appears. | none |
| `applyLanguage` | `"system"` or a language code | Remember it for native strings (dialog titles, error messages). | none |
| `signalTone` | RSSI (int) | One 80 ms beep, at most every 2.5 s, only while the window is visible: a high acknowledge tone at ≥ −60 dBm, a plain beep at ≥ −80 dBm, a low tone below (Android uses ToneGenerator ACK / BEEP / NACK). Ignore values outside −110…−10. | none |
| `runProfessional` | JSON config (see below) | Start one network tool. Refuse if another test runs. | `onProEvent`, `onProFailed` |
| `stopProfessional` | none | Stop it; send `done` with the reason. | `onProEvent` |
| `sendTerminal` | one line | Send to the open SSH/Telnet session. | `onProEvent` rows |
| `startSuite` | JSON config | Start ping / health / speed / ports / ipquery. | `onSuiteEvent`, `onSuiteFailed` |
| `stopSuite` | none | Stop it. | `onSuiteEvent` |
| `lookupMac` | MAC text | Look the prefix up in `oui.tsv` (ships with the page; longest prefix first: MA-S 9, MA-M 7, MA-L 6 hex digits). | `onMacResult` |
| `startRoaming` | target IPv4, interval ms | Sample the connection every ~250 ms and ping the target every `interval`. Refuse without Location permission or while another test runs. | `onRoamEvent`, `onRoamStartFailed` |
| `stopRoaming` | none | Stop and send `stop`. | `onRoamEvent` |
| `isSystemDark` | none | Answered in the page from `__wificlearHost.dark`. | `bool` |
| `systemLanguages` | none | Answered in the page from `__wificlearHost.languages`. | `string` |
| `minimize` | none | **Not sent on Windows.** On a phone the back key at the root sends the app to the background; a desktop window stays open. | none |
| `openSurvey`, `exportSurvey`, `openCameraReview` | none | **Not sent on Windows.** The AR walk test and the optical camera check are not offered (see `README.md`). | none |

Tests stop when the window is minimized, as they stop on Android when the app leaves the screen. Call `put_IsVisible(FALSE)` on the WebView2 controller when the window is minimized (`WM_SIZE` with `SIZE_MINIMIZED`) and `TRUE` when it is restored. The page then sees `document.visibilitychange` and stops its tools. Stop native tasks at the same moment with the reason "窗口已最小化" / "Window minimized" (sent in `done`). A window behind other windows keeps running.

## Callbacks (shell → page)

### `onNativeData(snapshot)`

Sent on `refresh`, every 3 s, after a scan and whenever the connection changes (`wlan_notification_acm_connection_complete`, `disconnected`, `WlanRegisterNotification`). The same object as Android's `publish()`:

```json
{
  "platform": "windows",
  "adapter": {"present": true, "name": "WLAN", "description": "Intel(R) Wi-Fi 6E AX211 160MHz", "state": "connected"},
  "permission": true,
  "locationEnabled": true,
  "wifiEnabled": true,
  "scanState": "idle",
  "message": "",
  "sampleTime": 1764553260000,
  "networks": [ { "ssid": "…", "bssid": "02:5a:3c:10:7e:30", "rssi": -52, "frequency": 5180, "width": 80, "center0": 5210, "center1": 0,
                  "capabilities": "[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]", "standard": 6, "ageMs": 3000,
                  "oui": "02-5A-3C", "addressKind": "local", "manufacturer": "…", "registry": "MA-L", "registryPrefix": "025A3C",
                  "ies": [{"id": 61, "ext": 0, "hex": "…"}], "iesStatus": "available" } ],
  "connection": { "connected": true, "ssid": "…", "bssid": "…", "rssi": -52, "frequency": 5180, "linkSpeed": 1201, "rxSpeed": 1201, "txSpeed": 960,
                  "standard": 6, "validated": true, "ip": "192.168.50.23", "gateway": "192.168.50.1", "dns": ["192.168.50.1"],
                  "phy": "802.11ax", "auth": "WPA2-Personal", "cipher": "CCMP", "deviceModel": "Intel(R) Wi-Fi 6E AX211 160MHz",
                  "maxRxSpeed": 2402, "maxTxSpeed": 2402 }
}
```

Field by field, with the Windows source:

| Field | Windows source | Notes |
| --- | --- | --- |
| `platform` | constant `"windows"` | Windows only. |
| `adapter.present` | `WlanEnumInterfaces` returns at least one interface | `false` → the page shows "没有找到无线网卡". Send `wifiEnabled:false`, empty `networks`, `connection:{connected:false}` with it. |
| `adapter.name` / `description` / `state` | `WLAN_INTERFACE_INFO.strInterfaceDescription`, `isState` (`connected`, `disconnected`, `radio-off`…) | Shown in details as the adapter model. With several adapters, use the connected one, else the first. |
| `permission` | `false` when `WlanQueryInterface` / `WlanGetNetworkBssList` return `ERROR_ACCESS_DENIED`, or `Windows.Devices.Geolocation` `RequestAccessAsync` says `Denied` | The page then shows the Location banner and empty lists. |
| `locationEnabled` | system Location switch (`LocationServices` / `Geolocator` status `Disabled`) | When the switch is off, send `permission:true, locationEnabled:false`. |
| `wifiEnabled` | `wlan_intf_opcode_radio_state`: software **and** hardware radio on | `false` → "WLAN 已关闭" banner. |
| `scanState` | `"loading"` is the page's own state before the first snapshot; send `"idle"`, `"scanning"` or `"failed"` | `failed` + `message` = the list comes from Windows' cache, or a read failed. |
| `message` | localized text | Shown in the banner when `scanState` is `failed`. |
| `sampleTime` | ms since epoch | Footer "更新于". |
| `networks[]` | one entry per BSS from `WlanGetNetworkBssList(…, NULL, dot11_BSS_type_any, FALSE…)` | |
| `.ssid` | `DOT11_SSID` as UTF-8 (hidden network: `""`) | |
| `.bssid` | `dot11Bssid`, lower case, colon separated | |
| `.rssi` | `lRssi` (dBm) | |
| `.frequency` | `ulChCenterFrequency` / 1000 (kHz → MHz) | Channel and band are computed in the page. |
| `.width`, `.center0`, `.center1` | from the IEs: HT Operation (61), VHT Operation (192), HE Operation (ext 36) / 6 GHz info, EHT Operation (ext 106) | 20/40/80/160/320; `8080` for 80+80. Without IEs: `width:20`, `center0:frequency`. |
| `.capabilities` | Android-style string built from RSN (48) / WPA (vendor 221 00:50:F2:01) IEs, e.g. `[RSN-SAE-CCMP][ESS]`, `[ESS]` for open | The page derives "WPA2 / WPA3 / Open" from it (`core.js` `security()`). |
| `.standard` | highest of HT=4, VHT=5, HE=6, EHT=8 from the IEs (Android `ScanResult.getWifiStandard`) | |
| `.ageMs` | `now - ullHostTimestamp` (100 ns units → ms) | Rows ≥ 120 000 ms are marked "较早", and the overview leaves them out. |
| `.ies` / `.iesStatus` | IE blob at `ulIeOffset`/`ulIeSize`: one `{id, ext, hex}` per element, payload only (no id/length/ext id) | `iesStatus:"available"`; without a blob `"missing"`. Feeds the details sheet (HT/VHT/HE/EHT, BSS load, TPE, RNR, MLO). |
| `.oui`, `.addressKind`, `.manufacturer`, `.registry`, `.registryPrefix` | from `oui.tsv` as `RadioDetails.identity()` does | `addressKind`: `local` when bit 1 of the first byte is set, `multicast` when bit 0 is set. |
| `connection.connected` | `wlan_intf_opcode_current_connection` → `isState == wlan_interface_state_connected` | |
| `.ssid`, `.bssid` | `wlanAssociationAttributes.dot11Ssid / dot11Bssid` | Omit both when access is denied: the page says the name needs permission. |
| `.rssi` | `wlan_intf_opcode_rssi` | |
| `.frequency` | the BSS entry of the connected BSSID (`ulChCenterFrequency`), or `wlan_intf_opcode_channel_number` → MHz | |
| `.linkSpeed`, `.rxSpeed`, `.txSpeed` | `ulRxRate`, `ulTxRate` (kbps → Mbps); `linkSpeed` = rx | |
| `.standard` | `dot11PhyType`: ht→4, vht→5, he→6, eht→8 | |
| `.phy`, `.auth`, `.cipher` | `dot11PhyType`, `wlanSecurityAttributes.dot11AuthAlgorithm`, `dot11CipherAlgorithm`, as readable text ("802.11ax", "WPA2-Personal", "CCMP") | Windows only; shown on the overview's connection card. |
| `.validated` | `INetworkListManager` connectivity has `NLM_CONNECTIVITY_IPV4_INTERNET` | |
| `.ip`, `.gateway`, `.dns` | `GetAdaptersAddresses` for the Wi-Fi interface's LUID | IPv4 only, as on Android. |
| `.deviceModel`, `.maxRxSpeed`, `.maxTxSpeed` | adapter description; max rate if the driver reports it, else omit | |

### Other callbacks

| Callback | When | Payload |
| --- | --- | --- |
| `onNativeError(text)` | a scan or read failed, or a native action was refused | localized sentence, shown as a toast |
| `onProEvent(event)` | `runProfessional` / `stopProfessional` | `{type:"start", id, kind, target, total}`, then `{type:"row", id, …}` rows, `{type:"stage", …}`, and `{type:"done", id, reason, completed}` |
| `onProFailed()` | the tool could not start | none |
| `onSuiteEvent(event)` | `startSuite` / `stopSuite` | `start` / `row` / `done` as above |
| `onSuiteFailed()` | the suite could not start | none |
| `onMacResult(result)` | `lookupMac` | `{mac, oui, addressKind, manufacturer, registry, registryPrefix}` (as `MainActivity.lookupMac` with `RadioDetails.identity`); a malformed MAC answers `onNativeError` instead |
| `onRoamEvent(event)` | roaming test | `{type:"start", id, target, interval, …}`, `{type:"sample", t, ssid, bssid, rssi, frequency, linkSpeed, mld}`, `{type:"probe", t, sent, status, rtt}`, `{type:"stop", reason}` |
| `onRoamStartFailed()` | roaming could not start | none |
| `onPlanImage(dataUrl)` | `pickPlanImage` | `data:` URL |
| `appBack()` | optional: the shell may send it for the mouse back button if it handles mouse input itself | none |

### Tool configs and rows

The row fields are those the Android code sends. Use the Java files as the reference and send the same keys:

| `kind` | Sent with | Config keys | Android reference |
| --- | --- | --- | --- |
| `ping`, `trace`, `ports`, `publicip`, `ssh`, `telnet`, `discovery`, `cameras`, `sitecheck`, `speedtest` (HTTPS download) | `runProfessional` | `kind, target, timeout, count, port, ports, ipProvider, user, password, fingerprint, url, mb, lanServer, lanPort, seconds` | `ProfessionalTools.java`, `TerminalClient.java`, `DeviceNameDns.java` |
| `ping`, `health`, `speed` (iPerf3), `ports`, `ipquery` | `startSuite` | `kind, target, count, interval, size, timeout, dns, url, lanServer, lanPort, port, seconds, streams, direction, mode` | `SuiteRunner.java` |

Windows equivalents: ICMP with `IcmpSendEcho2Ex` bound to the Wi-Fi source address; traceroute with increasing TTL (`IP_OPTION_INFORMATION.Ttl`); TCP connect with non-blocking sockets bound to the Wi-Fi address; iPerf3 from `libs/iperf` built for Windows; SSH with libssh2 (password login, SHA-256 host-key check, never skipped); discovery with the ARP table (`GetIpNetTable2`), ping sweep, mDNS and SSDP; reverse DNS through `DeviceNameDns`-style PTR queries. "Always use the Wi-Fi adapter": bind sockets to the Wi-Fi interface's IPv4 address and use `IP_UNICAST_IF` so a VPN or Ethernet route is never taken.

The password in `runProfessional` is used once and never stored or logged.

## Calls made in each state

| State | What the shell sends |
| --- | --- |
| Loading | nothing yet; the page shows "正在读取 WLAN 状态…" until the first `onNativeData` |
| No adapter | `adapter.present:false`, `wifiEnabled:false`, no networks, not connected |
| Radio off | `wifiEnabled:false`, no networks, not connected |
| Location denied | `permission:false`, no networks; `connection` with `connected`, `ip`, `gateway`, `dns` only |
| Not connected | `connection:{connected:false}`, networks as scanned |
| Cached scan | `scanState:"failed"`, `message`, networks with their real `ageMs` |
| Empty list | `networks:[]` with `scanState:"idle"` |
| Error | `scanState:"failed"`, `message`, plus `onNativeError(text)` |

`app/windows/mock-bridge.js` (loaded only by `preview.html`) produces each of these with `?state=…`. Use it as a worked example of the payloads.
