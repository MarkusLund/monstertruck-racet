import SwiftUI

/// Løpskortet: trucken din stor til venstre (og bossen ved siden av), og alt man velger til høyre.
struct CampEvent: View {
    let state: JSON

    var body: some View {
        let boss = state.boss
        VStack(spacing: 24) {
            CampHead(key: "back", label: "Tilbake", icon: "arrow.left", title: state.title.text) { CampBadge(type: state.type.text, name: state.typeName.text).scaleEffect(1.3, anchor: .trailing) }
            HStack(spacing: 30) {
                VStack(spacing: 20) {
                    if boss.exists { CampBubble(text: boss.intro.text).zIndex(1).campPop(from: 0.7, y: 20) }
                    HStack(spacing: 0) {
                        own(versus: boss.exists)
                        if boss.exists { rival(boss) }
                    }
                    .clipShape(.rect(cornerRadius: 24)) // knappene inni får ringen innenfor
                    if boss.exists { HStack(spacing: 16) { fact("Pass på", boss.trait.text, Camp.type("boss").0); fact("Smart triks", boss.tip.text, Camp.green) }.fixedSize(horizontal: false, vertical: true) }
                }
                .frame(width: 940)
                VStack(spacing: 20) {
                    goals
                    HStack(spacing: 14) { ForEach(0..<3, id: \.self) { choice("lvl \($0)", state.levels[$0].text, $0 == state.level.int) } }
                    if state.help.exists { help }
                    if state.mate.exists { mate(state.mate) }
                    CampButton(key: "start", main: true, grow: 1.02) { Text("START").font(.camp(60, .name)).frame(maxWidth: .infinity).frame(height: 116) }
                }
            }
        }
        .padding(.horizontal, 80).padding(.vertical, 60)
    }

