import SwiftUI

/// Verdenskartet: åtte steder langs en vei som går oppover, og bossen som sperrer veien ut av hvert av dem.
struct CampMap: View {
    let state: JSON
    // Veien i bildet «vei-…» (scripts/tv-bilder.js) går gjennom disse punktene, i samme rekkefølge som verdenene.
    private static let stops = [302, 712, 1120, 1530, 1530, 1120, 712, 302].enumerated().map { CGPoint(x: $1, y: $0 < 4 ? 894 : 494) }

    var body: some View {
        ZStack {
            Image(state.road.text).resizable().frame(width: 1920, height: 1080)
            VStack(spacing: 8) {
                CampHead(title: state.head.title.text) { CampSums(head: state.head) }
                CampNote(note: state.note)
                Spacer()
            }
            .padding(.horizontal, 80).padding(.top, 60)
            ForEach(Array(state.worlds.list.enumerated()), id: \.offset) { i, world in
                CampWorld(world: world, face: state.face.text, left: i > 3, asked: state.worlds[i + 1].key.text).position(Self.stops[min(i, 7)])
            }
        }
    }
}

/// En verden. Midten av visningen er der veien går. left: raden kjøres mot venstre, så bossen står på den siden.
private struct CampWorld: View {
    let world: JSON, face: String, left: Bool
    let asked: String // nøkkelen til verdenen etter: står markøren på den og den er låst, er det denne bossen man må slå
    @Environment(\.campAt) private var at

    var body: some View {
        let on = at == world.key.text, open = world.open.bool, here = world.here.bool, side: CGFloat = left ? -1 : 1
        ZStack {
            Ellipse().fill(RadialGradient(colors: [world.soil.color.opacity(open ? 0.6 : 0.2), .clear], center: .center, startRadius: 0, endRadius: 210)).frame(width: 460, height: 330).offset(y: -130)
            Image(world.scene.text).resizable().scaledToFit().frame(width: 372)
                .saturation(open ? 1 : 0.7).brightness(open ? 0 : -0.22)
                .shadow(color: on ? .white : here ? Camp.sun : .clear, radius: on ? 12 : 14)
                .scaleEffect(on ? 1.1 : 1, anchor: .bottom)
                .campNudge(here && !on, scale: 1.05, seconds: 0.7)
                .offset(y: -144)
            guardian(open: open, side: side)
            if world.go.bool {
                Text("Kjør!").font(.camp(36, .name)).foregroundStyle(Camp.ink).padding(.horizontal, 16).background(Camp.sun, in: .rect(cornerRadius: 10))
                    .campNudge(turn: -4).offset(x: 130 * side, y: -262)
            }
            if here {
                VStack(spacing: -3) {
                    Image(face).resizable().scaledToFit().clipShape(.circle).overlay { Circle().strokeBorder(Camp.sun, lineWidth: 7) }.frame(width: 104, height: 104)
                    CampTail().fill(Camp.sun).frame(width: 30, height: 18)
                }
                .shadow(color: .black.opacity(0.5), radius: 5, y: 5)
                .campNudge(scale: 1, y: -16, seconds: 0.7).offset(x: -140 * side, y: -66)
            }
            plate(on: on, open: open, here: here).offset(y: 64)
            if on, !open {
                Text(world.why.text).font(.camp(30)).foregroundStyle(Camp.ink).padding(.horizontal, 24).padding(.vertical, 12)
                    .background(Camp.paper, in: .rect(cornerRadius: 18))
                    .overlay(alignment: .bottom) { CampTail().fill(Camp.paper).frame(width: 34, height: 20).offset(y: 18) }
                    .fixedSize().campPop(from: 0.7, y: 14).offset(y: -130)
            }
        }
        .frame(width: 410, height: 400)
        .zIndex(on ? 1 : 0)
        .animation(.spring(duration: 0.25, bounce: 0.4), value: on)
    }

