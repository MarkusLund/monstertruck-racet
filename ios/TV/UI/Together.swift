import SwiftUI

/// Spill sammen: koden til telefonene, hvordan kontrollerne kobles til, og de fem plassene.
struct TogetherView: View {
    let store: Store
    var body: some View {
        let state = store["together"]
        ZStack {
            if state.exists {
                Camp.night.opacity(0.88)
                VStack(spacing: 26) {
                    PageHead(title: "Spill sammen", hints: state.hints)
                    HStack(spacing: 32) { phones(state); pads(state) }.frame(height: 470)
                    HStack(spacing: 20) { ForEach(0..<5, id: \.self) { Seat(store: store, player: state.players[$0]) } }.frame(height: 190)
                    HStack { Spacer(); MainButton(title: "Velg bane", ready: true, on: true, height: 116).frame(width: 600) }
                }
                .padding(.horizontal, 80).padding(.vertical, 60)
            }
        }
        .frame(width: 1920, height: 1080).font(.camp(30)).foregroundStyle(.white)
    }

    private func phones(_ state: JSON) -> some View {
        panel("iphone.gen3", "Med iPhone eller iPad", width: 1000) {
            if !state.problem.text.isEmpty { Text(state.problem.text) } else {
                Text("Åpne Monstertruck-racet på samme Wi-Fi. Velg «Spill sammen», «Bli med» og **\(state.name.text)**, og skriv koden:").fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 14) {
                    ForEach(Array(state.code.text.enumerated()), id: \.offset) { _, letter in
                        Text(String(letter)).font(.system(size: 84, weight: .heavy, design: .monospaced)).foregroundStyle(Camp.sun)
                            .frame(width: 104, height: 126).background(Camp.ink, in: .rect(cornerRadius: 16))
                    }
                    if state.code.text.isEmpty { Text("Åpner spillet …").opacity(0.7) }
                }
                .frame(height: 126)
                Text("Telefonen kan være kontroller, eller ha sin egen skjerm.").opacity(0.75)
            }
        }
    }

    private func pads(_ state: JSON) -> some View {
        let names = state.pads.list
        return panel("gamecontroller.fill", "Med kontroller", width: nil) {
            Text("Koble til opptil fire i Innstillinger på Apple TV, under Fjernkontroller og enheter.").fixedSize(horizontal: false, vertical: true)
            if names.isEmpty { Text("Ingen er koblet til nå.").opacity(0.75) } else {
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(names.indices, id: \.self) { i in
                        HStack(spacing: 14) { CampIcon("checkmark.circle.fill", size: 30).foregroundStyle(Camp.green); Text(names[i].text).font(.camp(30, .heavy)) }
                    }
                }
            }
        }
    }

    private func panel(_ icon: String, _ title: String, width: CGFloat?, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack(spacing: 20) { CampIcon(icon, size: 48).foregroundStyle(Camp.sun); Text(title).font(.camp(44, .name)) }
            content()
            Spacer(minLength: 0)
        }
        .padding(34).frame(width: width, alignment: .leading).frame(maxWidth: width == nil ? .infinity : nil, maxHeight: .infinity, alignment: .topLeading)
        .background(Camp.card, in: .rect(cornerRadius: 24))
    }

    private struct Seat: View {
        let store: Store, player: JSON
        var body: some View {
            if player.exists {
                PlayerCard(store: store, player: player, arrows: false)
            } else {
                Text("Ledig plass").font(.camp(28, .heavy)).opacity(0.5).frame(maxWidth: .infinity, maxHeight: .infinity)
                    .overlay { RoundedRectangle(cornerRadius: 18).strokeBorder(.white.opacity(0.22), style: StrokeStyle(lineWidth: 3, dash: [12, 10])) }
            }
        }
    }
}
