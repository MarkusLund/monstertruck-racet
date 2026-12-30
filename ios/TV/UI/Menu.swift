import SwiftUI

/// Oppsettskjermen: spillerne øverst, så miljø, bane og innstillinger, og start nede til høyre. Startstreken ligger bak.
struct MenuView: View {
    let store: Store
    var body: some View {
        let menu = store["menu"]
        ZStack {
            if menu.exists {
                LinearGradient(colors: [Camp.night.opacity(0.86), Camp.night.opacity(0.5), Camp.night.opacity(0.9)], startPoint: .top, endPoint: .bottom)
                VStack(spacing: 14) {
                    Header(menu: menu)
                    HStack(spacing: 14) { ForEach(0..<5, id: \.self) { i in Slot(store: store, slot: menu.slots[i], on: menu.row.text == "truck", keys: menu.keys) } }.frame(height: 246)
                    Biomes(menu: menu)
                    Tracks(store: store, menu: menu)
                    HStack(alignment: .bottom, spacing: 30) {
                        VStack(spacing: 10) {
                            Choice(title: "Runder", id: "laps", menu: menu)
                            Choice(title: "Boter", id: "ai", menu: menu)
                            Choice(title: "Vanskelighet", id: "lvl", menu: menu)
                        }
                        VStack(spacing: 14) { Join(join: menu.join); Start(menu: menu) }.frame(width: 620)
                    }
                }
                .padding(.horizontal, 80).padding(.vertical, 60)
            }
        }
        .frame(width: 1920, height: 1080).font(.camp(26)).foregroundStyle(.white).lineLimit(1)
    }
}

private struct Header: View {
    let menu: JSON
    var body: some View {
        HStack(spacing: 16) {
            (Text("MONSTERTRUCK").foregroundStyle(Camp.sun) + Text("-RACET")).font(.camp(54, .name)).fixedSize().shadow(color: Camp.ink, radius: 0, y: 5)
            Spacer(minLength: 20)
            ForEach(menu.tools.list, id: \.id.text) { tool in
                let main = tool.id.text == "campaign"
                HStack(spacing: 10) { Text(tool["text"].text).font(.camp(28, main ? .name : .bold)); Cap(tool.key.text) }
                    .foregroundStyle(main ? Camp.sun : .white).padding(.horizontal, 22).frame(height: 56)
                    .background(Camp.plate, in: .rect(cornerRadius: 14))
                    .overlay { if main { RoundedRectangle(cornerRadius: 14).strokeBorder(Camp.sun, lineWidth: 3) } }
                    .campMark(menu.row.text == "tools" && menu.tool.text == tool.id.text, radius: 14, grow: 1.05)
            }
        }
        .frame(height: 66)
    }
}

private struct Slot: View {
    let store: Store, slot: JSON, on: Bool, keys: JSON
    var body: some View {
        if slot.exists { player } else {
            VStack(spacing: 4) { Text("Ledig plass").font(.camp(30, .heavy)); Text("Koble til en kontroller").font(.camp(24)) }
                .opacity(0.6).frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Camp.plate.opacity(0.55), in: .rect(cornerRadius: 14))
                .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(.white.opacity(0.25), style: StrokeStyle(lineWidth: 3, dash: [12, 10])) }
        }
    }

    private var player: some View {
        let color = slot["color"].color, mark = on && slot.driver.bool
        return VStack(alignment: .leading, spacing: 0) {
            Drawn(store: store, key: slot.rig.text).padding(.top, 2).frame(maxWidth: .infinity).frame(height: 148).shadow(color: .black.opacity(0.4), radius: 5, y: 5)
                .background { LinearGradient(colors: [color.opacity(0.85), color.opacity(0.5)], startPoint: .top, endPoint: .bottom).background(Camp.ink) }
                .overlay { if mark { HStack { arrow("chevron.left"); Spacer(); arrow("chevron.right") }.padding(.horizontal, 8) } }
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 8) {
                    Text(slot.truck.text).font(.camp(32, .name))
                    if slot.owner.exists { Text(slot.owner.text).font(.camp(24)).opacity(0.75) }
                    Spacer(minLength: 0)
                    if slot.turns.bool, !slot.bot.bool { Cap(keys.truck.text, size: 22) }
                }
                HStack(spacing: 8) {
                    Text(slot.name.text).font(.camp(26, .heavy)).foregroundStyle(color).layoutPriority(1)
                    Text(slot.device.text).font(.camp(24)).opacity(0.75).minimumScaleFactor(0.8)
                }
            }
            .padding(.horizontal, 16).frame(maxHeight: .infinity)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity).background(Camp.plate).clipShape(.rect(cornerRadius: 14))
        .campMark(mark, radius: 14, grow: 1.02)
    }
    private func arrow(_ name: String) -> some View { CampIcon(name, size: 34).foregroundStyle(Camp.ink).frame(width: 46, height: 60).background(.white, in: .rect(cornerRadius: 10)) }
}

