import Foundation
import Network

/// Shared probe steps used by the professional tools, the suite and the roaming monitor.
enum Probes {
    /// One ICMP echo (RoamPacket layout: 32 payload bytes unless `payload` says otherwise).
    static func ping(_ ip: String, seq: Int, nonce: UInt64, identifier: UInt16, timeout: Int, payload: Int = 32, run: Run) -> JSON {
        var r: JSON = ["ip": ip]
        let result = wf_icmp_echo(ip, identifier, UInt16(truncatingIfNeeded: seq), nonce, Int32(payload), Int32(timeout), 0, run.flag)
        r["sent"] = result.sent != 0
        switch result.status {
        case 0: r["status"] = "ok"; r["ms"] = round1(result.ms)
        case 1: r["status"] = "timeout"
        case 2, 3: r["status"] = "error"; r["detail"] = "ICMP \(result.type)/\(result.code) " + fromText(result)
        default: r["status"] = "error"; r["detail"] = errnoText(result.error)
        }
        return r
    }

    static func fromText(_ result: wf_icmp_result) -> String {
        var copy = result
        return withUnsafeBytes(of: &copy.from) { raw in
            String(decoding: raw.prefix { $0 != 0 }, as: UTF8.self)
        }
    }

    /// One traceroute hop with an ICMP echo and the given TTL.
    static func traceHop(_ ip: String, ttl: Int, nonce: UInt64, identifier: UInt16, timeout: Int, run: Run) -> JSON {
        var row: JSON = ["ttl": ttl]
        let r = wf_icmp_echo(ip, identifier, UInt16(ttl), nonce, 32, Int32(timeout), Int32(ttl), run.flag)
        let from = fromText(r)
        switch r.status {
        case 0:
            row["ip"] = from; row["ms"] = round1(r.ms); row["icmp"] = "0/0"
            let reached = from == ip
            row["status"] = reached ? "reached" : "unreachable"; row["reached"] = reached
        case 2:
            row["ip"] = from; row["ms"] = round1(r.ms); row["icmp"] = "11/\(r.code)"; row["status"] = "hop"; row["reached"] = false
        case 3:
            row["ip"] = from; row["ms"] = round1(r.ms); row["icmp"] = "3/\(r.code)"; row["status"] = "unreachable"; row["reached"] = false
        case 1:
            row["status"] = "timeout"
        default:
            row["status"] = "error"; row["detail"] = "errno=\(r.error)"
        }
        return row
    }

    /// TCP connect probe (ProfessionalTools.tcp).
    static func tcp(_ ip: String, port: Int, timeout: Int, run: Run) -> JSON {
        var r: JSON = ["ip": ip, "port": port]
        var ms = 0.0
        var error: Int32 = 0
        switch wf_tcp_probe(ip, Int32(port), Int32(timeout), &ms, &error, run.flag) {
        case 0: r["status"] = "open"; r["ms"] = round1(ms)
        case 1: r["status"] = "closed"; r["detail"] = L10n.s("tcp_refused")
        case 2: r["status"] = "timeout"
        case -2: break
        default: r["status"] = "error"; r["detail"] = errnoText(error)
        }
        return r
    }

    /// Wi-Fi IPv4 address and prefix (en0).
    static func wifiAddress() -> (ip: String, prefix: Int)? {
        var buffer = [CChar](repeating: 0, count: 64)
        var prefix: Int32 = 0
        guard wf_wifi_ipv4(&buffer, buffer.count, &prefix) == 0 else { return nil }
        return (String(cString: buffer), Int(prefix))
    }

    /// en0's if_data.ifi_lastchange (seconds, with fraction) from getifaddrs AF_LINK; nil when not readable.
    static func wifiLinkLastChange() -> Double? {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0, let first = list else { return nil }
        defer { freeifaddrs(list) }
        var p: UnsafeMutablePointer<ifaddrs>? = first
        while let a = p {
            defer { p = a.pointee.ifa_next }
            guard String(cString: a.pointee.ifa_name) == "en0", let addr = a.pointee.ifa_addr, addr.pointee.sa_family == UInt8(AF_LINK),
                  let data = a.pointee.ifa_data else { continue }
            let d = data.assumingMemoryBound(to: if_data.self).pointee
            return Double(d.ifi_lastchange.tv_sec) + Double(d.ifi_lastchange.tv_usec) / 1e6
        }
        return nil
    }

