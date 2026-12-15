import Darwin
import Foundation
import UIKit

@main
final class SlapRFAppDelegate: UIResponder, UIApplicationDelegate {
    private static func resolveStorageDirectory() -> String {
        let fm = FileManager.default
        let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? fm.urls(for: .documentDirectory, in: .userDomainMask).first!
        let dir = appSupport.appendingPathComponent("SlapRF", isDirectory: true)
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        var rv = URLResourceValues()
        rv.isExcludedFromBackup = false
        var mutableDir = dir
        try? mutableDir.setResourceValues(rv)
        return dir.path
    }

    private static func resolveVersionString() -> String {
        if let ver = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String,
           !ver.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let clean = ver.trimmingCharacters(in: .whitespacesAndNewlines)
            return clean.hasPrefix("v") ? clean : "v" + clean
        }
        return "v0.0.19"
    }

    fileprivate static func startEmbeddedGoServer() -> String {
        let dirPath = resolveStorageDirectory()
        let version = resolveVersionString()
        let lanEnabled = UserDefaults.standard.bool(forKey: SlapRFViewController.prefLanEnabledKey)

        let cDir = strdup(dirPath)
        let cVer = strdup(version)
        defer {
            if let cDir = cDir { free(cDir) }
            if let cVer = cVer { free(cVer) }
        }
        return SlapRFViewController.callGoString(
            SlapRFStartServer(cDir, cVer, lanEnabled ? 1 : 0)
        )
    }

    func application(
        _: UIApplication,
        didFinishLaunchingWithOptions _: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        SlapRFBleShim.registerWithGoBridge()
        SlapRFFoundationModelsShim.registerWithGoBridge()
        SlapRFAudioController.shared.ensureStarted()
        _ = Self.startEmbeddedGoServer()
        return true
    }

    func application(
        _: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options _: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let config = UISceneConfiguration(
            name: "Default Configuration",
            sessionRole: connectingSceneSession.role
        )
        config.delegateClass = SlapRFSceneDelegate.self
        return config
    }

    func applicationWillTerminate(_: UIApplication) {
        SlapRFStopServer()
    }
}

@objc(SlapRFSceneDelegate)
final class SlapRFSceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene,
        willConnectTo _: UISceneSession,
        options _: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else { return }
        SlapRFBleShim.registerWithGoBridge()
        SlapRFFoundationModelsShim.registerWithGoBridge()
        SlapRFAudioController.shared.ensureStarted()

        let serverURL = SlapRFAppDelegate.startEmbeddedGoServer()
        let win = UIWindow(windowScene: windowScene)
        win.backgroundColor = UIColor(red: 0x0B / 255.0, green: 0x0C / 255.0, blue: 0x0F / 255.0, alpha: 1.0)
        win.rootViewController = SlapRFViewController(serverURL: serverURL)
        win.makeKeyAndVisible()
        self.window = win
    }

    func sceneDidBecomeActive(_: UIScene) {
        SlapRFAudioController.shared.ensureStarted()
        _ = SlapRFAppDelegate.startEmbeddedGoServer()
    }
}
