<p align="center"><img src="docs/wifi-clear-icon.svg" width="112" height="112" alt=""></p>

<h1 align="center">WiFi Clear</h1>

<p align="center">Compare Wi-Fi channels, watch every ping and map signal strength on Android.</p>

<p align="center">Android 8.0+ · <a href="https://github.com/CunZai77/WiFi-Clear/releases/tag/v1.2.1">v1.2.1</a> · <a href="https://github.com/CunZai77">CunZai77</a></p>

<p align="center"><a href="#download">Download</a> · <a href="#start">Quick start</a> · <a href="#features">Features</a> · <a href="#faq">FAQ</a> · <a href="#credits">Credits</a> · <a href="CHANGELOG.md">Changelog</a></p>

<p align="center">English · <a href="README_ZH.md">简体中文</a> · <a href="README_ZH-TW.md">繁體中文</a> · <a href="README_JA.md">日本語</a> · <a href="README_KO.md">한국어</a> · <a href="README_TR.md">Türkçe</a> · <a href="README_RU.md">Русский</a> · <a href="README_DE.md">Deutsch</a></p>

---

## Screenshots

| Connection overview | Channel recommendations | Continuous ping |
| :---: | :---: | :---: |
| [![Connection overview](docs/screenshots/connection-overview.png)](docs/screenshots/connection-overview.png) | [![Channel recommendations](docs/screenshots/channel-recommendations.png)](docs/screenshots/channel-recommendations.png) | [![Continuous ping](docs/screenshots/continuous-ping.png)](docs/screenshots/continuous-ping.png) |

### [Windows](windows/README.md)

| Connection overview | Nearby network details |
| :---: | :---: |
| [![Windows · Connection overview](docs/screenshots/windows-overview.png)](docs/screenshots/windows-overview.png) | [![Windows · Nearby network details](docs/screenshots/windows-network-details.png)](docs/screenshots/windows-network-details.png) |

### [OpenWrt · LuCI](router/README.md)

| Wireless interfaces and clients | Public IP and approximate location |
| :---: | :---: |
| [![OpenWrt · LuCI · Wireless interfaces and clients](docs/screenshots/router-overview.png)](docs/screenshots/router-overview.png) | [![OpenWrt · LuCI · Public IP and approximate location](docs/screenshots/router-public-ip.png)](docs/screenshots/router-public-ip.png) |

Screenshots use sample data. The network names, addresses and readings are made up.

**[New in 1.2.1](CHANGELOG.md)** · Public IP on Android, Windows and OpenWrt now shows the exit address, estimated location and ISP. When you start a lookup, the app gets the address from ipify and sends it to ipwho.is. Other sites may see a different exit under split routing.

<a id="download"></a>

## Download

[**Download · WiFi-Clear-1.2.1.apk**](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.apk)

[Windows x64](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.0-windows-webview-dev-x64.zip) · [OpenWrt · LuCI](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1-2-openwrt/luci-app-wificlear_1.2.1-2_all.ipk)

Install the signed APK on Android 8.0 or later. The app interface follows the phone's language: 简体中文, 繁體中文, English, 日本語, 한국어, Türkçe, Русский or Deutsch, with English for any other language; you can change it in Settings. AR surveys require a compatible phone and Google Play Services for AR.

<a id="start"></a>

## Quick start

Connect to Wi-Fi and open **Overview** to see the current link. Tap **Rescan** and grant the scan permissions Android requests. In **Channels**, compare the suggested channels with the nearby AP counts and signal levels. For a latency trace, open **Tools → Ping test**, leave the target blank to use the gateway and select continuous foreground testing.

<a id="features"></a>

## Features

- **Signal and channels.** Inspect RSSI, frequency and link speed. Compare up to two channel suggestions for the selected band and width. The ranking estimates overlap from visible APs.
- **Latency and throughput.** Plot individual ICMP replies and timeouts, watch packet loss during roaming, or measure upload and download against an iPerf3 server on your LAN.
- **Field surveys.** Import a floor plan, place measurement points and export a report. On supported devices, record a walking survey with ARCore.
- **Toolbox.** Check connectivity and DNS, use SSH and Telnet, calculate subnets or PoE budgets, and review LAN devices. Camera hints show the evidence behind a match.

<a id="faq"></a>

## FAQ

**Can it identify every camera?** A device that answers ping may reveal nothing about its type. WiFi Clear lists a clue when a local DNS name, an advertised service or an open port suggests a camera. A clue needs verification. Scan history stays on the device. Starting a web or public IP check contacts the selected service.

<a id="credits"></a>

## Credits

- [fffbill](https://github.com/fffbill) came up with the product concept and most of the feature ideas. [CunZai77](https://github.com/CunZai77) refined the features, tested them and built the app.
- Claude (Anthropic) designed the Android-derived Windows dashboard and worked on its desktop visual assets.
- GPT (OpenAI Codex) implemented the Windows diagnostics, WebView2 host and integration, and DPI-aware window icon selection.
- [analiti](https://analiti.com/) — for the organization of signal, channel and connection details.
- [TP-LINK 网络百宝箱](https://security.tp-link.com.cn/m/service2/detail_article_4546.html) — for field survey workflows and engineering calculators.
- The ZHISHENG WEATHER TERMINAL screenshots shared by the community informed the visual hierarchy of key readings.

[ARCore · JSch · iPerf3 · Wireshark](app/src/main/assets/THIRD_PARTY_NOTICE.txt) · [Build guide](BUILD.md)
