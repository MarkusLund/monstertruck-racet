import SwiftUI

/// Hovedmenyen: trucken på startstreken, og under den de tre måtene å spille på. Innstillinger og hjelp er små og står nederst.
struct HomeView: View {
    let store: Store
    var body: some View {
        let home = store["home"], at = home.at.text
        ZStack {
            if home.exists {
                // Mørkt der det står noe, så trucken og himmelen er fri.
                LinearGradient(stops: [.init(color: .clear, location: 0.35), .init(color: Camp.night.opacity(0.92), location: 0.82)], startPoint: .top, endPoint: .bottom)
                LinearGradient(colors: [Camp.night.opacity(0.75), .clear], startPoint: .leading, endPoint: UnitPoint(x: 0.5, y: 0.5))
                VStack(alignment: .leading, spacing: 0) {
                    HStack(alignment: .top) { Title(); Spacer(); Hints(list: home.hints).padding(.top, 14) }
                    Spacer()
                    HStack(spacing: 32) {
                        Mode(name: "Raskt løp", text: "Velg truck og bane, og kjør", main: true, on: at == "race") { Image("type-race").resizable().scaledToFit().padding(26) }
                        Mode(name: "Kampanje", text: home.stars.exists ? "\(home.stars.got.text) av \(home.stars.of.text) stjerner" : "Åtte verdener, bosser og premier", star: home.stars.exists, on: at == "campaign") {
                            if home.figure.exists { Image(home.figure.text).resizable().scaledToFit() } else { CampIcon("trophy.fill", size: 70).foregroundStyle(Camp.sun) }
                        }
                        Mode(name: "Spill sammen", text: home.joined.exists && !home.joined.text.isEmpty ? home.joined.text : "Med venner i stua", on: at == "together") { CampIcon("person.2.fill", size: 66).foregroundStyle(Camp.sun) }
                    }
                    HStack(spacing: 24) {
                        Extra(icon: "slider.horizontal.3", name: "Innstillinger", on: at == "settings")
                        Extra(icon: "questionmark", name: "Slik spiller du", on: at == "help")
                    }
                    .padding(.top, 40)
                }
                .padding(.horizontal, 80).padding(.vertical, 60)
            }
        }
        .frame(width: 1920, height: 1080).font(.camp(28)).foregroundStyle(.white).lineLimit(1)
    }

    private struct Title: View {
        var body: some View {
            VStack(alignment: .leading, spacing: -26) {
                Text("MONSTERTRUCK").foregroundStyle(Camp.sun)
                Text("RACET")
            }
            .font(.camp(92, .name)).fixedSize().shadow(color: Camp.ink, radius: 0, y: 7)
        }
    }

    private struct Mode<Picture: View>: View {
        let name: String, text: String
        var main = false
        var star = false
        let on: Bool
        @ViewBuilder let picture: Picture
        var body: some View {
            HStack(spacing: 0) {
                picture.frame(width: 150, height: 190).background(main ? Camp.ink : Color(hex: 0x2a3454))
                VStack(alignment: .leading, spacing: 4) {
                    Text(name).font(.camp(46, .name)).minimumScaleFactor(0.7)
                    HStack(spacing: 8) { if star { CampStarView(size: 34) }; Text(text).font(.camp(26)).lineLimit(2).opacity(0.85) }
                }
                .foregroundStyle(main ? Camp.ink : .white).padding(.horizontal, 26).frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(height: 190).background(main ? Camp.sun : Camp.plate).clipShape(.rect(cornerRadius: 22)).lifted(on, radius: 22, grow: 1.06)
        }
    }

    private struct Extra: View {
        let icon: String, name: String, on: Bool
        var body: some View {
            HStack(spacing: 14) { CampIcon(icon, size: 26); Text(name).font(.camp(28, .heavy)) }
                .padding(.horizontal, 32).frame(height: 68).background(Camp.plate, in: .capsule).lifted(on, radius: 34)
        }
    }
}
