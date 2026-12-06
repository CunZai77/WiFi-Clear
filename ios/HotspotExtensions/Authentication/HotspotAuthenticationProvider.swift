import ExtensionFoundation
import Foundation
import NetworkExtension

/// Hotspot authentication provider (networkextension "hotspot-provider", iOS 26). In the "auth-only" experiment the
/// current SSID is in NEHotspotManager.evaluatedSSIDs (pre-evaluated, so no evaluation provider is asked) and this
/// provider is the one the system can call for it: Authenticate when the network is joined, Maintain later. It
/// records the network it is given and answers "success" at once, so the connection behaves as without the app.
@main
final class HotspotAuthenticationProvider: NEHotspotAuthenticationProvider {
    required init() {
        HotspotCommandLog.launched(evaluation: false)
    }

    func start() async -> Bool {
        HotspotCommandLog.started(evaluation: false)
        return true
    }

    func stop(reason: NEProviderStopReason) async {
        HotspotCommandLog.logger.log("authentication stop(\(reason.rawValue, privacy: .public))")
    }

    func handleCommand(_ command: NEHotspotHelperCommand) async -> NEHotspotHelperResponse {
        HotspotCommandLog.begin(command, evaluation: false)
        let response = command.createResponse(.success)
        HotspotCommandLog.end(command, evaluation: false)
        return response
    }
}