    private func guardian(open: Bool, side: CGFloat) -> some View {
        let beaten = world.beaten.bool
        return Image(world.boss.text).renderingMode(beaten ? .original : .template).resizable().scaledToFit().frame(width: 176)
            .foregroundStyle(Color(red: 0.09, green: 0.11, blue: 0.2))
            .shadow(color: beaten ? .black.opacity(0.4) : Color(red: 0.56, green: 0.63, blue: 0.8), radius: beaten ? 5 : 2)
            .overlay(alignment: .top) { if world.crown.bool { CampIcon("crown.fill", size: 42).foregroundStyle(Camp.sun).shadow(color: Camp.ink, radius: 2).offset(y: -34) } }
            .overlay(alignment: .bottomTrailing) {
                if beaten, !world.crown.bool { CampIcon("checkmark", size: 24).frame(width: 46, height: 46).background(Color(red: 0.09, green: 0.45, blue: 0.227), in: .circle) }
            }
            .campNudge(at == asked && asked.hasPrefix("locked"), scale: 1.14, seconds: 0.35)
            .offset(x: 150 * side, y: -40)
    }

    private func plate(on: Bool, open: Bool, here: Bool) -> some View {
        HStack(spacing: 12) {
            Text(world.name.text).font(.camp(32, .name)).opacity(open ? 1 : 0.75)
            if open {
                HStack(spacing: 4) { CampStarView(size: 32, tint: here ? Camp.ink : nil); Text(world.stars.text).font(.camp(26)) }
            } else { CampIcon("lock.fill", size: 26).opacity(0.85) }
        }
        .foregroundStyle(here ? Camp.ink : .white).padding(.horizontal, 22).frame(height: 50)
        .background(here ? Camp.sun : Camp.plate, in: .capsule)
        .overlay { Capsule().strokeBorder(.white, lineWidth: 6).padding(-9).opacity(on ? 1 : 0) }
        .fixedSize()
    }
}

/// Spissen under en boble.
nonisolated struct CampTail: Shape {
    func path(in r: CGRect) -> Path {
        Path { $0.addLines([CGPoint(x: r.minX, y: r.minY), CGPoint(x: r.maxX, y: r.minY), CGPoint(x: r.midX, y: r.maxY)]) }
    }
}

/// Kapitlet: fire kort langs en vei som ender hos bossen. Er bossen slått, står det over kortene hva man gjør nå.
struct CampChapter: View {
    let state: JSON

    var body: some View {
        let cleared = state.cleared
        VStack(spacing: 26) {
            CampHead(key: state.out.text == "Kart" ? "map" : "close", label: state.out.text, icon: state.out.text == "Kart" ? "map.fill" : "house.fill", title: state.head.title.text, scene: state.head.scene.text) {
                CampSums(head: state.head)
            }
            CampNote(note: state.note)
            if cleared.exists { banner(cleared) }
            HStack(alignment: .center, spacing: 34) {
                ForEach(Array(state.cards.list.enumerated()), id: \.offset) { i, card in
                    let boss = card.type.text == "boss"
                    CampCard(card: card, number: i + 1, soil: state.soil.color).frame(width: boss ? 500 : 386).padding(.vertical, boss ? 0 : 34)
                        .campPop(delay: Double(i) * 0.07, from: 0.9, y: 40, bounce: 0.3)
                }
            }
            .frame(maxHeight: 740)
            .background { CampRoad().frame(width: 1920, height: 84).offset(y: -60) }
            .frame(maxHeight: .infinity)
        }
        .padding(.horizontal, 80).padding(.vertical, 60)
    }

