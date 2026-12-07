import XCTest

/// Unit tests of the pure Swift parts (no device, no network). The simulator reads the repository's shared
/// resources directly, so the strings and the OUI table are the same files Android ships.
final class WiFiClearTests: XCTestCase {
    static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    static let res = repo.appendingPathComponent("app/src/main/res")

    override func setUp() {
        super.setUp()
        L10n.shared.root = WiFiClearTests.res
        L10n.shared.setChoice("en")
    }

    func testAndroidStringsLoadInEveryLanguage() throws {
        for lang in ["zh-CN", "zh-TW", "en", "ja", "ko", "tr", "ru", "de"] {
            let xml = try String(contentsOf: WiFiClearTests.res.appendingPathComponent(L10n.folder(lang)).appendingPathComponent("strings.xml"), encoding: .utf8)
            let table = L10n.parse(xml)
            XCTAssertGreaterThan(table.count, 250, lang)
            XCTAssertNotNil(table["terminal_connected"], lang)
        }
        XCTAssertEqual(L10n.s("terminal_connected", "SSH", "192.168.1.1", 22), "[SSH connected to 192.168.1.1:22]")
        L10n.shared.setChoice("zh-CN")
        XCTAssertTrue(L10n.s("test_error", "x").hasSuffix("x"))
        XCTAssertNotEqual(L10n.s("test_error", "x"), "Test error: x")
    }

    func testFormatAndEscapes() {
        XCTAssertEqual(L10n.format("%1$s / %2$d%%", ["a", 5]), "a / 5%")
        XCTAssertEqual(L10n.format("%s-%s", ["x", "y"]), "x-y")
        XCTAssertEqual(L10n.unescape("\"It\\'s\\n&amp; ok\""), "It's\n& ok")
    }

    func testLanguageResolutionMatchesThePage() {
        XCTAssertEqual(L10n.resolve("zh-Hant-HK"), "zh-TW")
        XCTAssertEqual(L10n.resolve("zh-HK"), "zh-TW")
        XCTAssertEqual(L10n.resolve("zh-Hans-CN"), "zh-CN")
        XCTAssertEqual(L10n.resolve("de_DE"), "de")
        XCTAssertNil(L10n.resolve("fr-FR"))
        XCTAssertEqual(L10n.pick(["fr-FR", "ja-JP"]), "ja")
        XCTAssertEqual(L10n.pick(["fr-FR"]), "en")
    }

    func testAddressesAndPorts() throws {
        XCTAssertEqual(ProbeConfig.address("192.168.1.1"), [192, 168, 1, 1])
        XCTAssertNil(ProbeConfig.address("192.168.1.255"))
        XCTAssertNil(ProbeConfig.address("127.0.0.1"))
        XCTAssertNil(ProbeConfig.address("01.2.3.4"))
        XCTAssertEqual(try ProbeConfig.ports("22, 80-82,443"), [22, 80, 81, 82, 443])
        XCTAssertThrowsError(try ProbeConfig.ports("1-300"))
        XCTAssertThrowsError(try ProbeConfig.ports("0"))
        XCTAssertEqual(try ProbeConfig.suitePorts("1-3, 5"), [1, 2, 3, 5])
        XCTAssertEqual(try ProbeConfig.hosts("10.0.0.7"), ["10.0.0.7"])
        XCTAssertEqual(try ProbeConfig.hosts("10.0.0.7/30"), ["10.0.0.5", "10.0.0.6"])
        XCTAssertThrowsError(try ProbeConfig.hosts("10.0.0.0/16"))
        XCTAssertEqual(try ProbeConfig.subnetHosts("192.168.3.40", 24).count, 254)
        XCTAssertNoThrow(try ProbeConfig.lanTarget("172.20.1.2"))
        XCTAssertThrowsError(try ProbeConfig.lanTarget("8.8.8.8"))
        XCTAssertTrue(ProbeConfig.onLink("192.168.1.20", "192.168.1.1", prefix: 24))
        XCTAssertFalse(ProbeConfig.onLink("192.168.1.20", "192.168.2.1", prefix: 24))
    }

