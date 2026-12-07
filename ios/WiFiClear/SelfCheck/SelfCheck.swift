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
        HotspotManagerControl.status(currentSSID: state.identity?.ssid) { status in manager = status; group.leave() }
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
                m.append("loadFromPreferences ok (saved values only): " + (manager["summary"] as? String ?? "?"))
                m.append("mode=\(manager["mode"] as? String ?? "?") (from the saved values)")
                m.append("evaluatedSSIDs=\(manager["evaluatedSSIDs"] as? Int ?? 0) (added by this app: \(manager["evaluatedSSIDsOurs"] as? Int ?? 0), current SSID listed: \(manager["currentInList"] as? Bool ?? false))")
                m.append("legacy clean-up: \(manager["migration"] as? String ?? "none")")
            } else { m.append("loadFromPreferences failed: " + (manager["error"] as? String ?? "?")) }
            m.append("extensions in this build: evaluation=\(manager["embeddedEvaluation"] as? Bool ?? false), authentication=\(manager["embeddedAuthentication"] as? Bool ?? false)")
            sources.append(["id": "hotspotManager", "available": manager["enabled"] as? Bool == true, "detail": m.joined(separator: "; ")])
            let diagnosis = HotspotDiagnosis.run(manager: manager)
            sources += diagnosis.rows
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
                              "lastActions": HotspotManagerControl.lastActions,
                              "mode": manager["mode"] as? String ?? "off",
                              "evaluatedSSIDs": manager["evaluatedSSIDs"] as? Int ?? 0,
                              "evaluatedSSIDsOurs": manager["evaluatedSSIDsOurs"] as? Int ?? 0,
                              "migration": manager["migration"] as? String ?? "none",
                              "entitlements": diagnosis.entitlements,
                              "signals": diagnosis.signals,
                              "matrix": HotspotManagerControl.matrixLines,
                              "matrixRestoreFailed": HotspotManagerControl.matrixRestoreFailed ?? "",
                              "perMode": HotspotDiagnosis.perMode(),
                              "sinceReconnect": HotspotDiagnosis.sinceReconnect(),
                              "verdict": BundleInventory.verdict(build: build, contents: contents, extensionReported: diagnosis.reported)]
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
                let signed = CodeSignatureEntitlements.of(bundle: url)
                return ["name": item,
                        "bundleId": info?["CFBundleIdentifier"] as? String ?? "",
                        "provision": fm.fileExists(atPath: url.appendingPathComponent("embedded.mobileprovision").path),
                        "codeSignature": fm.fileExists(atPath: url.appendingPathComponent("_CodeSignature").path),
                        // Entitlement keys the executable was really signed with, read from its own code signature.
                        "signedStatus": signed.status,
                        "signedKeys": (signed.entitlements ?? [:]).keys.sorted(),
                        "signedSummary": signed.entitlements.map { summary($0, bundleId: info?["CFBundleIdentifier"] as? String ?? "") } ?? "",
                        "signedHotspot": strings(signed.entitlements?[HotspotEntitlementSet.networkExtensionKey]).contains("hotspot-provider")]
            }
            return ["name": name, "exists": exists, "appex": appex]
        }
    }

    static func strings(_ v: Any?) -> [String] { (v as? [String]) ?? (v as? String).map { [$0] } ?? [] }

    /// One line for the copied report instead of the full key list: the keys that matter to the hotspot extensions.
    /// The application-identifier is compared with the bundle ID and never printed.
    static func summary(_ e: [String: Any], bundleId: String) -> String {
        let groups = strings(e[HotspotEntitlementSet.appGroupsKey]).count
        let keychain = strings(e[HotspotEntitlementSet.keychainGroupsKey]).count
        let hotspot = strings(e[HotspotEntitlementSet.networkExtensionKey]).contains("hotspot-provider") ? "yes" : "no"
        let appId = HotspotSigning.appIdentifier(e["application-identifier"] as? String, bundleId: bundleId)
        return "application-groups \(groups), keychain-access-groups \(keychain), hotspot-provider \(hotspot), application-identifier \(appId), \(e.count) keys"
    }

    /// For a package built with the extensions, what the signing tool left (a hint only; it never blocks anything):
    /// - "extensionsMissing": no .appex in Extensions/ (the signing tool removed them);
    /// - "extensionsSignedNoProfile": an .appex has no embedded.mobileprovision, but its signature carries the
    ///   networkextension hotspot-provider entitlement (whether the system accepts that is decided at launch);
    /// - "extensionsNoProfile": an .appex has no embedded.mobileprovision and no such entitlement (or no signature);
    /// - "extensionsUnverified": profiles are there, but no extension has reported its signed entitlements yet;
    /// - "ok": an extension reported. The profile and signature checks are skipped in the simulator (nothing is signed).
    static func verdict(build: JSON, contents: [JSON], extensionReported: Bool) -> String {
        let variant = build["variant"] as? String ?? ""
        guard variant == withExtensions else { return variant.isEmpty ? "unmarked" : variant }
        let ext = contents.first { $0["name"] as? String == "Extensions" }
        let appex = ext?["appex"] as? [JSON] ?? []
        if appex.isEmpty { return "extensionsMissing" }
        #if targetEnvironment(simulator)
        return "ok"
        #else
        let incomplete = appex.filter { $0["provision"] as? Bool != true || $0["codeSignature"] as? Bool != true }
        if !incomplete.isEmpty {
            let signed = incomplete.allSatisfy { $0["codeSignature"] as? Bool == true && $0["signedHotspot"] as? Bool == true }
            return signed ? "extensionsSignedNoProfile" : "extensionsNoProfile"
        }
        return extensionReported ? "ok" : "extensionsUnverified"
        #endif
    }
}

