import Foundation

/// iOS port of ProfessionalTools.java: one explicitly started task at a time, sockets bound to Wi-Fi.
/// Events and their fields match the Android bridge (window.onProEvent).
final class ProfessionalTools {
    typealias Listener = (JSON) -> Void
    private let listener: Listener
    private var run: Run?
    private var id = ""
    private var kind = ""
    private var terminal: TerminalClient?
    private var limit: DispatchWorkItem?
    private let http = HttpProbe()

    init(listener: @escaping Listener) { self.listener = listener }

    var isRunning: Bool { run != nil }

    private func emit(_ e: JSON, _ r: Run) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.run === r, !r.cancelled else { return }
            self.listener(e)
        }
    }

    private func row(_ row: JSON, _ r: Run) {
        var row = row
        row["type"] = "row"; row["id"] = id
        emit(row, r)
    }

    private func stage(_ name: String, _ r: Run) { emit(["type": "stage", "id": id, "stage": name], r) }

    /// Called on the main thread with the page's JSON configuration. Throws a translated message.
    func start(_ json: String) throws {
        if run != nil { throw ToolError(L10n.s("stop_tool_first")) }
        guard let cfg = Js.parse(json), let kind = cfg["kind"] as? String, let target = cfg["target"] as? String else { throw ToolError(L10n.s("test_type")) }
        let kinds = ["ping", "ports", "trace", "publicip", "ssh", "telnet", "discovery", "cameras", "speedtest", "sitecheck"]
        guard kinds.contains(kind) else { throw ToolError(L10n.s("test_type")) }
        let remote = ["publicip", "speedtest"].contains(kind)
        if !remote, ProbeConfig.address(target) == nil { throw ToolError(L10n.s("single_ipv4")) }
        let hosts = remote ? [""] : try ProbeConfig.hosts(target)
        guard hosts.count == 1 else { throw ToolError(L10n.s("tool_single_ipv4")) }
        let ports = kind == "ports" ? try ProbeConfig.ports(cfg.string("ports")) : []
        let timeout = cfg.int("timeout", 800), count = cfg.int("count", 5)
        guard (200...3000).contains(timeout), [5, 10, 20].contains(count) else { throw ToolError(L10n.s("check_timeout_count")) }
        guard Probes.wifiAddress() != nil else { throw ToolError(L10n.s("need_single_wifi")) }
        let discover = ["discovery", "cameras"].contains(kind) ? try discoveryHosts(target) : []

        let r = Run()
        run = r
        self.kind = kind
        id = randomHex()
        let total = !discover.isEmpty ? discover.count : kind == "ping" ? count : kind == "ports" ? ports.count : kind == "trace" ? 30 : 1
        listener(["type": "start", "id": id, "kind": kind, "target": target, "total": total])
        let seconds = kind == "publicip" ? 15.0 : kind == "sitecheck" ? 90.0 : 300.0
        let reason = kind == "publicip" ? L10n.s("publicip_timeout") : kind == "sitecheck" ? L10n.s("sitecheck_timeout") : L10n.s("limit_5min")
        let item = DispatchWorkItem { [weak self] in if self?.run === r { self?.stop(reason) } }
        limit = item
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: item)

        Thread.detachNewThread { [weak self] in
            guard let self else { return }
            do {
                switch kind {
                case "ping":
                    let nonce = UInt64.random(in: 0...UInt64.max), ident = UInt16.random(in: 1...65535)
                    for i in 1...count where !r.cancelled {
                        var p = Probes.ping(hosts[0], seq: i, nonce: nonce, identifier: ident, timeout: timeout, run: r)
                        p["index"] = i
                        self.row(p, r)
                        if i < count, !r.sleep(ms: 1000) { break }
                    }
                case "ports":
                    for port in ports where !r.cancelled { self.row(Probes.tcp(hosts[0], port: port, timeout: timeout, run: r), r) }
                case "trace":
                    let nonce = UInt64.random(in: 0...UInt64.max), ident = UInt16.random(in: 1...65535)
                    for ttl in 1...30 where !r.cancelled {
                        let hop = Probes.traceHop(target, ttl: ttl, nonce: nonce, identifier: ident, timeout: timeout, run: r)
                        self.row(hop, r)
                        if (hop["reached"] as? Bool) == true || (hop["status"] as? String) == "error" { break }
                    }
                case "publicip":
                    self.row(try self.publicIp(cfg.string("ipProvider", "ipip"), r), r)
                case "speedtest":
                    self.row(try self.speed(cfg, r), r)
                case "sitecheck":
                    try self.siteCheck(cfg, count: count, timeout: timeout, r)
                case "discovery", "cameras":
                    self.discover(own: target, hosts: discover, camera: kind == "cameras", r)
                default:
                    let client = TerminalClient()
                    DispatchQueue.main.sync { if !r.cancelled { self.terminal = client } }
                    if r.cancelled { client.close(); return }
                    defer { client.close(); DispatchQueue.main.async { if self.terminal === client { self.terminal = nil } } }
                    try client.run(kind: kind, cfg: cfg) { text in self.row(["text": text, "status": "terminal"], r) }
                }
                DispatchQueue.main.async { if self.run === r { self.stop(L10n.s("test_done")) } }
            } catch let key as TerminalClient.HostKeyRequired {
                self.row(["status": "hostkey", "fingerprint": key.fingerprint, "target": target, "port": cfg.int("port", 22)], r)
                DispatchQueue.main.async { if self.run === r { self.stop(L10n.s("hostkey_read")) } }
            } catch {
                let detail = String((error as? LocalizedError)?.errorDescription ?? String(describing: error)).prefix(180)
                DispatchQueue.main.async { if self.run === r { self.stop(L10n.s("test_error", String(detail))) } }
            }
        }
    }

    func sendTerminal(_ line: String) { terminal?.send(line) }

    private func discoveryHosts(_ selfIp: String) throws -> [String] {
        guard let wifi = Probes.wifiAddress(), wifi.ip == selfIp else { throw ToolError(L10n.s("wifi_subnet_not_ready")) }
        return try ProbeConfig.subnetHosts(selfIp, wifi.prefix)
    }

    private func siteCheck(_ cfg: JSON, count: Int, timeout: Int, _ r: Run) throws {
        stage("ping", r)
        let nonce = UInt64.random(in: 0...UInt64.max), ident = UInt16.random(in: 1...65535)
        for i in 1...count where !r.cancelled {
            var p = Probes.ping(cfg.string("target"), seq: i, nonce: nonce, identifier: ident, timeout: timeout, run: r)
            p["index"] = i; p["stage"] = "ping"
            row(p, r)
            if i < count, !r.sleep(ms: 1000) { return }
        }
        if r.cancelled { return }
        let host = cfg.string("lanServer").trimmingCharacters(in: .whitespaces)
        if host.isEmpty {
            for name in ["web", "speed"] { row(["stage": name, "status": "skip", "detail": L10n.s("iperf_config")], r) }
            return
        }
        stage("web", r)
        var result: JSON
        do {
            try ProbeConfig.lanTarget(host)
            stage("speed", r)
            result = try speed(cfg, r)
            row(["stage": "web", "status": "ok", "detail": L10n.s("iperf_session", "\(host):\(cfg.int("lanPort", 5201))")], r)
        } catch {
            let message = (error as? LocalizedError)?.errorDescription ?? String(describing: error)
            row(["stage": "web", "status": "error", "detail": message], r)
            result = ["status": "error", "detail": message]
        }
        result["stage"] = "speed"
        row(result, r)
    }

    private func speed(_ cfg: JSON, _ r: Run) throws -> JSON {
        let host = cfg.string("lanServer", cfg.string("target"))
        try ProbeConfig.lanTarget(host)
        let port = cfg.int("lanPort", cfg.int("port", 5201)), seconds = cfg.int("seconds", 10)
        guard (1...65535).contains(port), (10...30).contains(seconds) else { throw ToolError(L10n.s("port_seconds_range")) }
        var raw = Probes.iperf(host: host, port: port, seconds: seconds, streams: 1, reverse: true)
        if (raw["error"] as? String)?.hasPrefix("the server is busy") == true, !r.cancelled {
            guard r.sleep(ms: 1000) else { throw ToolError(L10n.s("stopped_by_hand")) }
            raw = Probes.iperf(host: host, port: port, seconds: seconds, streams: 1, reverse: true)
        }
        if r.cancelled { throw ToolError(L10n.s("stopped_by_hand")) }
        if let e = raw["error"] { throw ToolError("\(e)") }
        guard let end = raw["end"] as? JSON, let sum = end["sum_received"] as? JSON, let bps = (sum["bits_per_second"] as? NSNumber)?.doubleValue else { throw ToolError("iPerf3 JSON") }
        return ["status": "ok", "mbps": bps / 1_000_000, "bytes": (sum["bytes"] as? NSNumber)?.int64Value ?? 0,
                "ms": ((sum["seconds"] as? NSNumber)?.doubleValue ?? 0) * 1000, "server": "\(host):\(port)", "protocol": L10n.s("iperf_protocol")]
    }

    private func publicIp(_ provider: String, _ r: Run) throws -> JSON {
        guard ["ipip", "ipify"].contains(provider) else { throw ToolError(L10n.s("publicip_provider")) }
        let source = provider == "ipip" ? "myip.ipip.net" : "api64.ipify.org"
        let url = URL(string: provider == "ipip" ? "https://myip.ipip.net" : "https://api64.ipify.org?format=json")!
        let response = try http.fetch(url, method: "GET", timeout: 5, limit: 4096, run: r)
        guard response.status == 200 else { throw ToolError(L10n.s("publicip_status", response.status)) }
        guard let body = response.body else { throw ToolError(L10n.s("publicip_too_large")) }
        let text = String(decoding: body, as: UTF8.self)
        var ip: String
        if provider == "ipip" {
            guard let range = text.range(of: "(?:[0-9]{1,3}\\.){3}[0-9]{1,3}", options: .regularExpression) else { throw ToolError(L10n.s("publicip_format")) }
            ip = String(text[range])
            if ip.split(separator: ".").contains(where: { (Int($0) ?? 999) > 255 }) { throw ToolError(L10n.s("ip_format")) }
        } else {
            guard let j = Js.parse(text), let v = j["ip"] as? String else { throw ToolError(L10n.s("ip_format")) }
            ip = v
        }
        guard ip.range(of: "^[0-9a-fA-F:.]{3,45}$", options: .regularExpression) != nil else { throw ToolError(L10n.s("ip_format")) }
        return ["status": "ok", "publicIp": ip, "source": L10n.s("wifi_exit", source)]
    }

    /// The resolver on the same link (DNS server, else the gateway), like discoveryNameServer.
    private func nameServer(_ selfIp: String, prefix: Int) -> String? {
        for s in Probes.dnsServers() where ProbeConfig.isPrivate(s) && ProbeConfig.onLink(selfIp, s, prefix: prefix) && s != selfIp { return s }
        if let g = Probes.gateway(), ProbeConfig.onLink(selfIp, g, prefix: prefix) { return g }
        return nil
    }

    private func discover(own selfIp: String, hosts: [String], camera: Bool, _ r: Run) {
        row(["ip": selfIp, "self": true, "alive": true, "phase": "detected", "open": [Int]()], r)
        let prefix = Probes.wifiAddress()?.prefix ?? 24
        let server = camera ? nameServer(selfIp, prefix: prefix) : nil
        let subnet = Set(hosts)
        let services = Thread {
            let ssdp = Probes.ssdp(subnet: subnet, run: r)
            for s in ssdp.rows { self.row(s, r) }
            for s in BonjourScan.browse(seconds: 2.5, subnet: subnet, run: r) { self.row(s, r) }
        }
        services.start()
        let ports = camera ? [554, 8554, 8000] : [80, 443, 22, 23, 554, 8000, 8080]
        let lock = NSLock()
        var checked = 0
        let semaphore = DispatchSemaphore(value: 32)
        let group = DispatchGroup()
        let queue = DispatchQueue(label: "cn.wificlear.discovery", attributes: .concurrent)
        for ip in hosts {
            if r.cancelled { break }
            semaphore.wait()
            if r.cancelled { semaphore.signal(); break }
            group.enter()
            queue.async {
                defer { semaphore.signal(); group.leave() }
                var p = Probes.ping(ip, seq: 1, nonce: UInt64.random(in: 0...UInt64.max), identifier: UInt16.random(in: 1...65535), timeout: 200, run: r)
                let icmp = (p["status"] as? String) == "ok"
                var alive = ip == selfIp || icmp
                p["icmp"] = icmp; p["alive"] = alive; p["self"] = ip == selfIp
                if alive { var d = p; d["phase"] = "detected"; self.row(d, r) }
                var open: [Int] = [], refused: [Int] = []
                for port in ports where !r.cancelled {
                    let t = Probes.tcp(ip, port: port, timeout: 200, run: r)
                    let status = t["status"] as? String
                    if status == "open" { open.append(port) } else if status == "closed" { refused.append(port) }
                    if status == "open" || status == "closed" {
                        alive = true
                        p["open"] = open; p["refused"] = refused; p["alive"] = true
                        var s = p; s["phase"] = "services"; self.row(s, r)
                    }
                }
                if alive, ip != selfIp {
                    let name = Probes.deviceName(server: server, ip: ip, run: r)
                    if !name.isEmpty { p["deviceName"] = name }
                }
                p["open"] = open; p["refused"] = refused; p["alive"] = alive; p["cameraCandidate"] = camera && !open.isEmpty; p["phase"] = "complete"
                self.row(p, r)
                lock.lock(); checked += 1; let done = checked; lock.unlock()
                self.row(["stage": "progress", "checked": done, "total": hosts.count], r)
            }
        }
        group.wait()
        let end = Date().addingTimeInterval(6)
        while services.isExecuting || !services.isFinished, Date() < end, !r.cancelled { Thread.sleep(forTimeInterval: 0.1) }
    }

    func stop(_ reason: String) {
        guard let r = run else { return }
        run = nil
        r.cancel()
        limit?.cancel(); limit = nil
        if kind == "sitecheck" || kind == "speedtest" { Probes.iperfCancel() }
        terminal?.close(); terminal = nil
        http.cancel()
        listener(["type": "done", "id": id, "reason": reason])
    }
}

