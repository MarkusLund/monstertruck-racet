import WebKit

/// Adressen spillet har i appen. Den må aldri endres: rekorder og valg ligger i localStorage for akkurat denne adressen.
nonisolated enum Site {
    static let scheme = "monstertruck"
    static let host = "app"
    static let start = "\(scheme)://\(host)/"

    static func isOurs(_ url: URL) -> Bool { url.scheme == scheme && url.host() == host }

    /// Filen en adresse viser til, eller nil når den peker utenfor `root`. Spørrestrengen (?role=…) har ingen betydning.
    static func file(for url: URL, in root: URL) -> URL? {
        guard isOurs(url) else { return nil }
        let path = url.path(percentEncoded: false)
        let root = root.standardizedFileURL
        let file = root.appending(path: path.isEmpty || path == "/" ? "index.html" : path).standardizedFileURL
        return file.path.hasPrefix(root.path + "/") ? file : nil
    }

    /// WebKit kjører ikke ES-moduler uten riktig type.
    static func mime(_ ext: String) -> String {
        switch ext.lowercased() {
        case "html": "text/html; charset=utf-8"
        case "js", "mjs": "text/javascript; charset=utf-8"
        case "css": "text/css; charset=utf-8"
        case "json", "map": "application/json"
        case "svg": "image/svg+xml"
        case "png": "image/png"
        case "jpg", "jpeg": "image/jpeg"
        case "webp": "image/webp"
        case "woff2": "font/woff2"
        case "wasm": "application/wasm"
        default: "application/octet-stream"
        }
    }

    /// Bare spillets egne filer kan kjøres som kode, også om tekst fra en annen enhet skulle havne i siden.
    static let policy = "default-src 'self' data: blob:; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' wss:"
}

/// Svarer på monstertruck://app/… med filene i ios/www.
final class SiteHandler: NSObject, WKURLSchemeHandler {
    private let root: URL
    init(root: URL) { self.root = root }

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        let file = Site.file(for: url, in: root)
        let data = file.flatMap { try? Data(contentsOf: $0) }
        let headers = data == nil ? [:] : [
            "Content-Type": Site.mime(file!.pathExtension),
            "Content-Security-Policy": Site.policy,
            "Cache-Control": "no-cache",
        ]
        task.didReceive(HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {} // hele svaret er alt sendt
}
