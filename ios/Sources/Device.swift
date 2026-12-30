import Metal
import UIKit

/// Det spillet trenger for å velge grafikknivå. Ligger i window.__device før siden kjører, og sendes som `device` ved endringer.
enum Device {
    static var info: [String: Any] {
        let process = ProcessInfo.processInfo
        return [
            "model": model,
            "family": family,
            "memory": Int((Double(process.physicalMemory) / 1_073_741_824).rounded()), // GB
            "thermal": ["nominal", "fair", "serious", "critical"][min(process.thermalState.rawValue, 3)],
            "lowPower": process.isLowPowerModeEnabled,
            "maxFps": screenFps,
            "phone": UIDevice.current.userInterfaceIdiom == .phone,
        ]
    }

    private static var screenFps: Int {
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.screen.maximumFramesPerSecond }.max() ?? 60
    }

    /// F.eks. «iPhone18,1».
    private static let model: String = {
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return simulated }
        var info = utsname()
        uname(&info)
        return withUnsafeBytes(of: &info.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    }()

    /// Nummeret på Apple-familien til GPU-en (A13 = 6, A14 = 7, …), 0 når den er ukjent.
    private static let family: Int = {
        guard let gpu = MTLCreateSystemDefaultDevice() else { return 0 }
        let first = MTLGPUFamily.apple1.rawValue
        return (1...20).last { n in MTLGPUFamily(rawValue: first + n - 1).map(gpu.supportsFamily) == true } ?? 0
    }()
}
