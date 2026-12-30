import SwiftUI

/// Figurene: et stort dyr per flis, alltid på samme sted.
struct CampFigures: View {
    let state: JSON
    var body: some View {
        VStack(spacing: 28) {
            CampHead(title: state.title.text)
            CampNote(note: state.note)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 36), count: 3), spacing: 36) {
                ForEach(state.faces.list, id: \.key.text) { f in
                    CampButton(key: f.key.text, fill: f.stars.exists ? Camp.card : Camp.card.opacity(0.65), main: f.on.bool, radius: 30, grow: 1.03) {
                        HStack(spacing: 28) {
                            CampFace(name: f.face.text).frame(width: 268, height: 268)
                            VStack(alignment: .leading, spacing: 8) {
                                Text(f.name.text).font(.camp(48, .name)).minimumScaleFactor(0.7)
                                if f.stars.exists {
                                    HStack(spacing: 8) { CampStarView(size: 42, tint: f.on.bool ? Camp.ink : nil); Text(f.stars.text).font(.camp(34)) }
                                } else {
                                    HStack(spacing: 10) { CampIcon("plus", size: 30); Text("Ny").font(.camp(34, .heavy)) }.foregroundStyle(Camp.green)
                                }
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(26).frame(height: 340)
                    }
                }
            }
            .frame(maxHeight: .infinity)
        }
        .padding(.horizontal, 80).padding(.vertical, 60)
    }
}

/// Garasjen: trucken med tingen man ser på til venstre, og store fliser til høyre.
struct CampGarage: View {
    let state: JSON
    private static let icons = ["truck": "truck.box.fill", "color": "paintbrush.fill", "skin": "checkerboard.rectangle", "flame": "flame.fill"]

    var body: some View {
        VStack(spacing: 24) {
            CampHead(key: "back", label: "Tilbake", icon: "arrow.left", title: state.title.text) { CampPoints(points: state.points.int) }
            HStack(spacing: 30) {
                hero(state.hero)
                VStack(spacing: 22) {
                    HStack(spacing: 14) {
                        ForEach(state.tabs.list, id: \.id.text) { tab in
                            CampButton(key: tab.key.text, main: tab.id.text == state.tab.text) {
                                HStack(spacing: 12) { CampIcon(Self.icons[tab.id.text] ?? "", size: 28); Text(tab.name.text).font(.camp(28, .heavy)).minimumScaleFactor(0.8) }.frame(maxWidth: .infinity).frame(height: 74)
                            }
                        }
                    }
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 18), count: 3), spacing: 18) {
                        ForEach(state.items.list, id: \.key.text) { CampItem(item: $0) }
                    }
                    .frame(maxHeight: .infinity, alignment: .top)
                    HStack(spacing: 24) {
                        if state.sheets.int > 1 {
                            CampButton(key: "sheet -1") { CampIcon("chevron.left", size: 32).frame(width: 100, height: 72) }
                            HStack(spacing: 14) { ForEach(0..<state.sheets.int, id: \.self) { Circle().fill(.white.opacity($0 == state.sheet.int ? 1 : 0.3)).frame(width: 18, height: 18) } }
                            CampButton(key: "sheet 1") { CampIcon("chevron.right", size: 32).frame(width: 100, height: 72) }
                        }
                        Spacer(minLength: 0)
                        if state.done.bool { CampButton(key: "back done", main: true) { HStack(spacing: 14) { CampIcon("checkmark", size: 34); Text("Ferdig").font(.camp(38, .name)) }.padding(.horizontal, 34).frame(height: 76) } }
                    }
                    .frame(height: 76)
                }
                .frame(width: 1060)
            }
        }
        .padding(.horizontal, 80).padding(.vertical, 60)
    }

    private func hero(_ hero: JSON) -> some View {
        VStack(spacing: 0) {
            CampRig(key: hero.rig.text, small: hero.small.text, shadow: hero.secret.bool).padding(24).id(hero.small.text).campPop(from: 0.92, turn: -4, y: -40)
            VStack(alignment: .leading, spacing: 8) {
                Text(hero.name.text).font(.camp(52, .name)).minimumScaleFactor(0.7)
                HStack(spacing: 12) {
                    if hero.lock.bool { CampIcon("lock.fill", size: 26) }
                    Text(hero["text"].text).font(.camp(29)).foregroundStyle(hero.good.bool ? Camp.green : .white).lineLimit(2).minimumScaleFactor(0.8)
                }
                if hero.share.exists {
                    GeometryReader { g in
                        Capsule().fill(.white.opacity(0.18)).overlay(alignment: .leading) { Capsule().fill(Camp.sun).frame(width: max(18, g.size.width * min(1, hero.share.number))) }
                    }
                    .frame(height: 18)
                }
            }
            .padding(28).frame(maxWidth: .infinity, minHeight: 190, alignment: .topLeading).background(Camp.plate)
        }
        .background(RadialGradient(colors: [Color(red: 0.204, green: 0.27, blue: 0.435), Camp.card], center: UnitPoint(x: 0.5, y: 0.38), startRadius: 0, endRadius: 520))
        .clipShape(.rect(cornerRadius: 24))
    }
}

