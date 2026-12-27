<p align="center"><img src="docs/wifi-clear-icon.svg" width="112" height="112" alt=""></p>

<h1 align="center">WiFi Clear</h1>

<p align="center">WLAN-Kanäle vergleichen, jeden Ping verfolgen und die Signalstärke auf einem Grundriss erfassen – direkt auf Android.</p>

<p align="center">Android 8.0+ · <a href="https://github.com/CunZai77/WiFi-Clear/releases/tag/v1.2.1">v1.2.1</a> · <a href="https://github.com/CunZai77">CunZai77</a></p>

<p align="center"><a href="#download">Download</a> · <a href="#start">Erste Schritte</a> · <a href="#features">Funktionen</a> · <a href="#faq">Häufige Fragen</a> · <a href="#credits">Danksagung</a> · <a href="CHANGELOG.md">Änderungen</a></p>

<p align="center"><a href="README.md">English</a> · <a href="README_ZH.md">简体中文</a> · <a href="README_ZH-TW.md">繁體中文</a> · <a href="README_JA.md">日本語</a> · <a href="README_KO.md">한국어</a> · <a href="README_TR.md">Türkçe</a> · <a href="README_RU.md">Русский</a> · Deutsch</p>

---

## Bildschirmansichten

| Verbindungsübersicht | Kanalempfehlungen | Dauer-Ping |
| :---: | :---: | :---: |
| [![Verbindungsübersicht](docs/screenshots/connection-overview.png)](docs/screenshots/connection-overview.png) | [![Kanalempfehlungen](docs/screenshots/channel-recommendations.png)](docs/screenshots/channel-recommendations.png) | [![Dauer-Ping](docs/screenshots/continuous-ping.png)](docs/screenshots/continuous-ping.png) |

### [Windows](windows/README.md)

| Verbindungsübersicht | Details zu WLANs in der Nähe |
| :---: | :---: |
| [![Windows · Verbindungsübersicht](docs/screenshots/windows-overview.png)](docs/screenshots/windows-overview.png) | [![Windows · Details zu WLANs in der Nähe](docs/screenshots/windows-network-details.png)](docs/screenshots/windows-network-details.png) |

### [OpenWrt · LuCI](router/README.md)

| WLAN-Schnittstellen und verbundene Geräte | Öffentliche IP und geschätzter Standort |
| :---: | :---: |
| [![OpenWrt · LuCI · WLAN-Schnittstellen und verbundene Geräte](docs/screenshots/router-overview.png)](docs/screenshots/router-overview.png) | [![OpenWrt · LuCI · Öffentliche IP und geschätzter Standort](docs/screenshots/router-public-ip.png)](docs/screenshots/router-public-ip.png) |

Die Ansichten zeigen Beispieldaten. Netzwerknamen, Adressen und Messwerte sind frei erfunden.

<a id="download"></a>

## Download

[**Download · WiFi-Clear-1.2.1.apk**](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.apk)

[Windows x64](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.0-windows-webview-dev-x64.zip) · [OpenWrt · LuCI](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1-2-openwrt/luci-app-wificlear_1.2.1-2_all.ipk)

Die signierte APK läuft ab Android 8.0. Die App-Oberfläche folgt der Sprache des Handys: 简体中文, 繁體中文, English, 日本語, 한국어, Türkçe, Русский oder Deutsch, bei anderen Sprachen Englisch; in den Einstellungen lässt sie sich ändern. Für AR-Messungen sind ein kompatibles Gerät und Google Play Services for AR erforderlich.

<a id="start"></a>

## Erste Schritte

Verbinde dich mit dem WLAN und erteile unter **Übersicht → Scannen** die angeforderten Scanberechtigungen. Unter **Kanäle** kannst du die Zahl der Zugangspunkte und ihre Signalstärke je Kanal vergleichen. Lass unter **Werkzeuge → Ping-Test** das Ziel leer, um das Gateway zu testen. Der Dauertest läuft, solange die App im Vordergrund ist.

<a id="features"></a>

## Funktionen

- **Signal und Kanäle.** RSSI, Frequenz und ausgehandelte Datenrate anzeigen. Für Band und Kanalbreite werden anhand der Überlappung mit sichtbaren Zugangspunkten bis zu zwei Kanäle vorgeschlagen.
- **Latenz und Durchsatz.** Einzelne ICMP-Antworten, Zeitüberschreitungen und Paketverluste beim Roaming anzeigen. Ein iPerf3-Server im LAN ermöglicht Messungen in beide Richtungen.
- **Messungen vor Ort.** Grundriss importieren, Messpunkte setzen und Bericht exportieren. Auf kompatiblen Geräten zeichnet ARCore den zurückgelegten Weg auf.
- **Werkzeuge.** Verbindungs- und DNS-Prüfung, SSH, Telnet, Subnetz- und PoE-Berechnung sowie eine Übersicht der Geräte im LAN.

<a id="faq"></a>

## Häufige Fragen

**Wird jede Kamera erkannt?** Ein Gerät kann auf Ping antworten, ohne seinen Typ preiszugeben. Lokale DNS-Namen, Dienstankündigungen und offene Ports liefern Hinweise zur Überprüfung vor Ort. Der Scanverlauf bleibt auf dem Gerät. Web- und öffentliche IP-Prüfungen kontaktieren den jeweiligen Dienst.

<a id="credits"></a>

## Danksagung

- Die Produktidee und die meisten Funktionsideen stammen von [fffbill](https://github.com/fffbill). [CunZai77](https://github.com/CunZai77) hat die Funktionen ausgearbeitet, getestet und die App gebaut.
- [analiti](https://analiti.com/) — für die Gliederung der Signal-, Kanal- und Verbindungsdaten.
- [TP-LINK 网络百宝箱](https://security.tp-link.com.cn/m/service2/detail_article_4546.html) — für die Abläufe bei Messungen vor Ort und die technischen Rechner.
- Von der Community geteilte Ansichten von ZHISHENG WEATHER TERMINAL dienten als Anregung für die Darstellung wichtiger Messwerte.

[ARCore · JSch · iPerf3 · Wireshark](app/src/main/assets/THIRD_PARTY_NOTICE.txt) · [Bauanleitung](BUILD.md)
