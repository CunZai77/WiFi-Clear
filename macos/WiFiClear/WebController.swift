import AppKit
import CoreLocation
import CoreWLAN
import Network
import WebKit

final class ScriptProxy: NSObject, WKScriptMessageHandler {
    weak var owner: WebController?
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        owner?.receive(message)
    }
}

final class WebController: NSObject, WKNavigationDelegate, CLLocationManagerDelegate, NSWindowDelegate {
    let web: WKWebView
    private let proxy = ScriptProxy()
    private let location = CLLocationManager()
    private let radioQueue = DispatchQueue(label: "wificlear.radio")
    private let tools = ToolRunner()
    private let vendors: OuiLookup
    private let panels = Panels()
    private let tone = TonePlayer()
    private var window: NSWindow?
    private var cache: ScanCache?
    private var scanning = false
    private var scanError: String?
    private var pathOnWifi: Bool?
    private var monitor: NWPathMonitor?
    private var timer: Timer?
    private var appearanceObservation: NSKeyValueObservation?
    private var askedLocation = false
    private var grantedFlag = false
    private var servicesFlag = false
    private let flagLock = NSLock()

    override init() {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(AssetScheme(), forURLScheme: "wificlear")
        let preferences = WKWebpagePreferences()
        preferences.allowsContentJavaScript = true
        configuration.defaultWebpagePreferences = preferences
        let languages = Locale.preferredLanguages.joined(separator: ",")
        let userScript = WKUserScript(source: BridgeDispatch.script(dark: WebController.systemDark(), languages: languages), injectionTime: .atDocumentStart, forMainFrameOnly: true)
        configuration.userContentController.addUserScript(userScript)
        web = WKWebView(frame: .zero, configuration: configuration)
        let table = Bundle.main.resourceURL?.appendingPathComponent("assets/oui.tsv")
        vendors = OuiLookup.load(from: table)
        super.init()
        proxy.owner = self
        configuration.userContentController.add(proxy, name: "wificlear")
        web.navigationDelegate = self
        #if DEBUG
        if #available(macOS 13.3, *) { web.isInspectable = true }
        #endif
        location.delegate = self
        location.desiredAccuracy = kCLLocationAccuracyThreeKilometers
        panels.onError = { [weak self] text in self?.toast(text) }
        panels.onPlan = { [weak self] url in self?.call("onPlanImage", JSONText.quote(url)) }
        tools.onPro = { [weak self] event in self?.emit("onProEvent", event) }
        tools.onSuite = { [weak self] event in self?.emit("onSuiteEvent", event) }
        tools.onRoam = { [weak self] event in self?.emit("onRoamEvent", event) }
        tools.onFail = { [weak self] name in
            DispatchQueue.main.async { self?.call(name, "") }
        }
        tools.onError = { [weak self] text in self?.toast(text) }
    }

