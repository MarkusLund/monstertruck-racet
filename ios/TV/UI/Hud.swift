import SwiftUI

/// HUD-en under løpet: en rute per spiller, meldingene i rutene, og panelet med kart og stilling.
/// Tallene som endrer seg hele tiden leses fra store.live, hver i sin egen lille visning.
struct HudView: View {
    let store: Store
    var body: some View {
        let hud = store["hud"], panes = hud.panes.list
        ZStack {
            ForEach(panes.indices, id: \.self) { i in
                Pane(live: store.live.panes[min(i, 4)], pane: panes[i], racing: hud.racing.bool, count: panes.count).equatable().at(panes[i])
            }
            if hud.exists { Notes(store: store) }
            Center(store: store)
        }
        .frame(width: 1920, height: 1080).foregroundStyle(.white).lineLimit(1)
    }
}

private extension View {
    func at(_ pane: JSON, _ alignment: Alignment = .center) -> some View {
        at(pane.x.number * 1920, pane.y.number * 1080, pane.w.number * 1920, pane.h.number * 1080, alignment)
    }
}

/// Hvor ting står i en rute, ut fra hvor mange ruter det er.
private struct Fit {
    let k: CGFloat, side: CGFloat, edge: CGFloat, dial: Bool, low: Bool, right: Bool
    init(_ pane: JSON, _ count: Int) {
        k = count == 1 ? 1 : count == 2 ? 0.9 : count == 5 ? 0.66 : 0.74
        side = count == 1 ? 80 : count == 5 ? 26 : 36
        edge = count == 1 ? 60 : 30
        dial = count <= 2
        low = count == 4 && pane.y.number > 0 // panelet står midt i krysset, så nederste rad har plassering og kort nederst
        right = dial || (count == 4 && pane.x.number > 0 && !low)
    }
    /// Ingenting blir mindre enn det som kan leses fra sofaen.
    func size(_ points: CGFloat) -> CGFloat { max(24, points * k) }
}

private struct Pane: View, @MainActor Equatable {
    let live: Live.Pane, pane: JSON, racing: Bool, count: Int
    static func == (a: Pane, b: Pane) -> Bool { a.live === b.live && a.racing == b.racing && a.count == b.count && a.pane.same(as: b.pane) }

    var body: some View {
        let fit = Fit(pane, count)
        ZStack {
            HStack(alignment: fit.low ? .bottom : .top) {
                VStack(alignment: .leading, spacing: 14) {
                    if fit.low, racing { SpeedText(live: live) }
                    Place(pane: pane, k: fit.k)
                }
                Spacer(minLength: 0)
                Card(live: live, pane: pane, count: count, fit: fit)
            }
            .frame(maxHeight: .infinity, alignment: fit.low ? .bottom : .top)
            if racing {
                if !fit.low {
                    Group { if fit.dial { Speedo(live: live, color: pane["color"].color) } else { SpeedText(live: live) } }
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: fit.right ? .bottomTrailing : .bottomLeading)
                }
                Dash(live: live, pane: pane, k: fit.k)
                    .padding(.trailing, count == 2 ? 230 : 0) // til venstre for fartsmåleren
                    .padding(.horizontal, count == 4 ? 196 : 0) // ved siden av farten
                    .padding(.bottom, fit.low ? 100 : count == 3 || count == 5 ? 64 : 0) // over farten
                    .frame(maxHeight: .infinity, alignment: .bottom)
            }
            alerts(fit).padding(.top, count == 1 ? 90 : count == 2 ? 226 : fit.low ? 10 : 166).frame(maxHeight: .infinity, alignment: .top)
        }
        .padding(.horizontal, fit.side).padding(.vertical, fit.edge)
        .background { if pane.rush.bool { Rush().transition(.opacity) } }
        .animation(.easeOut(duration: 0.25), value: pane.rush.bool)
        .overlay(alignment: .trailing) { if pane.x.number + pane.w.number < 0.99 { Camp.ink.frame(width: 4) } }
        .overlay(alignment: .bottom) { if pane.y.number + pane.h.number < 0.99 { Camp.ink.frame(height: 4) } }
        .clipped()
    }

    private func alerts(_ fit: Fit) -> some View {
        VStack(spacing: 6) {
            if !pane.warn.text.isEmpty { Text(pane.warn.text).foregroundStyle(Color(hex: 0xff3b30)).outlined(3).blinking(0.13) }
            if pane.wrong.bool { Text("Feil vei!").foregroundStyle(Camp.sun).outlined(3).blinking(0.3) }
        }
        .font(.camp(fit.size(66), .heavy)).minimumScaleFactor(0.5)
    }
}

