import Foundation
import Network

/// One foreground test at a time. Results are the bytes and times the system actually returned.
final class ToolRunner {
    var onPro: ([String: Any]) -> Void = { _ in }
    var onSuite: ([String: Any]) -> Void = { _ in }
    var onRoam: ([String: Any]) -> Void = { _ in }
    var onFail: (String) -> Void = { _ in }
    var onError: (String) -> Void = { _ in }

    private let lock = NSLock()
    private var generation = 0
    private var mode = ""
    private var jobID = ""
    private var flag = StopFlag()
    private var telnet: TelnetSession?
    private var roamTimer: DispatchSourceTimer?
    private var roamStarted = Date()
    private let queue = DispatchQueue(label: "wificlear.tools")

    var busy: Bool {
        lock.lock()
        defer { lock.unlock() }
        return !mode.isEmpty
    }

    func runProfessional(_ json: String, link: LinkFacts) {
        start("pro", json: json, link: link)
    }

    func runSuite(_ json: String, link: LinkFacts) {
        start("suite", json: json, link: link)
    }

    func stopProfessional(_ reason: String) { stop(matching: "pro", reason: reason) }
    func stopSuite(_ reason: String) { stop(matching: "suite", reason: reason) }
    func stopRoaming(_ reason: String) { stop(matching: "roam", reason: reason) }

    func stopAll(_ reason: String) {
        lock.lock()
        let current = mode
        lock.unlock()
        if !current.isEmpty { stop(matching: current, reason: reason) }
    }

    func sendTerminal(_ line: String) {
        lock.lock()
        let session = telnet
        lock.unlock()
        session?.send(line)
    }

