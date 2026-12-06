import UIKit
import WebKit

/// iOS counterpart of MainActivity: a full-screen WKWebView showing the shared page, the same JS bridge, the same
/// events back to the page, and the safe-area insets passed as --sys-* CSS properties (edge to edge, like Android).
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private var web: WKWebView!
    private let schemes = AssetSchemeHandler()
    let state = WifiState()
    private(set) var professional: ProfessionalTools!
    private(set) var suite: SuiteRunner!
    private(set) var roaming: RoamingMonitor!
    let exporter = Exporter()
    private var pageReady = false
    private(set) var visible = true
    private var keyboardOpen = false
    private var ticker: Timer?
    var scanState = "ready"
    private var startupCheck: DispatchWorkItem?

    override func viewDidLoad() {
        super.viewDidLoad()
        professional = ProfessionalTools { [weak self] e in self?.event("onProEvent", e) }
        suite = SuiteRunner { [weak self] e in self?.event("onSuiteEvent", e) }
        roaming = RoamingMonitor(state: state) { [weak self] e in self?.event("onRoamEvent", e) }
        view.backgroundColor = WebViewController.ground
        applyAppearance(appearanceMode)
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(schemes, forURLScheme: AssetSchemeHandler.scheme)
        config.websiteDataStore = .default()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.allowsInlineMediaPlayback = true
        config.dataDetectorTypes = []
        let content = WKUserContentController()
        content.add(WeakHandler(self), name: "wificlear")
        content.addUserScript(WKUserScript(source: BridgeScript.source(dark: systemDark, languages: systemLanguages), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController = content
        web = WKWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.allowsBackForwardNavigationGestures = false
        web.allowsLinkPreview = false
        web.navigationDelegate = self
        web.uiDelegate = self
        view.addSubview(web)
        schemes.insets = { [weak self] in self?.insetStyle() }
        let edge = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(edgeBack(_:)))
        edge.edges = .left
        view.addGestureRecognizer(edge)

        state.onChange = { [weak self] in self?.publish() }
        state.start()
        // NEHotspotHelper only registers with the HotspotHelper entitlement; without it this returns false.
        HotspotHelperProbe.shared.register()
        // Keep the hotspot extensions' Darwin notification counts alive while the app runs.
        HotspotSignal.registerAll()
        refreshHotspotState()
        RadioSources.choose { [weak self] source, probe in
            guard let self else { return }
            self.state.radio = source
            self.state.radioProbe = probe
            self.state.refreshReading()
            self.publish()
        }

        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(resumed), name: UIApplication.didBecomeActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(paused), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(keyboard(_:)), name: UIResponder.keyboardWillShowNotification, object: nil)
        center.addObserver(self, selector: #selector(keyboard(_:)), name: UIResponder.keyboardWillHideNotification, object: nil)
        center.addObserver(self, selector: #selector(localeChanged), name: NSLocale.currentLocaleDidChangeNotification, object: nil)
        web.load(URLRequest(url: AssetSchemeHandler.indexURL))
        startTicker()
    }

    // MARK: Appearance

    static let ground = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 12 / 255, green: 16 / 255, blue: 14 / 255, alpha: 1) : UIColor(red: 243 / 255, green: 247 / 255, blue: 244 / 255, alpha: 1) }

    var systemDark: Bool { UIScreen.main.traitCollection.userInterfaceStyle == .dark }
    var appearanceMode: String { UserDefaults.standard.string(forKey: "appearance-mode") ?? "system" }
    var pageDark: Bool { appearanceMode == "dark" || (appearanceMode == "system" && systemDark) }
    var systemLanguages: String { Locale.preferredLanguages.joined(separator: ",") }

    override var preferredStatusBarStyle: UIStatusBarStyle { pageDark ? .lightContent : .darkContent }

    func applyAppearance(_ mode: String) {
        guard ["system", "light", "dark"].contains(mode) else { return }
        UserDefaults.standard.set(mode, forKey: "appearance-mode")
        overrideUserInterfaceStyle = mode == "dark" ? .dark : mode == "light" ? .light : .unspecified
        setNeedsStatusBarAppearanceUpdate()
    }

    /// Whether the hotspot extensions are switched on (NEHotspotManager); the pages word their hints by it.
    func refreshHotspotState(then: (() -> Void)? = nil) {
        HotspotManagerControl.status(currentSSID: state.identity?.ssid) { [weak self] status in
            if status["supported"] as? Bool != true { WifiState.hotspotState = "unsupported" }
            else { WifiState.hotspotState = (status["enabled"] as? Bool == true) ? "enabled" : "off" }
            self?.publish()
            then?()
        }
    }

    override func traitCollectionDidChange(_ previous: UITraitCollection?) {
        super.traitCollectionDidChange(previous)
        publishAppearance()
    }

    private func publishAppearance() {
        setNeedsStatusBarAppearanceUpdate()
        guard pageReady else { return }
        let dark = systemDark
        evaluate("window.__wificlearState&&window.__wificlearState({dark:\(dark)});window.WifiAppearance && window.WifiAppearance.systemChanged(\(dark))")
    }

    @objc private func localeChanged() {
        evaluate("window.__wificlearState&&window.__wificlearState({languages:\(Js.quote(systemLanguages))});window.WifiI18n && window.WifiI18n.systemChanged()")
    }

    // MARK: Insets

    private func insetStyle() -> (style: String, ime: Bool)? {
        let i = view.safeAreaInsets
        let bottom = keyboardOpen ? 0 : i.bottom
        let style = String(format: "--sys-left:%.1fpx;--sys-top:%.1fpx;--sys-right:%.1fpx;--sys-bottom:%.1fpx", locale: Locale(identifier: "en_US_POSIX"), i.left, i.top, i.right, bottom)
        return (style, keyboardOpen)
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        publishInsets()
    }

    private func publishInsets() {
        guard let i = insetStyle() else { return }
        evaluate("(function(s,ime){var r=document.documentElement;if(!r)return;s.split(';').forEach(function(p){var k=p.split(':');r.style.setProperty(k[0],k[1]);});r.classList.add('native-insets');r.classList.toggle('ime-open',ime);try{window.dispatchEvent(new Event('insets-change'));}catch(e){}})(\(Js.quote(i.style)),\(i.ime))")
    }

    @objc private func keyboard(_ note: Notification) {
        keyboardOpen = note.name == UIResponder.keyboardWillShowNotification
        publishInsets()
    }

    // MARK: Lifecycle

    private func startTicker() {
        ticker?.invalidate()
        ticker = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in self?.publish() }
    }

    @objc private func resumed() {
        visible = true
        publishAppearance()
        state.refreshIdentity(force: true)
        startTicker()
        publish()
        // Back from Settings (e.g. after rejoining Wi-Fi for the hotspot extensions): the page re-runs an open or
        // earlier self-check, so its result and time are current.
        if pageReady { refreshHotspotState { [weak self] in self?.evaluate("window.onAppForeground && window.onAppForeground()") } }
    }

    @objc private func paused() {
        if pageReady { evaluate("window.onFieldHidden && window.onFieldHidden()") }
        roaming.stop(L10n.s("left_foreground"))
        professional.stop(L10n.s("left_foreground_pro"))
        suite.stop(L10n.s("left_foreground"))
        UIApplication.shared.isIdleTimerDisabled = false
        visible = false
        ticker?.invalidate()
        if scanState == "scanning" { scanState = "idle" }
    }

    @objc private func edgeBack(_ g: UIScreenEdgePanGestureRecognizer) {
        if g.state == .ended { evaluate("window.appBack && window.appBack()") }
    }

    // MARK: Page

    func evaluate(_ js: String) {
        guard pageReady else { return }
        web.evaluateJavaScript(js, completionHandler: nil)
    }

    func event(_ name: String, _ e: JSON) {
        let type = e["type"] as? String
        if type == "start" { UIApplication.shared.isIdleTimerDisabled = true }
        if type == "done" || type == "stop" { UIApplication.shared.isIdleTimerDisabled = professional.isRunning || suite.isRunning || roaming.isRunning }
        evaluate("window.\(name) && window.\(name)(\(Js.encode(e)))")
    }

    func publish() {
        guard visible, pageReady else { return }
        state.snapshot(scanState: scanState, message: "") { [weak self] data in
            self?.evaluate("window.onNativeData && window.onNativeData(\(Js.encode(data)))")
        }
    }

    /// A message shown as a toast (window.onNativeError), like MainActivity.error.
    func error(_ message: String) { evaluate("window.onNativeError && window.onNativeError(\(Js.quote(message)))") }

    /// A toast whose text is a key of the page's own catalogs (iOS-only messages live there, in all eight languages).
    func pageMessage(_ key: String) {
        evaluate("window.onNativeError && window.WifiI18n && window.onNativeError(window.WifiI18n.t(\(Js.quote(key))))")
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        decisionHandler(url?.scheme == AssetSchemeHandler.scheme && url?.host == AssetSchemeHandler.host ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        pageReady = true
        publishInsets()
        publishAppearance()
        publish()
        // Floor-plan AR surveys are not part of the iOS build yet: the survey history is empty.
        evaluate("window.onSurveyHistory && window.onSurveyHistory([])")
        startupCheck?.cancel()
        let check = DispatchWorkItem { [weak self] in self?.showStartupError() }
        startupCheck = check
        DispatchQueue.main.asyncAfter(deadline: .now() + 8, execute: check)
        ScreenshotScript.run(on: self)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { showStartupError() }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        pageReady = false
        webView.load(URLRequest(url: AssetSchemeHandler.indexURL))
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        completionHandler()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: L10n.s("sv_cancel"), style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    private func showStartupError() {
        let html = "<section class=\"card startup-error\"><h2>\(escape(L10n.s("startup_title")))</h2><p>\(escape(L10n.s("startup_body")))</p><p>\(escape(L10n.s("startup_help")))</p></section>"
        let wasReady = pageReady
        pageReady = true
        evaluate("(function(){var c=document.getElementById('content');if(c&&c.children.length===0){if(window.startBasicWifiView){window.startBasicWifiView();return;}c.innerHTML=\(Js.quote(html));}})();")
        pageReady = wasReady || pageReady
    }

    private func escape(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
    }

    // MARK: Bridge

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url, url.scheme == AssetSchemeHandler.scheme,
              let body = message.body as? [String: Any], let name = body["m"] as? String else { return }
        let args = body["a"] as? [Any] ?? []
        Bridge.dispatch(name, args, self)
    }
}

/// Keeps WKUserContentController from retaining the controller.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) { target?.userContentController(c, didReceive: message) }
}
