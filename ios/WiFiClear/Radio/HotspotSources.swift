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
        HotspotNetworkRecord(ssid: n.ssid, bssid: n.bssid, signal: n.signalStrength.isFinite ? n.signalStrength : nil, secure: n.isSecure,
                             autoJoined: n.didAutoJoin, justJoined: n.didJustJoin, chosenHelper: n.isChosenHelper,
                             securityType: n.securityType.rawValue)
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

    /// Count notes per saved mode (see HotspotCountSegment); the newest last.
    private static let segmentsKey = "hotspot.countSegments"
    static var segments: [HotspotCountSegment] {
        get { (UserDefaults.standard.data(forKey: segmentsKey)).flatMap { try? JSONDecoder().decode([HotspotCountSegment].self, from: $0) } ?? [] }
        set { UserDefaults.standard.set(try? JSONEncoder().encode(Array(newValue.suffix(20))), forKey: segmentsKey) }
    }
    /// Results of the last configuration matrix run, one line per configuration.
    private static let matrixKey = "hotspot.matrix"
    static var matrixLines: [String] {
        get { UserDefaults.standard.stringArray(forKey: matrixKey) ?? [] }
        set { UserDefaults.standard.set(newValue, forKey: matrixKey) }
    }

    static func currentCounts() -> [String: Int] {
        var out: [String: Int] = [:]
        for e in HotspotSignal.events { out[e] = HotspotSignal.read(e).count }
        return out
    }

    /// Notes the counts when the saved mode changes, so later counts can be attributed to the mode in effect.
    static func noteMode(_ mode: String) {
        var list = segments
        if list.last?.mode == mode { return }
        list.append(HotspotCountSegment(mode: mode, at: Date().timeIntervalSince1970 * 1000, counts: currentCounts()))
        segments = list
    }

    static func resetCounters(mode: String) {
        HotspotSignal.reset()
        segments = [HotspotCountSegment(mode: mode, at: Date().timeIntervalSince1970 * 1000, counts: currentCounts())]
    }

    /// Current configuration for the self-check, read from the system (loadFromPreferences), never from unsaved
    /// values. Also cleans up a test build 2/3 configuration (see HotspotSSIDPlan.migrateLegacy) once.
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
                    var next = manager.config
                    next.ssids = migrated.list
                    if let error = await HotspotTransaction.save(manager, next, load: { try await manager.loadFromPreferences() }, save: { try await manager.saveToPreferences() }) {
                        lastMigration = "removing the current SSID added by test build 2/3 failed: " + describe(error)
                    } else {
                        ours = []
                        lastMigration = "removed \(migrated.removed.count) entry added by test build 2/3 (the current SSID); saved"
                    }
                }
                let saved = manager.config
                let mine = ours ?? []
                let mode = HotspotTransaction.mode(of: saved, currentSSID: currentSSID)
                noteMode(mode)
                out["loaded"] = true
                out["enabled"] = saved.enabled
                out["evaluationProvider"] = saved.evaluation ?? ""
                out["authenticationProvider"] = saved.authentication ?? ""
                out["evaluatedSSIDs"] = saved.ssids.count
                out["evaluatedSSIDsOurs"] = saved.ssids.filter { mine.contains($0) }.count
                out["currentInList"] = currentSSID.map { saved.ssids.contains($0) } ?? false
                out["mode"] = mode
                out["summary"] = saved.summary
            } catch {
                out["loaded"] = false
                out["error"] = describe(error)
            }
            out["migration"] = lastMigration ?? "none"
            let result = out
            DispatchQueue.main.async { completion(result) }
        }
    }

    /// Saves the configuration for one experiment. A: authentication extension only, current SSID listed.
    /// B: both extensions, our entries removed. C: both extensions, current SSID listed. On failure the saved
    /// configuration is loaded again and this app's notes stay as they were.
    static func enable(_ mode: HotspotMode, currentSSID: String?, completion: @escaping (String?) -> Void) {
        guard #available(iOS 26.0, *) else { completion("iOS 26 or later is required"); return }
        let ext = embedded()
        if ext.authentication == nil { completion("this build has no authentication extension"); return }
        if mode != .authOnly && ext.evaluation == nil { completion("this build has no evaluation extension"); return }
        Task {
            let manager = NEHotspotManager.shared
            var failure: String?
            do {
                try await manager.loadFromPreferences()
                let plan = HotspotSSIDPlan.apply(mode: mode, current: currentSSID, list: manager.evaluatedSSIDs, ours: ours ?? [])
                if let error = plan.error { throw NSError(domain: "WiFiClear", code: 1, userInfo: [NSLocalizedDescriptionKey: error]) }
                var next = manager.config
                next.evaluation = mode == .authOnly ? nil : ext.evaluation
                next.authentication = ext.authentication
                next.ssids = plan.list
                next.enabled = true
                let error = await HotspotTransaction.save(manager, next, load: { try await manager.loadFromPreferences() }, save: { try await manager.saveToPreferences() })
                let records = HotspotTransaction.commit(previous: (Self.mode, ours), planned: (mode.rawValue, plan.ours), saved: error == nil)
                Self.mode = records.mode
                ours = records.ours
                if let error { throw error }
                noteMode(HotspotTransaction.mode(of: manager.config, currentSSID: currentSSID))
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
                noteMode("off")
            } catch { failure = describe(error) }
            HotspotStore.clear()
            let result = failure
            DispatchQueue.main.async { completion(result) }
        }
    }

    /// Tries each configuration of HotspotTransaction.matrix with saveToPreferences, records the result of each,
    /// then puts back the configuration that was saved before (or removes it if there was none).
    static func runMatrix(currentSSID: String?, completion: @escaping (String?) -> Void) {
        guard #available(iOS 26.0, *) else { completion("iOS 26 or later is required"); return }
        let ext = embedded()
        Task {
            let manager = NEHotspotManager.shared
            var lines: [String] = []
            let stamp = ISO8601DateFormatter().string(from: Date())
            do { try await manager.loadFromPreferences() } catch {
                lines.append("load before the matrix failed: " + describe(error))
            }
            let before = manager.config
            lines.append("matrix \(stamp); before: \(before.summary); extensions in build: evaluation=\(ext.evaluation != nil), authentication=\(ext.authentication != nil)")
            for item in HotspotTransaction.matrix(evaluation: ext.evaluation, authentication: ext.authentication, current: currentSSID) {
                guard let config = item.config else { lines.append("\(item.id) \(item.title): skipped (no current Wi-Fi name)"); continue }
                if (config.evaluation == nil && item.id != "a" && item.id != "b" && item.id != "f") || (config.authentication == nil && item.id != "e") {
                    lines.append("\(item.id) \(item.title): skipped (extension missing from this build)"); continue
                }
                try? await manager.loadFromPreferences()
                let error = await HotspotTransaction.save(manager, config, load: { try await manager.loadFromPreferences() }, save: { try await manager.saveToPreferences() })
                var line = "\(item.id) \(item.title): " + (error.map { "FAILED " + describe($0) } ?? "saved")
                if error == nil {
                    try? await manager.loadFromPreferences()
                    line += "; read back: " + manager.config.summary
                }
                lines.append(line)
            }
            // Put back what was saved before.
            try? await manager.loadFromPreferences()
            if before.isDefault {
                do { try await manager.removeFromPreferences(); lines.append("restore: removed (no configuration before)") }
                catch { lines.append("restore: remove failed " + describe(error)) }
            } else {
                let error = await HotspotTransaction.save(manager, before, load: { try await manager.loadFromPreferences() }, save: { try await manager.saveToPreferences() })
                lines.append("restore: " + (error.map { "FAILED " + describe($0) } ?? "saved") )
            }
            try? await manager.loadFromPreferences()
            lines.append("after: " + manager.config.summary)
            matrixLines = lines
            let result: String? = nil
            DispatchQueue.main.async { completion(result) }
        }
    }

    /// Error text with everything NSError carries: description, domain, code, userInfo and underlying errors.
    static func describe(_ error: Error) -> String {
        let ns = error as NSError
        var parts = ["\(String(describing: error)) (\(ns.domain) \(ns.code)): \(ns.localizedDescription)"]
        let info = ns.userInfo.filter { $0.key != NSUnderlyingErrorKey }
        if !info.isEmpty { parts.append("userInfo: " + info.map { "\($0.key)=\($0.value)" }.sorted().joined(separator: ", ")) }
        var underlying = ns.userInfo[NSUnderlyingErrorKey] as? NSError
        while let u = underlying {
            parts.append("underlying: \(u.domain) \(u.code) \(u.localizedDescription)")
            underlying = u.userInfo[NSUnderlyingErrorKey] as? NSError
        }
        return parts.joined(separator: "; ")
    }
}

/// NEHotspotManager as a HotspotConfigTarget, so saving goes through HotspotTransaction.
@available(iOS 26.0, *)
extension NEHotspotManager: HotspotConfigTarget {
    var config: HotspotConfig {
        get {
            HotspotConfig(enabled: isEnabled, evaluation: evaluationProviderBundleIdentifier, authentication: authenticationProviderBundleIdentifier,
                          ssids: evaluatedSSIDs, safariDomains: safariDomains)
        }
        set {
            isEnabled = newValue.enabled
            evaluationProviderBundleIdentifier = newValue.evaluation
            authenticationProviderBundleIdentifier = newValue.authentication
            evaluatedSSIDs = newValue.ssids
            safariDomains = newValue.safariDomains
        }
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
