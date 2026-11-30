# WiFi Clear

Which channel would reduce overlap? Did a Wi-Fi handoff interrupt the connection? Inspect nearby access points, ping your gateway and record signal changes as you walk.

**Android 8.0+** · **v1.1.5** · **[CunZai77](https://github.com/CunZai77)**

English · [简体中文](README_ZH.md) · [繁體中文](README_ZH-TW.md) · [日本語](README_JA.md) · [한국어](README_KO.md) · [Türkçe](README_TR.md) · [Русский](README_RU.md) · [Deutsch](README_DE.md)

[Download](#download) · [Quick start](#start) · [Features](#features) · [FAQ](#faq) · [Credits](#credits) · [Changelog](CHANGELOG.md)

## Screenshots

| Connection overview | Channel recommendations | Continuous ping |
| :---: | :---: | :---: |
| [![Connection overview](docs/screenshots/connection-overview.png)](docs/screenshots/connection-overview.png) | [![Channel recommendations](docs/screenshots/channel-recommendations.png)](docs/screenshots/channel-recommendations.png) | [![Continuous ping](docs/screenshots/continuous-ping.png)](docs/screenshots/continuous-ping.png) |

Preview data. Network names and addresses are masked.

<a id="download"></a>

## Download

[**Download · WiFi-Clear-1.1.5.apk**](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.1.5/WiFi-Clear-1.1.5.apk)

Install the signed APK on Android 8.0 or later. The app interface is in Simplified Chinese. AR surveys require a compatible phone and Google Play Services for AR.

<a id="start"></a>

## Quick start

Connect to Wi-Fi and open **连接概览** to see the current link. Tap **刷新扫描** and grant the scan permissions Android requests. In **信道分析**, compare the suggested channels with the nearby AP counts and signal levels. For a latency trace, open **专业工具 → Ping 测试**, leave the target blank to use the gateway and select continuous foreground testing.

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

- [analiti](https://analiti.com/) — for the organization of signal, channel and connection details.
- [TP-LINK 网络百宝箱](https://security.tp-link.com.cn/m/service2/detail_article_4546.html) — for field survey workflows and engineering calculators.
- [CC Switch](https://github.com/farion1231/cc-switch) — for the multilingual README navigation.
- The ZHISHENG WEATHER TERMINAL screenshots shared by the community informed the visual hierarchy of key readings.

[ARCore · JSch · iPerf3 · Wireshark](app/src/main/assets/THIRD_PARTY_NOTICE.txt) · [Build guide](BUILD.md)
