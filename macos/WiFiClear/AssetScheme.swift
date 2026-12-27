import Foundation
import WebKit

/// Serves the existing Android page from the app bundle. Nothing from the network is loaded as the UI.
final class AssetScheme: NSObject, WKURLSchemeHandler {
    private let lock = NSLock()
    private var stopped = Set<ObjectIdentifier>()

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        let id = ObjectIdentifier(urlSchemeTask)
        guard let url = urlSchemeTask.request.url, url.scheme == "wificlear", url.host == "app" else {
            fail(urlSchemeTask, id, "地址不属于本应用")
            return
        }
        let path = url.path
        do {
            let data: Data
            let mime: String
            if path == "/gap-note.js" {
                guard let file = Bundle.main.url(forResource: "gap-note", withExtension: "js") else {
                    fail(urlSchemeTask, id, "缺少 gap-note.js")
                    return
                }
                data = try Data(contentsOf: file)
                mime = "text/javascript; charset=utf-8"
            } else {
                guard let relative = Self.relative(path) else {
                    fail(urlSchemeTask, id, "页面资源不在允许的目录里")
                    return
                }
                guard let root = Bundle.main.resourceURL?.appendingPathComponent("assets", isDirectory: true) else {
                    fail(urlSchemeTask, id, "安装包里没有网页资源")
                    return
                }
                let file = root.appendingPathComponent(relative)
                let rootPath = root.standardizedFileURL.path
                let filePath = file.standardizedFileURL.path
                guard filePath == rootPath || filePath.hasPrefix(rootPath + "/") else {
                    fail(urlSchemeTask, id, "页面资源路径越界")
                    return
                }
                var bytes = try Data(contentsOf: file)
                if relative == "index.html" {
                    bytes = Self.inject(bytes)
                }
                data = bytes
                mime = Self.mime(file.pathExtension)
            }
            guard let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [
                "Content-Type": mime,
                "Content-Length": String(data.count),
                "Cache-Control": "no-store"
            ]) else {
                fail(urlSchemeTask, id, "无法生成响应")
                return
            }
            guard markRunning(id) else { return }
            if !isStopped(id) { urlSchemeTask.didReceive(response) }
            if !isStopped(id) { urlSchemeTask.didReceive(data) }
            if !isStopped(id) { urlSchemeTask.didFinish() }
        } catch {
            fail(urlSchemeTask, id, "读不到页面文件")
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        lock.lock()
        stopped.insert(ObjectIdentifier(urlSchemeTask))
        lock.unlock()
    }

    private func markRunning(_ id: ObjectIdentifier) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return !stopped.contains(id)
    }

    private func isStopped(_ id: ObjectIdentifier) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return stopped.contains(id)
    }

    private func fail(_ task: WKURLSchemeTask, _ id: ObjectIdentifier, _ text: String) {
        guard markRunning(id) else { return }
        if !isStopped(id) {
            task.didFailWithError(NSError(domain: "WiFiClear", code: 1, userInfo: [NSLocalizedDescriptionKey: text]))
        }
    }

    private static func relative(_ path: String) -> String? {
        guard let match = path.range(of: #"^/(?:(?:i18n|fonts)/)?[A-Za-z0-9._-]+\.(?:html|css|js|woff2|tsv|txt)$"#, options: .regularExpression) else { return nil }
        let relative = String(path[match].dropFirst())
        guard !relative.contains("..") else { return nil }
        return relative
    }

    private static func mime(_ ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js": return "text/javascript; charset=utf-8"
        case "woff2": return "font/woff2"
        case "tsv", "txt": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }

    /// The note script is same-origin and deferred, so it runs after app.js and can wrap onNativeData.
    private static func inject(_ data: Data) -> Data {
        guard var html = String(data: data, encoding: .utf8) else { return data }
        let needle = "app.js?v=1.2.0\" defer></script>"
        let extra = "<script src=\"gap-note.js?v=macos1\" defer></script>"
        if let range = html.range(of: needle) {
            html.replaceSubrange(range, with: needle + extra)
        } else if let range = html.range(of: "</body>") {
            html.insert(contentsOf: extra, at: range.lowerBound)
        }
        return Data(html.utf8)
    }
}
