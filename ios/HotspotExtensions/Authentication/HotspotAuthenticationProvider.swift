import ExtensionFoundation
import Foundation
import NetworkExtension

/// Hotspot authentication provider (networkextension "hotspot-provider", iOS 26). It is only called for networks
/// listed in NEHotspotManager.evaluatedSSIDs (the user adds the current network from the self-check page), when the
/// network is joined (Authenticate) and later while it stays joined (Maintain). It records the network it is given
/// and answers "success" at once, which leaves the connection as it would be without the app.
@main
final class HotspotAuthenticationProvider: NEHotspotAuthenticationProvider {
    required init() {}

    func start() async -> Bool {
        HotspotCommandLog.started(evaluation: false)
        return true
    }

    func stop(reason: NEProviderStopReason) async {}

    func handleCommand(_ command: NEHotspotHelperCommand) async -> NEHotspotHelperResponse {
        HotspotCommandLog.note(command, evaluation: false)
        return command.createResponse(.success)
    }
}
