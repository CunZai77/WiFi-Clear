import Foundation
import Security

/// What the hotspot helper app extensions (iOS 26 NEHotspotEvaluationProvider / NEHotspotAuthenticationProvider)
/// saw, written by the extensions and read by the app. Compiled into the app, both extensions and the unit tests.
/// Only fields the system actually passed are stored: SSID, BSSID, signalStrength (0...1, a relative value, not
/// dBm) and isSecure. There is no channel, band or link rate in NEHotspotNetwork.
struct HotspotNetworkRecord: Codable, Equatable {
    var ssid: String
    var bssid: String
    var signal: Double?
    var secure: Bool?
    /// The other NEHotspotNetwork fields, as the system gave them (nil in records from older builds).
    var autoJoined: Bool?
    var justJoined: Bool?
    var chosenHelper: Bool?
    var securityType: Int?
}

struct HotspotProviderLog: Codable, Equatable {
    var starts = 0
    var lastStart: Double?
    var commands: [String: Int] = [:]
    var lastCommand: String?
    var lastCommandAt: Double?
    /// Latest network list (FilterScanList) or single network (Evaluate / Authenticate / Maintain).
    var lastList: [HotspotNetworkRecord] = []
    var lastListAt: Double?
    var lastListCommand: String?
    var lastNetwork: HotspotNetworkRecord?
    var lastNetworkAt: Double?

    /// Field names that carried a value in the latest records, for the self-check.
    var fields: [String] {
        let all = lastList + (lastNetwork.map { [$0] } ?? [])
        var out: [String] = []
        if all.contains(where: { !$0.ssid.isEmpty }) { out.append("ssid") }
        if all.contains(where: { !$0.bssid.isEmpty }) { out.append("bssid") }
        if all.contains(where: { $0.signal != nil }) { out.append("signalStrength") }
        if all.contains(where: { $0.secure != nil }) { out.append("isSecure") }
        return out
    }

    var commandCount: Int { commands.values.reduce(0, +) }

    mutating func record(command: String, network: HotspotNetworkRecord?, list: [HotspotNetworkRecord]?, now: Double) {
        commands[command, default: 0] += 1
        lastCommand = command
        lastCommandAt = now
        if let list {
            lastList = Array(list.prefix(HotspotReport.maxNetworks))
            lastListAt = now
            lastListCommand = command
        }
        if let network {
            lastNetwork = network
            lastNetworkAt = now
        }
    }
}

/// The entitlements a process really has after re-signing (read from its own signature at run time).
struct HotspotEntitlementSet: Codable, Equatable {
    static let appGroupsKey = "com.apple.security.application-groups"
    static let keychainGroupsKey = "keychain-access-groups"
    static let networkExtensionKey = "com.apple.developer.networking.networkextension"

    var readable = false
    var appGroups: [String] = []
    var keychainGroups: [String] = []
    var networkExtension: [String] = []

    static func current() -> HotspotEntitlementSet {
        HotspotEntitlementSet(readable: OwnEntitlements.value(networkExtensionKey).known,
                              appGroups: OwnEntitlements.strings(appGroupsKey).sorted(),
                              keychainGroups: OwnEntitlements.strings(keychainGroupsKey).sorted(),
                              networkExtension: OwnEntitlements.strings(networkExtensionKey).sorted())
    }
}

/// One extension's own record. Each extension writes only its own record, so the two never overwrite each other.
struct HotspotExtensionRecord: Codable, Equatable {
    var kind: String
    var log = HotspotProviderLog()
    var entitlements: HotspotEntitlementSet?
    var updatedAt: Double?
    /// Result of the previous write, per channel label ("app-group #1", "keychain #2"), as the extension saw it.
    var lastWrite: [String: Bool] = [:]
}

/// Both extensions' records as the app found them, and where each came from.
struct HotspotReport: Codable, Equatable {
    static let maxNetworks = 200
    var version = 2
    var evaluation = HotspotProviderLog()
    var authentication = HotspotProviderLog()
    var evaluationRecord: HotspotExtensionRecord?
    var authenticationRecord: HotspotExtensionRecord?
    /// Channel label each record was read from.
    var evaluationSource: String?
    var authenticationSource: String?
    /// Kept for older readers: the channel of the newer record.
    var channel: String?

