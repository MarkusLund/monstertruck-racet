import CoreHaptics

/// Vibrasjon i selve telefonen. iPad har det ikke, og da skjer det ingenting.
final class Haptics {
    private var engine: CHHapticEngine?

    /// Hvert støt varer lenger jo kraftigere det er. `strong` er dump og `weak` skarp, som motorene i en kontroller.
    func play(strong: Float, weak: Float) {
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return }
        do {
            if engine == nil {
                let engine = try CHHapticEngine()
                engine.playsHapticsOnly = true
                engine.isAutoShutdownEnabled = true
                self.engine = engine
            }
            try engine?.start()
            try engine?.makePlayer(with: Self.pattern(strong: strong, weak: weak, seconds: 0.05 + 0.25 * Double(max(strong, weak)))).start(atTime: CHHapticTimeImmediate)
        } catch {
            engine = nil // haptikktjenesten er startet på nytt; prøv igjen ved neste støt
        }
    }

    func stop() {
        engine?.stop()
        engine = nil
    }

    static func pattern(strong: Float, weak: Float, seconds: Double) throws -> CHHapticPattern {
        let events = [(strong, Float(0.15)), (weak, Float(0.8))].filter { $0.0 > 0 }.map { power, sharpness in
            CHHapticEvent(eventType: .hapticContinuous, parameters: [
                .init(parameterID: .hapticIntensity, value: min(power, 1)), .init(parameterID: .hapticSharpness, value: sharpness),
            ], relativeTime: 0, duration: seconds)
        }
        return try CHHapticPattern(events: events, parameters: [])
    }
}
