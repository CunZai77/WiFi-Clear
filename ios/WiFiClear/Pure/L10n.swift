import Foundation

/// Text the native side shows or sends to the page, read from the Android string resources
/// (app/src/main/res/values*/strings.xml, bundled as they are), so both platforms share one translation.
/// The language follows the page's choice ("system" or a language code), stored like L10n.java does.
final class L10n {
    static let shared = L10n()
    static let choices = ["system", "zh-CN", "zh-TW", "en", "ja", "ko", "tr", "ru", "de"]
    static let defaultsKey = "wifi-clear-language"

    private let lock = NSLock()
    private var tables: [String: [String: String]] = [:]
    private var storedChoice: String
    /// Folder that holds values/, values-zh/, ... (the app bundle; tests point it at the repository).
    var root: URL?

    init(root: URL? = Bundle.main.resourceURL) {
        self.root = root
        let saved = UserDefaults.standard.string(forKey: L10n.defaultsKey) ?? "system"
        storedChoice = L10n.choices.contains(saved) ? saved : "system"
    }

    var choice: String { lock.lock(); defer { lock.unlock() }; return storedChoice }

    @discardableResult
    func setChoice(_ value: String) -> Bool {
        guard L10n.choices.contains(value) else { return false }
        lock.lock(); storedChoice = value; lock.unlock()
        UserDefaults.standard.set(value, forKey: L10n.defaultsKey)
        return true
    }

    /// The resolved language: the stored choice, or the first supported system language (English otherwise).
    var language: String { choice == "system" ? L10n.pick(Locale.preferredLanguages) : choice }

    static func folder(_ language: String) -> String {
        switch language {
        case "zh-CN": return "values-zh"
        case "zh-TW": return "values-b+zh+Hant"
        case "en": return "values"
        default: return "values-" + language
        }
    }

    /// Same mapping as i18n.js resolve(): one BCP 47 tag to a supported language, or nil.
    static func resolve(_ tag: String) -> String? {
        let parts = tag.replacingOccurrences(of: "_", with: "-").lowercased().split(separator: "-").map(String.init)
        guard let lang = parts.first, !lang.isEmpty else { return nil }
        if lang == "zh" {
            if parts.contains("hant") { return "zh-TW" }
            if parts.contains("hans") { return "zh-CN" }
            return parts.contains("tw") || parts.contains("hk") || parts.contains("mo") ? "zh-TW" : "zh-CN"
        }
        return ["en", "ja", "ko", "tr", "ru", "de"].contains(lang) ? lang : nil
    }

    static func pick(_ tags: [String]) -> String {
        for tag in tags { if let r = resolve(tag) { return r } }
        return "en"
    }

    private func table(_ language: String) -> [String: String] {
        lock.lock(); defer { lock.unlock() }
        if let t = tables[language] { return t }
        var parsed: [String: String] = [:]
        if let root, let xml = try? String(contentsOf: root.appendingPathComponent(L10n.folder(language)).appendingPathComponent("strings.xml"), encoding: .utf8) {
            parsed = L10n.parse(xml)
        }
        tables[language] = parsed
        return parsed
    }

    func s(_ key: String, _ args: Any...) -> String {
        let template = table(language)[key] ?? table("en")[key] ?? key
        return L10n.format(template, args)
    }

    static func s(_ key: String, _ args: Any...) -> String {
        let template = shared.table(shared.language)[key] ?? shared.table("en")[key] ?? key
        return format(template, args)
    }

    /// Reads <string name="...">...</string> entries the way tests/native-strings.cjs does.
    static func parse(_ xml: String) -> [String: String] {
        var out: [String: String] = [:]
        guard let regex = try? NSRegularExpression(pattern: "<string name=\"([^\"]+)\"[^>]*>([\\s\\S]*?)</string>") else { return out }
        let ns = xml as NSString
        for m in regex.matches(in: xml, range: NSRange(location: 0, length: ns.length)) {
            out[ns.substring(with: m.range(at: 1))] = unescape(ns.substring(with: m.range(at: 2)))
        }
        return out
    }

    static func unescape(_ raw: String) -> String {
        var v = raw
        if v.count >= 2, v.hasPrefix("\""), v.hasSuffix("\"") { v = String(v.dropFirst().dropLast()) }
        var result = ""
        var it = v.makeIterator()
        while let c = it.next() {
            if c == "\\", let n = it.next() {
                switch n {
                case "n": result.append("\n")
                case "t": result.append("\t")
                default: result.append(n)
                }
            } else { result.append(c) }
        }
        return result.replacingOccurrences(of: "&lt;", with: "<").replacingOccurrences(of: "&gt;", with: ">")
            .replacingOccurrences(of: "&quot;", with: "\"").replacingOccurrences(of: "&apos;", with: "'")
            .replacingOccurrences(of: "&amp;", with: "&")
    }

    /// Android format strings: %1$s, %2$d, %s, %d and %%.
    static func format(_ template: String, _ args: [Any]) -> String {
        guard template.contains("%") else { return template }
        let chars = Array(template)
        var out = ""
        var next = 0
        var i = 0
        while i < chars.count {
            guard chars[i] == "%", i + 1 < chars.count else { out.append(chars[i]); i += 1; continue }
            if chars[i + 1] == "%" { out.append("%"); i += 2; continue }
            var j = i + 1
            var digits = ""
            while j < chars.count, chars[j].isASCII, chars[j].isNumber { digits.append(chars[j]); j += 1 }
            var index = next
            if j < chars.count, chars[j] == "$", let n = Int(digits) { index = n - 1; j += 1 } else { j = i + 1 }
            while j < chars.count, "-+ #.0123456789".contains(chars[j]) { j += 1 }
            guard j < chars.count, chars[j].isASCII, chars[j].isLetter else { out.append(chars[i]); i += 1; continue }
            out += index >= 0 && index < args.count ? "\(args[index])" : ""
            next = index + 1
            i = j + 1
        }
        return out
    }
}
