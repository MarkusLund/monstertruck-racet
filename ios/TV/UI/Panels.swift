import SwiftUI

/// Det som ligger øverst: introen i nedtellingen, resultatene, hjelpen, lydpanelet, meldinger, lasting og feil.
struct PanelsView: View {
    let store: Store
    var body: some View {
        ZStack {
            if store["intro"].exists { Intro(intro: store["intro"]).position(x: 960, y: 870).transition(.offset(x: -700).combined(with: .opacity)) }
            if store["results"].exists { Results(results: store["results"]).transition(.opacity) }
            if store["help"].exists { Help(help: store["help"]) }
            if store["sound"].exists { SoundPanel(sound: store["sound"]) }
            if store["toast"].exists {
                Text(store["toast"].text).font(.camp(30)).padding(.horizontal, 30).padding(.vertical, 12).background(Camp.ink.opacity(0.88), in: .capsule)
                    .frame(maxHeight: .infinity, alignment: .top).padding(.top, 60).transition(.opacity.combined(with: .offset(y: -14)))
            }
        }
        .frame(width: 1920, height: 1080).font(.camp(26)).foregroundStyle(.white)
        .animation(.easeOut(duration: 0.3), value: ["intro", "results", "toast"].map { store[$0].exists })
        // Utenfor animasjonen: trucken som gynger i det uendelige, holdt igjen uttoningen, så den ble stående halvt synlig.
        .overlay {
            if store["error"].exists { Failure(message: store["error"].text) } else if store["loading"].exists { Loading().transition(.identity) }
        }
        .foregroundStyle(.white)
    }
}

/// Navnet på banen eller bossen, og hintet om rakettstart, under tallene i nedtellingen.
private struct Intro: View {
    let intro: JSON
    var body: some View {
        VStack(spacing: 4) {
            Text(intro.name.text.uppercased()).font(.camp(80, .name)).foregroundStyle(Camp.sun)
            Text(intro.hint.text).font(.camp(32))
            if !intro.again.text.isEmpty { Text(intro.again.text).font(.camp(26)).opacity(0.8) }
        }
        .lineLimit(1).minimumScaleFactor(0.6).padding(.horizontal, 160).padding(.vertical, 14).frame(maxWidth: 1760)
        .background(LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: Camp.ink.opacity(0.85), location: 0.14), .init(color: Camp.ink.opacity(0.85), location: 0.86), .init(color: .clear, location: 1)], startPoint: .leading, endPoint: .trailing))
    }
}

private struct Results: View {
    let results: JSON
    private static let columns: [(String, CGFloat)] = [("Mynter", 150), ("Triks", 130), ("Vrak", 130), ("Stil", 150), ("Beste runde", 250)]
    var body: some View {
        let rows = results.rows.list
        ZStack {
            Color(hex: 0x080a10).opacity(0.72)
            VStack(spacing: 10) {
                Text(results.title.text).font(.camp(84, .name)).foregroundStyle(results["color"].color).shadow(color: Color(hex: 0x0a0c11), radius: 0, y: 6)
                if !results.record.text.isEmpty { Text(results.record.text).font(.camp(54, .name)).foregroundStyle(Camp.sun).outlined(2.5).campPop(delay: 0.3) }
                HStack(spacing: 50) { Text(results.time.text); Text(results.best.text).opacity(0.7) }.font(.camp(32)).monospacedDigit()
                HStack(spacing: 0) {
                    Spacer()
                    ForEach(Self.columns, id: \.0) { Text($0.0).frame(width: $0.1) }
                }
                .font(.camp(24)).opacity(0.7).padding(.trailing, 20).padding(.top, 12)
                ForEach(rows.indices, id: \.self) { i in line(rows[i], i).campPop(delay: Double(i) * 0.09, from: 1, x: -80, bounce: 0.1) }
                HStack(spacing: 14) { Text("Trykk"); Cap(results.keys.ok.text, size: 30); Text("for å kjøre igjen") }.font(.camp(38, .heavy)).campNudge(scale: 1.04, seconds: 0.7).padding(.top, 18)
                HStack(spacing: 12) { Cap(results.keys.back.text); Text("for å bytte bane, truck eller motstandere") }.font(.camp(26)).opacity(0.85)
            }
            .padding(.horizontal, 56).padding(.vertical, 28).frame(width: 1500)
            .background {
                RoundedRectangle(cornerRadius: 30).fill(LinearGradient(colors: [Color(hex: 0x20263a), Color(hex: 0x171b29)], startPoint: .top, endPoint: .bottom))
                    .strokeBorder(Color(hex: 0x0a0c11), lineWidth: 5).shadow(color: .black.opacity(0.5), radius: 40, y: 20)
            }
        }
        .lineLimit(1)
    }

