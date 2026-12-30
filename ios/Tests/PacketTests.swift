import Foundation
import Testing
@testable import Monstertruck

/// #expect kan ikke kalle funksjoner som endrer en struct, så de to sidene ligger i en klasse.
private final class Side {
    var sealer: Sealer, opener: Opener
    init(key: Data, number: UInt16 = 1) { (sealer, opener) = (Sealer(key: key, number: number), Opener(key: key)) }
    func seal(_ text: String) -> Data? { sealer.seal(Data(text.utf8)) }
    func open(_ packet: Data) -> String? { opener.open(packet).map { String(decoding: $0, as: UTF8.self) } }
    func loss() -> Double { opener.loss() }
}

struct PacketTests {
    private let side = Side(key: .random(32), number: 3)

    @Test func pakkenÅpnesBareMedRiktigNøkkel() throws {
        let packet = try #require(side.seal("gass"))
        #expect(packet.count == 4 + Sealer.overhead)
        #expect(Opener.number(packet) == 3)
        #expect(packet.range(of: Data("gass".utf8)) == nil)
        #expect(Side(key: .random(32)).open(packet) == nil)
        #expect(side.open(packet) == "gass")
    }

    @Test func endretPakkeAvvises() throws {
        let packet = try #require(side.seal("sving"))
        for i in packet.indices {
            var changed = packet
            changed[i] ^= 1
            #expect(side.open(changed) == nil, "byte \(i)")
        }
        #expect(side.open(packet) == "sving") // de falske flyttet ikke løpenummeret
        #expect(side.open(Data()) == nil)
        #expect(side.open(packet.prefix(25)) == nil)
    }

    @Test func gamleOgGjentattePakkerKastes() {
        let packets = ["1", "2", "3", "4"].compactMap(side.seal)
        #expect(side.open(packets[1]) == "2")
        #expect(side.open(packets[1]) == nil)
        #expect(side.open(packets[0]) == nil)
        #expect(side.open(packets[3]) == "4")
        #expect(side.loss() == 0.5) // 1 og 3 kom ikke fram i tide
        #expect(side.loss() == 0)
    }

    @Test func sammeInnholdSerUliktUtHverGang() { #expect(side.seal("a")?.dropFirst(10) != side.seal("a")?.dropFirst(10)) }

    @Test func øyeblikksbildeKomprimeres() throws {
        let text = #"{"t":"snap","s":{"tr":[\#((0..<200).map { "\(Double($0) / 7)" }.joined(separator: ","))]}}"#
        let frame = Frame(text: text)
        #expect(frame.kind == .packed)
        #expect(frame.body.count < text.utf8.count / 2)
        #expect(try #require(Frame(frame.data)).text == text)
    }

    @Test func kortMeldingSendesSomDenEr() {
        let frame = Frame(text: #"{"t":"in","navn":"Brøl"}"#)
        #expect(frame.kind == .text)
        #expect(Frame(frame.data)?.text == #"{"t":"in","navn":"Brøl"}"#)
    }

    @Test func utpakkingHarTak() throws {
        let bomb = try #require(Zip.deflate(Data(count: 1_000_000)))
        #expect(bomb.count < Frame.maxBytes)
        #expect(Frame(.packed, bomb).text == nil)
        #expect(Zip.inflate(bomb, max: 1_000_000) == Data(count: 1_000_000))
        #expect(Zip.inflate(Data("tull og tøys".utf8), max: 100) == nil)
    }

    @Test func ukjentTypeAvvises() {
        #expect(Frame(Data()) == nil)
        #expect(Frame(Data([200, 1])) == nil)
    }

    @Test func tallSomByte() {
        #expect(UInt32(258).bytes == Data([0, 0, 1, 2]))
        #expect(UInt32(bytes: Data([9, 0, 0, 1, 2]).dropFirst()) == 258)
    }

    @Test func takPåMeldingerISekundet() {
        var limit = RateLimit()
        let start = ContinuousClock.now
        let first = (0..<500).count { _ in limit.allow(start) }
        let later = (0..<500).count { _ in limit.allow(start + .milliseconds(500)) }
        #expect(first == 120)
        #expect(later == 60)
    }
}

struct PairCodeTests {
    @Test func seksTegnSomIkkeForveksles() {
        let codes = (0..<200).map { _ in PairCode.make() }
        #expect(codes.allSatisfy { $0.count == 6 && !$0.contains { "IO01".contains($0) } })
        #expect(Set(codes).count == codes.count)
        #expect(PairCode.letters.count == 32)
    }

    @Test func kodenKanSkrivesInnPåFlereMåter() { #expect(PairCode.clean(" abc-2 34") == "ABC234") }

    @Test func nøkkelen() async {
        // Riktig svar er fra Pythons hashlib.pbkdf2_hmac('sha256', b'ABC234', b'salt', 200000).
        let key = await PairCode.key("ABC234", salt: Data("salt".utf8))
        #expect(key.map { String(format: "%02x", $0) }.joined() == "583434672d31e54c85093ffe97eeced95a729e4e96c407b0911fbe294fb7f980")
        #expect(await PairCode.key("ABC234", salt: Data("salz".utf8)) != key)
    }
}

struct ClientTests {
    @Test func ugyldigeSpillernumreFraVertenAvvises() throws {
        let numbers = try #require(JSONSerialization.jsonObject(with: Data("[1, 65535, 0, -1, 65536, 9e18, 1.5, \"1\", null]".utf8)) as? [Any])
        #expect(numbers.map(Client.number) == [1, 65535, nil, nil, nil, nil, nil, nil, nil])
    }
}