private struct Card: View {
    let live: Live.Pane, pane: JSON, count: Int, fit: Fit
    var body: some View {
        let color = pane["color"].color
        VStack(alignment: .trailing, spacing: 0) {
            Text(pane.name.text.uppercased()).font(.camp(fit.size(28), .heavy)).foregroundStyle(color)
            if pane.mission.exists {
                Mission(mission: pane.mission, k: fit.k)
                Text(pane.lap.text).font(.camp(fit.size(30), .heavy))
            } else {
                HStack(spacing: 8) { CampCoin(size: fit.size(34)); Text(pane.score.text).font(.camp(fit.size(42), .heavy)) }
                Text(pane.lap.text).font(.camp(fit.size(32), .heavy))
                LapTime(live: live, size: fit.size(30))
                if count <= 2, !pane.best.text.isEmpty { Text(pane.best.text).font(.camp(24)).foregroundStyle(Camp.sun) }
            }
        }
        .monospacedDigit().padding(.leading, 18).padding(.trailing, 24).padding(.vertical, 8)
        .background { Camp.ink.opacity(0.82).overlay(alignment: .trailing) { color.frame(width: 8) }.clipShape(.rect(cornerRadius: 14)) } // bare bakgrunnen klippes, ikke hver tekst
    }
}

/// Plasseringen spretter når den endres: grønn opp, rød ned.
private struct Place: View {
    let pane: JSON, k: CGFloat
    @State private var flash: Color?
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 2) {
            Text(pane.place.text).font(.camp(130 * k, .name)).foregroundStyle(flash ?? pane["color"].color).scaleEffect(flash == nil ? 1 : 1.35, anchor: .leading)
            Text(pane.of.text).font(.camp(max(30, 50 * k), .name))
        }
        .outlined(3.5 * k).fixedSize().frame(height: 100 * k)
        .onChange(of: pane.place.text) { old, new in
            guard let from = Int(old.dropLast()), let to = Int(new.dropLast()) else { return }
            flash = Color(hex: to < from ? 0x5dff7a : 0xff5a4a)
            withAnimation(.spring(duration: 0.6, bounce: 0.4)) { flash = nil }
        }
    }
}

/// Oppdraget i kampanjen: tallet mot det neste målet, og stjernene som fylles eller tømmes.
private struct Mission: View {
    let mission: JSON, k: CGFloat
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 0) {
            CampTypeIcon(type: mission.type.text, size: max(32, 44 * k)).foregroundStyle(Camp.sun).padding(.trailing, 10).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 4 }
            Text(mission.value.text).font(.camp(max(38, 58 * k), .heavy))
            Text(mission.goal.text).font(.camp(max(28, 36 * k), .heavy)).opacity(0.8)
        }
        HStack(spacing: 4) { ForEach(0..<3, id: \.self) { i in Star(fill: mission.fills[i].number, got: mission.got[i].bool, size: max(40, 54 * k)) } }
    }

    private struct Star: View {
        let fill: Double, got: Bool, size: CGFloat
        @State private var pop = false
        var body: some View {
            CampStarView(on: false, size: size)
                .overlay { CampStarView(size: size, tint: got ? nil : Color(hex: 0xc79a1e)).mask(alignment: .bottom) { Rectangle().frame(height: size * fill) } }
                .scaleEffect(pop ? 1.9 : 1).rotationEffect(.degrees(pop ? -14 : 0))
                .onChange(of: got) {
                    pop = got
                    withAnimation(.spring(duration: 0.7, bounce: 0.6)) { pop = false }
                }
        }
    }
}

// MARK: Tallene som endrer seg hele tiden

private struct LapTime: View {
    let live: Live.Pane, size: CGFloat
    var body: some View { if !live.lap.isEmpty { Text(live.lap).font(.camp(size)) } }
}