    func startRoaming(target: String, interval: Int, sample: @escaping () -> [String: Any]) {
        guard IPv4.parse(target) != nil else { failRoam("漫游目标要是一个 IPv4 地址"); return }
        guard [1000, 2000, 5000].contains(interval) else { failRoam("间隔只能是 1 秒、2 秒或 5 秒"); return }
        let first = sample()
        let connected = first["connected"] as? Bool ?? false
        let bssid = first["bssid"] as? String ?? ""
        let ssid = first["ssid"] as? String ?? ""
        if !connected || OuiLookup.hex(bssid) == nil || ssid.isEmpty {
            failRoam(Phrase.notProvided + "。没有当前 Wi-Fi 的名称和 BSSID，漫游测试不开始，也不用别的读数代替。")
            return
        }
        guard begin(mode: "roam") else { failRoam("先停止正在进行的测试"); return }
        let id = jobID
        let token = generation
        let flag = self.flag
        roamStarted = Date()
        var start = first
        start["type"] = "start"
        start["id"] = id
        start["target"] = target
        start["interval"] = interval
        start["wallTime"] = Int(Date().timeIntervalSince1970 * 1000)
        var seeded = first
        seeded["t"] = 0
        start["sample"] = seeded
        onRoam(start)
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now(), repeating: .milliseconds(250))
        var nextProbe = Date()
        timer.setEventHandler { [weak self] in
            guard let self, self.active(token) else { return }
            if Date().timeIntervalSince(self.roamStarted) > 600 {
                self.stop(matching: "roam", reason: "已到 10 分钟上限")
                return
            }
            var event = sample()
            event["type"] = "sample"
            event["id"] = id
            event["t"] = Int(Date().timeIntervalSince(self.roamStarted) * 1000)
            self.onRoam(event)
            if Date() >= nextProbe {
                nextProbe = Date().addingTimeInterval(Double(interval) / 1000)
                let began = Date()
                let name = (event["interface"] as? String) ?? ""
                let probe = NetTools.ping(host: target, interface: name, timeoutMs: 800, size: 32, flag: flag)
                var row: [String: Any] = [
                    "type": "probe", "id": id,
                    "t": Int(began.timeIntervalSince(self.roamStarted) * 1000),
                    "end": Int(Date().timeIntervalSince(self.roamStarted) * 1000),
                    "sent": probe.sent, "status": probe.status, "detail": probe.detail
                ]
                if let ms = probe.ms { row["rtt"] = ms }
                if self.active(token) { self.onRoam(row) }
            }
        }
        roamTimer = timer
        timer.resume()
    }

    private func failRoam(_ text: String) {
        onError(text)
        onFail("onRoamStartFailed")
    }

    private func start(_ kind: String, json: String, link: LinkFacts) {
        guard let data = json.data(using: .utf8),
              let cfg = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let name = cfg["kind"] as? String else {
            refuse(kind, "测试配置不是 JSON")
            return
        }
        if name == "ssh" {
            refuse(kind, "第一版没有内置 SSH，不能读取主机密钥，也不会把密码放进命令行。")
            return
        }
        guard begin(mode: kind) else {
            refuse(kind, "先停止正在进行的测试")
            return
        }
        let id = jobID
        let token = generation
        let flag = self.flag
        let limit: TimeInterval = kind == "pro"
            ? (name == "publicip" ? 15 : name == "sitecheck" ? 90 : 300)
            : (name == "ports" ? 900 : 180)
        let limitReason = kind == "pro"
            ? (name == "publicip" ? "公网地址查询超过 15 秒" : name == "sitecheck" ? "已到 90 秒上限" : "已到 5 分钟上限")
            : (name == "ports" ? "端口扫描超过 15 分钟，没有改成抽样" : "已到 3 分钟上限")
        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + limit) { [weak self] in
            guard let self else { return }
            self.lock.lock()
            let same = self.generation == token && self.mode == kind
            self.lock.unlock()
            if same { self.stop(matching: kind, reason: limitReason) }
        }
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self else { return }
            do {
                try self.perform(kind: kind, name: name, id: id, cfg: cfg, link: link, token: token, flag: flag)
                self.finish(kind: kind, token: token, id: id, completed: true, reason: "测试完成")
            } catch let error as ToolError {
                if self.active(token) {
                    self.onError(error.message)
                    self.onFail(kind == "pro" ? "onProFailed" : "onSuiteFailed")
                    self.finish(kind: kind, token: token, id: id, completed: false, reason: error.message)
                }
            } catch {
                if self.active(token) {
                    self.onError(error.localizedDescription)
                    self.onFail(kind == "pro" ? "onProFailed" : "onSuiteFailed")
                    self.finish(kind: kind, token: token, id: id, completed: false, reason: error.localizedDescription)
                }
            }
        }
    }

    private func perform(kind: String, name: String, id: String, cfg: [String: Any], link: LinkFacts, token: Int, flag: StopFlag) throws {
        let emit: ([String: Any]) -> Void = { row in
            var event = row
            event["type"] = "row"
            event["id"] = id
            if kind == "pro" { self.onPro(event) } else { self.onSuite(event) }
        }
        let target = cfg["target"] as? String ?? ""
        let ifaceName = link.name ?? ""
        guard NetTools.safeIface(ifaceName) else { throw ToolError("没有无线网卡，没有改用其他网卡") }
        let nw = NetTools.wifiInterface(named: ifaceName)
        if kind == "pro" {
            try professional(name: name, id: id, cfg: cfg, target: target, link: link, iface: ifaceName, nw: nw, token: token, flag: flag, emit: emit)
        } else {
            try suite(name: name, id: id, cfg: cfg, target: target, link: link, iface: ifaceName, nw: nw, token: token, flag: flag, emit: emit)
        }
    }

    private func professional(name: String, id: String, cfg: [String: Any], target: String, link: LinkFacts, iface: String, nw: NWInterface?, token: Int, flag: StopFlag, emit: ([String: Any]) -> Void) throws {
        let timeout = intValue(cfg["timeout"]) ?? 800
        let count = intValue(cfg["count"]) ?? 5
        if name == "ping" || name == "ports" || name == "trace" {
            guard IPv4.parse(target) != nil else { throw ToolError("目标要是一个 IPv4 地址") }
        }
        if name == "ping" {
            guard [5, 10, 20].contains(count), (200...3000).contains(timeout) else { throw ToolError("Ping 次数或超时不在允许范围内") }
        }
        var total = 1
        if name == "ping" { total = count }
        if name == "trace" { total = 30 }
        if name == "ports" { total = (try ports(cfg["ports"] as? String ?? "", limit: 256, span: 256)).count }
        if name == "discovery" || name == "cameras" {
            if let ip = link.ip, target == ip, let prefix = link.prefix, let hosts = IPv4.hosts(ip: ip, prefix: prefix) {
                total = hosts.count
            }
        }
        let start: [String: Any] = ["type": "start", "id": id, "kind": name, "target": target, "total": total]
        onPro(start)
        switch name {
        case "ping":
            for index in 1...count {
                if !active(token) { return }
                emit(pingRow(NetTools.ping(host: target, interface: iface, timeoutMs: timeout, size: 56, flag: flag), index: index, ip: target))
                try sleep(1, token: token)
            }
        case "ports":
            for port in try ports(cfg["ports"] as? String ?? "", limit: 256, span: 256) {
                if !active(token) { return }
                emit(NetTools.tcp(host: target, port: UInt16(port), timeout: Double(timeout) / 1000, interface: nw, flag: flag))
            }
        case "trace":
            for row in NetTools.trace(host: target, interface: iface, flag: flag) {
                if !active(token) { return }
                emit(row)
            }
        case "publicip":
            let provider = cfg["ipProvider"] as? String ?? "ipip"
            emit(try publicIP(provider: provider, nw: nw, flag: flag))
        case "speedtest":
            if let url = cfg["url"] as? String, url.hasPrefix("https://") {
                let mb = intValue(cfg["mb"]) ?? 16
                guard (1...64).contains(mb) else { throw ToolError("下载上限要在 1 到 64 MiB") }
                emit(try download(url: url, mebibytes: mb, nw: nw, flag: flag))
            } else {
                emit(try lanSpeed(cfg: cfg, link: link, iface: iface, nw: nw, flag: flag))
            }
        case "discovery", "cameras":
            try discover(camera: name == "cameras", target: target, link: link, iface: iface, nw: nw, token: token, flag: flag, emit: emit)
        case "sitecheck":
            guard IPv4.parse(target) != nil else { throw ToolError("目标要是一个 IPv4 地址") }
            guard [5, 10, 20].contains(count) else { throw ToolError("次数不在允许范围内") }
            for index in 1...count {
                if !active(token) { return }
                var row = pingRow(NetTools.ping(host: target, interface: iface, timeoutMs: timeout, size: 56, flag: flag), index: index, ip: target)
                row["stage"] = "ping"
                emit(row)
                try sleep(1, token: token)
            }
            let server = (cfg["lanServer"] as? String ?? "").trimmingCharacters(in: .whitespaces)
            if server.isEmpty {
                emit(["stage": "web", "status": "skip", "detail": "没有填写局域网测速服务器"])
                emit(["stage": "speed", "status": "skip", "detail": "没有填写局域网测速服务器"])
            } else {
                let seconds = intValue(cfg["seconds"]) ?? 10
                let span = (10...30).contains(seconds) ? seconds : 10
                let port = intValue(cfg["lanPort"]) ?? intValue(cfg["port"]) ?? 5201
                var result = withMbps(NetTools.iperf(host: server, port: port, seconds: span, streams: 1, download: true, interface: iface, flag: flag))
                let endpoint = "\(server):\(port)"
                if (result["status"] as? String) == "ok" {
                    emit(["stage": "web", "status": "ok", "detail": "已和 \(endpoint) 建立 iPerf3 会话", "server": endpoint])
                } else {
                    emit(["stage": "web", "status": "error", "detail": (result["detail"] as? String) ?? "iPerf3 没有连上", "server": endpoint])
                }
                result["stage"] = "speed"
                result["server"] = endpoint
                emit(result)
            }
        case "telnet":
            let port = intValue(cfg["port"]) ?? 23
            guard (1...65535).contains(port), IPv4.parse(target) != nil else { throw ToolError("Telnet 需要 IPv4 地址和端口") }
            let session = TelnetSession()
            lock.lock()
            telnet = session
            lock.unlock()
            let textQueue = DispatchQueue(label: "wificlear.telnet")
            try session.run(host: target, port: UInt16(port), interface: nw, user: cfg["user"] as? String ?? "", password: cfg["password"] as? String ?? "", flag: flag) { chunk in
                textQueue.async {
                    if self.active(token) { emit(["text": chunk, "status": "terminal"]) }
                }
            }
            lock.lock()
            telnet = nil
            lock.unlock()
        default:
            throw ToolError("这个测试在 macOS 第一版里没有对应实现")
        }
        _ = start
    }

    private func suite(name: String, id: String, cfg: [String: Any], target: String, link: LinkFacts, iface: String, nw: NWInterface?, token: Int, flag: StopFlag, emit: ([String: Any]) -> Void) throws {
        onSuite(["type": "start", "id": id, "kind": name, "target": target])
        switch name {
        case "ping":
            guard IPv4.parse(target) != nil else { throw ToolError("目标要是一个 IPv4 地址") }
            let count = intValue(cfg["count"]) ?? 5
            let interval = intValue(cfg["interval"]) ?? 1000
            let size = intValue(cfg["size"]) ?? 32
            let timeout = intValue(cfg["timeout"]) ?? 1000
            guard (0...10000).contains(count), (1000...5000).contains(interval), (16...1464).contains(size), (100...5000).contains(timeout) else {
                throw ToolError("Ping 参数超出范围")
            }
            let deadline = Date().addingTimeInterval(180)
            var index = 1
            while active(token) && (count == 0 || index <= count) && (count != 0 || Date() < deadline) {
                let began = Date()
                emit(pingRow(NetTools.ping(host: target, interface: iface, timeoutMs: timeout, size: size, flag: flag), index: index, ip: target))
                index += 1
                let remain = Double(interval) / 1000 - Date().timeIntervalSince(began)
                if remain > 0 { try sleep(remain, token: token) }
            }
        case "ports":
            guard IPv4.parse(target) != nil else { throw ToolError("目标要是一个 IPv4 地址") }
            let list = try ports(cfg["ports"] as? String ?? "", limit: 4096, span: 65535)
            let timeout = intValue(cfg["timeout"]) ?? 400
            guard (100...5000).contains(timeout) else { throw ToolError("超时要在 100 到 5000 毫秒") }
            var done = 0
            var opened = 0
            let group = DispatchGroup()
            let limit = DispatchSemaphore(value: 16)
            let tally = NSLock()
            for port in list {
                if !active(token) { break }
                limit.wait()
                if !active(token) { limit.signal(); break }
                group.enter()
                DispatchQueue.global(qos: .utility).async {
                    defer { limit.signal(); group.leave() }
                    let row = NetTools.tcp(host: target, port: UInt16(port), timeout: Double(timeout) / 1000, interface: nw, flag: flag)
                    tally.lock()
                    done += 1
                    let now = done
                    let isOpen = (row["status"] as? String) == "open"
                    if isOpen { opened += 1 }
                    let openCount = opened
                    tally.unlock()
                    if isOpen { emit(row) }
                    if now % 25 == 0 || now == list.count {
                        emit(["stage": "progress", "scanned": now, "total": list.count, "opened": openCount])
                    }
                }
            }
            group.wait()
        case "speed":
            for row in try suiteSpeed(cfg: cfg, iface: iface, flag: flag) { emit(row) }
        case "ipquery":
            let peer = target.trimmingCharacters(in: .whitespaces)
            if !peer.isEmpty && IPv4.parse(peer) == nil { throw ToolError("查询地址要是 IPv4，或留空") }
            let url = "https://ipwho.is/\(peer)?lang=zh-CN"
            let result = NetTools.https(urlText: url, method: "GET", maxBytes: 65536, timeout: 15, interface: nw, flag: flag)
            guard result.code == 200, let object = try? JSONSerialization.jsonObject(with: result.body) as? [String: Any] else {
                throw ToolError(result.detail.isEmpty ? "没有得到地址库结果" : result.detail)
            }
            if (object["success"] as? Bool) == false {
                throw ToolError((object["message"] as? String) ?? "地址库没有这条记录")
            }
            var row = object
            row["provider"] = "ipwho.is"
            row["stage"] = "ipquery"
            emit(row)
        case "health":
            guard IPv4.parse(target) != nil else { throw ToolError("目标要是一个 IPv4 地址") }
            for index in 1...5 {
                if !active(token) { return }
                var row = pingRow(NetTools.ping(host: target, interface: iface, timeoutMs: 800, size: 32, flag: flag), index: index, ip: target)
                row["stage"] = "gateway"
                emit(row)
            }
            let dnsName = (cfg["dns"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "www.baidu.com"
            let server = link.dns.first { IPv4.parse($0) != nil }
            if let server, NetTools.safeHost(dnsName) {
                let began = Date()
                let resolved = NetTools.resolve(name: dnsName, server: server, interface: iface, flag: flag)
                var row: [String: Any] = ["stage": "dns", "ms": Date().timeIntervalSince(began) * 1000, "addresses": resolved.addresses]
                row["status"] = resolved.addresses.isEmpty ? "error" : "ok"
                if resolved.addresses.isEmpty { row["detail"] = resolved.detail.isEmpty ? "没有解析到地址" : resolved.detail }
                emit(row)
            } else {
                emit(["stage": "dns", "status": "error", "detail": "无线网卡上没有 IPv4 DNS，没有改用其他网卡"])
            }
            let page = (cfg["url"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "https://www.baidu.com"
            let web = NetTools.https(urlText: page, method: "HEAD", maxBytes: 8192, timeout: 8, interface: nw, flag: flag)
            var webRow: [String: Any] = ["stage": "web", "status": web.status, "ms": web.ms, "detail": web.detail]
            if web.code > 0 { webRow["code"] = web.code }
            emit(webRow)
            if let server = (cfg["lanServer"] as? String)?.trimmingCharacters(in: .whitespaces), !server.isEmpty {
                for row in try suiteSpeed(cfg: ["target": server, "port": cfg["lanPort"] ?? 5201, "seconds": 10, "streams": 1, "direction": "both", "mode": "iperf"], iface: iface, flag: flag) {
                    emit(row)
                }
            }
        default:
            throw ToolError("这个套件项目在 macOS 第一版里没有对应实现")
        }
    }

    private func suiteSpeed(cfg: [String: Any], iface: String, flag: StopFlag) throws -> [[String: Any]] {
        let seconds = intValue(cfg["seconds"]) ?? 10
        let streams = intValue(cfg["streams"]) ?? 1
        let port = intValue(cfg["port"]) ?? 5201
        let direction = cfg["direction"] as? String ?? "both"
        let target = cfg["target"] as? String ?? ""
        guard (10...30).contains(seconds), (1...30).contains(streams), ["up", "down", "both"].contains(direction), IPv4.parse(target) != nil else {
            throw ToolError("局域网测速参数无效")
        }
        var rows: [[String: Any]] = []
        for stage in ["up", "down"] where direction == "both" || direction == stage {
            if flag.isStopped { break }
            rows.append(["stage": stage, "status": "running"])
            var row = NetTools.iperf(host: target, port: port, seconds: seconds, streams: streams, download: stage == "down", interface: iface, flag: flag)
            row["stage"] = stage
            rows.append(row)
            if (row["status"] as? String) == "error" { break }
        }
        return rows
    }

    private func discover(camera: Bool, target: String, link: LinkFacts, iface: String, nw: NWInterface?, token: Int, flag: StopFlag, emit: ([String: Any]) -> Void) throws {
        guard let ip = link.ip, target == ip, let prefix = link.prefix else {
            throw ToolError("没有读到无线网卡自己的 IPv4 和前缀，不假设网段")
        }
        guard let hosts = IPv4.hosts(ip: ip, prefix: prefix) else {
            throw ToolError("前缀不在 /24 到 /30，和安卓一样不扫描，也不改成 /24")
        }
        emit(["ip": ip, "self": true, "alive": true, "phase": "detected", "open": [Int](), "icmp": false])
        let ports = camera ? [554, 8554, 8000] : [80, 443, 22, 23, 554, 8000, 8080]
        let group = DispatchGroup()
        let limit = DispatchSemaphore(value: 16)
        let tally = NSLock()
        var checked = 0
        for host in hosts {
            if !active(token) { break }
            limit.wait()
            if !active(token) { limit.signal(); break }
            group.enter()
            DispatchQueue.global(qos: .utility).async {
                defer { limit.signal(); group.leave() }
                let probe = NetTools.ping(host: host, interface: iface, timeoutMs: 200, size: 32, flag: flag)
                var row: [String: Any] = ["ip": host, "self": host == ip, "icmp": probe.status == "ok", "alive": probe.status == "ok" || host == ip, "phase": "complete", "open": [Int](), "refused": [Int]()]
                if probe.status == "ok" {
                    var open: [Int] = []
                    var refused: [Int] = []
                    for port in ports {
                        if flag.isStopped { break }
                        let tcp = NetTools.tcp(host: host, port: UInt16(port), timeout: 0.2, interface: nw, flag: flag)
                        if (tcp["status"] as? String) == "open" { open.append(port) }
                        else if (tcp["status"] as? String) == "closed" { refused.append(port) }
                    }
                    row["open"] = open
                    row["refused"] = refused
                    if !open.isEmpty || !refused.isEmpty { row["phase"] = "services" }
                    let server = link.dns.first { IPv4.parse($0) != nil }
                    if let server, host != ip {
                        let ptr = NetTools.pointer(address: host, server: server, interface: iface, flag: flag)
                        if !ptr.isEmpty { row["deviceName"] = ptr }
                    }
                }
                tally.lock()
                checked += 1
                let now = checked
                tally.unlock()
                if (row["alive"] as? Bool) == true { emit(row) }
                if now % 16 == 0 || now == hosts.count {
                    emit(["stage": "progress", "checked": now, "total": hosts.count])
                }
            }
        }
        group.wait()
        if active(token) {
            for service in NetTools.ssdp(interface: iface, allow: Set(hosts), flag: flag) { emit(service) }
        }
    }

    private func withMbps(_ row: [String: Any]) -> [String: Any] {
        var copy = row
        guard let raw = row["raw"] as? [String: Any], let end = raw["end"] as? [String: Any], let sum = end["sum_received"] as? [String: Any] else { return copy }
        let bits = (sum["bits_per_second"] as? NSNumber)?.doubleValue
        guard let bits else { return copy }
        copy["mbps"] = bits / 1_000_000
        if let bytes = sum["bytes"] as? NSNumber { copy["bytes"] = bytes.intValue }
        if let seconds = sum["seconds"] as? NSNumber { copy["ms"] = seconds.doubleValue * 1000 }
        copy["status"] = "ok"
        return copy
    }

    private func download(url: String, mebibytes: Int, nw: NWInterface?, flag: StopFlag) throws -> [String: Any] {
        let maxBytes = mebibytes * 1024 * 1024
        let result = NetTools.https(urlText: url, method: "GET", maxBytes: maxBytes, timeout: 120, interface: nw, flag: flag)
        if result.code == 0 { throw ToolError(result.detail.isEmpty ? "下载没有开始" : result.detail) }
        let seconds = max(result.ms / 1000, 0.001)
        let mbps = Double(result.body.count) * 8 / seconds / 1_000_000
        return ["status": result.status, "mbps": mbps, "bytes": result.body.count, "ms": result.ms, "capped": result.capped, "code": result.code, "detail": result.detail]
    }

    private func lanSpeed(cfg: [String: Any], link: LinkFacts, iface: String, nw: NWInterface?, flag: StopFlag) throws -> [String: Any] {
        let host = (cfg["lanServer"] as? String) ?? (cfg["target"] as? String) ?? ""
        return NetTools.iperf(host: host, port: intValue(cfg["lanPort"]) ?? intValue(cfg["port"]) ?? 5201, seconds: intValue(cfg["seconds"]) ?? 10, streams: 1, download: true, interface: iface, flag: flag)
    }

    private func publicIP(provider: String, nw: NWInterface?, flag: StopFlag) throws -> [String: Any] {
        let url: String
        let source: String
        if provider == "ipip" {
            url = "https://myip.ipip.net"
            source = "myip.ipip.net"
        } else if provider == "ipify" {
            url = "https://api64.ipify.org?format=json"
            source = "api64.ipify.org"
        } else {
            throw ToolError("不认识这个公网地址来源")
        }
        let result = NetTools.https(urlText: url, method: "GET", maxBytes: 4096, timeout: 12, interface: nw, flag: flag)
        guard result.code == 200 else { throw ToolError(result.detail.isEmpty ? "公网地址查询失败" : result.detail) }
        let body = String(data: result.body, encoding: .utf8) ?? ""
        let ip: String
        if provider == "ipify" {
            let object = (try? JSONSerialization.jsonObject(with: result.body)) as? [String: Any]
            ip = object?["ip"] as? String ?? ""
        } else if let match = body.range(of: #"(?:[0-9]{1,3}\.){3}[0-9]{1,3}"#, options: .regularExpression) {
            ip = String(body[match])
        } else {
            ip = ""
        }
        guard IPv4.parse(ip) != nil || ip.contains(":") else { throw ToolError("返回里没有地址") }
        return ["status": "ok", "publicIp": ip, "source": "经无线网卡访问 " + source]
    }

    private func pingRow(_ probe: NetTools.Probe, index: Int, ip: String) -> [String: Any] {
        var row: [String: Any] = ["index": index, "ip": ip, "sent": probe.sent, "status": probe.status, "bytes": probe.bytes]
        if let ms = probe.ms { row["ms"] = ms }
        if !probe.detail.isEmpty { row["detail"] = probe.detail }
        return row
    }

    private func ports(_ text: String, limit: Int, span: Int) throws -> [Int] {
        let raw = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if raw.isEmpty || raw.count > 4096 { throw ToolError("端口列表无效") }
        var values = Set<Int>()
        for piece in raw.split(separator: ",") {
            let ends = piece.split(separator: "-").map { $0.trimmingCharacters(in: .whitespaces) }
            guard ends.count == 1 || ends.count == 2 else { throw ToolError("端口格式无效") }
            func number(_ token: String) throws -> Int {
                guard let value = Int(token), token == String(value), (1...65535).contains(value) else { throw ToolError("端口要是 1 到 65535 的整数") }
                return value
            }
            let start = try number(ends[0])
            let end = try number(ends.count == 2 ? ends[1] : ends[0])
            guard end >= start, end - start < span else { throw ToolError("端口范围太大，没有改成抽样") }
            for port in start...end {
                values.insert(port)
                if values.count > limit { throw ToolError("端口超过 \(limit) 个，没有改成抽样") }
            }
        }
        return values.sorted()
    }

    private func intValue(_ value: Any?) -> Int? {
        if let number = value as? Int { return number }
        if let number = value as? NSNumber { return number.intValue }
        if let text = value as? String, let number = Int(text) { return number }
        return nil
    }

    private func sleep(_ seconds: TimeInterval, token: Int) throws {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end {
            if !active(token) { return }
            Thread.sleep(forTimeInterval: min(0.05, end.timeIntervalSinceNow))
        }
    }

    private func begin(mode: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if !self.mode.isEmpty { return false }
        generation += 1
        self.mode = mode
        jobID = String(format: "%llx", UInt64.random(in: 1...UInt64.max))
        flag = StopFlag()
        return true
    }

    private func active(_ token: Int) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return generation == token && !mode.isEmpty && !flag.isStopped
    }

    private func stop(matching: String, reason: String) {
        lock.lock()
        guard mode == matching else { lock.unlock(); return }
        let id = jobID
        let token = generation
        generation += 1
        mode = ""
        let current = flag
        let timer = roamTimer
        let session = telnet
        telnet = nil
        roamTimer = nil
        lock.unlock()
        current.stop()
        timer?.cancel()
        session?.stop()
        if matching == "roam" {
            onRoam(["type": "stop", "id": id, "reason": reason, "t": Int(Date().timeIntervalSince(roamStarted) * 1000)])
        } else {
            finish(kind: matching, token: token, id: id, completed: false, reason: reason, forced: true)
        }
    }

    private func finish(kind: String, token: Int, id: String, completed: Bool, reason: String, forced: Bool = false) {
        lock.lock()
        let still = forced || generation == token
        if !forced && generation == token {
            mode = ""
            telnet = nil
        }
        lock.unlock()
        guard still else { return }
        let event: [String: Any] = ["type": "done", "id": id, "completed": completed, "reason": reason, "error": !completed]
        if kind == "pro" { onPro(event) } else { onSuite(event) }
    }

    private func refuse(_ kind: String, _ text: String) {
        onError(text)
        onFail(kind == "pro" ? "onProFailed" : "onSuiteFailed")
    }
}

private struct ToolError: Error {
    var message: String
    init(_ message: String) { self.message = message }
}

private final class TelnetSession {
    private let lock = NSLock()
    private var connection: NWConnection?
    private var user = ""
    private var password = ""
    private var sentUser = false
    private var sentPassword = false

    func stop() {
        lock.lock()
        let current = connection
        password = ""
        lock.unlock()
        current?.cancel()
    }

    func send(_ line: String) {
        let data = Data((line + "\r\n").utf8)
        lock.lock()
        let current = connection
        lock.unlock()
        current?.send(content: data, completion: .contentProcessed { _ in })
    }

    func run(host: String, port: UInt16, interface: NWInterface?, user: String, password: String, flag: StopFlag, onText: @escaping (String) -> Void) throws {
        guard let nwPort = NWEndpoint.Port(rawValue: port) else { throw ToolError("端口无效") }
        let params = NWParameters.tcp
        if let interface { params.requiredInterface = interface }
        let connection = NWConnection(host: NWEndpoint.Host(host), port: nwPort, using: params)
        lock.lock()
        self.connection = connection
        self.user = user
        self.password = password
        lock.unlock()
        let ready = DispatchSemaphore(value: 0)
        let queue = DispatchQueue(label: "wificlear.telnet.io")
        var failure = ""
        connection.stateUpdateHandler = { state in
            if case .ready = state { ready.signal() }
            if case .failed(let error) = state {
                failure = error.localizedDescription
                ready.signal()
            }
        }
        connection.start(queue: queue)
        if ready.wait(timeout: .now() + 8) == .timedOut || !failure.isEmpty {
            connection.cancel()
            throw ToolError(failure.isEmpty ? "Telnet 没有连上" : failure)
        }
        onText("已连接。Telnet 是明文。密码只在出现口令提示时发送一次，不写入记录。\r\n")
        let finished = DispatchSemaphore(value: 0)
        func read() {
            connection.receive(minimumIncompleteLength: 1, maximumLength: 4096) { data, _, isComplete, error in
                if let data, !data.isEmpty {
                    let text = self.clean(data)
                    if !text.isEmpty { onText(text) }
                    self.maybeLogin(text, connection)
                }
                if flag.isStopped || isComplete || error != nil {
                    finished.signal()
                    return
                }
                read()
            }
        }
        read()
        while finished.wait(timeout: .now() + 0.2) == .timedOut {
            if flag.isStopped { break }
        }
        password = ""
        connection.cancel()
    }

    private func maybeLogin(_ text: String, _ connection: NWConnection) {
        let folded = text.lowercased()
        lock.lock()
        let name = user
        let secret = password
        let didUser = sentUser
        let didPassword = sentPassword
        if !didUser && !name.isEmpty && (folded.contains("login") || folded.contains("user")) {
            sentUser = true
            lock.unlock()
            connection.send(content: Data((name + "\r\n").utf8), completion: .contentProcessed { _ in })
            return
        }
        if !didPassword && !secret.isEmpty && folded.contains("assword") {
            sentPassword = true
            password = ""
            lock.unlock()
            connection.send(content: Data((secret + "\r\n").utf8), completion: .contentProcessed { _ in })
            return
        }
        lock.unlock()
    }

    private func clean(_ data: Data) -> String {
        var out: [UInt8] = []
        let bytes = [UInt8](data)
        var index = 0
        while index < bytes.count {
            let byte = bytes[index]
            if byte == 255 {
                index += 1
                guard index < bytes.count else { break }
                let command = bytes[index]
                if command == 255 { out.append(255); index += 1; continue }
                if command >= 251 { index += 2; continue }
                if command == 250 {
                    index += 1
                    while index < bytes.count && bytes[index] != 240 { index += 1 }
                    index += 1
                    continue
                }
                index += 1
                continue
            }
            out.append(byte)
            index += 1
        }
        return String(data: Data(out), encoding: .utf8) ?? String(data: Data(out), encoding: .isoLatin1) ?? ""
    }
}
