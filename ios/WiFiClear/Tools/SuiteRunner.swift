import Foundation

/// iOS port of SuiteRunner.java: single-target jobs (ping, ports, iPerf3, IP lookup, health check), window.onSuiteEvent.
final class SuiteRunner {
    typealias Listener = (JSON) -> Void
    private let listener: Listener
    private var run: Run?
    private var id = ""
    private var limit: DispatchWorkItem?
    private var requests: [HttpProbe] = []
    private let lock = NSLock()

    init(listener: @escaping Listener) { self.listener = listener }
    var isRunning: Bool { run != nil }

    private func row(_ row: JSON, _ r: Run) {
        var row = row
        row["type"] = "row"; row["id"] = id
        DispatchQueue.main.async { [weak self] in
            guard let self, self.run === r, !r.cancelled else { return }
            self.listener(row)
        }
    }

    /// A host name or IPv4 literal resolved to its first IPv4 address.
    private func address(_ host: String) throws -> String {
        guard host.count <= 253, host.range(of: "^[A-Za-z0-9.-]+$", options: .regularExpression) != nil else { throw ToolError(L10n.s("target_host_format")) }
        if ProbeConfig.parseAny(host) != nil { return host }
        guard let first = Probes.resolve(host, ipv4Only: true).first else { throw ToolError(L10n.s("target_no_ipv4")) }
        return first
    }

    func start(_ input: String) throws {
        if run != nil { throw ToolError(L10n.s("stop_current_test")) }
        guard let cfg = Js.parse(input), let kind = cfg["kind"] as? String, ["ping", "ports", "speed", "ipquery", "health"].contains(kind) else { throw ToolError(L10n.s("tool_type")) }
        guard Probes.wifiAddress() != nil else { throw ToolError(L10n.s("connect_wifi_first")) }
        let r = Run()
        run = r
        id = "suite-\(Int(Clock.ms))"
        listener(["type": "start", "id": id, "kind": kind, "target": cfg.string("target")])
        let continuous = kind == "ping" && cfg.int("count", 5) == 0
        if !continuous {
            let item = DispatchWorkItem { [weak self] in if self?.run === r { self?.finish(false, L10n.s("time_limit"), error: false) } }
            limit = item
            DispatchQueue.main.asyncAfter(deadline: .now() + (kind == "ports" ? 5400 : 180), execute: item)
        }
        Thread.detachNewThread { [weak self] in
            guard let self else { return }
            do {
                switch kind {
                case "ping":
                    let peer = try self.address(cfg.string("target"))
                    let count = cfg.int("count", 5), size = cfg.int("size", 32), interval = cfg.int("interval", 1000), timeout = cfg.int("timeout", 1000)
                    guard (0...10000).contains(count), (16...1464).contains(size), (1000...5000).contains(interval), (100...5000).contains(timeout) else { throw ToolError(L10n.s("ping_params")) }
                    let nonce = UInt64.random(in: 0...UInt64.max), ident = UInt16.random(in: 1...65535)
                    var i = 1
                    while !r.cancelled, count == 0 || i <= count {
                        let begin = Clock.ms
                        var p = Probes.ping(peer, seq: i, nonce: nonce, identifier: ident, timeout: timeout, payload: size, run: r)
                        p["index"] = i; p["bytes"] = size
                        if let ms = p["ms"] as? Double { p["ms"] = ms }
                        self.row(p, r)
                        if count == 0 || i < count { if !r.sleep(ms: max(0, interval - Int(Clock.ms - begin))) { break } }
                        i += 1
                    }
                case "ports": try self.ports(try self.address(cfg.string("target")), cfg, r)
                case "speed": try self.speed(cfg, r)
                case "ipquery":
                    let peer = cfg.string("target")
                    if !peer.isEmpty, ProbeConfig.address(peer) == nil { throw ToolError(L10n.s("query_ipv4")) }
                    var j = try self.fetchJson("https://ipwho.is/\(peer)?lang=zh-CN", r)
                    if !(j.bool("success")) { throw ToolError(j.string("message", L10n.s("ip_db_no_info"))) }
                    j["provider"] = "ipwho.is"; j["stage"] = "ipquery"
                    self.row(j, r)
                case "health": try self.health(cfg, r)
                default: break
                }
                DispatchQueue.main.async { if self.run === r { self.finish(true, kind == "health" ? L10n.s("health_done") : L10n.s("test_done"), error: false) } }
            } catch {
                let message = (error as? LocalizedError)?.errorDescription ?? String(describing: error)
                DispatchQueue.main.async { if self.run === r { self.finish(false, L10n.s("test_error", message), error: true) } }
            }
        }
    }

