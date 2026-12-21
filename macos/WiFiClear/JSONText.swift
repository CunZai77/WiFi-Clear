import Foundation

enum JSONText {
    static func object(_ value: Any) -> String {
        guard JSONSerialization.isValidJSONObject(value),
              let data = try? JSONSerialization.data(withJSONObject: value) else { return "null" }
        return escape(String(data: data, encoding: .utf8) ?? "null")
    }

    static func quote(_ text: String) -> String {
        let wrapped = object([text])
        guard wrapped.count >= 2 else { return "\"\"" }
        let inner = wrapped.dropFirst().dropLast()
        return escape(String(inner))
    }

    private static func escape(_ text: String) -> String {
        text.replacingOccurrences(of: "<", with: "\\u003c")
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    }
}