    func attach(_ window: NSWindow) {
        self.window = window
        rememberLocation()
        applyAppearance("system")
        appearanceObservation = window.observe(\.effectiveAppearance, options: [.new]) { [weak self] _, _ in
            self?.pushTheme()
        }
        let pathMonitor = NWPathMonitor()
        pathMonitor.pathUpdateHandler = { [weak self] path in
            let onWifi = path.status == .satisfied && path.usesInterfaceType(.wifi)
            self?.radioQueue.async { self?.pathOnWifi = onWifi }
        }
        pathMonitor.start(queue: DispatchQueue(label: "wificlear.path"))
        monitor = pathMonitor
        if let url = URL(string: "wificlear://app/index.html") {
            web.load(URLRequest(url: url))
        }
        timer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in
            self?.publish()
        }
        requestLocationIfNeeded()
    }

    func shutdown() {
        timer?.invalidate()
        monitor?.cancel()
        tools.stopAll("应用正在退出")
        location.stopUpdatingLocation()
    }

    func receive(_ message: WKScriptMessage) {
        guard message.name == "wificlear", let body = message.body as? [String: Any], let name = body["m"] as? String else { return }
        let args = body["a"] as? [Any] ?? []
        dispatch(name, args)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = navigationAction.request.url
        if url?.scheme == "wificlear" && url?.host == "app" {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
        }
    }

    func windowDidMiniaturize(_ notification: Notification) {
        tools.stopAll("窗口已最小化")
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        rememberLocation()
        if locationGranted() {
            location.startUpdatingLocation()
            scan()
        } else {
            location.stopUpdatingLocation()
            radioQueue.async { [weak self] in
                self?.cache = nil
                self?.publishFromRadio()
            }
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        manager.stopUpdatingLocation()
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        manager.stopUpdatingLocation()
    }

    private func dispatch(_ name: String, _ args: [Any]) {
        switch name {
        case "applyLanguage":
            let value = BridgeDispatch.text(args, 0)
            if value.count <= 32 { UserDefaults.standard.set(value, forKey: "wificlear.language") }
        case "applyAppearance":
            applyAppearance(BridgeDispatch.text(args, 0))
        case "pickPlanImage":
            guard !tools.busy else { toast("先停止正在进行的测试"); return }
            panels.pickPlan(window: window)
        case "exportFieldReport":
            panels.save(text: BridgeDispatch.text(args, 0), name: "现场报告.html", type: .html, limit: 10_000_000, bom: false, window: window)
        case "signalTone":
            let visible = window?.isVisible == true && window?.isMiniaturized == false
            tone.play(rssi: BridgeDispatch.number(args, 0), allowed: visible)
        case "openSurvey":
            toast(Phrase.notProvided + "。macOS 没有安卓的步行勘测，这里不生成坐标。")
        case "exportSurvey":
            toast(Phrase.notProvided + "。没有步行勘测记录可以导出。")
        case "exportCSV":
            panels.save(text: BridgeDispatch.text(args, 0), name: "报告.csv", type: .commaSeparatedText, limit: 10_000_000, bom: true, window: window)
        case "exportProject":
            panels.save(text: BridgeDispatch.text(args, 0), name: "项目.json", type: .json, limit: 10_000_000, bom: false, window: window)
        case "runProfessional":
            tools.runProfessional(BridgeDispatch.text(args, 0), link: currentLink())
        case "openCameraReview":
            toast(Phrase.notProvided + "。macOS 没有安卓相机的光学检查，这里不估算清晰度。")
        case "startSuite":
            tools.runSuite(BridgeDispatch.text(args, 0), link: currentLink())
        case "stopSuite":
            tools.stopSuite("已手动停止")
        case "stopProfessional":
            tools.stopProfessional("已手动停止")
        case "sendTerminal":
            tools.sendTerminal(BridgeDispatch.text(args, 0))
        case "lookupMac":
            lookup(BridgeDispatch.text(args, 0))
        case "startRoaming":
            let target = BridgeDispatch.text(args, 0)
            let interval = BridgeDispatch.number(args, 1)
            tools.startRoaming(target: target, interval: interval) { [weak self] in
                self?.roamSample() ?? ["connected": false, "interface": ""]
            }
        case "stopRoaming":
            tools.stopRoaming("已手动停止")
        case "refresh":
            publish()
            scan()
        case "scan":
            scan()
        case "requestPermissions":
            requestPermissions()
        case "openSettings":
            openSettings(BridgeDispatch.text(args, 0))
        case "minimize":
            window?.miniaturize(nil)
        case "share":
            panels.save(text: BridgeDispatch.text(args, 0), name: "报告.txt", type: .plainText, limit: 100_000, bom: false, window: window)
        default:
            break
        }
    }

    private func lookup(_ value: String) {
        guard let hex = OuiLookup.hex(value) else {
            toast("MAC 要是 12 位十六进制。")
            return
        }
        var result = vendors.identity(hex)
        if result.isEmpty { result = ["mac": value] }
        call("onMacResult", JSONText.object(result))
    }

    private func requestPermissions() {
        let status = location.authorizationStatus
        if status == .denied || status == .restricted || !CLLocationManager.locationServicesEnabled() {
            toast(Phrase.notProvided + "。定位不可用时，系统不把 Wi-Fi 扫描、信号和信道交给应用。")
            openSettings("location-settings")
            return
        }
        location.requestWhenInUseAuthorization()
        if locationGranted() { scan() }
    }

    private func requestLocationIfNeeded() {
        guard !askedLocation else { return }
        askedLocation = true
        if location.authorizationStatus == .notDetermined {
            location.requestWhenInUseAuthorization()
        } else if locationGranted() {
            location.startUpdatingLocation()
        }
    }

    private func openSettings(_ action: String) {
        let urls: [String]
        if action == "wifi-settings" {
            urls = [
                "x-apple.systempreferences:com.apple.preference.network?Wi-Fi",
                "x-apple.systempreferences:com.apple.Network-Settings.extension",
                "x-apple.systempreferences:com.apple.wifi-settings-extension"
            ]
        } else {
            urls = [
                "x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices",
                "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_LocationServices",
                "x-apple.systempreferences:com.apple.preference.security?Privacy"
            ]
        }
        for text in urls {
            if let url = URL(string: text), NSWorkspace.shared.open(url) { return }
        }
        toast("没有打开系统设置。")
    }

    private func applyAppearance(_ mode: String) {
        let dark: Bool
        switch mode {
        case "dark":
            NSApp.appearance = NSAppearance(named: .darkAqua)
            dark = true
        case "light":
            NSApp.appearance = NSAppearance(named: .aqua)
            dark = false
        default:
            NSApp.appearance = nil
            dark = WebController.systemDark()
        }
        let color = dark
            ? NSColor(srgbRed: 12 / 255, green: 16 / 255, blue: 14 / 255, alpha: 1)
            : NSColor(srgbRed: 243 / 255, green: 247 / 255, blue: 244 / 255, alpha: 1)
        web.underPageBackgroundColor = color
        window?.backgroundColor = color
        pushTheme()
    }

    private func pushTheme() {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            let dark = WebController.systemDark()
            let languages = Locale.preferredLanguages.joined(separator: ",")
            let script = "window.__wificlearState={dark:\(dark ? "true" : "false"),languages:\(JSONText.quote(languages))}; if (window.WifiAppearance) WifiAppearance.systemChanged(\(dark ? "true" : "false"));"
            self.web.evaluateJavaScript(script, completionHandler: nil)
        }
    }

    static func systemDark() -> Bool {
        NSApp.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
    }

    private func locationGranted() -> Bool {
        let status = location.authorizationStatus
        if status == .authorizedAlways || status == .authorized { return true }
        return status.rawValue == 3 || status.rawValue == 4
    }

    private func rememberLocation() {
        let granted = locationGranted()
        let services = CLLocationManager.locationServicesEnabled()
        flagLock.lock()
        grantedFlag = granted
        servicesFlag = services
        flagLock.unlock()
    }

    private func storedLocation() -> (granted: Bool, services: Bool) {
        flagLock.lock()
        defer { flagLock.unlock() }
        return (grantedFlag, servicesFlag)
    }

    private func publish() {
        rememberLocation()
        radioQueue.async { [weak self] in self?.publishFromRadio() }
    }

    private func publishFromRadio() {
        let json = JSONText.object(makeSnapshot())
        DispatchQueue.main.async { [weak self] in
            self?.call("onNativeData", json)
        }
    }

    private func scan() {
        rememberLocation()
        let place = storedLocation()
        radioQueue.async { [weak self] in
            guard let self else { return }
            let iface = WifiRadio.interface()
            let power = iface?.powerOn() ?? false
            guard place.granted, place.services, let iface, power else {
                self.cache = nil
                self.scanning = false
                self.scanError = nil
                self.publishFromRadio()
                return
            }
            if self.scanning { return }
            self.scanning = true
            self.scanError = nil
            self.publishFromRadio()
            do {
                self.cache = try WifiRadio.scan(interface: iface, vendors: self.vendors)
                self.scanError = nil
            } catch {
                self.scanError = Phrase.notProvided + "。系统没有把附近 Wi-Fi 扫描、信号或信道交给这个应用，这里不估算。"
            }
            self.scanning = false
            self.publishFromRadio()
        }
    }

    private func makeSnapshot() -> [String: Any] {
        let iface = WifiRadio.interface()
        let name = iface?.interfaceName ?? ""
        let link = name.isEmpty ? LinkFacts() : InterfaceInfo.facts(interface: name)
        let place = storedLocation()
        return WifiRadio.snapshot(
            interface: iface,
            link: link,
            locationGranted: place.granted,
            locationServicesOn: place.services,
            pathSatisfied: pathOnWifi,
            cache: cache,
            scanning: scanning,
            scanError: scanError,
            vendors: vendors
        )
    }

    private func currentLink() -> LinkFacts {
        var link = LinkFacts()
        radioQueue.sync {
            let iface = WifiRadio.interface()
            let name = iface?.interfaceName ?? ""
            link = name.isEmpty ? LinkFacts() : InterfaceInfo.facts(interface: name)
            link.name = name.isEmpty ? nil : name
        }
        return link
    }

    private func roamSample() -> [String: Any] {
        var sample: [String: Any] = ["connected": false, "interface": ""]
        radioQueue.sync {
            guard let iface = WifiRadio.interface() else { return }
            let name = iface.interfaceName ?? ""
            sample["interface"] = name
            let power = iface.powerOn()
            let ssid = iface.ssid() ?? ""
            let bssid = iface.bssid() ?? ""
            let validBssid = OuiLookup.hex(bssid) != nil && bssid.caseInsensitiveCompare("00:00:00:00:00:00") != .orderedSame
            let link = name.isEmpty ? LinkFacts() : InterfaceInfo.facts(interface: name)
            let hasAddress = link.ip != nil && !(link.ip.map(IPv4.isLinkLocal) ?? true)
            let connected = power && (!ssid.isEmpty || validBssid || hasAddress)
            sample["connected"] = connected
            if connected {
                if !ssid.isEmpty { sample["ssid"] = ssid }
                if validBssid { sample["bssid"] = bssid.lowercased() }
                let rssi = iface.rssiValue()
                if (-110 ... -10).contains(rssi) { sample["rssi"] = rssi }
                if let channel = iface.wlanChannel(), let mhz = WifiRadio.primaryMHz(channel) {
                    sample["frequency"] = mhz
                }
                let rate = iface.transmitRate()
                if rate.isFinite && rate >= 1 { sample["linkSpeed"] = Int(rate.rounded()) }
            }
        }
        return sample
    }

    private func emit(_ function: String, _ event: [String: Any]) {
        let json = JSONText.object(event)
        DispatchQueue.main.async { [weak self] in self?.call(function, json) }
    }

    private func call(_ function: String, _ argument: String) {
        guard function.allSatisfy({ $0.isLetter }) else { return }
        let script = argument.isEmpty
            ? "window.\(function) && window.\(function)()"
            : "window.\(function) && window.\(function)(\(argument))"
        web.evaluateJavaScript(script, completionHandler: nil)
    }

    private func toast(_ text: String) {
        DispatchQueue.main.async { [weak self] in
            self?.call("onNativeError", JSONText.quote(text))
        }
    }
}