/// The hotspot extension part of the self-check: four rows (process, evaluation, authentication, sharing), each
/// a conclusion with its reason, plus the entitlements the app and each extension really have, side by side.
enum HotspotDiagnosis {
    static func ago(_ ms: Double?) -> String {
        guard let ms else { return "never" }
        return ISO8601DateFormatter().string(from: Date(timeIntervalSince1970: ms / 1000))
    }

    /// Entitlements an extension's executable was signed with, read from its code signature (no need for it to run).
    static func fileEntitlements(kindSuffix: String) -> HotspotEntitlementSet? {
        let dir = Bundle.main.bundleURL.appendingPathComponent("Extensions")
        let items = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? []
        for url in items where url.pathExtension == "appex" {
            let info = NSDictionary(contentsOf: url.appendingPathComponent("Info.plist"))
            guard (info?["CFBundleIdentifier"] as? String)?.hasSuffix(kindSuffix) == true,
                  let e = CodeSignatureEntitlements.of(bundle: url).entitlements else { continue }
            return set(from: e)
        }
        return nil
    }

    static func set(from e: [String: Any]) -> HotspotEntitlementSet {
        func list(_ key: String) -> [String] { ((e[key] as? [String]) ?? (e[key] as? String).map { [$0] } ?? []).sorted() }
        return HotspotEntitlementSet(readable: true, appGroups: list(HotspotEntitlementSet.appGroupsKey),
                                     keychainGroups: list(HotspotEntitlementSet.keychainGroupsKey),
                                     networkExtension: list(HotspotEntitlementSet.networkExtensionKey))
    }

    /// Entitlements in an extension's embedded.mobileprovision (what its profile allows, before signing).
    static func profileEntitlements(kindSuffix: String) -> HotspotEntitlementSet? {
        let dir = Bundle.main.bundleURL.appendingPathComponent("Extensions")
        let items = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? []
        for url in items where url.pathExtension == "appex" {
            let info = NSDictionary(contentsOf: url.appendingPathComponent("Info.plist"))
            guard (info?["CFBundleIdentifier"] as? String)?.hasSuffix(kindSuffix) == true,
                  let data = try? Data(contentsOf: url.appendingPathComponent("embedded.mobileprovision")),
                  let p = Provision.parse(data) else { continue }
            func list(_ key: String) -> [String] { ((p.entitlements[key] as? [String]) ?? (p.entitlements[key] as? String).map { [$0] } ?? []).sorted() }
            return HotspotEntitlementSet(readable: true, appGroups: list(HotspotEntitlementSet.appGroupsKey),
                                         keychainGroups: list(HotspotEntitlementSet.keychainGroupsKey),
                                         networkExtension: list(HotspotEntitlementSet.networkExtensionKey))
        }
        return nil
    }

    /// Counts while each saved mode was in effect (see HotspotCountSegment), newest last.
    static func perMode() -> [JSON] {
        HotspotCountSegment.perMode(HotspotManagerControl.segments, now: HotspotManagerControl.currentCounts()).map { seg in
            let counts: String = HotspotSignal.events.map { "\($0)=\(seg.deltas[$0] ?? 0)" }.joined(separator: ", ")
            return ["mode": seg.mode, "since": ago(seg.at), "counts": counts]
        }
    }

