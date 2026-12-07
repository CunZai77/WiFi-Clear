import Foundation
import WebKit

/// Serves the page from the bundled copy of app/src/main/assets (the same files the Android app ships) at
/// wificlear://app/. Like MainActivity's request filter it serves only page files from that folder and refuses
/// anything else. index.html carries the current safe-area insets on <html> so the first paint already has them.
final class AssetSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "wificlear"
    static let host = "app"
    static var indexURL: URL { URL(string: "\(scheme)://\(host)/index.html")! }

    private let root: URL?
    /// Returns the inset style ("--sys-left:..;...") and whether the keyboard is open.
    var insets: () -> (style: String, ime: Bool)? = { nil }

    init(root: URL? = Bundle.main.resourceURL?.appendingPathComponent("assets")) { self.root = root }

    static func mime(_ path: String) -> String? {
        if path.hasSuffix(".html") { return "text/html" }
        if path.hasSuffix(".css") { return "text/css" }
        if path.hasSuffix(".js") { return "text/javascript" }
        if path.hasSuffix(".woff2") { return "font/woff2" }
        return nil
    }

    /// Only plain page files directly under assets/, assets/i18n/ or assets/fonts/.
    static func allowed(_ path: String) -> Bool {
        path.range(of: "^/(?:i18n/|fonts/)?[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*\\.(?:html|css|js|woff2)$", options: .regularExpression) != nil
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == AssetSchemeHandler.host else { fail(task, 403); return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        guard AssetSchemeHandler.allowed(path), let mime = AssetSchemeHandler.mime(path), let root,
              var data = try? Data(contentsOf: root.appendingPathComponent(String(path.dropFirst()))) else { fail(task, 403); return }
        if path == "/index.html", let i = insets(), var html = String(data: data, encoding: .utf8) {
            if let range = html.range(of: "<html>") {
                html.replaceSubrange(range, with: "<html class=\"native-insets\(i.ime ? " ime-open" : "")\" style=\"\(i.style)\">")
            }
            data = Data(html.utf8)
        }
        var headers = ["Content-Type": mime + (mime.hasPrefix("font/") ? "" : "; charset=utf-8"), "Cache-Control": "no-store", "Content-Length": "\(data.count)"]
        headers["X-Content-Type-Options"] = "nosniff"
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private func fail(_ task: WKURLSchemeTask, _ status: Int) {
        guard let url = task.request.url else { task.didFailWithError(URLError(.badURL)); return }
        let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/plain"])!
        task.didReceive(response)
        task.didReceive(Data("Blocked".utf8))
        task.didFinish()
    }
}

/// The page's `window.Android` on iOS. Methods that return nothing post a message to the native side; the two that
/// return a value at once on Android (isSystemDark, systemLanguages) answer from state the native side keeps current.
enum BridgeScript {
    static let methods = ["applyLanguage", "applyAppearance", "pickPlanImage", "exportFieldReport", "signalTone", "openSurvey", "exportSurvey",
                          "exportCSV", "exportProject", "runProfessional", "openCameraReview", "startSuite", "stopSuite", "stopProfessional",
                          "sendTerminal", "lookupMac", "startRoaming", "stopRoaming", "refresh", "scan", "requestPermissions", "openSettings",
                          "minimize", "share", "selfCheck", "copyText", "hotspotExtensions"]

    static func source(dark: Bool, languages: String) -> String {
        let state = Js.encode(["dark": dark, "languages": languages])
        let names = Js.encode(methods)
        return """
        (function(){
         'use strict';
         var state=\(state);
         var handler=window.webkit&&window.webkit.messageHandlers&&window.webkit.messageHandlers.wificlear;
         var bridge={platform:'ios'};
         \(names).forEach(function(name){bridge[name]=function(){var args=Array.prototype.slice.call(arguments);try{handler.postMessage({m:name,a:args});}catch(e){}};});
         bridge.isSystemDark=function(){return !!state.dark;};
         bridge.systemLanguages=function(){return String(state.languages||'');};
         Object.defineProperty(window,'Android',{value:Object.freeze(bridge),writable:false,configurable:false});
         Object.defineProperty(window,'__wificlearState',{value:function(next){for(var k in next)if(Object.prototype.hasOwnProperty.call(next,k))state[k]=next[k];},writable:false,configurable:false});
         // WKWebView zooms on pinch unless the viewport forbids it; the Android WebView does not zoom.
         document.addEventListener('DOMContentLoaded',function(){var m=document.querySelector('meta[name=viewport]');if(m&&!/maximum-scale/.test(m.content))m.content+=',maximum-scale=1,user-scalable=no';});
        })();
        """
    }
}