/// HTTPS requests on Wi-Fi only (cellular not allowed), redirects not followed, bounded body.
final class HttpProbe: NSObject, URLSessionTaskDelegate {
    struct Response { let status: Int; let body: Data?; let ms: Double }
    private var task: URLSessionTask?
    private let lock = NSLock()

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }

    func fetch(_ url: URL, method: String, timeout: TimeInterval, limit: Int, run: Run) throws -> Response {
        let config = URLSessionConfiguration.ephemeral
        config.allowsCellularAccess = false
        config.timeoutIntervalForRequest = timeout
        config.timeoutIntervalForResource = timeout * 3
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.urlCache = nil
        config.httpCookieStorage = nil
        let session = URLSession(configuration: config, delegate: self, delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
        let done = DispatchSemaphore(value: 0)
        var result: (Data?, URLResponse?, Error?) = (nil, nil, nil)
        let start = Clock.ms
        let t = session.dataTask(with: request) { d, r, e in result = (d, r, e); done.signal() }
        lock.lock(); task = t; lock.unlock()
        t.resume()
        while done.wait(timeout: .now() + 0.2) == .timedOut { if run.cancelled { t.cancel() } }
        lock.lock(); task = nil; lock.unlock()
        if run.cancelled { throw ToolError(L10n.s("stopped_by_hand")) }
        if let e = result.2 { throw ToolError(e.localizedDescription) }
        guard let http = result.1 as? HTTPURLResponse else { throw ToolError("HTTP") }
        let body = result.0.flatMap { $0.count <= limit ? $0 : nil }
        return Response(status: http.statusCode, body: body, ms: Clock.ms - start)
    }

    func cancel() { lock.lock(); task?.cancel(); lock.unlock() }
}
