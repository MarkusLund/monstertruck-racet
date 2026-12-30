import SwiftUI

/// Løpet, på tre sider: trucken eller spillerne med banen, reglene og START, og sidene der banen og reglene velges.
struct MenuView: View {
    let store: Store
    var body: some View {
        let menu = store["menu"], page = menu.page.text
        ZStack {
            if menu.exists {
                shade(page)
                VStack(spacing: 0) {
                    PageHead(title: menu.title.text, hints: menu.hints)
                    Group {
                        switch page {
                        case "track": TrackPage(store: store, at: menu.at.text, state: menu.track)
                        case "rules": RulesPage(store: store, at: menu.at.text, state: menu.rules)
                        default: Hub(store: store, at: menu.at.text, state: menu.hub)
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .id(page).transition(.asymmetric(insertion: .opacity.combined(with: .offset(y: 24)), removal: .opacity))
                }
                .padding(.horizontal, 80).padding(.vertical, 60)
            }
        }
        .frame(width: 1920, height: 1080).font(.camp(28)).foregroundStyle(.white).lineLimit(1)
        .animation(.easeOut(duration: 0.22), value: page)
    }

    // I løpet er trucken fri, og på undersidene er den bare en bakgrunn.
    @ViewBuilder private func shade(_ page: String) -> some View {
        if page == "hub" {
            LinearGradient(stops: [.init(color: .clear, location: 0.42), .init(color: Camp.night.opacity(0.9), location: 0.85)], startPoint: .leading, endPoint: .trailing)
            LinearGradient(stops: [.init(color: Camp.night.opacity(0.8), location: 0), .init(color: .clear, location: 0.2), .init(color: .clear, location: 0.62), .init(color: Camp.night.opacity(0.85), location: 1)], startPoint: .top, endPoint: .bottom)
        } else { Camp.night.opacity(0.86) }
    }
}

// MARK: Løpet

private struct Hub: View {
    let store: Store, at: String, state: JSON
    var body: some View {
        let players = state.players.list
        HStack(alignment: .bottom, spacing: 60) {
            VStack(spacing: 26) {
                Spacer(minLength: 0)
                if players.count == 1 { solo(players[0]) } else { many(players) }
                tools
            }
            .frame(maxWidth: .infinity)
            VStack(spacing: 26) {
                if state.join.exists { join }
                track
                rules
                MainButton(title: state.ready.bool ? "START" : "Ingen er med ennå", ready: state.ready.bool, on: at == "start")
            }
            .frame(width: 600)
        }
        .padding(.top, 24)
    }

    /// Alene: navnet på trucken under den ekte trucken på startstreken.
    private func solo(_ player: JSON) -> some View {
        let on = at == "truck"
        return HStack(spacing: 34) {
            arrow("chevron.left", on)
            VStack(spacing: 0) {
                HStack(spacing: 14) {
                    Text(player.truck.text).font(.camp(66, .name))
                    if player.owner.exists { Text(player.owner.text).font(.camp(28)).opacity(0.8) }
                }
                Text(state.blurb.text).font(.camp(28)).opacity(0.9)
            }
            .frame(maxWidth: .infinity)
            arrow("chevron.right", on)
        }
        .padding(.horizontal, 24).frame(width: 860, height: 140)
        .background(Camp.plate, in: .rect(cornerRadius: 24)).lifted(on, radius: 24)
    }
    private func arrow(_ name: String, _ on: Bool) -> some View {
        CampIcon(name, size: 40).foregroundStyle(on ? Camp.ink : .white).frame(width: 70, height: 84).background(on ? Camp.sun : .white.opacity(0.12), in: .rect(cornerRadius: 16))
    }

    /// Flere: et kort til hver. De bytter truck hver for seg, og derfor er markøren på alle kortene.
    private func many(_ players: [JSON]) -> some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 26), count: 2), spacing: 26) {
            ForEach(players, id: \.id.text) { PlayerCard(store: store, player: $0, arrows: at == "truck").frame(height: 225).lifted(at == "truck", radius: 18, grow: 1.02) }
        }
    }

    @ViewBuilder private var tools: some View {
        if !state.tools.list.isEmpty {
            HStack(spacing: 20) {
                ForEach(state.tools.list, id: \.id.text) { tool in
                    HStack(spacing: 12) { Text(tool["text"].text).font(.camp(26, .heavy)); Cap(tool.key.text) }
                        .padding(.horizontal, 28).frame(height: 64).background(Camp.plate, in: .capsule).lifted(at == "tools" && state.tool.text == tool.id.text, radius: 32)
                }
            }
        }
    }

    private var join: some View {
        HStack(spacing: 18) {
            CampIcon("iphone.gen3", size: 38).foregroundStyle(Camp.sun)
            Text(state.join.peers.int > 0 ? "\(state.join.peers.int) med telefon" : "Kode til telefoner").font(.camp(28, .heavy)).minimumScaleFactor(0.7)
            Spacer(minLength: 0)
            Text(state.join.code.text).font(.system(size: 44, weight: .heavy, design: .monospaced)).foregroundStyle(Camp.sun).fixedSize()
        }
        .padding(.horizontal, 26).frame(height: 84).background(Camp.plate, in: .rect(cornerRadius: 20))
    }

    private var track: some View {
        let track = state.track
        return VStack(spacing: 0) {
            Group { if track.inner.exists { TrackMap(store: store, state: track) } else { Scene(biome: track.biome.text, mark: 150) } }
                .frame(maxWidth: .infinity, maxHeight: .infinity).clipped()
            field(track.name.text, track.info.text).padding(.horizontal, 28).frame(height: 116)
        }
        .frame(maxHeight: 460).background(Camp.plate).clipShape(.rect(cornerRadius: 20)).lifted(at == "track", radius: 20)
    }

    private var rules: some View {
        HStack(spacing: 10) {
            field(state.rules.name.text, state.rules.info.text)
            ForEach(state.bots.list, id: \.id.text) { bot in
                Drawn(store: store, key: bot.rig.text).frame(width: 74, height: 54).background(bot["color"].color.opacity(0.75), in: .rect(cornerRadius: 10))
            }
        }
        .padding(.horizontal, 28).frame(height: 124).background(Camp.plate, in: .rect(cornerRadius: 20)).lifted(at == "rules", radius: 20)
    }

    private func field(_ name: String, _ info: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(name).font(.camp(38, .name)).minimumScaleFactor(0.6)
            Text(info).font(.camp(26)).opacity(0.8).minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// En spiller: trucken, navnet på den, og hva spilleren styrer med.
struct PlayerCard: View {
    let store: Store, player: JSON, arrows: Bool
    var body: some View {
        let color = player["color"].color
        VStack(spacing: 0) {
            Drawn(store: store, key: player.rig.text).padding(6).frame(maxWidth: .infinity, maxHeight: .infinity).shadow(color: .black.opacity(0.4), radius: 5, y: 5)
                .background { LinearGradient(colors: [color.opacity(0.9), color.opacity(0.55)], startPoint: .top, endPoint: .bottom).background(Camp.ink) }
                .overlay { if arrows { HStack { arrow("chevron.left"); Spacer(); arrow("chevron.right") }.padding(.horizontal, 12) } }
            HStack(spacing: 10) {
                Text(player.name.text).font(.camp(26, .heavy)).foregroundStyle(color).layoutPriority(1)
                Text(player.truck.text).font(.camp(28, .name)).layoutPriority(1)
                Spacer(minLength: 0)
                if arrows { Text(player.device.text).font(.camp(24)).opacity(0.75).minimumScaleFactor(0.7) }
            }
            .lineLimit(1).minimumScaleFactor(0.7).padding(.horizontal, 18).frame(height: 58).background(Camp.card)
        }
        .clipShape(.rect(cornerRadius: 18))
    }
    private func arrow(_ name: String) -> some View { CampIcon(name, size: 32).foregroundStyle(Camp.ink).frame(width: 50, height: 66).background(Camp.sun, in: .rect(cornerRadius: 12)) }
}

// MARK: Velg bane

private struct TrackPage: View {
    let store: Store, at: String, state: JSON
    var body: some View {
        VStack(spacing: 56) {
            HStack(spacing: 18) {
                ForEach(state.biome.tiles.list, id: \.name.text) { tile in
                    let i = state.biome.tiles.list.firstIndex { $0.name.text == tile.name.text }, chosen = i == state.biome.at.int
                    VStack(spacing: 16) {
                        Scene(biome: tile.id.text).frame(height: 140).clipShape(.rect(cornerRadius: 16)).chosen(chosen, on: at == "biome", radius: 16)
                        Text(tile.name.text).font(.camp(25, .heavy)).minimumScaleFactor(0.7).foregroundStyle(chosen ? Camp.sun : .white).zIndex(2) // over skyggen fra kortet
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            HStack(alignment: .top, spacing: 26) {
                card(0, name: "Overraskelse", info: "Ny bane hver gang", record: "") { Scene(biome: "", mark: 150) }
                ForEach(state.cards.list.indices, id: \.self) { i in
                    let track = state.cards[i]
                    card(i + 1, name: track.name.text, info: track.info.text, record: track.record.text) { TrackMap(store: store, state: track) }
                }
                VStack(spacing: 8) { CampIcon("chevron.right", size: 44); Text("Nye").font(.camp(26, .heavy)) }.opacity(at == "track" ? 1 : 0.5).frame(width: 70, height: 310)
            }
        }
    }

    private func card(_ i: Int, name: String, info: String, record: String, @ViewBuilder picture: () -> some View) -> some View {
        let chosen = i == state.at.int
        return VStack(alignment: .leading, spacing: 2) {
            picture().frame(height: 310).clipShape(.rect(cornerRadius: 18)).chosen(chosen, on: at == "track", radius: 18).padding(.bottom, 18)
            Group {
                Text(name).font(.camp(32, .name)).minimumScaleFactor(0.6).foregroundStyle(chosen ? Camp.sun : .white)
                Text(info).font(.camp(25)).minimumScaleFactor(0.7)
                Text(record).font(.camp(25)).opacity(0.7)
            }
            .zIndex(2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private extension View {
    /// Det valgte har gul ring, og løftes med markøren når raden er i bruk.
    func chosen(_ chosen: Bool, on: Bool, radius: CGFloat) -> some View {
        overlay { if chosen { RoundedRectangle(cornerRadius: radius).strokeBorder(Camp.sun, lineWidth: 6) } }.lifted(chosen && on, radius: radius, grow: 1.07)
    }
}

// MARK: Regler

private struct RulesPage: View {
    let store: Store, at: String, state: JSON
    var body: some View {
        VStack(spacing: 28) {
            choice("Runder", "laps")
            choice("Motstandere", "ai")
            choice("Vanskelighet", "lvl")
            HStack(spacing: 24) {
                ForEach(state.bots.list, id: \.id.text) { PlayerCard(store: store, player: $0, arrows: false).frame(width: 330) }
                if state.bots.list.isEmpty { Text("Ingen motstandere. Da er det bare dere og klokka.").font(.camp(30)).opacity(0.75) }
            }
            .frame(height: 190).padding(.top, 14)
        }
        .frame(width: 1480)
    }

    private func choice(_ title: String, _ id: String) -> some View {
        let on = at == id, choice = state[id], options = choice.options.list
        return HStack(spacing: 24) {
            Text(title).font(.camp(42, .name)).frame(width: 330, alignment: .leading)
            HStack(spacing: 18) {
                ForEach(options.indices, id: \.self) { i in
                    let chosen = i == choice.at.int, shut = choice.max.exists && i > choice.max.int
                    Text(options[i].text).font(.camp(42, .heavy)).foregroundStyle(chosen ? Camp.ink : .white).frame(maxWidth: .infinity).frame(height: 104)
                        .background(chosen ? Camp.sun : Color(hex: 0x2b3042), in: .rect(cornerRadius: 16)).opacity(shut ? 0.3 : 1).lifted(chosen && on, radius: 16)
                }
            }
            .opacity(choice.dim.bool ? 0.4 : 1)
        }
        .padding(.leading, 40).padding(.trailing, 24).frame(height: 152).background(on ? Color(hex: 0x232b47) : Camp.plate, in: .rect(cornerRadius: 22))
    }
}
