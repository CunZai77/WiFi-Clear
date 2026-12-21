import CoreWLAN
import Foundation

struct ScanCache {
    var at: Date
    var networks: [[String: Any]]
    var wideWidthOmitted: Bool
    var informationElementsMissing: Bool
}

/// Readings taken from CoreWLAN. Missing numbers stay missing.
enum WifiRadio {
    static func interface() -> CWInterface? {
        let client = CWWiFiClient.shared()
        let all = client.interfaces() ?? []
        if let live = all.first(where: { $0.powerOn() && ($0.ssid() != nil || $0.serviceActive()) }) {
            return live
        }
        return client.interface() ?? all.first
    }

    static func scan(interface iface: CWInterface, vendors: OuiLookup) throws -> ScanCache {
        let found = try iface.scanForNetworks(withSSID: nil, includeHidden: true)
        var networks: [[String: Any]] = []
        var wideOmitted = false
        var sawBlob = false
        var missingBlob = false
        for network in found {
            guard let bssid = network.bssid, !bssid.isEmpty else { continue }
            var item: [String: Any] = ["bssid": bssid.lowercased()]
            if let ssid = network.ssid, !ssid.isEmpty {
                item["ssid"] = ssid
            } else {
                item["ssid"] = ""
            }
            let rssi = network.rssiValue
            if (-110...(-10)).contains(rssi) { item["rssi"] = rssi }
            let ies = elements(network.informationElementData)
            if network.informationElementData == nil {
                missingBlob = true
                item["iesStatus"] = "missing"
            } else {
                sawBlob = true
                if ies.isEmpty {
                    item["iesStatus"] = "missing"
                } else {
                    item["ies"] = ies
                    item["iesStatus"] = "available"
                }
            }
            if let standard = advertisedStandard(ies) ?? phyStandard(network) {
                item["standard"] = standard
            }
            if let channel = network.wlanChannel, let mhz = primaryMHz(channel) {
                item["frequency"] = mhz
                if widthMHz(channel) == 20 {
                    item["width"] = 20
                    item["center0"] = mhz
                } else if widthMHz(channel) != nil && ies.isEmpty {
                    wideOmitted = true
                }
            }
            if let capabilities = capabilities(network) {
                item["capabilities"] = capabilities
            }
            for (key, value) in vendors.identity(bssid) where key != "mac" {
                item[key] = value
            }
            networks.append(item)
        }
        networks.sort { lhs, rhs in
            (lhs["rssi"] as? Int ?? -999) > (rhs["rssi"] as? Int ?? -999)
        }
        return ScanCache(at: Date(), networks: networks, wideWidthOmitted: wideOmitted, informationElementsMissing: missingBlob && !sawBlob)
    }

