# WiFi 明白 macOS 第一版

这一版是在 Linux 上写的。这台机器没有 macOS SDK，也没有 Xcode，所以 **未在 Mac 上编译**，没有跑过 `xcodebuild`。请在你自己的 Mac 笔记本上用 Xcode 编译运行。

这是 AppKit 加 WKWebView 的原生 macOS 应用，不是用 Mac Catalyst 套 iOS 工程。窗口打开后加载的是仓库里现有的安卓网页界面，没有另做一套 UI。

## 在 Mac 上编译

需要 **Xcode 16 或更新版本**。工程文件是 Xcode 16 的同步目录格式（`objectVersion = 77`）。更老的 Xcode 打不开 `macos/WiFiClear.xcodeproj`。系统要是 macOS 13 或更新版本。

不需要付费的 Apple Developer Program。这个应用不开 App Sandbox，不进 App Store，也不用推送、iCloud 或网络扩展。个人 Apple ID 的 Personal Team 可以给这种本机运行的 Mac 应用签名。付费账号只在你以后要上架、打开沙盒或加那些付费能力时才需要。

1. 安装 Xcode 16 或更新版本，第一次打开时接受许可，并装上 macOS 平台。
2. 克隆这个分支（不要克隆 `main` 再自己找文件）：

   ```sh
   git clone --branch macos/app https://github.com/CunZai77/WiFi-Clear.git
   cd WiFi-Clear
   ```

3. 用 Xcode 打开工程文件：

   ```sh
   open macos/WiFiClear.xcodeproj
   ```

   打开的是 `macos/WiFiClear.xcodeproj`，目标叫 WiFiClear，产物是 `WiFiClear.app`。
4. 选中左侧的 WiFiClear 工程，再选中 WiFiClear 目标，打开 Signing & Capabilities。把 Team 选成你的个人团队（Personal Team，名字一般是你的 Apple ID）。Bundle Identifier 默认是 `cn.wificlear.app.macos`。如果提示已被占用，改成 `cn.wificlear.app.macos.你的名字`，只改这一处。
5. 不要勾选 App Sandbox。沙盒会挡住 CoreWLAN、`ping` 和发现设备用的套接字。不要添加 Push、iCloud、App Groups 或 Network Extension。
6. 窗口顶部的运行目标选 **My Mac**。菜单 Product → Run（或按 ⌘R）。
7. 第一次运行，系统会问定位。点允许。macOS 要等应用获准定位，才会把当前 Wi-Fi 名称、BSSID、信号和附近网络交给应用。本应用不记录坐标，也不上传。
8. 若你拒绝定位，或系统没有把某项无线读数交出来，界面会显示「此设备不提供」，不会用猜测的数字去填。

第一次签名时，Xcode 会让你用 Apple ID 登录。选个人团队即可。如果 Run 之前签名栏是空的，先选上 Personal Team，再 Run。

## 系统不给的读数

公开的 `CWChannelBand` 文档只有 2.4 GHz 和 5 GHz。6 GHz 或其他文档没列出的频段，信道会显示「此设备不提供」，不会拿一个未公开的枚举值去猜。

信道宽度只有系统明确给出 20 MHz 时才写入页面。更宽的信道不靠主信道频率去画一块占用；信标里如果真有信息元素，仍交给页面自己的解析器。

没有单独的接收速率和发送速率时，只在系统给出一个 `transmitRate` 时填写协商速率，不会把一个数拆成两个。

SSH 没有做：没有内置客户端，也不会把密码放进命令行。步行勘测和相机光学检查是安卓能力，这里显示「此设备不提供」。

局域网测速需要本机已经装好的 `iperf3`，路径是 `/opt/homebrew/bin/iperf3`、`/usr/local/bin/iperf3` 或 `/usr/bin/iperf3` 之一。没装就提示缺少程序，不估算速率。专业工具里的 HTTPS 下载测速按页面填写的地址实打实下载，不外推。

功能对照见 [COVERAGE.md](COVERAGE.md)。
