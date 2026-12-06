import Foundation
import NetworkExtension
import os

/// Shared by both hotspot extensions. Every event goes three ways, so the app can tell "never called", "called but
/// could not share data" and "crashed" apart:
/// - a Darwin notification with a count (HotspotSignal), which needs no shared container;
/// - os_log under subsystem cn.wificlear.app.ios.hotspot (Console on a Mac or a sysdiagnose; the app cannot read
///   another process's log on iOS);
/// - the extension's own record, written to every app group and keychain group it was signed with.
/// The extensions never take over a network: evaluation answers with confidence "none" and an empty filtered list,
/// and authentication answers "success" at once.
@available(iOS 26.0, *)
enum HotspotCommandLog {
    static let logger = Logger(subsystem: "cn.wificlear.app.ios.hotspot", category: "extension")

    static func kind(_ evaluation: Bool) -> String { evaluation ? "evaluation" : "authentication" }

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

    static func record(_ n: NEHotspotNetwork) -> HotspotNetworkRecord {
        HotspotNetworkRecord(ssid: n.ssid, bssid: n.bssid, signal: n.signalStrength.isFinite ? n.signalStrength : nil, secure: n.isSecure,
                             autoJoined: n.didAutoJoin, justJoined: n.didJustJoin, chosenHelper: n.isChosenHelper,
                             securityType: n.securityType.rawValue)
    }

    /// Process launch (the provider's init).
    static func launched(evaluation: Bool) {
        HotspotSignal.bump(kind(evaluation) + ".launch")
        logger.log("\(kind(evaluation), privacy: .public) launched")
    }

    static func started(evaluation: Bool) {
        logger.log("\(kind(evaluation), privacy: .public) start()")
        update(evaluation: evaluation) { r, now in r.log.starts += 1; r.log.lastStart = now }
    }

    /// Callback entry: counted before anything else can fail.
    static func begin(_ command: NEHotspotHelperCommand, evaluation: Bool) {
        HotspotSignal.bump(kind(evaluation) + ".command")
        let type = name(command.commandType)
        logger.log("\(kind(evaluation), privacy: .public) command \(type, privacy: .public): networks=\(command.networkList?.count ?? -1, privacy: .public), network=\(command.network != nil, privacy: .public)")
        let list = command.networkList.map { $0.map(record) }
        let network = command.network.map(record)
        update(evaluation: evaluation) { r, now in r.log.record(command: type, network: network, list: list, now: now) }
    }

    /// Callback end, just before the response is returned.
    static func end(_ command: NEHotspotHelperCommand, evaluation: Bool) {
        HotspotSignal.bump(kind(evaluation) + ".done")
        logger.log("\(kind(evaluation), privacy: .public) command \(name(command.commandType), privacy: .public) answered")
    }

    private static func update(evaluation: Bool, _ change: (inout HotspotExtensionRecord, Double) -> Void) {
        let now = Date().timeIntervalSince1970 * 1000
        var record = HotspotStore.ownRecord(kind: kind(evaluation))
        record.entitlements = HotspotEntitlementSet.current()
        record.updatedAt = now
        change(&record, now)
        let results = HotspotStore.writeEverywhere(record)
        // The result of this write is stored with the next one; the log has it now.
        logger.log("\(kind(evaluation), privacy: .public) wrote record: \(results.map { "\($0.key)=\($0.value)" }.sorted().joined(separator: ", "), privacy: .public)")
        if !results.isEmpty {
            var next = record
            next.lastWrite = results.mapValues { $0 == "ok" }
            HotspotStore.writeEverywhere(next)
        }
    }
}
