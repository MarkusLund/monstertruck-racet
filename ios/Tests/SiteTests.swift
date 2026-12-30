import Foundation
import Network
import Testing
import UIKit
@testable import Monstertruck

struct SiteTests {
    let root = URL(filePath: "/app/www")

    private func path(_ address: String) -> String? { URL(string: address).flatMap { Site.file(for: $0, in: root) }?.path }

    @Test func finnerFilene() {
        #expect(path("monstertruck://app/") == "/app/www/index.html")
        #expect(path("monstertruck://app") == "/app/www/index.html")
        #expect(path("monstertruck://app/?role=client&join=a/../b") == "/app/www/index.html")
        #expect(path("monstertruck://app/assets/main-1.js") == "/app/www/assets/main-1.js")
        #expect(path("monstertruck://app/assets/bl%C3%A5%20bil.png") == "/app/www/assets/blå bil.png")
    }

    @Test(arguments: ["monstertruck://app/../Info.plist", "monstertruck://app/%2e%2e/Info.plist", "monstertruck://app/assets/..%2f..%2fInfo.plist",
                      "monstertruck://app/../www2/a.js", "monstertruck://annen/index.html", "https://app/index.html"])
    func avviserAltUtenfor(_ address: String) {
        let file = path(address)
        #expect(file == nil || file!.hasPrefix("/app/www/"))
        if address.contains("..%2f") || address.contains("annen") || address.contains("https") { #expect(file == nil) }
    }

    @Test func typer() {
        #expect(Site.mime("js") == "text/javascript; charset=utf-8")
        #expect(Site.mime("HTML").hasPrefix("text/html"))
        #expect(Site.mime("css").hasPrefix("text/css"))
        #expect(Site.mime("ukjent") == "application/octet-stream")
    }
}

struct TiltTests {
    /// Tyngdekraften når enheten er dreid `turn` grader med klokka og lent `lean` grader bakover fra loddrett,
    /// med toppen av enheten mot venstre (landscapeRight) eller høyre (landscapeLeft).
    private func gravity(turn: Double, lean: Double, topLeft: Bool) -> (x: Double, y: Double, z: Double) {
        let t = turn * .pi / 180, l = lean * .pi / 180
        let right = sin(t) * cos(l), down = cos(t) * cos(l)
        return topLeft ? (-down, -right, -sin(l)) : (down, right, -sin(l))
    }

    @Test(arguments: [true, false], [-40.0, 0, 25])
    func rattvinkelBeggeVeier(topLeft: Bool, turn: Double) {
        let g = gravity(turn: turn, lean: 0, topLeft: topLeft)
        #expect(abs(Tilt.angle(x: g.x, y: g.y, z: g.z, topLeft ? .landscapeRight : .landscapeLeft) - turn) < 0.001)
    }

    @Test func rettFramUansettHvorFlattDenHoldes() {
        for lean in stride(from: 0.0, through: 90, by: 15) {
            let g = gravity(turn: 0, lean: lean, topLeft: true)
            #expect(abs(Tilt.angle(x: g.x, y: g.y, z: g.z, .landscapeRight)) < 0.001)
        }
    }

    @Test func liggendeFlattGirVinkelenDenVippes() {
        // Skjermen rett opp, høyre kant (sett i bildet) 20 grader ned.
        #expect(abs(Tilt.angle(x: 0, y: -sin(20 * .pi / 180), z: -cos(20 * .pi / 180), .landscapeRight) - 20) < 0.001)
    }

    @Test func ståendeNettbrett() {
        #expect(Tilt.angle(x: 0.5, y: -0.866, z: 0, .portrait) > 29)
        #expect(Tilt.angle(x: -0.5, y: 0.866, z: 0, .portraitUpsideDown) > 29)
    }
}

struct TroubleTests {
    @Test func skillerAvslagFraAndreFeil() {
        #expect(Trouble.name(.dns(DNSServiceErrorType(kDNSServiceErr_PolicyDenied))) == "denied")
        #expect(Trouble.name(.dns(DNSServiceErrorType(kDNSServiceErr_NoAuth))) == "network")
        #expect(Trouble.name(.posix(.ENETDOWN)) == "network")
    }
}