    func encoded() -> Data? { try? JSONEncoder().encode(self) }
    static func decode(_ data: Data?) -> HotspotReport? {
        guard let data else { return nil }
        return try? JSONDecoder().decode(HotspotReport.self, from: data)
    }

    /// 0...1 signal strength as a whole percentage; nil when the system gave none (or an out-of-range value).
    static func percent(_ signal: Double?) -> Int? {
        guard let s = signal, s.isFinite, s >= 0, s <= 1 else { return nil }
        return Int((s * 100).rounded())
    }
}

/// Reads entitlements of the running process. SecTaskCopyValueForEntitlement is looked up at run time; when it
/// cannot be found the value is unknown (nil, known false).
enum OwnEntitlements {
    static func value(_ key: String) -> (known: Bool, value: Any?) {
        typealias Create = @convention(c) (CFAllocator?) -> UnsafeMutableRawPointer?
        typealias Copy = @convention(c) (UnsafeMutableRawPointer, CFString, UnsafeMutableRawPointer?) -> Unmanaged<AnyObject>?
        guard let handle = dlopen("/System/Library/Frameworks/Security.framework/Security", RTLD_LAZY),
              let c = dlsym(handle, "SecTaskCreateFromSelf"), let v = dlsym(handle, "SecTaskCopyValueForEntitlement") else { return (false, nil) }
        let create = unsafeBitCast(c, to: Create.self), copy = unsafeBitCast(v, to: Copy.self)
        guard let task = create(kCFAllocatorDefault) else { return (false, nil) }
        defer { Unmanaged<AnyObject>.fromOpaque(task).release() }
        return (true, copy(task, key as CFString, nil)?.takeRetainedValue())
    }

    static func strings(_ key: String) -> [String] {
        let v = value(key).value
        if let a = v as? [String] { return a }
        if let s = v as? String { return [s] }
        return []
    }
}

/// A place both the app and an extension may be able to reach, derived only from the entitlements the process
/// was really signed with (never from group names written in the project).
enum HotspotChannel: Equatable {
    case appGroup(String)
    case keychain(String)

    var group: String {
        switch self {
        case .appGroup(let g), .keychain(let g): return g
        }
    }
}

/// Deterministic channel rules shared by the app and the extensions (pure; unit-tested).
enum HotspotChannels {
    static let groupSuffix = "cn.wificlear.shared"

    /// Concrete keychain access groups: listed groups as they are, a wildcard "TEAMID.*" as
    /// "TEAMID.cn.wificlear.shared". Sorted, without duplicates.
    static func concreteKeychainGroups(_ entitlement: [String]) -> [String] {
        Array(Set(entitlement.compactMap { g -> String? in
            if g == "*" { return nil }
            if g.hasSuffix(".*") { return String(g.dropLast()) + groupSuffix }
            return g.contains("*") ? nil : g
        })).sorted()
    }

    /// Every channel in a fixed order: app groups sorted by name, then concrete keychain groups sorted by name.
    /// Writers write to all of them and readers read all of them and keep the newest record, so the two sides meet
    /// on whichever group they really share, even when re-signing gave them different lists.
    static func all(appGroups: [String], keychainGroups: [String]) -> [HotspotChannel] {
        Array(Set(appGroups)).sorted().map { .appGroup($0) } + concreteKeychainGroups(keychainGroups).map { .keychain($0) }
    }

    /// "app-group #2" / "keychain #1": position within its kind, 1-based, as shown on the self-check.
    static func label(_ channel: HotspotChannel, in list: [HotspotChannel]) -> String {
        switch channel {
        case .appGroup:
            let groups = list.filter { if case .appGroup = $0 { return true }; return false }
            return "app-group #\((groups.firstIndex(of: channel) ?? 0) + 1)"
        case .keychain:
            let groups = list.filter { if case .keychain = $0 { return true }; return false }
            return "keychain #\((groups.firstIndex(of: channel) ?? 0) + 1)"
        }
    }

    /// Masks a group name for display and copying: "ABCDE12345.com.example.shared" → "ABC***red".
    static func mask(_ s: String) -> String {
        s.count <= 6 ? "***" : String(s.prefix(3)) + "***" + String(s.suffix(3))
    }
}