    private func health(_ cfg: JSON, _ r: Run) throws {
        let peer = try address(cfg.string("target"))
        for i in 1...5 where !r.cancelled {
            var p = Probes.ping(peer, seq: i, nonce: 17, identifier: UInt16.random(in: 1...65535), timeout: 800, run: r)
            p["index"] = i; p["bytes"] = 32; p["stage"] = "gateway"
            row(p, r)
        }
        if r.cancelled { return }
        let host = cfg.string("dns", "www.baidu.com")
        var at = Clock.ms
        let addresses = Probes.resolve(host, ipv4Only: false)
        if addresses.isEmpty { row(["stage": "dns", "status": "error", "detail": host], r) }
        else { row(["stage": "dns", "status": "ok", "addresses": addresses, "ms": Int(Clock.ms - at)], r) }
        if r.cancelled { return }
        do {
            let url = try httpsUrl(cfg.string("url", "https://www.baidu.com"))
            let probe = track()
            at = Clock.ms
            let response = try probe.fetch(url, method: "HEAD", timeout: 4, limit: 0, run: r)
            row(["stage": "web", "status": (200..<400).contains(response.status) ? "ok" : "error", "code": response.status, "ms": Int(Clock.ms - at), "detail": L10n.s("web_check_note")], r)
        } catch {
            row(["stage": "web", "status": "error", "detail": (error as? LocalizedError)?.errorDescription ?? String(describing: error)], r)
        }
        let lan = cfg.string("lanServer")
        if !r.cancelled, !lan.isEmpty {
            try speed(["mode": "iperf", "target": lan, "port": cfg.int("lanPort", 5201), "seconds": 10, "streams": 1, "direction": "both"], r)
        }
    }

    private func httpsUrl(_ text: String) throws -> URL {
        guard let u = URLComponents(string: text), u.scheme?.lowercased() == "https", u.host != nil, u.user == nil, u.password == nil, u.fragment == nil, let url = u.url else { throw ToolError(L10n.s("https_no_account")) }
        return url
    }

    private func track() -> HttpProbe {
        let p = HttpProbe()
        lock.lock(); requests.append(p); lock.unlock()
        return p
    }

    private func fetchJson(_ text: String, _ r: Run) throws -> JSON {
        let response = try track().fetch(try httpsUrl(text), method: "GET", timeout: 4, limit: 65536, run: r)
        guard response.status == 200 else { throw ToolError("HTTP \(response.status)") }
        guard let body = response.body else { throw ToolError(L10n.s("response_too_large")) }
        guard let j = (try? JSONSerialization.jsonObject(with: body)) as? JSON else { throw ToolError("JSON") }
        return j
    }

    private func ports(_ peer: String, _ cfg: JSON, _ r: Run) throws {
        let ports = try ProbeConfig.suitePorts(cfg.string("ports"))
        let timeout = cfg.int("timeout", 400)
        guard (100...5000).contains(timeout) else { throw ToolError(L10n.s("timeout_range")) }
        let semaphore = DispatchSemaphore(value: 32), group = DispatchGroup(), queue = DispatchQueue(label: "cn.wificlear.suite-ports", attributes: .concurrent)
        let counter = NSLock()
        var completed = 0, opened = 0
        for p in ports {
            if r.cancelled { break }
            semaphore.wait()
            if r.cancelled { semaphore.signal(); break }
            group.enter()
            queue.async {
                defer { semaphore.signal(); group.leave() }
                var t = Probes.tcp(peer, port: p, timeout: timeout, run: r)
                if t["status"] as? String == "open" { t["ms"] = Int(((t["ms"] as? Double) ?? 0).rounded()) }
                counter.lock()
                completed += 1
                let isOpen = t["status"] as? String == "open"
                if isOpen { opened += 1 }
                let c = completed, o = opened
                counter.unlock()
                if isOpen { self.row(t, r) }
                if c % 25 == 0 || c == ports.count { self.row(["stage": "progress", "scanned": c, "total": ports.count, "opened": o], r) }
            }
        }
        group.wait()
    }

