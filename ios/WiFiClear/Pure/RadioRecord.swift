import Foundation

/// Converts the dictionaries iOS's MobileWiFi framework returns for a network (Apple80211 scan-record keys) into the
/// fields the page already reads from the Android bridge (ScanResult / WifiInfo meaning: dBm, MHz, Mbps).
enum RadioRecord {
    // Apple80211 channel flags.
    static let flag20 = 0x2, flag40 = 0x4, flag2GHz = 0x8, flag5GHz = 0x10, flagExtAbove = 0x200, flag80 = 0x400, flag160 = 0x800, flag6GHz = 0x2000

    static func int(_ value: Any?) -> Int? {
        if let n = value as? NSNumber { return n.intValue }
        if let s = value as? String { return Int(s) }
        return nil
    }

    static func band(channel: Int, flags: Int) -> String? {
        if flags & flag6GHz != 0 { return "6" }
        if flags & flag5GHz != 0 { return "5" }
        if flags & flag2GHz != 0 { return "2.4" }
        if (1...14).contains(channel) { return "2.4" }
        if (32...177).contains(channel) { return "5" }
        return nil
    }

    static func frequency(channel: Int, band: String) -> Int {
        switch band {
        case "2.4": return channel == 14 ? 2484 : 2407 + 5 * channel
        case "6": return channel == 2 ? 5935 : 5950 + 5 * channel
        default: return 5000 + 5 * channel
        }
    }

    static func width(flags: Int) -> Int {
        if flags & flag160 != 0 { return 160 }
        if flags & flag80 != 0 { return 80 }
        if flags & flag40 != 0 { return 40 }
        return 20
    }

    /// Centre channel of a 40/80/160 MHz block, or nil when it cannot be placed.
    static func centerChannel(channel: Int, band: String, width: Int, flags: Int) -> Int? {
        switch (band, width) {
        case ("2.4", 40): return flags & flagExtAbove != 0 ? channel + 2 : channel - 2
        case ("6", 40): return channel - (channel - 1) % 8 + 2
        case ("6", 80): return channel - (channel - 1) % 16 + 6
        case ("6", 160): return channel - (channel - 1) % 32 + 14
        case ("5", 40): return flags & flagExtAbove != 0 ? channel + 2 : channel - 2
        case ("5", 80):
            for start in [36, 52, 100, 116, 132, 149, 165] where (start...(start + 12)).contains(channel) { return start + 6 }
            return nil
        case ("5", 160):
            for start in [36, 100, 149] where (start...(start + 28)).contains(channel) { return start + 14 }
            return nil
        default: return nil
        }
    }

    /// A capabilities string the page's security() reads ("[RSN-PSK][RSN-SAE]", "[WEP]", "" for open).
    static func capabilities(_ r: [String: Any]) -> String {
        var out = ""
        func suites(_ ie: Any?, _ key: String) -> [Int]? {
            guard let d = ie as? [String: Any] else { return nil }
            return (d[key] as? [Any])?.compactMap { int($0) } ?? []
        }
        let names = [1: "EAP", 2: "PSK", 8: "SAE", 18: "OWE", 3: "EAP", 6: "PSK", 5: "EAP", 12: "EAP", 24: "SAE", 25: "SAE"]
        if let akm = suites(r["RSN_IE"], "IE_KEY_RSN_AUTHSELS") {
            let list = akm.compactMap { names[$0] }
            out += list.isEmpty ? "[RSN]" : Array(Set(list)).sorted().map { "[RSN-\($0)]" }.joined()
        }
        if let akm = suites(r["WPA_IE"], "IE_KEY_WPA_AUTHSELS") {
            let list = akm.compactMap { names[$0] }
            out += list.isEmpty ? "[WPA]" : Array(Set(list)).sorted().map { "[WPA-\($0)]" }.joined()
        }
        if out.isEmpty, (r["WEP"] as? NSNumber)?.boolValue == true { out = "[WEP]" }
        return out
    }

    /// One scan record as a page network row. Returns nil without a usable BSSID.
    static func network(_ r: [String: Any]) -> [String: Any]? {
        let bssid = ProbeConfig.normalizeMac(r["BSSID"] as? String)
        guard !bssid.isEmpty else { return nil }
        var out: [String: Any] = ["ssid": (r["SSID_STR"] as? String) ?? "", "bssid": bssid, "capabilities": capabilities(r),
                                  "standard": 0, "source": "mobilewifi", "iesStatus": "missing"]
        if let rssi = int(r["RSSI"]), (-110...(-10)).contains(rssi) { out["rssi"] = rssi } else { out["rssi"] = -127 }
        let channel = int(r["CHANNEL"]) ?? 0, flags = int(r["CHANNEL_FLAGS"]) ?? 0
        if channel > 0, let b = band(channel: channel, flags: flags) {
            out["frequency"] = frequency(channel: channel, band: b)
            let w = width(flags: flags)
            out["width"] = w
            if w > 20, let c = centerChannel(channel: channel, band: b, width: w, flags: flags) {
                out["center0"] = frequency(channel: c, band: b)
            } else { out["center0"] = 0; if w > 20 { out["width"] = 20 } }
            out["center1"] = 0
        }
        // AGE is in milliseconds in the records seen so far; a missing value counts as just scanned.
        out["ageMs"] = max(0, int(r["AGE"]) ?? 0)
        return out
    }

    /// Link rate in Mbps from the current-network record, trying the keys iOS has used.
    static func rate(_ r: [String: Any]) -> Int? {
        for key in ["RATE", "TX_RATE", "PHY_RATE", "LINK_SPEED"] {
            if let v = int(r[key]), v > 0, v < 100000 { return v }
        }
        return nil
    }
}

/// Reads the entitlements out of an embedded.mobileprovision file (a CMS envelope around an XML property list).
enum Provision {
    struct Profile { let entitlements: [String: Any]; let name: String?; let expires: Date?; let platform: [String] }

    static func parse(_ data: Data) -> Profile? {
        guard let start = data.range(of: Data("<?xml".utf8)), let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex) else { return nil }
        let xml = data.subdata(in: start.lowerBound..<end.upperBound)
        guard let plist = try? PropertyListSerialization.propertyList(from: xml, options: [], format: nil) as? [String: Any] else { return nil }
        return Profile(entitlements: plist["Entitlements"] as? [String: Any] ?? [:], name: plist["Name"] as? String,
                       expires: plist["ExpirationDate"] as? Date, platform: plist["Platform"] as? [String] ?? [])
    }

    /// A value for the self-check list. Identifiers (team, application, keychain groups) are summarised, not printed.
    static func describe(_ value: Any) -> String {
        if let b = value as? Bool { return b ? "true" : "false" }
        if let n = value as? NSNumber { return CFGetTypeID(n) == CFBooleanGetTypeID() ? (n.boolValue ? "true" : "false") : n.stringValue }
        if let a = value as? [Any] {
            if a.allSatisfy({ ($0 as? String).map { !$0.contains(".") || $0.hasPrefix("com.apple.") } ?? false }), a.count <= 16 { return "[" + a.compactMap { $0 as? String }.joined(separator: ", ") + "]" }
            return "[\(a.count)]"
        }
        if value is String { return "(text)" }
        if let d = value as? [String: Any] { return "{\(d.count)}" }
        return "(set)"
    }
}
