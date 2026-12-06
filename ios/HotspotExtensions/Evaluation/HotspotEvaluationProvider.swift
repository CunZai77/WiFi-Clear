import ExtensionFoundation
import Foundation
import NetworkExtension

/// Hotspot evaluation provider (networkextension "hotspot-provider", iOS 26). Used only in the "evaluation"
/// experiment. The system may send FilterScanList at any time and Evaluate when a network is joined; Apple DTS says
/// this provider needs the HotspotHelper entitlement and runs in a sandbox that cannot export scan results, so its
/// record may never reach the app: the Darwin counts still show whether it was called. It claims nothing.
@main
final class HotspotEvaluationProvider: NEHotspotEvaluationProvider {
    var localizedDisplayName: String

    required init() {
        localizedDisplayName = "WiFi Clear"
        HotspotCommandLog.launched(evaluation: true)
    }

    func start() async -> Bool {
        HotspotCommandLog.started(evaluation: true)
        return true
    }

    func stop(reason: NEProviderStopReason) async {
        HotspotCommandLog.logger.log("evaluation stop(\(reason.rawValue, privacy: .public))")
    }

    func handleCommand(_ command: NEHotspotHelperCommand) async -> NEHotspotHelperResponse {
        HotspotCommandLog.begin(command, evaluation: true)
        if command.commandType == .evaluate { command.network?.setConfidence(.none) }
        let response = command.createResponse(.success)
        if command.commandType == .filterScanList { response.setNetworkList([]) }
        if command.commandType == .evaluate, let network = command.network { response.setNetwork(network) }
        HotspotCommandLog.end(command, evaluation: true)
        return response
    }
}
