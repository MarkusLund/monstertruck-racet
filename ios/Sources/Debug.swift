import Foundation

/// Launch-argumenter for utvikling og test i simulatoren. Finnes bare i DEBUG.
///   -side "?role=client&join=x"    siden appen starter på
///   -skript /sti/fil.js            kjøres i siden når den er lastet
///   -kode ABC234                   fast kode hos verten, og koden en klient bruker når siden ikke har sendt noen
///   -port 24900                    verten lytter på en fast port
///   -direkte 127.0.0.1:24900       koble rett til verten, uten å lete med Bonjour
nonisolated enum Debug {
    #if DEBUG
    static let query = value("-side") ?? ""
    static let code = value("-kode")
    static let port = value("-port").flatMap(UInt16.init)
    static let direct = value("-direkte")
    static let script = value("-skript").flatMap { try? String(contentsOfFile: $0, encoding: .utf8) }

    private static func value(_ name: String) -> String? {
        let args = ProcessInfo.processInfo.arguments
        guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
        return args[i + 1]
    }

    static func log(_ text: String) { FileHandle.standardError.write(Data("SPILL \(text)\n".utf8)) }
    #else
    static let query = ""
    #endif
}
