import CoreLocation
import Foundation
import NetworkExtension
import UIKit

/// The "permissions and data sources" self-check: what the signed app actually received, and what each data
/// source returns on this phone. It reports system answers as they are; nothing here is estimated.
enum SelfCheck {
    /// Entitlements highlighted on the page (boolean ones; networkextension is listed per value below).
    static let keys = ["com.apple.developer.networking.wifi-info", "com.apple.developer.networking.HotspotConfiguration",
                       "com.apple.developer.networking.HotspotHelper", "com.apple.developer.networking.multicast",
                       "com.apple.wifi.manager-access"]
    static let networkExtensionKey = "com.apple.developer.networking.networkextension"
    /// Values Apple documents for the networkextension entitlement on iOS; any other value in the profile is added.
    static let networkExtensionValues = ["hotspot-provider", "app-proxy-provider", "content-filter-provider", "packet-tunnel-provider",
                                         "dns-proxy", "dns-settings", "relay", "url-filter-provider", "app-push-provider"]
    /// Needed only to hand the extensions' report to the app.
    static let sharingKeys = ["com.apple.security.application-groups", "keychain-access-groups"]

    static func granted(_ key: String) -> (known: Bool, value: Any?) { OwnEntitlements.value(key) }

    static func truthy(_ value: Any?) -> Bool {
        guard let value else { return false }
        if let n = value as? NSNumber { return n.boolValue }
        if let a = value as? [Any] { return !a.isEmpty }
        if let s = value as? String { return !s.isEmpty }
        return true
    }

    static func strings(_ value: Any?) -> [String] {
        if let a = value as? [String] { return a }
        if let s = value as? String { return [s] }
        return []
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

    static func ago(_ at: Double?) -> String {
        guard let at else { return "never" }
        let s = max(0, (Double(Clock.wallMs) - at) / 1000)
        return s < 120 ? "\(Int(s)) s ago" : "\(Int(s / 60)) min ago"
    }

    /// One provider log as text: callbacks, last list size and its fields. No names or BSSIDs.
    static func describe(_ log: HotspotProviderLog) -> String {
        let total = log.commands.values.reduce(0, +)
        var parts = ["starts: \(log.starts) (last \(ago(log.lastStart)))", "callbacks: \(total)"]
        if !log.commands.isEmpty { parts.append("commands: " + log.commands.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: ", ")) }
        if log.lastListAt != nil { parts.append("last list: \(log.lastList.count) networks (\(log.lastListCommand ?? "?"), \(ago(log.lastListAt)))") }
        if let n = log.lastNetwork { parts.append("last network: signalStrength=\(n.signal.map { String(format: "%.2f", $0) } ?? "none"), isSecure=\(n.secure.map { "\($0)" } ?? "none") (\(ago(log.lastNetworkAt)))") }
        parts.append("fields: " + (log.fields.isEmpty ? "none" : log.fields.joined(separator: ", ")))
        return parts.joined(separator: "; ")
    }