    static func gateway() -> String? {
        var buffer = [CChar](repeating: 0, count: 64)
        return wf_default_gateway(&buffer, buffer.count) == 0 ? String(cString: buffer) : nil
    }

    static func dnsServers() -> [String] {
        var buffer = [CChar](repeating: 0, count: 512)
        guard wf_dns_servers(&buffer, buffer.count) > 0 else { return [] }
        return String(cString: buffer).split(separator: ",").map(String.init)
    }

    /// getaddrinfo for a host name. iOS has no public way to pin a lookup to Wi-Fi; the system resolver decides.
    static func resolve(_ host: String, ipv4Only: Bool) -> [String] {
        var hints = addrinfo()
        hints.ai_family = ipv4Only ? AF_INET : AF_UNSPEC
        hints.ai_socktype = SOCK_STREAM
        var list: UnsafeMutablePointer<addrinfo>?
        guard getaddrinfo(host, nil, &hints, &list) == 0, let first = list else { return [] }
        defer { freeaddrinfo(list) }
        var out: [String] = []
        var cursor: UnsafeMutablePointer<addrinfo>? = first
        while let a = cursor {
            var text = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            if getnameinfo(a.pointee.ai_addr, a.pointee.ai_addrlen, &text, socklen_t(text.count), nil, 0, NI_NUMERICHOST) == 0 {
                let s = String(cString: text)
                if !out.contains(s) { out.append(s) }
            }
            cursor = a.pointee.ai_next
        }
        return out
    }

    /// iPerf3 client run on the shared libs/iperf sources (every socket bound to Wi-Fi).
    static func iperf(host: String, port: Int, seconds: Int, streams: Int, reverse: Bool) -> JSON {
        guard let raw = wf_iperf_run(host, Int32(port), Int32(seconds), Int32(streams), reverse ? 1 : 0) else { return ["error": "iPerf returned nothing"] }
        defer { free(raw) }
        return Js.parse(String(cString: raw)) ?? ["error": "iPerf output unreadable"]
    }

    static func iperfCancel() { wf_iperf_cancel() }

    /// UDP PTR lookup of a LAN device name against a resolver on the same link.
    static func deviceName(server: String?, ip: String, run: Run) -> String {
        guard let server, let host = ProbeConfig.address(ip), ProbeConfig.isPrivate(ip), !run.cancelled else { return "" }
        let name = DeviceNameDns.reverseName(host)
        let id = Int.random(in: 0..<65536)
        let request = DeviceNameDns.request(name, id: id)
        var reply = [UInt8](repeating: 0, count: 4096)
        let n = wf_udp_exchange(server, 53, request, request.count, &reply, reply.count, 250)
        guard n > 0 else { return "" }
        return DeviceNameDns.response(reply, length: Int(n), query: name, id: id)
    }

    /// SSDP replies from the subnet (ProfessionalTools.ssdp). Returns rows and the send error, if any.
    static func ssdp(subnet: Set<String>, run: Run, waitMs: Int = 2000) -> (rows: [JSON], error: Int32?) {
        var buffer = [CChar](repeating: 0, count: 256 * 1024)
        let count = wf_ssdp_search(Int32(waitMs), &buffer, buffer.count, run.flag)
        if count < 0 { return ([], -count) }
        var found: [String: JSON] = [:]
        let text = String(cString: buffer)
        for record in text.split(separator: "\u{1e}") {
            let parts = record.split(separator: "\u{1f}", maxSplits: 1).map(String.init)
            guard parts.count == 2, subnet.contains(parts[0]), parts[1].lowercased().hasPrefix("http/1.1 200") else { continue }
            var device = found[parts[0]] ?? ["ip": parts[0], "alive": true, "ssdp": true, "service": L10n.s("ssdp_service"), "serviceTypes": [String](), "phase": "service"]
            var types = device["serviceTypes"] as? [String] ?? []
            for line in parts[1].components(separatedBy: CharacterSet.newlines) {
                guard let colon = line.firstIndex(of: ":") else { continue }
                let header = line[..<colon].lowercased()
                guard ["server", "st", "usn"].contains(header) else { continue }
                var value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
                value = String(value.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) })
                guard !value.isEmpty else { continue }
                value = String(value.prefix(160))
                if header == "server" { device["service"] = "SSDP · " + value }
                else if !types.contains(value), types.count < 24 { types.append(value) }
            }
            device["serviceTypes"] = types
            found[parts[0]] = device
        }
        return (Array(found.values), nil)
    }
}

