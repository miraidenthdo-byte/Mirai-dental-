// 紹介状（診療情報提供書）アプリ
//
// 画面はアプリに同梱した Web/index.html をそのまま使い、ネットには一切つながずに端末の中だけで動く。
//   ・入力内容・定型文などは、アプリ専用の保存場所（Application Support）にファイルで保存する（端末のロック中は暗号化）
//   ・印刷は、印刷イメージ（A4）を PDF にして AirPrint の画面を開く（印刷画面から PDF の共有・保存もできる）
//   ・定型文の書き出しは、共有画面（AirDrop・ファイルに保存）を開く
//   ・alert / confirm は iPad・iPhone の確認画面で表示する

import SwiftUI
import UIKit
import WebKit

@main
struct ReferralLetterApp: App {
    var body: some Scene {
        WindowGroup {
            WebAppView()
                .ignoresSafeArea()
        }
    }
}

struct WebAppView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> WebAppController { WebAppController() }
    func updateUIViewController(_ controller: WebAppController, context: Context) {}
}

// MARK: - 保存（入力内容・定型文・紹介先・当院の情報）

/// Web 画面の localStorage のうち、このアプリの項目（mrl_ で始まるもの）をファイルに保存する
final class LocalStore {
    let fileURL: URL = {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("referral-letter-data.json")
    }()

    func load() -> [String: String] {
        guard let data = try? Data(contentsOf: fileURL),
              let dict = try? JSONDecoder().decode([String: String].self, from: data) else { return [:] }
        return dict
    }

    func save(_ dict: [String: String]) {
        guard let data = try? JSONEncoder().encode(dict) else { return }
        try? data.write(to: fileURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    /// 画面の読み込み前に実行するスクリプト：保存した内容を localStorage に戻し、変更があればアプリに知らせる
    func bootstrapScript() -> String {
        let saved = load()
        let json = (try? JSONEncoder().encode(saved)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        return """
        (function () {
          var saved = \(json);
          try { localStorage.clear(); for (var k in saved) localStorage.setItem(k, saved[k]); } catch (e) {}
          function snapshot() {
            var o = {};
            for (var i = 0; i < localStorage.length; i++) {
              var k = localStorage.key(i);
              if (k && k.indexOf('mrl_') === 0) o[k] = localStorage.getItem(k);
            }
            try { window.webkit.messageHandlers.store.postMessage(o); } catch (e) {}
          }
          var P = Storage.prototype, setItem = P.setItem, removeItem = P.removeItem, clear = P.clear;
          P.setItem = function (k, v) { setItem.call(this, k, v); if (this === window.localStorage) snapshot(); };
          P.removeItem = function (k) { removeItem.call(this, k); if (this === window.localStorage) snapshot(); };
          P.clear = function () { clear.call(this); if (this === window.localStorage) snapshot(); };

          window.__NATIVE_APP__ = true;
          // 印刷：印刷イメージ（A4 の紙の部分）と画面のスタイルをアプリに渡す
          window.print = function () {
            var css = Array.prototype.map.call(document.querySelectorAll('style'), function (s) { return s.textContent; }).join('\\n');
            var paper = document.getElementById('paper');
            window.webkit.messageHandlers.print.postMessage({ css: css, html: paper ? paper.outerHTML : '' });
          };
          // 書き出し：アプリの共有画面を開く
          window.__nativeShare = function (name, text) {
            window.webkit.messageHandlers.share.postMessage({ name: name, text: text });
          };
        })();
        """
    }
}

// MARK: - アプリに同梱した Web ファイルを "app://local/..." で読み込む

final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "app"
    private let root: URL? = Bundle.module.url(forResource: "Web", withExtension: nil)

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let root = root else {
            task.didFailWithError(URLError(.fileDoesNotExist)); return
        }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        // 同梱フォルダの外は読ませない
        guard file.path.hasPrefix(root.standardizedFileURL.path), let data = try? Data(contentsOf: file) else {
            let resp = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/plain"])!
            task.didReceive(resp); task.didReceive(Data()); task.didFinish()
            return
        }
        let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
                     "png": "image/png", "json": "application/json", "webmanifest": "application/manifest+json"]
        let mime = types[file.pathExtension.lowercased()] ?? "application/octet-stream"
        let resp = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                   headerFields: ["Content-Type": mime, "Content-Length": "\(data.count)", "Cache-Control": "no-store"])!
        task.didReceive(resp)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// WKUserContentController が画面を強く持ち続けないための中継
final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}

// MARK: - 画面

