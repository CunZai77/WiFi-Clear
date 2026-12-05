import Foundation

/// An error whose message is shown to the user as it is (already translated).
struct ToolError: Error, LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

/// Swift ports of RoamPacket.address, ProbeConfig, SuitePacket.ports, LanTarget and SurveyMath.hosts.
enum ProbeConfig {
    /// A unicast IPv4 literal accepted as a probe target (RoamPacket.address), or nil.
    static func address(_ text: String?) -> [UInt8]? {
        guard let text, text.range(of: "^(?:0|[1-9][0-9]{0,2})(?:\\.(?:0|[1-9][0-9]{0,2})){3}$", options: .regularExpression) != nil else { return nil }
        let parts = text.split(separator: ".").compactMap { Int($0) }
        guard parts.count == 4, parts.allSatisfy({ $0 <= 255 }) else { return nil }
        if parts[0] == 0 || parts[0] == 127 || parts[0] >= 224 || parts[3] == 255 { return nil }
        return parts.map { UInt8($0) }
    }

    static func dotted(_ value: UInt32) -> String {
        "\((value >> 24) & 255).\((value >> 16) & 255).\((value >> 8) & 255).\(value & 255)"
    }

    static func number(_ bytes: [UInt8]) -> UInt32 { bytes.reduce(0) { ($0 << 8) | UInt32($1) } }

    private static func port(_ s: String) throws -> Int {
        guard s.range(of: "^[0-9]{1,5}$", options: .regularExpression) != nil, let p = Int(s) else { throw ToolError(L10n.s("port_integer")) }
        guard p >= 1, p <= 65535 else { throw ToolError(L10n.s("port_range")) }
        return p
    }

    /// ProbeConfig.ports: at most 256 ports, ranges of at most 256.
    static func ports(_ text: String?) throws -> [Int] {
        guard let text, text.count <= 2048 else { throw ToolError(L10n.s("ports_list_hint")) }
        var out = Set<Int>()
        for piece in text.trimmingCharacters(in: .whitespaces).components(separatedBy: ",") {
            let ends = piece.trimmingCharacters(in: .whitespaces).components(separatedBy: "-")
            guard ends.count >= 1, ends.count <= 2 else { throw ToolError(L10n.s("port_format")) }
            let a = try port(ends[0].trimmingCharacters(in: .whitespaces))
            let b = ends.count == 2 ? try port(ends[1].trimmingCharacters(in: .whitespaces)) : a
            guard b >= a, b - a < 256 else { throw ToolError(L10n.s("port_range_bad")) }
            for p in a...b {
                out.insert(p)
                if out.count > 256 { throw ToolError(L10n.s("ports_max256")) }
            }
        }
        return out.sorted()
    }

    /// SuitePacket.ports: any number of ports and ranges, 1...65535.
    static func suitePorts(_ text: String?) throws -> [Int] {
        guard let text, text.count <= 4096 else { throw ToolError("ports") }
        var out = Set<Int>()
        for x in text.components(separatedBy: ",") {
            guard x.range(of: "^\\s*[0-9]{1,5}(?:\\s*-\\s*[0-9]{1,5})?\\s*$", options: .regularExpression) != nil else { throw ToolError("ports") }
            let a = x.trimmingCharacters(in: .whitespaces).components(separatedBy: "-").map { Int($0.trimmingCharacters(in: .whitespaces)) ?? -1 }
            let s = a[0], e = a.count == 1 ? s : a[1]
            guard s >= 1, e <= 65535, e >= s else { throw ToolError("ports") }
            for i in s...e { out.insert(i) }
        }
        return out.sorted()
    }

