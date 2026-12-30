import SwiftUI

// Det menyen, HUD-en og panelene deler. Skriften, fargene og markøren er de samme som i kampanjen (Campaign.swift).

extension Color {
    init(hex: UInt32) { self.init(.sRGB, red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255) }
}

extension View {
    /// Mørk kant rundt bokstavene, så de kan leses mot 3D-bildet.
    func outlined(_ width: CGFloat = 2.5) -> some View {
        shadow(color: Camp.ink, radius: 0.4, x: width, y: width).shadow(color: Camp.ink, radius: 0.4, x: -width, y: -width)
            .shadow(color: Camp.ink, radius: 0.4, x: -width * 0.7, y: width * 0.7)
    }
    func blinking(_ seconds: Double) -> some View {
        phaseAnimator([1, 0.4]) { view, dim in view.opacity(dim) } animation: { _ in .easeInOut(duration: seconds) }
    }
    /// Plassen på skjermen, målt fra hjørnet øverst til venstre.
    func at(_ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat, _ alignment: Alignment = .center) -> some View {
        frame(width: width, height: height, alignment: alignment).position(x: x + width / 2, y: y + height / 2)
    }
    func box(_ corner: CGFloat = 24) -> some View {
        background(Camp.ink.opacity(0.88), in: .rect(cornerRadius: corner)).overlay { RoundedRectangle(cornerRadius: corner).strokeBorder(Color(hex: 0x0a0c11), lineWidth: 4) }
    }
}

/// Tegnet på en knapp. Vises ikke når det ikke er noen knapp for det.
struct Cap: View {
    let name: String
    var size: CGFloat = 24
    var dark = false
    init(_ name: String, size: CGFloat = 24, dark: Bool = false) { self.name = name; self.size = size; self.dark = dark }
    var body: some View {
        if !name.isEmpty {
            Group { if name == "playpause" { Image(systemName: "playpause.fill") } else { Text(name).fixedSize() } }
                .font(.system(size: size, weight: .heavy)).foregroundStyle(.white)
                .padding(.horizontal, size * 0.4).frame(minWidth: size * 1.5, minHeight: size * 1.4)
                .background(dark ? Camp.ink : .white.opacity(0.2), in: .rect(cornerRadius: size * 0.3))
        }
    }
}

/// Et bilde fra spillet, når det er tegnet.
struct Drawn: View {
    let store: Store, key: String
    var body: some View { if let image = store.images[key] { Image(decorative: image, scale: 1).resizable().scaledToFit() } }
}

/// Kartet over en bane: bakken i biomets farger, og veien oppå.
struct TrackMap: View {
    let store: Store, state: JSON
    var body: some View {
        RoundedRectangle(cornerRadius: 12)
            .fill(RadialGradient(colors: [state.inner.color, state.outer.color], center: .center, startRadius: 0, endRadius: 200))
            .overlay { Drawn(store: store, key: state.map.text) }
    }
}
