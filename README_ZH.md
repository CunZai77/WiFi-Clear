<p align="center"><img src="docs/wifi-clear-icon.svg" width="112" height="112" alt=""></p>

<h1 align="center">WiFi 明白</h1>

<p align="center">在 Android 上对比 Wi-Fi 信道，追踪每次 Ping，并在平面图上标记信号强度。</p>

<p align="center">Android 8.0+ · <a href="https://github.com/CunZai77/WiFi-Clear/releases/tag/v1.2.1">v1.2.1</a> · <a href="https://github.com/CunZai77">CunZai77</a></p>

<p align="center"><a href="#download">下载</a> · <a href="#start">快速开始</a> · <a href="#features">主要功能</a> · <a href="#faq">常见问题</a> · <a href="#credits">参考与致谢</a> · <a href="CHANGELOG.md">更新记录</a></p>

<p align="center"><a href="README.md">English</a> · 简体中文 · <a href="README_ZH-TW.md">繁體中文</a> · <a href="README_JA.md">日本語</a> · <a href="README_KO.md">한국어</a> · <a href="README_TR.md">Türkçe</a> · <a href="README_RU.md">Русский</a> · <a href="README_DE.md">Deutsch</a></p>

---

## 界面截图

| 连接概览 | 信道推荐 | 持续 Ping |
| :---: | :---: | :---: |
| [![连接概览](docs/screenshots/connection-overview.png)](docs/screenshots/connection-overview.png) | [![信道推荐](docs/screenshots/channel-recommendations.png)](docs/screenshots/channel-recommendations.png) | [![持续 Ping](docs/screenshots/continuous-ping.png)](docs/screenshots/continuous-ping.png) |

### [Windows](windows/README.md)

| 连接概览 | 附近网络详情 |
| :---: | :---: |
| [![Windows · 连接概览](docs/screenshots/windows-overview.png)](docs/screenshots/windows-overview.png) | [![Windows · 附近网络详情](docs/screenshots/windows-network-details.png)](docs/screenshots/windows-network-details.png) |

### [OpenWrt · LuCI](router/README.md)

| 无线接口与关联终端 | 公网 IP 与归属地 |
| :---: | :---: |
| [![OpenWrt · LuCI · 无线接口与关联终端](docs/screenshots/router-overview.png)](docs/screenshots/router-overview.png) | [![OpenWrt · LuCI · 公网 IP 与归属地](docs/screenshots/router-public-ip.png)](docs/screenshots/router-public-ip.png) |

截图使用示例数据，网络名称、地址和读数均为虚构。

**[1.2.1 更新](CHANGELOG.md)** · Android、Windows 和 OpenWrt 的「公网 IP 查询」会显示出口 IP、估算归属地和网络提供方。手动查询时，应用向 ipify 获取出口地址，再将该地址发给 ipwho.is。若代理按网站分流，其他网站看到的出口可能不同。

<a id="download"></a>

## 下载

[**下载 · WiFi-Clear-1.2.1.apk**](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.apk)

[Windows x64](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.0-windows-webview-dev-x64.zip) · [OpenWrt · LuCI](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1-2-openwrt/luci-app-wificlear_1.2.1-2_all.ipk)

下载签名 APK，支持 Android 8.0 及以上，应用界面跟随手机语言，支持简体中文、繁體中文、English、日本語、한국어、Türkçe、Русский 和 Deutsch，其他语言显示英文，也可在设置中切换。AR 勘测需要兼容手机并安装 Google Play Services for AR。

<a id="start"></a>

## 快速开始

连接 Wi-Fi 后打开 **连接概览**。点 **刷新扫描**，按 Android 提示授予扫描权限。在 **信道分析** 比较推荐信道的重叠热点数和信号强度。要看延迟波动，打开 **专业工具 → Ping 测试**，目标留空即可测网关，选择「不限次数」可持续在前台记录。

<a id="features"></a>

## 主要功能

- **信号与信道。** 查看 RSSI、频率和协商速率。按频段和带宽比较最多两个建议，用附近热点估算信道重叠。
- **延迟与吞吐。** 逐包查看 ICMP 延迟和超时，记录漫游时的丢包，也可用同一局域网的 iPerf3 服务测上下行速率。
- **现场勘测。** 导入图纸，添加采样点并导出报告。兼容设备可以通过 ARCore 记录步行轨迹。
- **专业工具。** 检查连通性和 DNS，使用 SSH、Telnet，计算子网和 PoE 预算，查看局域网设备及摄像头线索。

<a id="faq"></a>

## 常见问题

**能认出所有摄像头吗？** 普通设备也会响应 Ping。应用根据本地 DNS 主机名、设备广播和开放端口提示线索，设备身份仍需核实。扫描历史保存在本机，主动发起网页或公网 IP 检查时会访问相应服务。

<a id="credits"></a>

## 参考与致谢

- 产品构想和大部分功能设想来自 [fffbill](https://github.com/fffbill)；[CunZai77](https://github.com/CunZai77) 负责完善功能、测试并把它做出来。
- [analiti](https://analiti.com/) — 参考了信号、信道和连接详情的组织方式.
- [TP-LINK 网络百宝箱](https://security.tp-link.com.cn/m/service2/detail_article_4546.html) — 参考了现场勘测流程与工程计算工具.
- 感谢社区分享 ZHISHENG WEATHER TERMINAL 的界面截图，为重要读数的排版提供了参考。

[ARCore · JSch · iPerf3 · Wireshark](app/src/main/assets/THIRD_PARTY_NOTICE.txt) · [构建指南](BUILD.md)
