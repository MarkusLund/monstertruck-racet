import GameController
import SwiftUI

/// Flaten 3D-bildet tegnes på.
final class GameView: UIView {
    override static var layerClass: AnyClass { CAEAGLLayer.self }
}

/// Viser spillet: 3D-bildet nederst og SwiftUI oppå. GCEventViewController gir knappene til spillet i stedet for til UIKit.
final class GameViewController: GCEventViewController {
    private let store = Store()
    private let bridge = Bridge()
    private var game: Game!
    private var leaving = false
    private static let size = CGSize(width: 1920, height: 1080)

    override func viewDidLoad() {
        super.viewDidLoad()
        controllerUserInteractionEnabled = false
        view.backgroundColor = UIColor(red: 0.063, green: 0.075, blue: 0.102, alpha: 1)

        let canvas = GameView(frame: CGRect(origin: .zero, size: Self.size))
        canvas.isOpaque = true
        view.addSubview(canvas)

        let overlay = UIHostingController(rootView: RootView(store: store))
        overlay.view.backgroundColor = .clear
        overlay.view.isUserInteractionEnabled = false
        overlay.view.frame = canvas.frame
        addChild(overlay)
        view.addSubview(overlay.view)
        overlay.didMove(toParent: self)

        game = Game(layer: canvas.layer, globals: ["__device": Device.info.merging(["calm": UIAccessibility.isReduceMotionEnabled]) { $1 }])
        bridge.emit = { [weak self] in self?.game.emit($0, values: $1) }
        // tvOS går bare ut av appen når UIKit får tilbake-knappen, så øverst i menyen slipper vi trykkene fram dit.
        bridge.changedHome = { [weak self] in self?.controllerUserInteractionEnabled = $0 }
        game.onPost = { [bridge] in bridge.receive($0) }
        game.onShow = { [store] in store.show($0, $1) }
        game.onImage = { [store] in store.add($0, $1) }
        game.onError = { [store] in store.show("error", $0) }
        store.show("loading", true)
        game.start(withScript: Bundle.main.url(forResource: "spill", withExtension: "js") ?? Bundle.main.bundleURL, width: Int32(Self.size.width), height: Int32(Self.size.height))
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        leaving = presses.contains { $0.type == .menu } && bridge.leaves
        if leaving { super.pressesBegan(presses, with: event) } else { for press in presses { bridge.press(press, true) } }
    }
    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        if leaving { super.pressesEnded(presses, with: event) } else { for press in presses { bridge.press(press, false) } }
    }
    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        if leaving { super.pressesCancelled(presses, with: event) } else { for press in presses { bridge.press(press, false) } }
    }

    func pause() { bridge.pause(); game.pause() }
    func resume() { game.resume(); bridge.resume() }
}