    private func banner(_ cleared: JSON) -> some View {
        HStack(spacing: 24) {
            CampIcon("trophy.fill", size: 76).foregroundStyle(Camp.sun)
            VStack(alignment: .leading, spacing: 0) {
                Text(cleared.title.text).font(.camp(46, .name)).minimumScaleFactor(0.7)
                Text(cleared["text"].text).font(.camp(30))
            }
            Spacer(minLength: 0)
            if cleared.next.exists { CampOnward(world: cleared.next, main: true) }
            CampAction(key: "close cleared", label: "Hjem", icon: "house.fill", main: !cleared.next.exists)
            if cleared.garage.bool { CampGarageButton(key: "garage cleared", news: state.head.news.bool, fill: Camp.ink) }
        }
        .padding(.horizontal, 32).frame(height: 132)
        .background(LinearGradient(stops: [.init(color: Color(red: 0.122, green: 0.561, blue: 0.27), location: 0.58), .init(color: Color(red: 0.09, green: 0.45, blue: 0.227), location: 0.584)], startPoint: UnitPoint(x: 0, y: 0.4), endPoint: UnitPoint(x: 1, y: 0.6)), in: .rect(cornerRadius: 22))
        .campPop(from: 0.92, y: -20)
    }
}

/// Veien bak kortene, helt ut til kantene.
private struct CampRoad: View {
    var body: some View {
        ZStack {
            Color(red: 0.79, green: 0.81, blue: 0.85)
            Color(red: 0.149, green: 0.169, blue: 0.22).padding(.vertical, 5)
            Path { $0.move(to: CGPoint(x: 0, y: 42)); $0.addLine(to: CGPoint(x: 1920, y: 42)) }.stroke(Camp.sun, style: StrokeStyle(lineWidth: 5, dash: [44, 36]))
        }
    }
}

private struct CampCard: View {
    let card: JSON, number: Int, soil: Color

    var body: some View {
        let open = card.open.bool, boss = card.type.text == "boss", go = card.go.bool, type = card.type.text
        CampButton(key: card.key.text, fill: Camp.card, radius: 24, grow: 1.03) {
            VStack(alignment: .leading, spacing: 10) {
                ZStack {
                    if boss { CampRig(key: card.rig.text, shadow: !open).padding(.top, 40) } else { CampTrack(track: card.track).saturation(open ? 1 : 0.3).brightness(open ? 0 : -0.25) }
                    if !open { CampIcon("lock.fill", size: 92).foregroundStyle(Camp.paper).shadow(color: Camp.ink, radius: 4) }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .overlay(alignment: .topLeading) {
                    Text(String(number)).font(.camp(34, .heavy)).foregroundStyle(go ? Camp.ink : .white).frame(width: 58, height: 58).background(go ? Camp.sun : Camp.ink, in: .rect(cornerRadius: 14))
                }
                .overlay(alignment: .bottomLeading) { if open { Text(card.laps.text).font(.camp(24)).padding(.horizontal, 14).frame(height: 38).background(Camp.ink.opacity(0.8), in: .capsule).padding(8) } }
                .overlay(alignment: .bottomTrailing) {
                    if type != "race", !boss { CampTypeIcon(type: type, size: 46).foregroundStyle(Camp.type(type).1).frame(width: 70, height: 70).background(Camp.type(type).0, in: .circle).padding(8).opacity(open ? 1 : 0.55) }
                }
                VStack(alignment: .leading, spacing: 6) {
                    CampBadge(type: type, name: card.typeName.text)
                    Text(card.name.text).font(.camp(boss ? 48 : 33, .name)).foregroundStyle(boss ? Camp.sun : .white).minimumScaleFactor(0.62)
                }
                .opacity(open ? 1 : 0.6)
                CampStars(count: card.stars.int, size: boss ? 58 : 52).opacity(open ? 1 : 0.6)
            }
            .padding(16)
            .background { if boss { LinearGradient(colors: [soil.opacity(open ? 0.45 : 0.22), .clear], startPoint: .topLeading, endPoint: .center) } }
            .clipShape(.rect(cornerRadius: 24))
        }
        .overlay { if go { RoundedRectangle(cornerRadius: 24).strokeBorder(Camp.sun, lineWidth: 6).shadow(color: Camp.sun.opacity(0.6), radius: 20) } }
        .overlay(alignment: .topTrailing) {
            if go { Text("Kjør!").font(.camp(40, .name)).foregroundStyle(Camp.ink).padding(.horizontal, 18).background(Camp.sun, in: .rect(cornerRadius: 10)).campNudge(turn: -8).rotationEffect(.degrees(6)).offset(x: 14, y: -26) }
        }
    }
}