    func testMacHandling() {
        XCTAssertEqual(ProbeConfig.normalizeMac("a:b:c:d:e:f"), "0a:0b:0c:0d:0e:0f")
        XCTAssertEqual(ProbeConfig.normalizeMac("AA:BB:CC:DD:EE:01"), "aa:bb:cc:dd:ee:01")
        XCTAssertEqual(ProbeConfig.normalizeMac("bad"), "")
        XCTAssertTrue(ProbeConfig.validMac("f4:6d:04:00:00:01"))
        XCTAssertFalse(ProbeConfig.validMac("02:00:00:00:00:00"))
        XCTAssertFalse(ProbeConfig.validMac("01:00:5e:00:00:01"))
    }

    func testDevicePtrRoundTrip() {
        let name = DeviceNameDns.reverseName([192, 168, 1, 23])
        XCTAssertEqual(name, "23.1.168.192.in-addr.arpa")
        let request = DeviceNameDns.request(name, id: 0x1234)
        // Reply: same question, one PTR answer pointing back at the question name, target "printer.lan".
        var reply = request
        reply[2] = 0x81; reply[3] = 0x80; reply[7] = 1
        reply += [0xc0, 0x0c, 0, 12, 0, 1, 0, 0, 0, 60]
        let target: [UInt8] = [7] + Array("printer".utf8) + [3] + Array("lan".utf8) + [0]
        reply += [0, UInt8(target.count)] + target
        XCTAssertEqual(DeviceNameDns.response(reply, length: reply.count, query: name, id: 0x1234), "printer.lan")
        XCTAssertEqual(DeviceNameDns.response(reply, length: reply.count, query: name, id: 0x9999), "")
    }

    func testOuiTableFromTheSharedAsset() throws {
        let text = try String(contentsOf: WiFiClearTests.repo.appendingPathComponent("app/src/main/assets/oui.tsv"), encoding: .utf8)
        let table = OuiTable.read(text)
        XCTAssertGreaterThan(table.count, 30000)
        var out: [String: Any] = [:]
        table.identity(into: &out, bssid: "06:11:22:33:44:55")
        XCTAssertEqual(out["addressKind"] as? String, "local")
        XCTAssertNil(out["manufacturer"])
    }

    func testRadioRecordMapping() {
        let record: [String: Any] = ["SSID_STR": "Lab", "BSSID": "a0:b:c:d:e:f", "RSSI": -61, "CHANNEL": 36, "CHANNEL_FLAGS": 0x10 | 0x400,
                                     "RSN_IE": ["IE_KEY_RSN_AUTHSELS": [2, 8]], "RATE": 866]
        let n = RadioRecord.network(record)!
        XCTAssertEqual(n["bssid"] as? String, "a0:0b:0c:0d:0e:0f")
        XCTAssertEqual(n["frequency"] as? Int, 5180)
        XCTAssertEqual(n["width"] as? Int, 80)
        XCTAssertEqual(n["center0"] as? Int, 5210)
        XCTAssertEqual(n["capabilities"] as? String, "[RSN-PSK][RSN-SAE]")
        XCTAssertEqual(RadioRecord.rate(record), 866)
        let six = RadioRecord.network(["BSSID": "00:11:22:33:44:55", "CHANNEL": 37, "CHANNEL_FLAGS": 0x2000 | 0x800])!
        XCTAssertEqual(six["frequency"] as? Int, 6135)
        XCTAssertEqual(six["center0"] as? Int, 5950 + 5 * 47)
        XCTAssertEqual(RadioRecord.network(["BSSID": "11:22:33:44:55:66", "CHANNEL": 6])?["frequency"] as? Int, 2437)
        XCTAssertNil(RadioRecord.network(["SSID_STR": "no bssid"]))
    }

