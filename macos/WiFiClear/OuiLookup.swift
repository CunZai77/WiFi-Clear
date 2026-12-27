import Foundation

/// Same rules as OuiTable.java: longest prefix first (36-bit, then 28-bit, then 24-bit).
final class OuiLookup {
    struct Match {
        var name: String
        var prefix: String
        var registry: String
    }

    private var names: [String: String] = [:]

    static func load(from url: URL?) -> OuiLookup {
        let table = OuiLookup()
        guard let url, let text = try? String(contentsOf: url, encoding: .utf8) else { return table }
        for lineSub in text.split(whereSeparator: \.isNewline) {
            let line = String(lineSub)
            if line.isEmpty || line.first == "#" { continue }
            guard let tab = line.lastIndex(of: "\t") else { continue }
            let name = String(line[..<tab])
            let rest = line[line.index(after: tab)...]
            for prefix in rest.split(separator: " ") where !prefix.isEmpty {
                table.names[prefix.uppercased()] = name
            }
        }
        return table
    }

    func lookup(_ mac: String) -> Match? {
        guard let hex = Self.hex(mac) else { return nil }
        for length in [9, 7, 6] where hex.count >= length {
            let prefix = String(hex.prefix(length))
            if let name = names[prefix] {
                let registry = length == 6 ? "MA-L" : length == 7 ? "MA-M" : "MA-S"
                return Match(name: name, prefix: prefix, registry: registry)
            }
        }
        return nil
    }

    static func hex(_ mac: String) -> String? {
        let cleaned = mac.replacingOccurrences(of: ":", with: "").replacingOccurrences(of: "-", with: "").replacingOccurrences(of: ".", with: "").uppercased()
        guard cleaned.count == 12, cleaned.allSatisfy({ $0.isHexDigit }) else { return nil }
        return cleaned
    }

    static func multicast(_ hex: String) -> Bool {
        guard let byte = Int(hex.prefix(2), radix: 16) else { return false }
        return byte & 1 != 0
    }

    static func locallyAdministered(_ hex: String) -> Bool {
        guard let byte = Int(hex.prefix(2), radix: 16) else { return false }
        return byte & 2 != 0
    }

    func identity(_ mac: String) -> [String: Any] {
        guard let hex = Self.hex(mac), hex != "020000000000" else { return [:] }
        let colon = stride(from: 0, to: 12, by: 2).map { index -> String in
            let start = hex.index(hex.startIndex, offsetBy: index)
            let end = hex.index(start, offsetBy: 2)
            return String(hex[start..<end])
        }.joined(separator: ":")
        var out: [String: Any] = ["mac": colon.lowercased(), "oui": String(colon.prefix(8)).replacingOccurrences(of: ":", with: "-")]
        if Self.multicast(hex) {
            out["addressKind"] = "multicast"
            return out
        }
        if Self.locallyAdministered(hex) {
            out["addressKind"] = "local"
            return out
        }
        out["addressKind"] = "global"
        if let match = lookup(hex) {
            out["manufacturer"] = match.name
            out["registry"] = match.registry
            out["registryPrefix"] = match.prefix
        }
        return out
    }
}
