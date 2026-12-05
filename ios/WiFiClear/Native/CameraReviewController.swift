import AVFoundation
import UIKit

/// iOS port of CameraReviewActivity: a two-round optical bright-spot check with the back camera.
/// Candidates are bright points that stand out from their surroundings; they are not device identifications.
final class CameraReviewController: UIViewController, AVCaptureVideoDataOutputSampleBufferDelegate, AVCapturePhotoCaptureDelegate {
    static func present(from parent: UIViewController) {
        let c = CameraReviewController()
        c.modalPresentationStyle = .fullScreen
        parent.present(c, animated: true)
    }

    private let session = AVCaptureSession()
    private let photo = AVCapturePhotoOutput()
    private let frames = AVCaptureVideoDataOutput()
    private let queue = DispatchQueue(label: "cn.wificlear.camera")
    private var preview: AVCaptureVideoPreviewLayer!
    private let marks = CAShapeLayer()
    private let status = UILabel()
    private var step = 0, count = 0
    private var capturing = false
    private var captures: [JSON] = []
    private var last = 0.0
    private var points: [CGPoint] = []

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = WebViewController.ground
        status.numberOfLines = 0
        status.font = .preferredFont(forTextStyle: .headline)
        let note = UILabel()
        note.numberOfLines = 0
        note.font = .preferredFont(forTextStyle: .footnote)
        note.text = L10n.s("cam_intro")
        let frame = UIView()
        frame.backgroundColor = .black
        frame.clipsToBounds = true
        preview = AVCaptureVideoPreviewLayer(session: session)
        preview.videoGravity = .resizeAspectFill
        frame.layer.addSublayer(preview)
        marks.strokeColor = UIColor(red: 0.95, green: 0.76, blue: 0.31, alpha: 1).cgColor
        marks.fillColor = UIColor.clear.cgColor
        marks.lineWidth = 3
        frame.layer.addSublayer(marks)
        let capture = button(L10n.s("cam_capture"), #selector(captureTapped), primary: true)
        let next = button(L10n.s("cam_next"), #selector(nextTapped))
        let restart = button(L10n.s("cam_restart"), #selector(restartTapped))
        let back = button(L10n.s("cam_back"), #selector(closeTapped))
        let buttons = UIStackView(arrangedSubviews: [capture, next, restart, back])
        buttons.axis = .vertical
        buttons.spacing = 8
        let stack = UIStackView(arrangedSubviews: [status, frame, note, buttons])
        stack.axis = .vertical
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 16), stack.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -16),
            stack.topAnchor.constraint(equalTo: g.topAnchor, constant: 12), stack.bottomAnchor.constraint(equalTo: g.bottomAnchor, constant: -12),
        ])
        frame.setContentHuggingPriority(.defaultLow, for: .vertical)
        update()
        AVCaptureDevice.requestAccess(for: .video) { granted in
            DispatchQueue.main.async { granted ? self.open() : (self.status.text = L10n.s("cam_no_permission")) }
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        if let host = preview.superlayer { preview.frame = host.bounds; marks.frame = host.bounds; drawMarks() }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        queue.async { if self.session.isRunning { self.session.stopRunning() } }
    }

    private func button(_ title: String, _ action: Selector, primary: Bool = false) -> UIButton {
        var config = primary ? UIButton.Configuration.filled() : UIButton.Configuration.tinted()
        config.title = title
        config.baseBackgroundColor = UIColor(red: 0.28, green: 0.35, blue: 0.02, alpha: 1)
        config.baseForegroundColor = primary ? .white : .label
        let b = UIButton(configuration: config)
        b.addTarget(self, action: action, for: .touchUpInside)
        return b
    }

    private func update() {
        status.text = L10n.s("cam_status", L10n.s(step == 0 ? "cam_round1" : "cam_round2"), count, captures.count)
    }

