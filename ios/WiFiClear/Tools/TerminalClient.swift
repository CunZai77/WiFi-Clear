import CryptoKit
import Foundation
import NIOCore
import NIOPosix
import NIOSSH

/// iOS port of TerminalClient.java: Telnet over a Wi-Fi-bound socket, SSH (password) with SwiftNIO SSH over the same
/// kind of socket. A first SSH connection without a fingerprint stops with the server's SHA-256 fingerprint so the
/// user can confirm it, as on Android.
final class TerminalClient {
    struct HostKeyRequired: Error { let fingerprint: String }

    private let lock = NSLock()
    private var closed = false
    private var fd: Int32 = -1
    private var ssh: Bool = false
    private var group: MultiThreadedEventLoopGroup?
    private var parent: Channel?
    private var child: Channel?
    private let writer = DispatchQueue(label: "cn.wificlear.terminal-writer")

    private var isClosed: Bool { lock.lock(); defer { lock.unlock() }; return closed }

    func run(kind: String, cfg: JSON, received: @escaping (String) -> Void) throws {
        let host = cfg.string("target")
        let port = cfg.int("port", kind == "ssh" ? 22 : 23)
        guard (1...65535).contains(port) else { throw ToolError(L10n.s("port_invalid")) }
        if kind == "ssh" { try runSsh(host: host, port: port, cfg: cfg, received: received) }
        else { try runTelnet(host: host, port: port, received: received) }
    }

    // MARK: Telnet

    private func runTelnet(host: String, port: Int, received: @escaping (String) -> Void) throws {
        let socket = wf_tcp_connect(host, Int32(port), 5000, 500)
        guard socket >= 0 else { throw ToolError(errnoText(-socket)) }
        lock.lock()
        if closed { lock.unlock(); Darwin.close(socket); return }
        fd = socket
        lock.unlock()
        received(L10n.s("terminal_connected", "TELNET", host, port) + "\n")
        var filter = TelnetFilter()
        var text = Utf8Stream()
        var buffer = [UInt8](repeating: 0, count: 2048)
        while !isClosed {
            let n = Darwin.read(socket, &buffer, buffer.count)
            if n > 0 {
                let clean = filter.process(buffer[0..<n]) { [weak self] answer in self?.writeRaw(answer) }
                let s = text.append(clean)
                if !s.isEmpty { received(s) }
            } else if n == 0 { break }
            else if errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR { continue }
            else { if isClosed { break }; throw ToolError(errnoText(errno)) }
        }
    }

    private func writeRaw(_ bytes: [UInt8]) {
        lock.lock(); let socket = fd; lock.unlock()
        guard socket >= 0 else { return }
        _ = bytes.withUnsafeBytes { Darwin.write(socket, $0.baseAddress, $0.count) }
    }

    // MARK: SSH

