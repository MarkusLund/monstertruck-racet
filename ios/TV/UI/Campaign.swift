import SwiftUI

/// Kampanjeskjermene. src/tv/campaignscreen.js sender hele skjermen som data, med knappen markøren står på (`at`), og her tegnes den.
/// Bilder som begynner med «rigg» er truckportretter fra spillet (store.images), og resten ligger i Art.xcassets.
struct CampaignView: View {
    let store: Store

    var body: some View {
        let state = store["campaign"]
        ZStack {
            if state.exists {
                CampBackdrop(state: state).transition(.opacity)
                CampPage(state: state)
                    .id(state.page.text)
                    .transition(.asymmetric(insertion: .opacity.combined(with: .offset(y: 24)), removal: .opacity))
                if state.confetti.bool { CampConfetti().id(state.page.text) }
            }
        }
        .frame(width: 1920, height: 1080)
        .environment(store)
        .environment(\.campAt, state.at.text)
        .animation(.easeOut(duration: 0.25), value: state.page.text)
    }
}

private struct CampPage: View {
    let state: JSON
    var body: some View {
        Group {
            switch state.screen.text {
            case "figures": CampFigures(state: state)
            case "map": CampMap(state: state)
            case "chapter": CampChapter(state: state)
            case "event": CampEvent(state: state)
            case "result": CampResult(state: state)
            case "prize": CampPrize(state: state)
            case "finale": CampFinale(state: state)
            case "garage": CampGarage(state: state)
            default: CampBlocked(state: state)
            }
        }
        .font(.camp(28))
        .foregroundStyle(.white)
        .lineLimit(1)
    }
}

extension EnvironmentValues {
    /// Nøkkelen til knappen markøren står på.
    @Entry var campAt = ""
}

extension Font {
    /// Samme skrift som på nettet. Skrått og ekstra tungt er navn og overskrifter.
    static func camp(_ size: CGFloat, _ weight: Camp.Weight = .bold) -> Font { .custom(weight.rawValue, fixedSize: size) }
}

enum Camp {
    enum Weight: String { case bold = "AvenirNext-Bold", heavy = "AvenirNext-Heavy", name = "AvenirNext-HeavyItalic" }
    static let sun = Color(red: 1, green: 0.831, blue: 0)
    static let bronze = Color(red: 0.659, green: 0.435, blue: 0)
    static let ink = Color(red: 0.063, green: 0.075, blue: 0.102)
    static let night = Color(red: 0.043, green: 0.063, blue: 0.125)
    static let plate = Color(red: 0.059, green: 0.075, blue: 0.118).opacity(0.9)
    static let card = Color(red: 0.102, green: 0.125, blue: 0.2)
    static let button = Color(red: 0.224, green: 0.259, blue: 0.373)
    static let green = Color(red: 0.427, green: 0.941, blue: 0.541)
    static let paper = Color(red: 0.933, green: 0.941, blue: 0.961)

    /// Løpstypenes farger: bunnen og teksten.
    static func type(_ type: String) -> (Color, Color) {
        switch type {
        case "coins": (Color(red: 0.42, green: 0.29, blue: 0.024), Color(red: 1, green: 0.88, blue: 0.4))
        case "wrecks": (Color(red: 0.478, green: 0.184, blue: 0.11), Color(red: 1, green: 0.753, blue: 0.627))
        case "time": (Color(red: 0.051, green: 0.353, blue: 0.4), Color(red: 0.612, green: 0.949, blue: 1))
        case "style": (Color(red: 0.353, green: 0.165, blue: 0.525), Color(red: 0.925, green: 0.788, blue: 1))
        case "boss": (Color(red: 1, green: 0.416, blue: 0.314), ink)
        default: (button, .white)
        }
    }
}

