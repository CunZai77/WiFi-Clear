import Foundation

/// Run-time access to the system's MobileWiFi framework (the WiFiManagerClient family), for owners whose signing
/// grants the system Wi-Fi entitlement. Nothing here is linked: the framework is opened with dlopen and each
/// function is looked up with dlsym. A missing framework, a missing symbol or a refused call only marks the source
/// unavailable. This is a plain call into a system framework: no jailbreak detection bypass, no sandbox escape,
/// no signature bypass, no exploit.
final class MobileWiFiClient {
    typealias ManagerCreate = @convention(c) (CFAllocator?, Int32) -> UnsafeMutableRawPointer?
    typealias CopyDevices = @convention(c) (UnsafeMutableRawPointer) -> Unmanaged<CFArray>?
    typealias CopyCurrentNetwork = @convention(c) (UnsafeMutableRawPointer) -> UnsafeMutableRawPointer?
    typealias CopyRecord = @convention(c) (UnsafeMutableRawPointer) -> Unmanaged<CFDictionary>?
    typealias CopyProperty = @convention(c) (UnsafeMutableRawPointer, CFString) -> Unmanaged<CFTypeRef>?
    typealias Schedule = @convention(c) (UnsafeMutableRawPointer, CFRunLoop, CFString) -> Void
    typealias Unschedule = @convention(c) (UnsafeMutableRawPointer) -> Void
    typealias ScanCallback = @convention(c) (UnsafeMutableRawPointer?, UnsafeMutableRawPointer?, UnsafeMutableRawPointer?, UnsafeMutableRawPointer?) -> Void
    typealias ScanAsync = @convention(c) (UnsafeMutableRawPointer, CFDictionary, ScanCallback, UnsafeMutableRawPointer?) -> Int32

    static let path = "/System/Library/PrivateFrameworks/MobileWiFi.framework/MobileWiFi"
    static let symbolNames = ["WiFiManagerClientCreate", "WiFiManagerClientCopyDevices", "WiFiDeviceClientCopyCurrentNetwork",
                              "WiFiNetworkCopyRecord", "WiFiDeviceClientCopyProperty", "WiFiManagerClientScheduleWithRunLoop",
                              "WiFiManagerClientUnscheduleFromRunLoop", "WiFiDeviceClientScanAsync"]

    let manager: UnsafeMutableRawPointer
    let device: UnsafeMutableRawPointer
    private let copyCurrent: CopyCurrentNetwork?
    private let copyRecord: CopyRecord?
    private let copyProperty: CopyProperty?
    private let schedule: Schedule?
    private let unschedule: Unschedule?
    private let scanAsync: ScanAsync?
    private let lock = NSLock()

    private init(manager: UnsafeMutableRawPointer, device: UnsafeMutableRawPointer, symbols: [String: UnsafeMutableRawPointer]) {
        self.manager = manager
        self.device = device
        copyCurrent = symbols["WiFiDeviceClientCopyCurrentNetwork"].map { unsafeBitCast($0, to: CopyCurrentNetwork.self) }
        copyRecord = symbols["WiFiNetworkCopyRecord"].map { unsafeBitCast($0, to: CopyRecord.self) }
        copyProperty = symbols["WiFiDeviceClientCopyProperty"].map { unsafeBitCast($0, to: CopyProperty.self) }
        schedule = symbols["WiFiManagerClientScheduleWithRunLoop"].map { unsafeBitCast($0, to: Schedule.self) }
        unschedule = symbols["WiFiManagerClientUnscheduleFromRunLoop"].map { unsafeBitCast($0, to: Unschedule.self) }
        scanAsync = symbols["WiFiDeviceClientScanAsync"].map { unsafeBitCast($0, to: ScanAsync.self) }
    }

