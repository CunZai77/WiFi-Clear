import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// Sharing, saving files and picking a floor-plan image: the iOS counterparts of ACTION_SEND,
/// ACTION_CREATE_DOCUMENT and ACTION_OPEN_DOCUMENT.
final class Exporter: NSObject, UIDocumentPickerDelegate, PHPickerViewControllerDelegate {
    private var pendingFile: URL?
    private var saved = "", failed = ""
    private weak var host: WebViewController?
    private var imageDone: ((Result<String, Error>) -> Void)?

    func share(text: String, subject: String, from host: UIViewController) {
        let sheet = UIActivityViewController(activityItems: [ShareText(text: text, subject: subject)], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = host.view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.midY, width: 1, height: 1)
        host.present(sheet, animated: true)
    }

    /// Writes the text to a temporary file and lets the user save it with the system's "Save to Files" picker.
    func export(text: String, name: String, from host: WebViewController, saved: String, failed: String) {
        let clean = name.replacingOccurrences(of: "/", with: "-")
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(clean)
        do { try Data(text.utf8).write(to: url, options: .atomic) } catch { host.error(failed); return }
        pendingFile = url
        self.saved = saved; self.failed = failed; self.host = host
        let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
        picker.delegate = self
        host.present(picker, animated: true)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        cleanup()
        host?.error(saved)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { cleanup() }

    private func cleanup() {
        if let f = pendingFile { try? FileManager.default.removeItem(at: f) }
        pendingFile = nil
    }

    func pickImage(from host: UIViewController, done: @escaping (Result<String, Error>) -> Void) {
        var config = PHPickerConfiguration()
        config.filter = .images
        config.selectionLimit = 1
        let picker = PHPickerViewController(configuration: config)
        picker.delegate = self
        imageDone = done
        host.present(picker, animated: true)
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let done = imageDone else { return }
        imageDone = nil
        guard let provider = results.first?.itemProvider else { return }
        provider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, error in
            let result = Result<String, Error>(catching: {
                guard let data, error == nil else { throw ToolError(L10n.s("image_not_open")) }
                guard data.count <= 20 * 1_048_576 else { throw ToolError(L10n.s("image_too_large")) }
                return try Exporter.planImage(data)
            })
            DispatchQueue.main.async { done(result) }
        }
    }

    /// Same limits as MainActivity.readPlanImage: at most 1000 px on the long side, JPEG under 290 kB, as a data URL.
    static func planImage(_ data: Data) throws -> String {
        guard let image = UIImage(data: data), image.size.width > 0, image.size.height > 0, image.size.width * image.size.height <= 100_000_000 else { throw ToolError(L10n.s("image_format")) }
        let scale = min(1, 1000 / max(image.size.width, image.size.height))
        let size = CGSize(width: max(1, (image.size.width * scale).rounded()), height: max(1, (image.size.height * scale).rounded()))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        // Drawing applies the EXIF orientation, as the Android code does with ExifInterface.
        let drawn = UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        var jpeg = drawn.jpegData(compressionQuality: 0.7)
        if (jpeg?.count ?? 0) > 290_000 { jpeg = drawn.jpegData(compressionQuality: 0.4) }
        guard let out = jpeg else { throw ToolError(L10n.s("image_decode")) }
        guard out.count <= 290_000 else { throw ToolError(L10n.s("image_complex")) }
        return "data:image/jpeg;base64," + out.base64EncodedString()
    }
}

/// Shared text with a subject line for mail, like EXTRA_SUBJECT.
private final class ShareText: NSObject, UIActivityItemSource {
    let text: String, subject: String
    init(text: String, subject: String) { self.text = text; self.subject = subject }
    func activityViewControllerPlaceholderItem(_ c: UIActivityViewController) -> Any { text }
    func activityViewController(_ c: UIActivityViewController, itemForActivityType type: UIActivity.ActivityType?) -> Any? { text }
    func activityViewController(_ c: UIActivityViewController, subjectForActivityType type: UIActivity.ActivityType?) -> String { subject }
}
