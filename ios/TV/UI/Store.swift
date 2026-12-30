import SwiftUI

/// Tilstanden fra spillet, en verdi per del av skjermen (se docs/tv.md). Visningene leser bare det de trenger.
@Observable
final class Store {
    private(set) var images: [String: CGImage] = [:]
    @ObservationIgnored private var parts: [String: Part] = [:]

    /// Hver del observeres for seg, så farten i HUD-en ikke tegner menyen på nytt.
    @Observable final class Part { var state = JSON() }

    func part(_ name: String) -> Part {
        if let part = parts[name] { return part }
        let part = Part()
        parts[name] = part
        return part
    }
    subscript(name: String) -> JSON { part(name).state }

    let live = Live()

    func show(_ name: String, _ state: Any?) {
        if name == "live" { live.update(JSON(state)) } else { part(name).state = JSON(state) }
    }
    func add(_ key: String, _ image: CGImage?) {
        if key.hasPrefix("kart ") { images = images.filter { !$0.key.hasPrefix("kart ") } } // av kartene i løpet er bare det siste i bruk
        images[key] = image
    }
}

/// Tallene i HUD-en, opptil 30 ganger i sekundet. Hver verdi settes bare når den er endret, så bare det ene tallet tegnes på nytt.
@Observable
final class Live {
    @Observable final class Pane {
        fileprivate(set) var speed = "0"
        fileprivate(set) var lap = ""
        fileprivate(set) var fill = 0.0
    }
    /// En truck på kartet (id er plassen), eller en sperre (0) eller rakett (1). x og y er 0…1.
    struct Dot: Equatable { let id: Int, x: Double, y: Double, angle: Double }

    let panes = (0..<5).map { _ in Pane() }
    fileprivate(set) var time = ""
    fileprivate(set) var trucks: [Dot] = []
    fileprivate(set) var marks: [Dot] = []

    fileprivate func update(_ state: JSON) {
        func dots(_ list: JSON) -> [Dot] { list.list.map { Dot(id: $0[0].int, x: $0[1].number, y: $0[2].number, angle: $0[3].number) } }
        func set<T: AnyObject, V: Equatable>(_ to: T, _ path: ReferenceWritableKeyPath<T, V>, _ value: V) { if to[keyPath: path] != value { to[keyPath: path] = value } }
        for (pane, now) in zip(panes, state.panes.list) {
            set(pane, \.speed, now.speed.text)
            set(pane, \.lap, now.lap.text)
            set(pane, \.fill, now.fill.number)
        }
        set(self, \.time, state.time.text)
        set(self, \.trucks, dots(state.trucks))
        set(self, \.marks, dots(state.marks))
    }
}

/// En verdi fra JavaScript: store["menu"].slots[0].name.text
@dynamicMemberLookup
struct JSON {
    let raw: Any?
    init(_ raw: Any? = nil) { self.raw = raw is NSNull ? nil : raw }

    subscript(dynamicMember key: String) -> JSON { self[key] }
    subscript(key: String) -> JSON { JSON((raw as? [String: Any])?[key]) }
    subscript(i: Int) -> JSON { let list = raw as? [Any]; return JSON(list.flatMap { $0.indices.contains(i) ? $0[i] : nil }) }

    func same(as other: JSON) -> Bool { raw as? NSObject == other.raw as? NSObject }

    var exists: Bool { raw != nil }
    var list: [JSON] { (raw as? [Any] ?? []).map { JSON($0) } }
    var text: String { raw as? String ?? (raw as? NSNumber)?.stringValue ?? "" }
    var number: Double { (raw as? NSNumber)?.doubleValue ?? 0 }
    var int: Int { (raw as? NSNumber)?.intValue ?? 0 }
    var bool: Bool { (raw as? NSNumber)?.boolValue ?? false }
    /// «#e2331f»
    var color: Color {
        guard let n = UInt32(text.dropFirst(), radix: 16) else { return .white }
        return Color(.sRGB, red: Double(n >> 16 & 255) / 255, green: Double(n >> 8 & 255) / 255, blue: Double(n & 255) / 255)
    }
}

/// Alt som ligger oppå 3D-bildet, nederst først. Rutenettet er alltid 1920×1080 punkter.
struct RootView: View {
    let store: Store
    var body: some View {
        ZStack {
            HudView(store: store)
            MenuView(store: store)
            HomeView(store: store)
            CampaignView(store: store)
            TogetherView(store: store)
            PanelsView(store: store)
            if store["debug"].exists { // ?debug
                Text(store["debug"].text).font(.system(size: 20, design: .monospaced)).foregroundStyle(.green)
                    .padding(8).background(.black.opacity(0.7)).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
            }
        }
        .ignoresSafeArea()
    }
}