/// En rad med valg. Raden markøren står på er lysere og har den gule kanten fra nettutgaven, og det valgte har den hvite ringen.
private struct Row<Content: View>: View {
    let on: Bool, height: CGFloat
    @ViewBuilder let content: Content
    var body: some View {
        HStack(spacing: 20) { content }.padding(.leading, 28).padding(.trailing, 20).frame(maxWidth: .infinity).frame(height: height)
            .background { UnevenRoundedRectangle(bottomTrailingRadius: 14, topTrailingRadius: 14).fill(on ? Color(hex: 0x2a3454) : Camp.plate) }
            .overlay(alignment: .leading) { if on { Camp.sun.frame(width: 9) } }
    }
}

private struct Biomes: View {
    let menu: JSON
    static let looks: [String: (UInt32, UInt32)] = [
        "fjord": (0x8cc4ee, 0x3f8a4c), "orken": (0xf6cf94, 0xc8762f), "sno": (0x7ea6cf, 0xf3f8fc), "strand": (0x45bfd8, 0xf0d79a),
        "vulkan": (0x43181a, 0xea5a1e), "host": (0xecc08a, 0xad4d18), "mane": (0x080a18, 0xa3a5b2), "by": (0x2b1b66, 0xff4fa3),
    ]
    var body: some View {
        let on = menu.row.text == "biome", tiles = menu.biome.tiles.list
        Row(on: on, height: 94) {
            VStack(alignment: .leading, spacing: -2) {
                Text("Miljø").font(.camp(24)).opacity(0.75)
                Text(menu.biome.name.text).font(.camp(34, .name)).foregroundStyle(Camp.sun)
            }
            .frame(width: 300, alignment: .leading)
            HStack(spacing: 14) {
                ForEach(tiles.indices, id: \.self) { i in
                    let chosen = i == menu.biome.at.int
                    Group {
                        if let look = Self.looks[tiles[i].text] {
                            Canvas { g, size in
                                g.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Color(hex: look.0)))
                                g.fill(Path { p in p.addLines([CGPoint(x: 0, y: size.height * 0.62), CGPoint(x: size.width, y: size.height * 0.46), CGPoint(x: size.width, y: size.height), CGPoint(x: 0, y: size.height)]) }, with: .color(Color(hex: look.1)))
                            }
                        } else { Color(hex: 0x3a4670).overlay { Text("?").font(.camp(42, .heavy)).foregroundStyle(Camp.sun) } }
                    }
                    .clipShape(.rect(cornerRadius: 10)).chosen(chosen, on: on, radius: 10)
                }
            }
            .frame(height: 62)
        }
    }
}

private extension View {
    /// Det valgte har gul ring, og den hvite markøren i tillegg når raden er i bruk.
    @ViewBuilder func chosen(_ chosen: Bool, on: Bool, radius: CGFloat) -> some View {
        overlay { if chosen { RoundedRectangle(cornerRadius: radius).strokeBorder(Camp.sun, lineWidth: 5) } }.campMark(chosen && on, radius: radius, grow: 1.04)
    }
}

