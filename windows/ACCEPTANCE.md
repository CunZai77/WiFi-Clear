# Windows acceptance candidate

Build from the local candidate commit with the same pinned WebView2 SDK and LLVM-MinGW UCRT toolchain used for QA. Regenerate the desktop assets before packaging.

    node windows/ui/build.cjs
    node windows/ui/build.cjs --check
    python3 windows/build.py --output build/windows-acceptance --webview-sdk /path/to/Microsoft.Web.WebView2.1.0.4370.26.nupkg --ui-assets windows/ui/app --acceptance --tests

`--acceptance` uses the dedicated ICO at `windows/ui/icon/wifi-clear.ico`. The WebView2 loader remains beside the EXE in the ZIP. The production asset filter excludes browser previews, mock data and test executables.

## CI plan

1. On Linux, regenerate and compare desktop assets, run the Android and Windows browser suites, and build twice in separate clean directories with the same pinned toolchain. Compare the EXE, SDK loader and ZIP byte-for-byte. Publish artifacts only to the private CI run if the owner enables artifact upload.
2. Audit the PE architecture, default subsystem version, manifest, icon resource sizes and 32-bit frames. Verify each embedded icon payload against the ICO, audit the real `index.html` and the absence of preview or mock files, then verify ZIP extraction and SHA-256 sidecars.
3. On Windows with Evergreen, open the candidate at 100%, 125%, 150% and 200% scale. Confirm the rendered dashboard and Chinese label spacing, caption icon, task switching and Explorer views. With Evergreen unavailable or `--native` selected, verify the Win32 fallback and diagnostics. The smoke test's `--check-icons` switch queries native small and large icon handles and shell extraction.
4. Provide the candidate ZIP, checksums and source commit to the owner for Windows acceptance. Release and public artifacts require explicit owner acceptance of that exact candidate.

The Windows project credits live in the root and Windows READMEs. New Codex-authored changes use the verified default Git trailer. [OpenAI Codex attribution source](https://github.com/openai/codex/blob/e4a3612f11ba68ac82111ea986801a3337554083/codex-rs/core/src/commit_attribution.rs#L1)
