import CoreLocation
import Foundation
import Network
import NetworkExtension
import UIKit

/// Builds the `window.onNativeData` payload the page expects from the Android bridge, from what iOS exposes:
/// NWPathMonitor (Wi-Fi path), getifaddrs / routing table / resolver (IP, gateway, DNS), NEHotspotNetwork
/// (SSID / BSSID, with the Access WiFi Information entitlement and location permission) and the radio source
/// (nearby networks, RSSI, channel, link rate; unavailable on the public API).
final class WifiState: NSObject, CLLocationManagerDelegate {
    struct Identity {
        let ssid: String; let bssid: String; let security: String
        /// Every NEHotspotNetwork property as fetchCurrent returned it (Apple: only SSID, BSSID and security type
        /// are filled in; the self-check shows what this phone actually returns).
        let fields: JSON
    }

    var onChange: (() -> Void)?
    var radio: RadioSource = UnavailableRadioSource(reason: RadioSources.publicApiReason)
    var radioProbe: MobileWiFiProbe?
    private(set) var identity: Identity?
    /// "off", "enabled" or "unsupported": whether the hotspot extensions are switched on (shown on the pages).
    static var hotspotState = "off"
    private(set) var identityNote = "not read yet"
    private(set) var lastReading: RadioReading?
    private(set) var wifiPath: Network.NWPath?
    private(set) var locationServices = true
    private let monitor = NWPathMonitor(requiredInterfaceType: .wifi)
    private let location = CLLocationManager()
    private var fetching = false
    private var lastFetch = Date.distantPast
    private var readingBusy = false
    private(set) lazy var oui: OuiTable? = {
        guard let url = Bundle.main.resourceURL?.appendingPathComponent("assets/oui.tsv"), let text = try? String(contentsOf: url, encoding: .utf8) else { return nil }
        return OuiTable.read(text)
    }()

    /// The last Wi-Fi reconnect this app saw while running (ms since 1970 and how it was seen), kept across launches.
    private static let reconnectKey = "hotspot.lastReconnect"
    static var lastReconnect: (at: Double, how: String)? {
        guard let d = UserDefaults.standard.dictionary(forKey: reconnectKey), let at = d["at"] as? Double, let how = d["how"] as? String else { return nil }
        return (at, how)
    }
    static func noteReconnect(_ how: String) {
        UserDefaults.standard.set(["at": Date().timeIntervalSince1970 * 1000, "how": how, "counts": HotspotManagerControl.currentCounts()], forKey: reconnectKey)
    }
    /// The extension counts when the app saw the last reconnect.
    static var countsAtReconnect: [String: Int]? {
        UserDefaults.standard.dictionary(forKey: reconnectKey)?["counts"] as? [String: Int]
    }

    /// The newest reconnect known: one seen by this app, or en0's last link change (if_data.ifi_lastchange), which
    /// also covers a rejoin while the app was not running. ifi_lastchange is read as seconds since boot when it is
    /// smaller than 10^9 (recent kernels), else as seconds since 1970.
    static func reconnectTime() -> (at: Double, how: String)? {
        var best = lastReconnect
        if let raw = Probes.wifiLinkLastChange(), raw > 0 {
            let at: Double = raw < 1e9 ? (Date().timeIntervalSince1970 - (ProcessInfo.processInfo.systemUptime - raw)) * 1000 : raw * 1000
            if at <= Date().timeIntervalSince1970 * 1000 + 60_000, best == nil || at > best!.at { best = (at, "en0 ifi_lastchange (raw \(Int(raw)))") }
        }
        return best
    }

