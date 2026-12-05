import CoreLocation
import Foundation
import NetworkExtension
import UIKit

/// The "permissions and data sources" self-check: what the signed app actually received, and what each data
/// source returns on this phone. It reports system answers as they are; nothing here is estimated.
enum SelfCheck {
    static let keys = ["com.apple.developer.networking.wifi-info", "com.apple.developer.networking.HotspotHelper",
                       "com.apple.developer.networking.multicast", "com.apple.wifi.manager-access"]

    /// Entitlement values of the running process, read with SecTaskCopyValueForEntitlement (looked up at run time).
    static func granted(_ key: String) -> (known: Bool, value: Any?) {
        typealias Create = @convention(c) (CFAllocator?) -> UnsafeMutableRawPointer?
        typealias Copy = @convention(c) (UnsafeMutableRawPointer, CFString, UnsafeMutableRawPointer?) -> Unmanaged<AnyObject>?
        guard let handle = dlopen("/System/Library/Frameworks/Security.framework/Security", RTLD_LAZY),
              let c = dlsym(handle, "SecTaskCreateFromSelf"), let v = dlsym(handle, "SecTaskCopyValueForEntitlement") else { return (false, nil) }
        let create = unsafeBitCast(c, to: Create.self), copy = unsafeBitCast(v, to: Copy.self)
        guard let task = create(kCFAllocatorDefault) else { return (false, nil) }
        defer { Unmanaged<AnyObject>.fromOpaque(task).release() }
        return (true, copy(task, key as CFString, nil)?.takeRetainedValue())
    }

    static func truthy(_ value: Any?) -> Bool {
        guard let value else { return false }
        if let n = value as? NSNumber { return n.boolValue }
        if let a = value as? [Any] { return !a.isEmpty }
        if let s = value as? String { return !s.isEmpty }
        return true
    }

    static func locationText(_ state: WifiState) -> String {
        let status: String
        switch state.authorization {
        case .notDetermined: status = "not asked"
        case .denied: status = "denied"
        case .restricted: status = "restricted"
        case .authorizedWhenInUse: status = "when in use"
        case .authorizedAlways: status = "always"
        @unknown default: status = "unknown"
        }
        return "location permission: " + status + (state.permission ? ", precise" : "")
    }

    static func run(state: WifiState, completion: @escaping (JSON) -> Void) {
        var out: JSON = ["time": Clock.wallMs, "system": "iOS " + UIDevice.current.systemVersion]
        #if targetEnvironment(simulator)
        out["simulator"] = true
        #else
        out["simulator"] = false
        #endif

        // Provisioning profile shipped in the bundle by the signing tool.
        var profileEntitlements: [String: Any]?
        if let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision") {
            if let data = try? Data(contentsOf: url), let p = Provision.parse(data) {
                profileEntitlements = p.entitlements
                var profile: JSON = ["found": true, "entitlements": p.entitlements.keys.sorted().map { ["key": $0, "value": Provision.describe(p.entitlements[$0]!)] }]
                if let e = p.expires { profile["expires"] = ISO8601DateFormatter().string(from: e) }
                out["profile"] = profile
            } else { out["profile"] = ["found": true, "error": "embedded.mobileprovision could not be read"] }
        } else { out["profile"] = ["found": false] }

        var rows: [JSON] = []
        var secTask = false
        for key in keys {
            var row: JSON = ["key": key]
            if let p = profileEntitlements { row["profile"] = truthy(p[key]) }
            let g = granted(key)
            if g.known { secTask = true; row["granted"] = truthy(g.value) }
            rows.append(row)
        }
        out["keys"] = rows
        out["grantedReadable"] = secTask

        let probe = state.radioProbe
        let radio = state.radio
        out["radio"] = ["source": radio.id, "notes": probe?.summary ?? "not probed yet", "symbols": probe?.symbols ?? [:], "currentKeys": probe?.currentKeys ?? []]

        let group = DispatchGroup()
        var identity: JSON = ["id": "identity"]
        group.enter()
        NEHotspotNetwork.fetchCurrent { network in
            if let network, !network.ssid.isEmpty {
                identity["available"] = true
                identity["detail"] = "NEHotspotNetwork.fetchCurrent: " + locationText(state)
                identity["ssid"] = network.ssid
                identity["bssid"] = ProbeConfig.normalizeMac(network.bssid)
            } else {
                identity["available"] = false
                identity["detail"] = "NEHotspotNetwork.fetchCurrent returned " + (network == nil ? "nil" : "an empty name") + "; " + locationText(state) +
                    (state.wifiConnected ? "" : "; Wi-Fi not connected")
            }
            group.leave()
        }
        var reading: RadioReading?
        var multicast: JSON = ["id": "multicast"]
        group.enter()
        DispatchQueue.global(qos: .userInitiated).async {
            reading = radio.current()
            let run = Run()
            var buffer = [CChar](repeating: 0, count: 64 * 1024)
            let n = wf_ssdp_search(1500, &buffer, buffer.count, run.flag)
            if n >= 0 {
                multicast["available"] = true
                multicast["detail"] = "SSDP M-SEARCH sent to 239.255.255.250:1900; replies: \(n)"
            } else {
                multicast["available"] = false
                multicast["detail"] = "SSDP M-SEARCH refused: \(errnoText(-n)) (errno \(-n))" + (-n == EHOSTUNREACH || -n == EPERM ? "; usually the multicast entitlement is missing" : "")
            }
            group.leave()
        }
        group.notify(queue: .main) {
            let why = radio.unavailableReason ?? probe?.summary ?? ""
            let scanOk = radio.capabilities.scan
            var sources: [JSON] = [identity]
            sources.append(["id": "scan", "available": scanOk,
                            "detail": scanOk ? "MobileWiFi scan: \(radio.networks.count) networks in the last result" : (probe?.scanCount.map { "MobileWiFi scan returned \($0) networks" } ?? why)])
            let r = reading ?? probe?.currentReading
            sources.append(["id": "rssi", "available": r?.rssi != nil, "detail": r?.rssi.map { "\(radio.id): \($0) dBm" } ?? why])
            sources.append(["id": "channel", "available": r?.frequency != nil, "detail": r?.frequency.map { "\(radio.id): \($0) MHz" + (r?.width.map { ", \($0) MHz wide" } ?? "") } ?? why])
            sources.append(["id": "rate", "available": r?.linkSpeed != nil, "detail": r?.linkSpeed.map { "\(radio.id): \($0) Mbps" } ?? (r != nil ? "record has no rate key (keys: " + (r?.keys.joined(separator: ", ") ?? "") + ")" : why)])
            sources.append(multicast)
            out["sources"] = sources
            completion(out)
        }
    }
}