    /// Opens the framework and creates a client. Every step's outcome is written to `notes`.
    static func open(notes: inout [String], symbolsFound: inout [String: Bool], steps: inout JSON) -> MobileWiFiClient? {
        guard let handle = dlopen(path, RTLD_LAZY | RTLD_LOCAL) else {
            let e = dlerror().map { String(cString: $0) } ?? "failed"
            notes.append("dlopen: " + e)
            steps["dlopen"] = "failed: " + e
            return nil
        }
        steps["dlopen"] = "ok"
        var symbols: [String: UnsafeMutableRawPointer] = [:]
        for name in symbolNames {
            let s = dlsym(handle, name)
            symbolsFound[name] = s != nil
            if let s { symbols[name] = s }
        }
        steps["symbols"] = "\(symbols.count)/\(symbolNames.count)"
        guard let create = symbols["WiFiManagerClientCreate"].map({ unsafeBitCast($0, to: ManagerCreate.self) }),
              let devices = symbols["WiFiManagerClientCopyDevices"].map({ unsafeBitCast($0, to: CopyDevices.self) }) else {
            notes.append("dlsym: WiFiManagerClientCreate / WiFiManagerClientCopyDevices missing")
            return nil
        }
        guard let manager = create(kCFAllocatorDefault, 0) else {
            notes.append("WiFiManagerClientCreate returned NULL (no access to the Wi-Fi manager)")
            steps["clientCreate"] = "NULL"
            return nil
        }
        steps["clientCreate"] = "ok"
        let deviceArray = devices(manager)?.takeRetainedValue()
        steps["copyDevices"] = deviceArray == nil ? "NULL" : "array"
        steps["devices"] = deviceArray.map { CFArrayGetCount($0) } ?? 0
        guard let array = deviceArray, CFArrayGetCount(array) > 0, let first = CFArrayGetValueAtIndex(array, 0) else {
            notes.append("WiFiManagerClientCopyDevices returned " + (deviceArray == nil ? "NULL" : "an empty array") + " (access refused or Wi-Fi interface hidden)")
            return nil
        }
        let device = UnsafeMutableRawPointer(mutating: first)
        // The device object belongs to the array; keep one reference of our own for the client's lifetime.
        _ = Unmanaged<AnyObject>.fromOpaque(device).retain()
        notes.append("client created, devices: \(CFArrayGetCount(array))")
        return MobileWiFiClient(manager: manager, device: device, symbols: symbols)
    }

    static func dictionary(_ cf: CFDictionary?) -> [String: Any]? {
        guard let cf else { return nil }
        return cf as NSDictionary as? [String: Any]
    }

    /// The current network's record, or nil (not associated, or refused).
    func currentRecord() -> [String: Any]? {
        lock.lock(); defer { lock.unlock() }
        guard let copyCurrent, let copyRecord, let network = copyCurrent(device) else { return nil }
        defer { Unmanaged<AnyObject>.fromOpaque(network).release() }
        return MobileWiFiClient.dictionary(copyRecord(network)?.takeRetainedValue())
    }

    func property(_ name: String) -> Any? {
        lock.lock(); defer { lock.unlock() }
        guard let copyProperty else { return nil }
        return copyProperty(device, name as CFString)?.takeRetainedValue()
    }

    var canScan: Bool { scanAsync != nil && schedule != nil && copyRecord != nil }

    private final class ScanBox {
        var records: [[String: Any]]?
        var error: String?
        var done = false
        let copyRecord: CopyRecord
        let runLoop: CFRunLoop
        init(copyRecord: @escaping CopyRecord, runLoop: CFRunLoop) { self.copyRecord = copyRecord; self.runLoop = runLoop }
    }

    /// One scan on the calling thread's run loop, waiting at most `timeout` seconds. Call from a background thread.
    func scan(timeout: TimeInterval) -> (records: [[String: Any]]?, error: String?) {
        guard let scanAsync, let schedule, let copyRecord else { return (nil, "scan symbols missing") }
        lock.lock(); defer { lock.unlock() }
        let runLoop = CFRunLoopGetCurrent()!
        schedule(manager, runLoop, CFRunLoopMode.defaultMode.rawValue)
        defer { unschedule?(manager) }
        let box = ScanBox(copyRecord: copyRecord, runLoop: runLoop)
        let context = Unmanaged.passRetained(box)
        let callback: ScanCallback = { _, results, error, token in
            guard let token else { return }
            let box = Unmanaged<ScanBox>.fromOpaque(token).takeUnretainedValue()
            if let results {
                let array = Unmanaged<CFArray>.fromOpaque(results).takeUnretainedValue()
                var out: [[String: Any]] = []
                for i in 0..<min(CFArrayGetCount(array), 512) {
                    guard let item = CFArrayGetValueAtIndex(array, i) else { continue }
                    if let record = MobileWiFiClient.dictionary(box.copyRecord(UnsafeMutableRawPointer(mutating: item))?.takeRetainedValue()) { out.append(record) }
                }
                box.records = out
            }
            if error != nil { box.error = "scan callback error " + String(describing: error!) }
            box.done = true
            CFRunLoopStop(box.runLoop)
        }
        let status = scanAsync(device, NSDictionary() as CFDictionary, callback, context.toOpaque())
        if status != 0 {
            // The callback will not run; the retained context is released here.
            context.release()
            return (nil, "WiFiDeviceClientScanAsync returned \(status)")
        }
        let end = Date().addingTimeInterval(timeout)
        while !box.done, Date() < end { CFRunLoopRunInMode(.defaultMode, min(0.5, max(0.05, end.timeIntervalSinceNow)), true) }
        if !box.done { return (nil, "scan timed out after \(Int(timeout)) s") } // context leaks deliberately: a late callback may still use it
        context.release()
        return (box.records, box.error ?? (box.records == nil ? "scan returned no list" : nil))
    }
}