    func start() {
        location.delegate = self
        monitor.pathUpdateHandler = { [weak self] path in
            DispatchQueue.main.async {
                if let before = self?.wifiPath, before.status != .satisfied, path.status == .satisfied {
                    WifiState.noteReconnect("NWPathMonitor: Wi-Fi path became satisfied")
                }
                self?.wifiPath = path
                self?.refreshIdentity(force: true)
                self?.onChange?()
            }
        }
        monitor.start(queue: DispatchQueue(label: "cn.wificlear.path"))
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let enabled = CLLocationManager.locationServicesEnabled()
            _ = self?.oui
            DispatchQueue.main.async { self?.locationServices = enabled; self?.onChange?() }
        }
    }

    var authorization: CLAuthorizationStatus { location.authorizationStatus }
    var permission: Bool {
        let s = location.authorizationStatus
        return (s == .authorizedWhenInUse || s == .authorizedAlways) && location.accuracyAuthorization == .fullAccuracy
    }

    /// Asks for location (needed for the Wi-Fi name); when already refused, opens the app's settings page.
    func requestPermission() {
        switch location.authorizationStatus {
        case .notDetermined: location.requestWhenInUseAuthorization()
        case .authorizedWhenInUse, .authorizedAlways:
            if location.accuracyAuthorization != .fullAccuracy {
                location.requestTemporaryFullAccuracyAuthorization(withPurposeKey: "WiFiName")
            }
        default:
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        DispatchQueue.main.async {
            self.refreshIdentity(force: true)
            self.onChange?()
        }
    }

    var wifiConnected: Bool {
        if wifiPath?.status == .satisfied { return true }
        return Probes.wifiAddress() != nil
    }

    /// NEHotspotNetwork.fetchCurrent, at most every 2 s unless forced.
    func refreshIdentity(force: Bool = false) {
        guard !fetching, force || Date().timeIntervalSince(lastFetch) > 2 else { return }
        fetching = true
        lastFetch = Date()
        NEHotspotNetwork.fetchCurrent { [weak self] network in
            DispatchQueue.main.async {
                guard let self else { return }
                self.fetching = false
                let before = self.identity?.bssid
                if let network, !network.ssid.isEmpty {
                    let security: String
                    switch network.securityType {
                    case .open: security = ""
                    case .WEP: security = "[WEP]"
                    case .personal: security = "[RSN-PSK]"
                    case .enterprise: security = "[RSN-EAP]"
                    default: security = "?"
                    }
                    self.identity = Identity(ssid: network.ssid, bssid: ProbeConfig.normalizeMac(network.bssid), security: security, fields: WifiState.fields(network))
                    self.identityNote = "fetchCurrent returned the current network"
                } else {
                    self.identity = nil
                    self.identityNote = network == nil ? "fetchCurrent returned nil (entitlement, location permission or Wi-Fi missing)" : "fetchCurrent returned an empty SSID"
                }
                if let before, let now = self.identity?.bssid, before != now { WifiState.noteReconnect("fetchCurrent: BSSID changed") }
                if before != self.identity?.bssid { self.onChange?() }
            }
        }
    }

    static func securityName(_ t: NEHotspotNetworkSecurityType) -> String {
        switch t {
        case .open: return "open"
        case .WEP: return "WEP"
        case .personal: return "personal"
        case .enterprise: return "enterprise"
        case .unknown: return "unknown"
        @unknown default: return "raw \(t.rawValue)"
        }
    }

    /// All readable NEHotspotNetwork properties of a fetchCurrent result.
    static func fields(_ n: NEHotspotNetwork) -> JSON {
        ["signalStrength": n.signalStrength.isFinite ? n.signalStrength : -1, "isSecure": n.isSecure, "didAutoJoin": n.didAutoJoin,
         "didJustJoin": n.didJustJoin, "isChosenHelper": n.isChosenHelper, "securityType": "\(securityName(n.securityType)) (\(n.securityType.rawValue))"]
    }

    /// Reads the radio source's current values off the main thread.
    func refreshReading() {
        guard !readingBusy else { return }
        readingBusy = true
        let source = radio
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let reading = source.current()
            DispatchQueue.main.async { self?.lastReading = reading; self?.readingBusy = false }
        }
    }

    static var deviceModel: String {
        var info = utsname()
        uname(&info)
        let bytes = withUnsafeBytes(of: &info.machine) { raw in Array(raw) }
        return String(decoding: bytes.prefix(while: { byte in byte != 0 }), as: UTF8.self)
    }

    /// The page payload; the slow parts (routing table, resolver) run off the main thread.
    func snapshot(scanState: String, message: String, completion: @escaping (JSON) -> Void) {
        refreshIdentity()
        refreshReading()
        let identity = self.identity, reading = lastReading, path = wifiPath, permission = self.permission, services = locationServices
        let radio = self.radio, oui = self.oui
        let hotspot = radio as? HotspotRadioSource
        hotspot?.reload()
        let networks = radio.networks
        let relative = identity.flatMap { id in hotspot?.signalPercent(bssid: id.bssid) }
        let hotspotState = WifiState.hotspotState
        let capsBase = radio.capabilities.json, radioId = radio.id
        DispatchQueue.global(qos: .userInitiated).async {
            let address = Probes.wifiAddress()
            let connected = path?.status == .satisfied || address != nil
            var root: JSON = ["permission": permission, "locationEnabled": services, "wifiEnabled": true, "scanState": scanState,
                              "message": message, "sampleTime": Clock.wallMs]
            var caps = capsBase
            caps["platform"] = "ios"; caps["source"] = radioId; caps["hotspot"] = hotspotState
            root["radio"] = caps
            root["networks"] = networks.map { n -> JSON in
                var row = n
                if let oui, let b = n["bssid"] as? String { oui.identity(into: &row, bssid: b) }
                return row
            }
            var current: JSON = ["connected": connected]
            if connected {
                if let identity {
                    current["ssid"] = identity.ssid
                    current["bssid"] = identity.bssid
                    current["deviceModel"] = WifiState.deviceModel
                    if !identity.security.isEmpty, identity.security != "?" { current["capabilities"] = identity.security }
                    if let relative { current["signalPercent"] = relative }
                    if let oui { oui.identity(into: &current, bssid: identity.bssid) }
                } else { current["ssid"] = ""; current["bssid"] = "" }
                if let reading {
                    if let rssi = reading.rssi { current["rssi"] = rssi }
                    if let f = reading.frequency { current["frequency"] = f }
                    if let s = reading.linkSpeed { current["linkSpeed"] = s }
                }
                current["standard"] = 0
                current["validated"] = path?.status == .satisfied
                if let address { current["ip"] = address.ip }
                if let gateway = Probes.gateway() { current["gateway"] = gateway }
                current["dns"] = Probes.dnsServers()
            }
            root["connection"] = current
            DispatchQueue.main.async { completion(root) }
        }
    }
}