/// Bildet viser tingen, og i hjørnet står det om den er i bruk (hake på gult), min (hake), til salgs (pris) eller låst (hengelås).
private struct CampItem: View {
    let item: JSON
    var body: some View {
        let state = item.state.text, on = state == "on", dim = state == "poor" || state == "locked", armed = item.armed.bool
        CampButton(key: item.key.text, fill: dim ? Camp.card : Color(red: 0.149, green: 0.188, blue: 0.3), main: on, radius: 20) {
            VStack(spacing: 0) {
                ZStack {
                    if item.flame.exists { CampFlame(colors: item.flame.list.map(\.color)).opacity(item.plain.bool ? 0.45 : 1) } else { CampRig(key: item.rig.text, shadow: item.secret.bool).opacity(state == "locked" && !item.secret.bool ? 0.45 : 1) }
                    if state == "locked" { CampIcon("lock.fill", size: 52).foregroundStyle(Camp.paper).shadow(color: Camp.ink, radius: 4) }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                HStack(spacing: 8) {
                    if armed { Text("Kjøp for"); CampCoin(size: 26); Text(item.price.text) } else { Text(item.name.text) }
                }
                .font(.camp(27, .heavy)).minimumScaleFactor(0.7).foregroundStyle(armed ? Camp.sun : on ? Camp.ink : .white).opacity(state == "locked" ? 0.7 : 1)
            }
            .padding(10).frame(height: 200)
            .overlay(alignment: .topTrailing) {
                if on || state == "owned" { CampIcon("checkmark", size: 32).foregroundStyle(on ? Camp.ink : Camp.green).padding(14) } else if item.price.exists, !armed {
                    HStack(spacing: 6) { CampCoin(size: 24).saturation(state == "poor" ? 0 : 1); Text(item.price.text).font(.camp(25, .heavy)) }
                        .foregroundStyle(state == "poor" ? Color(white: 0.75) : Camp.sun).padding(.horizontal, 12).frame(height: 38).background(Camp.ink, in: .capsule).padding(8)
                }
            }
        }
        .overlay { if armed { RoundedRectangle(cornerRadius: 20).strokeBorder(Camp.sun, lineWidth: 6) } }
    }
}

/// Flammen med den innerste fargen fremst.
private struct CampFlame: View {
    let colors: [Color]
    var body: some View {
        ZStack(alignment: .bottom) {
            ForEach(0..<3, id: \.self) { i in
                if colors.indices.contains(2 - i) { Image(systemName: "flame.fill").resizable().scaledToFit().foregroundStyle(colors[2 - i]).frame(height: [132, 88, 46][i]).padding(.bottom, [0, 5, 9][i]) }
            }
        }
    }
}

/// Premien: strålene snurrer, trucken ruller inn, og navnet stemples på.
struct CampPrize: View {
    let state: JSON
    @State private var turned = false
    var body: some View {
        ZStack {
            CampRays().fill(LinearGradient(colors: [Camp.sun.opacity(0.6), Color(red: 1, green: 0.48, blue: 0.08).opacity(0.35)], startPoint: .top, endPoint: .bottom))
                .frame(width: 1900, height: 1900).rotationEffect(.degrees(turned ? 360 : 0))
                .mask { RadialGradient(colors: [.black, .black, .clear], center: .center, startRadius: 0, endRadius: 760).frame(width: 1900, height: 1900) }
                .offset(y: -70).frame(width: 1920, height: 1080)
                .onAppear { withAnimation(.linear(duration: 40).repeatForever(autoreverses: false)) { turned = true } }
            VStack(spacing: 12) {
                CampHead(title: "").overlay { CampTitle(text: state.title.text, size: 72) }
                CampRig(key: state.rig.text, small: state.small.text).campPop(from: 1, turn: -7, x: -1300, bounce: 0.25)
                Text(state.name.text).font(.camp(92, .name)).foregroundStyle(Camp.sun).shadow(color: Camp.bronze, radius: 0, y: 6).campPop(delay: 0.55, from: 2.2, turn: -6)
                Text(state["text"].text).font(.camp(34))
                HStack(spacing: 30) {
                    CampAction(key: "drive", label: state.drive.text, icon: "truck.box.fill")
                    CampAction(key: "next", label: "Videre", icon: "arrow.right", main: true)
                }
                .padding(.top, 16)
            }
            .padding(.horizontal, 80).padding(.vertical, 60)
        }
    }
}

private nonisolated struct CampRays: Shape {
    func path(in r: CGRect) -> Path {
        let c = CGPoint(x: r.midX, y: r.midY)
        return Path { p in
            for i in 0..<20 {
                p.move(to: c)
                p.addArc(center: c, radius: r.width / 2, startAngle: .degrees(Double(i) * 18), endAngle: .degrees(Double(i) * 18 + 9), clockwise: false)
                p.closeSubpath()
            }
        }
    }
}

/// Finalen: de åtte bosstruckene skulder ved skulder på målstreken, annenhver litt bak, og figuren foran dem.
struct CampFinale: View {
    let state: JSON
    var body: some View {
        let trucks = state.trucks.list
        ZStack {
            CampChecker().fill(Color(white: 0.95)).background(Camp.ink).frame(width: 1920, height: 200).opacity(0.9).position(x: 960, y: 690)
            ForEach([1, 0], id: \.self) { odd in // de bakerste først
                ForEach(Array(trucks.enumerated()).filter { $0.offset % 2 == odd }, id: \.offset) { i, truck in
                    Image(truck.image.text).resizable().scaledToFit().frame(width: 350).shadow(color: .black.opacity(0.5), radius: 8, y: 8)
                        .campNudge(scale: 1, turn: -2, y: -16, seconds: 0.45 + Double(i % 3) * 0.08)
                        .campPop(delay: Double(i) * 0.12, from: 1, turn: -5, x: -1500, bounce: 0.25)
                        .position(x: 246 + Double(i) * 204, y: odd == 1 ? 390 : 600)
                }
            }
            ForEach(Array(trucks.enumerated()), id: \.offset) { i, truck in
                Text(truck.name.text).font(.camp(26, .name)).padding(.horizontal, 14).frame(height: 40).background(Camp.ink.opacity(0.85), in: .capsule).fixedSize()
                    .position(x: 246 + Double(i) * 204, y: 764)
            }
            VStack(spacing: 20) {
                CampHead(title: "").overlay { CampTitle(text: state.title.text, size: 76).campPop(from: 0.6) }
                Spacer()
                HStack(spacing: 26) {
                    if state.face.exists { CampFace(name: state.face.text).frame(width: 116, height: 116) } else { CampIcon("trophy.fill", size: 90).foregroundStyle(Camp.sun) }
                    VStack(alignment: .leading, spacing: 0) {
                        Text(state["text"].text).font(.camp(54, .name)).foregroundStyle(Camp.sun)
                        HStack(spacing: 10) { CampStarView(size: 40); Text(state.stars.text).font(.camp(32)) }
                    }
                    CampAction(key: "map", label: "Se kartet", icon: "map.fill", main: true).padding(.leading, 60)
                }
            }
            .padding(.horizontal, 80).padding(.vertical, 60)
        }
    }
}

private nonisolated struct CampChecker: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in
            let s = r.height / 4
            for y in 0..<4 { for x in 0..<Int(r.width / s) + 1 where (x + y) % 2 == 0 { p.addRect(CGRect(x: Double(x) * s, y: Double(y) * s, width: s, height: s)) } }
        }
    }
}

struct CampBlocked: View {
    let state: JSON
    var body: some View {
        VStack(spacing: 40) {
            CampTitle(text: state.title.text, size: 80)
            Text(state["text"].text).font(.camp(38)).lineLimit(4).multilineTextAlignment(.center).frame(width: 1100)
            CampAction(key: "close", label: "Hjem", icon: "house.fill", main: true)
        }
    }
}