/// Outcome of the start-up probe, shown on the self-check page.
final class MobileWiFiProbe {
    var notes: [String] = []
    var symbols: [String: Bool] = [:]
    var client: MobileWiFiClient?
    var currentKeys: [String] = []
    var steps: JSON = [:]
    var currentReading: RadioReading?
    var scanCount: Int?
    var scanError: String?
    var skipped: String?
    var usable: Bool { client != nil && (currentReading?.rssi != nil || (scanCount ?? 0) > 0) }
    var summary: String { ((skipped.map { [$0] } ?? []) + notes + (scanError.map { ["scan: " + $0] } ?? [])).joined(separator: "; ") }

    static let guardKey = "mobilewifi-probe-in-progress"

    /// Runs the probe on a worker thread and waits at most `timeout` seconds. A crash during an earlier probe
    /// (the guard flag survived) skips it for good, so a refused framework can never stop the app from starting.
    static func run(timeout: TimeInterval) -> MobileWiFiProbe {
        let probe = MobileWiFiProbe()
        #if targetEnvironment(simulator)
        probe.skipped = "simulator: MobileWiFi is not available"
        probe.steps = ["dlopen": "skipped (simulator)"]
        return probe
        #else
        let defaults = UserDefaults.standard
        if defaults.bool(forKey: guardKey) {
            probe.skipped = "skipped: an earlier probe did not finish (the app stopped during it)"
            return probe
        }
        defaults.set(true, forKey: guardKey)
        defaults.synchronize()
        let done = DispatchSemaphore(value: 0)
        let worker = Thread {
            var notes: [String] = []
            var symbols: [String: Bool] = [:]
            var steps: JSON = [:]
            let client = MobileWiFiClient.open(notes: &notes, symbolsFound: &symbols, steps: &steps)
            var keys: [String] = []
            var reading: RadioReading?
            var count: Int?
            var error: String?
            if let client {
                if let record = client.currentRecord() {
                    keys = record.keys.sorted()
                    reading = MobileWiFiRadioSource.reading(record)
                    steps["currentRecord"] = "\(keys.count) keys"
                } else { notes.append("current network record: none"); steps["currentRecord"] = "none" }
                if client.canScan {
                    let result = client.scan(timeout: max(1, timeout - 2))
                    count = result.records?.count
                    error = result.error
                    steps["scan"] = result.error ?? "\(count ?? 0) networks"
                } else { error = "scan symbols missing"; steps["scan"] = "symbols missing" }
            }
            DispatchQueue.main.async {
                probe.notes += notes; probe.symbols = symbols; probe.client = client; probe.steps = steps
                probe.currentKeys = keys; probe.currentReading = reading; probe.scanCount = count; probe.scanError = error
            }
            done.signal()
        }
        worker.stackSize = 1 << 20
        worker.start()
        if done.wait(timeout: .now() + timeout) == .timedOut {
            probe.notes.append("probe timed out after \(Int(timeout)) s")
        }
        // The worker posted its results to the main queue; wait for them to land before returning.
        DispatchQueue.main.sync {}
        defaults.set(false, forKey: guardKey)
        return probe
        #endif
    }
}

/// Radio data from MobileWiFi, fed to the same page fields as the Android bridge.
final class MobileWiFiRadioSource: RadioSource {
    let id = "mobilewifi"
    let client: MobileWiFiClient
    private(set) var capabilities: RadioCapabilities
    private(set) var unavailableReason: String?
    private(set) var networks: [JSON] = []
    private let queue = DispatchQueue(label: "cn.wificlear.mobilewifi")
    private var scanning = false

    init(client: MobileWiFiClient, probe: MobileWiFiProbe) {
        self.client = client
        let r = probe.currentReading
        capabilities = RadioCapabilities(scan: (probe.scanCount ?? 0) > 0, signal: r?.rssi != nil, channel: r?.frequency != nil, rate: r?.linkSpeed != nil)
        unavailableReason = nil
    }

    static func reading(_ record: [String: Any]) -> RadioReading {
        var r = RadioReading()
        r.keys = record.keys.sorted()
        if let net = RadioRecord.network(record) {
            if let rssi = net["rssi"] as? Int, (-110...(-10)).contains(rssi) { r.rssi = rssi }
            r.frequency = net["frequency"] as? Int
            r.width = net["width"] as? Int
        }
        r.linkSpeed = RadioRecord.rate(record)
        return r
    }

    func scan(done: @escaping (String?) -> Void) {
        guard !scanning else { DispatchQueue.main.async { done(nil) }; return }
        scanning = true
        let thread = Thread { [weak self] in
            guard let self else { return }
            let result = self.client.scan(timeout: 12)
            let rows = (result.records ?? []).compactMap { RadioRecord.network($0) }
            DispatchQueue.main.async {
                self.scanning = false
                if result.records != nil { self.networks = rows; if !rows.isEmpty { self.capabilities.scan = true } }
                done(result.error)
            }
        }
        thread.start()
    }

    func current() -> RadioReading? {
        guard let record = client.currentRecord() else { return nil }
        return MobileWiFiRadioSource.reading(record)
    }
}
