# WiFi Clear

Auf welchem Kanal gibt es weniger Überlappungen? Ist die Verbindung beim Raumwechsel abgebrochen? Vergleiche benachbarte Zugangspunkte und zeichne die Antwortzeit des Gateways und die Signalstärke unterwegs auf.

**Android 8.0+** · **v1.1.5** · **[CunZai77](https://github.com/CunZai77)**

[English](README.md) · [简体中文](README_ZH.md) · [繁體中文](README_ZH-TW.md) · [日本語](README_JA.md) · [한국어](README_KO.md) · [Türkçe](README_TR.md) · [Русский](README_RU.md) · Deutsch

[Download](#download) · [Erste Schritte](#start) · [Funktionen](#features) · [Häufige Fragen](#faq) · [Danksagung](#credits) · [Änderungen](CHANGELOG.md)

## Bildschirmansichten

| Verbindungsübersicht | Kanalempfehlungen | Dauer-Ping |
| :---: | :---: | :---: |
| [![Verbindungsübersicht](docs/screenshots/connection-overview.png)](docs/screenshots/connection-overview.png) | [![Kanalempfehlungen](docs/screenshots/channel-recommendations.png)](docs/screenshots/channel-recommendations.png) | [![Dauer-Ping](docs/screenshots/continuous-ping.png)](docs/screenshots/continuous-ping.png) |

Die Ansichten zeigen Beispielmessungen. Netzwerknamen und Adressen sind unkenntlich gemacht.

<a id="download"></a>

## Download

[**Download · WiFi-Clear-1.1.5.apk**](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.1.5/WiFi-Clear-1.1.5.apk)

Die signierte APK läuft ab Android 8.0. Die App-Oberfläche ist auf vereinfachtem Chinesisch. Für AR-Messungen sind ein kompatibles Gerät und Google Play Services for AR erforderlich.

<a id="start"></a>

## Erste Schritte

Verbinde dich mit dem WLAN und erteile unter **连接概览 → 刷新扫描** die angeforderten Scanberechtigungen. Unter **信道分析** kannst du die Zahl der Zugangspunkte und ihre Signalstärke je Kanal vergleichen. Lass unter **专业工具 → Ping 测试** das Ziel leer, um das Gateway zu testen. Der Dauertest läuft, solange die App im Vordergrund ist.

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

- [analiti](https://analiti.com/) — für die Gliederung der Signal-, Kanal- und Verbindungsdaten.
- [TP-LINK 网络百宝箱](https://security.tp-link.com.cn/m/service2/detail_article_4546.html) — für die Abläufe bei Messungen vor Ort und die technischen Rechner.
- [CC Switch](https://github.com/farion1231/cc-switch) — für die Sprachnavigation der README.
- Von der Community geteilte Ansichten von ZHISHENG WEATHER TERMINAL dienten als Anregung für die Darstellung wichtiger Messwerte.

[ARCore · JSch · iPerf3 · Wireshark](app/src/main/assets/THIRD_PARTY_NOTICE.txt) · [Bauanleitung](BUILD.md)
