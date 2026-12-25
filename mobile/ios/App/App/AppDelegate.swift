import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?
    private var privacyBlurView: UIVisualEffectView?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // STRICT REQUIREMENT: App must be hidden from screen sharing, proctoring or monitoring tools at all times.
        NotificationCenter.default.addObserver(self, selector: #selector(screenCaptureChanged), name: UIScreen.capturedDidChangeNotification, object: nil)
        return true
    }

    @objc private func screenCaptureChanged() {
        if UIScreen.main.isCaptured {
            showPrivacyShield()
        } else {
            hidePrivacyShield()
        }
    }

    private func showPrivacyShield() {
        guard let window = window, privacyBlurView == nil else { return }
        let blurEffect = UIBlurEffect(style: .dark)
        let blurView = UIVisualEffectView(effect: blurEffect)
        blurView.frame = window.bounds
        blurView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        blurView.tag = 9999
        window.addSubview(blurView)
        privacyBlurView = blurView
    }

    private func hidePrivacyShield() {
        privacyBlurView?.removeFromSuperview()
        privacyBlurView = nil
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // STRICT REQUIREMENT: App must be hidden from screen sharing, proctoring or monitoring tools at all times.
        showPrivacyShield()
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive.
        if !UIScreen.main.isCaptured {
            hidePrivacyShield()
        }
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}

// MARK: - Private screens

/// Registers the app's own plugins with Capacitor (the storyboard uses this controller).
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(PrivacyPlugin())
        bridge?.registerPluginInstance(NativeChromePlugin())
    }
}

/// iOS cannot block screenshots or keep part of a screen out of a recording, and this does not try.
/// It uses only what iOS documents: it tells the page when the screen starts or stops being recorded
/// or mirrored (UIScreen.capturedDidChangeNotification), so private screens can hide their content,
/// and while a private screen is open it covers the app-switcher preview with a blur.
@objc(PrivacyPlugin)
public class PrivacyPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PrivacyPlugin"
    public let jsName = "Privacy"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setProtected", returnType: CAPPluginReturnPromise)
    ]
    private var isProtected = false
    private var cover: UIView?

    override public func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(captureChanged),
                           name: UIScreen.capturedDidChangeNotification, object: nil)
        center.addObserver(self, selector: #selector(willResignActive),
                           name: UIApplication.willResignActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(didBecomeActive),
                           name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc func setProtected(_ call: CAPPluginCall) {
        isProtected = call.getBool("on") ?? false
        DispatchQueue.main.async {
            self.sendCaptureState()
            call.resolve(["active": self.isProtected])
        }
    }

    @objc private func captureChanged() {
        DispatchQueue.main.async { self.sendCaptureState() }
    }

    private func sendCaptureState() {
        let screen = bridge?.viewController?.view.window?.windowScene?.screen ?? UIScreen.main
        notifyListeners("captureChanged", data: ["captured": screen.isCaptured])
    }

    @objc private func willResignActive() {
        guard isProtected, cover == nil, let window = bridge?.viewController?.view.window else { return }
        let blur = UIVisualEffectView(effect: UIBlurEffect(style: .systemMaterial))
        blur.frame = window.bounds
        blur.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        window.addSubview(blur)
        cover = blur
    }

    @objc private func didBecomeActive() {
        cover?.removeFromSuperview()
        cover = nil
    }
}

// MARK: - Native tab bar


/// The phone app's tab bar, drawn by iOS itself (a real UITabBar) instead of by the web page. The page
/// says which tabs to show and which is selected; iOS tells it when one is tapped, and how much room
/// the bar takes (the `layout` event, in CSS pixels) so the page's content never sits underneath.
/// Screen protection is unchanged: the bar is part of the same app window.
@objc(NativeChromePlugin)
public class NativeChromePlugin: CAPPlugin, CAPBridgedPlugin, UITabBarDelegate {
    public let identifier = "NativeChromePlugin"
    public let jsName = "NativeChrome"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "select", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hide", returnType: CAPPluginReturnPromise)
    ]

    private var bar: UITabBar?
    private var ids: [String] = []
    private let symbols: [String: String] = [
        "home": "house", "apply": "paperplane.circle", "send": "paperplane", "history": "clock"
    ]

    @objc func show(_ call: CAPPluginCall) {
        guard let tabs = call.getArray("tabs") as? [[String: Any]], tabs.count >= 2, tabs.count <= 5 else {
            call.reject("two to five tabs are needed")
            return
        }
        let selected = call.getString("selected") ?? ""
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController?.view else {
                call.reject("no window")
                return
            }
            let bar = self.bar ?? UITabBar()
            if self.bar == nil {
                bar.translatesAutoresizingMaskIntoConstraints = false
                bar.delegate = self
                bar.tintColor = UIColor(red: 0.851, green: 0.227, blue: 0.063, alpha: 1) // #D93A10, the brand orange for thin shapes on white
                host.addSubview(bar)
                NSLayoutConstraint.activate([
                    bar.leadingAnchor.constraint(equalTo: host.leadingAnchor),
                    bar.trailingAnchor.constraint(equalTo: host.trailingAnchor),
                    bar.bottomAnchor.constraint(equalTo: host.bottomAnchor)
                ])
                self.bar = bar
            }
            self.ids = tabs.compactMap { $0["id"] as? String }
            bar.items = tabs.enumerated().map { (i, t) in
                let name = (t["icon"] as? String) ?? (t["id"] as? String) ?? "home"
                let image = UIImage(systemName: self.symbols[name] ?? "circle")
                let item = UITabBarItem(title: t["label"] as? String, image: image, tag: i)
                item.accessibilityLabel = t["label"] as? String
                return item
            }
            self.choose(selected)
            bar.isHidden = false
            host.layoutIfNeeded()
            self.report()
            call.resolve()
        }
    }

    @objc func select(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        DispatchQueue.main.async {
            self.choose(id)
            call.resolve()
        }
    }

    @objc func hide(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.bar?.isHidden = true
            self.notifyListeners("layout", data: ["padding": 0])
            call.resolve()
        }
    }

    private func choose(_ id: String) {
        guard let bar = bar, let i = ids.firstIndex(of: id), let items = bar.items, i < items.count else { return }
        bar.selectedItem = items[i]
    }

    /// How far the page content must stop short of the bottom, in CSS pixels (points).
    private func report() {
        guard let bar = bar, !bar.isHidden else { return }
        notifyListeners("layout", data: ["padding": Double(bar.frame.height)])
    }

    public func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        guard item.tag >= 0, item.tag < ids.count else { return }
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        notifyListeners("tabSelected", data: ["id": ids[item.tag]])
    }
}
