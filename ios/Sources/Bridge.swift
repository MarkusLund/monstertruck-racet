import UIKit
import WebKit

/// Broen til spillet. JS sender { c: kommando, … }, og vi kaller window.__native(type, …verdier).
/// Kontrakten står i docs/ios/flerspiller.md og docs/ios/struktur.md.
final class Bridge: NSObject, WKScriptMessageHandler {
    private weak var webView: WKWebView?
    private lazy var host = Host(emit: { [weak self] in self?.emit($0, $1) })
    private lazy var client = Client(emit: { [weak self] in self?.emit($0, $1) })
    private lazy var pads = Pads { [weak self] in self?.emit("pads", [$0]) }
    private let finder = Finder()
    private let tilt = Tilt()
    private let haptics = Haptics()
    private let saved = SaveCopy(defaults: .standard)
    private var browsing: [String: Any]? // siste `browse`, så letingen kan fortsette når appen kommer fram igjen
    private var p2p = false // valgt i `browse`, og gjelder også for `join` etter at siden er lastet på nytt

    private(set) var racing = false { didSet { if racing != oldValue { onLayout?() } } }
    private(set) var tilting = false { didSet { if tilting != oldValue { onLayout?() } } }
    var onLayout: (() -> Void)?

    func attach(_ webView: WKWebView) {
        self.webView = webView
        updateScripts()
        _ = ProcessInfo.processInfo.thermalState // må leses før varselet begynner å komme
        for name in [ProcessInfo.thermalStateDidChangeNotification, .NSProcessInfoPowerStateDidChange] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    self?.updateScripts()
                    self?.emit("device", [Device.info])
                }
            }
        }
    }

    /// window.__device og window.__saved finnes før noe av spillet kjører.
    private func updateScripts() {
        guard let scripts = webView?.configuration.userContentController, let json = try? JSONSerialization.data(withJSONObject: Device.info) else { return }
        scripts.removeAllUserScripts()
        scripts.addUserScript(WKUserScript(source: "window.__device = \(String(decoding: json, as: UTF8.self))", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if let source = saved.text.flatMap(SaveCopy.script) { scripts.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        #if DEBUG
        if let script = Debug.script { scripts.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true)) }
        #endif
    }

    // MARK: Til spillet

    /// Verdiene går som argumenter, aldri som tekst i skriptet: de kan komme fra en annen enhet.
    private func emit(_ type: String, _ values: [Any]) {
        webView?.callAsyncJavaScript("window.__native?.(type, ...values)", arguments: ["type": type, "values": values], in: nil, in: .page)
    }

    // MARK: Fra spillet

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, origin.protocol == Site.scheme, origin.host == Site.host,
              let m = message.body as? [String: Any], let command = m["c"] as? String else { return }
        let on = m["on"] as? Bool ?? false
        let version = m["v"].map { "\($0)" } ?? ""
        let number = { (key: String) in (m[key] as? NSNumber)?.floatValue ?? 0 }

        switch command {
        case "ready": reset()
        case "save": if let text = m["text"] as? String, saved.save(text) { updateScripts() } // så en ny innlasting får den nyeste
        case "host":
            client.leave()
            host.start(name: m["name"] as? String ?? "", version: version, p2p: m["p2p"] as? Bool ?? false)
        case "unhost":
            host.stop()
            emit("hosting", [false, NSNull(), NSNull()])
        case "kick": if let id = m["id"] as? Int { host.kick(id) }
        case "browse":
            browsing = on ? m : nil
            if on { p2p = m["p2p"] as? Bool ?? false; browse(version) } else { finder.stop() }
        case "join":
            browsing = nil
            finder.stop()
            host.stop()
            client.join(id: m["id"] as? String ?? "", pid: m["pid"] as? String ?? "", code: m["code"] as? String ?? fallbackCode, version: version, p2p: m["p2p"] as? Bool ?? p2p)
        case "leave": client.leave()
        case "send":
            guard let text = m["text"] as? String else { return }
            let frame = Frame(text: text), fast = m["fast"] as? Bool ?? false
            guard frame.body.count < Frame.maxBytes else { return }
            host.send(frame, to: m["to"] as? Int, not: m["not"] as? [Int] ?? [], fast: fast)
            client.send(frame, fast: fast)
        case "pads": pads.send(force: true)
        case "rumble": pads.rumble(slot: m["slot"] as? Int ?? -1, strong: number("strong"), weak: number("weak"))
        case "haptic": haptics.play(strong: number("strong"), weak: number("weak"))
        case "tilt":
            tilting = on
            tilt.set(on, orientation: { [weak self] in self?.webView?.window?.windowScene?.effectiveGeometry.interfaceOrientation ?? .landscapeRight },
                     turned: { [weak self] in self?.emit("tilt", [($0 * 10).rounded() / 10]) })
        case "awake":
            racing = on && m["race"] as? Bool ?? true // bare under løp går sveip fra kanten til spillet
            UIApplication.shared.isIdleTimerDisabled = on
        case "settings": UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!)
        #if DEBUG
        case "log": Debug.log(m["text"] as? String ?? "")
        #endif
        default: break
        }
    }

    private var fallbackCode: String {
        #if DEBUG
        Debug.code ?? ""
        #else
        ""
        #endif
    }

    private func browse(_ version: String) {
        finder.start(p2p: p2p, found: { [weak self] rooms in
            guard let self else { return }
            let list = rooms.filter { $0.id != self.host.id }.map { ["id": $0.id, "name": $0.name, "ok": $0.version == version] as [String: Any] }
            self.emit("rooms", [list, NSNull()])
        }, problem: { [weak self] in self?.emit("rooms", [[Any](), $0]) })
    }

    // MARK: Livsløp

    /// En ny side har startet (eller den gamle døde): alt den forrige satte i gang stopper.
    func reset() {
        host.stop()
        client.leave()
        finder.stop()
        browsing = nil
        pads.stopRumble()
        haptics.stop()
        tilt.set(false, orientation: { .landscapeRight }, turned: { _ in })
        tilting = false
        racing = false
        UIApplication.shared.isIdleTimerDisabled = false
    }

    /// Appen gikk i bakgrunnen. De andre får beskjed med en gang i stedet for å vente på at forbindelsen dør.
    func pause() {
        let task = UIApplication.shared.beginBackgroundTask()
        host.pause()
        client.pause()
        finder.stop()
        pads.stopRumble()
        haptics.stop()
        Task {
            try? await Task.sleep(for: .seconds(1)) // tid til å sende beskjeden
            UIApplication.shared.endBackgroundTask(task)
        }
    }

    func resume() {
        host.resume()
        client.resume()
        if let browsing { browse(browsing["v"].map { "\($0)" } ?? "") }
    }
}