/// Reads and writes extension records on every channel the process has.
enum HotspotStore {
    static let keychainService = "cn.wificlear.hotspot-report"
    static let probeKind = "app-probe"

    static func fileName(_ kind: String) -> String { "hotspot-\(kind).json" }

    static func channels(_ ent: HotspotEntitlementSet = .current()) -> [HotspotChannel] {
        HotspotChannels.all(appGroups: ent.appGroups, keychainGroups: ent.keychainGroups)
    }

    static func readData(kind: String, from channel: HotspotChannel) -> Data? {
        switch channel {
        case .appGroup(let g):
            guard let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: g) else { return nil }
            return try? Data(contentsOf: dir.appendingPathComponent(fileName(kind)))
        case .keychain(let g):
            let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService,
                                        kSecAttrAccount as String: kind, kSecAttrAccessGroup as String: g,
                                        kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
            var out: CFTypeRef?
            return SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess ? out as? Data : nil
        }
    }

    /// Writes and returns a short result: "ok", or why not.
    @discardableResult
    static func writeData(_ data: Data, kind: String, to channel: HotspotChannel) -> String {
        switch channel {
        case .appGroup(let g):
            guard let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: g) else { return "no container" }
            do { try data.write(to: dir.appendingPathComponent(fileName(kind)), options: .atomic); return "ok" }
            catch { return "write failed (\((error as NSError).code))" }
        case .keychain(let g):
            let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService,
                                       kSecAttrAccount as String: kind, kSecAttrAccessGroup as String: g]
            let update = SecItemUpdate(base as CFDictionary, [kSecValueData as String: data] as CFDictionary)
            if update == errSecSuccess { return "ok" }
            var add = base
            add[kSecValueData as String] = data
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
            let status = SecItemAdd(add as CFDictionary, nil)
            return status == errSecSuccess ? "ok" : "OSStatus \(status == errSecItemNotFound ? update : status)"
        }
    }

    static func delete(kind: String, from channel: HotspotChannel) {
        switch channel {
        case .appGroup(let g):
            if let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: g) {
                try? FileManager.default.removeItem(at: dir.appendingPathComponent(fileName(kind)))
            }
        case .keychain(let g):
            SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService,
                           kSecAttrAccount as String: kind, kSecAttrAccessGroup as String: g] as CFDictionary)
        }
    }

    /// The newest record of one extension across all channels, and the label of the channel it came from.
    static func newestRecord(kind: String, channels list: [HotspotChannel]) -> (HotspotExtensionRecord, String)? {
        var best: (HotspotExtensionRecord, String)?
        for channel in list {
            guard let data = readData(kind: kind, from: channel),
                  let r = try? JSONDecoder().decode(HotspotExtensionRecord.self, from: data) else { continue }
            if best == nil || (r.updatedAt ?? 0) > (best?.0.updatedAt ?? 0) { best = (r, HotspotChannels.label(channel, in: list)) }
        }
        return best
    }

    /// Extension side: the newest copy of its own record, so counts continue across launches.
    static func ownRecord(kind: String) -> HotspotExtensionRecord {
        newestRecord(kind: kind, channels: channels())?.0 ?? HotspotExtensionRecord(kind: kind)
    }

    /// Extension side: writes the record to every channel it has; returns per-channel results.
    @discardableResult
    static func writeEverywhere(_ record: HotspotExtensionRecord) -> [String: String] {
        let list = channels()
        guard let data = try? JSONEncoder().encode(record) else { return [:] }
        var out: [String: String] = [:]
        for channel in list { out[HotspotChannels.label(channel, in: list)] = writeData(data, kind: record.kind, to: channel) }
        return out
    }

    /// App side: both records, newest copy of each.
    static func read() -> HotspotReport? {
        let list = channels()
        let e = newestRecord(kind: "evaluation", channels: list), a = newestRecord(kind: "authentication", channels: list)
        guard e != nil || a != nil else { return nil }
        var r = HotspotReport()
        r.evaluationRecord = e?.0; r.evaluationSource = e?.1; r.evaluation = e?.0.log ?? HotspotProviderLog()
        r.authenticationRecord = a?.0; r.authenticationSource = a?.1; r.authentication = a?.0.log ?? HotspotProviderLog()
        r.channel = ((a?.0.updatedAt ?? 0) >= (e?.0.updatedAt ?? 0) ? a?.1 : e?.1)
        return r
    }

    /// App side: writes a small probe to every channel and reads it back.
    static func appProbe() -> [(label: String, group: String, result: String)] {
        let list = channels()
        let stamp = "\(Date().timeIntervalSince1970)"
        let data = Data(stamp.utf8)
        return list.map { channel in
            let label = HotspotChannels.label(channel, in: list)
            var result = writeData(data, kind: probeKind, to: channel)
            if result == "ok" { result = readData(kind: probeKind, from: channel) == data ? "write+read ok" : "written, read back differs" }
            return (label, channel.group, result)
        }
    }

    static var channelDescription: String {
        let list = channels()
        return list.isEmpty ? "none (no application-groups or keychain-access-groups entitlement)" : list.map { HotspotChannels.label($0, in: list) }.joined(separator: ", ")
    }

    static func clear() {
        for channel in channels() {
            delete(kind: "evaluation", from: channel)
            delete(kind: "authentication", from: channel)
        }
    }
}

