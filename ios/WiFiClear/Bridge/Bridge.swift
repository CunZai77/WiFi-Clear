import AudioToolbox
import UIKit

/// The methods of MainActivity.Bridge (@JavascriptInterface), called by the page through window.Android.
/// Every call arrives on the main thread with the page's arguments.
enum Bridge {
    static func dispatch(_ name: String, _ a: [Any], _ c: WebViewController) {
        func str(_ i: Int) -> String? { i < a.count ? a[i] as? String : nil }
        func int(_ i: Int) -> Int? { i < a.count ? (a[i] as? NSNumber)?.intValue : nil }
        let busy = c.professional.isRunning || c.suite.isRunning || c.roaming.isRunning
        switch name {
        case "applyLanguage":
            if let v = str(0), L10n.choices.contains(v), v != L10n.shared.choice { L10n.shared.setChoice(v); c.publish() }
        case "applyAppearance":
            if let v = str(0) { c.applyAppearance(v) }
        case "refresh":
            c.publish()
        case "scan":
            scan(c)
        case "requestPermissions":
            c.state.requestPermission()
        case "openSettings":
            // iOS has no public link to the Wi-Fi or location pages of Settings; the app's own page holds its permissions.
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
        case "minimize":
            break // iOS apps do not send themselves to the background.
        case "share":
            if let text = str(0), text.count <= 100_000 { c.exporter.share(text: text, subject: L10n.s("share_subject"), from: c) }
        case "exportCSV":
            if let text = str(0), text.count <= 10_000_000 { c.exporter.export(text: text, name: L10n.s("file_report") + "\(Clock.wallMs).csv", from: c, saved: L10n.s("project_file_saved"), failed: L10n.s("project_file_failed")) }
        case "exportProject":
            if let text = str(0), text.count <= 10_000_000 { c.exporter.export(text: text, name: L10n.s("file_project") + "\(Clock.wallMs).json", from: c, saved: L10n.s("project_file_saved"), failed: L10n.s("project_file_failed")) }
        case "exportFieldReport":
            if let text = str(0), text.count <= 10_000_000 { c.exporter.export(text: text, name: L10n.s("file_field_report") + "\(Clock.wallMs).html", from: c, saved: L10n.s("field_report_saved"), failed: L10n.s("field_report_failed")) }
        case "pickPlanImage":
            if !c.visible || busy { c.error(L10n.s("stop_test_first")); return }
            c.exporter.pickImage(from: c) { result in
                switch result {
                case .success(let value): c.evaluate("window.onPlanImage && window.onPlanImage(\(Js.quote(value)))")
                case .failure(let e): c.error(L10n.s("plan_import_failed", e.localizedDescription))
                }
            }
        case "signalTone":
            if let rssi = int(0) { Tone.play(rssi: rssi) }
        case "openSurvey", "exportSurvey":
            c.pageMessage("ios.unavailable.survey")
        case "openCameraReview":
            if !c.visible || busy { c.error(L10n.s("stop_current_test")); return }
            CameraReviewController.present(from: c)
        case "runProfessional":
            do {
                if !c.visible { throw ToolError(L10n.s("start_in_foreground")) }
                if c.suite.isRunning { throw ToolError(L10n.s("stop_pro_first")) }
                if c.roaming.isRunning { throw ToolError(L10n.s("stop_roam_first")) }
                try c.professional.start(str(0) ?? "")
            } catch {
                c.error(message(error))
                c.evaluate("window.onProFailed && window.onProFailed()")
            }
        case "stopProfessional":
            c.professional.stop(L10n.s("stopped_by_hand"))
        case "sendTerminal":
            if let line = str(0) { c.professional.sendTerminal(line) }
        case "startSuite":
            do {
                if !c.visible || busy { throw ToolError(L10n.s("stop_others_foreground")) }
                try c.suite.start(str(0) ?? "")
            } catch {
                c.error(message(error))
                c.evaluate("window.onSuiteFailed && window.onSuiteFailed()")
            }
        case "stopSuite":
            c.suite.stop(L10n.s("stopped_by_hand"))
        case "lookupMac":
            let hex = (str(0) ?? "").replacingOccurrences(of: ":", with: "").replacingOccurrences(of: "-", with: "").replacingOccurrences(of: ".", with: "")
            guard hex.range(of: "^[0-9a-fA-F]{12}$", options: .regularExpression) != nil else { c.error(L10n.s("mac_format")); return }
            let mac = stride(from: 0, to: 12, by: 2).map { i -> String in
                let s = hex.index(hex.startIndex, offsetBy: i)
                return String(hex[s..<hex.index(s, offsetBy: 2)])
            }.joined(separator: ":")
            var result: JSON = ["mac": mac]
            c.state.oui?.identity(into: &result, bssid: mac)
            c.evaluate("window.onMacResult && window.onMacResult(\(Js.encode(result)))")
        case "startRoaming":
            guard c.visible else { c.evaluate("window.onRoamStartFailed && window.onRoamStartFailed()"); return }
            do {
                if c.suite.isRunning { throw ToolError(L10n.s("stop_pro_first")) }
                if c.professional.isRunning { throw ToolError(L10n.s("stop_pro_tool_first")) }
                if !c.state.permission { throw ToolError(L10n.s("location_for_test")) }
                try c.roaming.start(target: str(0) ?? "", interval: int(1) ?? 0)
            } catch {
                c.error(message(error))
                c.evaluate("window.onRoamStartFailed && window.onRoamStartFailed()")
            }
        case "stopRoaming":
            c.roaming.stop(L10n.s("stopped_by_hand"))
        case "selfCheck":
            SelfCheck.run(state: c.state) { result in c.evaluate("window.onSelfCheck && window.onSelfCheck(\(Js.encode(result)))") }
        case "hotspotExtensions":
            // "auth-only" / "evaluation" / "both-listed": one experiment each (HotspotMode); "disable"; "matrix":
            // try each configuration and restore; "reset": zero the counters.
            let action = str(0) ?? ""
            if action == "reset" {
                HotspotManagerControl.resetCounters(mode: HotspotManagerControl.segments.last?.mode ?? "unknown")
                SelfCheck.run(state: c.state) { result in c.evaluate("window.onSelfCheck && window.onSelfCheck(\(Js.encode(result)))") }
                return
            }
            if action == "matrix", (c.state.identity?.ssid ?? "").isEmpty {
                // The matrix needs the current Wi-Fi name for half of its cases: not run at all without it.
                HotspotManagerControl.lastActions[action] = "not run: no current Wi-Fi name, connect to Wi-Fi first (" + ISO8601DateFormatter().string(from: Date()) + ")"
                c.pageMessage("ios.hotspot.matrixNeedsWifi")
                SelfCheck.run(state: c.state) { result in c.evaluate("window.onSelfCheck && window.onSelfCheck(\(Js.encode(result)))") }
                return
            }
            HotspotManagerControl.lastActions[action] = "tapped " + ISO8601DateFormatter().string(from: Date()) + ", waiting for the system"
            let done: (String?) -> Void = { failure in
                HotspotManagerControl.lastActions[action] = (failure ?? "ok") + " (" + ISO8601DateFormatter().string(from: Date()) + ")"
                c.refreshHotspotState {
                    if let failure { c.error(failure) } else {
                        c.pageMessage(action == "disable" ? "ios.hotspot.disabledToast" : action == "matrix" ? "ios.hotspot.matrixDone" : "ios.hotspot.enabledToast")
                    }
                    SelfCheck.run(state: c.state) { result in c.evaluate("window.onSelfCheck && window.onSelfCheck(\(Js.encode(result)))") }
                }
            }
            if let mode = HotspotMode(rawValue: action) { HotspotManagerControl.enable(mode, currentSSID: c.state.identity?.ssid, completion: done) }
            else if action == "disable" { HotspotManagerControl.disable(completion: done) }
            else if action == "matrix" { HotspotManagerControl.runMatrix(currentSSID: c.state.identity?.ssid, completion: done) }
        case "copyText":
            if let text = str(0), text.count <= 200_000 { UIPasteboard.general.string = text }
        default:
            break
        }
    }

