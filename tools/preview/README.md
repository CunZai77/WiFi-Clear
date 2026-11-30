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

Only the calls Overview and Channels need are mocked (`refresh`, `scan`, appearance). Professional tools, roaming, survey and export calls are logged no-ops.

## Screenshots

`screenshot.cjs` captures the main states at 390×844 with Playwright's Chromium. Playwright is not a project dependency; install it elsewhere and point `PLAYWRIGHT_MODULE` at it:

```sh
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tools/preview/screenshot.cjs build/preview build/preview/shots
```
