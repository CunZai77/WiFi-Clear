import Foundation
import NetworkExtension

/// NEHotspotHelper (iOS 9, deprecated in iOS 26 in favour of NEHotspotManager). Registration needs the
/// com.apple.developer.networking.HotspotHelper entitlement; without it `register` returns false and nothing else
/// happens. When it does register, FilterScanList commands (sent while Settings > Wi-Fi shows the network list)
/// carry the nearby networks with SSID, BSSID, signalStrength (0...1) and isSecure. The helper claims nothing.
final class HotspotHelperProbe {
    static let shared = HotspotHelperProbe()
    private let lock = NSLock()
    private var _registered: Bool?
    private var _log = HotspotProviderLog()

    var registered: Bool? { lock.lock(); defer { lock.unlock() }; return _registered }
    var log: HotspotProviderLog { lock.lock(); defer { lock.unlock() }; return _log }

    func register() {
        lock.lock()
        guard _registered == nil else { lock.unlock(); return }
        _registered = false
        lock.unlock()
        let options: [String: NSObject] = [kNEHotspotHelperOptionDisplayName as String: "WiFi Clear" as NSString]
        let ok = NEHotspotHelper.register(options: options, queue: DispatchQueue(label: "cn.wificlear.hotspothelper")) { [weak self] command in
            self?.handle(command)
        }
        lock.lock(); _registered = ok; lock.unlock()
    }

    private func handle(_ command: NEHotspotHelperCommand) {
        let list = command.networkList.map { $0.map(HotspotHelperProbe.record) }
        let network = command.network.map(HotspotHelperProbe.record)
        lock.lock()
        _log.record(command: HotspotHelperProbe.name(command.commandType), network: network, list: list, now: Double(Clock.wallMs))
        lock.unlock()
        switch command.commandType {
        case .filterScanList:
            let response = command.createResponse(.success)
            response.setNetworkList([])
            response.deliver()
        case .evaluate:
            command.network?.setConfidence(.none)
            let response = command.createResponse(.success)
            if let n = command.network { response.setNetwork(n) }
            response.deliver()
        default:
            command.createResponse(.success).deliver()
        }
    }

    static func record(_ n: NEHotspotNetwork) -> HotspotNetworkRecord {
        HotspotNetworkRecord(ssid: n.ssid, bssid: n.bssid, signal: n.signalStrength.isFinite ? n.signalStrength : nil, secure: n.isSecure)
    }

    static func name(_ type: NEHotspotHelperCommandType) -> String {
        switch type {
        case .none: return "none"
        case .filterScanList: return "filterScanList"
        case .evaluate: return "evaluate"
        case .authenticate: return "authenticate"
        case .presentUI: return "presentUI"
        case .maintain: return "maintain"
        case .logoff: return "logoff"
        @unknown default: return "type\(type.rawValue)"
        }
    }
}

/// NEHotspotManager (iOS 26, networkextension "hotspot-provider"): two experiments with the app's extensions
/// (see HotspotMode). Nothing is enabled until the user picks one on the self-check page. This app's own
/// configuration is the only one it can load or save, and evaluatedSSIDs entries it did not add are kept.
enum HotspotManagerControl {
    static let evaluationSuffix = ".hotspot-evaluation"
    static let authenticationSuffix = ".hotspot-authentication"
    private static let oursKey = "hotspot.ourSSIDs"
    private static let modeKey = "hotspot.mode"

    /// Last tap and outcome per action ("auth-only", "evaluation", "disable"), kept across launches so a copied
    /// self-check shows whether and when each was tried: "tapped <time>, waiting for the system" until the result,
    /// then "ok (<time>)" or the system's error text with domain and code.
    private static let actionsKey = "hotspot.lastActions"
    static var lastActions: [String: String] {
        get { (UserDefaults.standard.dictionary(forKey: actionsKey) as? [String: String]) ?? [:] }
        set { UserDefaults.standard.set(newValue, forKey: actionsKey) }
    }
    /// Outcome of the legacy evaluatedSSIDs clean-up, if one ran in this run.
    static var lastMigration: String?

    /// Bundle identifiers of the extensions shipped inside the app (Extensions/*.appex), by kind.
    static func embedded() -> (evaluation: String?, authentication: String?) {
        let dir = Bundle.main.bundleURL.appendingPathComponent("Extensions")
        let items = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? []
        var evaluation: String?, authentication: String?
        for url in items where url.pathExtension == "appex" {
            guard let id = Bundle(url: url)?.bundleIdentifier else { continue }
            if id.hasSuffix(evaluationSuffix) { evaluation = id }
            if id.hasSuffix(authenticationSuffix) { authentication = id }
        }
        return (evaluation, authentication)
    }

    static var supported: Bool {
        if #available(iOS 26.0, *) { return true }
        return false
    }