    private func runSsh(host: String, port: Int, cfg: JSON, received: @escaping (String) -> Void) throws {
        let fingerprint = cfg.string("fingerprint").trimmingCharacters(in: .whitespaces)
        let user = cfg.string("user"), password = cfg.string("password")
        if (!fingerprint.isEmpty && fingerprint.range(of: "^SHA256:[A-Za-z0-9+/]{43}$", options: .regularExpression) == nil) || user.isEmpty || user.count > 64 {
            throw ToolError(L10n.s("user_and_key"))
        }
        let socket = wf_tcp_connect(host, Int32(port), 5000, 0)
        guard socket >= 0 else { throw ToolError(errnoText(-socket)) }
        let group = MultiThreadedEventLoopGroup(numberOfThreads: 1)
        lock.lock()
        if closed { lock.unlock(); Darwin.close(socket); try? group.syncShutdownGracefully(); return }
        self.group = group
        ssh = true
        lock.unlock()

        let hostKeys = HostKeyCheck(expected: fingerprint)
        let auth = PasswordAuth(user: user, password: password)
        let parent: Channel
        do {
            parent = try ClientBootstrap(group: group)
                .channelInitializer { channel in
                    channel.pipeline.addHandlers([
                        NIOSSHHandler(role: .client(.init(userAuthDelegate: auth, serverAuthDelegate: hostKeys)), allocator: channel.allocator, inboundChildChannelInitializer: nil)
                    ])
                }
                .withConnectedSocket(socket).wait()
        } catch {
            Darwin.close(socket)
            throw error
        }
        lock.lock(); self.parent = parent; lock.unlock()

        let shellReady = parent.eventLoop.makePromise(of: Channel.self)
        var stream = Utf8Stream()
        parent.pipeline.handler(type: NIOSSHHandler.self).whenComplete { result in
            switch result {
            case .failure(let e): shellReady.fail(e)
            case .success(let handler):
                handler.createChannel(shellReady, channelType: .session) { child, type in
                    guard type == .session else { return child.eventLoop.makeFailedFuture(ToolError("SSH channel")) }
                    return child.pipeline.addHandler(ShellHandler { buffer in
                        let s = stream.append(Array(buffer.readableBytesView))
                        if !s.isEmpty { received(s) }
                    })
                }
            }
        }
        let wait = DispatchSemaphore(value: 0)
        var outcome: Result<Channel, Error>?
        shellReady.futureResult.whenComplete { outcome = $0; wait.signal() }
        parent.closeFuture.whenComplete { _ in wait.signal() }
        if wait.wait(timeout: .now() + 15) == .timedOut { outcome = .failure(ToolError(L10n.s("session_stopped"))) }
        guard case .success(let child)? = outcome else {
            parent.close(promise: nil)
            if let seen = hostKeys.observed {
                if fingerprint.isEmpty { throw HostKeyRequired(fingerprint: seen) }
                if seen != fingerprint { throw ToolError(L10n.s("hostkey_mismatch")) }
            }
            if case .failure(let e)? = outcome { throw e }
            throw ToolError(L10n.s("session_stopped"))
        }
        lock.lock(); self.child = child; let stopped = closed; lock.unlock()
        if stopped { child.close(promise: nil); return }
        received(L10n.s("terminal_connected", "SSH", host, port) + "\n")
        try? child.closeFuture.wait()
    }

    func send(_ line: String) {
        guard line.count <= 4096, !isClosed else { return }
        writer.async { [weak self] in
            guard let self, !self.isClosed else { return }
            let clean = line.replacingOccurrences(of: "\r", with: "").replacingOccurrences(of: "\n", with: "")
            self.lock.lock(); let isSsh = self.ssh; let child = self.child; self.lock.unlock()
            if isSsh {
                guard let child else { return }
                let buffer = child.allocator.buffer(string: clean + "\n")
                child.writeAndFlush(SSHChannelData(type: .channel, data: .byteBuffer(buffer)), promise: nil)
            } else {
                self.writeRaw(Array((clean + "\r\n").utf8))
            }
        }
    }

    func close() {
        lock.lock()
        if closed { lock.unlock(); return }
        closed = true
        let socket = fd, parent = parent, group = group
        fd = -1
        lock.unlock()
        if socket >= 0 { Darwin.shutdown(socket, SHUT_RDWR); Darwin.close(socket) }
        parent?.close(promise: nil)
        if let group { DispatchQueue.global().async { try? group.syncShutdownGracefully() } }
    }
}

/// Answers Telnet option negotiation (refuse DO, accept WILL ECHO / SGA) and strips commands from the text.
struct TelnetFilter {
    private var state = 0, command = 0

    mutating func process(_ input: ArraySlice<UInt8>, reply: ([UInt8]) -> Void) -> [UInt8] {
        var out: [UInt8] = []
        for b in input.map({ Int($0) }) {
            switch state {
            case 0: if b != 255 { out.append(UInt8(b)) } else { state = 1 }
            case 1:
                if b == 255 { state = 0; out.append(255) }
                else if (251...254).contains(b) { command = b; state = 2 }
                else if b == 250 { state = 3 } else { state = 0 }
            case 2:
                let answer = command == 253 ? 252 : command == 251 && (b == 1 || b == 3) ? 253 : command == 251 ? 254 : -1
                if answer != -1 { reply([255, UInt8(answer), UInt8(b)]) }
                state = 0
            case 3: if b == 255 { state = 4 }
            default: state = b == 240 ? 0 : 3
            }
        }
        return out
    }
}

