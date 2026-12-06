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

struct HotspotReport: Codable, Equatable {
    static let maxNetworks = 200
    var version = 1
    var evaluation = HotspotProviderLog()
    var authentication = HotspotProviderLog()
    /// How the report reached the app: "app-group" or "keychain".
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

/// Where the extensions leave their report for the app. An App Group container when the signed app and extension
/// share one; otherwise a keychain item in a shared keychain access group (enterprise profiles usually allow
/// "TEAMID.*"). Without either, nothing can be shared and the app says so.
enum HotspotStore {
    static let fileName = "hotspot-report.json"
    static let keychainService = "cn.wificlear.hotspot-report"
    static let groupSuffix = "cn.wificlear.shared"

    static func appGroupURL() -> URL? {
        for group in OwnEntitlements.strings("com.apple.security.application-groups") {
            if let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) {
                return url.appendingPathComponent(fileName)
            }
        }
        return nil
    }

    /// A concrete keychain access group from the entitlement: "TEAMID.*" becomes "TEAMID.cn.wificlear.shared".
    static func keychainGroup() -> String? {
        let groups = OwnEntitlements.strings("keychain-access-groups")
        if let exact = groups.first(where: { $0.hasSuffix("." + groupSuffix) }) { return exact }
        if let wildcard = groups.first(where: { $0.hasSuffix(".*") }) { return String(wildcard.dropLast()) + groupSuffix }
        return nil
    }

    static var channelDescription: String {
        if appGroupURL() != nil { return "app-group" }
        if let g = keychainGroup() { return "keychain " + g.split(separator: ".").dropFirst().joined(separator: ".") }
        return "none (no application-groups or keychain-access-groups entitlement)"
    }

    static func read() -> HotspotReport? {
        if let url = appGroupURL(), let r = HotspotReport.decode(try? Data(contentsOf: url)) { return r }
        guard let group = keychainGroup() else { return nil }
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService,
                                    kSecAttrAccessGroup as String: group, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess else { return nil }
        return HotspotReport.decode(out as? Data)
    }

    @discardableResult
    static func write(_ report: HotspotReport) -> Bool {
        var r = report
        if let url = appGroupURL() {
            r.channel = "app-group"
            if let data = r.encoded(), (try? data.write(to: url, options: .atomic)) != nil { return true }
        }
        guard let group = keychainGroup() else { return false }
        r.channel = "keychain"
        guard let data = r.encoded() else { return false }
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService, kSecAttrAccessGroup as String: group]
        let update = SecItemUpdate(base as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if update == errSecSuccess { return true }
        var add = base
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    static func clear() {
        if let url = appGroupURL() { try? FileManager.default.removeItem(at: url) }
        if let group = keychainGroup() {
            SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService, kSecAttrAccessGroup as String: group] as CFDictionary)
        }
    }
}
