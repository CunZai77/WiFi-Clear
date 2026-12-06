import Foundation
import NetworkExtension

/// Shared by both hotspot extensions: turns a NEHotspotHelperCommand into a stored record. The extensions never
/// claim a network they do not handle: evaluation answers with confidence "none" and an empty filtered list, and
/// authentication answers "success" at once, so the system's own handling of the network does not change.
@available(iOS 26.0, *)
enum HotspotCommandLog {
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
        HotspotNetworkRecord(ssid: n.ssid, bssid: n.bssid, signal: n.signalStrength.isFinite ? n.signalStrength : nil, secure: n.isSecure)
    }

    /// Records the command in the shared report; `evaluation` picks the provider's log.
    static func note(_ command: NEHotspotHelperCommand, evaluation: Bool) {
        let now = Date().timeIntervalSince1970 * 1000
        var report = HotspotStore.read() ?? HotspotReport()
        let list = command.networkList.map { $0.map(record) }
        let network = command.network.map(record)
        if evaluation { report.evaluation.record(command: name(command.commandType), network: network, list: list, now: now) }
        else { report.authentication.record(command: name(command.commandType), network: network, list: list, now: now) }
        HotspotStore.write(report)
    }

    static func started(evaluation: Bool) {
        var report = HotspotStore.read() ?? HotspotReport()
        let now = Date().timeIntervalSince1970 * 1000
        if evaluation { report.evaluation.starts += 1; report.evaluation.lastStart = now }
        else { report.authentication.starts += 1; report.authentication.lastStart = now }
        HotspotStore.write(report)
    }
}