/// Darwin notifications that need no shared container: each extension posts one per event and keeps a count with
/// notify_set_state, so the app can read how often each event happened even if it was not running in the foreground.
/// The state holds (count << 32) | (Unix seconds of the last event). notifyd keeps a name's state while some process
/// is registered for it; the app registers for every name while it runs, so counts made while the app is alive
/// (also in the background) survive. If the app was not running at all they can be lost (shown on the self-check).
enum HotspotSignal {
    static let prefix = "cn.wificlear.hotspot."
    static let events = ["evaluation.launch", "evaluation.command", "evaluation.done",
                         "authentication.launch", "authentication.command", "authentication.done"]

    static func pack(count: UInt64, seconds: UInt64) -> UInt64 { (count << 32) | (seconds & 0xFFFF_FFFF) }
    static func unpack(_ state: UInt64) -> (count: Int, seconds: UInt64) { (Int(state >> 32), state & 0xFFFF_FFFF) }

    private typealias RegisterCheck = @convention(c) (UnsafePointer<CChar>, UnsafeMutablePointer<Int32>) -> UInt32
    private typealias GetState = @convention(c) (Int32, UnsafeMutablePointer<UInt64>) -> UInt32
    private typealias SetState = @convention(c) (Int32, UInt64) -> UInt32
    private typealias Post = @convention(c) (UnsafePointer<CChar>) -> UInt32

    private struct API { let register: RegisterCheck; let get: GetState; let set: SetState; let post: Post }
    private static let api: API? = {
        let all = UnsafeMutableRawPointer(bitPattern: -2) // RTLD_DEFAULT
        guard let r = dlsym(all, "notify_register_check"), let g = dlsym(all, "notify_get_state"),
              let s = dlsym(all, "notify_set_state"), let p = dlsym(all, "notify_post") else { return nil }
        return API(register: unsafeBitCast(r, to: RegisterCheck.self), get: unsafeBitCast(g, to: GetState.self),
                   set: unsafeBitCast(s, to: SetState.self), post: unsafeBitCast(p, to: Post.self))
    }()

    private static let lock = NSLock()
    private static var tokens: [String: Int32] = [:]

    static var available: Bool { api != nil }

    /// Registers once per process and keeps the token, so the name's state stays alive while the process runs.
    private static func token(_ event: String) -> Int32? {
        guard let api else { return nil }
        lock.lock(); defer { lock.unlock() }
        if let t = tokens[event] { return t }
        var t: Int32 = 0
        guard (prefix + event).withCString({ api.register($0, &t) }) == 0 else { return nil }
        tokens[event] = t
        return t
    }

    static func registerAll() { events.forEach { _ = token($0) } }

    /// Extension side: count the event and post it.
    static func bump(_ event: String) {
        guard let api, let t = token(event) else { return }
        var state: UInt64 = 0
        _ = api.get(t, &state)
        let next = pack(count: UInt64(unpack(state).count + 1), seconds: UInt64(Date().timeIntervalSince1970))
        _ = api.set(t, next)
        _ = (prefix + event).withCString { api.post($0) }
    }

