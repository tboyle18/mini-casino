import UIKit
import Capacitor

// Lets the page switch the home screen icon (Settings → App icon). The page calls
// Capacitor.Plugins.AppIcon.get() and .set({ name }), where name is one of the
// alternate icon sets in Assets.xcassets (AppIcon-Dealer, AppIcon-Flip,
// AppIcon-Sharky) or null for the main icon. iOS shows its own "You have changed
// the icon" alert after a change.
@objc(AppIconPlugin)
public class AppIconPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppIconPlugin"
    public let jsName = "AppIcon"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise)
    ]
    private static let allowed: Set<String> = ["AppIcon-Dealer", "AppIcon-Flip", "AppIcon-Sharky"]

    @objc func get(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve([
                "supported": UIApplication.shared.supportsAlternateIcons,
                "name": UIApplication.shared.alternateIconName ?? NSNull()
            ])
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        let name = call.getString("name")
        if let name = name, !AppIconPlugin.allowed.contains(name) {
            call.reject("Unknown icon", "bad_icon")
            return
        }
        DispatchQueue.main.async {
            guard UIApplication.shared.supportsAlternateIcons else {
                call.reject("Alternate icons aren't supported here", "unsupported")
                return
            }
            if UIApplication.shared.alternateIconName == name {
                call.resolve(["name": name ?? NSNull()])
                return
            }
            UIApplication.shared.setAlternateIconName(name) { error in
                if let error = error {
                    call.reject(error.localizedDescription, "failed")
                } else {
                    call.resolve(["name": name ?? NSNull()])
                }
            }
        }
    }
}

// The app's web view controller (Main.storyboard): registers the plugins that live in
// this app rather than in a package
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(AppIconPlugin())
    }
}
