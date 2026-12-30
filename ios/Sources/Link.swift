import Foundation
import Network

/// Forbindelsen til én annen enhet, lik hos vert og klient: TLS over TCP for det som må fram, og forseglet UDP for det
/// som bare er verdt noe når det er ferskt. Kommer UDP ikke fram, går alt over TCP.
final class Link {
    var onReady: (() -> Void)?
    var onWaiting: (() -> Void)?
    /// Forbindelsen er brutt (`error`), eller den andre sa fra at den går (`why`). Kalles ikke etter close().
    var onEnd: ((_ why: String?, _ error: NWError?) -> Void)?
    var onControl: (([String: Any]) -> Void)?
    var onText: ((String) -> Void)?
    var onFast: (() -> Void)? // den raske kanalen kom opp eller falt bort
    var onStatus: ((_ rtt: Double, _ loss: Double) -> Void)? // hvert sekund
    var limit: RateLimit?

    let tcp: NWConnection
    private(set) var number: UInt16 = 0
    private(set) var fast = false
    private var udp: NWConnection?
    private var makeUDP: (() -> NWConnection?)?
    private var sealer: Sealer?, opener: Opener?
    private var busy = false, waiting: Frame? // én plass i køen: et nyere bilde erstatter det som ikke er sendt
    private var heard = ContinuousClock.now, pinged = ContinuousClock.now, echoed: ContinuousClock.Instant?
    private var pings: UInt32 = 0
    private var rtt = 0.0
    private var beat: Task<Void, Never>?
    private var ended = false

    init(_ tcp: NWConnection) { self.tcp = tcp }

    func start() {
        tcp.stateUpdateHandler = { [weak self] state in
            MainActor.assumeIsolated {
                switch state {
                case .ready: self?.ready()
                case .failed(let error): self?.end(nil, error)
                case .waiting(let error):
                    if case .tls = error { self?.end(nil, error) } else { self?.onWaiting?() } // feil kode blir ikke riktig av å vente
                default: break
                }
            }
        }
        tcp.start(queue: .main)
    }

    private func ready() {
        heard = .now
        read()
        beat = Task { [weak self] in
            for tick in 1... {
                try? await Task.sleep(for: .seconds(1))
                guard !Task.isCancelled else { return }
                self?.pulse(tick)
            }
        }
        onReady?()
    }

    /// Slår på UDP når partene er enige om nøklene. Klienten åpner forbindelsen (`makeUDP`), og verten svarer på den.
    func arm(number: UInt16, seal: Data, open: Data, makeUDP: (() -> NWConnection?)? = nil) {
        self.number = number
        sealer = Sealer(key: seal, number: number)
        opener = Opener(key: open)
        self.makeUDP = makeUDP
        connectUDP()
    }

    private func connectUDP() {
        guard let makeUDP else { return }
        udp?.cancel()
        udp = makeUDP()
        udp?.eachPacket { [weak self] packet, connection in self?.take(packet, from: connection) ?? false }
        udp?.start(queue: .main)
        ping()
    }

    private func pulse(_ tick: Int) {
        // Livstegnene kommer hvert sekund. Seks tapte på rad: den andre er borte.
        guard .now - heard < .seconds(6) else { return end(nil, nil) }
        send(Frame(.beat))
        if !fast, tick % 5 == 0 { connectUDP() } else { ping() }
        setFast(echoed.map { .now - $0 < .seconds(3) } ?? false)
        if let loss = opener?.loss() { onStatus?(rtt, loss) }
    }

    private func setFast(_ up: Bool) {
        guard up != fast else { return }
        fast = up
        onFast?()
    }

    private func ping() {
        pings += 1
        pinged = .now
        guard let packet = sealer?.seal(Frame(.ping, pings.bytes).data) else { return }
        udp?.send(content: packet, completion: .idempotent)
    }

    // MARK: Sende

    /// Kommer fram, og i rekkefølge.
    func send(_ frame: Frame) { tcp.send(content: framed(frame), completion: .idempotent) }

    func send(control: [String: Any]) {
        if let json = try? JSONSerialization.data(withJSONObject: control) { send(Frame(.control, json)) }
    }