    /// App side: count and last time (ms) of an event since the last reset.
    static func read(_ event: String) -> (count: Int, lastMs: Double?) {
        guard let api, let t = token(event) else { return (0, nil) }
        var state: UInt64 = 0
        _ = api.get(t, &state)
        let u = unpack(state)
        return (u.count, u.count > 0 ? Double(u.seconds) * 1000 : nil)
    }

    static func reset() {
        guard let api else { return }
        for e in events { if let t = token(e) { _ = api.set(t, 0) } }
    }
}

/// The two NEHotspotManager experiments and the evaluatedSSIDs bookkeeping (pure; unit-tested).
///
/// Apple: "The system doesn't call NEHotspotEvaluationProvider to evaluate any Wi-Fi network whose SSID is found in
/// this array" (at most two SSIDs). Apple DTS: without the HotspotHelper entitlement, do not implement an evaluation
/// provider, implement an authentication provider and "put the SSIDs you support in the evaluatedSSIDs property".
enum HotspotMode: String {
    /// Authentication extension only, current SSID in evaluatedSSIDs.
    case authOnly = "auth-only"
    /// Both extensions, evaluatedSSIDs without our entries: the evaluation extension is asked about every network.
    case evaluation = "evaluation"
    /// Both extensions and the current SSID in evaluatedSSIDs (the test build 3 configuration, which saved).
    case bothListed = "both-listed"

    /// Whether the mode puts the current SSID into evaluatedSSIDs.
    var listsCurrent: Bool { self != .evaluation }
}

/// The saved NEHotspotManager fields that can matter to its validation.
struct HotspotConfig: Codable, Equatable {
    var enabled = false
    var evaluation: String?
    var authentication: String?
    var ssids: [String] = []
    var safariDomains: [String] = []

    var isDefault: Bool { !enabled && evaluation == nil && authentication == nil && ssids.isEmpty && safariDomains.isEmpty }

    /// Short text for the self-check and the copied report (SSIDs counted, never named).
    var summary: String {
        let e: String = evaluation == nil ? "none" : "set"
        let a: String = authentication == nil ? "none" : "set"
        return "isEnabled=\(enabled), evaluationProvider=\(e), authenticationProvider=\(a), evaluatedSSIDs=\(ssids.count), safariDomains=\(safariDomains.count)"
    }
}

/// Something that holds a HotspotConfig (NEHotspotManager in the app, a fake in the tests).
protocol HotspotConfigTarget: AnyObject {
    var config: HotspotConfig { get set }
}

enum HotspotTransaction {
    /// Sets `new` and saves. On failure the previous values are put back and the saved configuration is loaded
    /// again, so nothing unsaved stays in memory. Returns nil on success or the error.
    static func save(_ target: HotspotConfigTarget, _ new: HotspotConfig,
                     load: () async throws -> Void, save: () async throws -> Void) async -> Error? {
        let previous = target.config
        target.config = new
        do {
            try await save()
            return nil
        } catch {
            target.config = previous
            try? await load()
            return error
        }
    }

    /// This app's own records (mode and the evaluatedSSIDs entries it added) change only after a successful save.
    static func commit(previous: (mode: String?, ours: [String]?), planned: (mode: String?, ours: [String]), saved: Bool) -> (mode: String?, ours: [String]?) {
        saved ? (planned.mode, planned.ours) : previous
    }

    /// The experiment a saved configuration corresponds to, from the system's values (not from this app's notes).
    static func mode(of c: HotspotConfig, currentSSID: String?) -> String {
        guard c.enabled else { return "off" }
        let listed = currentSSID.map { c.ssids.contains($0) } ?? false
        switch (c.evaluation != nil, c.authentication != nil) {
        case (true, true): return listed ? HotspotMode.bothListed.rawValue : HotspotMode.evaluation.rawValue
        case (false, true): return listed ? HotspotMode.authOnly.rawValue : "auth-only (current SSID not listed)"
        case (true, false): return "evaluation-only"
        case (false, false): return "enabled without providers"
        }
    }