    private func own(versus: Bool) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 14) {
                Text(state.truck.name.text).font(.camp(versus ? 40 : 52, .name)).minimumScaleFactor(0.6).shadow(color: .black.opacity(0.6), radius: 5, y: 3)
                if !versus {
                    if state.best.exists { pill(Text("Beste tid \(Text(state.best.text).foregroundStyle(Camp.sun))")) }
                    if state.softer.exists { pill(Text(state.softer.text)) }
                }
            }
            CampRig(key: state.truck.rig.text, small: state.truck.small.text).id(state.truck.small.text).campPop(from: 0.92, turn: -4, y: -40)
            HStack(spacing: 18) {
                turn("truck -1", "chevron.left")
                CampButton(key: "trucks", fill: Camp.ink.opacity(0.82)) {
                    HStack(spacing: 14) { if !versus { CampIcon("square.grid.2x2.fill", size: 28) }; Text("Velg truck").font(.camp(30, .heavy)).minimumScaleFactor(0.7) }.frame(maxWidth: .infinity).frame(height: 72)
                }
                turn("truck 1", "chevron.right")
            }
        }
        .padding(24)
        .background { CampSide(color: state.truck["color"].color) }
    }

    private func turn(_ key: String, _ icon: String) -> some View {
        CampButton(key: key, fill: Camp.ink.opacity(0.82)) { CampIcon(icon, size: 34).frame(width: 78, height: 72) }
    }

    private func pill(_ text: Text) -> some View { text.font(.camp(25)).padding(.horizontal, 18).frame(height: 44).background(Camp.ink.opacity(0.8), in: .capsule) }

    private func rival(_ boss: JSON) -> some View {
        VStack(spacing: 10) {
            CampRig(key: boss.rig.text, small: boss.small.text).campNudge(scale: 1.012, y: -4, seconds: 0.4)
            if state.softer.exists { Text("Tar det litt roligere nå").font(.camp(25)).minimumScaleFactor(0.8).padding(.horizontal, 16).frame(height: 44).background(Camp.ink.opacity(0.8), in: .capsule) }
        }
        .padding(24)
        .background { CampSide(color: boss["color"].color) }
        .overlay(alignment: .topLeading) {
            Text("MOT").font(.camp(38, .name)).foregroundStyle(Camp.ink).padding(.horizontal, 14).background(Camp.sun, in: .rect(cornerRadius: 10)).rotationEffect(.degrees(-8)).fixedSize().offset(x: -48, y: 90)
        }
    }

    private func fact(_ title: String, _ text: String, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.camp(28, .name)).foregroundStyle(color)
            Text(text).font(.camp(26)).lineLimit(3).minimumScaleFactor(0.85)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 22).padding(.vertical, 14).frame(maxWidth: .infinity, alignment: .leading).background(Camp.plate, in: .rect(cornerRadius: 16))
    }

    private var goals: some View {
        HStack(spacing: 22) {
            CampTrack(track: state.track).aspectRatio(1, contentMode: .fit).frame(maxHeight: 260)
                .overlay(alignment: .bottomLeading) { Text(state.laps.text).font(.camp(24)).padding(.horizontal, 12).frame(height: 36).background(Camp.ink.opacity(0.8), in: .capsule).padding(6) }
            CampGoals(goals: state.goals)
        }
        .padding(18).frame(maxHeight: .infinity).background(Camp.plate, in: .rect(cornerRadius: 20))
    }

    private var help: some View {
        let offer = state.offer.bool
        return HStack(spacing: 14) {
            Text(offer ? "Prøv hjelp" : "Kjørehjelp").font(.camp(29, .heavy)).foregroundStyle(offer ? Camp.green : .white).frame(width: 190, alignment: .leading)
            ForEach(0..<3, id: \.self) { choice("help \($0)", state.help[$0].text, $0 == state.helpNow.int) }
        }
        .padding(.leading, 22).background(Camp.plate, in: .rect(cornerRadius: 18))
        .overlay { if offer { RoundedRectangle(cornerRadius: 18).strokeBorder(Camp.green, lineWidth: 5).padding(-7).campNudge(scale: 1.012, seconds: 0.8) } }
    }

    private func choice(_ key: String, _ label: String, _ on: Bool) -> some View {
        CampButton(key: key, main: on) { Text(label).font(.camp(31, .heavy)).minimumScaleFactor(0.7).frame(maxWidth: .infinity).frame(height: 76) }
    }

    /// Medspilleren: en stor «Bli med»-knapp, eller figuren (trykk for å bytte), trucken og et kryss når en er med.
    @ViewBuilder private func mate(_ mate: JSON) -> some View {
        if mate.on.bool {
            HStack(spacing: 18) {
                CampButton(key: "mateFigure", radius: 24) { CampFace(name: mate.face.text).frame(width: 104, height: 104) }
                CampRig(key: mate.rig.text).padding(8).frame(width: 280).background { CampSide(color: mate["color"].color) }.clipShape(.rect(cornerRadius: 16))
                Text(mate.name.text).font(.camp(38, .name)).minimumScaleFactor(0.6)
                Spacer(minLength: 0)
                CampButton(key: "mate") { CampIcon("xmark", size: 34).frame(width: 84, height: 84) }
            }
            .frame(height: 112)
        } else {
            CampButton(key: "mate", fill: Camp.plate, grow: 1.02) {
                HStack(spacing: 20) {
                    CampIcon("plus", size: 44)
                    VStack(alignment: .leading, spacing: -2) { Text("Bli med").font(.camp(36, .heavy)); Text(mate.device.text).font(.camp(25)).opacity(0.8) }
                }
                .frame(maxWidth: .infinity).frame(height: 104)
                .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(.white.opacity(0.4), style: StrokeStyle(lineWidth: 4, dash: [14, 10])) }
            }
        }
    }
}

struct CampGoals: View {
    let goals: JSON
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(goals.list.enumerated()), id: \.offset) { i, goal in
                let done = goal.done.bool
                if i > 0 { Rectangle().fill(.white.opacity(0.14)).frame(height: 2) }
                HStack(spacing: 16) {
                    HStack(spacing: 0) { ForEach(0..<goal.stars.int, id: \.self) { _ in CampStarView(size: 42, tint: done ? nil : Camp.sun.opacity(0.35)) } }.frame(width: 128, alignment: .leading)
                    Text(goal["text"].text).font(.camp(33)).foregroundStyle(done ? Camp.sun : .white).lineLimit(2).minimumScaleFactor(0.75)
                    Spacer(minLength: 0)
                    if done { CampIcon("checkmark", size: 32).foregroundStyle(Camp.green) }
                }
                .frame(minHeight: 84)
            }
        }
    }
}

