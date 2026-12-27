import Foundation

enum BridgeDispatch {
    /// Runs before the page. isSystemDark and systemLanguages stay synchronous, matching the Android bridge.
    static func script(dark: Bool, languages: String) -> String {
        let darkText = dark ? "true" : "false"
        let languageText = JSONText.quote(languages)
        return """
        (function () {
          var state = {dark: \(darkText), languages: \(languageText)};
          window.__wificlearState = state;
          function call(name) {
            return function () {
              var args = Array.prototype.slice.call(arguments);
              window.webkit.messageHandlers.wificlear.postMessage({m: name, a: args});
            };
          }
          var android = {
            platform: 'macos',
            isSystemDark: function () { return !!window.__wificlearState.dark; },
            systemLanguages: function () { return String(window.__wificlearState.languages || ''); },
            applyLanguage: call('applyLanguage'),
            applyAppearance: call('applyAppearance'),
            pickPlanImage: call('pickPlanImage'),
            exportFieldReport: call('exportFieldReport'),
            signalTone: call('signalTone'),
            openSurvey: call('openSurvey'),
            exportSurvey: call('exportSurvey'),
            exportCSV: call('exportCSV'),
            exportProject: call('exportProject'),
            runProfessional: call('runProfessional'),
            openCameraReview: call('openCameraReview'),
            startSuite: call('startSuite'),
            stopSuite: call('stopSuite'),
            stopProfessional: call('stopProfessional'),
            sendTerminal: call('sendTerminal'),
            lookupMac: call('lookupMac'),
            startRoaming: call('startRoaming'),
            stopRoaming: call('stopRoaming'),
            refresh: call('refresh'),
            scan: call('scan'),
            requestPermissions: call('requestPermissions'),
            openSettings: call('openSettings'),
            minimize: call('minimize'),
            share: call('share')
          };
          window.Android = Object.freeze(android);
        })();
        """
    }

    static func text(_ args: [Any], _ index: Int) -> String {
        guard args.indices.contains(index) else { return "" }
        if let value = args[index] as? String { return value }
        if let value = args[index] as? NSNumber { return value.stringValue }
        return ""
    }

    static func number(_ args: [Any], _ index: Int) -> Int {
        guard args.indices.contains(index) else { return 0 }
        if let value = args[index] as? Int { return value }
        if let value = args[index] as? NSNumber { return value.intValue }
        if let value = args[index] as? String, let parsed = Int(value) { return parsed }
        return 0
    }
}