    /// The configurations the matrix tries, in order (see the README / COVERAGE notes).
    static func matrix(evaluation: String?, authentication: String?, current: String?) -> [(id: String, title: String, config: HotspotConfig?)] {
        let listed = current.map { [$0] }
        func c(_ e: String?, _ a: String?, _ l: [String]?, enabled: Bool = true) -> HotspotConfig? {
            guard let l else { return nil }
            return HotspotConfig(enabled: enabled, evaluation: e, authentication: a, ssids: l)
        }
        return [("a", "authentication only, list empty", c(nil, authentication, [])),
                ("b", "authentication only, current SSID listed (experiment A)", c(nil, authentication, listed)),
                ("c", "both, list empty (experiment B)", c(evaluation, authentication, [])),
                ("d", "both, current SSID listed (experiment C, test build 3)", c(evaluation, authentication, listed)),
                ("e", "evaluation only, list empty", c(evaluation, nil, [])),
                ("f", "authentication only, current SSID listed, isEnabled=false", c(nil, authentication, listed, enabled: false)),
                ("g", "both, current SSID listed, safariDomains=[apple.com]", c(evaluation, authentication, listed).map { var x = $0; x.safariDomains = ["apple.com"]; return x })]
    }
}

/// The configuration matrix run (pure apart from the injected calls; unit-tested with a fake manager).
enum HotspotMatrix {
    struct Calls {
        var load: () async throws -> Void
        var save: () async throws -> Void
        var remove: () async throws -> Void
        var describe: (Error) -> String
    }
    struct Outcome {
        var lines: [String]
        /// nil when the configuration from before the run is back; else what went wrong.
        var restoreFailure: String?
    }

    /// Whether the configuration read back after restoring is the one from before. A configuration that was not
    /// enabled counts as restored when it is still not enabled: it is restored with removeFromPreferences (as the
    /// "turn off" button does), and the system may then report the providers as unset.
    static func restored(before: HotspotConfig, after: HotspotConfig) -> Bool {
        before.enabled ? after == before : !after.enabled
    }

    /// Restores `before`: removeFromPreferences when it was not enabled (the same call as "turn off", which the
    /// system accepts; saving isEnabled=false with providers set was refused with configurationInvalid on a
    /// phone), else saves it. Then loads and compares.
    static func restore(_ target: HotspotConfigTarget, before: HotspotConfig, calls: Calls) async -> (line: String, failure: String?) {
        try? await calls.load()
        var step: String
        if !before.enabled {
            do { try await calls.remove(); step = "removeFromPreferences ok" }
            catch { return ("restore: removeFromPreferences FAILED " + calls.describe(error), "removeFromPreferences failed: " + calls.describe(error)) }
        } else {
            if let error = await HotspotTransaction.save(target, before, load: calls.load, save: calls.save) {
                return ("restore: saveToPreferences FAILED " + calls.describe(error), "saveToPreferences failed: " + calls.describe(error))
            }
            step = "saveToPreferences ok"
        }
        do { try await calls.load() } catch {
            return ("restore: \(step), but loading it back FAILED " + calls.describe(error), "could not load the configuration back")
        }
        let now = target.config
        if restored(before: before, after: now) { return ("restore: \(step); read back matches before", nil) }
        return ("restore: \(step), but read back differs from before: " + now.summary, "read back differs from before")
    }

    /// Saves each case in turn, records the result, then restores. Without a current SSID nothing is run.
    static func run(_ target: HotspotConfigTarget, cases: [(id: String, title: String, config: HotspotConfig?)], hasCurrentSSID: Bool,
                    available: (HotspotConfig, String) -> Bool, calls: Calls, stamp: String) async -> Outcome {
        guard hasCurrentSSID else {
            return Outcome(lines: ["matrix \(stamp): not run, no current Wi-Fi name (connect to Wi-Fi and allow precise location first)"],
                           restoreFailure: nil)
        }
        var lines: [String] = []
        do { try await calls.load() } catch {
            return Outcome(lines: ["matrix \(stamp): not run, loadFromPreferences failed: " + calls.describe(error)], restoreFailure: nil)
        }
        let before = target.config
        lines.append("matrix \(stamp); before: \(before.summary)")
        for item in cases {
            guard let config = item.config else { lines.append("\(item.id) \(item.title): skipped (no current Wi-Fi name)"); continue }
            guard available(config, item.id) else { lines.append("\(item.id) \(item.title): skipped (extension missing from this build)"); continue }
            try? await calls.load()
            let error = await HotspotTransaction.save(target, config, load: calls.load, save: calls.save)
            var line = "\(item.id) \(item.title): " + (error.map { "FAILED " + calls.describe($0) } ?? "saved")
            if error == nil {
                try? await calls.load()
                line += "; read back: " + target.config.summary
            }
            lines.append(line)
        }
        let r = await restore(target, before: before, calls: calls)
        lines.append(r.line)
        try? await calls.load()
        lines.append("after: " + target.config.summary)
        if let failure = r.failure {
            lines.append("WARNING: the configuration from before the matrix was NOT restored (\(failure)); nothing else was changed. Use the turn-off button (停用) to switch the hotspot extensions off.")
        }
        return Outcome(lines: lines, restoreFailure: r.failure)
    }
}

