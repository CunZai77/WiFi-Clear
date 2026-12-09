import AppKit
import AVFoundation
import UniformTypeIdentifiers

final class TonePlayer {
    private var engine: AVAudioEngine?
    private var player: AVAudioPlayerNode?
    private var last = Date.distantPast

    func play(rssi: Int, allowed: Bool) {
        guard allowed, (-110 ... -10).contains(rssi), Date().timeIntervalSince(last) >= 2.5 else { return }
        last = Date()
        let hz: Float = rssi >= -60 ? 880 : (rssi >= -80 ? 440 : 220)
        if !tone(hz) { NSBeep() }
    }

    private func tone(_ hz: Float) -> Bool {
        let engine = AVAudioEngine()
        let player = AVAudioPlayerNode()
        guard let format = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 1),
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 3528),
              let samples = buffer.floatChannelData else { return false }
        buffer.frameLength = 3528
        let channel = samples[0]
        for index in 0..<3528 {
            let time = Float(index) / 44100
            let attack = min(1, Float(index) / 180)
            let release = min(1, Float(3528 - index) / 180)
            channel[index] = sin(2 * Float.pi * hz * time) * 0.18 * attack * release
        }
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: format)
        do { try engine.start() } catch { return false }
        player.scheduleBuffer(buffer, completionHandler: nil)
        player.play()
        self.engine = engine
        self.player = player
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { [weak self] in
            self?.player?.stop()
            self?.engine?.stop()
        }
        return true
    }
}

final class Panels {
    var onError: (String) -> Void = { _ in }
    var onPlan: (String) -> Void = { _ in }

    func save(text: String, name: String, type: UTType, limit: Int, bom: Bool, window: NSWindow?) {
        guard text.count <= limit else {
            onError("内容有 \(text.count) 个字符，超过 \(limit)，没有写入。")
            return
        }
        let panel = NSSavePanel()
        panel.allowedContentTypes = [type]
        panel.nameFieldStringValue = name
        panel.canCreateDirectories = true
        begin(panel, window: window) { url in
            var data = Data(text.utf8)
            if bom { data = Data([0xEF, 0xBB, 0xBF]) + data }
            do { try data.write(to: url, options: .atomic) }
            catch { self.onError("没有写成文件：\(error.localizedDescription)") }
        }
    }

    func pickPlan(window: NSWindow?) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.jpeg, .png]
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        begin(panel, window: window) { url in
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url), let image = NSImage(data: data) else {
                self.onError("这张图打不开。")
                return
            }
            guard let jpeg = Self.jpeg(image) else {
                self.onError("这张图不能转成 JPEG。")
                return
            }
            self.onPlan("data:image/jpeg;base64," + jpeg.base64EncodedString())
        }
    }

    private func begin(_ panel: NSSavePanel, window: NSWindow?, done: @escaping (URL) -> Void) {
        let finish: (NSApplication.ModalResponse) -> Void = { response in
            guard response == .OK, let url = panel.url else { return }
            done(url)
        }
        if let window {
            panel.beginSheetModal(for: window, completionHandler: finish)
        } else {
            finish(panel.runModal())
        }
    }

    private static func jpeg(_ image: NSImage) -> Data? {
        let size = image.size
        guard size.width > 0, size.height > 0 else { return nil }
        let longSide = max(size.width, size.height)
        let scale = longSide > 2048 ? 2048 / longSide : 1
        let target = NSSize(width: floor(size.width * scale), height: floor(size.height * scale))
        guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(target.width), pixelsHigh: Int(target.height), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
        rep.size = target
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        image.draw(in: NSRect(origin: .zero, size: target), from: .zero, operation: .copy, fraction: 1)
        NSGraphicsContext.restoreGraphicsState()
        return rep.representation(using: .jpeg, properties: [.compressionFactor: 0.85])
    }
}