    /// The SSIDs this app put into evaluatedSSIDs (nil: no record, i.e. never saved by test build 4 or later).
    static var ours: [String]? {
        get { UserDefaults.standard.stringArray(forKey: oursKey) }
        set { UserDefaults.standard.set(newValue, forKey: oursKey) }
    }
    static var mode: String? {
        get { UserDefaults.standard.string(forKey: modeKey) }
        set { UserDefaults.standard.set(newValue, forKey: modeKey) }
    }

    /// Current configuration for the self-check. Also cleans up a test build 2/3 configuration that put the current
    /// SSID into evaluatedSSIDs (see HotspotSSIDPlan.migrateLegacy) and saves it again.
    static func status(currentSSID: String?, completion: @escaping (JSON) -> Void) {
        let ext = embedded()
        var out: JSON = ["embeddedEvaluation": ext.evaluation != nil, "embeddedAuthentication": ext.authentication != nil]
        guard #available(iOS 26.0, *) else {
            out["supported"] = false
            completion(out)
            return
        }
        out["supported"] = true
        let base = out
        Task {
            var out = base
            let manager = NEHotspotManager.shared
            do {
                try await manager.loadFromPreferences()
                let migrated = HotspotSSIDPlan.migrateLegacy(list: manager.evaluatedSSIDs, current: currentSSID, recorded: ours != nil,
                                                              evaluationProviderSet: manager.evaluationProviderBundleIdentifier != nil)
                if !migrated.removed.isEmpty {
                    manager.evaluatedSSIDs = migrated.list
                    do {
                        try await manager.saveToPreferences()
                        ours = []
                        mode = HotspotMode.evaluation.rawValue
                        lastMigration = "removed \(migrated.removed.count) entry added by test build 2/3 (the current SSID); saved"
                    } catch { lastMigration = "removing the current SSID added by test build 2/3 failed: " + describe(error) }
                }
                out["loaded"] = true
                out["enabled"] = manager.isEnabled
                out["evaluationProvider"] = manager.evaluationProviderBundleIdentifier ?? ""
                out["authenticationProvider"] = manager.authenticationProviderBundleIdentifier ?? ""
                out["evaluatedSSIDs"] = manager.evaluatedSSIDs.count
                let mine = ours ?? []
                out["evaluatedSSIDsOurs"] = manager.evaluatedSSIDs.filter { mine.contains($0) }.count
                out["currentInList"] = currentSSID.map { manager.evaluatedSSIDs.contains($0) } ?? false
                out["mode"] = manager.isEnabled ? (mode ?? (manager.evaluationProviderBundleIdentifier != nil ? HotspotMode.evaluation.rawValue : HotspotMode.authOnly.rawValue)) : "off"
            } catch {
                out["loaded"] = false
                out["error"] = describe(error)
            }
            out["migration"] = lastMigration ?? "none"
            let result = out
            DispatchQueue.main.async { completion(result) }
        }
    }

    /// Saves the configuration for one experiment. Auth-only: authentication extension, no evaluation extension,
    /// current SSID in evaluatedSSIDs. Evaluation: both extensions, our evaluatedSSIDs entries removed.
    static func enable(_ mode: HotspotMode, currentSSID: String?, completion: @escaping (String?) -> Void) {
        guard #available(iOS 26.0, *) else { completion("iOS 26 or later is required"); return }
        let ext = embedded()
        if mode == .authOnly && ext.authentication == nil { completion("this build has no authentication extension"); return }
        if mode == .evaluation && ext.evaluation == nil { completion("this build has no evaluation extension"); return }
        Task {
            let manager = NEHotspotManager.shared
            var failure: String?
            do {
                try? await manager.loadFromPreferences()
                let previous = ours ?? []
                let plan = HotspotSSIDPlan.apply(mode: mode, current: currentSSID, list: manager.evaluatedSSIDs, ours: previous)
                if let error = plan.error { throw NSError(domain: "WiFiClear", code: 1, userInfo: [NSLocalizedDescriptionKey: error]) }
                manager.evaluationProviderBundleIdentifier = mode == .evaluation ? ext.evaluation : nil
                manager.authenticationProviderBundleIdentifier = ext.authentication
                manager.evaluatedSSIDs = plan.list
                manager.isEnabled = true
                try await manager.saveToPreferences()
                ours = plan.ours
                Self.mode = mode.rawValue
            } catch { failure = describe(error) }
            let result = failure
            DispatchQueue.main.async { completion(result) }
        }
    }

    static func disable(completion: @escaping (String?) -> Void) {
        guard #available(iOS 26.0, *) else { completion(nil); return }
        Task {
            var failure: String?
            do {
                let manager = NEHotspotManager.shared
                try await manager.loadFromPreferences()
                try await manager.removeFromPreferences()
                ours = []
                mode = nil
            } catch { failure = describe(error) }
            HotspotStore.clear()
            let result = failure
            DispatchQueue.main.async { completion(result) }
        }
    }

    static func describe(_ error: Error) -> String {
        let ns = error as NSError
        return "\(String(describing: error)) (\(ns.domain) \(ns.code)): \(ns.localizedDescription)"
    }
}

