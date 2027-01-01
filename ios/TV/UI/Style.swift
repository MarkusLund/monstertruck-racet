import SwiftUI

// Det menyen, HUD-en og panelene deler. Skriften, fargene og markøren er de samme som i kampanjen (Campaign.swift).

extension Color {
    init(hex: UInt32) { self.init(.sRGB, red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255) }
}

/// Kanten tegnes inn i samme bilde som bokstavene, én gang. Skyggene til SwiftUI (`shadow`) blir egne lag, og dem må systemet regne ut på
/// nytt hver gang 3D-bildet under er nytt, altså hele tiden.
private struct Outline: TextRenderer {
    let width: CGFloat
    var displayPadding: EdgeInsets { let p = width * 2 + 2; return EdgeInsets(top: p, leading: p, bottom: p, trailing: p) }
    func draw(layout: Text.Layout, in g: inout GraphicsContext) {
        for (x, y) in [(1, 1), (-1, -1), (-0.7, 0.7)] { g.addFilter(.shadow(color: Camp.ink, radius: 0.4, x: x * width, y: y * width)) }
        for line in layout { g.draw(line) }
    }
}

extension View {
    /// Mørk kant rundt bokstavene i teksten, så de kan leses mot 3D-bildet.
    func outlined(_ width: CGFloat = 2.5) -> some View { textRenderer(Outline(width: width)) }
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
    private static let icons = ["playpause": "playpause.fill", "Tilbake": "chevron.backward"] // tegnene på Siri Remote
    init(_ name: String, size: CGFloat = 24, dark: Bool = false) { self.name = name; self.size = size; self.dark = dark }
    var body: some View {
        if !name.isEmpty {
            Group { if let icon = Self.icons[name] { Image(systemName: icon) } else { Text(name).fixedSize() } }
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

/// Hva knappene gjør her, øverst til høyre. Apple TV har ingen tilbakeknapp på skjermen, så dette er det eneste som forteller om den.
struct Hints: View {
    let list: JSON
    var body: some View {
        HStack(spacing: 30) {
            ForEach(list.list.filter { !$0[0].text.isEmpty }, id: \.[1].text) { hint in
                HStack(spacing: 12) { Cap(hint[0].text, dark: true); Text(hint[1].text).font(.camp(26, .heavy)) }
            }
        }
        .fixedSize().shadow(color: .black.opacity(0.6), radius: 4, y: 2)
    }
}

/// Navnet på skjermen til venstre, og hva knappene gjør til høyre.
struct PageHead: View {
    let title: String, hints: JSON
    var body: some View {
        HStack { Text(title).font(.camp(64, .name)).foregroundStyle(Camp.sun).shadow(color: Camp.ink, radius: 0, y: 5); Spacer(); Hints(list: hints) }.frame(height: 80)
    }
}

/// Målflagget i kanten av den gule knappen som starter noe.
struct Flag: View {
    var square: CGFloat = 20
    var body: some View {
        Canvas { g, size in
            for y in 0...Int(size.height / square) { for x in 0...Int(size.width / square) {
                g.fill(Path(CGRect(x: CGFloat(x) * square, y: CGFloat(y) * square, width: square, height: square)), with: .color((x + y) % 2 == 0 ? Camp.ink : .white))
            } }
        }
    }
}

/// Hovedhandlingen på en skjerm: gul, med målflagget i kanten.
struct MainButton: View {
    let title: String, ready: Bool, on: Bool
    var height: CGFloat = 150
    var body: some View {
        Text(title).font(.camp(ready ? 68 : 38, .name)).minimumScaleFactor(0.5).foregroundStyle(ready ? Camp.ink : .white).padding(.leading, 90).padding(.trailing, 20)
            .frame(maxWidth: .infinity).frame(height: height).background(ready ? Camp.sun : Camp.button)
            .overlay(alignment: .leading) { Flag().frame(width: 80) }
            .clipShape(.rect(cornerRadius: 20)).lifted(on, radius: 20)
    }
}

/// Bildet av et miljø, eller spørsmålstegnet når det er tilfeldig.
struct Scene: View {
    let biome: String
    var mark: CGFloat = 80
    private static let sky: [String: (UInt32, UInt32)] = [
        "fjord": (0x8cc4ee, 0x4c8fc4), "orken": (0xf9dcae, 0xdd9d58), "sno": (0xa9c6e2, 0x6488b0), "strand": (0x7fdcec, 0x2f9fc0),
        "vulkan": (0x7a2c22, 0x33121a), "host": (0xf2d2a4, 0xc58a4e), "mane": (0x23264a, 0x080a18), "by": (0x46308e, 0x1b1144),
    ]
    var body: some View {
        let (inner, outer) = Self.sky[biome] ?? (0x3a4670, 0x1c2238)
        RadialGradient(colors: [Color(hex: inner), Color(hex: outer)], center: .center, startRadius: 0, endRadius: 240)
            .overlay { if biome.isEmpty { Text("?").font(.camp(mark, .name)).foregroundStyle(Camp.sun) } else { Image("verden-\(biome)").resizable().scaledToFit().padding(8) } }
    }
}

extension View {
    /// Markøren på de store flatene: de løftes fram mot den som ser på, som ellers på Apple TV, med den hvite ringen fra resten av spillet.
    func lifted(_ on: Bool, radius: CGFloat, grow: CGFloat = 1.04) -> some View {
        shadow(color: .black.opacity(on ? 0.6 : 0.3), radius: on ? 26 : 8, y: on ? 18 : 5).campMark(on, radius: radius, grow: grow)
    }
}