/// Resultatet: stjernene lander én etter én, poengene telles opp, og streken går fram til neste stjerne når den var nær.
struct CampResult: View {
    let state: JSON

    var body: some View {
        VStack(spacing: 24) {
            CampHead(title: "").overlay { CampTitle(text: state.title.text, size: 76).campPop(from: 0.6) }
            HStack(spacing: 30) {
                hero
                VStack(spacing: 24) {
                    VStack(alignment: .leading, spacing: 12) {
                        if state.achieved.exists, !state.near.exists { achieved }
                        CampGoals(goals: state.goals)
                        if state.softer.exists { Text(state.softer.text).font(.camp(26)).foregroundStyle(Color(red: 0.62, green: 0.89, blue: 0.69)) }
                    }
                    .padding(.horizontal, 28).frame(maxWidth: .infinity, maxHeight: .infinity).background(Camp.plate, in: .rect(cornerRadius: 20))
                    CampEarned(state: state)
                }
                .frame(width: 800)
            }
            if state.near.exists { near(state.near) }
            HStack(spacing: 30) {
                ForEach(state.actions.list, id: \.key.text) { a in
                    if a.scene.exists { CampOnward(world: a, main: a.main.bool) } else { CampAction(key: a.key.text, label: a.label.text, icon: Self.icons[a.icon.text] ?? "arrow.right", main: a.main.bool) }
                }
            }
            .zIndex(1)
        }
        .padding(.horizontal, 80).padding(.vertical, 60)
    }

    private static let icons = ["chapter": "square.grid.2x2.fill", "retry": "arrow.clockwise", "next": "arrow.right", "prize": "gift.fill"]

    private var hero: some View {
        let boss = state.boss, k: CGFloat = boss.exists ? 0.62 : 1
        return VStack(spacing: 16) {
            HStack(alignment: .bottom, spacing: -10 * k) {
                ForEach(0..<3, id: \.self) { i in
                    CampBigStar(kind: state.stars[i].text, size: (i == 1 ? 310 : 244) * k, order: (0..<i).count { state.stars[$0].text == "new" }).padding(.bottom, i == 1 ? 40 * k : 0)
                }
            }
            if boss.exists {
                HStack(spacing: 28) {
                    CampRig(key: boss.rig.text, small: boss.small.text)
                    CampBubble(text: boss.says.text, tail: .leading).frame(width: 410).campPop(delay: 0.4, from: 0.6)
                }
            }
        }
        .padding(24).frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(RadialGradient(colors: [Color(red: 0.169, green: 0.227, blue: 0.388), Camp.card], center: UnitPoint(x: 0.5, y: 0.4), startRadius: 0, endRadius: 560), in: .rect(cornerRadius: 24))
    }

    private var achieved: some View {
        let (back, ink) = Camp.type(state.type.text)
        return HStack(spacing: 12) { CampTypeIcon(type: state.type.text, size: 38); Text(state.achieved.text).font(.camp(38, .name)) }
            .foregroundStyle(ink).padding(.horizontal, 22).frame(height: 58).background(back, in: .capsule)
    }

    private func near(_ near: JSON) -> some View {
        HStack(spacing: 32) {
            if state.achieved.exists { achieved }
            VStack(alignment: .leading, spacing: 0) {
                Text(near["text"].text).font(.camp(36, .name)).foregroundStyle(Camp.sun)
                if near.further.bool { Text("Ditt beste forsøk så langt!").font(.camp(26)).foregroundStyle(Camp.green) }
            }
            .fixedSize()
            CampNearBar(share: near.share.number, best: near.best.exists ? near.best.number : nil)
        }
        .padding(.horizontal, 28).frame(height: 116).background(Camp.plate, in: .rect(cornerRadius: 20))
    }
}

