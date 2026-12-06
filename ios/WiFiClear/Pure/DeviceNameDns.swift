import Foundation

/// DNS PTR requests and matching replies for local device names (port of DeviceNameDns.java).
enum DeviceNameDns {
    private static let ptr = 12, inClass = 1

    static func reverseName(_ a: [UInt8]) -> String { "\(a[3]).\(a[2]).\(a[1]).\(a[0]).in-addr.arpa" }

    static func request(_ name: String, id: Int) -> [UInt8] {
        var out: [UInt8] = [UInt8((id >> 8) & 255), UInt8(id & 255), 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]
        for label in name.split(separator: ".") {
            let bytes = Array(label.utf8)
            out.append(UInt8(bytes.count))
            out.append(contentsOf: bytes)
        }
        out += [0, 0, UInt8(ptr), 0, UInt8(inClass)]
        return out
    }

    private static func u16(_ p: [UInt8], _ at: Int) -> Int { (Int(p[at]) << 8) | Int(p[at + 1]) }

    static func response(_ packet: [UInt8], length: Int, query: String, id: Int) -> String {
        guard length >= 12, length <= packet.count else { return "" }
        guard u16(packet, 0) == id, (u16(packet, 2) & 0xfa0f) == 0x8000, u16(packet, 4) == 1 else { return "" }
        var pos = 12
        guard let question = name(packet, limit: length, pos: &pos), query.caseInsensitiveCompare(question) == .orderedSame,
              pos + 4 <= length, u16(packet, pos) == ptr, u16(packet, pos + 2) == inClass else { return "" }
        pos += 4
        let count = u16(packet, 6)
        for _ in 0..<count {
            guard let owner = name(packet, limit: length, pos: &pos) else { return "" }
            let start = pos
            guard start + 10 <= length else { return "" }
            let end = start + 10 + u16(packet, start + 8)
            guard end <= length else { return "" }
            pos = start + 10
            if query.caseInsensitiveCompare(owner) == .orderedSame, u16(packet, start) == ptr, u16(packet, start + 2) == inClass {
                if let target = name(packet, limit: end, pos: &pos), !target.isEmpty, pos == end { return target }
            }
            pos = end
        }
        return ""
    }

    private static func name(_ packet: [UInt8], limit: Int, pos: inout Int) -> String? {
        var out = ""
        var cursor = pos
        var jumped = false
        var steps = 0
        while steps < 128, cursor < limit {
            steps += 1
            let offset = cursor
            let size = Int(packet[cursor]); cursor += 1
            if size == 0 {
                if !jumped { pos = cursor }
                return out
            }
            if size & 0xc0 == 0xc0 {
                if cursor >= limit { break }
                let target = ((size & 0x3f) << 8) | Int(packet[cursor]); cursor += 1
                if target < 12 || target >= offset { break }
                if !jumped { pos = cursor }
                cursor = target
                jumped = true
                continue
            }
            if size > 63 || cursor + size > limit || out.count + size + 1 > 254 { break }
            if !out.isEmpty { out.append(".") }
            for _ in 0..<size {
                let c = packet[cursor]; cursor += 1
                let ok = (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c == 45 || c == 95
                if !ok { return nil }
                out.append(Character(UnicodeScalar(c)))
            }
        }
        return nil
    }
}

/// The offline IEEE manufacturer table (assets/oui.tsv), port of OuiTable.java.
final class OuiTable {
    struct Match { let name: String, prefix: String, registry: String }
    private var names: [String: String] = [:]

    static func read(_ text: String) -> OuiTable {
        let t = OuiTable()
        t.names.reserveCapacity(65536)
        text.enumerateLines { line, _ in
            guard !line.isEmpty, !line.hasPrefix("#"), let tab = line.lastIndex(of: "\t"), tab != line.startIndex else { return }
            let name = String(line[..<tab])
            for prefix in line[line.index(after: tab)...].split(separator: " ") where !prefix.isEmpty { t.names[String(prefix)] = name }
        }
        return t
    }

    var count: Int { names.count }

    static func hex(_ mac: String?) -> String? {
        guard let mac else { return nil }
        let h = mac.replacingOccurrences(of: ":", with: "").replacingOccurrences(of: "-", with: "").replacingOccurrences(of: ".", with: "").uppercased()
        return h.range(of: "^[0-9A-F]{12}$", options: .regularExpression) != nil ? h : nil
    }

    func lookup(_ mac: String) -> Match? {
        guard let h = OuiTable.hex(mac) else { return nil }
        for len in [9, 7, 6] {
            let p = String(h.prefix(len))
            if let name = names[p] { return Match(name: name, prefix: p, registry: len == 6 ? "MA-L" : len == 7 ? "MA-M" : "MA-S") }
        }
        return nil
    }

    static func locallyAdministered(_ hex: String) -> Bool { (Int(hex.prefix(2), radix: 16) ?? 0) & 2 != 0 }
    static func multicast(_ hex: String) -> Bool { (Int(hex.prefix(2), radix: 16) ?? 0) & 1 != 0 }

    /// RadioDetails.identity: the OUI fields the page words itself.
    func identity(into out: inout [String: Any], bssid: String) {
        guard ProbeConfig.validMac(bssid) else { return }
        let h = bssid.replacingOccurrences(of: ":", with: "").uppercased()
        guard h.count == 12, h != "020000000000" else { return }
        out["oui"] = String(bssid.prefix(8)).replacingOccurrences(of: ":", with: "-").uppercased()
        if OuiTable.multicast(h) { out["addressKind"] = "multicast"; return }
        if OuiTable.locallyAdministered(h) { out["addressKind"] = "local"; return }
        out["addressKind"] = "global"
        if let m = lookup(h) { out["manufacturer"] = m.name; out["registry"] = m.registry; out["registryPrefix"] = m.prefix }
    }
}