/// Decodes UTF-8 across reads; malformed bytes become U+FFFD.
struct Utf8Stream {
    private var pending: [UInt8] = []

    mutating func append(_ bytes: [UInt8]) -> String {
        pending += bytes
        // Keep an incomplete trailing sequence for the next read.
        var cut = pending.count
        var back = 0
        while back < 3, cut - back - 1 >= 0 {
            let b = pending[cut - back - 1]
            if b & 0xC0 == 0x80 { back += 1; continue }
            let need = b >= 0xF0 ? 4 : b >= 0xE0 ? 3 : b >= 0xC0 ? 2 : 1
            if need > back + 1 { cut = cut - back - 1 }
            break
        }
        let ready = Array(pending[0..<cut])
        pending = Array(pending[cut...])
        return String(decoding: ready, as: UTF8.self)
    }
}

private final class ShellHandler: ChannelInboundHandler {
    typealias InboundIn = SSHChannelData
    private let onData: (ByteBuffer) -> Void
    init(onData: @escaping (ByteBuffer) -> Void) { self.onData = onData }

    func channelActive(context: ChannelHandlerContext) {
        let pty = SSHChannelRequestEvent.PseudoTerminalRequest(wantReply: false, term: "dumb", terminalCharacterWidth: 80, terminalRowHeight: 24,
                                                               terminalPixelWidth: 0, terminalPixelHeight: 0, terminalModes: .init([:]))
        context.triggerUserOutboundEvent(pty, promise: nil)
        context.triggerUserOutboundEvent(SSHChannelRequestEvent.ShellRequest(wantReply: false), promise: nil)
        context.fireChannelActive()
    }

    func channelRead(context: ChannelHandlerContext, data: NIOAny) {
        let message = unwrapInboundIn(data)
        if case .byteBuffer(let buffer) = message.data { onData(buffer) }
    }

    func errorCaught(context: ChannelHandlerContext, error: Error) { context.close(promise: nil) }
}

private final class PasswordAuth: NIOSSHClientUserAuthenticationDelegate {
    private let user: String, password: String
    private var offered = false
    init(user: String, password: String) { self.user = user; self.password = password }

    func nextAuthenticationType(availableMethods: NIOSSHAvailableUserAuthenticationMethods, nextChallengePromise: EventLoopPromise<NIOSSHUserAuthenticationOffer?>) {
        guard !offered, availableMethods.contains(.password) else { nextChallengePromise.succeed(nil); return }
        offered = true
        nextChallengePromise.succeed(NIOSSHUserAuthenticationOffer(username: user, serviceName: "", offer: .password(.init(password: password))))
    }
}

private final class HostKeyCheck: NIOSSHClientServerAuthenticationDelegate {
    private let expected: String
    private let lock = NSLock()
    private var seen: String?
    init(expected: String) { self.expected = expected }
    var observed: String? { lock.lock(); defer { lock.unlock() }; return seen }

    func validateHostKey(hostKey: NIOSSHPublicKey, validationCompletePromise: EventLoopPromise<Void>) {
        let parts = String(openSSHPublicKey: hostKey).split(separator: " ")
        guard parts.count >= 2, let blob = Data(base64Encoded: String(parts[1])) else { validationCompletePromise.fail(ToolError("host key")); return }
        let digest = Data(SHA256.hash(data: blob)).base64EncodedString().replacingOccurrences(of: "=", with: "")
        let fingerprint = "SHA256:" + digest
        lock.lock(); seen = fingerprint; lock.unlock()
        if !expected.isEmpty, fingerprint == expected { validationCompletePromise.succeed(()) }
        else { validationCompletePromise.fail(ToolError(L10n.s("check_hostkey"))) }
    }
}
