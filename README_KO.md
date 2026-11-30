# WiFi Clear

채널을 바꾸면 간섭이 줄어들까요? 방을 옮길 때 연결이 끊겼을까요? 주변 AP를 비교하고 게이트웨이 응답 시간과 이동 중 신호 변화를 기록하세요.

**Android 8.0+** · **v1.1.5** · **[CunZai77](https://github.com/CunZai77)**

[English](README.md) · [简体中文](README_ZH.md) · [繁體中文](README_ZH-TW.md) · [日本語](README_JA.md) · 한국어 · [Türkçe](README_TR.md) · [Русский](README_RU.md) · [Deutsch](README_DE.md)

[다운로드](#download) · [빠른 시작](#start) · [주요 기능](#features) · [자주 묻는 질문](#faq) · [참고한 프로젝트](#credits) · [변경 기록](CHANGELOG.md)

## 화면 미리보기

| 연결 개요 | 추천 채널 | 연속 Ping |
| :---: | :---: | :---: |
| [![연결 개요](docs/screenshots/connection-overview.png)](docs/screenshots/connection-overview.png) | [![추천 채널](docs/screenshots/channel-recommendations.png)](docs/screenshots/channel-recommendations.png) | [![연속 Ping](docs/screenshots/continuous-ping.png)](docs/screenshots/continuous-ping.png) |

예시 측정값을 사용했으며 네트워크 이름과 주소는 가렸습니다.

<a id="download"></a>

## 다운로드

[**다운로드 · WiFi-Clear-1.1.5.apk**](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.1.5/WiFi-Clear-1.1.5.apk)

서명된 APK는 Android 8.0 이상을 지원합니다. 앱의 표시 언어는 중국어 간체입니다. AR 측정에는 호환 기기와 Google Play Services for AR이 필요합니다.

<a id="start"></a>

## 빠른 시작

Wi-Fi에 연결한 뒤 **连接概览 → 刷新扫描**에서 스캔 권한을 허용하세요. **信道分析**에서 채널별 AP 수와 신호 세기를 비교할 수 있습니다. **专业工具 → Ping 测试**에서 대상을 비우면 게이트웨이를 측정합니다. 무제한을 선택하면 앱이 전면에 있는 동안 계속 기록합니다.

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

- [analiti](https://analiti.com/) — 신호·채널·연결 정보의 구성을 참고했습니다.
- [TP-LINK 网络百宝箱](https://security.tp-link.com.cn/m/service2/detail_article_4546.html) — 현장 측정 절차와 공학 계산 도구를 참고했습니다.
- [CC Switch](https://github.com/farion1231/cc-switch) — 다국어 README 탐색 방식을 참고했습니다.
- 커뮤니티에서 공유한 ZHISHENG WEATHER TERMINAL 화면을 주요 측정값의 배치에 참고했습니다.

[ARCore · JSch · iPerf3 · Wireshark](app/src/main/assets/THIRD_PARTY_NOTICE.txt) · [빌드 안내](BUILD.md)
