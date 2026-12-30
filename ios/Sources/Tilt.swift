import CoreMotion
import UIKit

/// Enheten som ratt: vinkelen den er dreid i forhold til vannrett, i grader. Positiv = dreid med klokka = sving til høyre.
final class Tilt {
    private let motion = CMMotionManager()
    private(set) var on = false

    func set(_ on: Bool, orientation: @escaping () -> UIInterfaceOrientation, turned: @escaping (Double) -> Void) {
        self.on = on
        motion.stopDeviceMotionUpdates()
        guard on, motion.isDeviceMotionAvailable else { return }
        motion.deviceMotionUpdateInterval = 1.0 / 60
        motion.startDeviceMotionUpdates(to: .main) { data, _ in
            guard let g = data?.gravity else { return }
            turned(Tilt.angle(x: g.x, y: g.y, z: g.z, orientation()))
        }
    }

    /// Tyngdekraften er i enhetens egne akser: x mot høyre og y mot toppen når den holdes stående, z ut av skjermen.
    /// Vi måler hvor mye av den som peker mot høyre i bildet. Det virker likt enten enheten holdes rett opp eller nesten
    /// flatt, og hopper ikke når den legges ned.
    nonisolated static func angle(x: Double, y: Double, z: Double, _ orientation: UIInterfaceOrientation) -> Double {
        let (right, down) = switch orientation {
        case .landscapeRight: (-y, -x) // toppen av enheten peker mot venstre
        case .landscapeLeft: (y, x) // toppen peker mot høyre
        case .portraitUpsideDown: (-x, y)
        default: (x, -y)
        }
        return atan2(right, hypot(down, z)) * 180 / .pi
    }
}
