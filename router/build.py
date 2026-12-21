"""Build architecture-independent LuCI files, an OpenWrt SDK package and a legacy opkg archive."""
import gzip
import io
from pathlib import Path
import shutil
import tarfile
import tempfile
import hashlib

here = Path(__file__).resolve().parent
project = here.parent
output = project / "build" / "router"
package = "luci-app-wificlear"
version = "1.2.0.6-3"
deps = ["luci-base", "lua", "libubus-lua", "luci-lib-jsonc", "luci-lib-nixio", "luci-lib-ip"]
status = """
  <section id="router-status" aria-label="路由器">
    <div class="rs-text"><b id="router-brand">WiFi 明白</b><span id="router-note" role="status">正在读取路由器…</span></div>
    <label class="radio-picker">无线接口<select id="router-radio"></select></label>
    <label>观测终端<select id="router-station"></select></label>
    <details><summary>接口详情</summary><pre id="router-facts"></pre></details>
    <button id="router-back" class="rs-action">返回 LuCI</button>
  </section>
  <div class="pill-row router-radios" id="router-radio-tabs" role="group" aria-label="无线接口"></div>
"""
wording = """
 Object.assign(O.en, {
   'win.public.action':'Look up public IP and location',
   'win.public.note':'The router asks ipify for its exit IP and sends that IP to ipwho.is for an approximate location. With split routing, other sites may see a different address.',
   'router.location':'Approximate IP location','router.noLocation':'Location unavailable'
 });
 Object.assign(O['zh-TW'], {
   'win.public.action':'查詢公開 IP 與所在地區',
   'win.public.note':'路由器向 ipify 查詢出口 IP，再將該 IP 傳給 ipwho.is 估算所在地區。使用代理分流時，各網站看到的出口可能不同。',
   'router.location':'IP 所在地區（估算）','router.noLocation':'暫時無法取得地區'
 });
 Object.assign(O['zh-CN'], {
   'win.public.action':'查询公网 IP 和归属地',
   'win.public.note':'路由器向 ipify 查询出口 IP，再将该 IP 发给 ipwho.is 估算归属地。开启代理分流时，不同网站看到的出口可能不同。',
   'router.location':'IP 归属地（估算）','router.noLocation':'归属地暂不可用',
   'badge.live':'路由器实时数据','sidebar.localOnly':'记录保存在此浏览器',
   'sidebar.localNote':'仅在手动测试时访问外网','overview.connectedUnverified':'已关联',
   'page.overviewSubtitle':'查看接入点、终端信号与协商速率。',
   'roamv.limits':'跟踪所选终端在本路由各接入点间的切换，最长 10 分钟。切到后台即停止。',
   'roamv.targetNote':'Ping 从路由器发出，反映路由器到目标的延迟。终端离开本机覆盖范围后无法继续跟踪。',
   'win.about.build':'OpenWrt · LuCI 路由器版','win.noAdapter.title':'有线模式',
   'win.noAdapter.body':'未检测到活动无线接口，仍可使用有线网络工具。',
   'win.noAdapter.head':'有线模式','win.radioOff.hint':'请在 LuCI 中查看无线状态',
   'win.connection.ipv4':'路由器 LAN 地址','win.connection.gateway':'WAN 网关',
   'win.connection.rxtx':'路由器接收 / 发送速率','win.connection':'接口信息',
   'win.terminal.open':'调用本机客户端','win.terminal.ssh':'需要浏览器所在设备安装支持 ssh:// 的客户端。请在客户端内核验主机密钥。',
   'win.terminal.telnet':'需要支持 telnet:// 的客户端。Telnet 明文传输凭据。',
   'tool.ssh.desc':'用本机 SSH 客户端连接指定主机','tool.telnet.desc':'用本机 Telnet 客户端连接指定主机',
   'tool.discovery.desc':'查看路由器 ARP 记录与 DHCP 租约','tool.cameras.desc':'根据设备名和厂商查找线索',
   'win.services.scope':'读取 ARP 和有效 DHCP 租约。保留记录的设备可能已离线。',
   'video.startFind':'读取设备列表','win.device.cached':'邻居或租约',
   'win.health.route':'测试从路由器发出，使用系统当前路由。','win.speed.iperf':'需要路由器安装 iperf3 并指定局域网服务端。',
   'win.diag.title':'路由器诊断','win.diag.route':'路由跟踪（IPv4）','win.diag.scope':'由路由器发起测试。邻居列表来自本机 ARP 记录和 DHCP 租约。',
   'win.device.cachedInterface':'记录来源 · {index}','trace.note':'由路由器逐跳跟踪到指定 IPv4 地址的路径，最多 16 跳。中途设备可能不响应。',
   'video.localDns':'DHCP 名称 · {e}',
   'win.health.encryption':'来自路由器驱动提供的加密信息。','win.scan.running':'等待无线驱动返回扫描结果。',
   'win.speed.partial':'下载中断，显示已收到的数据。','win.speed.error':'HTTPS 请求失败，状态码 {code}。',
   'video.discoveryNote':'显示路由器已知的邻居和有效租约。','video.dnsClue':'设备名含摄像头相关字样',
   'video.cameraIntro':'仅参考设备名和厂商。线索不能确认设备用途，也不能排除有未发现的设备。',
   'video.downloadNote':'从指定 HTTPS 地址下载到路由器，最多 16 秒。结果受出口链路和服务器影响。',
   'pro.consoleNote':'路由器发起 · 手动启动','pro.toolboxNote':'网络测试由路由器发起。切到后台后停止新的请求，已发出的请求可能持续到超时。',
   'roamv.introBody':'选中一台无线终端，保持本页面在前台，移动该终端并观察它在本机接口间的切换。',
   'roamv.timelineNote':'只记录本路由器观察到的变化。短暂切换可能漏记，BSSID 改变不能证明发生了快速漫游。',
   'glossary.signal.body':'概览显示路由器接收到的终端上行信号。数值越接近 0，信号越强。',
   'glossary.ip.body':'LAN 是路由器的局域网地址。WAN 是上游网络接口。',
   'glossary.ping.tip':'测试从路由器发出。测到网关的延迟无法代表手机的无线延迟。',
   'glossary.roam.body':'无线终端在接入点间切换，路由器只能看到本机驱动报告的关联变化。',
   'settings.privacy':'前台每 4 秒读取路由器状态。漫游测试会加快采样并向指定地址发送 Ping。导出文件可能包含网络名称和设备地址，请谨慎分享。',
   'settings.followSystemHint':'跟随浏览器切换深浅色','details.android14':'来自路由器无线驱动。',
   'details.noIeApi':'驱动未提供此网络的信息元素。','details.noPpdu':'驱动未提供逐包调度信息。',
   'details.phoneMaxRateNote':'{deviceModel} · 无线驱动报告的连接能力。',
   'suite.iperfNote':'填写局域网 iPerf3 服务端的地址和端口。路由器需安装 iperf3，默认端口为 5201。',
   'field.limitsNote':'每个项目最多 4 张图，每图最多 100 个点。平面图保存在浏览器中，测量位置由你手动标记。',
   'win.speed.httpsNote':'测量路由器出口下载速率。点击开始后请求下方地址，默认从 Cloudflare 下载 8 MiB。',
   'settings.scanNote':'只在手动操作时请求无线扫描。驱动可能返回缓存数据，扫描可能短暂影响连接。',
   'settings.languageSystemHint':'跟随浏览器语言','win.https.redirect':'请填写跳转后的最终 HTTPS 地址。'
 });
"""

