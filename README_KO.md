<p align="center"><img src="docs/wifi-clear-icon.svg" width="112" height="112" alt=""></p>

<h1 align="center">WiFi Clear</h1>

<p align="center">Android에서 Wi-Fi 채널을 비교하고 각 Ping의 응답을 확인하며 평면도에 신호 세기를 기록하세요.</p>

<p align="center">Android 8.0+ · <a href="https://github.com/CunZai77/WiFi-Clear/releases/tag/v1.2.1">v1.2.1</a> · <a href="https://github.com/CunZai77">CunZai77</a></p>

<p align="center"><a href="#download">다운로드</a> · <a href="#start">빠른 시작</a> · <a href="#features">주요 기능</a> · <a href="#faq">자주 묻는 질문</a> · <a href="#credits">참고한 프로젝트</a> · <a href="CHANGELOG.md">변경 기록</a></p>

<p align="center"><a href="README.md">English</a> · <a href="README_ZH.md">简体中文</a> · <a href="README_ZH-TW.md">繁體中文</a> · <a href="README_JA.md">日本語</a> · 한국어 · <a href="README_TR.md">Türkçe</a> · <a href="README_RU.md">Русский</a> · <a href="README_DE.md">Deutsch</a></p>

---

## 화면 미리보기

| 연결 개요 | 추천 채널 | 연속 Ping |
| :---: | :---: | :---: |
| [![연결 개요](docs/screenshots/connection-overview.png)](docs/screenshots/connection-overview.png) | [![추천 채널](docs/screenshots/channel-recommendations.png)](docs/screenshots/channel-recommendations.png) | [![연속 Ping](docs/screenshots/continuous-ping.png)](docs/screenshots/continuous-ping.png) |

### [Windows](windows/README.md)

| 연결 개요 | 주변 네트워크 세부 정보 |
| :---: | :---: |
| [![Windows · 연결 개요](docs/screenshots/windows-overview.png)](docs/screenshots/windows-overview.png) | [![Windows · 주변 네트워크 세부 정보](docs/screenshots/windows-network-details.png)](docs/screenshots/windows-network-details.png) |

### [OpenWrt · LuCI](router/README.md)

| 무선 인터페이스와 연결된 기기 | 공인 IP 및 추정 위치 |
| :---: | :---: |
| [![OpenWrt · LuCI · 무선 인터페이스와 연결된 기기](docs/screenshots/router-overview.png)](docs/screenshots/router-overview.png) | [![OpenWrt · LuCI · 공인 IP 및 추정 위치](docs/screenshots/router-public-ip.png)](docs/screenshots/router-public-ip.png) |

화면은 예시 데이터로 만들었으며 네트워크 이름, 주소, 측정값은 모두 가상입니다.

<a id="download"></a>

## 다운로드

[**다운로드 · WiFi-Clear-1.2.1.apk**](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.apk)

[Windows x64](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.0-windows-webview-dev-x64.zip) · [OpenWrt · LuCI](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1-2-openwrt/luci-app-wificlear_1.2.1-2_all.ipk)

서명된 APK는 Android 8.0 이상을 지원합니다. 앱의 표시 언어는 휴대전화 언어를 따르며 简体中文, 繁體中文, English, 日本語, 한국어, Türkçe, Русский, Deutsch를 지원합니다. 그 밖의 언어에서는 영어로 표시되며, 설정에서 바꿀 수도 있습니다. AR 측정에는 호환 기기와 Google Play Services for AR이 필요합니다.

<a id="start"></a>

## 빠른 시작

Wi-Fi에 연결한 뒤 **연결 개요 → 다시 스캔**에서 스캔 권한을 허용하세요. **채널 분석**에서 채널별 AP 수와 신호 세기를 비교할 수 있습니다. **도구 → Ping 테스트**에서 대상을 비우면 게이트웨이를 측정합니다. 무제한을 선택하면 앱이 전면에 있는 동안 계속 기록합니다.

<a id="features"></a>

## 주요 기능

- **신호와 채널.** RSSI, 주파수, 링크 속도를 표시하고 주변 AP의 채널 겹침을 추정해 대역과 폭에 따라 최대 두 채널을 제안합니다.
- **지연과 전송 속도.** ICMP 응답과 시간 초과를 개별 표시하고 로밍 중 손실을 기록합니다. LAN의 iPerf3 서버로 업로드와 다운로드 속도를 측정합니다.
- **현장 측정.** 평면도를 불러와 지점별로 측정하고 보고서를 내보냅니다. 호환 기기에서는 ARCore로 이동 경로를 기록합니다.
- **도구.** 연결과 DNS 점검, SSH와 Telnet, 서브넷과 PoE 전력 계산 및 LAN 기기 확인을 지원합니다.

<a id="faq"></a>

## 자주 묻는 질문

**모든 카메라가 식별되나요?** Ping 응답만으로는 종류를 알 수 없습니다. 로컬 DNS 이름, 서비스 광고, 열린 포트를 단서로 표시하므로 현장 확인이 필요합니다. 스캔 기록은 기기에 저장되며 웹이나 공인 IP 검사를 시작하면 해당 서비스에 접속합니다.

<a id="credits"></a>

## 참고한 프로젝트

- 제품 구상과 대부분의 기능 아이디어는 [fffbill](https://github.com/fffbill)에게서 나왔습니다. [CunZai77](https://github.com/CunZai77)가 기능을 다듬고 테스트하여 앱을 만들었습니다.
- [analiti](https://analiti.com/) — 신호·채널·연결 정보의 구성을 참고했습니다.
- [TP-LINK 网络百宝箱](https://security.tp-link.com.cn/m/service2/detail_article_4546.html) — 현장 측정 절차와 공학 계산 도구를 참고했습니다.
- 커뮤니티에서 공유한 ZHISHENG WEATHER TERMINAL 화면을 주요 측정값의 배치에 참고했습니다.

[ARCore · JSch · iPerf3 · Wireshark](app/src/main/assets/THIRD_PARTY_NOTICE.txt) · [빌드 안내](BUILD.md)
