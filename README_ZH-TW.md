<p align="center"><img src="docs/wifi-clear-icon.svg" width="112" height="112" alt=""></p>

<h1 align="center">WiFi 明白</h1>

<p align="center">在 Android 上比較 Wi-Fi 頻道、追蹤每次 Ping，並在平面圖上標記訊號強度。</p>

<p align="center">Android 8.0+ · <a href="https://github.com/CunZai77/WiFi-Clear/releases/tag/v1.2.1">v1.2.1</a> · <a href="https://github.com/CunZai77">CunZai77</a></p>

<p align="center"><a href="#download">下載</a> · <a href="#start">快速入門</a> · <a href="#features">主要功能</a> · <a href="#faq">常見問題</a> · <a href="#credits">參考與致謝</a> · <a href="CHANGELOG.md">更新紀錄</a></p>

<p align="center"><a href="README.md">English</a> · <a href="README_ZH.md">简体中文</a> · 繁體中文 · <a href="README_JA.md">日本語</a> · <a href="README_KO.md">한국어</a> · <a href="README_TR.md">Türkçe</a> · <a href="README_RU.md">Русский</a> · <a href="README_DE.md">Deutsch</a></p>

---

## 介面截圖

| 連線概覽 | 頻道建議 | 持續 Ping |
| :---: | :---: | :---: |
| [![連線概覽](docs/screenshots/connection-overview.png)](docs/screenshots/connection-overview.png) | [![頻道建議](docs/screenshots/channel-recommendations.png)](docs/screenshots/channel-recommendations.png) | [![持續 Ping](docs/screenshots/continuous-ping.png)](docs/screenshots/continuous-ping.png) |

### [Windows](windows/README.md)

| 連線概覽 | 附近網路詳細資料 |
| :---: | :---: |
| [![Windows · 連線概覽](docs/screenshots/windows-overview.png)](docs/screenshots/windows-overview.png) | [![Windows · 附近網路詳細資料](docs/screenshots/windows-network-details.png)](docs/screenshots/windows-network-details.png) |

### [OpenWrt · LuCI](router/README.md)

| 無線介面與已連線裝置 | 公開 IP 與所在地區 |
| :---: | :---: |
| [![OpenWrt · LuCI · 無線介面與已連線裝置](docs/screenshots/router-overview.png)](docs/screenshots/router-overview.png) | [![OpenWrt · LuCI · 公開 IP 與所在地區](docs/screenshots/router-public-ip.png)](docs/screenshots/router-public-ip.png) |

截圖使用範例資料，網路名稱、位址與讀數皆為虛構。

<a id="download"></a>

## 下載

[**下載 · WiFi-Clear-1.2.1.apk**](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.apk)

[Windows x64](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.0-windows-webview-dev-x64.zip) · [OpenWrt · LuCI](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1-2-openwrt/luci-app-wificlear_1.2.1-2_all.ipk)

下載已簽署的 APK，支援 Android 8.0 以上版本。應用程式介面跟隨手機語言，支援簡體中文、繁體中文、English、日本語、한국어、Türkçe、Русский 與 Deutsch，其他語言顯示英文，也可在設定中切換。AR 勘測需要相容的手機及 Google Play Services for AR。

<a id="start"></a>

## 快速入門

連上 Wi-Fi，在 **連線概覽** 點選 **重新掃描** 並依提示授予權限。開啟 **頻道分析** 比較建議頻道的重疊基地台數與訊號強度。要觀察延遲，開啟 **專業工具 → Ping 測試**，目標留白即可測試閘道，並可選擇在前景持續記錄。

<a id="features"></a>

## 主要功能

- **訊號與頻道。** 查看 RSSI、頻率及連線速率。依頻段與頻寬比較最多兩個建議頻道，重疊程度由附近基地台估算。
- **延遲與傳輸速率。** 查看每筆 ICMP 回應與逾時，記錄漫遊時的封包遺失，並用區域網路內的 iPerf3 伺服器測量上下載。
- **現場勘測。** 匯入平面圖、放置量測點並匯出報表。相容手機可用 ARCore 記錄行走軌跡。
- **工具箱。** 檢查 DNS 與連線、使用 SSH 和 Telnet、計算子網路及 PoE 供電預算，或查看區域網路裝置。

<a id="faq"></a>

## 常見問題

**能辨識每一台攝影機嗎？** 裝置回應 Ping 時可能沒有提供類型資訊。應用程式會依本機 DNS 名稱、裝置廣播及開放連接埠列出線索，仍需核實。掃描紀錄保存在手機，啟動網頁或公用 IP 檢查時會連線到對應服務。

<a id="credits"></a>

## 參考與致謝

- 產品構想和大部分功能設想來自 [fffbill](https://github.com/fffbill)；[CunZai77](https://github.com/CunZai77) 負責完善功能、測試並將其實作出來。
- [analiti](https://analiti.com/) — 參考其訊號、頻道及連線資訊的編排.
- [TP-LINK 网络百宝箱](https://security.tp-link.com.cn/m/service2/detail_article_4546.html) — 參考其現場勘測流程及工程計算工具.
- 社群分享的 ZHISHENG WEATHER TERMINAL 畫面為主要讀數的視覺層次提供了參考。

[ARCore · JSch · iPerf3 · Wireshark](app/src/main/assets/THIRD_PARTY_NOTICE.txt) · [建置指南](BUILD.md)
