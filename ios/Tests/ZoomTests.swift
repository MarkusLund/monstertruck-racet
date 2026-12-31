import Testing
import UIKit
import WebKit
@testable import Monstertruck

/// To tomler på skjermen skal aldri zoome bildet: det blir stående innzoomet, med knappene utenfor skjermen.
@MainActor struct ZoomTests {
    /// Venter til siden er lastet og WebKit har satt grensene sine.
    private func wait(_ done: () -> Bool) async throws {
        for _ in 0..<200 where !done() { try await Task.sleep(for: .milliseconds(100)) }
        #expect(done())
    }

    @Test func spilletKanIkkeZoomes() async throws {
        let controller = GameViewController()
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 844, height: 390))
        window.rootViewController = controller
        window.isHidden = false
        let web = try #require(controller.view.subviews.compactMap { $0 as? WKWebView }.first)
        try await wait { !web.isLoading && web.url != nil }
        try await Task.sleep(for: .seconds(1)) // grensene fra siden kommer etter første tegning
        let content = try await web.evaluateJavaScript("document.querySelector('meta[name=viewport]').content") as? String
        let pinch = web.scrollView.pinchGestureRecognizer
        #expect(pinch == nil || pinch?.isEnabled == false, "knip: \(String(describing: pinch))")
        #expect(content?.contains("user-scalable=no") == true)
        #expect(web.scrollView.maximumZoomScale == 1)
        #expect(web.scrollView.minimumZoomScale == 1)
        #expect(web.scrollView.zoomScale == 1)
        web.scrollView.setZoomScale(2, animated: false)
        #expect(web.scrollView.zoomScale == 1)
        #expect(!web.configuration.preferences.isTextInteractionEnabled) // ellers gir dobbelttrykk og hold tekstlupa over knappene
        window.isHidden = true
    }
}
