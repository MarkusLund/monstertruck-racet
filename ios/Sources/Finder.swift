import Foundation
import Network

/// Et spill i nærheten, slik verten annonserer det.
struct Room {
    let id: String, name: String, version: String
    let salt: Data
    let p2p: Bool
    let endpoint: NWEndpoint

    init?(_ result: NWBrowser.Result) {
        guard case .bonjour(let txt) = result.metadata, let id = txt["id"], !id.isEmpty, let salt = txt["s"].flatMap({ Data(base64Encoded: $0) }) else { return nil }
        self.id = id
        self.salt = salt
        name = String((txt["n"] ?? "").prefix(40))
        version = txt["v"] ?? ""
        p2p = txt["p2p"] == "1"
        endpoint = result.endpoint
    }

    init(direct endpoint: NWEndpoint, id: String) {
        self.id = id
        self.endpoint = endpoint
        (name, version, salt, p2p) = ("", "", Self.directSalt, false)
    }

    /// Når verten har fast port (-port i DEBUG), kan den nås uten annonsering, og da må saltet være kjent.
    static let directSalt = Data("monstertruck".utf8)
}

/// Leter etter spill i nærheten med Bonjour.
final class Finder {
    private var browser: NWBrowser?
    private let trouble = Trouble()

    func start(p2p: Bool, found: @escaping @MainActor ([Room]) -> Void, problem: @escaping @MainActor (String) -> Void) {
        stop()
        let parameters = NWParameters()
        parameters.includePeerToPeer = p2p
        let browser = NWBrowser(for: .bonjourWithTXTRecord(type: Wire.service, domain: nil), using: parameters)
        self.browser = browser
        browser.stateUpdateHandler = { [weak self] state in
            MainActor.assumeIsolated {
                guard let self, self.browser === browser else { return }
                switch state {
                case .ready: self.trouble.clear()
                case .waiting(let error), .failed(let error):
                    self.trouble.set(error, retry: { self.start(p2p: p2p, found: found, problem: problem) }, report: problem)
                default: break
                }
            }
        }
        browser.browseResultsChangedHandler = { [weak self] results, _ in
            MainActor.assumeIsolated {
                guard self?.browser === browser else { return }
                // Samme spill kan komme på flere nett, eller to ganger rett etter at verten har fått ny kode.
                let rooms = Dictionary(results.compactMap(Room.init).map { ($0.id, $0) }, uniquingKeysWith: { $1 })
                found(rooms.values.sorted { ($0.name, $0.id) < ($1.name, $1.id) })
            }
        }
        browser.start(queue: .main)
    }

    func stop() {
        trouble.clear()
        browser?.cancel()
        browser = nil
    }
}