    /// Per event: whether it happened since the last Wi-Fi reconnect known (see WifiState.reconnectTime).
    static func sinceReconnect() -> JSON {
        guard let r = WifiState.reconnectTime() else { return ["reconnect": "none seen", "events": [String]()] }
        let atReconnect = WifiState.lastReconnect.flatMap { $0.at == r.at ? WifiState.countsAtReconnect : nil }
        let events: [String] = HotspotSignal.events.map { e in
            let v = HotspotSignal.read(e)
            return e + ": " + HotspotSignalSince.text(count: v.count, lastMs: v.lastMs, reconnectAt: r.at, countAtReconnect: atReconnect?[e])
        }
        return ["reconnect": ago(r.at) + " (" + r.how + ")", "events": events]
    }

    static func run(manager: JSON) -> (rows: [JSON], entitlements: JSON, signals: JSON, reported: Bool) {
        let enabled = manager["enabled"] as? Bool == true
        let mode = manager["mode"] as? String ?? "off"
        let report = HotspotStore.read()
        var signals: JSON = [:]
        var counts: [String: (count: Int, lastMs: Double?)] = [:]
        for e in HotspotSignal.events {
            let v = HotspotSignal.read(e)
            counts[e] = v
            signals[e] = ["count": v.count, "last": v.lastMs.map { ago($0) } ?? ""]
        }
        func c(_ e: String) -> Int { counts[e]?.count ?? 0 }
        let signalNote = HotspotSignal.available ? "" : " (Darwin notify functions not found)"
        var rows: [JSON] = []

        // 1. Did an extension process ever start?
        let eLaunch = c("evaluation.launch"), aLaunch = c("authentication.launch")
        let eStarts = report?.evaluation.starts ?? 0, aStarts = report?.authentication.starts ?? 0
        let started = eLaunch + aLaunch + eStarts + aStarts > 0
        let eLast: String = ago(counts["evaluation.launch"]?.lastMs), aLast: String = ago(counts["authentication.launch"]?.lastMs)
        var p: String = started
            ? "yes: evaluation launched \(eLaunch)× (last \(eLast)), authentication launched \(aLaunch)× (last \(aLast))"
            : "no: neither extension has launched since the counters were reset"
        if !started {
            p += enabled ? ". Reason: the configuration is saved and enabled, so the system has not had a reason to start an extension yet (see the steps above), or it does not start them for this profile"
                         : ". Reason: the hotspot extensions are not enabled"
        }
        p += ". Counted by Darwin notifications, which need no shared container\(signalNote); counts can be lost if the app was not running at all when they happened. Extension os_log (subsystem cn.wificlear.app.ios.hotspot) cannot be read by the app on iOS (OSLogStore only reads this process); use Console on a Mac or a sysdiagnose"
        rows.append(["id": "hotspotProcess", "available": started, "detail": p])

        // 2 and 3. Callbacks per extension; started-but-unfinished callbacks point to a crash.
        func callbacks(_ kind: String, _ log: HotspotProviderLog?, _ record: HotspotExtensionRecord?) -> (Int, String) {
            let begun = c(kind + ".command"), done = c(kind + ".done")
            var parts = ["\(begun) callbacks (last \(ago(counts[kind + ".command"]?.lastMs)))"]
            if begun > done { parts.append("\(begun - done) began but did not finish: the extension probably crashed or was stopped inside the callback") }
            if let log, log.commandCount > 0 {
                parts.append("record: " + log.commands.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: ", "))
            }
            return (begun, parts.joined(separator: "; "))
        }
        let ev = callbacks("evaluation", report?.evaluation, report?.evaluationRecord)
        var e = ev.1
        if ev.0 == 0 {
            switch (enabled, mode) {
            case (false, _): e += ". Reason: not enabled"
            case (_, HotspotMode.authOnly.rawValue): e += ". Reason: expected, the evaluation extension is not configured in the auth-only experiment"
            case (_, HotspotMode.bothListed.rawValue): e += ". Reason: the current SSID is in evaluatedSSIDs, which Apple documents as the networks the evaluation provider is not asked about; other networks still can be"
            default: e += ". Reason: Apple DTS says an evaluation provider needs com.apple.developer.networking.HotspotHelper, which this profile does not have; the docs say Evaluate comes when a network is joined and FilterScanList at any time"
            }
        } else if let log = report?.evaluation, log.lastListAt != nil {
            let fields: String = log.fields.isEmpty ? "none" : log.fields.joined(separator: ", ")
            let command: String = log.lastListCommand ?? "?"
            e += ". Last list: \(log.lastList.count) networks (\(command), \(ago(log.lastListAt))), fields: \(fields)"
        } else {
            e += ". No network list reached the app. Reason: Apple DTS says the evaluation extension runs in a sandbox that cannot export scan results (it may read an app group but not write it)"
        }
        rows.append(["id": "hotspotEvaluation", "available": ev.0 > 0, "detail": e])

