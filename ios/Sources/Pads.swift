import CoreHaptics
import GameController

/// Kontrollerne, oversatt til oppsettet nettleseren bruker («standard gamepad»). Bare endringer sendes til spillet.
final class Pads {
    private struct Pad {
        let controller: GCController
        var engine: CHHapticEngine?
        var player: CHHapticPatternPlayer?
    }

    private let changed: ([[String: Any]]) -> Void
    private var pads: [Int: Pad] = [:] // fast plass 0–3 så lenge kontrolleren er tilkoblet
    private var sent: NSArray?
    private var pending = false

    init(changed: @escaping ([[String: Any]]) -> Void) {
        self.changed = changed
        let center = NotificationCenter.default
        for name in [Notification.Name.GCControllerDidConnect, .GCControllerDidDisconnect] {
            center.addObserver(self, selector: #selector(refresh), name: name, object: nil)
        }
        refresh()
    }

    @objc private func refresh() {
        var now = GCController.controllers().filter { $0.extendedGamepad != nil }
        #if targetEnvironment(simulator)
        now.removeAll { $0.vendorName == "Gamepad" } // simulatorens egen, som alltid er tilkoblet og skjuler berøringsstyringen
        #endif
        for (slot, pad) in pads where !now.contains(pad.controller) {
            pad.engine?.stop()
            pads[slot] = nil
        }
        for controller in now where !pads.values.contains(where: { $0.controller === controller }) {
            guard let slot = (0..<4).first(where: { pads[$0] == nil }) else { break }
            pads[slot] = Pad(controller: controller)
            controller.playerIndex = GCControllerPlayerIndex(rawValue: slot) ?? .indexUnset
            // Disse knappene er til spillet, ikke til systemets egne snarveier.
            controller.extendedGamepad?.buttonMenu.preferredSystemGestureState = .disabled
            controller.extendedGamepad?.buttonOptions?.preferredSystemGestureState = .disabled
            controller.extendedGamepad?.valueChangedHandler = { [weak self] _, _ in
                MainActor.assumeIsolated { self?.schedule() }
            }
        }
        send()
    }

    /// Hver akse og knapp melder fra for seg. Alt som skjer innen noen få millisekunder sendes samlet.
    private func schedule() {
        guard !pending else { return }
        pending = true
        Task {
            try? await Task.sleep(for: .milliseconds(4))
            pending = false
            send()
        }
    }

    func send(force: Bool = false) {
        let list = pads.sorted { $0.key < $1.key }.compactMap { slot, pad in
            pad.controller.extendedGamepad.map { ["slot": slot, "id": pad.controller.vendorName ?? pad.controller.productCategory, "a": Self.axes($0), "b": Self.buttons($0)] as [String: Any] }
        }
        guard force || sent?.isEqual(to: list) != true else { return }
        sent = list as NSArray
        changed(list)
    }

    /// Nettleseren regner y nedover, GameController oppover.
    private static func axes(_ pad: GCExtendedGamepad) -> [Double] {
        [pad.leftThumbstick.xAxis.value, -pad.leftThumbstick.yAxis.value, pad.rightThumbstick.xAxis.value, -pad.rightThumbstick.yAxis.value].map(round)
    }

    private static func buttons(_ pad: GCExtendedGamepad) -> [Double] {
        [pad.buttonA, pad.buttonB, pad.buttonX, pad.buttonY, pad.leftShoulder, pad.rightShoulder, pad.leftTrigger, pad.rightTrigger,
         pad.buttonOptions, pad.buttonMenu, pad.leftThumbstickButton, pad.rightThumbstickButton,
         pad.dpad.up, pad.dpad.down, pad.dpad.left, pad.dpad.right, pad.buttonHome].map { round($0?.value ?? 0) }
    }

    /// To desimaler er nok, og da gir ikke støy i stikkene stadig nye meldinger.
    private static func round(_ value: Float) -> Double { (Double(value) * 100).rounded() / 100 }

    /// Spillet gjentar styrken hvert 150. ms så lenge det skal vibrere, og sender 0/0 for å stoppe.
    func rumble(slot: Int, strong: Float, weak: Float) {
        guard var pad = pads[slot] else { return }
        defer { pads[slot] = pad }
        try? pad.player?.stop(atTime: CHHapticTimeImmediate)
        pad.player = nil
        guard strong + weak > 0 else { return }
        do {
            if pad.engine == nil { pad.engine = pad.controller.haptics?.createEngine(withLocality: .default) }
            try pad.engine?.start()
            pad.player = try pad.engine?.makePlayer(with: Haptics.pattern(strong: strong, weak: weak, seconds: 0.25))
            try pad.player?.start(atTime: CHHapticTimeImmediate)
        } catch {
            pad.engine = nil
        }
    }

    func stopRumble() { for slot in pads.keys { rumble(slot: slot, strong: 0, weak: 0) } }
}
