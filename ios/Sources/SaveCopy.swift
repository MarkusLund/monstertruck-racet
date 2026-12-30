import Foundation

/// Kopien av fremgangen i kampanjen. localStorage i webvisningen kan bli slettet, så siden sender teksten hit hver gang den
/// lagrer, og får den tilbake i window.__saved før den kjører. Innholdet forstår bare siden.
nonisolated struct SaveCopy {
    static let maxBytes = 64 * 1024
    private static let key = "kampanje"
    let defaults: UserDefaults

    var text: String? { defaults.string(forKey: Self.key) }

    /// Tar vare på teksten. false når den er for stor eller ikke er et JSON-objekt, og da blir den forrige kopien stående.
    @discardableResult
    func save(_ text: String) -> Bool {
        guard text.utf8.count <= Self.maxBytes, (try? JSONSerialization.jsonObject(with: Data(text.utf8))) is [String: Any] else { return false }
        defaults.set(text, forKey: Self.key)
        return true
    }

    /// Skriptet som gir siden teksten. Den settes inn som en JSON-streng, så ingenting i den kan bli til kode.
    static func script(_ text: String) -> String? {
        guard let literal = try? JSONSerialization.data(withJSONObject: text, options: .fragmentsAllowed) else { return nil }
        return "window.__saved = \(String(decoding: literal, as: UTF8.self))"
    }
}