        let au = callbacks("authentication", report?.authentication, report?.authenticationRecord)
        var a = au.1
        if au.0 == 0 {
            switch (enabled, mode) {
            case (false, _): a += ". Reason: not enabled"
            case (_, HotspotMode.evaluation.rawValue): a += ". Reason: expected, the authentication extension is only chosen for a network an evaluation provider claimed, and this app's evaluation extension claims none"
            default: a += (manager["currentInList"] as? Bool == true)
                ? ". Reason: the current SSID is in evaluatedSSIDs but the system has not sent Authenticate since; rejoin this Wi-Fi. Apple's docs do not say which kinds of network (open, WPA personal, captive) get it: no source found"
                : ". Reason: the current SSID is not in evaluatedSSIDs (connected to another network?); switch on the auth-only experiment again on this Wi-Fi"
            }
        } else if let n = report?.authentication.lastNetwork {
            let signal: String = n.signal.map { String(format: "%.2f", $0) } ?? "none"
            let secure: String = n.secure.map { $0 ? "true" : "false" } ?? "none"
            let when: String = ago(report?.authentication.lastNetworkAt)
            let fields: String = report?.authentication.fields.joined(separator: ", ") ?? "none"
            func flag(_ b: Bool?) -> String { b.map { $0 ? "true" : "false" } ?? "none" }
            let more: String = "didAutoJoin=\(flag(n.autoJoined)), didJustJoin=\(flag(n.justJoined)), isChosenHelper=\(flag(n.chosenHelper)), securityType=\(n.securityType.map(String.init) ?? "none")"
            a += ". Last network (SSID and BSSID not shown): signalStrength=\(signal), isSecure=\(secure), \(more) (\(when)), fields: \(fields)"
        } else {
            a += ". The callbacks happened but no record reached the app: see the sharing row"
        }
        rows.append(["id": "hotspotAuthentication", "available": au.0 > 0, "detail": a])

        // 4. Sharing between the app and the extensions.
        let app = HotspotEntitlementSet.current()
        let probe = HotspotStore.appProbe()
        let okCount = probe.filter { $0.result == "write+read ok" }.count
        let probeText: String = probe.map { "\($0.label) \(HotspotChannels.mask($0.group)) \($0.result)" }.joined(separator: "; ")
        var s: String = probe.isEmpty ? "no channel: the app has no application-groups or keychain-access-groups entitlement"
            : "app: \(okCount) of \(probe.count) channels write+read ok (\(probeText))"
        let found = [report?.evaluationSource.map { "evaluation record from \($0)" }, report?.authenticationSource.map { "authentication record from \($0)" }].compactMap { $0 }
        s += found.isEmpty ? "; no extension record on any channel" : "; " + found.joined(separator: ", ")
        if found.isEmpty && started { s += ". Reason: an extension ran but its record is not on any channel the app can read: compare the groups below (re-signing may have given the extension different groups), and the evaluation extension cannot write at all" }
        for (name, record) in [("evaluation", report?.evaluationRecord), ("authentication", report?.authenticationRecord)] {
            guard let w = record?.lastWrite, !w.isEmpty else { continue }
            let items: [String] = w.keys.sorted().map { key in key + "=" + (w[key] == true ? "ok" : "failed") }
            s += "; \(name) last write: " + items.joined(separator: ", ")
        }
        rows.append(["id": "hotspotChannel", "available": okCount > 0 && !found.isEmpty, "detail": s])

        // Entitlements side by side: the app (signed), each extension as it reported (signed) and its profile.
        func describe(_ set: HotspotEntitlementSet?) -> JSON {
            guard let set else { return [:] }
            var out: JSON = [:]
            out["appGroups"] = set.appGroups.map(HotspotChannels.mask)
            out["keychainGroups"] = set.keychainGroups.map(HotspotChannels.mask)
            out["networkExtension"] = set.networkExtension
            out["readable"] = set.readable
            return out
        }
        var ent: JSON = [:]
        ent["app"] = describe(app)
        ent["evaluation"] = describe(report?.evaluationRecord?.entitlements)
        ent["evaluationFile"] = describe(fileEntitlements(kindSuffix: HotspotManagerControl.evaluationSuffix))
        ent["authenticationFile"] = describe(fileEntitlements(kindSuffix: HotspotManagerControl.authenticationSuffix))
        ent["evaluationProfile"] = describe(profileEntitlements(kindSuffix: HotspotManagerControl.evaluationSuffix))
        ent["authentication"] = describe(report?.authenticationRecord?.entitlements)
        ent["authenticationProfile"] = describe(profileEntitlements(kindSuffix: HotspotManagerControl.authenticationSuffix))
        let reported = report?.evaluationRecord?.entitlements != nil || report?.authenticationRecord?.entitlements != nil
        return (rows, ent, signals, reported)
    }
}