/// Bakgrunnen: himmelen og bakken til verdenen, eller natten over kartet.
private struct CampBackdrop: View {
    let state: JSON
    var body: some View {
        let sky = state.sky.exists ? state.sky.color : nil, soil = state.soil.color
        ZStack {
            if state.screen.text == "map" {
                LinearGradient(colors: [Color(red: 0.035, green: 0.05, blue: 0.14), Color(red: 0.059, green: 0.165, blue: 0.3), Color(red: 0.07, green: 0.314, blue: 0.478)], startPoint: .top, endPoint: .bottom)
                Canvas { context, size in
                    for i in 0..<90 { // stjernene er faste, og tettest øverst
                        let x = Double(i * 7919 % 1920), y = Double(i * 104729 % 1000) * 0.62, r = i % 5 == 0 ? 2.4 : 1.4
                        context.fill(Path(ellipseIn: CGRect(x: x, y: y, width: r * 2, height: r * 2)), with: .color(.white.opacity(0.75 - y / 1000)))
                    }
                }
            } else if state.screen.text == "finale" {
                Camp.night
                RadialGradient(colors: [Color(red: 0.478, green: 0.29, blue: 0.063), Color(red: 0.165, green: 0.102, blue: 0.29), Camp.night], center: UnitPoint(x: 0.5, y: 0.44), startRadius: 0, endRadius: 1100)
            } else if let sky {
                Camp.night.opacity(0.82)
                LinearGradient(colors: [sky.opacity(0.42), sky.opacity(0.12), soil.opacity(0.34)], startPoint: .top, endPoint: .bottom)
            } else {
                LinearGradient(colors: [Camp.night.opacity(0.9), Camp.night.opacity(0.7), Camp.night.opacity(0.92)], startPoint: .top, endPoint: .bottom)
            }
        }
    }
}

// MARK: Felles deler

/// En knapp. Er markøren på den, vokser den og får en hvit ring.
struct CampButton<Content: View>: View {
    let key: String
    var fill: Color = Camp.button
    var main = false
    var radius: CGFloat = 16
    var grow: CGFloat = 1.05
    @ViewBuilder let content: Content
    @Environment(\.campAt) private var at

    var body: some View {
        let on = at == key
        content
            .foregroundStyle(main ? Camp.ink : .white)
            .background {
                RoundedRectangle(cornerRadius: radius).fill(main ? Camp.sun : fill)
                    .overlay(alignment: .bottom) { UnevenRoundedRectangle(bottomLeadingRadius: radius, bottomTrailingRadius: radius).fill(.black.opacity(0.22)).frame(height: 6) }
                    .clipShape(RoundedRectangle(cornerRadius: radius))
                    .shadow(color: .black.opacity(0.35), radius: 6, y: 4)
            }
            .campMark(on, radius: radius, grow: grow)
    }
}

extension View {
    /// Markøren: en tykk hvit ring utenfor kanten, og litt større.
    func campMark(_ on: Bool, radius: CGFloat = 16, grow: CGFloat) -> some View {
        overlay {
            RoundedRectangle(cornerRadius: radius + 9).strokeBorder(.white, lineWidth: 6).padding(-10)
                .shadow(color: .white.opacity(0.55), radius: 14).opacity(on ? 1 : 0)
        }
        .scaleEffect(on ? grow : 1)
        .zIndex(on ? 1 : 0)
        .animation(.spring(duration: 0.25, bounce: 0.4), value: on)
    }

    /// Spretter fram når den kommer på skjermen.
    func campPop(delay: Double = 0, from scale: CGFloat = 0.2, turn: Double = 0, x: CGFloat = 0, y: CGFloat = 0, bounce: Double = 0.45) -> some View {
        modifier(CampPop(delay: delay, scale: scale, turn: turn, offset: CGSize(width: x, height: y), bounce: bounce))
    }

    /// Vugger så lenge den er på skjermen, for å vise at det er her man skal trykke.
    func campNudge(_ on: Bool = true, scale: CGFloat = 1.1, turn: Double = 0, y: CGFloat = 0, seconds: Double = 0.6) -> some View {
        modifier(CampNudge(on: on, scale: scale, turn: turn, y: y, seconds: seconds))
    }
}