    private func line(_ row: JSON, _ i: Int) -> some View {
        let color = row["color"].color
        return HStack(spacing: 0) {
            Text("\(i + 1).").font(.camp(48, .name)).foregroundStyle(color).frame(width: 110)
            Text(row.name.text).font(.camp(34, .heavy)).foregroundStyle(color)
            Spacer()
            ForEach(Array(["coins", "tricks", "wrecks", "style"].enumerated()), id: \.offset) { k, key in
                Text(row[key].text).foregroundStyle(key == "style" ? Camp.sun : .white).frame(width: Self.columns[k].1)
            }
            HStack(alignment: .firstTextBaseline, spacing: 10) { Text(row.best.text); if row.fast.bool { Text("raskest").font(.camp(24)) } }
                .foregroundStyle(row.fast.bool ? Camp.sun : .white).frame(width: Self.columns[4].1)
        }
        .font(.camp(34, .heavy)).monospacedDigit().padding(.trailing, 20).frame(height: 72)
        .background(Color(hex: i == 0 ? 0x262c44 : 0x131722)).overlay(alignment: .leading) { color.frame(width: 10) }.clipShape(.rect(cornerRadius: 14))
    }
}

private struct SoundPanel: View {
    let sound: JSON
    var body: some View {
        ZStack {
            Color(hex: 0x080a10).opacity(0.6)
            VStack(alignment: .leading, spacing: 26) {
                Text("Lyd").font(.camp(54, .name)).foregroundStyle(Camp.sun)
                level("music", "Musikk", sound.on.bool ? "\(sound.music.int) %" : "Av")
                level("fx", "Motorer og effekter", "\(sound.fx.int) %")
                HStack(spacing: 26) {
                    button("toggle", sound.on.bool ? "Musikk på" : "Musikk av")
                    button("done", "Ferdig", main: true)
                }
                .padding(.top, 8)
            }
            .padding(48).frame(width: 860).background(Camp.card, in: .rect(cornerRadius: 30)).overlay { RoundedRectangle(cornerRadius: 30).strokeBorder(Color(hex: 0x0a0c11), lineWidth: 5) }
        }
        .lineLimit(1)
    }

    private func level(_ id: String, _ title: String, _ value: String) -> some View {
        let on = sound.at.text == id
        return VStack(spacing: 14) {
            HStack { Text(title); Spacer(); Text(value).monospacedDigit() }.font(.camp(32, .heavy))
            HStack(spacing: 18) {
                CampIcon("minus", size: 26).opacity(on ? 1 : 0)
                Capsule().fill(.white.opacity(0.18)).overlay(alignment: .leading) { GeometryReader { g in Capsule().fill(Camp.sun).frame(width: max(22, g.size.width * sound[id].number / 100)) } }.frame(height: 22)
                CampIcon("plus", size: 26).opacity(on ? 1 : 0)
            }
            .frame(height: 30)
        }
        .padding(.horizontal, 24).padding(.vertical, 18).background(.white.opacity(on ? 0.1 : 0.04), in: .rect(cornerRadius: 16)).campMark(on, grow: 1.02)
        .animation(.easeOut(duration: 0.12), value: sound[id].int)
    }

    private func button(_ id: String, _ title: String, main: Bool = false) -> some View {
        Text(title).font(.camp(32, .heavy)).foregroundStyle(main ? Camp.ink : .white).frame(maxWidth: .infinity).frame(height: 76)
            .background(main ? Camp.sun : Camp.button, in: .rect(cornerRadius: 16)).campMark(sound.at.text == id, grow: 1.03)
    }
}

/// Slik spiller du: knappene på det som er i bruk og på fjernkontrollen, og de fem kjøretriksene. Radene kommer fra src/tv/keys.js.
private struct Help: View {
    let help: JSON