/// Bonjour (DNS-SD) browsing with NWBrowser for the device discovery tool. Every service type must be listed under
/// NSBonjourServices in Info.plist; iOS asks for local network permission the first time.
final class BonjourScan {
    static let types = ["_http._tcp", "_https._tcp", "_ipp._tcp", "_printer._tcp", "_airplay._tcp", "_raop._tcp", "_googlecast._tcp",
                        "_smb._tcp", "_afpovertcp._tcp", "_ssh._tcp", "_rtsp._tcp", "_hap._tcp", "_companion-link._tcp", "_device-info._tcp",
                        "_workstation._tcp", "_spotify-connect._tcp", "_sonos._tcp", "_homekit._tcp", "_onvif._tcp", "_axis-video._tcp"]

    /// Browses for `seconds`, resolves each service to an IPv4 address and returns page rows keyed by IP.
    static func browse(seconds: Double, subnet: Set<String>, run: Run) -> [JSON] {
        let queue = DispatchQueue(label: "cn.wificlear.bonjour")
        var results: [NWBrowser.Result] = []
        var browsers: [NWBrowser] = []
        let parameters = NWParameters()
        parameters.includePeerToPeer = false
        parameters.requiredInterfaceType = .wifi
        for type in types {
            let browser = NWBrowser(for: .bonjour(type: type, domain: "local."), using: parameters)
            browser.browseResultsChangedHandler = { all, _ in results.append(contentsOf: all) }
            browser.start(queue: queue)
            browsers.append(browser)
        }
        _ = run.sleep(ms: Int(seconds * 1000))
        queue.sync { browsers.forEach { $0.cancel() } }
        let unique: [NWBrowser.Result] = queue.sync {
            var seen = Set<String>(), out: [NWBrowser.Result] = []
            for r in results where seen.insert("\(r.endpoint)").inserted { out.append(r) }
            return Array(out.prefix(64))
        }
        var rows: [String: JSON] = [:]
        let group = DispatchGroup()
        let lock = NSLock()
        for result in unique where !run.cancelled {
            guard case let .service(name, type, _, _) = result.endpoint else { continue }
            group.enter()
            let tcp = NWParameters.tcp
            tcp.requiredInterfaceType = .wifi
            let connection = NWConnection(to: result.endpoint, using: tcp)
            var finished = false
            let finish: (String?) -> Void = { ip in
                lock.lock()
                if finished { lock.unlock(); return }
                finished = true
                if let ip, subnet.contains(ip) {
                    var row = rows[ip] ?? ["ip": ip, "alive": true, "bonjour": true, "service": "Bonjour · " + name, "serviceTypes": [String](), "phase": "service"]
                    var list = row["serviceTypes"] as? [String] ?? []
                    if !list.contains(type), list.count < 24 { list.append(type) }
                    row["serviceTypes"] = list
                    rows[ip] = row
                }
                lock.unlock()
                connection.cancel()
                group.leave()
            }
            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    if case let .hostPort(host, _)? = connection.currentPath?.remoteEndpoint, case let .ipv4(address) = host {
                        finish("\(address)".components(separatedBy: "%").first)
                    } else { finish(nil) }
                case .failed, .cancelled: finish(nil)
                case .waiting: finish(nil)
                default: break
                }
            }
            connection.start(queue: queue)
            queue.asyncAfter(deadline: .now() + 2) { finish(nil) }
        }
        _ = group.wait(timeout: .now() + 3)
        lock.lock(); defer { lock.unlock() }
        return Array(rows.values)
    }
}