final class WebAppController: UIViewController, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    private let store = LocalStore()
    private var webView: WKWebView!
    private var printWebView: WKWebView?

    override func loadView() {
        let container = UIView()
        container.backgroundColor = UIColor(red: 0.95, green: 0.96, blue: 0.96, alpha: 1)

        let config = WKWebViewConfiguration()
        // 端末の Web 用の保存場所は使わない（内容はアプリのファイルにだけ保存する）
        config.websiteDataStore = .nonPersistent()
        config.setURLSchemeHandler(BundleSchemeHandler(), forURLScheme: BundleSchemeHandler.scheme)
        let ucc = WKUserContentController()
        ucc.addUserScript(WKUserScript(source: store.bootstrapScript(), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        for name in ["store", "print", "share"] { ucc.add(WeakMessageHandler(self), name: name) }
        config.userContentController = ucc

        webView = WKWebView(frame: .zero, configuration: config)
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false
        // 画面の上下の余白（ノッチ・ホームバー）は Web 側の env(safe-area-inset-*) で調整する
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            webView.topAnchor.constraint(equalTo: container.topAnchor),
            webView.bottomAnchor.constraint(equalTo: container.bottomAnchor),
        ])
        view = container
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        webView.load(URLRequest(url: URL(string: "\(BundleSchemeHandler.scheme)://local/index.html")!))
    }

    // 画面からの知らせ
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        switch message.name {
        case "store":
            guard let body = message.body as? [String: Any] else { return }
            var dict: [String: String] = [:]
            for (k, v) in body { if let s = v as? String { dict[k] = s } }
            store.save(dict)
        case "print":
            guard let body = message.body as? [String: Any],
                  let html = body["html"] as? String, let css = body["css"] as? String else { return }
            makePDFAndPrint(html: html, css: css)
        case "share":
            guard let body = message.body as? [String: Any],
                  let name = body["name"] as? String, let text = body["text"] as? String else { return }
            share(fileName: name, text: text)
        default:
            break
        }
    }

    // MARK: 印刷（A4 の印刷イメージを PDF にして AirPrint）

    /// A4 を 96dpi の CSS ピクセルで表した大きさ（210mm × 297mm）
    private let a4 = CGSize(width: 794, height: 1123)

    private func makePDFAndPrint(html: String, css: String) {
        let doc = """
        <!DOCTYPE html><html lang="ja"><head><meta charset="utf-8">
        <meta name="viewport" content="width=\(Int(a4.width)), initial-scale=1">
        <style>\(css)</style>
        <style>html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
        .paper { box-shadow: none !important; margin: 0 !important; }</style>
        </head><body>\(html)</body></html>
        """
        let pv = WKWebView(frame: CGRect(origin: .zero, size: a4), configuration: WKWebViewConfiguration())
        pv.navigationDelegate = self
        pv.isUserInteractionEnabled = false
        pv.alpha = 0.01 // 画面には見せずに描く
        view.insertSubview(pv, at: 0)
        printWebView = pv
        pv.loadHTMLString(doc, baseURL: nil)
    }

    func webView(_ wv: WKWebView, didFinish navigation: WKNavigation!) {
        guard wv === printWebView else { return }
        // 文字の描画が終わるのを少し待ってから PDF にする
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            guard let self = self else { return }
            let conf = WKPDFConfiguration()
            conf.rect = CGRect(origin: .zero, size: self.a4)
            wv.createPDF(configuration: conf) { result in
                wv.removeFromSuperview()
                self.printWebView = nil
                switch result {
                case .success(let data): self.presentPrint(pdf: data)
                case .failure(let error): self.showMessage("印刷の準備ができませんでした：\(error.localizedDescription)")
                }
            }
        }
    }

    private func presentPrint(pdf: Data) {
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .general
        info.jobName = "診療情報提供書"
        let pc = UIPrintInteractionController.shared
        pc.printInfo = info
        pc.printingItem = pdf
        if UIDevice.current.userInterfaceIdiom == .pad {
            // iPad は右上の「印刷」ボタンのあたりから表示
            let rect = CGRect(x: view.bounds.width - 70, y: view.safeAreaInsets.top + 30, width: 1, height: 1)
            _ = pc.present(from: rect, in: view, animated: true, completionHandler: nil)
        } else {
            _ = pc.present(animated: true, completionHandler: nil)
        }
    }

    // MARK: 書き出し（AirDrop・ファイルに保存）

    private func share(fileName: String, text: String) {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(fileName)
        do { try Data(text.utf8).write(to: url, options: .atomic) } catch {
            showMessage("書き出せませんでした：\(error.localizedDescription)"); return
        }
        let av = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        if let pop = av.popoverPresentationController {
            pop.sourceView = view
            pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            pop.permittedArrowDirections = []
        }
        topMost().present(av, animated: true)
    }

    // MARK: alert / confirm / prompt

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        topMost().present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "キャンセル", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        topMost().present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "キャンセル", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
        topMost().present(a, animated: true)
    }

    // アプリの外へのリンクは開かない（アプリ内の画面だけを表示する）
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let scheme = action.request.url?.scheme ?? ""
        decisionHandler(scheme == BundleSchemeHandler.scheme || scheme == "about" || scheme == "blob" || scheme == "data" ? .allow : .cancel)
    }

    // 画面が何かの理由で落ちたときは読み込み直す（入力内容はファイルに保存済み）
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    private func showMessage(_ text: String) {
        let a = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default))
        topMost().present(a, animated: true)
    }

    private func topMost() -> UIViewController {
        var vc: UIViewController = self
        while let p = vc.presentedViewController { vc = p }
        return vc
    }
}