/// Radio data from the hotspot interfaces: the evaluation extension's or NEHotspotHelper's network list
/// (SSID, BSSID, relative signal, secure) and the current network's relative signal. No channel, band or rate:
/// those pages keep saying "not provided".
final class HotspotRadioSource: RadioSource {
    static let maxAge = 15.0 * 60 * 1000
    let fallbackReason: String
    private(set) var report: HotspotReport?
    private(set) var reportReadAt = 0.0

    init(reason: String) { fallbackReason = reason }

    /// Re-reads the extensions' report (cheap: a small file or one keychain item).
    func reload() {
        report = HotspotStore.read()
        reportReadAt = Double(Clock.wallMs)
    }

    private func fresh(_ at: Double?) -> Bool {
        guard let at else { return false }
        return Double(Clock.wallMs) - at < HotspotRadioSource.maxAge
    }

    /// The newest network list from the evaluation extension or the registered NEHotspotHelper.
    var latestList: (records: [HotspotNetworkRecord], at: Double, source: String)? {
        var best: (records: [HotspotNetworkRecord], at: Double, source: String)?
        if let e = report?.evaluation, let at = e.lastListAt, fresh(at), !e.lastList.isEmpty { best = (e.lastList, at, "evaluation") }
        let h = HotspotHelperProbe.shared.log
        if let at = h.lastListAt, fresh(at), !h.lastList.isEmpty, at > (best?.at ?? 0) { best = (h.lastList, at, "hotspothelper") }
        return best
    }

    /// Relative signal of a BSSID from the newest record that names it.
    func signalPercent(bssid: String) -> Int? {
        let target = ProbeConfig.normalizeMac(bssid)
        guard !target.isEmpty else { return nil }
        var candidates: [(Double, HotspotNetworkRecord)] = []
        for log in [report?.authentication, report?.evaluation, HotspotHelperProbe.shared.log].compactMap({ $0 }) {
            if let n = log.lastNetwork, let at = log.lastNetworkAt, fresh(at) { candidates.append((at, n)) }
            if let at = log.lastListAt, fresh(at) { candidates += log.lastList.map { (at, $0) } }
        }
        return candidates.filter { ProbeConfig.normalizeMac($0.1.bssid) == target && $0.1.signal != nil }
            .max { $0.0 < $1.0 }.flatMap { HotspotReport.percent($0.1.signal) }
    }

    var id: String { latestList != nil || hasCurrentSignal ? "hotspot" : "none" }

    private var hasCurrentSignal: Bool {
        [report?.authentication, report?.evaluation, HotspotHelperProbe.shared.log].contains { log in
            guard let log, let n = log.lastNetwork, n.signal != nil else { return false }
            return fresh(log.lastNetworkAt)
        }
    }

    var capabilities: RadioCapabilities {
        var c = RadioCapabilities()
        c.scan = latestList != nil
        c.signalRelative = hasCurrentSignal || (latestList?.records.contains { $0.signal != nil } ?? false)
        c.listChannel = false
        return c
    }

    var unavailableReason: String? { id == "none" ? fallbackReason : nil }

    var networks: [JSON] {
        guard let list = latestList else { return [] }
        let age = max(0, Double(Clock.wallMs) - list.at)
        var seen = Set<String>()
        return list.records.compactMap { r -> JSON? in
            let bssid = ProbeConfig.normalizeMac(r.bssid)
            guard !bssid.isEmpty, seen.insert(bssid).inserted else { return nil }
            var row: JSON = ["ssid": r.ssid, "bssid": bssid, "ageMs": age, "source": list.source]
            if let p = HotspotReport.percent(r.signal) { row["signalPercent"] = p }
            if let secure = r.secure { row["capabilities"] = secure ? "[SECURE]" : "[ESS]" }
            return row
        }
    }

    func scan(done: @escaping (String?) -> Void) {
        reload()
        DispatchQueue.main.async { done(nil) }
    }

    func current() -> RadioReading? { nil }
}

/// NEHotspotConfigurationManager (HotspotConfiguration entitlement): the networks this app configured. It never
/// lists other networks; the self-check shows the count only to confirm the entitlement works.
enum HotspotConfigurationProbe {
    static func run(completion: @escaping (JSON) -> Void) {
        NEHotspotConfigurationManager.shared.getConfiguredSSIDs { ssids in
            DispatchQueue.main.async { completion(["count": ssids.count]) }
        }
    }
}