    private func speed(_ cfg: JSON, _ r: Run) throws {
        let seconds = cfg.int("seconds", 10), streams = cfg.int("streams", 1)
        guard (10...30).contains(seconds), (1...30).contains(streams) else { throw ToolError(L10n.s("iperf_ranges")) }
        let mode = cfg.string("mode", "iperf"), direction = cfg.string("direction", "both")
        guard mode == "iperf" else { throw ToolError(L10n.s("lan_iperf_only")) }
        try ProbeConfig.lanTarget(cfg.string("target"))
        guard ["up", "down", "both"].contains(direction) else { throw ToolError(L10n.s("direction")) }
        for stage in ["up", "down"] {
            if r.cancelled { return }
            if direction != "both", direction != stage { continue }
            row(["stage": stage, "status": "running"], r)
            let peer = try address(cfg.string("target"))
            let port = cfg.int("port", 5201)
            guard (1...65535).contains(port) else { throw ToolError(L10n.s("port_invalid")) }
            var raw = Probes.iperf(host: peer, port: port, seconds: seconds, streams: streams, reverse: stage == "down")
            if !r.cancelled, (raw["error"] as? String)?.hasPrefix("the server is busy") == true {
                row(["stage": stage, "status": "running", "detail": L10n.s("server_busy")], r)
                if !r.sleep(ms: 1000) { return }
                raw = Probes.iperf(host: peer, port: port, seconds: seconds, streams: streams, reverse: stage == "down")
            }
            row(["stage": stage, "status": raw["error"] != nil ? "error" : "ok", "raw": raw, "protocol": "iPerf3 TCP", "target": peer], r)
            if raw["error"] != nil { return }
            if stage == "up", direction == "both", !r.sleep(ms: 750) { return }
        }
    }

    func stop(_ why: String) { finish(false, why, error: false) }

    private func finish(_ completed: Bool, _ why: String, error: Bool) {
        guard let r = run else { return }
        run = nil
        r.cancel()
        limit?.cancel(); limit = nil
        Probes.iperfCancel()
        lock.lock(); let copy = requests; requests.removeAll(); lock.unlock()
        copy.forEach { $0.cancel() }
        listener(["type": "done", "id": id, "completed": completed, "reason": why, "error": error])
    }
}

/// iOS port of RoamingMonitor.java. The BSSID comes from NEHotspotNetwork (Access WiFi Information entitlement plus
/// location permission); RSSI, frequency and link rate only when a radio source provides them.
final class RoamingMonitor {
    typealias Listener = (JSON) -> Void
    private let listener: Listener
    private let state: WifiState
    private var run: Run?
    private var id = ""
    private var started = 0.0
    private var sampleTimer: DispatchSourceTimer?
    private var probeTimer: DispatchSourceTimer?
    private var limit: DispatchWorkItem?
    private var sequence = 0
    private var nonce: UInt64 = 0
    private var identifier: UInt16 = 1
    private let queue = DispatchQueue(label: "cn.wificlear.roaming", attributes: .concurrent)

    init(state: WifiState, listener: @escaping Listener) { self.state = state; self.listener = listener }
    var isRunning: Bool { run != nil }