def edit(path, replacements):
    text = path.read_text(encoding="utf-8")
    for before, after in replacements:
        if before not in text:
            raise ValueError(f"Review {path.name} integration: missing {before!r}")
        text = text.replace(before, after)
    path.write_text(text, encoding="utf-8")


def stage(root):
    ui = root / "www/luci-static/resources/wificlear"
    shutil.copytree(project / "windows/ui/app", ui,
                    ignore=shutil.ignore_patterns("mock-bridge.js", "preview.html", "bridge-webview2.js"))
    for filename in ("router.css", "router.js"):
        shutil.copyfile(here / filename, ui / filename)
    for src, dst in {
        "api": "www/cgi-bin/wifi-clear",
        "backend.lua": "usr/lib/lua/wifi_clear.lua",
        "view.js": "www/luci-static/resources/view/wificlear.js",
        "menu.json": "usr/share/luci/menu.d/luci-app-wificlear.json",
    }.items():
        path = root / dst
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(here / src, path)
        path.chmod(0o755 if src == "api" else 0o644)
    for src in ("LICENSE.md", "NOTICE.md", "app/src/main/assets/THIRD_PARTY_NOTICE.txt"):
        shutil.copyfile(project / src, ui / Path(src).name)
    edit(ui / "index.html", [
        ("connect-src 'none'", "connect-src 'self'; frame-src 'none'; form-action 'none'"),
        ("windows/bridge-webview2.js?v=1", f"router.js?v={version}"),
        ("</head>", f'<link rel="stylesheet" href="router.css?v={version}"></head>'),
        ("app.js?v=1.2.0", "app.js?v=router2"),
        ("windows/desktop.js?v=1", "windows/desktop.js?v=router2"),
        ("windows/i18n-windows.js?v=1", f"windows/i18n-windows.js?v={version}"),
        ("suite-ui.js?v=1.6.0", f"suite-ui.js?v={version}"),
        ('<div id="status-banner"', status + '<div id="status-banner"'),
        ("v1.2.0</span>", "OpenWrt · 1.2.0.6</span>"),
    ])
    edit(ui / "windows/i18n-windows.js", [(" var catalogs=", wording + " var catalogs=")])
    edit(ui / "video-tools.js", [("r.interfaceIndex??'—'", "r.service || '—'"),
                                 ("${r.service?'<small>'+e(r.service)+'</small>':''}", "")])
    edit(ui / "windows/desktop.js", [
        ("var live=!!(window.chrome&&window.chrome.webview);", "var live=true;"),
        ("var sec=c.auth", "if(!scan.width)scan={...scan,width:c.width};var sec=c.auth"),
        ("REMOVE.push('[data-field-action=\"monitor-sound\"]');", ""),
        ("if(banner&&adapterMissing())", "if(banner&&adapterMissing()&&!data().wired)"),
    ])
    edit(ui / "windows/diagnostics.js", [
        ("!window.chrome?.webview || ", ""),
        ("['A','AAAA','CNAME','NS','MX','TXT','PTR','SOA','SRV']", "['A / AAAA']"),
        ("wifi-clear-windows-diagnostic", "wifi-clear-router-diagnostic"),
    ])
    edit(ui / "app.js", [
        ("function overview(){", "function overview(){\n if(data.wired)return window.routerWiredCard(data)+quickRow()+'</div>';"),
        ("${quickRow()}${overviewSuggestion", "${quickRow()}${window.routerClients()}${overviewSuggestion"),
        ("width=scan?.width;", "width=n.width||scan?.width;"),
        ("else if(!data.wifiEnabled)", "else if(data.wired)html='';else if(!data.wifiEnabled)"),
    ])
    edit(ui / "suite-ui.js", [
        ('<section class="pro-detail"><div class="section-heading">',
         """<section class="pro-detail${id==='publicip'?' router-ip':''}"><div class="section-heading">"""),
        ("[T('common.source'),'ipify'],[T('common.notes'),r?.nativeCode?T('win.speed.error',{code:r.nativeCode}):'']",
         "...publicDetails(r)"),
        ("figs:[[T('win.public.provider'),T('common.source')]]",
         "figs:publicDetails(r).map(([label,value])=>[e(value),e(label)])"),
        ("function toolConsole(){", """function publicDetails(row) {
  if (!row?.ip) return [];
  const fields = [[T('router.location'), row.location || T('router.noLocation')]];
  if (row.isp) fields.push([T('suite.provider'), row.isp]);
  fields.push([T('common.source'), row.provider ? 'ipify + ipwho.is' : 'ipify']);
  return fields;
}
function toolConsole(){"""),
        ("busy()||!current.connected", "busy()||(!current.connected&&!current.gateway)"),
        ("case 'speedtest':if(v.speedMode==='https')", "case 'speedtest':if(env.data().curl===false&&env.data().iperf)v.speedMode='iperf';if(v.speedMode==='https')"),
        ("const speedMode=()=>select(", "const speedMode=()=>env.data().iperf===false||env.data().curl===false?'':select("),
    ])