private struct SpeedText: View {
    let live: Live.Pane
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(live.speed).font(.camp(46, .name)).monospacedDigit().frame(minWidth: 98, alignment: .trailing)
            Text("km/t").font(.camp(24, .heavy))
        }
        .fixedSize().padding(.horizontal, 12).frame(height: 54).background(Camp.ink.opacity(0.78), in: .rect(cornerRadius: 12))
    }
}

private struct Speedo: View {
    let live: Live.Pane, color: Color
    var body: some View {
        ZStack {
            Dial().equatable()
            Needle(live: live, color: color)
            VStack(spacing: -10) {
                Text(live.speed).font(.camp(56, .name)).monospacedDigit()
                Text("km/t").font(.camp(24, .heavy))
            }
            .offset(y: 70)
        }
        .frame(width: 240, height: 240)
    }

    private struct Needle: View {
        let live: Live.Pane, color: Color
        var body: some View {
            let turn = min(1, (Double(live.speed) ?? 0) / Dial.most) * Dial.sweep - Dial.sweep / 2
            Capsule().fill(color).frame(width: 8, height: 70).offset(y: -62).rotationEffect(.degrees(turn)).animation(.linear(duration: 0.09), value: turn)
        }
    }

    /// Skalaen: strek for hver 20 km/t, tall for hver 60.
    private struct Dial: View, @MainActor Equatable {
        static let most = 240.0, sweep = 240.0
        var body: some View {
            Canvas { g, size in
                let r = size.width / 2, c = CGPoint(x: r, y: r)
                func angle(_ v: Double) -> Double { (v / 240 * 240 - 120 - 90) * .pi / 180 }
                func at(_ v: Double, _ d: Double) -> CGPoint { CGPoint(x: c.x + cos(angle(v)) * d * r, y: c.y + sin(angle(v)) * d * r) }
                func arc(_ from: Double, _ to: Double, _ color: Color) {
                    g.stroke(Path { $0.addArc(center: c, radius: r * 0.92, startAngle: .radians(angle(from)), endAngle: .radians(angle(to)), clockwise: false) }, with: .color(color), lineWidth: 6)
                }
                g.fill(Path(ellipseIn: CGRect(origin: .zero, size: size)), with: .color(Camp.ink.opacity(0.72)))
                arc(0, 150, Color(hex: 0x59627a))
                arc(150, 240, Color(hex: 0xff7a1f))
                for v in stride(from: 0.0, through: 240, by: 20) {
                    let big = Int(v) % 60 == 0
                    g.stroke(Path { $0.move(to: at(v, 0.86)); $0.addLine(to: at(v, big ? 0.72 : 0.78)) }, with: .color(.white), lineWidth: big ? 5 : 2.5)
                    if big, v > 0, v < 240 { g.draw(Text("\(Int(v))").font(.camp(24)).foregroundStyle(.white), at: at(v, 0.53)) }
                }
            }
        }
    }
}

/// Nederst i midten: hva som skjer med trucken, og måleren for drift (gul, oransje, blå) og turbo.
private struct Dash: View {
    let live: Live.Pane, pane: JSON, k: CGFloat
    private static let tones: [String: UInt32] = ["turbo": 0xffb02e, "shield": 0x7fd4ff, "slick": 0xb9a0ff, "stun": 0xff5a4a, "draft": 0xd8f3ff, "drift1": 0xffe23a, "drift2": 0xff8a1f, "drift3": 0x3aa8ff]
    var body: some View {
        VStack(spacing: 8) {
            Text(pane.fx.text).font(.camp(max(32, 54 * k), .name)).foregroundStyle(Color(hex: Self.tones[pane.tone.text] ?? 0xffffff)).minimumScaleFactor(0.6).outlined(3)
            Meter(live: live, kind: pane.meter.text, width: 440 * k, height: 30 * k)
        }
    }
}