    var body: some View {
        ZStack {
            Color(hex: 0x121726)
            VStack(alignment: .leading, spacing: 18) {
                HStack {
                    Text("Slik spiller du").font(.camp(58, .name)).foregroundStyle(Camp.sun)
                    Spacer()
                    HStack(spacing: 12) { Text("Lukk"); Cap(help.keys.back.text) }.font(.camp(28))
                }
                (Text("Først i mål vinner. ") + Text("?").foregroundStyle(Camp.sun) + Text("-boksene gir power-ups, og tett bak en annen truck får du slipstream.")).font(.camp(28))
                HStack(alignment: .top, spacing: 50) {
                    table
                    VStack(alignment: .leading, spacing: 16) {
                        tip("gamecontroller.fill", "Flere spillere", "Koble til opptil fire kontrollere i Innstillinger på Apple TV. Hver av dem får sin egen rute.")
                        tip("iphone.gen3", "Telefonen som kontroller", phone)
                    }
                }
                Spacer(minLength: 0)
                HStack(alignment: .top, spacing: 16) { ForEach(Array(help.moves.list.enumerated()), id: \.offset) { i, move in card(i, move) } }.fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 80).padding(.vertical, 60)
        }
    }

    private var phone: String {
        let code = help.join.code.text
        guard !code.isEmpty else { return "Åpne spillet på en iPhone eller iPad på samme Wi-Fi. Da kan den bli med her." }
        return "Åpne spillet på en iPhone eller iPad på samme Wi-Fi. Velg «Spill sammen» og \(help.join.name.text), skriv \(code), og trykk «Bruk som kontroller»."
    }

    private var table: some View {
        VStack(spacing: 0) {
            line { Text("") } _: { Text(help.title.text) } _: { Text("Fjernkontroll") }.font(.camp(24)).opacity(0.75).frame(height: 34)
            ForEach(help.rows.list, id: \.name.text) { row in
                line { Text(row.name.text).font(.camp(28, .heavy)) } _: {
                    ForEach(row.caps.list, id: \.text) { Cap($0.text) }
                    Text(row["text"].text)
                } _: {
                    Cap(row.remote.text)
                    Text(row.note.text)
                }
                .frame(height: 45).overlay(alignment: .top) { Color.white.opacity(0.18).frame(height: 1) }
            }
        }
        .lineLimit(1).frame(width: 1110)
    }

    private func line(@ViewBuilder _ name: () -> some View, @ViewBuilder _ pad: () -> some View, @ViewBuilder _ remote: () -> some View) -> some View {
        HStack(spacing: 0) {
            name().frame(width: 330, alignment: .leading)
            HStack(spacing: 10) { pad() }.frame(width: 320, alignment: .leading)
            HStack(spacing: 10) { remote() }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func tip(_ icon: String, _ title: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 20) {
            CampIcon(icon, size: 40).foregroundStyle(Camp.sun).frame(width: 60)
            VStack(alignment: .leading, spacing: 4) { Text(title).font(.camp(30, .heavy)); Text(text).font(.camp(26)).opacity(0.85).fixedSize(horizontal: false, vertical: true) }
        }
        .padding(22).frame(maxWidth: .infinity, alignment: .leading).background(Color(hex: 0x1c2338), in: .rect(cornerRadius: 18))
    }

    private func card(_ i: Int, _ move: JSON) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Image("triks-\(i)").resizable().scaledToFit().frame(height: 84)
            Text(move.name.text.uppercased()).font(.camp(28, .name)).foregroundStyle(Camp.sun)
            move["text"].list.reduce(Text("")) { $0 + ($1[1].exists ? Text($1[0].text).foregroundStyle($1[1].color) : Text($1[0].text)) }.font(.camp(24)).opacity(0.9).fixedSize(horizontal: false, vertical: true)
        }
        .padding(18).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).background(Color(hex: 0x1c2338), in: .rect(cornerRadius: 18))
    }
}

private struct Loading: View {
    var body: some View {
        ZStack {
            Camp.ink
            VStack(spacing: 34) {
                (Text("MONSTERTRUCK").foregroundStyle(Camp.sun) + Text("-RACET")).font(.camp(110, .name)).shadow(color: .black, radius: 0, y: 8)
                Image("triks-3").resizable().scaledToFit().frame(height: 190).campNudge(scale: 1.03, turn: -4, y: -14, seconds: 0.35)
                Text("Bygger banen …").font(.camp(36, .heavy)).opacity(0.85)
            }
        }
    }
}

private struct Failure: View {
    let message: String
    var body: some View {
        ZStack {
            Camp.ink
            VStack(spacing: 26) {
                Text("Oi, her kjørte vi av veien").font(.camp(72, .name)).foregroundStyle(Camp.sun)
                Text("Lukk appen og åpne den igjen. Stjernene og rekordene dine er lagret.").font(.camp(34))
                Text(message).font(.system(size: 24, design: .monospaced)).opacity(0.6).lineLimit(5).frame(maxWidth: 1500)
            }
            .multilineTextAlignment(.center)
        }
    }
}