    static func snapshot(interface iface: CWInterface?, link: LinkFacts, locationGranted: Bool, locationServicesOn: Bool, pathSatisfied: Bool?, cache: ScanCache?, scanning: Bool, scanError: String?, vendors: OuiLookup) -> [String: Any] {
        var gaps: [String] = []
        let power = iface?.powerOn() ?? false
        var root: [String: Any] = [
            "platform": "macos",
            "permission": locationGranted,
            "locationEnabled": locationServicesOn,
            "wifiEnabled": power && iface != nil,
            "sampleTime": Int(Date().timeIntervalSince1970 * 1000),
            "message": ""
        ]
        var scanState = "idle"
        if scanning { scanState = "scanning" }
        if let scanError, !scanError.isEmpty {
            scanState = "failed"
            root["message"] = scanError
        }
        root["scanState"] = scanState

        let canReadRadio = locationGranted && locationServicesOn && power && iface != nil
        var networks: [[String: Any]] = []
        if canReadRadio, let cache {
            let age = max(0, Int(Date().timeIntervalSince(cache.at) * 1000))
            networks = cache.networks.map { item in
                var copy = item
                copy["ageMs"] = age
                return copy
            }
            if cache.wideWidthOmitted { gaps.append("信道宽度") }
            if cache.informationElementsMissing && !networks.isEmpty { gaps.append("信标信息元素") }
            if networks.contains(where: { $0["rssi"] == nil }) { gaps.append("部分热点的信号") }
            if networks.contains(where: { $0["frequency"] == nil }) { gaps.append("部分热点的信道") }
        }
        root["networks"] = networks

        var connection: [String: Any] = ["connected": false, "validated": false]
        if canReadRadio, let iface {
            let ssid = iface.ssid() ?? ""
            let bssid = iface.bssid() ?? ""
            let validBssid = OuiLookup.hex(bssid) != nil && bssid.caseInsensitiveCompare("00:00:00:00:00:00") != .orderedSame && bssid.caseInsensitiveCompare("02:00:00:00:00:00") != .orderedSame
            let hasAddress = link.ip != nil && !(link.ip.map(IPv4.isLinkLocal) ?? true)
            let connected = !ssid.isEmpty || validBssid || hasAddress
            connection["connected"] = connected
            if connected {
                if !ssid.isEmpty { connection["ssid"] = ssid }
                if validBssid { connection["bssid"] = bssid.lowercased() }
                let rssi = iface.rssiValue()
                if (-110...(-10)).contains(rssi) {
                    connection["rssi"] = rssi
                } else {
                    gaps.append("当前信号")
                }
                if let channel = iface.wlanChannel(), let mhz = primaryMHz(channel) {
                    connection["frequency"] = mhz
                    if widthMHz(channel) == 20 {
                        connection["width"] = 20
                        connection["center0"] = mhz
                    }
                } else {
                    gaps.append("当前信道")
                }
                let rate = iface.transmitRate()
                if rate.isFinite && rate >= 1 { connection["linkSpeed"] = Int(rate.rounded()) }
                if let standard = phyModeStandard(iface.activePHYMode()) {
                    connection["standard"] = standard
                }
                if let text = securityText(iface.security()) {
                    connection["capabilities"] = text
                } else if validBssid, let match = networks.first(where: { ($0["bssid"] as? String)?.caseInsensitiveCompare(bssid) == .orderedSame }), let caps = match["capabilities"] {
                    connection["capabilities"] = caps
                } else {
                    gaps.append("安全类型")
                }
                if let ip = link.ip { connection["ip"] = ip }
                if let gateway = link.gateway { connection["gateway"] = gateway }
                connection["dns"] = link.dns
                if let pathSatisfied { connection["validated"] = pathSatisfied }
                if validBssid, let match = networks.first(where: { ($0["bssid"] as? String)?.caseInsensitiveCompare(bssid) == .orderedSame }) {
                    for key in ["ies", "iesStatus", "oui", "addressKind", "manufacturer", "registry", "registryPrefix"] {
                        if let value = match[key] { connection[key] = value }
                    }
                    if connection["standard"] == nil, let standard = match["standard"] { connection["standard"] = standard }
                } else if validBssid {
                    for (key, value) in vendors.identity(bssid) where key != "mac" { connection[key] = value }
                }
            }
        } else if iface == nil || !power {
            gaps.append(contentsOf: ["附近 Wi-Fi 扫描", "信号", "信道"])
        } else {
            gaps.append(contentsOf: ["附近 Wi-Fi 扫描", "信号", "信道"])
            root["networks"] = []
        }
        if networks.isEmpty && canReadRadio && !scanning && scanError == nil {
            // An allowed scan that returned nothing is an empty list, not a missing API.
        } else if !canReadRadio {
            root["networks"] = []
        }
        root["connection"] = connection
        var seen = Set<String>()
        root["gaps"] = gaps.filter { seen.insert($0).inserted }
        return root
    }

    static func primaryMHz(_ channel: CWChannel) -> Int? {
        let number = channel.channelNumber
        guard number > 0 else { return nil }
        if channel.channelBand == .band2GHz {
            if number == 14 { return 2484 }
            if (1...13).contains(number) { return 2407 + 5 * number }
            return nil
        }
        if channel.channelBand == .band5GHz {
            return 5000 + 5 * number
        }
        // CWChannelBand's documented cases are 2.4 and 5 GHz. Other bands are not mapped.
        return nil
    }

    private static func widthMHz(_ channel: CWChannel) -> Int? {
        let width = channel.channelWidth
        if width == .width20MHz { return 20 }
        if width == .width40MHz { return 40 }
        if width == .width80MHz { return 80 }
        if width == .width160MHz { return 160 }
        return nil
    }

    private static func phyModeStandard(_ mode: CWPHYMode) -> Int? {
        if mode == .mode11ac { return 5 }
        if mode == .mode11n { return 4 }
        if mode == .mode11a || mode == .mode11b || mode == .mode11g { return 1 }
        return nil
    }

    private static func phyStandard(_ network: CWNetwork) -> Int? {
        if network.supportsPHYMode(.mode11ac) { return 5 }
        if network.supportsPHYMode(.mode11n) { return 4 }
        if network.supportsPHYMode(.mode11a) || network.supportsPHYMode(.mode11g) || network.supportsPHYMode(.mode11b) { return 1 }
        return nil
    }

