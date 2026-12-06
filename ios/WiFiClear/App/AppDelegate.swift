import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.backgroundColor = WebViewController.ground
        window.rootViewController = WebViewController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}

/// CI screenshots: launched with `-screen <name>`, the simulator build opens one view of the page after it loads.
/// Only the Debug configuration (the simulator build in CI) compiles the steps; Release builds ignore the argument.
enum ScreenshotScript {
    static func run(on c: WebViewController) {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        guard let i = args.firstIndex(of: "-screen"), i + 1 < args.count else { return }
        let steps: [String]
        switch args[i + 1] {
        case "toolbox": steps = ["document.querySelector('nav [data-page=\"professional\"]').click()"]
        case "ping": steps = ["document.querySelector('[data-open-tool=\"ping\"]').click()"]
        case "settings": steps = ["document.querySelector('.mobile-settings,[data-action=\"settings\"]').click()"]
        case "selfcheck": steps = ["document.querySelector('.mobile-settings,[data-action=\"settings\"]').click()", "document.querySelector('[data-action=\"self-check\"]').click()"]
        case "selfcheck-hotspot": steps = ["document.querySelector('.mobile-settings,[data-action=\"settings\"]').click()", "document.querySelector('[data-action=\"self-check\"]').click()", "",
                                          "var t=document.querySelector('[data-action^=\"hotspot-\"]')||[...document.querySelectorAll('#self-check h3')].pop();t&&t.scrollIntoView({block:'center'})"]
        case "selfcheck-enable": steps = ["document.querySelector('.mobile-settings,[data-action=\"settings\"]').click()", "document.querySelector('[data-action=\"self-check\"]').click()", "",
                                          "var i=setInterval(function(){var b=document.querySelector('[data-action=\"hotspot-enable\"]');if(b){clearInterval(i);b.click();}},300)", "", "", "",
                                          "var t=document.querySelector('[data-action^=\"hotspot-\"]')||[...document.querySelectorAll('#self-check h3')].pop();t&&t.scrollIntoView({block:'center'})"]
        case "channels": steps = ["document.querySelector('nav [data-page=\"channels\"]').click()"]
        case "networks": steps = ["document.querySelector('nav [data-page=\"networks\"]').click()"]
        default: steps = []
        }
        for (n, step) in steps.enumerated() where !step.isEmpty {
            DispatchQueue.main.asyncAfter(deadline: .now() + 2.5 + Double(n) * 2) { c.evaluate("try{\(step)}catch(e){}") }
        }
        #endif
    }
}
