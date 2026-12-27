import Foundation
import SystemConfiguration

struct LinkFacts {
    var name: String?
    var ip: String?
    var prefix: Int?
    var gateway: String?
    var dns: [String] = []
}

enum InterfaceInfo {
    static func facts(interface name: String) -> LinkFacts {
        var facts = LinkFacts(name: name)
        guard let store = SCDynamicStoreCreate(nil, "WiFiClear" as CFString, nil, nil) else { return facts }
        let pattern = "State:/Network/Service/.*/IPv4" as CFString
        let keys = SCDynamicStoreCopyKeyList(store, pattern) as? [String] ?? []
        for key in keys {
            guard let dict = SCDynamicStoreCopyValue(store, key as CFString) as? [String: Any] else { continue }
            guard (dict["InterfaceName"] as? String) == name else { continue }
            let addresses = (dict["Addresses"] as? [String]) ?? []
            let masks = (dict["SubnetMasks"] as? [String]) ?? []
            if let ip = addresses.first(where: { IPv4.parse($0) != nil && !IPv4.isLinkLocal($0) }) ?? addresses.first(where: { IPv4.parse($0) != nil }) {
                facts.ip = ip
                if let index = addresses.firstIndex(of: ip), index < masks.count {
                    facts.prefix = IPv4.prefixLength(masks[index])
                }
            }
            if let router = dict["Router"] as? String, IPv4.parse(router) != nil {
                facts.gateway = router
            }
            let dnsKey = key.replacingOccurrences(of: "/IPv4", with: "/DNS")
            if let dns = SCDynamicStoreCopyValue(store, dnsKey as CFString) as? [String: Any],
               let servers = dns["ServerAddresses"] as? [String] {
                facts.dns = servers
            }
            if facts.ip != nil { break }
        }
        return facts
    }
}

enum IPv4 {
    static func parse(_ text: String) -> [UInt8]? {
        let parts = text.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 4 else { return nil }
        var bytes: [UInt8] = []
        for part in parts {
            guard let value = Int(part), (0...255).contains(value), String(value) == part else { return nil }
            bytes.append(UInt8(value))
        }
        return bytes
    }

    static func isLinkLocal(_ text: String) -> Bool {
        guard let bytes = parse(text) else { return false }
        return bytes[0] == 169 && bytes[1] == 254
    }

    static func prefixLength(_ mask: String) -> Int? {
        guard let bytes = parse(mask) else { return nil }
        var bits = 0
        var seenZero = false
        for byte in bytes {
            for shift in stride(from: 7, through: 0, by: -1) {
                let on = (byte >> shift) & 1 == 1
                if on {
                    if seenZero { return nil }
                    bits += 1
                } else {
                    seenZero = true
                }
            }
        }
        return bits
    }

    static func hosts(ip: String, prefix: Int) -> [String]? {
        guard (24...30).contains(prefix), let raw = parse(ip) else { return nil }
        var value: UInt32 = 0
        for byte in raw { value = (value << 8) | UInt32(byte) }
        let size = UInt32(1) << UInt32(32 - prefix)
        let network = value / size * size
        let start = network &+ 1
        let end = network &+ size &- 2
        guard end >= start else { return [] }
        var out: [String] = []
        var cursor = start
        while cursor <= end {
            out.append("\((cursor >> 24) & 255).\((cursor >> 16) & 255).\((cursor >> 8) & 255).\(cursor & 255)")
            if cursor == UInt32.max { break }
            cursor &+= 1
        }
        return out
    }

    static func dot(_ bytes: [UInt8]) -> String {
        bytes.map(String.init).joined(separator: ".")
    }
}
