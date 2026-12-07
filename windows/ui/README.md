# WiFi Clear for Windows: interface

The interface of the Windows desktop version. It is the Android interface (`app/src/main/assets`: the approved "data dashboard" design, Geist, mist background, white cards, dark console) plus a thin desktop layer, assembled into one folder the Windows shell loads in WebView2. The native shell, WLAN access and packaging are a separate line of work; `BRIDGE.md` is the contract between the two.

## Folders

| Path | What it is |
| --- | --- |
| `src/` | The desktop layer, the only hand-written code here |
| `src/desktop.css` | Desktop layout over `style.css`: no width cap, multi-column Overview, toolbox tiles, tool rail, docked network details, labelled sort control |
| `src/desktop.js` | Removes entries Windows cannot back, adds the no-adapter and cached-scan states, the Overview connection card, the docked details panel, the tool rail and desktop keys (Esc, Alt+←, mouse back, F5) |
| `src/i18n-windows.js` | Windows wording merged over the shared catalogs (PC / adapter / Windows settings instead of phone / Android), and the `win.*` strings, in all eight languages |
| `src/bridge-webview2.js` | `window.Android` on top of `chrome.webview` messaging |
| `src/mock-bridge.js` | A mock shell with made-up networks for the browser preview and the screenshots |
| `build.cjs` | Copies `app/src/main/assets` and `src/` into `app/` and writes `app/index.html` and `app/preview.html`; `--check` fails when `app/` is out of date |
| `app/` | **The folder the shell loads.** Generated; do not edit. `index.html` is the app, `preview.html` the same page on the mock |
| `tools/` | Screenshot runner (`shots.cjs`), the list of views (`views.cjs`), layout checks (`checks.cjs`), the icon generator (`icon.cjs`) and the letter-spacing comparison (`cjk-spacing.cjs`) |
| `icon/` | Windows icon: `wifi-clear.ico` (16 to 256 px), `png/` and `svg/` per size. See "Icon" below |
| `preview/index.html` | Gallery of every screenshot with links to the live preview |
| `preview/shots/` | Locally generated reference screenshots (see below) |
| `BRIDGE.md` | Methods, callbacks and JSON fields the shell implements |
| `PARITY.md` | Every Android feature and what Windows does with it |

The desktop layer never changes a shared file. Android and iOS never read `windows/`. `build.cjs` only reads `app/src/main/assets`.

## Build and preview

```sh
node windows/ui/build.cjs                                  # after any change in src/ or app/src/main/assets
python3 -m http.server 8765 -d windows/ui                  # any static server; file:// is blocked by the page's CSP
# http://127.0.0.1:8765/preview/            gallery
# http://127.0.0.1:8765/app/preview.html    live interface on the mock shell
```

`preview.html` query parameters (all optional; see the top of `src/mock-bridge.js`):

| Parameter | Values |
| --- | --- |
| `state` | `ok`, `loading`, `noadapter`, `radiooff`, `denied`, `disconnected`, `cached`, `empty`, `error` |
| `signal` | `good`, `fair`, `weak` |
| `theme`, `lang` | `light` / `dark`; `zh-CN`, `zh-TW`, `en`, `ja`, `ko`, `tr`, `ru`, `de` |
| `page` | `overview`, `channels`, `networks`, `professional`, `roaming`, `learn` |
| `band`, `filter`, `sort`, `q` | channel band; network band filter; `signal` / `name` / `channel`; search text |
| `tool`, `run` | a tool id; `run=1` simulates a result |
| `sheet`, `bssid` | `details`, `settings`, `export`, `help`; the network for `details` |
| `noside` | `1`: no docked details panel on Nearby Wi-Fi |
| `still` | `1`: no 3-second updates (screenshots) |

Screenshots need Playwright, which is not a project dependency:

```sh
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node windows/ui/tools/shots.cjs [filter]
```

It writes `preview/shots/<width>x<height>/<light|dark>/<view>.png` for 1920×1080, 1280×800, 720×900 and 480×860 (every page, sheet and tool, plus `state-<state>-<page>.png` for overview, networks, channels and toolbox in every state), `en/` (English at 1280 and 480), `dpi/150/` and `dpi/200/` (1280×800 at 150 % and 200 %) and `full/` (whole scrolled pages, light). It also writes `preview/shots.json`, which the gallery reads, and prints any layout problem `checks.cjs` finds: sideways scrolling, an element past the right edge, text cut off with an ellipsis, or a row of buttons or tiles that leaves more room on one side.

## Chinese, Japanese and Korean text

`style.css` tightens headings, the console reading, the signal tiers and the compact sidebar labels with negative `letter-spacing`, which suits Geist. With Microsoft YaHei (and Yu Gothic, Malgun Gothic) the same tracking makes neighbouring characters touch. On Windows `desktop.js` marks such elements `win-cjk` when their text contains CJK characters, and `desktop.css` gives them and their children `letter-spacing: normal`. Elements with only Latin letters and digits keep the tracking. Android and iOS do not load the desktop layer. `checks.cjs` reports any element whose own text has CJK characters and whose computed `letter-spacing` is negative. The before/after sheets with Microsoft YaHei metrics are in `preview/shots/cjk-spacing/` (`tools/cjk-spacing.cjs`).

## Layout

