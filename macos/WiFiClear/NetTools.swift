import Darwin
import Foundation
import Network

final class StopFlag {
    private let lock = NSLock()
    private var stopped = false
    private var processes: [Process] = []
    private var descriptors: [Int32] = []

    var isStopped: Bool {
        lock.lock()
        defer { lock.unlock() }
        return stopped
    }

    func stop() {
        lock.lock()
        stopped = true
        let running = processes
        let fds = descriptors
        lock.unlock()
        for process in running where process.isRunning { process.terminate() }
        for fd in fds { shutdown(fd, SHUT_RDWR) }
    }

    func track(_ process: Process) {
        lock.lock()
        processes.append(process)
        lock.unlock()
    }

    func track(fd: Int32) {
        lock.lock()
        descriptors.append(fd)
        lock.unlock()
    }

    func forget(fd: Int32) {
        lock.lock()
        descriptors.removeAll { $0 == fd }
        lock.unlock()
    }
}

enum NetTools {
    struct Probe {
        var status: String
        var ms: Double?
        var detail: String
        var sent: Bool
        var bytes: Int
    }

    static func safeIface(_ name: String) -> Bool {
        (1...15).contains(name.count) && name.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
    }

    static func safeHost(_ name: String) -> Bool {
        guard (1...253).contains(name.count), !name.hasPrefix("-"), !name.contains("..") else { return false }
        return name.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "." || $0 == "-") }
    }

    static func ping(host: String, interface: String, timeoutMs: Int, size: Int, flag: StopFlag) -> Probe {
        guard IPv4.parse(host) != nil || safeHost(host), safeIface(interface) else {
            return Probe(status: "error", ms: nil, detail: "地址不能交给 ping", sent: false, bytes: size)
        }
        guard FileManager.default.isExecutableFile(atPath: "/sbin/ping") else {
            return Probe(status: "error", ms: nil, detail: "系统里没有 /sbin/ping，没有改用别的方式冒充时延", sent: false, bytes: size)
        }
        var args = ["-n", "-c", "1", "-W", String(max(100, timeoutMs)), "-b", interface]
        if (0...1464).contains(size) { args += ["-s", String(size)] }
        args.append(host)
        let result = run("/sbin/ping", args, timeout: Double(timeoutMs) / 1000 + 2, flag: flag)
        let text = result.out + "\n" + result.err
        if let range = text.range(of: "time=") {
            let rest = text[range.upperBound...]
            let number = rest.prefix { $0.isNumber || $0 == "." }
            if let ms = Double(number) {
                return Probe(status: "ok", ms: ms, detail: "", sent: true, bytes: size)
            }
        }
        if text.contains("timeout") || text.contains("100.0% packet loss") || text.contains("100% packet loss") {
            return Probe(status: "timeout", ms: nil, detail: "", sent: true, bytes: size)
        }
        let detail = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let clipped = detail.isEmpty ? "ping 没有返回时延" : String(detail.prefix(180))
        return Probe(status: "error", ms: nil, detail: clipped, sent: false, bytes: size)
    }

    static func trace(host: String, interface: String, flag: StopFlag) -> [[String: Any]] {
        guard IPv4.parse(host) != nil, safeIface(interface) else {
            return [["ttl": 1, "status": "error", "detail": "路由跟踪只接受一个 IPv4 地址"]]
        }
        guard FileManager.default.isExecutableFile(atPath: "/usr/sbin/traceroute") else {
            return [["ttl": 1, "status": "error", "detail": "系统里没有 /usr/sbin/traceroute，没有编造路径"]]
        }
        let result = run("/usr/sbin/traceroute", ["-n", "-w", "1", "-q", "1", "-m", "30", "-i", interface, host], timeout: 40, flag: flag)
        if flag.isStopped { return [] }
        var rows: [[String: Any]] = []
        for line in result.out.split(whereSeparator: \.isNewline) {
            let text = String(line).trimmingCharacters(in: .whitespaces)
            guard let ttlRange = text.range(of: #"^\d+"#, options: .regularExpression) else { continue }
            let ttl = Int(text[ttlRange]) ?? rows.count + 1
            let rest = text[ttlRange.upperBound...].trimmingCharacters(in: .whitespaces)
            if rest.hasPrefix("*") {
                rows.append(["ttl": ttl, "status": "timeout"])
                continue
            }
            let token = rest.split(separator: " ").first.map(String.init) ?? ""
            guard IPv4.parse(token) != nil else {
                rows.append(["ttl": ttl, "status": "error", "detail": String(rest.prefix(120))])
                continue
            }
            var row: [String: Any] = ["ttl": ttl, "ip": token, "status": token == host ? "reached" : "hop", "reached": token == host]
            if let timeRange = rest.range(of: #"\d+(?:\.\d+)?\s+ms"#, options: .regularExpression) {
                let number = rest[timeRange].split(separator: " ").first.map(String.init) ?? ""
                if let ms = Double(number) { row["ms"] = ms }
            }
            rows.append(row)
            if token == host { break }
        }
        if rows.isEmpty {
            let detail = (result.err.isEmpty ? result.out : result.err).trimmingCharacters(in: .whitespacesAndNewlines)
            rows.append(["ttl": 1, "status": "error", "detail": String(detail.prefix(180))])
        }
        return rows
    }

    static func tcp(host: String, port: UInt16, timeout: TimeInterval, interface: NWInterface?, flag: StopFlag) -> [String: Any] {
        var row: [String: Any] = ["ip": host, "port": Int(port)]
        if flag.isStopped { return row }
        guard let nwPort = NWEndpoint.Port(rawValue: port) else {
            row["status"] = "error"
            row["detail"] = "端口无效"
            return row
        }
        let params = NWParameters.tcp
        if let interface { params.requiredInterface = interface }
        let connection = NWConnection(host: NWEndpoint.Host(host), port: nwPort, using: params)
        let semaphore = DispatchSemaphore(value: 0)
        let lock = NSLock()
        var status = "timeout"
        var detail = ""
        var finished = false
        let started = Date()
        func finish(_ next: String, _ why: String) {
            lock.lock()
            if finished { lock.unlock(); return }
            finished = true
            status = next
            detail = why
            lock.unlock()
            connection.cancel()
            semaphore.signal()
        }
        connection.stateUpdateHandler = { state in
            switch state {
            case .ready:
                finish("open", "")
            case .failed(let error):
                var refused = false
                if case .posix(let code) = error, code == .ECONNREFUSED { refused = true }
                finish(refused ? "closed" : "error", refused ? "连接被拒绝" : error.localizedDescription)
            case .cancelled:
                finish(status, detail)
            default:
                break
            }
        }
        connection.start(queue: DispatchQueue(label: "wificlear.tcp"))
        if semaphore.wait(timeout: .now() + timeout) == .timedOut { finish("timeout", "") }
        lock.lock()
        let finalStatus = status
        let finalDetail = detail
        lock.unlock()
        row["status"] = finalStatus
        if finalStatus == "open" { row["ms"] = Date().timeIntervalSince(started) * 1000 }
        if !finalDetail.isEmpty { row["detail"] = String(finalDetail.prefix(180)) }
        return row
    }

    struct HTTPResult {
        var status: String
        var code: Int
        var body: Data
        var ms: Double
        var capped: Bool
        var detail: String
    }

    static func https(urlText: String, method: String, maxBytes: Int, timeout: TimeInterval, interface: NWInterface?, flag: StopFlag) -> HTTPResult {
        guard let parts = httpsParts(urlText) else {
            return HTTPResult(status: "error", code: 0, body: Data(), ms: 0, capped: false, detail: "只接受不带账号的 https 地址，端口只能是 443")
        }
        if flag.isStopped { return HTTPResult(status: "error", code: 0, body: Data(), ms: 0, capped: false, detail: "已停止") }
        let params = NWParameters.tls
        if let interface { params.requiredInterface = interface }
        guard let port = NWEndpoint.Port(rawValue: 443) else {
            return HTTPResult(status: "error", code: 0, body: Data(), ms: 0, capped: false, detail: "端口无效")
        }
        let connection = NWConnection(host: NWEndpoint.Host(parts.host), port: port, using: params)
        let queue = DispatchQueue(label: "wificlear.https")
        let semaphore = DispatchSemaphore(value: 0)
        let lock = NSLock()
        var buffer = Data()
        var failed = ""
        var done = false
        let started = Date()
        let header = "\(method) \(parts.path) HTTP/1.1\r\nHost: \(parts.host)\r\nUser-Agent: WiFiClear\r\nAccept: */*\r\nConnection: close\r\n\r\n"
        func complete(_ error: String) {
            lock.lock()
            if done { lock.unlock(); return }
            done = true
            failed = error
            lock.unlock()
            connection.cancel()
            semaphore.signal()
        }
        func readMore() {
            connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { data, _, isComplete, error in
                if flag.isStopped { complete("已停止"); return }
                if let data { buffer.append(data) }
                if buffer.count >= maxBytes { complete(""); return }
                if let error { complete(error.localizedDescription); return }
                if isComplete { complete(""); return }
                readMore()
            }
        }
        connection.stateUpdateHandler = { state in
            switch state {
            case .ready:
                connection.send(content: Data(header.utf8), completion: .contentProcessed { error in
                    if let error { complete(error.localizedDescription); return }
                    readMore()
                })
            case .failed(let error):
                complete(error.localizedDescription)
            case .cancelled:
                complete(failed)
            default:
                break
            }
        }
        connection.start(queue: queue)
        if semaphore.wait(timeout: .now() + timeout) == .timedOut { complete("超时") }
        let elapsed = Date().timeIntervalSince(started) * 1000
        lock.lock()
        let errorText = failed
        let bytes = buffer
        lock.unlock()
        let split = bytes.range(of: Data("\r\n\r\n".utf8))
        let headerBytes = split.map { bytes.subdata(in: bytes.startIndex..<$0.lowerBound) } ?? bytes
        let body = split.map { bytes.subdata(in: $0.upperBound..<bytes.endIndex) } ?? Data()
        let headerText = String(data: headerBytes, encoding: .isoLatin1) ?? ""
        let code = httpCode(headerText)
        let capped = body.count >= maxBytes || bytes.count >= maxBytes
        if code == 0 {
            return HTTPResult(status: "error", code: 0, body: body, ms: elapsed, capped: capped, detail: errorText.isEmpty ? "没有读到 HTTP 状态" : String(errorText.prefix(180)))
        }
        let ok = method == "HEAD" ? (200..<400).contains(code) : (200..<300).contains(code)
        return HTTPResult(status: ok ? "ok" : "error", code: code, body: body, ms: elapsed, capped: capped, detail: errorText)
    }

    static func resolve(name: String, server: String, interface: String, flag: StopFlag) -> (addresses: [String], detail: String) {
        guard safeHost(name), IPv4.parse(server) != nil, safeIface(interface) else {
            return ([], "DNS 服务器地址无效")
        }
        var addresses: [String] = []
        var detail = ""
        for qtype: UInt16 in [1, 28] {
            if flag.isStopped { break }
            switch query(name: name, type: qtype, server: server, interface: interface, flag: flag) {
            case .failure(let text):
                if detail.isEmpty { detail = text }
            case .success(let found):
                for item in found where !addresses.contains(item) { addresses.append(item) }
            }
        }
        return (addresses, detail)
    }

    /// PTR only. An address lookup of the reverse name is not a hostname.
    static func pointer(address: String, server: String, interface: String, flag: StopFlag) -> String {
        guard IPv4.parse(address) != nil, IPv4.parse(server) != nil, safeIface(interface) else { return "" }
        let name = address.split(separator: ".").reversed().joined(separator: ".") + ".in-addr.arpa"
        guard safeHost(name), let ip = InterfaceInfo.facts(interface: interface).ip else { return "" }
        var found = ""
        _ = udp(interface: interface, localIP: ip, destination: server, port: 53, payload: dnsQuery(name: name, type: 12), wait: 2, flag: flag) { _, data in
            if found.isEmpty, let value = ptrName(data) { found = value }
        }
        return found
    }

    static func ssdp(interface: String, allow: Set<String>, flag: StopFlag) -> [[String: Any]] {
        guard safeIface(interface), let ip = InterfaceInfo.facts(interface: interface).ip, IPv4.parse(ip) != nil else { return [] }
        let payload = Data("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\nST: ssdp:all\r\n\r\n".utf8)
        var found: [String: [String: Any]] = [:]
        let outcome = udp(interface: interface, localIP: ip, destination: "239.255.255.250", port: 1900, payload: payload, wait: 2, flag: flag) { source, data in
            guard allow.contains(source) else { return }
            guard let text = String(data: data, encoding: .isoLatin1), text.uppercased().hasPrefix("HTTP/1.1 200") else { return }
            var row = found[source] ?? ["ip": source, "alive": true, "ssdp": true, "service": "SSDP", "serviceTypes": [String](), "phase": "service"]
            var types = row["serviceTypes"] as? [String] ?? []
            for line in text.split(whereSeparator: \.isNewline) {
                let raw = String(line)
                guard let colon = raw.firstIndex(of: ":") else { continue }
                let header = raw[..<colon].lowercased()
                var value = raw[raw.index(after: colon)...].trimmingCharacters(in: .whitespaces)
                value = String(value.prefix(160))
                if value.isEmpty { continue }
                if header == "server" {
                    row["service"] = "SSDP · " + value
                } else if header == "st" || header == "usn" {
                    if !types.contains(value) && types.count < 24 { types.append(value) }
                }
            }
            row["serviceTypes"] = types
            found[source] = row
        }
        if case .failure = outcome, found.isEmpty { return [] }
        return Array(found.values)
    }

    static func wifiInterface(named name: String?) -> NWInterface? {
        guard let name else { return nil }
        let monitor = NWPathMonitor()
        let semaphore = DispatchSemaphore(value: 0)
        var match: NWInterface?
        monitor.pathUpdateHandler = { path in
            match = path.availableInterfaces.first { $0.name == name }
            semaphore.signal()
            monitor.cancel()
        }
        monitor.start(queue: DispatchQueue(label: "wificlear.path"))
        _ = semaphore.wait(timeout: .now() + 2)
        return match
    }

    static func iperf3Path() -> String? {
        ["/opt/homebrew/bin/iperf3", "/usr/local/bin/iperf3", "/usr/bin/iperf3"].first {
            FileManager.default.isExecutableFile(atPath: $0)
        }
    }

    static func iperf(host: String, port: Int, seconds: Int, streams: Int, download: Bool, interface: String, flag: StopFlag) -> [String: Any] {
        guard IPv4.parse(host) != nil, (1...65535).contains(port), (10...30).contains(seconds), (1...30).contains(streams) else {
            return ["status": "error", "detail": "iPerf3 参数无效"]
        }
        guard let binary = iperf3Path() else {
            return ["status": "error", "detail": "这台 Mac 上没有 iperf3（查过 Homebrew、/usr/local 和 /usr/bin）。第一版不附带测速程序，也不估算速率。"]
        }
        var args = ["-c", host, "-p", String(port), "-t", String(seconds), "-P", String(streams), "-J"]
        if download { args.append("-R") }
        let pinned = safeIface(interface)
        if pinned { args += ["--bind-dev", interface] }
        var result = run(binary, args, timeout: Double(seconds) + 15, flag: flag)
        var unbound = false
        let firstObject = result.out.data(using: .utf8).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
        if pinned && firstObject == nil {
            let blob = result.out + "\n" + result.err
            if blob.contains("unrecognized") || blob.contains("bind-dev") {
                args.removeAll { $0 == "--bind-dev" || $0 == interface }
                result = run(binary, args, timeout: Double(seconds) + 15, flag: flag)
                unbound = true
            }
        }
        if flag.isStopped { return ["status": "error", "detail": "已停止"] }
        guard let data = result.out.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            let detail = (result.err.isEmpty ? result.out : result.err).trimmingCharacters(in: .whitespacesAndNewlines)
            var row: [String: Any] = ["status": "error", "detail": detail.isEmpty ? "iperf3 没有返回 JSON" : String(detail.prefix(180)), "protocol": "iPerf3 TCP", "target": host]
            if unbound { row["detail"] = String(((row["detail"] as? String) ?? "") + " 这一版 iperf3 不能绑到无线网卡。") }
            return row
        }
        if let error = object["error"] as? String, !error.isEmpty {
            return ["status": "error", "detail": String(error.prefix(180)), "raw": object, "protocol": "iPerf3 TCP", "target": host]
        }
        var row: [String: Any] = ["status": "ok", "raw": object, "protocol": "iPerf3 TCP", "target": host]
        if unbound { row["detail"] = "这一版 iperf3 不能绑到无线网卡，结果按系统路由发出，没有估算速率。" }
        return row
    }

    private struct URLParts { var host: String; var path: String }

    private static func httpsParts(_ text: String) -> URLParts? {
        guard let url = URL(string: text), url.scheme?.lowercased() == "https", url.user == nil, url.password == nil, url.fragment == nil, let host = url.host, safeHost(host) || IPv4.parse(host) != nil else { return nil }
        if let port = url.port, port != 443 { return nil }
        var path = url.path.isEmpty ? "/" : url.path
        if let query = url.query { path += "?\(query)" }
        if path.contains(" ") || path.contains("\n") || path.contains("\r") { return nil }
        return URLParts(host: host, path: path)
    }

    private static func httpCode(_ header: String) -> Int {
        guard let line = header.split(separator: "\r\n").first else { return 0 }
        let parts = line.split(separator: " ")
        guard parts.count >= 2, let code = Int(parts[1]) else { return 0 }
        return code
    }

    private struct CommandResult { var status: Int32; var out: String; var err: String }

    private static func run(_ path: String, _ args: [String], timeout: TimeInterval, flag: StopFlag) -> CommandResult {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = args
        let outURL = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".out")
        let errURL = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".err")
        FileManager.default.createFile(atPath: outURL.path, contents: nil)
        FileManager.default.createFile(atPath: errURL.path, contents: nil)
        guard let outHandle = try? FileHandle(forWritingTo: outURL), let errHandle = try? FileHandle(forWritingTo: errURL) else {
            return CommandResult(status: 1, out: "", err: "不能写临时输出")
        }
        process.standardOutput = outHandle
        process.standardError = errHandle
        flag.track(process)
        do { try process.run() } catch {
            return CommandResult(status: 1, out: "", err: error.localizedDescription)
        }
        let started = Date()
        while process.isRunning {
            if flag.isStopped || Date().timeIntervalSince(started) > timeout {
                process.terminate()
                break
            }
            Thread.sleep(forTimeInterval: 0.05)
        }
        try? outHandle.close()
        try? errHandle.close()
        let out = (try? String(contentsOf: outURL, encoding: .utf8)) ?? ""
        let err = (try? String(contentsOf: errURL, encoding: .utf8)) ?? ""
        try? FileManager.default.removeItem(at: outURL)
        try? FileManager.default.removeItem(at: errURL)
        return CommandResult(status: process.terminationStatus, out: out, err: err)
    }

    private enum QueryResult { case success([String]); case failure(String) }

    private static func query(name: String, type: UInt16, server: String, interface: String, flag: StopFlag) -> QueryResult {
        guard let ip = InterfaceInfo.facts(interface: interface).ip else { return .failure("无线网卡没有 IPv4") }
        var answers: [String] = []
        var failure = ""
        let outcome = udp(interface: interface, localIP: ip, destination: server, port: 53, payload: dnsQuery(name: name, type: type), wait: 2, flag: flag) { _, data in
            switch parseDNS(data, type: type) {
            case .success(let found): answers.append(contentsOf: found)
            case .failure(let text): failure = text
            }
        }
        if case .failure(let text) = outcome { return .failure(text) }
        if answers.isEmpty && !failure.isEmpty { return .failure(failure) }
        return .success(answers)
    }

    private static func dnsQuery(name: String, type: UInt16) -> Data {
        var packet = Data()
        let id = UInt16.random(in: 0...65535)
        packet.append(contentsOf: [UInt8(id >> 8), UInt8(id & 0xff), 0x01, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
        for label in name.split(separator: ".") {
            let bytes = Array(label.utf8)
            packet.append(UInt8(bytes.count))
            packet.append(contentsOf: bytes)
        }
        packet.append(0)
        packet.append(contentsOf: [UInt8(type >> 8), UInt8(type & 0xff), 0x00, 0x01])
        return packet
    }

    private static func parseDNS(_ data: Data, type wanted: UInt16) -> QueryResult {
        let bytes = [UInt8](data)
        guard bytes.count >= 12 else { return .failure("DNS 应答太短") }
        let rcode = bytes[3] & 0x0f
        if rcode != 0 { return .failure("DNS 应答码 \(rcode)") }
        let questions = Int(bytes[4]) << 8 | Int(bytes[5])
        let answers = Int(bytes[6]) << 8 | Int(bytes[7])
        guard var pos = skipNames(bytes, start: 12, count: questions, extra: 4) else { return .failure("DNS 问题段无法解析") }
        var found: [String] = []
        for _ in 0..<answers {
            guard let next = skipName(bytes, pos) else { break }
            pos = next
            guard pos + 10 <= bytes.count else { break }
            let kind = UInt16(bytes[pos]) << 8 | UInt16(bytes[pos + 1])
            let length = Int(bytes[pos + 8]) << 8 | Int(bytes[pos + 9])
            let start = pos + 10
            guard start + length <= bytes.count else { break }
            if kind == wanted && wanted == 1 && length == 4 {
                found.append("\(bytes[start]).\(bytes[start + 1]).\(bytes[start + 2]).\(bytes[start + 3])")
            } else if kind == wanted && wanted == 28 && length == 16 {
                let parts = stride(from: 0, to: 16, by: 2).map { offset in
                    String(format: "%x", Int(bytes[start + offset]) << 8 | Int(bytes[start + offset + 1]))
                }
                found.append(parts.joined(separator: ":"))
            }
            pos = start + length
        }
        return .success(found)
    }

    private static func skipNames(_ bytes: [UInt8], start: Int, count: Int, extra: Int) -> Int? {
        var pos = start
        for _ in 0..<count {
            guard let next = skipName(bytes, pos) else { return nil }
            pos = next + extra
        }
        return pos
    }

    private static func skipName(_ bytes: [UInt8], _ start: Int) -> Int? {
        var pos = start
        var jumps = 0
        while pos < bytes.count && jumps < 20 {
            let length = Int(bytes[pos])
            if length == 0 { return pos + 1 }
            if length & 0xC0 == 0xC0 { return pos + 2 }
            if length & 0xC0 != 0 { return nil }
            pos += 1 + length
            jumps += 1
        }
        return nil
    }

    private static func ptrName(_ data: Data) -> String? {
        let bytes = [UInt8](data)
        guard bytes.count >= 12 else { return nil }
        let questions = Int(bytes[4]) << 8 | Int(bytes[5])
        let answers = Int(bytes[6]) << 8 | Int(bytes[7])
        guard var pos = skipNames(bytes, start: 12, count: questions, extra: 4) else { return nil }
        for _ in 0..<answers {
            guard let (_, next) = readDomain(bytes, pos) else { return nil }
            pos = next
            guard pos + 10 <= bytes.count else { return nil }
            let kind = UInt16(bytes[pos]) << 8 | UInt16(bytes[pos + 1])
            let length = Int(bytes[pos + 8]) << 8 | Int(bytes[pos + 9])
            let start = pos + 10
            guard start + length <= bytes.count else { return nil }
            if kind == 12, let (name, _) = readDomain(bytes, start), !name.isEmpty { return name }
            pos = start + length
        }
        return nil
    }

    private static func readDomain(_ bytes: [UInt8], _ start: Int, depth: Int = 0) -> (String, Int)? {
        if depth > 8 || start >= bytes.count { return nil }
        var pos = start
        var labels: [String] = []
        var end = start
        var hops = 0
        while pos < bytes.count && hops < 20 {
            let length = Int(bytes[pos])
            if length == 0 { return (labels.joined(separator: "."), pos + 1) }
            if length & 0xC0 == 0xC0 {
                guard pos + 1 < bytes.count else { return nil }
                let pointer = ((length & 0x3F) << 8) | Int(bytes[pos + 1])
                guard pointer < bytes.count, let (rest, _) = readDomain(bytes, pointer, depth: depth + 1) else { return nil }
                if !rest.isEmpty { labels.append(rest) }
                return (labels.joined(separator: "."), pos + 2)
            }
            guard length & 0xC0 == 0, pos + 1 + length <= bytes.count else { return nil }
            let slice = Data(bytes[pos + 1..<(pos + 1 + length)])
            guard let label = String(data: slice, encoding: .utf8), !label.isEmpty, !label.contains(".") else { return nil }
            labels.append(label)
            pos += 1 + length
            end = pos
            hops += 1
        }
        if labels.isEmpty { return nil }
        return (labels.joined(separator: "."), end)
    }

    private enum UDPResult { case success; case failure(String) }

    private static func udp(interface: String, localIP: String, destination: String, port: UInt16, payload: Data, wait: TimeInterval, flag: StopFlag, onPacket: (String, Data) -> Void) -> UDPResult {
        guard safeIface(interface), IPv4.parse(localIP) != nil, IPv4.parse(destination) != nil else {
            return .failure("UDP 地址无效")
        }
        let fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)
        if fd < 0 { return .failure("不能打开 UDP") }
        flag.track(fd: fd)
        defer {
            flag.forget(fd: fd)
            Darwin.close(fd)
        }
        var index = if_nametoindex(interface)
        if index == 0 { return .failure("找不到无线网卡 \(interface)") }
        if setsockopt(fd, IPPROTO_IP, IP_BOUND_IF, &index, socklen_t(MemoryLayout<UInt32>.size)) != 0 {
            return .failure("不能把套接字绑到无线网卡，没有改用其他网卡")
        }
        var local = sockaddr_in()
        local.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        local.sin_family = sa_family_t(AF_INET)
        local.sin_port = 0
        guard inet_pton(AF_INET, localIP, &local.sin_addr) == 1 else { return .failure("本机地址无效") }
        let bound = withUnsafePointer(to: &local) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
        }
        if bound != 0 { return .failure("不能绑定无线网卡地址") }
        var remote = sockaddr_in()
        remote.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        remote.sin_family = sa_family_t(AF_INET)
        remote.sin_port = port.bigEndian
        guard inet_pton(AF_INET, destination, &remote.sin_addr) == 1 else { return .failure("目标地址无效") }
        let sent: ssize_t = withUnsafePointer(to: &remote) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { sock in
                payload.withUnsafeBytes { buffer in
                    sendto(fd, buffer.baseAddress, payload.count, 0, sock, socklen_t(MemoryLayout<sockaddr_in>.size))
                }
            }
        }
        if sent < 0 { return .failure("UDP 发送失败") }
        var tv = timeval(tv_sec: 0, tv_usec: 200_000)
        _ = setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))
        let buffer = UnsafeMutablePointer<UInt8>.allocate(capacity: 4096)
        defer { buffer.deallocate() }
        let from = UnsafeMutablePointer<sockaddr_in>.allocate(capacity: 1)
        from.initialize(to: sockaddr_in())
        defer {
            from.deinitialize(count: 1)
            from.deallocate()
        }
        let fromLen = UnsafeMutablePointer<socklen_t>.allocate(capacity: 1)
        defer { fromLen.deallocate() }
        let sock = UnsafeMutableRawPointer(from).bindMemory(to: sockaddr.self, capacity: 1)
        let deadline = Date().addingTimeInterval(wait)
        while Date() < deadline && !flag.isStopped {
            fromLen.pointee = socklen_t(MemoryLayout<sockaddr_in>.size)
            let count = recvfrom(fd, buffer, 4096, 0, sock, fromLen)
            if count < 0 { continue }
            let host = UInt32(bigEndian: from.pointee.sin_addr.s_addr)
            let source = "\((host >> 24) & 255).\((host >> 16) & 255).\((host >> 8) & 255).\(host & 255)"
            onPacket(source, Data(bytes: buffer, count: count))
        }
        return .success
    }
}
