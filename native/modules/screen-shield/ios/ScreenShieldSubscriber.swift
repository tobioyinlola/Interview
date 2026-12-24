import ExpoModulesCore
import UIKit

/// STRICT REQUIREMENT: App must be hidden from screen sharing, proctoring or monitoring tools at all times.
///
/// iOS has no switch that keeps a window out of a recording, so this covers the app with a solid
/// window whenever the screen is recorded, mirrored or projected, and whenever the app is not in
/// front (the app switcher takes its picture then). It starts with the app and needs nothing from
/// JavaScript, so no screen can forget it. It listens for notifications rather than app delegate
/// calls because those are not sent to apps that use scenes.
public class ScreenShieldSubscriber: ExpoAppDelegateSubscriber {
  private var covers: [ObjectIdentifier: UIWindow] = [:]

  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let center = NotificationCenter.default
    let check = #selector(update)
    center.addObserver(self, selector: check, name: UIScreen.capturedDidChangeNotification, object: nil)
    center.addObserver(self, selector: check, name: UIScene.willConnectNotification, object: nil)
    center.addObserver(self, selector: check, name: UIScene.didActivateNotification, object: nil)
    center.addObserver(self, selector: #selector(leaving), name: UIScene.willDeactivateNotification, object: nil)
    center.addObserver(self, selector: #selector(gone), name: UIScene.didDisconnectNotification, object: nil)
    return true
  }

  @objc private func update() {
    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
      if scene.screen.isCaptured || scene.activationState == .background {
        cover(scene)
      } else if scene.activationState == .foregroundActive {
        uncover(scene)
      }
    }
  }

  @objc private func leaving(_ note: Notification) {
    if let scene = note.object as? UIWindowScene { cover(scene) }
  }

  @objc private func gone(_ note: Notification) {
    if let scene = note.object as? UIWindowScene { uncover(scene) }
  }

  private func cover(_ scene: UIWindowScene) {
    let id = ObjectIdentifier(scene)
    guard covers[id] == nil else { return }
    let window = UIWindow(windowScene: scene)
    window.windowLevel = .alert + 1  // above everything, alerts included
    window.backgroundColor = UIColor(red: 0.11, green: 0.106, blue: 0.18, alpha: 1)
    window.rootViewController = UIViewController()
    window.isHidden = false
    covers[id] = window
  }

  private func uncover(_ scene: UIWindowScene) {
    covers.removeValue(forKey: ObjectIdentifier(scene))?.isHidden = true
  }
}
