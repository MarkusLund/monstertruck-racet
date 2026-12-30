import CommonCrypto
import Compression
import CryptoKit
import Foundation

/// Det som går mellom to enheter: én byte med typen, så innholdet. Likt på TCP (med lengden foran) og UDP (forseglet).
nonisolated struct Frame {
    enum Kind: UInt8 {
        case control // JSON mellom Swift-sidene: hi, ok, no, bye
        case text // melding fra spillet
        case packed // melding fra spillet, komprimert
        case beat // livstegn på TCP
        case ping, pong // livstegn på UDP, med avsenderens klokke
    }

    static let maxBytes = 16 * 1024
    static let maxText = 64 * 1024

    let kind: Kind
    let body: Data

    init(_ kind: Kind, _ body: Data = Data()) {
        self.kind = kind
        self.body = body
    }

    init?(_ data: Data) {
        guard let first = data.first, let kind = Kind(rawValue: first) else { return nil }
        self.init(kind, data.dropFirst())
    }

    /// Øyeblikksbildene er 1–2 kB JSON. Komprimert får de plass i én UDP-pakke. Korte meldinger sendes som de er.
    init(text: String) {
        let raw = Data(text.utf8)
        if raw.count > 400, let small = Zip.deflate(raw) { self.init(.packed, small) } else { self.init(.text, raw) }
    }

    var data: Data { Data([kind.rawValue]) + body }

    var text: String? {
        let raw = kind == .packed ? Zip.inflate(body, max: Self.maxText) : kind == .text ? body : nil
        return raw.flatMap { String(data: $0, encoding: .utf8) }
    }
}

/// Rå deflate. Utpakkingen har et tak, så en liten pakke ikke kan bli til mange megabyte.
nonisolated enum Zip {
    /// nil når det ikke blir mindre.
    static func deflate(_ data: Data) -> Data? { run(data, max: data.count, compression_encode_buffer) }

    static func inflate(_ data: Data, max: Int) -> Data? { run(data, max: max, compression_decode_buffer) }

    private typealias Coder = (UnsafeMutablePointer<UInt8>, Int, UnsafePointer<UInt8>, Int, UnsafeMutableRawPointer?, compression_algorithm) -> Int

    private static func run(_ data: Data, max: Int, _ coder: Coder) -> Data? {
        guard !data.isEmpty else { return nil }
        var out = Data(count: max + 1) // én ekstra byte viser om taket ble nådd
        let n = out.withUnsafeMutableBytes { to in
            data.withUnsafeBytes { from in
                coder(to.bindMemory(to: UInt8.self).baseAddress!, max + 1, from.bindMemory(to: UInt8.self).baseAddress!, data.count, nil, COMPRESSION_ZLIB)
            }
        }
        return n > 0 && n <= max ? out.prefix(n) : nil
    }
}

/// Forsegler UDP-pakker: spillerens nummer (2 byte), løpenummer (8 byte), kryptert innhold og 16 byte signatur.
/// Hver retning har sin egen nøkkel, så et løpenummer aldri brukes to ganger med samme nøkkel.
nonisolated struct Sealer {
    static let overhead = 26

    private let key: SymmetricKey
    private let number: UInt16
    private var next: UInt64 = 1

    init(key: Data, number: UInt16) {
        self.key = SymmetricKey(data: key)
        self.number = number
    }

    mutating func seal(_ plain: Data) -> Data? {
        let head = number.bytes + next.bytes
        next += 1
        guard let box = try? ChaChaPoly.seal(plain, using: key, nonce: nonce(head), authenticating: head) else { return nil }
        return head + box.ciphertext + box.tag
    }
}

/// Åpner pakkene fra den andre siden. Gamle, dupliserte og fremmede pakker gir nil.
nonisolated struct Opener {
    private let key: SymmetricKey
    private var last: UInt64 = 0
    private var counted: UInt64 = 0, got: UInt64 = 0

    init(key: Data) { self.key = SymmetricKey(data: key) }

    /// Nummeret på spilleren en pakke sier den er fra. Må ikke stoles på før pakken er åpnet.
    static func number(_ packet: Data) -> UInt16? { packet.count >= Sealer.overhead ? UInt16(bytes: packet.prefix(2)) : nil }

    mutating func open(_ packet: Data) -> Data? {
        guard packet.count >= Sealer.overhead else { return nil }
        let head = Data(packet.prefix(10)), seq = UInt64(bytes: head.suffix(8))
        guard seq > last,
              let box = try? ChaChaPoly.SealedBox(nonce: nonce(head), ciphertext: packet.dropFirst(10).dropLast(16), tag: packet.suffix(16)),
              let plain = try? ChaChaPoly.open(box, using: key, authenticating: head) else { return nil }
        last = seq
        got += 1
        return plain
    }

    /// Andelen pakker som er borte siden forrige gang (0–1).
    mutating func loss() -> Double {
        let sent = last - counted, lost = sent - got
        (counted, got) = (last, 0)
        return sent == 0 ? 0 : Double(lost) / Double(sent)
    }
}

nonisolated private func nonce(_ head: Data) -> ChaChaPoly.Nonce { try! ChaChaPoly.Nonce(data: Data(count: 4) + head.suffix(8)) }

nonisolated extension FixedWidthInteger {
    /// Den viktigste byten først, som ellers på nettet.
    var bytes: Data { withUnsafeBytes(of: bigEndian) { Data($0) } }
    init(bytes: Data) { self = bytes.reduce(0) { $0 << 8 | Self($1) } }
}

/// Koden verten viser og de andre skriver inn, og nøkkelen til TLS som lages av den.
nonisolated enum PairCode {
    /// Uten I, O, 0 og 1, som er lette å forveksle.
    static let letters = Array("ABCDEFGHJKLMNPQRSTUVWXYZ23456789")

    static func make() -> String {
        #if DEBUG
        if let code = Debug.code { return code }
        #endif
        return String((0..<6).map { _ in letters.randomElement()! }) // systemets generator, trygg for koder
    }

    /// Små bokstaver, mellomrom og bindestrek er greit når koden skrives inn.
    static func clean(_ typed: String) -> String { typed.uppercased().filter(letters.contains) }

    /// PBKDF2 gjør hver gjetning dyr. Tar ca. et tidels sekund, så dette kjøres utenfor hovedtråden.
    @concurrent static func key(_ code: String, salt: Data) async -> Data {
        var key = Data(count: 32)
        let status = key.withUnsafeMutableBytes { out in
            salt.withUnsafeBytes { salt in
                CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), code, code.utf8.count,
                                     salt.bindMemory(to: UInt8.self).baseAddress, salt.count,
                                     CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), 200_000,
                                     out.bindMemory(to: UInt8.self).baseAddress, out.count)
            }
        }
        precondition(status == kCCSuccess)
        return key
    }
}

nonisolated extension Data {
    static func random(_ count: Int) -> Data { SymmetricKey(size: .init(bitCount: count * 8)).withUnsafeBytes { Data($0) } }
}

/// Tak på hvor mange meldinger én spiller får levert i sekundet. Resten kastes.
nonisolated struct RateLimit {
    static let perSecond = 120.0
    private var left = perSecond
    private var at: ContinuousClock.Instant?

    mutating func allow(_ now: ContinuousClock.Instant = .now) -> Bool {
        if let at { left = min(Self.perSecond, left + (now - at) / .seconds(1) * Self.perSecond) }
        at = now
        guard left >= 1 else { return false }
        left -= 1
        return true
    }
}