    private static func advertisedStandard(_ ies: [[String: Any]]) -> Int? {
        var best: Int?
        func bump(_ value: Int) { if best == nil || value > best! { best = value } }
        for element in ies {
            let id = element["id"] as? Int ?? -1
            let ext = element["ext"] as? Int ?? 0
            if id == 255 && (ext == 106 || ext == 108) { bump(8) }
            else if id == 255 && (ext == 35 || ext == 36) { bump(6) }
            else if id == 192 || id == 191 { bump(5) }
            else if id == 45 || id == 61 { bump(4) }
        }
        return best
    }

    private static func capabilities(_ network: CWNetwork) -> String? {
        let sae = network.supportsSecurity(.wpa3Personal) || network.supportsSecurity(.wpa3Transition)
        let psk = network.supportsSecurity(.wpa2Personal) || network.supportsSecurity(.personal) || network.supportsSecurity(.wpaPersonal) || network.supportsSecurity(.wpaPersonalMixed) || network.supportsSecurity(.wpa3Transition)
        let eap = network.supportsSecurity(.wpa3Enterprise) || network.supportsSecurity(.wpa2Enterprise) || network.supportsSecurity(.enterprise) || network.supportsSecurity(.wpaEnterprise) || network.supportsSecurity(.wpaEnterpriseMixed)
        if sae && psk { return "[RSN-SAE-CCMP][RSN-PSK-CCMP][ESS]" }
        if sae { return "[RSN-SAE-CCMP][ESS]" }
        if network.supportsSecurity(.owe) || network.supportsSecurity(.oweTransition) { return "[RSN-OWE-CCMP][ESS]" }
        if eap { return "[RSN-EAP-CCMP][ESS]" }
        if network.supportsSecurity(.wpa2Personal) || network.supportsSecurity(.personal) { return "[RSN-PSK-CCMP][ESS]" }
        if network.supportsSecurity(.wpaPersonal) || network.supportsSecurity(.wpaPersonalMixed) { return "[WPA-PSK-CCMP][ESS]" }
        if network.supportsSecurity(.wep) { return "[WEP][ESS]" }
        if network.supportsSecurity(CWSecurity.none) { return "[ESS]" }
        return nil
    }

    private static func securityText(_ security: CWSecurity) -> String? {
        switch security {
        case CWSecurity.none: return "[ESS]"
        case .wep: return "[WEP][ESS]"
        case .wpaPersonal, .wpaPersonalMixed: return "[WPA-PSK-CCMP][ESS]"
        case .wpa2Personal, .personal: return "[RSN-PSK-CCMP][ESS]"
        case .wpaEnterprise, .wpaEnterpriseMixed, .wpa2Enterprise, .enterprise, .wpa3Enterprise: return "[RSN-EAP-CCMP][ESS]"
        case .wpa3Personal: return "[RSN-SAE-CCMP][ESS]"
        case .wpa3Transition: return "[RSN-SAE-CCMP][RSN-PSK-CCMP][ESS]"
        case .owe, .oweTransition: return "[RSN-OWE-CCMP][ESS]"
        default: return nil
        }
    }

    /// Beacon information elements the page already knows how to read. Payload hex excludes the id, length and extension id.
    static func elements(_ data: Data?) -> [[String: Any]] {
        guard let data, !data.isEmpty else { return [] }
        let allowed: Set<Int> = [1, 50, 45, 61, 191, 192, 195, 54, 70, 127, 48, 35]
        let allowedExt: Set<Int> = [35, 36, 106, 107, 108]
        var out: [[String: Any]] = []
        var index = 0
        let bytes = [UInt8](data)
        while index + 2 <= bytes.count {
            let id = Int(bytes[index])
            let length = Int(bytes[index + 1])
            let start = index + 2
            guard start + length <= bytes.count else { break }
            let payload = bytes[start..<(start + length)]
            if id == 255 {
                if let ext = payload.first, allowedExt.contains(Int(ext)) {
                    let body = payload.dropFirst()
                    out.append(["id": 255, "ext": Int(ext), "hex": hex(body)])
                }
            } else if allowed.contains(id) {
                out.append(["id": id, "ext": 0, "hex": hex(payload)])
            }
            index = start + length
        }
        return out
    }

    private static func hex(_ bytes: ArraySlice<UInt8>) -> String {
        bytes.map { String(format: "%02x", $0) }.joined()
    }
}
