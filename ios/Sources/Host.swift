import Foundation
import Network

/// Vertens side av nettet: annonserer spillet, slipper inn dem som har koden og gir hver av dem et fast nummer.
final class Host {
    typealias Emit = (String, [Any]) -> Void
    private static let maxPeers = 8 // fire medspillere og noen tilskuere
    private static let maxKnown = 200 // så mange ulike spillere huskes i én økt

    private(set) var id = "" // tilfeldig for hver økt, så ingen kan spores på den
    private let emit: Emit
    private var name = "", version = "", p2p = false
    private var code = "", salt = Data()
    private var listener: NWListener?, udp: NWListener?
    private let trouble = Trouble()
    private var opening: Task<Void, Never>?
    private var guests: [ObjectIdentifier: Link] = [:] // har ikke vist at de har koden ennå
    private var links: [Int: Link] = [:]
    private var numbers: [String: Int] = [:] // pid -> nummer, så den som kommer tilbake får plassen sin
    private var banned: Set<String> = []
    private var wrong = 0 // forsøk med feil kode på rad
    private var fastCount = 0

    init(emit: @escaping Emit) { self.emit = emit }

    func start(name: String, version: String, p2p: Bool) {
        stop()
        (self.name, self.version, self.p2p) = (String(name.prefix(40)), version, p2p)
        id = Data.random(6).map { String(format: "%02x", $0) }.joined()
        salt = Data.random(16)
        #if DEBUG
        if Debug.port != nil { salt = Room.directSalt }
        #endif
        code = PairCode.make()
        (numbers, banned) = ([:], [])
        open()
    }

    func stop() {
        guard !id.isEmpty else { return }
        id = ""
        disconnect("quit")
    }

    /// Appen går i bakgrunnen, og iOS stopper snart alt. De andre får vite det med en gang og kobler til igjen når vi er tilbake.
    func pause() { if !id.isEmpty { disconnect("bg") } }
    func resume() { if !id.isEmpty { open() } }

    private func disconnect(_ why: String) {
        opening?.cancel()
        closeListener()
        udp?.cancel()
        udp = nil
        for link in guests.values { link.close(why) }
        guests = [:]
        for number in links.keys { drop(number, why) }
    }

    private func closeListener() {
        trouble.clear()
        listener?.cancel()
        listener = nil
    }

    // MARK: Lytte

    private func open() {
        opening?.cancel()
        closeListener()
        wrong = 0
        opening = Task {
            let key = await PairCode.key(code, salt: salt)
            if Task.isCancelled { return }
            do { try listen(key) } catch { fail("network") }
        }
    }

    private func listen(_ key: Data) throws {
        if udp == nil {
            let udp = try NWListener(using: Wire.udp(p2p: p2p))
            udp.newConnectionHandler = { [weak self] connection in
                MainActor.assumeIsolated { self?.flow(connection) }
            }
            udp.start(queue: .main)
            self.udp = udp
        }
        var port = NWEndpoint.Port.any
        #if DEBUG
        port = Debug.port.flatMap(NWEndpoint.Port.init) ?? .any
        #endif
        let parameters = Wire.tcp(key: key, p2p: p2p)
        parameters.allowLocalEndpointReuse = true // samme port igjen med en gang når koden byttes
        let listener = try NWListener(using: parameters, on: port)
        // Navnet på tjenesten er tilfeldig. Det spillerne ser ligger i TXT, sammen med det en klient trenger for å koble til.
        listener.service = .init(name: Data.random(6).map { String(format: "%02x", $0) }.joined(), type: Wire.service, txtRecord: NWTXTRecord([
            "id": id, "n": name, "v": version, "s": salt.base64EncodedString(), "p2p": p2p ? "1" : "0",
        ]))
        listener.newConnectionHandler = { [weak self] connection in
            MainActor.assumeIsolated { self?.greet(connection) }
        }
        listener.stateUpdateHandler = { [weak self] state in
            MainActor.assumeIsolated {
                guard let self, self.listener === listener else { return }
                switch state {
                case .ready:
                    self.trouble.clear()
                    self.emit("hosting", [true, NSNull(), self.code])
                case .waiting(let error), .failed(let error):
                    self.trouble.set(error, retry: { self.open() }, report: { self.fail($0) })
                default: break
                }
            }
        }
        listener.start(queue: .main)
        self.listener = listener
    }

