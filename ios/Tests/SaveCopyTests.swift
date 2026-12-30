import Foundation
import JavaScriptCore
import Testing
@testable import Monstertruck

struct SaveCopyTests {
    /// Et eget lager per test, så de ikke rører appens eller hverandres.
    private func withCopy(_ body: (SaveCopy, UserDefaults) -> Void) {
        let name = "test-\(UUID().uuidString)", defaults = UserDefaults(suiteName: name)!
        defer { defaults.removePersistentDomain(forName: name) }
        body(SaveCopy(defaults: defaults), defaults)
    }

    /// Kjører skriptet slik siden gjør, og leser det den sitter igjen med.
    private func run(_ script: String) -> String? {
        let context = JSContext()!
        context.evaluateScript("var window = {}")
        context.evaluateScript(script)
        #expect(context.exception == nil)
        #expect(context.evaluateScript("typeof kjort").toString() == "undefined")
        return context.evaluateScript("window.__saved").toString()
    }

    @Test func lagrerOgHenter() {
        withCopy { copy, defaults in
            #expect(copy.text == nil)
            #expect(copy.save(#"{"v":1,"profiles":[]}"#))
            #expect(SaveCopy(defaults: defaults).text == #"{"v":1,"profiles":[]}"#)
            #expect(copy.save(#"{"v":2}"#))
            #expect(copy.text == #"{"v":2}"#)
        }
    }

    @Test(arguments: ["", "{", "ikke json", "[1,2]", "\"tekst\"", "42", "null", #"{"v":1});kjort=1;({"#])
    func avviserOdelagtTekst(_ text: String) {
        withCopy { copy, _ in
            copy.save(#"{"v":1}"#)
            #expect(!copy.save(text))
            #expect(copy.text == #"{"v":1}"#)
        }
    }

    @Test func avviserForStorTekst() {
        let json = { (bytes: Int) in "{\"a\":\"\(String(repeating: "x", count: bytes - 8))\"}" }
        withCopy { copy, _ in
            #expect(copy.save(json(SaveCopy.maxBytes)))
            #expect(!copy.save(json(SaveCopy.maxBytes + 1)))
            #expect(copy.text == json(SaveCopy.maxBytes))
        }
    }

    @Test(arguments: [
        #"{"navn":"Rev \"den raske\" 'x' `y` ${kjort=1} \\"}"#,
        "{\n\t\"v\": 1\r\n}",
        "{\"a\":\"\u{2028}\u{2029}æøå 🚚\"}",
        #"{"a":"</script><script>kjort=1</script>"}"#,
        "\";kjort=1;//",
        "a\u{0}b\\",
    ])
    func tekstenBlirAldriKode(_ text: String) {
        #expect(SaveCopy.script(text).flatMap(run) == text)
    }
}
