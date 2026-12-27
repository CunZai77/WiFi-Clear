<p align="center"><img src="docs/wifi-clear-icon.svg" width="112" height="112" alt=""></p>

<h1 align="center">WiFi Clear</h1>

<p align="center">Android で Wi-Fi チャンネルを比較し、Ping の応答を追跡しながら、電波強度を平面図に記録できます。</p>

<p align="center">Android 8.0+ · <a href="https://github.com/CunZai77/WiFi-Clear/releases/tag/v1.2.1">v1.2.1</a> · <a href="https://github.com/CunZai77">CunZai77</a></p>

<p align="center"><a href="#download">ダウンロード</a> · <a href="#start">はじめに</a> · <a href="#features">主な機能</a> · <a href="#faq">よくある質問</a> · <a href="#credits">参考にしたプロジェクト</a> · <a href="CHANGELOG.md">変更履歴</a></p>

<p align="center"><a href="README.md">English</a> · <a href="README_ZH.md">简体中文</a> · <a href="README_ZH-TW.md">繁體中文</a> · 日本語 · <a href="README_KO.md">한국어</a> · <a href="README_TR.md">Türkçe</a> · <a href="README_RU.md">Русский</a> · <a href="README_DE.md">Deutsch</a></p>

---

## 画面例

| 接続の概要 | 推奨チャンネル | 連続 Ping |
| :---: | :---: | :---: |
| [![接続の概要](docs/screenshots/connection-overview.png)](docs/screenshots/connection-overview.png) | [![推奨チャンネル](docs/screenshots/channel-recommendations.png)](docs/screenshots/channel-recommendations.png) | [![連続 Ping](docs/screenshots/continuous-ping.png)](docs/screenshots/continuous-ping.png) |

### [Windows](windows/README.md)

| 接続の概要 | 周辺ネットワークの詳細 |
| :---: | :---: |
| [![Windows · 接続の概要](docs/screenshots/windows-overview.png)](docs/screenshots/windows-overview.png) | [![Windows · 周辺ネットワークの詳細](docs/screenshots/windows-network-details.png)](docs/screenshots/windows-network-details.png) |

### [OpenWrt · LuCI](router/README.md)

| 無線インターフェースと接続端末 | グローバル IP と推定地域 |
| :---: | :---: |
| [![OpenWrt · LuCI · 無線インターフェースと接続端末](docs/screenshots/router-overview.png)](docs/screenshots/router-overview.png) | [![OpenWrt · LuCI · グローバル IP と推定地域](docs/screenshots/router-public-ip.png)](docs/screenshots/router-public-ip.png) |

画面はサンプルデータで作成しています。ネットワーク名、アドレス、測定値は架空のものです。

<a id="download"></a>

## ダウンロード

[**ダウンロード · WiFi-Clear-1.2.1.apk**](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.apk)

[Windows x64](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.0-windows-webview-dev-x64.zip) · [OpenWrt · LuCI](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1-2-openwrt/luci-app-wificlear_1.2.1-2_all.ipk)

Android 8.0 以降に署名済み APK をインストールできます。アプリの表示言語は端末の言語に合わせて、简体中文・繁體中文・English・日本語・한국어・Türkçe・Русский・Deutsch から選ばれます。それ以外の言語では英語で表示され、設定から変更することもできます。AR 調査には対応端末と Google Play Services for AR が必要です。

<a id="start"></a>

## はじめに

Wi-Fi に接続して **概要 → 再スキャン** を押し、スキャンの権限を許可します。**チャンネル** で候補ごとの AP 数と電波強度を比較します。**ツール → Ping テスト** で宛先を空欄にするとゲートウェイを測定できます。回数無制限を選ぶと画面を開いている間は記録が続きます。

<a id="features"></a>

## 主な機能

- **電波とチャンネル。** RSSI、周波数、リンク速度を表示。周辺 AP の重なりを推定し、帯域と幅に応じて最大二つの候補を示します。
- **遅延と速度。** ICMP 応答とタイムアウトを個別に表示し、ローミング中の損失を記録。LAN 上の iPerf3 サーバーで送受信速度を測定できます。
- **現地調査。** 間取り図に測定点を置き、結果を書き出せます。対応端末では ARCore で歩行経路も記録できます。
- **ツール。** 疎通と DNS の確認、SSH、Telnet、サブネットや PoE 電力の計算、LAN 内の端末の確認に対応します。

<a id="faq"></a>

## よくある質問

**すべてのカメラを識別できますか？** Ping に応答しても機種が判明するとは限りません。ローカル DNS 名、広告されたサービス、開放ポートから候補を示します。結果は現場で確認してください。履歴は端末に保存され、ウェブや公開 IP の検査時は該当サービスに接続します。

<a id="credits"></a>

## 参考にしたプロジェクト

- 製品の構想と機能アイデアの大部分は [fffbill](https://github.com/fffbill) によるものです。[CunZai77](https://github.com/CunZai77) が機能を仕上げ、テストし、アプリを作りました。
- [analiti](https://analiti.com/) — 電波・チャンネル・接続情報の構成を参考にしました.
- [TP-LINK 网络百宝箱](https://security.tp-link.com.cn/m/service2/detail_article_4546.html) — 現地調査の流れと計算ツールを参考にしました.
- 主要な数値の見せ方には、コミュニティから寄せられた ZHISHENG WEATHER TERMINAL の画面を参考にしました。

[ARCore · JSch · iPerf3 · Wireshark](app/src/main/assets/THIRD_PARTY_NOTICE.txt) · [ビルド手順](BUILD.md)