private struct Tracks: View {
    let store: Store, menu: JSON
    var body: some View {
        let on = menu.row.text == "track", track = menu.track, cards = track.cards.list
        Row(on: on, height: 244) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Bane").font(.camp(24)).opacity(0.75)
                Text(track.name.text).font(.camp(34, .name)).foregroundStyle(Camp.sun).minimumScaleFactor(0.7)
                Text(track.info.text).font(.camp(24)).minimumScaleFactor(0.8)
                Text(track.record.text).font(.camp(24)).opacity(0.75)
            }
            .frame(width: 300, alignment: .leading)
            HStack(spacing: 14) {
                card(0) { RadialGradient(colors: [Color(hex: 0x3a4670), Color(hex: 0x1c2238)], center: .center, startRadius: 0, endRadius: 150).overlay { Text("?").font(.camp(110, .heavy)).foregroundStyle(Camp.sun) } } text: { Text("Overraskelse") }
                ForEach(cards.indices, id: \.self) { i in
                    card(i + 1) { TrackMap(store: store, state: cards[i]) } text: { Text(cards[i].name.text) }
                }
                VStack(spacing: 6) { CampIcon("chevron.right", size: 40); Text("Nye").font(.camp(24)); Cap(menu.keys.deal.text) }.opacity(on ? 1 : 0.6).frame(width: 64)
            }
        }
    }

    private func card(_ i: Int, @ViewBuilder picture: () -> some View, @ViewBuilder text: () -> some View) -> some View {
        let chosen = i == menu.track.at.int
        return VStack(spacing: 14) {
            picture().clipShape(.rect(cornerRadius: 12)).chosen(chosen, on: menu.row.text == "track", radius: 12)
            text().font(.camp(24, .name)).minimumScaleFactor(0.7).foregroundStyle(chosen ? Camp.sun : .white).frame(height: 32)
        }
        .padding(.top, 18).padding(.bottom, 6).frame(maxWidth: .infinity)
    }
}

private struct Choice: View {
    let title: String, id: String, menu: JSON
    var body: some View {
        let on = menu.row.text == id, choice = menu[id], options = choice.options.list
        Row(on: on, height: 66) {
            Text(title).font(.camp(28, .heavy)).frame(width: 220, alignment: .leading)
            HStack(spacing: 12) {
                ForEach(options.indices, id: \.self) { i in
                    let chosen = i == choice.at.int, shut = choice.max.exists && i > choice.max.int
                    Text(options[i].text).font(.camp(28, .heavy)).foregroundStyle(chosen ? Camp.ink : .white).frame(maxWidth: .infinity).frame(height: 46)
                        .background(chosen ? Camp.sun : .white.opacity(0.1), in: .rect(cornerRadius: 10)).opacity(shut ? 0.28 : 1)
                        .campMark(chosen && on, radius: 10, grow: 1.02)
                }
            }
            .opacity(choice.dim.bool ? 0.4 : 1)
        }
    }
}

private struct Join: View {
    let join: JSON
    var body: some View {
        let code = join.code.text, peers = join.peers.int
        HStack(spacing: 18) {
            CampIcon("iphone.gen3", size: 44).foregroundStyle(Camp.sun)
            VStack(alignment: .leading, spacing: 0) {
                Text("Bli med fra iPhone").font(.camp(28, .heavy))
                Text(peers > 0 ? "\(peers) er koblet til" : "Åpne spillet der, og skriv koden").font(.camp(24)).opacity(0.8).minimumScaleFactor(0.8)
            }
            Spacer(minLength: 0)
            if !code.isEmpty { Text(code).font(.system(size: 42, weight: .heavy, design: .monospaced)).foregroundStyle(Camp.sun).fixedSize() }
        }
        .padding(.horizontal, 20).frame(height: 92).background(Camp.plate, in: .rect(cornerRadius: 14))
    }
}

private struct Start: View {
    let menu: JSON
    var body: some View {
        let ready = menu.ready.bool
        HStack(spacing: 18) {
            Text(ready ? "START" : "Ingen er med ennå").font(.camp(ready ? 58 : 36, .name))
            if ready { Cap(menu.keys.ok.text, size: 30, dark: true) }
        }
        .foregroundStyle(ready ? Camp.ink : .white).frame(maxWidth: .infinity).padding(.leading, 60).frame(height: 104)
        .background(ready ? Camp.sun : Camp.button)
        .overlay(alignment: .leading) { Flag().frame(width: 72) } // målflagget i kanten
        .clipShape(.rect(cornerRadius: 14))
    }

    private struct Flag: View {
        var body: some View {
            Canvas { g, size in
                for y in 0..<6 { for x in 0..<4 {
                    g.fill(Path(CGRect(x: x * 18, y: y * 18, width: 18, height: 18)), with: .color((x + y) % 2 == 0 ? Camp.ink : .white))
                } }
            }
        }
    }
}
