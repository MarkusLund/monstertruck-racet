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
    #if os(tvOS)
    /// Hva kontrollerne er, og tegnene på knappene. Skjermen viser dem som GameController melder dem: på Nintendo er A til høyre.
    var named: ([[String: Any]]) -> Void = { _ in }
    private(set) var usedAt = 0.0 // når noen sist rørte en kontroller
    #endif
    private var pads: [Int: Pad] = [:] // fast plass 0–3 så lenge kontrolleren er tilkoblet
    private var sent: NSArray?
    private var pending = false

    init(changed: @escaping ([[String: Any]]) -> Void) {
        self.changed = changed
        let center = NotificationCenter.default
        for name in [Notification.Name.GCControllerDidConnect, .GCControllerDidDisconnect, .GCControllerUserCustomizationsDidChange] {
            center.addObserver(self, selector: #selector(refresh), name: name, object: nil)
        }
        refresh()
    }

    /// En kontroller, og ikke en fjernkontroll. En enkelt Joy-Con har kanskje ikke hele extendedGamepad, men delene heter det samme.
    static func isPad(_ controller: GCController) -> Bool {
        #if targetEnvironment(simulator)
        if controller.vendorName == "Gamepad" { return false } // simulatorens egen, som alltid er tilkoblet og skjuler berøringsstyringen
        #endif
        return controller.extendedGamepad != nil || controller.physicalInputProfile.dpads[GCInputLeftThumbstick] != nil && controller.physicalInputProfile.buttons[GCInputButtonA] != nil
    }

    @objc private func refresh() {
        let now = GCController.controllers().filter(Self.isPad)
        for (slot, pad) in pads where !now.contains(pad.controller) {
            pad.engine?.stop()
            pads[slot] = nil
        }
        for controller in now where !pads.values.contains(where: { $0.controller === controller }) {
            guard let slot = (0..<4).first(where: { pads[$0] == nil }) else { break }
            pads[slot] = Pad(controller: controller)
            controller.playerIndex = GCControllerPlayerIndex(rawValue: slot) ?? .indexUnset
            // Disse knappene er til spillet, ikke til systemets egne snarveier.
            let profile = controller.physicalInputProfile
            for name in [GCInputButtonMenu, GCInputButtonOptions] { profile.buttons[name]?.preferredSystemGestureState = .disabled }
            profile.valueDidChangeHandler = { [weak self] _, _ in
                MainActor.assumeIsolated { self?.schedule() }
            }
        }
        #if os(tvOS)
        describe()
        #endif
        send()
    }

    #if os(tvOS)
    private func describe() {
        named(pads.sorted { $0.key < $1.key }.map { slot, pad in
            let buttons = pad.controller.physicalInputProfile.buttons
            return ["slot": slot, "kind": pad.controller.productCategory, "signs": Self.names.prefix(10).map { buttons[$0]?.sfSymbolsName ?? buttons[$0]?.localizedName ?? "" }]
        })
    }

    /// Lyset på kontrolleren får fargen til trucken. color er «#e2331f».
    func light(slot: Int, color: String) {
        guard let n = UInt32(color.dropFirst(), radix: 16), let light = pads[slot]?.controller.light else { return }
        light.color = GCColor(red: Float(n >> 16 & 255) / 255, green: Float(n >> 8 & 255) / 255, blue: Float(n & 255) / 255)
    }
    #endif

    /// Hver akse og knapp melder fra for seg. Alt som skjer innen noen få millisekunder sendes samlet.
    private func schedule() {
        #if os(tvOS)
        usedAt = ProcessInfo.processInfo.systemUptime
        #endif
        guard !pending else { return }
        pending = true
        Task {
            try? await Task.sleep(for: .milliseconds(4))
            pending = false
            send()
        }
    }

    func send(force: Bool = false) {
        #if os(tvOS)
        if force { describe() }
        #endif
        let list = pads.sorted { $0.key < $1.key }.map { slot, pad in
            let profile = pad.controller.physicalInputProfile
            return ["slot": slot, "id": pad.controller.vendorName ?? pad.controller.productCategory, "a": Self.axes(profile), "b": Self.buttons(profile)] as [String: Any]
        }
        guard force || sent?.isEqual(to: list) != true else { return }
        sent = list as NSArray
        changed(list)
    }

    /// Nettleseren regner y nedover, GameController oppover.
    private static func axes(_ pad: GCPhysicalInputProfile) -> [Double] {
        [GCInputLeftThumbstick, GCInputRightThumbstick].flatMap { name in [pad.dpads[name]?.xAxis.value ?? 0, -(pad.dpads[name]?.yAxis.value ?? 0)] }.map(round)
    }

    /// I rekkefølgen nettleseren bruker. Etter dem kommer pilene og Hjem.
    private static let names = [GCInputButtonA, GCInputButtonB, GCInputButtonX, GCInputButtonY, GCInputLeftShoulder, GCInputRightShoulder, GCInputLeftTrigger, GCInputRightTrigger,
                                GCInputButtonOptions, GCInputButtonMenu, GCInputLeftThumbstickButton, GCInputRightThumbstickButton]
    private static func buttons(_ pad: GCPhysicalInputProfile) -> [Double] {
        let dpad = pad.dpads[GCInputDirectionPad]
        return (names.map { pad.buttons[$0] } + [dpad?.up, dpad?.down, dpad?.left, dpad?.right, pad.buttons[GCInputButtonHome]]).map { round($0?.value ?? 0) }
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
