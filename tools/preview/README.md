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

Only the calls Overview and Channels need are mocked (`refresh`, `scan`, appearance). Professional tools, roaming, survey and export calls are logged no-ops.

## Screenshots

`screenshot.cjs` captures every page at 390×844 in light and dark with Playwright's Chromium: the overview states, channels (plus close-ups of the 5 GHz and 2.4 GHz chart cards), networks, roaming, the toolbox, a mocked running Ping, the details sheet and settings. `<name>.png` is the phone viewport with the bottom navigation; `<name>-full.png` is the whole page with the fixed navigation hidden so it does not cover content. An optional third argument filters views by name. Playwright is not a project dependency; install it elsewhere and point `PLAYWRIGHT_MODULE` at it:

```sh
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tools/preview/screenshot.cjs build/preview build/preview/shots
```

## README screenshots

`readme-shots.cjs` regenerates the three images in `docs/screenshots/` that every README links to: Overview, the 5 GHz Channels page and a running Ping with 24 probes, all in the light theme. It builds the preview into `build/readme-preview`, captures a 412×942 viewport at device scale 2 (824×1884 PNG), pins the clock so repeated runs give the same pixels, and reduces each file to a 256-colour palette with ImageMagick (`magick`) when it is installed.

```sh
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tools/preview/readme-shots.cjs [out-dir]   # default: docs/screenshots
```
