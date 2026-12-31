import GameController
import WebKit

/// Viser spillet (ios/www) i en webvisning som fyller hele skjermen.
final class GameViewController: UIViewController, WKNavigationDelegate {
    let bridge = Bridge()
    private var webView: WKWebView!
    private let message = UILabel()
    private var crashes: [ContinuousClock.Instant] = []

    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(SiteHandler(root: Bundle.main.resourceURL!.appending(path: "www")), forURLScheme: Site.scheme)
        config.mediaTypesRequiringUserActionForPlayback = [] // ellers er lyden stum til et trykk Safari godtar
        config.allowsInlineMediaPlayback = true
        config.preferences.isTextInteractionEnabled = false // ellers gir dobbelttrykk og hold tekstlupa over knappene. Kodefeltene kan fortsatt skrives i
        config.userContentController.add(bridge, name: "monstertruck")

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.contentInsetAdjustmentBehavior = .never // siden tar hensyn til kantene selv (env(safe-area-inset-*))
        webView.scrollView.isScrollEnabled = false
        webView.allowsLinkPreview = false
        webView.navigationDelegate = self
        #if DEBUG
        webView.isInspectable = true
        #endif
        // Kontrollerknappene skal bare til spillet, ikke flytte fokus i UIKit.
        let pads = GCEventInteraction()
        pads.handledEventTypes = .gamepad
        webView.addInteraction(pads)
        view.backgroundColor = UIColor(named: "Oppstart")
        view.addSubview(webView)

        message.textColor = .white
        message.font = .preferredFont(forTextStyle: .title2)
        message.textAlignment = .center
        message.numberOfLines = 0
        message.isUserInteractionEnabled = true
        message.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(retry)))
        message.frame = view.bounds
        message.autoresizingMask = webView.autoresizingMask
        message.isHidden = true
        view.addSubview(message)

        bridge.attach(webView)
        bridge.onLayout = { [weak self] in self?.updatePreferences() }
        load()
    }

    /// To tomler på skjermen er ikke et knip: uten dette zoomer bildet inn og blir stående der. Siden sier det samme
    /// (viewport og touch-action), men WebKit lager gesten på nytt for hver side, så den slås av her også.
    private func lockZoom() {
        let scroll = webView.scrollView
        scroll.pinchGestureRecognizer?.isEnabled = false
        scroll.minimumZoomScale = 1
        scroll.maximumZoomScale = 1
        if scroll.zoomScale != 1 { scroll.setZoomScale(1, animated: false) }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { lockZoom() }

    private func load() {
        webView.load(URLRequest(url: URL(string: Site.start + Debug.query)!))
    }

    // MARK: Skjermkanter og retning

    // Under et løp går første sveip fra kanten til spillet. iOS lar oss ikke skjule hjemindikatoren samtidig.
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { bridge.racing ? .all : [] }
    override var prefersHomeIndicatorAutoHidden: Bool { !bridge.racing }
    override var prefersStatusBarHidden: Bool { true }
    // Når enheten er et ratt, skal bildet ikke snu seg etter den.
    override var prefersInterfaceOrientationLocked: Bool { bridge.tilting }

    private func updatePreferences() {
        setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
        setNeedsUpdateOfHomeIndicatorAutoHidden()
        setNeedsUpdateOfPrefersInterfaceOrientationLocked()
    }

    // MARK: Navigering og krasj

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        action.request.url.map(Site.isOurs) == true ? .allow : .cancel
    }

    /// iOS avslutter webinnholdet når det bruker for mye minne. Da er visningen blank til siden lastes på nytt.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        bridge.reset()
        let now = ContinuousClock.now
        crashes = crashes.filter { now - $0 < .seconds(60) } + [now]
        if crashes.count > 3 {
            show("Spillet stoppet flere ganger på rad.\nLukk andre apper, og trykk her for å prøve igjen.")
        } else {
            webView.reload()
            show("Spillet ble startet på nytt")
            Task {
                try? await Task.sleep(for: .seconds(3))
                if crashes.count <= 3 { message.isHidden = true }
            }
        }
    }

    private func show(_ text: String) {
        message.text = text
        message.isHidden = false
    }

    @objc private func retry() {
        guard crashes.count > 3 else { return }
        crashes = []
        message.isHidden = true
        load()
    }
}
