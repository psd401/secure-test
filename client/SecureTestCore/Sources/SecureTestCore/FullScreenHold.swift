/// Whether the test window may leave full screen.
///
/// Hand-run 2026-12-15 (`client/MANUAL-CHECKS.md`, "What takes focus", round
/// 2): taking the window out of full screen during a secure session leaves the
/// student on AAC's grey backdrop, and the app counts as left until they click
/// back into the window — one clean "Left the test window" per time, the shape
/// of a reported student's 17 departures in one day. While a secure session
/// runs, the window stays in full screen; before and after it (the entry
/// screen, sign-in, practice outside a session) the window behaves normally.
public enum FullScreenHold {
    /// May a request to toggle full screen go ahead? Entering is always
    /// allowed; leaving is refused while a secure session is active.
    public static func allowsToggle(isFullScreen: Bool, sessionActive: Bool) -> Bool {
        !(isFullScreen && sessionActive)
    }
}
