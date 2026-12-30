import Foundation
import Network
import UIKit

/// Klientens side av nettet: finner spillet, kobler til med koden, og kommer tilbake av seg selv etter et brudd.
final class Client {
    private struct Wish { let id: String, pid: String, code: String, version: String, p2p: Bool }

    private let emit: Host.Emit
    private let finder = Finder()
    private let trouble = Trouble()
    private var wish: Wish?
    private var link: Link?
    private var inside = false // har vært inne i dette spillet
    private var deadline: Task<Void, Never>?
    private var connecting: Task<Void, Never>?
    private var attempt: Task<Void, Never>? // fristen for ett forsøk

    init(emit: @escaping Host.Emit) { self.emit = emit }

    func join(id: String, pid: String, code: String, version: String, p2p: Bool) {
        leave()
        wish = Wish(id: id, pid: pid, code: PairCode.clean(code), version: version, p2p: p2p)
        inside = false
        look()
    }

    func leave() { stop("quit"); wish = nil }

    func pause() {
        guard wish != nil else { return }
        stop("bg")
        if inside { emit("fast", [0]); emit("hostgone", ["bg"]) }
    }

    func resume() { if wish != nil { look() } }

    private func stop(_ why: String) {
        deadline?.cancel()
        deadline = nil
        connecting?.cancel()
        attempt?.cancel()
        finder.stop()
        trouble.clear()
        link?.close(why)
        link = nil
    }

    private func fail(_ why: String) {
        leave()
        emit("joinfail", [why])
    }

    /// Slår alltid opp verten på nytt, for porten er ny når den har byttet kode eller vært i bakgrunnen.
    private func look() {
        guard let wish else { return }
        // Frist på 12 sekunder med appen framme. Har vi vært inne, leter vi til verten er tilbake eller spilleren går.
        if !inside, deadline == nil {
            deadline = Task {
                var left = 12
                while left > 0 {
                    try? await Task.sleep(for: .seconds(1))
                    if Task.isCancelled { return }
                    if UIApplication.shared.applicationState == .active { left -= 1 }
                }
                fail("timeout")
            }
        }
        #if DEBUG
        if let direct = Debug.direct?.split(separator: ":"), direct.count == 2, let port = NWEndpoint.Port(String(direct[1])) {
            return connect(Room(direct: .hostPort(host: .init(String(direct[0])), port: port), id: wish.id), wish)
        }
        #endif
        finder.start(p2p: wish.p2p, found: { [weak self] rooms in
            guard let self, let room = rooms.first(where: { $0.id == wish.id }) else { return }
            self.finder.stop() // leting forstyrrer forbindelsen
            if room.version == wish.version { self.connect(room, wish) } else { self.fail("version") }
        }, problem: { [weak self] in if $0 == "denied" { self?.fail($0) } })
    }

    private func connect(_ room: Room, _ wish: Wish) {
        let p2p = wish.p2p && room.p2p
        // Annonsen kan være gammel (verten har byttet port), og da svarer ingen. Etter 6 sekunder leter vi på nytt.
        attempt?.cancel()
        attempt = Task {
            try? await Task.sleep(for: .seconds(6))
            if Task.isCancelled { return }
            connecting?.cancel()
            link?.close("quit")
            link = nil
            look()
        }
        connecting = Task {
            async let key = PairCode.key(wish.code, salt: room.salt)
            guard let address = await resolve(room.endpoint, p2p: p2p) else { return }
            let connection = NWConnection(to: address, using: Wire.tcp(key: await key, p2p: p2p))
            if !Task.isCancelled { open(connection, wish, p2p: p2p) }
        }
    }

    /// Finner adressen bak navnet i Bonjour. Kobler vi rett til navnet, skjuler systemet at koden var feil og prøver i det
    /// stille videre. En UDP-forbindelse slår opp uten å sende noe. nil når spilleren har gått videre i mellomtiden.
    private func resolve(_ endpoint: NWEndpoint, p2p: Bool) async -> NWEndpoint? {
        let probe = NWConnection(to: endpoint, using: Wire.udp(p2p: p2p))
        probe.start(queue: .main)
        defer { probe.cancel() }
        while !Task.isCancelled {
            if probe.state == .ready, let address = probe.currentPath?.remoteEndpoint { return address }
            try? await Task.sleep(for: .milliseconds(30))
        }
        return nil
    }

    private func open(_ connection: NWConnection, _ wish: Wish, p2p: Bool) {
        let link = Link(connection)
        self.link = link
        link.onReady = { [unowned link] in link.send(control: ["c": "hi", "pid": wish.pid, "v": wish.version]) }
        link.onWaiting = { [weak self] in
            // Avslag vises først når det har stått en stund, for spilleren kan være midt i å svare (se Trouble).
            if connection.currentPath?.unsatisfiedReason == .localNetworkDenied {
                self?.trouble.set(.dns(DNSServiceErrorType(kDNSServiceErr_PolicyDenied)), retry: {}, report: { self?.fail($0) })
            }
        }
        link.onControl = { [weak self, unowned link] message in
            switch message["c"] as? String {
            case "ok": self?.welcome(link, message, p2p: p2p)
            case "no": self?.fail(message["why"] as? String ?? "full")
            default: break
            }
        }
        link.onText = { [weak self] in self?.emit("data", [0, $0]) }
        link.onFast = { [weak self, unowned link] in self?.emit("fast", [link.fast ? 1 : 0]) }
        link.onStatus = { [weak self] rtt, loss in self?.emit("link", [["rtt": rtt, "loss": loss, "p2p": p2p]]) }
        link.onEnd = { [weak self] why, error in self?.lost(why, error) }
        link.start()
    }

    private func welcome(_ link: Link, _ message: [String: Any], p2p: Bool) {
        guard let number = Self.number(message["id"]), let up = key(message["up"]), let down = key(message["down"]) else { return fail("version") }
        deadline?.cancel()
        attempt?.cancel()
        trouble.clear()
        inside = true
        // UDP går til samme adresse som TCP kom fram til.
        var remote: NWEndpoint?
        if case .hostPort(let host, _) = link.tcp.currentPath?.remoteEndpoint, let port = message["port"] as? Int, let port = NWEndpoint.Port(rawValue: UInt16(clamping: port)), port != .any {
            remote = .hostPort(host: host, port: port)
        }
        link.arm(number: number, seal: up, open: down, makeUDP: { remote.map { NWConnection(to: $0, using: Wire.udp(p2p: p2p)) } })
        emit("hello", [Int(number)])
    }

    /// Nummeret verten har gitt oss. Verten kan være hvem som helst, så et tall utenfor 1–65535 må avvises her.
    static func number(_ value: Any?) -> UInt16? { (value as? Int).flatMap { UInt16(exactly: $0) }.flatMap { $0 > 0 ? $0 : nil } }

    private func key(_ value: Any?) -> Data? { (value as? String).flatMap { Data(base64Encoded: $0) }.flatMap { $0.count == 32 ? $0 : nil } }

    private func lost(_ why: String?, _ error: NWError?) {
        let welcomed = link?.number != 0
        link = nil
        attempt?.cancel()
        if welcomed { emit("fast", [0]); emit("hostgone", [why ?? "lost"]) }
        if case .tls = error { return fail("code") }
        if why == "quit" || why == "kick" { wish = nil; return }
        connecting = Task {
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { look() }
        }
    }

    func send(_ frame: Frame, fast: Bool) {
        guard inside, let link else { return }
        if fast { link.sendFast(frame) } else { link.send(frame) }
    }
}