private struct Meter: View {
    let live: Live.Pane, kind: String, width: CGFloat, height: CGFloat
    @State private var pop = false
    private var paint: [Color] {
        switch kind {
        case "turbo": [Color(hex: 0xff5a1f), Color(hex: 0xffd23a)]
        case "tier1": [Color(hex: 0xffe23a)]
        case "tier2": [Color(hex: 0xff8a1f)]
        case "tier3": [Color(hex: 0x3aa8ff)]
        default: [Color(hex: 0xcfd5e2)]
        }
    }
    var body: some View {
        Camp.ink.opacity(0.75)
            .overlay { LinearGradient(colors: paint.count == 1 ? paint + paint : paint, startPoint: .leading, endPoint: .trailing).scaleEffect(x: live.fill, anchor: .leading) }
            .overlay { if kind != "turbo" { HStack(spacing: 0) { Spacer(); Camp.ink.frame(width: 4); Spacer(); Camp.ink.frame(width: 4); Spacer() } } }
            .frame(width: width, height: height).border(kind == "tier3" ? Color(hex: 0xdff1ff) : Camp.ink, width: 4)
            .transformEffect(CGAffineTransform(a: 1, b: 0, c: -0.32, d: 1, tx: height * 0.16, ty: 0))
            .scaleEffect(x: pop ? 1.18 : 1, y: pop ? 1.7 : 1).opacity(kind.isEmpty ? 0 : 1)
            .onChange(of: kind) {
                guard ["tier1", "tier2", "tier3"].contains(kind) else { return }
                pop = true
                withAnimation(.easeOut(duration: 0.28)) { pop = false }
            }
    }
}

/// Fartslinjene ved turbo: ett bilde som tegnes én gang og bare flyttes.
private struct Rush: View {
    private static let image = UIGraphicsImageRenderer(size: CGSize(width: 640, height: 640)).image { _ in
        for i in 0..<56 {
            let a = Double(i) / 56 * 2 * .pi, wide = i % 3 == 0 ? 0.013 : 0.006, inner = 200 + Double(i * 37 % 60), path = UIBezierPath()
            path.move(to: CGPoint(x: 320 + cos(a) * inner, y: 320 + sin(a) * inner))
            for s in [-wide, wide] { path.addLine(to: CGPoint(x: 320 + cos(a + s) * 460, y: 320 + sin(a + s) * 460)) }
            UIColor(white: 1, alpha: i % 2 == 0 ? 0.42 : 0.26).setFill()
            path.fill()
        }
    }
    @State private var out = false
    var body: some View {
        Image(uiImage: Self.image).resizable().scaleEffect(out ? 1.44 : 1.26).rotationEffect(.degrees(out ? 5 : 0))
            .onAppear { withAnimation(.linear(duration: 0.35).repeatForever(autoreverses: false)) { out = true } }
    }
}

// MARK: Triks, vrak og runder

private struct Notes: View {
    let store: Store
    var body: some View {
        let panes = store["hud"].panes.list, notes = store["notes"].list
        ForEach(panes.indices, id: \.self) { i in
            let pane = panes[i], fit = Fit(pane, panes.count)
            VStack(spacing: 6) {
                ForEach(notes.filter { $0.truck.int == pane.ti.int }.sorted { $0.kind.text < $1.kind.text }, id: \.id.int) { Note(note: $0, k: fit.k) }
            }
            .padding(.top, panes.count == 1 ? 250 : panes.count == 2 ? 350 : fit.low ? 110 : 260).padding(.horizontal, 20)
            .animation(.easeOut(duration: 0.2), value: notes.map(\.id.int))
            .at(pane, .top)
        }
    }
}

private struct Note: View {
    let note: JSON, k: CGFloat
    @State private var shown = false
    private static let tones: [String: UInt32] = ["trick": 0xff7ad9, "good": 0x5dff7a, "perfect": 0xffd400, "crush": 0xff9a2e, "bad": 0xff5a4a, "boss": 0xff5a4a, "last": 0xffd400]
    var body: some View {
        VStack(spacing: -4) {
            Text(note["text"].text).font(.camp((note.tone.text == "last" ? 108 : 84) * k, .name)).foregroundStyle(Color(hex: Self.tones[note.tone.text] ?? 0xffffff)).minimumScaleFactor(0.4)
            if !note.sub.text.isEmpty { Text(note.sub.text).font(.camp(max(28, 42 * k), .name)) }
        }
        .outlined(3.5).rotationEffect(.degrees(shown ? -2 : -8)).scaleEffect(shown ? 1 : 0.3)
        .onAppear { withAnimation(.spring(duration: 0.32, bounce: 0.5)) { shown = true } }
        .transition(.asymmetric(insertion: .identity, removal: .opacity.combined(with: .offset(y: -30))))
    }
}

// MARK: Kartet og stillingen