def archive(files):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w",format=tarfile.GNU_FORMAT) as tar:
        folders = {p for name in files for p in Path(name).parents if p != Path(".")}
        for folder in sorted(folders):
            entry = tarfile.TarInfo("./"+folder.as_posix()+"/")
            entry.type = tarfile.DIRTYPE
            entry.mode = 0o755
            tar.addfile(entry)
        for name, value in files.items():
            data, mode = value
            entry = tarfile.TarInfo("./"+name)
            entry.mode, entry.size = mode, len(data)
            tar.addfile(entry, io.BytesIO(data))
    return gzip.compress(buf.getvalue(), compresslevel=9, mtime=0)


def emit(name, data):
    path = output / name
    path.write_bytes(data)
    digest = hashlib.sha256(data).hexdigest()
    (output / (name+".sha256")).write_text(f"{digest}  {name}\n",encoding="ascii")
    print(path, len(data), digest)


def build():
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        stage(root)
        files = {p.relative_to(root).as_posix(): (p.read_bytes(), p.stat().st_mode & 0o777)
                 for p in sorted(root.rglob("*")) if p.is_file()}
    size = sum(len(data) for data, _ in files.values())
    meta = f"""Package: {package}
Version: {version}
Architecture: all
Depends: {', '.join(deps)}
Section: luci
Installed-Size: {size}
Maintainer: CunZai77
Description: WiFi Clear router dashboard and network diagnostics
"""
    hook = (here / "refresh-cache").read_bytes()
    control = archive({"control": (meta.encode(),0o644), "postinst": (hook,0o755), "postrm": (hook,0o755)})
    emit(f"{package}_{version}_all.ipk", archive({
        "debian-binary": (b"2.0\n",0o644), "control.tar.gz": (control,0o644), "data.tar.gz": (archive(files),0o644)
    }))
    sdk = {f"{package}/files/{name}": item for name,item in files.items()}
    sdk[f"{package}/Makefile"] = ((here / "Makefile").read_bytes(),0o644)
    emit(f"{package}-sdk.tar.gz", archive(sdk))


if __name__=="__main__":
    build()
