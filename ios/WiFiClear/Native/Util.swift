import Foundation

typealias JSON = [String: Any]

enum Js {
    /// JSON text for evaluateJavaScript. Non-finite numbers become null (JSONSerialization would raise on them).
    static func encode(_ value: Any) -> String {
        let clean = sanitize(value)
        guard JSONSerialization.isValidJSONObject(clean) || clean is String || clean is NSNumber || clean is NSNull else { return "null" }
        if let s = clean as? String { return quote(s) }
        if clean is NSNull { return "null" }
        if let n = clean as? NSNumber { return n.stringValue }
        guard let data = try? JSONSerialization.data(withJSONObject: clean, options: [.fragmentsAllowed]) else { return "null" }
        return String(data: data, encoding: .utf8) ?? "null"
    }

    static func sanitize(_ value: Any) -> Any {
        switch value {
        case let d as [String: Any]: return d.mapValues { sanitize($0) }
        case let a as [Any]: return a.map { sanitize($0) }
        case let s as String: return s
        case is NSNull: return NSNull()
        case let n as NSNumber: return n.doubleValue.isFinite ? n : NSNull()
        default: return String(describing: value)
        }
    }

    static func quote(_ s: String) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: [s], options: []), var text = String(data: data, encoding: .utf8) else { return "\"\"" }
        text.removeFirst(); text.removeLast()
        return text
    }

    static func parse(_ text: String?) -> JSON? {
        guard let text, let data = text.data(using: .utf8) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? JSON
    }
}

extension Dictionary where Key == String, Value == Any {
    func string(_ key: String, _ fallback: String = "") -> String {
        if let s = self[key] as? String { return s }
        if let n = self[key] as? NSNumber { return n.stringValue }
        return fallback
    }
    func int(_ key: String, _ fallback: Int) -> Int {
        if let n = self[key] as? NSNumber { return n.intValue }
        if let s = self[key] as? String, let n = Int(s) { return n }
        return fallback
    }
    func bool(_ key: String) -> Bool { (self[key] as? NSNumber)?.boolValue ?? false }
}

/// One started test. Cancelling sets the flag that the C probes poll, and stops every later event of this run.
final class Run {
    let flag: UnsafeMutablePointer<Int32>
    private let lock = NSLock()
    init() { flag = .allocate(capacity: 1); flag.initialize(to: 0) }
    deinit { flag.deallocate() }
    var cancelled: Bool { lock.lock(); defer { lock.unlock() }; return flag.pointee != 0 }
    func cancel() { lock.lock(); flag.pointee = 1; lock.unlock() }
    /// Sleeps in short steps; returns false when the run was cancelled meanwhile.
    func sleep(ms: Int) -> Bool {
        let end = Date().addingTimeInterval(Double(ms) / 1000)
        while Date() < end {
            if cancelled { return false }
            Thread.sleep(forTimeInterval: min(0.05, max(0, end.timeIntervalSinceNow)))
        }
        return !cancelled
    }
}

enum Clock {
    /// Milliseconds since boot (SystemClock.elapsedRealtime).
    static var ms: Double { wf_now_ms() }
    static var wallMs: Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
}

func round1(_ v: Double) -> Double { (v * 10).rounded() / 10 }

func randomHex() -> String { String(UInt64.random(in: 0...UInt64.max), radix: 16) }

func errnoText(_ e: Int32) -> String { String(cString: strerror(e)) }