    private func fail(_ problem: String) {
        stop()
        emit("hosting", [false, problem, NSNull()])
    }

    // MARK: Slippe inn

    private func greet(_ connection: NWConnection) {
        guard guests.count < Self.maxPeers else { return connection.cancel() }
        let link = Link(connection), key = ObjectIdentifier(link)
        guests[key] = link
        link.onEnd = { [weak self] _, error in
            guard let self else { return }
            self.guests[key] = nil
            if case .tls = error { self.wrongCode() }
        }
        link.onControl = { [weak self, unowned link] message in
            guard let self, message["c"] as? String == "hi", let pid = message["pid"] as? String, 1...64 ~= pid.count else { return }
            self.guests[key] = nil
            self.admit(link, pid, version: message["v"] as? String ?? "")
        }
        link.start()
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(10))
            if let slow = self?.guests.removeValue(forKey: key) { slow.close("quit") }
        }
    }

    private func wrongCode() {
        wrong += 1
        // Har noen vært inne, beholdes koden: ellers kunne en fremmed som gjetter stenge ute en spiller som kobler til igjen.
        guard wrong >= 5, numbers.isEmpty else { return }
        code = PairCode.make()
        open()
    }

    private func admit(_ link: Link, _ pid: String, version: String) {
        let known = numbers[pid]
        let why = banned.contains(pid) ? "kick" : version != self.version ? "version"
            : links.count >= Self.maxPeers && known.flatMap({ links[$0] }) == nil ? "full"
            : known == nil && numbers.count >= Self.maxKnown ? "full" : nil
        if let why { return link.close(why, control: ["c": "no", "why": why]) }
        wrong = 0
        let number = known ?? numbers.count + 1
        numbers[pid] = number
        links[number]?.close("quit") // samme spiller med ny forbindelse
        links[number] = link

        let up = Data.random(32), down = Data.random(32)
        link.arm(number: UInt16(number), seal: down, open: up)
        link.limit = RateLimit()
        link.onControl = nil
        link.onText = { [weak self] text in self?.emit("data", [number, text]) }
        link.onFast = { [weak self] in self?.countFast() }
        link.onEnd = { [weak self, unowned link] _, _ in
            guard let self, self.links[number] === link else { return }
            self.drop(number, "quit")
        }
        link.send(control: ["c": "ok", "id": number, "port": Int(udp?.port?.rawValue ?? 0), "up": up.base64EncodedString(), "down": down.base64EncodedString()])
        emit("peer", [number, true])
    }

    private func drop(_ number: Int, _ why: String) {
        guard let link = links.removeValue(forKey: number) else { return }
        link.close(why)
        emit("peer", [number, false])
        countFast()
    }

    func kick(_ number: Int) {
        if let pid = numbers.first(where: { $0.value == number })?.key { banned.insert(pid) }
        drop(number, "kick")
    }

    /// Pakkene fra én adresse. Den må begynne med noe en av spillerne har forseglet.
    private func flow(_ connection: NWConnection) {
        var trusted = false
        connection.eachPacket { [weak self] packet, connection in
            let ok = Opener.number(packet).flatMap { self?.links[Int($0)] }?.take(packet, from: connection) == true
            trusted = trusted || ok
            if !trusted { connection.cancel() }
            return ok
        }
        connection.start(queue: .main)
    }

    private func countFast() {
        let n = links.values.count(where: \.fast)
        if n != fastCount { fastCount = n; emit("fast", [n]) }
    }

    // MARK: Sende

    /// `to` = nil: til alle unntatt `not`.
    func send(_ frame: Frame, to: Int?, not: [Int], fast: Bool) {
        for (number, link) in links where to.map({ $0 == number }) ?? !not.contains(number) {
            if fast { link.sendFast(frame) } else { link.send(frame) }
        }
    }
}