    private static func message(_ error: Error) -> String {
        (error as? LocalizedError)?.errorDescription ?? String(describing: error)
    }

    /// Without a radio source there is nothing to scan: the page is refreshed and told why, instead of pretending.
    private static func scan(_ c: WebViewController) {
        let source = c.state.radio
        (source as? HotspotRadioSource)?.reload()
        guard source.id != "none" else {
            c.state.refreshIdentity(force: true)
            c.publish()
            c.pageMessage(WifiState.hotspotState == "enabled" ? "ios.hotspot.scanHint" : "ios.radio.scanToast")
            return
        }
        guard c.scanState != "scanning" else { return }
        c.scanState = "scanning"
        c.publish()
        source.scan { error in
            c.scanState = "ready"
            c.state.refreshReading()
            c.publish()
            if error != nil { c.error(L10n.s("scan_no_new")) }
        }
    }
}

/// Short signal tones (ToneGenerator on Android): system sounds, at most one every 2.5 s.
enum Tone {
    private static var last = 0.0
    static func play(rssi: Int) {
        let now = Clock.ms
        guard (-110...(-10)).contains(rssi), now - last >= 2500 else { return }
        last = now
        AudioServicesPlaySystemSound(rssi >= -60 ? 1057 : rssi >= -80 ? 1103 : 1053)
    }
}
