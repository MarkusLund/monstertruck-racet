import GameController
import UIKit

/// Fjernkontrollene og Bluetooth-tastaturet. De sendes videre som de er, og src/tv/remote.js bestemmer hva de betyr.
///
/// Siri Remote og fjernkontrollen i Kontrollsenter kommer fra GameController. En fjernkontroll systemet ikke har der (TV-ens egen over
/// HDMI-CEC eller infrarødt), gir bare UIPress, også når kontrollerne er koblet fra UIKit. Knappene fra begge regnes sammen.
final class Remote {
    private struct State: Equatable {
        var x = 0.0, y = 0.0 // fingeren på flaten, fra der den ble lagt ned
        var ringX = 0.0, ringY = 0.0 // piler og klikk på ringen
        var ok = false, play = false, menu = false
    }

    /// Når noe sist kom fra GameController, som i Pads.
    private(set) var usedAt = 0.0
    private let emit: (String, [Any]) -> Void
    private var last = State()
    private var pressed: Set<UIPress.PressType> = []
    private var keys: Set<String> = []
    private static var remotes: [GCController] { GCController.controllers().filter { !Pads.isPad($0) && $0.microGamepad != nil } }

    init(emit: @escaping (String, [Any]) -> Void) {
        self.emit = emit
        let center = NotificationCenter.default
        for name in [Notification.Name.GCControllerDidConnect, .GCControllerDidDisconnect, .GCKeyboardDidConnect, .GCKeyboardDidDisconnect] {
            center.addObserver(self, selector: #selector(refresh), name: name, object: nil)
        }
        refresh()
    }

    /// Er det tilbake-knappen på en fjernkontroll som er nede, og ikke ○ på en kontroller? UIKit får det samme trykket fra begge.
    var menuDown: Bool {
        !GCController.controllers().contains(where: Pads.isPad) || Self.remotes.contains { $0.microGamepad?.buttonMenu.isPressed == true }
    }

    @objc func refresh() {
        for controller in Self.remotes {
            // Med rotasjon dreier systemet flaten 90 grader når det tror at fjernkontrollen holdes på tvers. Da svinger et sveip oppover til
            // venstre, også når den holdes rett (1. generasjon).
            controller.microGamepad?.allowsRotation = false
            controller.microGamepad?.reportsAbsoluteDpadValues = false
            controller.microGamepad?.buttonMenu.preferredSystemGestureState = .disabled
            controller.physicalInputProfile.valueDidChangeHandler = { [weak self] _, _ in
                MainActor.assumeIsolated {
                    self?.usedAt = ProcessInfo.processInfo.systemUptime
                    self?.send()
                }
            }
        }
        GCKeyboard.coalesced?.keyboardInput?.keyChangedHandler = { [weak self] _, _, key, down in
            guard let code = Self.codes[key] else { return }
            MainActor.assumeIsolated { self?.key(code, down) }
        }
        if GCKeyboard.coalesced == nil { releaseKeys() }
        emit("remotes", [Self.remotes.map(\.productCategory)])
        send()
    }

    /// Alt slippes: appen forlates, og da kommer det ikke beskjed om at fingeren løftes.
    func release() {
        pressed = []
        releaseKeys()
        post(State())
    }

    private func key(_ code: String, _ down: Bool) {
        if down { keys.insert(code) } else { keys.remove(code) }
        emit("key", [code, down])
    }
    private func releaseKeys() { for code in keys { key(code, false) } }

    // MARK: Trykk fra UIKit

    func press(_ type: UIPress.PressType, _ down: Bool) {
        if down { pressed.insert(type) } else { pressed.remove(type) }
        send()
    }

    /// Et helt trykk, uten at knappen kan holdes.
    func tap(_ type: UIPress.PressType) {
        press(type, true)
        press(type, false)
    }

    // MARK: Sende

    private func send() {
        var now = State()
        let far = { (a: Double, b: Float) in abs(Double(b)) > abs(a) ? (Double(b) * 100).rounded() / 100 : a }
        for controller in Self.remotes {
            guard let pad = controller.microGamepad else { continue }
            let profile = controller.physicalInputProfile, ring = profile.dpads[GCInputDirectionalCardinalDpad]
            if pad.dpad.isAnalog { (now.x, now.y) = (far(now.x, pad.dpad.xAxis.value), far(now.y, pad.dpad.yAxis.value)) }
            for dpad in [ring, pad.dpad.isAnalog ? nil : pad.dpad].compactMap(\.self) { (now.ringX, now.ringY) = (far(now.ringX, dpad.xAxis.value), far(now.ringY, dpad.yAxis.value)) }
            // Med ring er buttonA nede også når ringen trykkes, så der er det knappen i midten som gjelder.
            if (profile.buttons[GCInputDirectionalCenterButton] ?? pad.buttonA).isPressed { now.ok = true }
            if pad.buttonX.isPressed { now.play = true }
            if pad.buttonMenu.isPressed { now.menu = true }
        }
        let axis = { [pressed] (less: UIPress.PressType, more: UIPress.PressType) -> Float in (pressed.contains(more) ? 1 : 0) - (pressed.contains(less) ? 1 : 0) }
        (now.ringX, now.ringY) = (far(now.ringX, axis(.leftArrow, .rightArrow)), far(now.ringY, axis(.downArrow, .upArrow)))
        if pressed.contains(.select) { now.ok = true }
        if pressed.contains(.playPause) { now.play = true }
        if pressed.contains(.menu) { now.menu = true }
        post(now)
    }

    private func post(_ now: State) {
        guard now != last else { return }
        last = now
        emit("remote", [now.x, now.y, now.ringX, now.ringY, now.ok, now.play, now.menu])
    }

    /// Navnene nettleseren bruker (KeyboardEvent.code), for tastene spillet kjenner.
    private static let codes: [GCKeyCode: String] = {
        var all: [GCKeyCode: String] = [
            .upArrow: "ArrowUp", .downArrow: "ArrowDown", .leftArrow: "ArrowLeft", .rightArrow: "ArrowRight",
            .returnOrEnter: "Enter", .keypadEnter: "NumpadEnter", .spacebar: "Space", .escape: "Escape",
            .leftShift: "ShiftLeft", .rightShift: "ShiftRight", .comma: "Comma", .period: "Period",
        ]
        for (i, letter) in "ABCDEFGHIJKLMNOPQRSTUVWXYZ".enumerated() { all[GCKeyCode(rawValue: GCKeyCode.keyA.rawValue + i)] = "Key\(letter)" }
        return all
    }()
}
