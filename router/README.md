# WiFi 明白 · LuCI 路由器版 1.2.0.6-3

在 MT6000 上，使用 root 登录 LuCI，进入 **服务 → WiFi 明白**。旧书签可以直接访问同一管理地址下的 `/cgi-bin/luci/admin/services/wificlear`。如果菜单没有更新，重新加载 LuCI。

| 无线接口与关联终端 | 公网 IP 与归属地 |
| :---: | :---: |
| [![连接概览](../docs/screenshots/router-overview.png)](../docs/screenshots/router-overview.png) | [![公网 IP 查询](../docs/screenshots/router-public-ip.png)](../docs/screenshots/router-public-ip.png) |

截图使用示例数据。

## 查看代理出口

打开 **专业工具 → 公网 IP 查询**，点击 **查询公网 IP 和归属地**。路由器先从 ipify 获取 IPv4 或 IPv6 出口地址，再将这个地址发给 [ipwho.is](https://ipwhois.io/documentation) 查询大致地区和网络提供方。只在手动查询时发出请求。归属地查询超时或返回的地址不匹配时，页面仍显示已查到的 IP。

开启 Clash 等分流工具时，页面显示路由器访问 ipify 使用的出口。其他网站可能走不同的节点，单独运行在终端上的代理也可能使用不同的出口。IP 库给出的城市只代表估算位置。

## 验收建议

1. 在概览中选择无线接口和一台在用的终端。展开「接口详情」核对信道、关联地址、上行信号及收发速率。移动所选终端，观察信号曲线。路由器接收到的信号与手机接收到的信号可能不同。多块网卡分别选择。
2. 方便短暂中断无线连接时，点击「刷新扫描」并确认。查看附近网络和信道分析。驱动可能拒绝接入点扫描或提供缓存结果。插件不会切换信道或修改无线设置。
3. 在「专业工具」打开终端查找、网络体检、Ping 和子网计算器。设备列表读取 ARP 和 DHCP 租约，记录可能滞后。摄像头线索只参考设备名和厂商，无法判断设备用途。诊断请仅用于有权测试的目标。
4. 可手动导入平面图、标记测点、导出工程和报告。浏览器保存工程和历史，导出可能带有地址和网络名称。没有拍摄、光学检测或 AR 走测。漫游只观察本路由器可见的关联切换，保持页面在前台。
5. 无活动无线接口时查看 WAN、网关和有线工具。无信号字段时无法做依赖信号的测量。默认读取 lan 和 wan，另尝试 br-lan 与有默认路由的接口。多 WAN、专有驱动及访客隔离需单独验证。

## 支持范围

- 实测设备为 GL-MT6000，QWRT，系统标识 OpenWrt 25.12.3，使用 opkg。安装文件约 1 MB，解压约 2.7 MB，另需依赖及运行空间。包内只有脚本、静态资源及数据。优先在相同环境验收。
- 需要新版 LuCI 视图、rpcd、ubus、uhttpd 的 Lua CGI 支持（直接执行带解释器的脚本）、Lua 5.1、libubus-lua、luci-lib-jsonc、luci-lib-nixio 和 luci-lib-ip。无线功能使用 ubus iwinfo 的 devices、info、assoclist 和 scan。指定 CPU 架构之外，还需匹配固件的依赖和接口。只支持 LuCI 管理会话，接口校验会话、令牌、root 身份和网络配置权限。未开启外部管理端口。
- Ping、路由跟踪和 DNS 使用路由器上的 ping、traceroute 和 nslookup。网页下载、体检中的 HTTPS 及公网 IP 查询依赖 curl 与有效的 CA 证书。手动测速默认请求 Cloudflare 8 MiB，目标可改。服务与本项目无合作关系。公网 IP 查询请求 ipify。速率反映路由器出口。切到后台停止继续发起测试，已发出的请求可能运行到超时。
- 局域网测速需路由器安装 iperf3，另一台设备提供 iPerf3 服务。MT6000 本次未安装此依赖。SSH 和 Telnet 交给浏览器所在设备的协议客户端，插件不接收登录密码。Telnet 是明文协议。路由器专属提示以简体中文为主。
- 在 MT6000 上验证了插件升级、安装文件校验、未登录拒绝、无线状态读取和公网出口归属地查询。浏览器使用合成数据验证了 24 个工具页、模拟扫描、Ping、终端查找、归属地缺失、IPv6 显示、窄屏和有线模式。未做实机主动无线扫描、跨接口漫游、iPerf3、全速下载及其他机型验证。

## 安装与卸载

具备上述依赖的 opkg 设备可以核对配套 SHA-256 再在 LuCI 的软件包页面上传 IPK，或把包和校验文件放到 /tmp 后运行以下命令。请勿跳过依赖检查。

```sh
cd /tmp
sha256sum -c luci-app-wificlear_1.2.0.6-3_all.ipk.sha256
opkg install ./luci-app-wificlear_1.2.0.6-3_all.ipk
```

卸载可在软件包页面移除 luci-app-wificlear，或运行 `opkg remove luci-app-wificlear`。不会自动删除浏览器里的历史和工程。

## 从源码构建

在仓库根目录执行 `python3 router/build.py` 可生成 build/router 内的 IPK 和 SDK 源码包。打包脚本复用 windows/ui/app 下的界面，在构建目录中应用 LuCI 适配，保留项目许可和第三方声明。

针对 apk 设备，将 luci-app-wificlear-sdk.tar.gz 解压到目标固件 SDK 的 package/ 下，准备匹配的依赖，执行 `make menuconfig` 选中该包，再执行 `make package/luci-app-wificlear/compile V=s`。安装匹配固件的生成包。此路径尚未实机验证，请勿直接将 IPK 改名为 APK。

浏览器回归需 Node、Playwright 和 Chromium，设置 CHROME 指向浏览器可执行文件，使用空的 build/webtest 目录运行以下命令。

```sh
python3 -B -c 'from pathlib import Path; import sys; sys.path.insert(0,"router"); import build; build.stage(Path("build/webtest"))'
node router/smoke.cjs
```