    private func open() {
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else {
            status.text = L10n.s("cam_open_failed", "no camera")
            return
        }
        queue.async {
            do {
                let input = try AVCaptureDeviceInput(device: device)
                self.session.beginConfiguration()
                self.session.sessionPreset = .hd1280x720
                if self.session.canAddInput(input) { self.session.addInput(input) }
                self.frames.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]
                self.frames.alwaysDiscardsLateVideoFrames = true
                self.frames.setSampleBufferDelegate(self, queue: self.queue)
                if self.session.canAddOutput(self.frames) { self.session.addOutput(self.frames) }
                if self.session.canAddOutput(self.photo) { self.session.addOutput(self.photo) }
                self.session.commitConfiguration()
                self.session.startRunning()
            } catch {
                DispatchQueue.main.async { self.status.text = L10n.s("cam_open_failed", String(describing: type(of: error))) }
            }
        }
    }

    /// Same detector as Android: every 12th pixel of the luma plane, at least 235 and 70 above the mean of four
    /// neighbours 10 px away; candidates closer than 4.5% of the frame merge; at most 40.
    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        let now = Clock.ms
        guard now - last >= 600, step <= 1, let pixels = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        last = now
        CVPixelBufferLockBaseAddress(pixels, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(pixels, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddressOfPlane(pixels, 0) else { return }
        let w = CVPixelBufferGetWidthOfPlane(pixels, 0), h = CVPixelBufferGetHeightOfPlane(pixels, 0), row = CVPixelBufferGetBytesPerRowOfPlane(pixels, 0)
        let y8 = base.assumingMemoryBound(to: UInt8.self)
        func at(_ x: Int, _ y: Int) -> Int { Int(y8[y * row + x]) }
        var found: [CGPoint] = []
        var y = 12
        while y < h - 12 {
            var x = 12
            while x < w - 12 {
                let v = at(x, y)
                if v >= 235 {
                    let around = (at(x - 10, y) + at(x + 10, y) + at(x, y - 10) + at(x, y + 10)) / 4
                    if v - around >= 70 {
                        // The sensor frame is landscape; the screen is portrait (rotated 90 degrees clockwise).
                        let p = CGPoint(x: 1 - CGFloat(y) / CGFloat(h), y: CGFloat(x) / CGFloat(w))
                        if !found.contains(where: { hypot($0.x - p.x, $0.y - p.y) < 0.045 }), found.count < 40 { found.append(p) }
                    }
                }
                x += 12
            }
            y += 12
        }
        DispatchQueue.main.async { self.points = found; self.count = found.count; self.drawMarks(); self.update() }
    }

    private func drawMarks() {
        let path = UIBezierPath()
        let size = marks.bounds.size
        for p in points {
            let c = preview.layerPointConverted(fromCaptureDevicePoint: CGPoint(x: p.y, y: 1 - p.x))
            path.append(UIBezierPath(arcCenter: c.x.isFinite ? c : CGPoint(x: p.x * size.width, y: p.y * size.height), radius: 18, startAngle: 0, endAngle: .pi * 2, clockwise: true))
        }
        marks.path = path.cgPath
    }

    @objc private func captureTapped() {
        guard session.isRunning, captures.count < 30 else { return }
        if capturing { status.text = L10n.s("cam_busy"); return }
        capturing = true
        photo.capturePhoto(with: AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg]), delegate: self)
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        let found = count, round = step
        defer { capturing = false }
        guard error == nil, let data = photo.fileDataRepresentation() else { status.text = L10n.s("cam_record_failed"); return }
        do {
            let dir = try CameraReviewController.folder()
            let name = "frame-\(Clock.wallMs).jpg"
            try data.write(to: dir.appendingPathComponent(name), options: .atomic)
            captures.append(["time": Clock.wallMs, "round": round == 0 ? "wall" : "ceiling", "candidates": found, "photo": name])
            update()
        } catch { status.text = L10n.s("cam_record_failed") }
    }

    static func folder() throws -> URL {
        let dir = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("optical-review")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    @objc private func nextTapped() {
        if step == 0 { step = 1; update(); return }
        if capturing { status.text = L10n.s("cam_busy_finish"); return }
        do {
            let record: JSON = ["schema": "optical-review-1", "time": Clock.wallMs, "captures": captures, "interpretation": L10n.s("cam_interpretation")]
            try Data(Js.encode(record).utf8).write(to: try CameraReviewController.folder().appendingPathComponent("last.json"), options: .atomic)
            let alert = UIAlertController(title: L10n.s("cam_done_title"), message: L10n.s("cam_done_body", captures.count), preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: L10n.s("cam_keep_looking"), style: .cancel))
            alert.addAction(UIAlertAction(title: L10n.s("cam_back"), style: .default) { _ in self.dismiss(animated: true) })
            present(alert, animated: true)
        } catch { status.text = L10n.s("cam_save_failed") }
    }

    @objc private func restartTapped() {
        if capturing { status.text = L10n.s("cam_busy_restart"); return }
        step = 0; captures.removeAll(); count = 0; points = []
        drawMarks(); update()
    }

    @objc private func closeTapped() { dismiss(animated: true) }
}
