import ExtensionFoundation
import Foundation
import NetworkExtension

/// Hotspot evaluation provider (networkextension "hotspot-provider", iOS 26). The system may send FilterScanList
/// at any time (typically while Settings > Wi-Fi is open) and Evaluate when a network is joined. The provider only
/// records what it is given and claims nothing.
@main
final class HotspotEvaluationProvider: NEHotspotEvaluationProvider {
    var localizedDisplayName: String

    required init() {
        localizedDisplayName = "WiFi Clear"
    }

    func start() async -> Bool {
        HotspotCommandLog.started(evaluation: true)
        return true
    }

    func stop(reason: NEProviderStopReason) async {}

    func handleCommand(_ command: NEHotspotHelperCommand) async -> NEHotspotHelperResponse {
        HotspotCommandLog.note(command, evaluation: true)
        if command.commandType == .evaluate { command.network?.setConfidence(.none) }
        let response = command.createResponse(.success)
        if command.commandType == .filterScanList { response.setNetworkList([]) }
        if command.commandType == .evaluate, let network = command.network { response.setNetwork(network) }
        return response
    }
}