private struct CampPop: ViewModifier {
    let delay: Double, scale: CGFloat, turn: Double, offset: CGSize, bounce: Double
    @State private var shown = false
    func body(content: Content) -> some View {
        content
            .scaleEffect(shown ? 1 : scale).rotationEffect(.degrees(shown ? 0 : turn)).offset(shown ? .zero : offset).opacity(shown ? 1 : 0)
            .onAppear { withAnimation(.spring(duration: 0.55, bounce: bounce).delay(delay)) { shown = true } }
    }
}

private struct CampNudge: ViewModifier {
    let on: Bool, scale: CGFloat, turn: Double, y: CGFloat, seconds: Double
    func body(content: Content) -> some View {
        if on {
            content.phaseAnimator([false, true]) { view, up in
                view.scaleEffect(up ? scale : 1).rotationEffect(.degrees(up ? turn : 0)).offset(y: up ? y : 0)
            } animation: { _ in .easeInOut(duration: seconds) }
        } else { content }
    }
}

/// Et truckportrett. Er det store ikke tegnet ennå, vises det lille så lenge.
struct CampRig: View {
    let key: String
    var small = ""
    var shadow = false // bare omrisset: en truck man ikke har
    @Environment(Store.self) private var store

    var body: some View {
        ZStack {
            if let image = store.images[key] ?? store.images[small] {
                Image(decorative: image, scale: 1).renderingMode(shadow ? .template : .original).resizable().interpolation(.high).scaledToFit()
                    .foregroundStyle(.black).opacity(shadow ? 0.75 : 1)
                    .shadow(color: .black.opacity(0.4), radius: 6, y: 6)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct CampFace: View {
    let name: String
    var body: some View { Image(name).resizable().scaledToFit().clipShape(CampSquare()) }
}

/// Avrundede hjørner som følger størrelsen.
nonisolated struct CampSquare: InsettableShape {
    var inset: CGFloat = 0
    func path(in r: CGRect) -> Path { Path(roundedRect: r.insetBy(dx: inset, dy: inset), cornerRadius: (r.width - inset) * 0.22) }
    func inset(by amount: CGFloat) -> CampSquare { CampSquare(inset: inset + amount) }
}

struct CampTrack: View {
    let track: JSON
    var body: some View {
        RoundedRectangle(cornerRadius: 12)
            .fill(RadialGradient(colors: [track.inner.color, track.outer.color], center: .center, startRadius: 0, endRadius: 220))
            .overlay { Image(track.image.text).resizable().scaledToFit().padding(4) }
    }
}

struct CampCoin: View {
    var size: CGFloat = 34
    var body: some View { Image("type-coins").resizable().frame(width: size, height: size) }
}

nonisolated struct CampStar: Shape {
    func path(in r: CGRect) -> Path {
        var path = Path()
        for i in 0..<10 {
            let a = Double(i) * .pi / 5 - .pi / 2, k = i % 2 == 0 ? 0.5 : 0.235
            let p = CGPoint(x: r.midX + r.width * k * cos(a), y: r.midY + r.height * 0.03 + r.height * k * sin(a))
            if i == 0 { path.move(to: p) } else { path.addLine(to: p) }
        }
        path.closeSubpath()
        return path
    }
}

/// En stjerne: tatt (gul) eller ikke (en tom plass).
struct CampStarView: View {
    var on = true
    var size: CGFloat = 40
    var tint: Color?
    var body: some View {
        let line = StrokeStyle(lineWidth: min(9, max(2, size * 0.07)), lineJoin: .round)
        CampStar().fill(on ? tint ?? Camp.sun : .white.opacity(0.1))
            .overlay { CampStar().stroke(on ? tint ?? Camp.bronze : .white.opacity(0.35), style: line) }
            .padding(size * 0.05).frame(width: size, height: size)
    }
}

struct CampStars: View {
    let count: Int
    var max = 3
    var size: CGFloat = 40
    var body: some View { HStack(spacing: 2) { ForEach(0..<max, id: \.self) { CampStarView(on: $0 < count, size: size) } } }
}

struct CampBadge: View {
    let type: String, name: String
    var body: some View {
        let (back, ink) = Camp.type(type)
        HStack(spacing: 8) {
            if type != "boss" { CampTypeIcon(type: type, size: 28) }
            Text(name).font(.camp(24, .heavy))
        }
        .foregroundStyle(ink).padding(.horizontal, 16).frame(height: 40).background(back, in: .capsule)
    }
}

struct CampTypeIcon: View {
    let type: String, size: CGFloat
    var body: some View { Image("type-\(type)").resizable().scaledToFit().frame(width: size, height: size) }
}

/// Et ikon fra systemet, i samme tunge strek som resten.
struct CampIcon: View {
    let name: String
    var size: CGFloat = 32
    init(_ name: String, size: CGFloat = 32) { self.name = name; self.size = size }
    var body: some View { Image(systemName: name).font(.system(size: size, weight: .black)) }
}

/// Øverst på alle skjermene: veien ut til venstre, og navnet.
struct CampHead<Rest: View>: View {
    var key = "close", label = "Hjem", icon = "house.fill"
    let title: String
    var scene = ""
    @ViewBuilder var rest: Rest

    var body: some View {
        HStack(spacing: 28) {
            CampButton(key: key) {
                HStack(spacing: 12) { CampIcon(icon, size: 28); Text(label).font(.camp(28, .heavy)) }.padding(.horizontal, 24).frame(height: 68)
            }
            HStack(spacing: 14) {
                if !scene.isEmpty { Image(scene).resizable().scaledToFit().frame(height: 76) }
                CampTitle(text: title)
            }
            Spacer(minLength: 0)
            rest
        }
        .frame(height: 76)
    }
}

extension CampHead where Rest == EmptyView {
    init(key: String = "close", label: String = "Hjem", icon: String = "house.fill", title: String) {
        self.init(key: key, label: label, icon: icon, title: title) { EmptyView() }
    }
}

struct CampTitle: View {
    let text: String
    var size: CGFloat = 60
    var body: some View { Text(text).font(.camp(size, .heavy)).minimumScaleFactor(0.6).shadow(color: Camp.bronze, radius: 0, y: 5) }
}

/// Stjernene, poengene, figuren og garasjen, på kartet og i kapitlet.
struct CampSums: View {
    let head: JSON
    var body: some View {
        HStack(spacing: 30) {
            HStack(spacing: 8) {
                CampStarView(size: 46)
                Text("\(Text(head.stars.text).font(.camp(42, .heavy)).foregroundStyle(Camp.sun))/\(head.maxStars.text)")
            }
            CampPoints(points: head.points.int)
            if head.figure.exists { CampButton(key: "figures", radius: 18) { CampFace(name: head.figure.text).frame(width: 72, height: 72) } }
            if head.garage.bool { CampGarageButton(key: "garage", news: head.news.bool) }
        }
    }
}

struct CampPoints: View {
    let points: Int
    var body: some View {
        HStack(spacing: 10) {
            CampCoin()
            Text("\(Text(String(points)).font(.camp(42, .heavy)).foregroundStyle(Camp.sun)) poeng")
        }
    }
}

struct CampGarageButton: View {
    let key: String
    var news = false
    var fill = Camp.button
    var body: some View {
        CampButton(key: key, fill: fill) {
            HStack(spacing: 12) { CampIcon("door.garage.closed", size: 28); Text("Garasjen").font(.camp(28, .heavy)) }.padding(.horizontal, 24).frame(height: 68)
        }
        .overlay(alignment: .topTrailing) {
            if news { Text("!").font(.camp(28, .heavy)).foregroundStyle(Camp.ink).frame(width: 40, height: 40).background(Camp.sun, in: .circle).campNudge(turn: -6).offset(x: 14, y: -14) }
        }
    }
}

/// En beskjed under overskriften, for eksempel at fremgangen ikke blir lagret.
struct CampNote: View {
    let note: JSON
    var body: some View {
        if note.exists { Text(note.text).font(.camp(26)).padding(.horizontal, 26).frame(height: 48).background(Camp.type("coins").0, in: .capsule) }
    }
}

/// Hovedknappen og de andre nederst på resultatet, premien og finalen.
struct CampAction: View {
    let key: String, label: String, icon: String
    var main = false
    var body: some View {
        CampButton(key: key, main: main) {
            HStack(spacing: 16) { CampIcon(icon, size: main ? 40 : 32); Text(label).font(main ? .camp(44, .name) : .camp(32, .heavy)) }
                .padding(.horizontal, main ? 42 : 32).frame(height: 92)
        }
    }
}

/// «Neste verden» har bildet av den, så den er lett å finne uten å lese.
struct CampOnward: View {
    let world: JSON
    var main = false
    var body: some View {
        CampButton(key: world.key.text, main: main) {
            HStack(spacing: 16) {
                Image(world.scene.text).resizable().scaledToFit().frame(height: 88)
                VStack(alignment: .leading, spacing: -2) {
                    Text("Neste verden").font(main ? .camp(36, .name) : .camp(30, .heavy))
                    Text(world.name.text).font(.camp(25))
                }
            }
            .padding(.horizontal, 28).frame(height: 92)
        }
    }
}

/// Snakkeboblen til bossen. tail: siden spissen er på.
struct CampBubble: View {
    let text: String
    var tail: Edge = .bottom
    var size: CGFloat = 30
    var body: some View {
        Text(text).font(.camp(size)).foregroundStyle(Camp.ink).lineLimit(6).minimumScaleFactor(0.7).multilineTextAlignment(.leading)
            .padding(.horizontal, 28).padding(.vertical, 18)
            .background {
                RoundedRectangle(cornerRadius: 22).fill(Camp.paper)
                    .background(alignment: tail == .bottom ? .bottom : .leading) {
                        Rectangle().fill(Camp.paper).frame(width: 36, height: 36).rotationEffect(.degrees(45)).offset(x: tail == .bottom ? 130 : -12, y: tail == .bottom ? 12 : 0)
                    }
            }
    }
}

/// Den skrå plata i spillerfargen bak trucken, så farge og truck hører synlig sammen.
struct CampSide: View {
    let color: Color
    var body: some View {
        ZStack {
            color
            Camp.ink.opacity(0.28)
            GeometryReader { g in
                Path { p in
                    p.move(to: CGPoint(x: g.size.width * 0.72, y: 0))
                    p.addLine(to: CGPoint(x: g.size.width, y: 0))
                    p.addLine(to: CGPoint(x: g.size.width, y: g.size.height))
                    p.addLine(to: CGPoint(x: g.size.width * 0.72 - g.size.height * 0.27, y: g.size.height))
                }
                .fill(Camp.ink.opacity(0.3))
            }
        }
    }
}

/// Konfetti som faller én gang.
struct CampConfetti: View {
    private static let colors = ["#ff6a50", "#5aa2ff", "#4fd36a", "#ffc83a", "#b678ff"].map { JSON($0).color }
    @State private var start = Date()
    @State private var done = false
    var body: some View {
        TimelineView(.animation(paused: done)) { time in
            Canvas { context, size in
                let t = time.date.timeIntervalSince(start)
                guard t < 4 else { return }
                for i in 0..<60 {
                    let k = (t - Double(i % 9) * 0.1) / 2.4
                    guard k > 0, k < 1 else { continue }
                    var c = context
                    c.opacity = min(1, (1 - k) * 4)
                    c.translateBy(x: Double(i * 37 % 100) / 100 * size.width + sin(k * 6 + Double(i)) * 30, y: -30 + k * k * (size.height + 60) * (0.75 + Double(i % 4) * 0.1))
                    c.rotate(by: .degrees(Double(i * 83 % 360) + k * 540))
                    c.fill(Path(CGRect(x: -8, y: -13, width: 16, height: 26)), with: .color(Self.colors[i % 5]))
                }
            }
        }
        .task { try? await Task.sleep(for: .seconds(4)); done = true }
    }
}