/// new: tatt nå og faller på plass. got: tatt nå, men også før. had: tatt en annen gang.
private struct CampBigStar: View {
    let kind: String, size: CGFloat, order: Int
    @State private var ring = false
    var body: some View {
        ZStack {
            CampStarView(on: false, size: size)
            if kind == "new" {
                Circle().stroke(Camp.sun, lineWidth: 8).padding(size * 0.08).scaleEffect(ring ? 1.5 : 0.6).opacity(ring ? 0 : 1)
                    .onAppear { withAnimation(.easeOut(duration: 0.6).delay(delay + 0.25)) { ring = true } }
                CampStarView(size: size).shadow(color: Camp.bronze, radius: 0, y: 7).campPop(delay: delay, from: 2.4, turn: -140, y: -160, bounce: 0.5)
            } else if !kind.isEmpty {
                CampStarView(size: size).shadow(color: Camp.bronze, radius: 0, y: 7).opacity(kind == "had" ? 0.35 : 1)
            }
        }
        .frame(width: size, height: size)
    }
    private var delay: Double { 0.25 + Double(order) * 0.28 }
}

private struct CampEarned: View {
    let state: JSON
    @State private var counted = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 28) { ForEach(Array(state.parts.list.enumerated()), id: \.offset) { _, p in Text("\(p.label.text) \(Text("+\(p.n.int)").foregroundStyle(Camp.sun))").font(.camp(26)).minimumScaleFactor(0.7) } }
            HStack(spacing: 14) {
                CampCoin(size: 48)
                Text("+\(counted ? state.points.int : 0)").font(.camp(62, .name)).foregroundStyle(Camp.sun).monospacedDigit().contentTransition(.numericText(value: counted ? state.points.number : 0))
                Text("poeng").font(.camp(32))
                Spacer(minLength: 0)
                if state.mate.exists {
                    HStack(spacing: 14) {
                        CampFace(name: state.mate.face.text).frame(width: 76, height: 76)
                        VStack(alignment: .leading, spacing: -4) { Text(state.mate.name.text).font(.camp(26)); Text("+\(state.mate.points.int)").font(.camp(38, .heavy)).foregroundStyle(Camp.sun) }
                    }
                    .padding(.horizontal, 16).padding(.vertical, 8).background(Color(red: 0.149, green: 0.188, blue: 0.3), in: .rect(cornerRadius: 18))
                }
            }
            Text("Du har \(state.total.int) poeng").font(.camp(26)).opacity(0.8)
        }
        .padding(.horizontal, 28).padding(.vertical, 18).frame(maxWidth: .infinity, alignment: .leading).background(Camp.plate, in: .rect(cornerRadius: 20))
        .onAppear { withAnimation(.easeOut(duration: 0.8).delay(0.3)) { counted = true } }
    }
}

/// Hvor langt man kom mot neste stjerne, og et merke der det beste forsøket før stoppet.
private struct CampNearBar: View {
    let share: Double, best: Double?
    @State private var reached = false
    var body: some View {
        GeometryReader { g in
            let w = g.size.width - 72, y = g.size.height / 2
            ZStack(alignment: .topLeading) {
                Capsule().fill(Color(red: 0.047, green: 0.063, blue: 0.125)).overlay { Capsule().strokeBorder(.white.opacity(0.2), lineWidth: 3) }.frame(width: w, height: 30).offset(y: y - 15)
                Capsule().fill(LinearGradient(colors: [Color(red: 1, green: 0.54, blue: 0.12), Camp.sun], startPoint: .leading, endPoint: .trailing)).frame(width: reached ? max(30, w * share) : 30, height: 30).offset(y: y - 15)
                if let best {
                    Rectangle().fill(.white).frame(width: 5, height: 56).offset(x: w * best - 3, y: y - 38)
                    if best >= 0.2 { Text("Beste").font(.camp(24)).fixedSize().frame(width: 100, alignment: .trailing).offset(x: w * best - 112, y: y - 49) }
                }
                CampStarView(size: 78).campNudge(scale: 1.12, seconds: 0.7).offset(x: w - 6, y: y - 39)
            }
        }
        .onAppear { withAnimation(.spring(duration: 0.9, bounce: 0.15).delay(0.3)) { reached = true } }
    }
}