    /// Bare det nyeste betyr noe. Er forrige ikke sendt ennå, tar denne plassen til den som venter.
    func sendFast(_ frame: Frame) {
        guard !busy else { waiting = frame; return }
        busy = true
        let done = NWConnection.SendCompletion.contentProcessed { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.busy = false
                if let next = self.waiting { self.waiting = nil; self.sendFast(next) }
            }
        }
        let data = frame.data
        if fast, let udp, data.count + Sealer.overhead <= min(udp.maximumDatagramSize, 1400), let packet = sealer?.seal(data) {
            udp.send(content: packet, completion: done)
        } else {
            tcp.send(content: framed(frame), completion: done)
        }
    }

    private func framed(_ frame: Frame) -> Data { UInt32(frame.body.count + 1).bytes + frame.data }

    // MARK: Motta

    private func read() {
        tcp.receive(minimumIncompleteLength: 4, maximumLength: 4) { [weak self] head, _, _, error in
            MainActor.assumeIsolated {
                guard let self, !self.ended, let head, head.count == 4 else { self?.end(nil, error); return }
                let length = Int(UInt32(bytes: head))
                guard 1...Frame.maxBytes ~= length else { return self.end(nil, nil) }
                self.tcp.receive(minimumIncompleteLength: length, maximumLength: length) { [weak self] data, _, _, error in
                    MainActor.assumeIsolated {
                        guard let self, let data, data.count == length else { self?.end(nil, error); return }
                        if self.ended { return }
                        self.heard = .now
                        if let frame = Frame(data) { self.handle(frame) }
                        self.read()
                    }
                }
            }
        }
    }

    /// Tar imot en UDP-pakke. false når den er gammel eller ikke fra den andre siden av denne forbindelsen.
    func take(_ packet: Data, from connection: NWConnection) -> Bool {
        guard !ended, let frame = opener?.open(packet).flatMap(Frame.init) else { return false }
        if udp !== connection { udp?.cancel(); udp = connection } // hos verten: klienten har fått ny adresse eller port
        switch frame.kind {
        case .ping:
            if let packet = sealer?.seal(Frame(.pong, frame.body).data) { connection.send(content: packet, completion: .idempotent) }
        case .pong:
            echoed = .now
            if frame.body == pings.bytes { rtt = (.now - pinged) / .milliseconds(1) }
            setFast(true)
        case .text, .packed: handle(frame)
        case .control, .beat: break
        }
        return true
    }

    private func handle(_ frame: Frame) {
        switch frame.kind {
        case .control:
            guard let message = try? JSONSerialization.jsonObject(with: frame.body) as? [String: Any] else { return }
            if message["c"] as? String == "bye" { end(message["why"] as? String ?? "quit", nil) } else { onControl?(message) }
        case .text, .packed:
            guard limit?.allow() ?? true, let text = frame.text else { return }
            onText?(text)
        case .beat, .ping, .pong: break
        }
    }

    // MARK: Avslutte

    /// Sier fra til den andre og kobler ned. Den andre får et halvt sekund på å lese beskjeden: lukkes forbindelsen mens
    /// det kommer data inn, kan TCP kaste det siste vi sendte.
    func close(_ why: String, control: [String: Any]? = nil) {
        guard !ended else { return }
        ended = true
        send(control: control ?? ["c": "bye", "why": why])
        beat?.cancel()
        udp?.cancel()
        Task {
            try? await Task.sleep(for: .milliseconds(500))
            tcp.cancel()
        }
    }

    private func end(_ why: String?, _ error: NWError?) {
        guard !ended else { return }
        ended = true
        beat?.cancel()
        udp?.cancel()
        tcp.cancel()
        onEnd?(why, error)
    }
}

extension NWConnection {
    /// Leser UDP-pakker til `take` ikke vil ha dem mer eller forbindelsen er over.
    func eachPacket(_ take: @escaping @MainActor (Data, NWConnection) -> Bool) {
        receiveMessage { data, _, _, error in
            MainActor.assumeIsolated {
                guard error == nil, let data else { return }
                _ = take(data, self)
                self.eachPacket(take)
            }
        }
    }
}

/// Innstillingene for forbindelsene mellom enhetene.
nonisolated enum Wire {
    static let service = "_monstertruck._tcp"

    /// TLS 1.2 med nøkkelen fra koden i stedet for sertifikater (TLS 1.3 støtter ikke det i Network.framework).
    static func tcp(key: Data, p2p: Bool) -> NWParameters {
        let tls = NWProtocolTLS.Options(), options = tls.securityProtocolOptions
        sec_protocol_options_add_pre_shared_key(options, key.dispatch, Data("monstertruck".utf8).dispatch)
        sec_protocol_options_set_min_tls_protocol_version(options, .TLSv12)
        sec_protocol_options_set_max_tls_protocol_version(options, .TLSv12)
        // Med ECDHE i tillegg til koden kan ikke et opptak av trafikken brukes til å prøve ut koder i etterkant.
        sec_protocol_options_append_tls_ciphersuite(options, tls_ciphersuite_t(rawValue: UInt16(TLS_ECDHE_PSK_WITH_CHACHA20_POLY1305_SHA256))!)
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        return common(NWParameters(tls: tls, tcp: tcp), p2p)
    }

    static func udp(p2p: Bool) -> NWParameters {
        let udp = common(.udp, p2p)
        udp.serviceClass = .interactiveVideo
        return udp
    }

    /// Direkte Wi-Fi (`p2p`) gjør alt annet på nettet tregere, så det er bare på når spilleren har valgt det.
    private static func common(_ parameters: NWParameters, _ p2p: Bool) -> NWParameters {
        parameters.includePeerToPeer = p2p
        parameters.prohibitedInterfaceTypes = [.cellular]
        return parameters
    }
}

nonisolated private extension Data {
    var dispatch: dispatch_data_t { withUnsafeBytes { DispatchData(bytes: $0) } as dispatch_data_t }
}
