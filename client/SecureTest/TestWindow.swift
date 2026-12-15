import AppKit
import SecureTestCore

/// The app's main window. While a secure session is active it refuses to
/// leave full screen (`FullScreenHold`): the green button, its "Exit Full
/// Screen" menu and Control-Command-F all arrive as `toggleFullScreen(_:)`.
/// The green button is also disabled for the session (`AppDelegate`).
/// Nothing here pushes the window back in if macOS itself takes it out (a
/// display change); that is logged by `windowDidExitFullScreen`.
final class TestWindow: NSWindow {
    /// Is a secure session active right now? Set by `AppDelegate`.
    var sessionActive: () -> Bool = { false }

    override func toggleFullScreen(_ sender: Any?) {
        guard FullScreenHold.allowsToggle(
            isFullScreen: styleMask.contains(.fullScreen),
            sessionActive: sessionActive()
        ) else {
            AppDelegate.log("leaving full screen refused — secure session active")
            return
        }
        super.toggleFullScreen(sender)
    }
}
