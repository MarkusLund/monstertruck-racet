import Network
import UIKit

/// Avgjør når en feil fra Bonjour skal vises. iOS svarer «avslått» også mens spørsmålet om lokalt nettverk står på
/// skjermen. Da er appen inaktiv, så vi venter til den har vært aktiv i to sekunder uten at feilen gikk over.
final class Trouble {
    private var watch: Task<Void, Never>?

    /// `retry` kalles når spilleren har svart, `report` får «denied» eller «network».
    func set(_ error: NWError, retry: @escaping () -> Void, report: @escaping (String) -> Void) {
        guard watch == nil else { return }
        watch = Task {
            var calm = 0, asked = false
            while calm < 2 {
                try? await Task.sleep(for: .seconds(1))
                if Task.isCancelled { return }
                let active = UIApplication.shared.applicationState == .active
                if active, asked { retry() }
                asked = !active
                calm = active ? calm + 1 : 0
            }
            report(Self.name(error))
        }
    }

    func clear() {
        watch?.cancel()
        watch = nil
    }

    nonisolated static func name(_ error: NWError) -> String {
        if case .dns(let code) = error, Int(code) == kDNSServiceErr_PolicyDenied { return "denied" }
        return "network"
    }
}