private struct Center: View {
    let store: Store
    var body: some View {
        let state = store["center"], count = state.count.int
        if state.exists {
            Group {
                switch count {
                case 1: map(state, 224).padding(8).box(20).at(80, 780, 240, 240) // én spiller: bare kartet, nede til venstre
                case 3: wide(state, map: 380, list: 390).at(960, 540, 960, 540) // i den tomme fjerde ruta
                case 5: wide(state, map: 220, list: 320).at(1280, 540, 640, 540) // og i den sjette
                default: VStack(spacing: 8) { map(state, 264); standings(state) }.padding(18).box().frame(width: 300).position(x: 960, y: 540)
                }
            }
            .opacity(state.hidden.bool ? 0 : 1).animation(.easeOut(duration: 0.25), value: state.hidden.bool)
        }
    }

    private func map(_ state: JSON, _ size: CGFloat) -> some View {
        TrackMap(store: store, state: state).overlay { Dots(live: store.live, colors: state.colors.list.map(\.color)) }.frame(width: size, height: size)
    }

    private func wide(_ state: JSON, map size: CGFloat, list: CGFloat) -> some View {
        VStack(spacing: 10) {
            HStack(spacing: 18) { map(state, size); standings(state).frame(width: list) }
            if !state.join.text.isEmpty { Text(state.join.text).font(.camp(24)).opacity(0.85) }
        }
        .padding(18).box()
    }

    private func standings(_ state: JSON) -> some View {
        let rows = state.rows.list, colors = state.colors.list
        return VStack(spacing: 6) {
            VStack(spacing: -4) {
                Text(state.lap.text).font(.camp(38, .heavy))
                if state.final.bool { Text(state.left.text).foregroundStyle(Camp.sun).blinking(0.4) } else { Text(state.left.text).opacity(0.8) }
                Clock(live: store.live)
            }
            .font(.camp(26, .heavy)).monospacedDigit()
            ForEach(rows, id: \.id.int) { row in
                let color = colors.indices.contains(row.id.int) ? colors[row.id.int].color : .white
                HStack(spacing: 8) {
                    Text(row.place.text).font(.camp(28, .heavy)).foregroundStyle(color)
                    Text(row.name.text).layoutPriority(1)
                    Spacer(minLength: 0)
                    Text(row.gap.text).monospacedDigit().opacity(0.75).minimumScaleFactor(0.7)
                }
                .font(.camp(24)).padding(.leading, 16).padding(.trailing, 10).frame(height: 44)
                .background {
                    Color(hex: 0x131722).overlay(alignment: .bottom) { color.frame(height: 4).scaleEffect(x: row.share.number, anchor: .leading) }
                        .overlay(alignment: .leading) { color.frame(width: 7) }.clipShape(.rect(cornerRadius: 9))
                }
            }
        }
        .animation(.easeOut(duration: 0.3), value: rows.map(\.id.int))
    }

    private struct Clock: View {
        let live: Live
        var body: some View { Text(live.time).font(.camp(26)).opacity(0.8) }
    }
}

/// Truckene, sperrene og rakettene på kartet. Lederen er sist i lista, og litt større.
private struct Dots: View {
    let live: Live, colors: [Color]
    var body: some View {
        let trucks = live.trucks, marks = live.marks
        Canvas { g, size in
            let w = size.width
            for m in marks {
                let r = w * 0.017, spot = CGRect(x: m.x * w - r, y: m.y * w - r, width: r * 2, height: r * 2)
                g.fill(m.id == 0 ? Path(spot) : Path(ellipseIn: spot), with: .color(Color(hex: m.id == 0 ? 0xff7a1a : 0xff3b30)))
            }
            for (i, t) in trucks.enumerated() where colors.indices.contains(t.id) {
                let r = w * (i == trucks.count - 1 ? 0.052 : 0.044)
                let arrow = Path { p in
                    p.addLines([CGPoint(x: 1.25 * r, y: 0), CGPoint(x: -0.8 * r, y: 0.85 * r), CGPoint(x: -0.45 * r, y: 0), CGPoint(x: -0.8 * r, y: -0.85 * r)])
                    p.closeSubpath()
                }.applying(CGAffineTransform(translationX: t.x * w, y: t.y * w).rotated(by: t.angle * .pi / 180))
                g.stroke(arrow, with: .color(.white), lineWidth: w * 0.02)
                g.fill(arrow, with: .color(colors[t.id]))
            }
        }
    }
}
