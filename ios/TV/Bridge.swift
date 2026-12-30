import UIKit

/// Det spillet ber om fra tvOS, med de samme meldingene som i iPhone-appen (docs/ios/flerspiller.md del 6). TV-en er alltid vert.
final class Bridge {
    var emit: (String, [Any]) -> Void = { _, _ in }
    private lazy var host = Host(emit: { [weak self] in self?.emit($0, $1) })
    private lazy var pads = Pads { [weak self] in self?.emit("pads", [$0]) }
    private lazy var remote = Remote { [weak self] in self?.emit($0, $1) }
    private var atHome = false // øverst i menyen, der UIKit også får knappene (se changedHome)

    /// Er det fjernkontrollens tilbake-knapp, trykket der den skal gå ut av appen? ○ på en kontroller gir det samme trykket i UIKit.
    var leaves: Bool { atHome && remote.menuDown }

    /// En knapp på en fjernkontroll, fra UIKit. Tastaturet kommer fra GameController.
    func press(_ press: UIPress, _ down: Bool) {
        let type = press.type
        guard press.key == nil, [.upArrow, .downArrow, .leftArrow, .rightArrow, .select, .playPause, .menu].contains(type) else { return }
        guard atHome, down else { return remote.press(type, !atHome && down) }
        // Her kommer trykkene fra kontrollerne og Siri Remote også, i tillegg til at de kommer fra GameController. Da telles de bare der.
        guard type != .menu else { return }
        Task {
            try? await Task.sleep(for: .milliseconds(40))
            if ProcessInfo.processInfo.systemUptime - max(pads.usedAt, remote.usedAt) > 0.3 { remote.tap(type) }
        }
    }
    var changedHome: (Bool) -> Void = { _ in }

    func receive(_ m: [String: Any]) {
        let number = { (key: String) in (m[key] as? NSNumber)?.floatValue ?? 0 }
        switch m["c"] as? String {
        case "host": host.start(name: m["name"] as? String ?? "", version: m["v"].map { "\($0)" } ?? "", p2p: m["p2p"] as? Bool ?? false)
        case "unhost":
            host.stop()
            emit("hosting", [false, NSNull(), NSNull()])
        case "kick": if let id = m["id"] as? Int { host.kick(id) }
        case "send":
            guard let text = m["text"] as? String else { return }
            let frame = Frame(text: text)
            guard frame.body.count < Frame.maxBytes else { return }
            host.send(frame, to: m["to"] as? Int, not: m["not"] as? [Int] ?? [], fast: m["fast"] as? Bool ?? false)
        case "pads":
            pads.named = { [weak self] in self?.emit("padnames", [$0]) }
            pads.send(force: true)
            remote.refresh()
        case "home":
            atHome = m["on"] as? Bool ?? false
            changedHome(atHome)
        case "rumble": pads.rumble(slot: m["slot"] as? Int ?? -1, strong: number("strong"), weak: number("weak"))
        case "light": pads.light(slot: m["slot"] as? Int ?? -1, color: m["color"] as? String ?? "")
        case "awake": UIApplication.shared.isIdleTimerDisabled = m["on"] as? Bool ?? false
        default: break
        }
    }

    func pause() {
        host.pause()
        pads.stopRumble()
        remote.release()
    }
    func resume() { host.resume() }
}
