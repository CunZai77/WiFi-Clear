# Browser preview (dev only)

Renders the real interface from `app/src/main/assets` in a normal browser, with a mock `window.Android` bridge that supplies sample Wi-Fi data (connected to a 5 GHz network, 12 nearby networks on 2.4 / 5 / 6 GHz, permission granted). Nothing in this folder is packaged into the APK: `build_compat.cjs` and `build.py` only read `app/src/main/assets`, and the sample data lives only in `bridge.js` here.

```sh
node tools/preview/build.cjs [output-dir]   # default: build/preview (git-ignored)
```

Serve the output folder over HTTP (the page's CSP blocks `file://` scripts), for example `python3 -m http.server -d build/preview`. The root page is a gallery of phone-sized frames; each frame is `app/index.html` with these query parameters:

| Parameter | Values |
| --- | --- |
| `signal` | `good` (−54 dBm), `fair` (−66), `weak` (−84), `none` (not connected) |
| `theme` | `light`, `dark` (stored like the in-app setting) |
| `page` | `overview`, `channels`, `networks`, `professional` |
| `band` | `2.4`, `5`, `6` (channel page) |
| `series` | `long`: with `tool=ping&run=1`, a 24-probe Ping series with one timeout |
| `lang` | `system`, `zh-CN`, `zh-TW`, `en`, `ja`, `ko`, `tr`, `ru`, `de` (stored like the in-app language choice) |
| `syslang` | comma-separated BCP 47 tags standing in for the phone's language list, e.g. `zh-Hant-HK,en`; default: the browser's languages |
| `sheet` | `details`, `settings`, `export` (report export confirmation), `help` (first glossary entry on the page) |
| `bssid` | with `sheet=details` (best on `page=networks`): open this network |
| `vendors` | `1`: add a CPE whose prefix is in no registry (`5c:a0:02:b0:db:38`, "CPE-DB38") and a ZTE hotspot |
| `scan` | `refused`: Android refuses every scan, as when its own limit is reached |
| `click` | a CSS selector to press after load, e.g. `%23content%20.picker-button` opens a tool's first picker |
| `insets` | `<top>,<bottom>` in CSS px: the window insets the phone passes (`--sys-top` / `--sys-bottom` on `<html>`), with a mock status bar and gesture handle (a three-button bar from 40 px) drawn on top; e.g. `42,24`, `28,48`, `0,0` |
| `glass` | `flat`: the tab bar keeps its blur but skips the displacement filter (as on low-end phones) |

Only the calls Overview and Channels need are mocked (`refresh`, `scan`, appearance). Manufacturer fields are looked up in the real `oui.tsv` the way the phone does; `build.cjs` embeds it as `preview-oui.js` because the page's CSP blocks fetches. With `tool=<id>&run=1`, Ping, health check, subnet, PoE, traceroute, SSH, speed test, device discovery and camera clues show a simulated result. Other professional tools, roaming, survey and export calls are logged no-ops.

## Screenshots

`screenshot.cjs` captures every page at 390×844 (or `PREVIEW_SIZE=360x800`, the width of the test phone) in light and dark with Playwright's Chromium: the overview states, channels (plus close-ups of the 5 GHz and 2.4 GHz chart cards), networks, roaming, the toolbox, a mocked running Ping, the details sheet and settings. `<name>.png` is the phone viewport with the bottom navigation; `<name>-full.png` is the whole page with the fixed navigation hidden so it does not cover content. An optional third argument filters views by name. The filter `fixes` instead writes `<shots>/fixes/360x800/` and `fixes/390x844/` in Simplified Chinese: every sheet, the in-app pickers, a confirmation, the vendor rows for a registered, an unregistered and a locally administered BSSID, a refused scan and the channel charts; `PREVIEW_ONLY=<text>` narrows that set. The filter `restyle` writes `<shots>/restyle/360x800/` and `restyle/390x844/`: every page, the sheets, a picker, a confirmation and twelve tools in light and dark, in Simplified Chinese, plus `restyle/lang/<en|de|ru>/` for overview, channels, toolbox and Ping. Playwright is not a project dependency; install it elsewhere and point `PLAYWRIGHT_MODULE` at it:

```sh
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tools/preview/screenshot.cjs build/preview build/preview/shots
```

## README screenshots

`readme-shots.cjs` regenerates the three images in `docs/screenshots/` that every README links to: Overview, the 5 GHz Channels page and a running Ping with 24 probes, all in the light theme. It builds the preview into `build/readme-preview`, captures a 412×942 viewport at device scale 2 (824×1884 PNG), pins the clock so repeated runs give the same pixels, and reduces each file to a 256-colour palette with ImageMagick (`magick`) when it is installed.

```sh
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tools/preview/readme-shots.cjs [out-dir]   # default: docs/screenshots
```

## Design comparison

`compare.cjs` copies the approved design screens (`01-home.html` … `08-home-dark.html` with their `fonts/` and `style-assets/` folders) into the preview output and writes `compare.html`, which shows each screen next to the app in the same state:

```sh
node tools/preview/compare.cjs <design-dir> build/preview
```

## Width check

`overflow.cjs` loads the primary pages, six tools and two sheets in all eight languages at 360×800 (the test phone's width) and fails when `document.documentElement.scrollWidth` exceeds `clientWidth`, an element ends beyond the right edge, or a row of chips, pills, tabs or buttons fits but leaves more room on one side than the other. A second pass repeats the views in four languages with `insets=42,24`; `OVERFLOW_ONLY=<text>` limits the run to matching views. Run it after `build.cjs`; a second argument checks another size:

```sh
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tools/preview/overflow.cjs build/preview [390x844]
```

## Tool page top check

`tool-top.cjs` opens every tool (all 25) from the toolbox with a real click, under window insets `0,0`, `42,24` and `28,48`, waits for the scroll that follows to settle, and fails when any part of the top bar starts above the status bar or the back button is not fully inside the safe area. `TOOLTOP_ONLY=<id>` limits it to one tool; a second argument checks another size:

```sh
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tools/preview/tool-top.cjs build/preview [390x844]
```