    /// ProbeConfig.hosts: one address, or a /24.../32 block without network and broadcast addresses.
    static func hosts(_ text: String?) throws -> [String] {
        let v = (text ?? "").components(separatedBy: "/")
        guard v.count >= 1, v.count <= 2, let raw = address(v[0]) else { throw ToolError(L10n.s("cidr_hint")) }
        var prefix = 32
        if v.count == 2 {
            guard v[1].range(of: "^[0-9]{1,2}$", options: .regularExpression) != nil, let p = Int(v[1]) else { throw ToolError(L10n.s("cidr_prefix")) }
            prefix = p
        }
        guard prefix >= 24, prefix <= 32 else { throw ToolError(L10n.s("cidr_one24")) }
        let n = UInt64(number(raw)), size = UInt64(1) << UInt64(32 - prefix)
        var start = n / size * size, end = start + size - 1
        if prefix < 31 { start += 1; end -= 1 }
        var result: [String] = []
        if start <= end {
            for x in start...end {
                let ip = dotted(UInt32(x))
                if address(ip) != nil { result.append(ip) }
            }
        }
        if result.isEmpty { throw ToolError(L10n.s("no_probe_addresses")) }
        return result
    }

    /// LanTarget.require: a private or link-local IPv4 literal.
    @discardableResult
    static func lanTarget(_ host: String?) throws -> String {
        guard let host, host.range(of: "^[0-9]{1,3}(\\.[0-9]{1,3}){3}$", options: .regularExpression) != nil else { throw ToolError(L10n.s("lan_server_ipv4")) }
        let p = host.split(separator: ".").compactMap { Int($0) }
        guard p.count == 4, p.allSatisfy({ $0 <= 255 }) else { throw ToolError(L10n.s("ipv4_format")) }
        guard isPrivate(p) else { throw ToolError(L10n.s("lan_only")) }
        return host
    }

    /// Site-local (10/8, 172.16/12, 192.168/16) or link-local (169.254/16), like InetAddress.isSiteLocalAddress / isLinkLocalAddress.
    static func isPrivate(_ p: [Int]) -> Bool {
        guard p.count == 4 else { return false }
        return p[0] == 10 || (p[0] == 172 && (16...31).contains(p[1])) || (p[0] == 192 && p[1] == 168) || (p[0] == 169 && p[1] == 254)
    }

    static func isPrivate(_ ip: String) -> Bool { isPrivate(ip.split(separator: ".").compactMap { Int($0) }) }

    /// SurveyMath.hosts: every host of the /24.../30 subnet that holds ip.
    static func subnetHosts(_ ip: String, _ prefix: Int) throws -> [String] {
        guard prefix >= 24, prefix <= 30 else { throw ToolError(L10n.s("subnet_24_30")) }
        guard let b = address(ip) else { throw ToolError(L10n.s("ipv4_format")) }
        let value = UInt64(number(b)), size = UInt64(1) << UInt64(32 - prefix), net = value / size * size
        return (1..<(size - 1)).map { dotted(UInt32(net + $0)) }
    }

    static func onLink(_ a: String, _ b: String, prefix: Int) -> Bool {
        guard prefix > 0, prefix <= 32, let x = address(a) ?? parseAny(a), let y = parseAny(b) else { return false }
        let mask: UInt32 = prefix == 32 ? 0xffff_ffff : ~(UInt32(0xffff_ffff) >> UInt32(prefix))
        return (number(x) ^ number(y)) & mask == 0
    }

    static func parseAny(_ ip: String) -> [UInt8]? {
        let p = ip.split(separator: ".").compactMap { Int($0) }
        guard p.count == 4, p.allSatisfy({ (0...255).contains($0) }) else { return nil }
        return p.map { UInt8($0) }
    }

    /// RadioDetails.validMac: a unicast, non-placeholder MAC address.
    static func validMac(_ value: String?) -> Bool {
        guard let value, value.range(of: "^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$", options: .regularExpression) != nil else { return false }
        let v = value.lowercased()
        if ["00:00:00:00:00:00", "02:00:00:00:00:00", "ff:ff:ff:ff:ff:ff"].contains(v) { return false }
        return (Int(v.prefix(2), radix: 16) ?? 1) & 1 == 0
    }

    /// iOS may report a BSSID without leading zeros ("a:b:c:d:e:f"); pad every octet to two digits.
    static func normalizeMac(_ value: String?) -> String {
        guard let value else { return "" }
        let parts = value.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count == 6, parts.allSatisfy({ (1...2).contains($0.count) && Int($0, radix: 16) != nil }) else { return "" }
        return parts.map { $0.count == 1 ? "0" + $0 : String($0) }.joined(separator: ":").lowercased()
    }
}
