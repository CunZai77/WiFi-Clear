import Foundation

/// What a radio data source can deliver. The page reads these flags as `data.radio` and words the gaps itself.
struct RadioCapabilities {
    var scan = false      // nearby networks (SSID, BSSID, RSSI, channel)
    var signal = false    // RSSI of the current connection
    var channel = false   // channel / frequency of the current connection
    var rate = false      // negotiated link rate of the current connection
    var signalRelative = false  // 0...100 % relative strength (NEHotspotNetwork.signalStrength), not dBm
    var listChannel = true      // nearby rows carry a frequency (false for the hotspot extension list)

    var json: JSON { ["scan": scan, "signal": signal, "channel": channel, "rate": rate, "signalRelative": signalRelative, "listChannel": listChannel] }
}

/// Current-connection radio fields, in the units the Android bridge uses.
struct RadioReading {
    var rssi: Int?
    var frequency: Int?
    var linkSpeed: Int?
    var width: Int?
    var signalPercent: Int?
    var keys: [String] = []
}

/// Replaceable source of the readings that iOS's public API does not provide: nearby networks, signal, channel and
/// link rate. The default is `UnavailableRadioSource`; `MobileWiFiRadioSource` tries the system's own Wi-Fi framework
/// at run time. A future source (an external collector, a jailbreak or TrollStore helper) only has to conform here.
protocol RadioSource: AnyObject {
    /// Short identifier sent to the page and the self-check ("none", "mobilewifi", ...).
    var id: String { get }
    var capabilities: RadioCapabilities { get }
    /// Why the source cannot deliver data, as the system reported it; nil when it can.
    var unavailableReason: String? { get }
    /// Latest scan results as page rows (may be empty). Called on the main thread; must not block.
    var networks: [JSON] { get }
    /// Starts a scan; `done` runs on the main thread with nil or a system error text. Must not block.
    func scan(done: @escaping (String?) -> Void)
    /// Reads the current connection's radio fields. Called off the main thread; must return within about a second.
    func current() -> RadioReading?
}

/// "This device does not provide it": the public-API iOS build.
final class UnavailableRadioSource: RadioSource {
    let id = "none"
    let capabilities = RadioCapabilities()
    let unavailableReason: String?
    init(reason: String) { unavailableReason = reason }
    var networks: [JSON] { [] }
    func scan(done: @escaping (String?) -> Void) { DispatchQueue.main.async { done(self.unavailableReason) } }
    func current() -> RadioReading? { nil }
}

enum RadioSources {
    static let publicApiReason = "iOS public API: no Wi-Fi scan, RSSI, channel or link rate for third-party apps (fetchCurrent gives SSID, BSSID and security type only)"

    /// Picks the source once at start-up, on a background queue with a time limit, and never fails the app:
    /// any error leaves the unavailable source in place.
    static func choose(completion: @escaping (RadioSource, MobileWiFiProbe) -> Void) {
        DispatchQueue.global(qos: .utility).async {
            let probe = MobileWiFiProbe.run(timeout: 6)
            let source: RadioSource
            if let client = probe.client, probe.usable { source = MobileWiFiRadioSource(client: client, probe: probe) }
            else { source = HotspotRadioSource(reason: publicApiReason + (probe.summary.isEmpty ? "" : "; " + probe.summary)) }
            DispatchQueue.main.async { completion(source, probe) }
        }
    }
}