| Window width | Layout |
| --- | --- |
| ≤ 850 px | The phone layout from `style.css`: one column, the floating glass tab bar at the bottom, tool pages with a bottom action bar |
| 851–1099 px | Sidebar navigation, one column filling the window |
| ≥ 1100 px | Overview: console and quick row on the left, connection card on the right, channel hint and nearby list below. Nearby Wi-Fi: list with the details docked on the right (the current network opens by default). Toolbox: tiles, three to a row (four from 1600 px). Tool pages: tool list rail on the left |
| ≥ 1500 px | Overview's nearby list in two columns |

Every value is in CSS pixels, so the layout is identical at 100 %, 150 % and 200 % scaling: WebView2 scales it and text stays sharp. The only images are inline SVG icons and one woff2 font.

## States

Each page shows what the data says, not a blank page:

| State | Interface |
| --- | --- |
| Loading (before the first snapshot) | Banner "正在读取 WLAN 状态…"; console without a reading |
| No wireless adapter | Banner with "网络设置"; Overview head "没有无线网卡"; empty lists with their own message |
| Wi-Fi radio off | Banner "WLAN 已关闭" with "打开 WLAN 设置"; Overview head "WLAN 已关闭" |
| Location permission denied | Banner with "打开位置设置"; name "网络名称待授权"; lists ask for the permission |
| Not connected | Overview "未连接 Wi-Fi" with "打开 WLAN 设置"; nearby lists still show the scan |
| Scan from cache | Banner with the shell's message; "缓存结果" tag on the list; rows older than 2 minutes marked "较早" |
| Empty list | "还没有近期的扫描结果" on Overview, "暂时没有符合条件的网络" on Nearby Wi-Fi, "该频段暂无近期扫描记录" on the channel chart |
| Error | Banner with the shell's message and a toast |

## Icon

`icon/wifi-clear.ico` holds 16, 20, 24, 32, 40, 48, 64, 128 and 256 px (256 as PNG, the others as 32-bit BMP with alpha); `icon/png/wifi-clear-<size>.png` and `icon/svg/wifi-clear-<size>.svg` are the same images one by one. From 64 px up they are the approved app icon (`docs/wifi-clear-icon.svg`, the source of Android's `ic_launcher`). From 16 to 48 px the same tile, colours and Wi-Fi mark are drawn again on each size's pixel grid: two arcs and the dot at 16 to 24 px, three arcs from 32 px, whole-pixel strokes and gaps, lighter arcs. `node windows/ui/tools/icon.cjs` regenerates everything from `docs/wifi-clear-icon.svg` and the small-size table in the script, plus `preview/shots/icon/icon-sizes.png` (every size at 1:1 and 8×, light and dark), `icon-sizes-large-8x.png` and `icon-titlebar.png`.

The Windows build embeds this ICO as the first icon group in the executable, which supplies the shell with frames for Explorer and shortcuts. Both the WebView2 and Win32 windows register small and large class icons. On creation and on DPI changes they set both window icons using the Windows metrics for that DPI. At 100%, 125%, 150% and 200%, the small icons are 16, 20, 24 and 32 px and the large icons are 32, 40, 48 and 64 px. Each loaded handle stays available until the application exits.

## Notes for the shell

- **WebView2.** Map a virtual host to the installed `app/` folder with `SetVirtualHostNameToFolderMapping("app.wificlear", <dir>\app, COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY_CORS)` and open `https://app.wificlear/index.html`. Do not ship `preview.html` or `windows/mock-bridge.js` (they are harmless, but useless outside the preview). Turn off `AreDefaultContextMenusEnabled`, `AreBrowserAcceleratorKeysEnabled` (the page maps F5 / Ctrl+R to a rescan), `IsZoomControlEnabled`, `IsStatusBarEnabled` and `AreDevToolsEnabled` in release builds.
- **Offline.** Everything the page uses is in `app/`: scripts, styles, the Geist font (`fonts/geist-latin.woff2`, Latin only; Chinese uses Microsoft YaHei UI from Windows through the font stack), translations and `oui.tsv`. The page's CSP has `connect-src 'none'`; it never contacts the network. Only the tools the user starts (public IP, HTTPS download) do, from native code.
- **Window.** Minimum size 480 × 600 (`WM_GETMINMAXINFO`); default 1280 × 800, centred. Remember size, position and maximized state. Keep the standard Windows title bar and colour it with `DWMWA_CAPTION_COLOR` / dark mode on `applyAppearance` (BRIDGE.md) so no grey bar sits above the mist background. Set `DefaultBackgroundColor` to the page background so resizing never shows white.
- **DPI.** Per-monitor v2 DPI awareness in the manifest. WebView2 then renders at the monitor's scale; nothing in the page depends on device pixels.
- **Minimize.** Set the controller's `IsVisible` to false when minimized; the page and the native tools stop running tests then, as Android does when the app leaves the screen.
- **Runtime.** Use the evergreen WebView2 Runtime (Windows 11 has it built in; on Windows 10 the installer bootstraps it). The page relies on CSS `aspect-ratio`, `:scope` and `<dialog>`, which every evergreen version supports.

## Updating

When `app/src/main/assets` changes, run `node windows/ui/build.cjs` and commit `windows/ui/app/`. `node windows/ui/build.cjs --check` exits with 1 when someone forgot. If `index.html` changes so the script tags can no longer be found, `build.cjs` stops with a message instead of producing a broken page.