    func testProvisioningProfileParsing() throws {
        let plist: [String: Any] = ["Name": "Test", "Entitlements": ["com.apple.developer.networking.wifi-info": true, "application-identifier": "TEAM.cn.wificlear.app.ios"]]
        let xml = try PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0)
        let wrapped = Data([0x30, 0x80, 0x06]) + xml + Data([0x00, 0x00])
        let profile = try XCTUnwrap(Provision.parse(wrapped))
        XCTAssertEqual(profile.name, "Test")
        XCTAssertEqual(profile.entitlements["com.apple.developer.networking.wifi-info"] as? Bool, true)
        XCTAssertEqual(Provision.describe(true), "true")
        XCTAssertEqual(Provision.describe("TEAM.cn.wificlear.app.ios"), "(text)")
        XCTAssertNil(Provision.parse(Data("no plist".utf8)))
    }

    func testHotspotReportRecordsWhatTheSystemGave() throws {
        var log = HotspotProviderLog()
        let list = [HotspotNetworkRecord(ssid: "Lab", bssid: "a0:0b:0c:0d:0e:0f", signal: 0.62, secure: true),
                    HotspotNetworkRecord(ssid: "", bssid: "a0:0b:0c:0d:0e:10", signal: nil, secure: nil)]
        log.record(command: "filterScanList", network: nil, list: list, now: 1000)
        log.record(command: "evaluate", network: list[0], list: nil, now: 2000)
        XCTAssertEqual(log.commands, ["filterScanList": 1, "evaluate": 1])
        XCTAssertEqual(log.lastList.count, 2)
        XCTAssertEqual(log.lastListCommand, "filterScanList")
        XCTAssertEqual(log.lastNetworkAt, 2000)
        XCTAssertEqual(log.fields, ["ssid", "bssid", "signalStrength", "isSecure"])
        var report = HotspotReport()
        report.evaluation = log
        let decoded = try XCTUnwrap(HotspotReport.decode(report.encoded()))
        XCTAssertEqual(decoded, report)
        XCTAssertEqual(HotspotReport.percent(0.62), 62)
        XCTAssertEqual(HotspotReport.percent(1), 100)
        XCTAssertNil(HotspotReport.percent(-0.1))
        XCTAssertNil(HotspotReport.percent(.nan))
        XCTAssertNil(HotspotReport.percent(nil))
        XCTAssertEqual(HotspotProviderLog().fields, [])
    }

    func testProfileArraysListEveryNetworkExtensionValue() {
        let values = ["app-proxy-provider", "content-filter-provider", "packet-tunnel-provider", "dns-proxy", "dns-settings", "relay", "url-filter-provider", "hotspot-provider"]
        XCTAssertEqual(Provision.describe(values), "[" + values.joined(separator: ", ") + "]")
        XCTAssertEqual(Provision.describe(["TEAM.*"]), "[1]")
    }

    func testOuiNamesTheVendorOfAGlobalBssid() throws {
        let text = try String(contentsOf: WiFiClearTests.repo.appendingPathComponent("app/src/main/assets/oui.tsv"), encoding: .utf8)
        let table = OuiTable.read(text)
        let bssid = "00:25:6c:00:00:01"
        var out: [String: Any] = [:]
        table.identity(into: &out, bssid: bssid)
        XCTAssertEqual(out["addressKind"] as? String, "global")
        XCTAssertTrue((out["manufacturer"] as? String ?? "").contains("Azimut"), "\(out)")
    }

    // evaluatedSSIDs: auth-only adds the current SSID and records it as ours; switching to the evaluation
    // experiment removes only what this app added; entries the app did not add are never touched.
    func testEvaluatedSSIDsAddOnlyOursAndRemoveOnlyOurs() {
        let a = HotspotSSIDPlan.apply(mode: .authOnly, current: "Home", list: ["Other"], ours: [])
        XCTAssertEqual(a.list, ["Other", "Home"]); XCTAssertEqual(a.ours, ["Home"]); XCTAssertNil(a.error)
        let b = HotspotSSIDPlan.apply(mode: .evaluation, current: "Home", list: a.list, ours: a.ours)
        XCTAssertEqual(b.list, ["Other"]); XCTAssertEqual(b.ours, [])
        // Already listed by someone else: kept, not claimed as ours.
        let c = HotspotSSIDPlan.apply(mode: .authOnly, current: "Other", list: ["Other"], ours: [])
        XCTAssertEqual(c.list, ["Other"]); XCTAssertEqual(c.ours, [])
        // Full with entries that are not ours: refused, list unchanged.
        let d = HotspotSSIDPlan.apply(mode: .authOnly, current: "Home", list: ["X", "Y"], ours: [])
        XCTAssertNotNil(d.error); XCTAssertEqual(d.list, ["X", "Y"])
        // Switching auth-only to another network replaces our old entry.
        let e = HotspotSSIDPlan.apply(mode: .authOnly, current: "Cafe", list: ["Home"], ours: ["Home"])
        XCTAssertEqual(e.list, ["Cafe"]); XCTAssertEqual(e.ours, ["Cafe"])
        // No current SSID: nothing added, an error says why.
        XCTAssertNotNil(HotspotSSIDPlan.apply(mode: .authOnly, current: nil, list: [], ours: []).error)
    }

    // Test builds 2 and 3 put the current SSID into evaluatedSSIDs next to the evaluation provider without a record.
    func testLegacyEvaluatedSSIDIsCleanedOnlyOnce() {
        let m = HotspotSSIDPlan.migrateLegacy(list: ["Home", "Corp"], current: "Home", recorded: false, evaluationProviderSet: true)
        XCTAssertEqual(m.list, ["Corp"]); XCTAssertEqual(m.removed, ["Home"])
        // Recorded by build 4 or later (e.g. experiment A on purpose): left alone.
        XCTAssertEqual(HotspotSSIDPlan.migrateLegacy(list: ["Home"], current: "Home", recorded: true, evaluationProviderSet: true).removed, [])
        // Auth-only configuration (no evaluation provider): left alone.
        XCTAssertEqual(HotspotSSIDPlan.migrateLegacy(list: ["Home"], current: "Home", recorded: false, evaluationProviderSet: false).removed, [])
        // The current SSID is not listed: other entries stay.
        XCTAssertEqual(HotspotSSIDPlan.migrateLegacy(list: ["Corp"], current: "Home", recorded: false, evaluationProviderSet: true).list, ["Corp"])
    }

    // App and extensions derive the same ordered channel list from their own entitlements.
    func testSharedChannelsComeFromEntitlementsInAFixedOrder() {
        XCTAssertEqual(HotspotChannels.concreteKeychainGroups(["T1.*", "T1.com.x", "*", "T1.com.x"]), ["T1.cn.wificlear.shared", "T1.com.x"])
        let list = HotspotChannels.all(appGroups: ["group.b", "group.a"], keychainGroups: ["T1.*"])
        XCTAssertEqual(list, [.appGroup("group.a"), .appGroup("group.b"), .keychain("T1.cn.wificlear.shared")])
        XCTAssertEqual(HotspotChannels.label(.appGroup("group.b"), in: list), "app-group #2")
        XCTAssertEqual(HotspotChannels.label(.keychain("T1.cn.wificlear.shared"), in: list), "keychain #1")
        XCTAssertEqual(HotspotChannels.mask("ABCDE12345.cn.wificlear.shared"), "ABC***red")
        XCTAssertFalse(HotspotChannels.mask("group.com.example").contains("example"))
    }

    // Darwin notification state: count in the high 32 bits, Unix seconds in the low 32 bits.
    func testSignalStatePacksCountAndTime() {
        let s = HotspotSignal.pack(count: 7, seconds: 1_765_000_000)
        XCTAssertEqual(HotspotSignal.unpack(s).count, 7)
        XCTAssertEqual(HotspotSignal.unpack(s).seconds, 1_765_000_000)
        XCTAssertEqual(HotspotSignal.unpack(0).count, 0)
    }

    // Entitlements read from a Mach-O code signature: thin arm64 file, then the same inside a fat wrapper.
    func testEntitlementsComeFromTheCodeSignature() throws {
        func le(_ v: UInt32) -> [UInt8] { withUnsafeBytes(of: v.littleEndian, Array.init) }
        func be(_ v: UInt32) -> [UInt8] { withUnsafeBytes(of: v.bigEndian, Array.init) }
        let xml = Array(#"<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>com.apple.developer.networking.networkextension</key><array><string>hotspot-provider</string></array></dict></plist>"#.utf8)
        let entBlob = be(0xFADE_7171) + be(UInt32(8 + xml.count)) + xml
        let superBlob = be(0xFADE_0CC0) + be(UInt32(12 + 8 + entBlob.count)) + be(1) + be(5) + be(20) + entBlob
        let sigOffset: UInt32 = 32 + 16
        var thin = le(0xFEED_FACF) + le(0x0100_000C) + le(0) + le(2) + le(1) + le(16) + le(0) + le(0) // mach_header_64
        thin += le(0x1D) + le(16) + le(sigOffset) + le(UInt32(superBlob.count))                         // LC_CODE_SIGNATURE
        thin += superBlob
        func dict(_ r: CodeSignatureEntitlements.Result) throws -> [String: Any] {
            guard case .entitlements(let data) = r else { XCTFail("\(r)"); return [:] }
            return try XCTUnwrap(PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any])
        }
        XCTAssertEqual(try dict(CodeSignatureEntitlements.read(Data(thin)))["com.apple.developer.networking.networkextension"] as? [String], ["hotspot-provider"])
        let fat = be(0xCAFE_BABE) + be(1) + be(0x0100_000C) + be(0) + be(4096) + be(UInt32(thin.count)) + be(12)
        let padded = fat + [UInt8](repeating: 0, count: 4096 - fat.count) + thin
        XCTAssertEqual(try dict(CodeSignatureEntitlements.read(Data(padded)))["com.apple.developer.networking.networkextension"] as? [String], ["hotspot-provider"])
        // No LC_CODE_SIGNATURE: unsigned. Not Mach-O at all: notMachO.
        let unsigned = le(0xFEED_FACF) + le(0x0100_000C) + le(0) + le(2) + le(0) + le(0) + le(0) + le(0)
        XCTAssertEqual(CodeSignatureEntitlements.read(Data(unsigned)), .unsigned)
        XCTAssertEqual(CodeSignatureEntitlements.read(Data("hello".utf8)), .notMachO)
    }

    /// A NEHotspotManager stand-in: what the system saved, and the values in memory.
    final class FakeManager: HotspotConfigTarget {
        var config = HotspotConfig()
        var saved = HotspotConfig()
        var failNext: Error?
        func load() async throws { config = saved }
        func save() async throws {
            if let e = failNext { failNext = nil; throw e }
            saved = config
        }
    }

    func testFailedSaveLeavesOnlyWhatTheSystemSaved() async {
        let m = FakeManager()
        let a = HotspotConfig(enabled: true, evaluation: "x.e", authentication: "x.a", ssids: [])
        let ok = await HotspotTransaction.save(m, a, load: { try await m.load() }, save: { try await m.save() })
        XCTAssertNil(ok)
        XCTAssertEqual(m.saved, a)
        // The build 5 case: authentication only fails; memory must not keep evaluation=nil with mode evaluation.
        m.failNext = NSError(domain: "NEHotspotManagerErrorDomain", code: 2)
        let b = HotspotConfig(enabled: true, evaluation: nil, authentication: "x.a", ssids: ["net"])
        let failed = await HotspotTransaction.save(m, b, load: { try await m.load() }, save: { try await m.save() })
        XCTAssertEqual((failed as NSError?)?.code, 2)
        XCTAssertEqual(m.config, a)
        XCTAssertEqual(m.saved, a)
        XCTAssertEqual(HotspotTransaction.mode(of: m.config, currentSSID: "net"), "evaluation")
    }

    func testOwnRecordsChangeOnlyAfterASuccessfulSave() {
        let before: (mode: String?, ours: [String]?) = ("evaluation", [])
        let failed = HotspotTransaction.commit(previous: before, planned: ("auth-only", ["net"]), saved: false)
        XCTAssertEqual(failed.mode, "evaluation")
        XCTAssertEqual(failed.ours, [])
        let saved = HotspotTransaction.commit(previous: before, planned: ("auth-only", ["net"]), saved: true)
        XCTAssertEqual(saved.mode, "auth-only")
        XCTAssertEqual(saved.ours, ["net"])
    }

    func testModeComesFromTheSavedValues() {
        func c(_ e: Bool, _ a: Bool, _ l: [String], on: Bool = true) -> HotspotConfig {
            HotspotConfig(enabled: on, evaluation: e ? "e" : nil, authentication: a ? "a" : nil, ssids: l)
        }
        XCTAssertEqual(HotspotTransaction.mode(of: c(true, true, ["n"], on: false), currentSSID: "n"), "off")
        XCTAssertEqual(HotspotTransaction.mode(of: c(true, true, ["n"]), currentSSID: "n"), "both-listed")
        XCTAssertEqual(HotspotTransaction.mode(of: c(true, true, []), currentSSID: "n"), "evaluation")
        XCTAssertEqual(HotspotTransaction.mode(of: c(false, true, ["n"]), currentSSID: "n"), "auth-only")
        XCTAssertEqual(HotspotTransaction.mode(of: c(false, true, ["other"]), currentSSID: "n"), "auth-only (current SSID not listed)")
        XCTAssertEqual(HotspotTransaction.mode(of: c(true, false, []), currentSSID: nil), "evaluation-only")
        XCTAssertEqual(HotspotSSIDPlan.apply(mode: .bothListed, current: "n", list: [], ours: []).list, ["n"])
    }

    func testMatrixCoversTheRequestedCombinations() {
        let m = HotspotTransaction.matrix(evaluation: "e", authentication: "a", current: "n")
        XCTAssertEqual(m.map { $0.id }, ["a", "b", "c", "d", "e", "f", "g"])
        let byId = Dictionary(uniqueKeysWithValues: m.map { ($0.id, $0.config) })
        XCTAssertEqual(byId["a"]!, HotspotConfig(enabled: true, evaluation: nil, authentication: "a", ssids: []))
        XCTAssertEqual(byId["b"]!, HotspotConfig(enabled: true, evaluation: nil, authentication: "a", ssids: ["n"]))
        XCTAssertEqual(byId["c"]!, HotspotConfig(enabled: true, evaluation: "e", authentication: "a", ssids: []))
        XCTAssertEqual(byId["d"]!, HotspotConfig(enabled: true, evaluation: "e", authentication: "a", ssids: ["n"]))
        XCTAssertEqual(byId["e"]!, HotspotConfig(enabled: true, evaluation: "e", authentication: nil, ssids: []))
        XCTAssertEqual(byId["f"]!?.enabled, false)
        XCTAssertEqual(byId["g"]!?.safariDomains, ["apple.com"])
        // Without a current SSID the listed cases are skipped, not saved with an empty list.
        let none = HotspotTransaction.matrix(evaluation: "e", authentication: "a", current: nil)
        XCTAssertEqual(none.filter { $0.config == nil }.map { $0.id }, ["b", "d", "f", "g"])
    }

    func testCountsAreAttributedToTheModeInEffect() {
        let segs = [HotspotCountSegment(mode: "evaluation", at: 1, counts: ["authentication.command": 0]),
                    HotspotCountSegment(mode: "both-listed", at: 2, counts: ["authentication.command": 3])]
        let per = HotspotCountSegment.perMode(segs, now: ["authentication.command": 5])
        XCTAssertEqual(per.map { $0.mode }, ["evaluation", "both-listed"])
        XCTAssertEqual(per.map { $0.deltas["authentication.command"] }, [3, 2])
        XCTAssertEqual(HotspotSignalSince.text(count: 5, lastMs: 100, reconnectAt: 200, countAtReconnect: nil), "0 since reconnect (earlier ones before it)")
        XCTAssertEqual(HotspotSignalSince.text(count: 5, lastMs: 300, reconnectAt: 200, countAtReconnect: 3), "2 since reconnect")
        XCTAssertEqual(HotspotSignalSince.text(count: 5, lastMs: 300, reconnectAt: 200, countAtReconnect: nil), "≥1 since reconnect")
        XCTAssertEqual(HotspotSignalSince.text(count: 0, lastMs: nil, reconnectAt: 200, countAtReconnect: nil), "0 since reconnect")
    }

    func testApplicationIdentifierIsComparedNotPrinted() {
        XCTAssertEqual(HotspotSigning.appIdentifier("TEAM.cn.app.ext", bundleId: "cn.app.ext"), "match")
        XCTAssertEqual(HotspotSigning.appIdentifier("TEAM.*", bundleId: "cn.app.ext"), "wildcard")
        XCTAssertEqual(HotspotSigning.appIdentifier("TEAM.cn.app.*", bundleId: "cn.app.ext"), "wildcard")
        XCTAssertEqual(HotspotSigning.appIdentifier("TEAM.cn.app", bundleId: "cn.app.ext"), "mismatch")
        XCTAssertEqual(HotspotSigning.appIdentifier(nil, bundleId: "cn.app.ext"), "missing")
    }

    /// Behaves like the phone in the second matrix run: saving isEnabled=false with providers set is refused with
    /// configurationInvalid, removeFromPreferences is accepted.
    final class StrictManager: HotspotConfigTarget {
        var config = HotspotConfig()
        var saved = HotspotConfig()
        var saves = 0
        var removeFails = false
        func load() async throws { config = saved }
        func save() async throws {
            saves += 1
            if !config.enabled && !config.isDefault { throw NSError(domain: "NEHotspotManagerErrorDomain", code: 2) }
            saved = config
        }
        func remove() async throws {
            if removeFails { throw NSError(domain: "NEHotspotManagerErrorDomain", code: 1) }
            saved = HotspotConfig()
        }
        var calls: HotspotMatrix.Calls {
            HotspotMatrix.Calls(load: { try await self.load() }, save: { try await self.save() }, remove: { try await self.remove() },
                                describe: { e in "\((e as NSError).domain) \((e as NSError).code)" })
        }
    }

    static let offWithProviders = HotspotConfig(enabled: false, evaluation: "x.e", authentication: "x.a", ssids: [])

    func testMatrixFromOffRestoresOffThroughRemove() async {
        let m = StrictManager()
        m.saved = Self.offWithProviders
        // The old restore (saving the "before" values) is what the phone refused.
        m.config = m.saved
        let old = await HotspotTransaction.save(m, Self.offWithProviders, load: { try await m.load() }, save: { try await m.save() })
        XCTAssertEqual((old as NSError?)?.code, 2)

        let cases = HotspotTransaction.matrix(evaluation: "x.e", authentication: "x.a", current: "net").filter { $0.id == "c" }
        let out = await HotspotMatrix.run(m, cases: cases, hasCurrentSSID: true, available: { _, _ in true }, calls: m.calls, stamp: "t")
        XCTAssertNil(out.restoreFailure)
        XCTAssertFalse(m.saved.enabled)
        XCTAssertTrue(out.lines.contains { $0.hasPrefix("c ") && $0.contains("saved") })
        XCTAssertTrue(out.lines.contains("restore: removeFromPreferences ok; read back matches before"))
        XCTAssertFalse(out.lines.contains { $0.hasPrefix("WARNING") })
    }

    func testMatrixRestoreFailureIsReportedAndStops() async {
        let m = StrictManager()
        m.saved = Self.offWithProviders
        m.removeFails = true
        let cases = HotspotTransaction.matrix(evaluation: "x.e", authentication: "x.a", current: "net").filter { $0.id == "c" }
        let out = await HotspotMatrix.run(m, cases: cases, hasCurrentSSID: true, available: { _, _ in true }, calls: m.calls, stamp: "t")
        XCTAssertNotNil(out.restoreFailure)
        let savesAfterRestore = m.saves
        XCTAssertEqual(savesAfterRestore, 1, "only case c was saved; nothing is saved after the failed restore")
        XCTAssertTrue(m.saved.enabled)
        XCTAssertEqual(out.lines.last?.hasPrefix("WARNING"), true)
        XCTAssertTrue(out.lines.contains { $0.hasPrefix("after: isEnabled=true") })
    }

    func testMatrixDoesNotRunWithoutTheCurrentSSID() async {
        let m = StrictManager()
        m.saved = Self.offWithProviders
        let cases = HotspotTransaction.matrix(evaluation: "x.e", authentication: "x.a", current: nil)
        let out = await HotspotMatrix.run(m, cases: cases, hasCurrentSSID: false, available: { _, _ in true }, calls: m.calls, stamp: "t")
        XCTAssertEqual(m.saves, 0)
        XCTAssertEqual(m.saved, Self.offWithProviders)
        XCTAssertEqual(out.lines.count, 1)
        XCTAssertNil(out.restoreFailure)
    }

    func testRestoredComparison() {
        XCTAssertTrue(HotspotMatrix.restored(before: Self.offWithProviders, after: HotspotConfig()))
        XCTAssertFalse(HotspotMatrix.restored(before: Self.offWithProviders, after: HotspotConfig(enabled: true, evaluation: "x.e", authentication: "x.a")))
        let on = HotspotConfig(enabled: true, evaluation: "x.e", authentication: "x.a", ssids: ["n"])
        XCTAssertTrue(HotspotMatrix.restored(before: on, after: on))
        XCTAssertFalse(HotspotMatrix.restored(before: on, after: HotspotConfig()))
    }
}