    static func run(state: WifiState, completion: @escaping (JSON) -> Void) {
        var out: JSON = ["time": Clock.wallMs, "system": "iOS " + UIDevice.current.systemVersion]
        #if targetEnvironment(simulator)
        out["simulator"] = true
        #else
        out["simulator"] = false
        #endif
        let build = BundleInventory.build(), contents = BundleInventory.contents()
        out["build"] = build
        out["bundle"] = contents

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
        for key in keys + sharingKeys {
            var row: JSON = ["key": key]
            if let p = profileEntitlements { row["profile"] = truthy(p[key]) }
            let g = granted(key)
            if g.known { secTask = true; row["granted"] = truthy(g.value) }
            rows.append(row)
        }
        // networkextension: one row per value, so a new profile can be compared value by value.
        let profileNE = strings(profileEntitlements?[networkExtensionKey])
        let grantedNE = granted(networkExtensionKey)
        let grantedValues = strings(grantedNE.value)
        for value in networkExtensionValues + profileNE.filter({ !networkExtensionValues.contains($0) }) {
            var row: JSON = ["key": networkExtensionKey + ": " + value]
            if profileEntitlements != nil { row["profile"] = profileNE.contains(value) }
            if grantedNE.known { row["granted"] = grantedValues.contains(value) }
            rows.append(row)
        }
        out["keys"] = rows
        out["grantedReadable"] = secTask

        let probe = state.radioProbe
        let radio = state.radio
        (radio as? HotspotRadioSource)?.reload()
        out["radio"] = ["source": radio.id, "notes": probe?.summary ?? "not probed yet", "symbols": probe?.symbols ?? [:], "currentKeys": probe?.currentKeys ?? [],
                        "steps": probe?.steps ?? [:], "channel": HotspotStore.channelDescription]

        let group = DispatchGroup()
        var identity: JSON = ["id": "identity"]
        group.enter()
        NEHotspotNetwork.fetchCurrent { network in
            if let network, !network.ssid.isEmpty {
                let fields = WifiState.fields(network)
                identity["available"] = true
                identity["detail"] = "NEHotspotNetwork.fetchCurrent: " + locationText(state) + "; " +
                    fields.keys.sorted().map { "\($0)=\(fields[$0]!)" }.joined(separator: ", ")
                identity["ssid"] = network.ssid
                identity["bssid"] = ProbeConfig.normalizeMac(network.bssid)
            } else {
                identity["available"] = false
                identity["detail"] = "NEHotspotNetwork.fetchCurrent returned " + (network == nil ? "nil" : "an empty name") + "; " + locationText(state) +
                    (state.wifiConnected ? "" : "; Wi-Fi not connected")
            }
            group.leave()
        }
        var manager: JSON = [:]
        group.enter()
        HotspotManagerControl.status { status in manager = status; group.leave() }
        var configured: JSON = [:]
        group.enter()
        HotspotConfigurationProbe.run { result in configured = result; group.leave() }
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
            var sources: [JSON] = [identity]

            // MobileWiFi, step by step.
            let steps = probe?.steps ?? [:]
            let order = ["dlopen", "symbols", "clientCreate", "copyDevices", "devices", "currentRecord", "scan"]
            let stepText = order.compactMap { k in steps[k].map { "\(k)=\($0)" } }.joined(separator: "; ")
            sources.append(["id": "mobilewifi", "available": probe?.client != nil,
                            "detail": (stepText.isEmpty ? (probe?.summary ?? "not probed yet") : stepText) + (probe?.skipped.map { "; " + $0 } ?? "")])

            // NEHotspotHelper (deprecated, needs the HotspotHelper entitlement).
            let helper = HotspotHelperProbe.shared
            let helperDetail: String
            switch helper.registered {
            case .some(true): helperDetail = "NEHotspotHelper.register returned true; " + describe(helper.log)
            case .some(false): helperDetail = "NEHotspotHelper.register returned false (needs com.apple.developer.networking.HotspotHelper)"
            case .none: helperDetail = "not registered yet"
            }
            sources.append(["id": "hotspotHelper", "available": helper.registered == true, "detail": helperDetail])

            // NEHotspotManager and the two extensions.
            var m: [String] = []
            if manager["supported"] as? Bool != true { m.append("needs iOS 26 or later") }
            else if manager["loaded"] as? Bool == true {
                m.append("loadFromPreferences ok; isEnabled=\(manager["enabled"] as? Bool ?? false)")
                m.append("evaluationProvider=" + ((manager["evaluationProvider"] as? String).flatMap { $0.isEmpty ? nil : "set" } ?? "none"))
                m.append("authenticationProvider=" + ((manager["authenticationProvider"] as? String).flatMap { $0.isEmpty ? nil : "set" } ?? "none"))
                m.append("evaluatedSSIDs=\(manager["evaluatedSSIDs"] as? Int ?? 0)")
            } else { m.append("loadFromPreferences failed: " + (manager["error"] as? String ?? "?")) }
            m.append("extensions in this build: evaluation=\(manager["embeddedEvaluation"] as? Bool ?? false), authentication=\(manager["embeddedAuthentication"] as? Bool ?? false)")
            m.append("report channel: " + HotspotStore.channelDescription)
            sources.append(["id": "hotspotManager", "available": manager["enabled"] as? Bool == true, "detail": m.joined(separator: "; ")])
            let report = HotspotStore.read()
            let evaluation = report?.evaluation ?? HotspotProviderLog()
            let authentication = report?.authentication ?? HotspotProviderLog()
            sources.append(["id": "hotspotEvaluation", "available": !evaluation.lastList.isEmpty, "detail": report == nil ? "no report from the extension yet" : describe(evaluation)])
            sources.append(["id": "hotspotAuthentication", "available": authentication.lastNetwork != nil, "detail": report == nil ? "no report from the extension yet" : describe(authentication)])
            sources.append(["id": "hotspotConfiguration", "available": true,
                            "detail": "NEHotspotConfigurationManager.getConfiguredSSIDs: \(configured["count"] as? Int ?? 0) networks configured by this app (it never lists other networks)"])

            let caps = radio.capabilities
            let scanOk = caps.scan
            let listFields = caps.listChannel ? "" : " (no channel or band in this list)"
            sources.append(["id": "scan", "available": scanOk,
                            "detail": scanOk ? "\(radio.id): \(radio.networks.count) networks in the last list" + listFields : (probe?.scanCount.map { "MobileWiFi scan returned \($0) networks" } ?? why)])
            let r = reading ?? probe?.currentReading
            let relative = (radio as? HotspotRadioSource).flatMap { src in state.identity.flatMap { src.signalPercent(bssid: $0.bssid) } }
            sources.append(["id": "rssi", "available": r?.rssi != nil || relative != nil,
                            "detail": r?.rssi.map { "\(radio.id): \($0) dBm" } ?? relative.map { "\(radio.id): relative \($0) % (signalStrength, not dBm)" } ?? why])
            sources.append(["id": "channel", "available": r?.frequency != nil, "detail": r?.frequency.map { "\(radio.id): \($0) MHz" + (r?.width.map { ", \($0) MHz wide" } ?? "") } ?? why])
            sources.append(["id": "rate", "available": r?.linkSpeed != nil, "detail": r?.linkSpeed.map { "\(radio.id): \($0) Mbps" } ?? (r != nil ? "record has no rate key (keys: " + (r?.keys.joined(separator: ", ") ?? "") + ")" : why)])
            sources.append(multicast)
            out["sources"] = sources
            out["hotspot"] = ["supported": manager["supported"] as? Bool ?? false, "enabled": manager["enabled"] as? Bool ?? false,
                              "embedded": (manager["embeddedEvaluation"] as? Bool ?? false) || (manager["embeddedAuthentication"] as? Bool ?? false),
                              "lastAction": HotspotManagerControl.lastAction ?? "",
                              "verdict": BundleInventory.verdict(build: build, contents: contents)]
            completion(out)
        }
    }
}