    private func sample() -> JSON {
        var j: JSON = ["t": Int(Clock.ms - started)]
        let id = state.identity
        let connected = state.wifiConnected && id != nil
        j["connected"] = connected
        if connected, let id {
            j["ssid"] = id.ssid
            j["bssid"] = ProbeConfig.validMac(id.bssid) ? id.bssid.lowercased() : ""
            if let radio = state.lastReading {
                if let rssi = radio.rssi { j["rssi"] = rssi }
                if let f = radio.frequency { j["frequency"] = f }
                if let s = radio.linkSpeed { j["linkSpeed"] = s }
            }
        }
        return j
    }

    func start(target: String, interval: Int) throws {
        if run != nil { throw ToolError(L10n.s("test_running")) }
        guard ProbeConfig.address(target) != nil else { throw ToolError(L10n.s("roam_target")) }
        guard [1000, 2000, 5000].contains(interval) else { throw ToolError(L10n.s("roam_interval")) }
        started = Clock.ms
        let first = sample()
        guard first.bool("connected"), ProbeConfig.validMac(first.string("bssid")), !first.string("ssid").isEmpty else { throw ToolError(L10n.s("roam_need_wifi")) }
        let r = Run()
        run = r
        nonce = UInt64.random(in: 0...UInt64.max); sequence = 0; identifier = UInt16.random(in: 1...65535)
        id = String(nonce, radix: 16)
        listener(["type": "start", "id": id, "target": target, "interval": interval, "wallTime": Clock.wallMs, "sample": first])
        // NEHotspotNetwork is asked once a second; the 250 ms Android cadence would only repeat the cached value.
        let s = DispatchSource.makeTimerSource(queue: .main)
        s.schedule(deadline: .now(), repeating: .milliseconds(1000))
        s.setEventHandler { [weak self] in
            guard let self, self.run === r else { return }
            self.state.refreshIdentity(force: true)
            self.state.refreshReading()
            var e = self.sample(); e["type"] = "sample"; e["id"] = self.id
            self.listener(e)
        }
        s.resume()
        sampleTimer = s
        let p = DispatchSource.makeTimerSource(queue: queue)
        p.schedule(deadline: .now(), repeating: .milliseconds(interval))
        p.setEventHandler { [weak self] in self?.probe(target, r) }
        p.resume()
        probeTimer = p
        let item = DispatchWorkItem { [weak self] in if self?.run === r { self?.stop(L10n.s("roam_limit")) } }
        limit = item
        DispatchQueue.main.asyncAfter(deadline: .now() + 600, execute: item)
    }

    private func probe(_ target: String, _ r: Run) {
        guard !r.cancelled else { return }
        let start = Clock.ms
        var status = "error", detail = L10n.s("probe_failed")
        var rtt: Double?
        var sent = false
        if Probes.wifiAddress() == nil { status = "no_wifi"; detail = L10n.s("roam_no_wifi") }
        else {
            let seq: Int = DispatchQueue.main.sync { self.sequence += 1; return self.sequence }
            let result = wf_icmp_echo(target, identifier, UInt16(truncatingIfNeeded: seq), nonce, 32, 800, 0, r.flag)
            sent = result.sent != 0
            switch result.status {
            case 0: status = "ok"; detail = ""; rtt = round1(result.ms)
            case 1: status = "timeout"; detail = L10n.s("roam_no_reply")
            default: status = "error"; detail = L10n.s("icmp_error", result.status == -1 ? errnoText(result.error) : "ICMP \(result.type)/\(result.code)")
            }
        }
        guard !r.cancelled else { return }
        var e: JSON = ["type": "probe", "id": id, "t": Int(start - started), "end": Int(Clock.ms - started), "sent": sent, "status": status, "detail": detail]
        if let rtt { e["rtt"] = rtt }
        DispatchQueue.main.async { [weak self] in if self?.run === r { self?.listener(e) } }
    }

    func stop(_ reason: String) {
        guard let r = run else { return }
        run = nil
        r.cancel()
        sampleTimer?.cancel(); sampleTimer = nil
        probeTimer?.cancel(); probeTimer = nil
        limit?.cancel(); limit = nil
        listener(["type": "stop", "id": id, "t": Int(Clock.ms - started), "reason": reason])
    }
}