/// Counts per configuration: each time the saved mode changes (or counters are reset) the counts at that moment
/// are noted, so the counts that happened while a mode was in effect are the difference to the next note.
struct HotspotCountSegment: Codable, Equatable {
    var mode: String
    var at: Double
    var counts: [String: Int]

    static func perMode(_ segments: [HotspotCountSegment], now: [String: Int]) -> [(mode: String, at: Double, deltas: [String: Int])] {
        segments.enumerated().map { i, seg in
            let end = i + 1 < segments.count ? segments[i + 1].counts : now
            var d: [String: Int] = [:]
            for (k, v) in end { d[k] = max(0, v - (seg.counts[k] ?? 0)) }
            return (seg.mode, seg.at, d)
        }
    }
}

/// Whether an event happened since the last Wi-Fi reconnect (pure; unit-tested). With the counts noted at the
/// reconnect the number is exact; without them (reconnect seen only through the link's change time) "≥1".
enum HotspotSignalSince {
    static func text(count: Int, lastMs: Double?, reconnectAt: Double, countAtReconnect: Int?) -> String {
        guard let lastMs, lastMs >= reconnectAt, count > 0 else { return "0 since reconnect" + (lastMs.map { _ in " (earlier ones before it)" } ?? "") }
        if let before = countAtReconnect, count >= before { return "\(max(1, count - before)) since reconnect" }
        return "≥1 since reconnect"
    }
}

/// application-identifier in a signature against the bundle's ID: "match" (TEAMID.bundleid), "wildcard" (TEAMID.*
/// or a matching prefix wildcard), "mismatch" (another ID, e.g. the app's copied onto an extension) or "missing".
enum HotspotSigning {
    static func appIdentifier(_ value: String?, bundleId: String) -> String {
        guard let value, let dot = value.firstIndex(of: ".") else { return "missing" }
        let id = String(value[value.index(after: dot)...])
        if id == bundleId { return "match" }
        if id == "*" { return "wildcard" }
        if id.hasSuffix(".*"), bundleId.hasPrefix(String(id.dropLast())) { return "wildcard" }
        return "mismatch"
    }
}

enum HotspotSSIDPlan {
    static let maxSSIDs = 2

    /// The evaluatedSSIDs to save for a mode. Entries this app added before (`ours`) are removed; entries it did not
    /// add are kept. In auth-only mode the current SSID is added (and becomes the only entry in `ours`).
    static func apply(mode: HotspotMode, current: String?, list: [String], ours: [String]) -> (list: [String], ours: [String], error: String?) {
        var kept = list.filter { !ours.contains($0) }
        guard mode.listsCurrent else { return (kept, [], nil) }
        guard let ssid = current, !ssid.isEmpty else { return (kept, [], "no current Wi-Fi name (connect to Wi-Fi and allow precise location)") }
        if kept.contains(ssid) { return (kept, [], nil) }
        guard kept.count < maxSSIDs else { return (kept, [], "evaluatedSSIDs already holds \(kept.count) entries this app did not add (limit \(maxSSIDs))") }
        kept.append(ssid)
        return (kept, [ssid], nil)
    }

    /// Test builds 2 and 3 put the then-current SSID into evaluatedSSIDs together with the evaluation provider and
    /// kept no record of it. Such a configuration (no record, evaluation provider set) loses the current SSID;
    /// other entries stay.
    static func migrateLegacy(list: [String], current: String?, recorded: Bool, evaluationProviderSet: Bool) -> (list: [String], removed: [String]) {
        guard !recorded, evaluationProviderSet, let ssid = current, !ssid.isEmpty, list.contains(ssid) else { return (list, []) }
        return (list.filter { $0 != ssid }, [ssid])
    }
}