/// What this package is and what the signing tool left in it, for the self-check.
///
/// The build variant is not guessed from the bundle: CI writes `WFCBuildVariant` ("with-extensions" for the
/// hotspot-ext IPA, "without-extensions" for the main IPA) and `WFCBuildCommit` into the app's Info.plist when it
/// packages each IPA. A build that did not come from CI has neither key ("unmarked").
enum BundleInventory {
    static let withExtensions = "with-extensions"
    static let withoutExtensions = "without-extensions"
    static let folders = ["Extensions", "PlugIns"]

    static func build() -> JSON {
        let info = Bundle.main.infoDictionary ?? [:]
        return ["variant": info["WFCBuildVariant"] as? String ?? "",
                "build": info["CFBundleVersion"] as? String ?? "",
                "version": info["CFBundleShortVersionString"] as? String ?? "",
                "commit": info["WFCBuildCommit"] as? String ?? ""]
    }

    /// Extensions/ and PlugIns/ in the running bundle: whether each exists, its .appex bundles, and for each one
    /// only its bundle id and whether embedded.mobileprovision and _CodeSignature are present.
    static func contents() -> [JSON] {
        let fm = FileManager.default
        return folders.map { name -> JSON in
            let dir = Bundle.main.bundleURL.appendingPathComponent(name)
            var isDir: ObjCBool = false
            let exists = fm.fileExists(atPath: dir.path, isDirectory: &isDir) && isDir.boolValue
            let names = exists ? ((try? fm.contentsOfDirectory(atPath: dir.path)) ?? []).filter { $0.hasSuffix(".appex") }.sorted() : []
            let appex = names.map { item -> JSON in
                let url = dir.appendingPathComponent(item)
                let info = NSDictionary(contentsOf: url.appendingPathComponent("Info.plist"))
                return ["name": item,
                        "bundleId": info?["CFBundleIdentifier"] as? String ?? "",
                        "provision": fm.fileExists(atPath: url.appendingPathComponent("embedded.mobileprovision").path),
                        "codeSignature": fm.fileExists(atPath: url.appendingPathComponent("_CodeSignature").path)]
            }
            return ["name": name, "exists": exists, "appex": appex]
        }
    }

    /// "signingDropped" when the package was built with the extensions but they are not in Extensions/ any more,
    /// or one of them has no profile or signature (not checked in the simulator, where nothing is signed).
    static func verdict(build: JSON, contents: [JSON]) -> String {
        let variant = build["variant"] as? String ?? ""
        guard variant == withExtensions else { return variant.isEmpty ? "unmarked" : variant }
        let ext = contents.first { $0["name"] as? String == "Extensions" }
        let appex = ext?["appex"] as? [JSON] ?? []
        if appex.isEmpty { return "signingDropped" }
        #if !targetEnvironment(simulator)
        if appex.contains(where: { $0["provision"] as? Bool != true || $0["codeSignature"] as? Bool != true }) { return "signingDropped" }
        #endif
        return "ok"
    }
}
