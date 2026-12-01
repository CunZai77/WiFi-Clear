# Interface languages and terms

The interface is translated into the eight languages the READMEs are published in. Catalogs live in `app/src/main/assets/i18n/<lang>.js`, one key per string, keys named by meaning. `zh-CN.js` is the source; `tests/i18n.test.cjs` checks that every catalog has the same keys and the same placeholders.

Text the Java side shows or sends to the page lives in Android string resources: `app/src/main/res/values/strings.xml` (English, also the fallback), `values-zh`, `values-b+zh+Hant` (繁體; also used for zh-HK and zh-MO), `values-ja`, `values-ko`, `values-tr`, `values-ru` and `values-de`. `L10n.java` resolves them with the choice stored in settings. The same test file checks that every folder has the same names and format arguments.

How to write a message:

- Whole sentences with named placeholders, `{name}`. Never build a sentence from pieces in code.
- Counts that change the noun use a plural form: `{count, plural, one {# network} other {# networks}}`. Russian needs `one`, `few`, `many` and `other`; Chinese, Japanese and Korean use only `other` with the counter in the sentence.
- Measurement values keep their dot decimal, units and precision in every language. Protocol names and abbreviations stay as they are: SSID, BSSID, RSSI, dBm, MLO, MLD, WPA3, iPerf3, PoE, CIDR, MCS, OFDMA, ICMP, TTL, RTT.
- Use the wording Android itself uses for system things (Wi-Fi settings, location permission) in that language.
- Keep the tone of the Chinese source: plain and calm, explaining without talking down.

## Term list

| 简体中文 | 繁體中文 (台灣) | English | 日本語 | 한국어 | Türkçe | Русский | Deutsch |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WiFi 明白 (app name) | WiFi 明白 | WiFi Clear | WiFi Clear | WiFi Clear | WiFi Clear | WiFi Clear | WiFi Clear |
| Wi-Fi / 无线网络 | Wi-Fi / 無線網路 | Wi-Fi | Wi-Fi | Wi-Fi | Wi-Fi | Wi-Fi | WLAN |
| 信号 / 信号强度 | 訊號 / 訊號強度 | signal / signal strength | 電波 / 信号強度 | 신호 / 신호 세기 | sinyal / sinyal gücü | сигнал / уровень сигнала | Signal / Signalstärke |
| 信道 | 頻道 | channel | チャンネル | 채널 | kanal | канал | Kanal |
| 频段 | 頻段 | band | 帯域 | 대역 | bant | диапазон | Band |
| 信道宽度 | 頻寬 | channel width | チャンネル幅 | 채널 폭 | kanal genişliği | ширина канала | Kanalbreite |
| 重叠 | 重疊 | overlap | 重なり | 겹침 | çakışma | перекрытие | Überlappung |
| 热点 (AP) | 基地台 (AP) | access point (AP) | アクセスポイント (AP) | AP | erişim noktası (AP) | точка доступа (AP) | Zugangspunkt (AP) |
| 热点标识 | 基地台識別碼 | BSSID | BSSID | BSSID | BSSID | BSSID | BSSID |
| 附近网络 | 附近網路 | nearby networks | 周辺のネットワーク | 주변 네트워크 | yakındaki ağlar | сети рядом | WLANs in der Nähe |
| 漫游 | 漫遊 | roaming | ローミング | 로밍 | dolaşım (roaming) | роуминг | Roaming |
| 连接速率 | 連線速率 | link speed | リンク速度 | 링크 속도 | bağlantı hızı | скорость соединения | Verbindungsrate |
| 协商速率 | 協商速率 | negotiated rate | ネゴシエート速度 | 협상 속도 | anlaşılan hız | согласованная скорость | ausgehandelte Rate |
| 延迟 | 延遲 | latency | 遅延 | 지연 | gecikme | задержка | Latenz |
| 超时 | 逾時 | timeout | タイムアウト | 시간 초과 | zaman aşımı | тайм-аут | Zeitüberschreitung |
| 未响应 | 未回應 | unanswered | 無応答 | 응답 없음 | yanıtsız | без ответа | unbeantwortet |
| 丢包率 | 封包遺失率 | packet loss | パケットロス | 패킷 손실 | paket kaybı | потери пакетов | Paketverlust |
| 网关 | 閘道 | gateway | ゲートウェイ | 게이트웨이 | ağ geçidi | шлюз | Gateway |
| 局域网 / 内网 | 區域網路 | LAN | LAN | LAN | yerel ağ | локальная сеть | LAN |
| 扫描 | 掃描 | scan | スキャン | 스캔 | tarama | сканирование | Scan |
| 工具箱 | 工具箱 | toolbox | ツールボックス | 도구 상자 | araç kutusu | инструменты | Werkzeugkasten |
| 网络体检 | 網路健檢 | health check | ネットワーク診断 | 네트워크 점검 | ağ sağlık kontrolü | проверка сети | Netzwerk-Check |
| 验收测试 | 驗收測試 | acceptance test | 受け入れ試験 | 인수 테스트 | kabul testi | приёмочный тест | Abnahmetest |
| 勘测 | 勘測 | survey | 現地調査 | 현장 측정 | saha ölçümü | обследование | Messung vor Ort |
| 图纸 / 平面图 | 平面圖 | floor plan | 間取り図 | 평면도 | kat planı | план помещения | Grundriss |
| 点位 | 量測點 | point | 測定点 | 측정 지점 | ölçüm noktası | точка измерения | Messpunkt |
| 项目 | 專案 | project | プロジェクト | 프로젝트 | proje | проект | Projekt |
| 示例 / 演示模式 | 範例 / 示範模式 | sample / demo mode | サンプル / デモモード | 예시 / 데모 모드 | örnek / demo modu | пример / демо-режим | Beispiel / Demomodus |
| 本机 | 本機 | this phone | この端末 | 이 기기 | bu telefon | этот телефон | dieses Gerät |
| 终端 (LAN device) | 裝置 | device | 端末 | 기기 | cihaz | устройство | Gerät |
| 位置权限 | 位置資訊權限 | location permission | 位置情報の権限 | 위치 권한 | konum izni | доступ к местоположению | Standortberechtigung |
| Wi-Fi 设置 | Wi-Fi 設定 | Wi-Fi settings | Wi-Fi 設定 | Wi-Fi 설정 | Wi-Fi ayarları | настройки Wi-Fi | WLAN-Einstellungen |

Nobody on the project reads Japanese, Korean, Turkish, Russian or German natively; corrections from native speakers are welcome. Keep this table in step with the catalogs when a term changes.
