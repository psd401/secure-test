import Foundation

/// Hardening (2026-12-15): what the `focus_regained` event says about the
/// departure it ends.
///
/// A student's timeline showed departures nobody could explain; hand-runs then
/// showed that a lid close (and likely the lock key) produces one with no other
/// app involved. The app already hears sleep, and macOS still posts screen lock
/// inside a real session, so the return can say which it was — the difference
/// between "the Mac went to sleep" and "something else took focus".
///
/// The return also carries the time away measured on the Mac. `focus_regained`
/// is retried and `focus_loss` is not (a retried loss could land after its own
/// return and break the pairing), so the return alone is enough to rebuild the
/// departure when the loss never arrived.
public struct FocusDeparture: Sendable {
    public enum Cause: String, Sendable {
        case sleep
        case lock
    }

    private var lostAt: Date?
    private var slept = false
    private var locked = false

    public init() {}

    public mutating func lost(at date: Date) {
        lostAt = date
        slept = false
        locked = false
    }

    /// The Mac is going to sleep. Counted only while a departure is open:
    /// sleep normally arrives just after the loss it causes.
    public mutating func willSleep() {
        if lostAt != nil { slept = true }
    }

    public mutating func screenLocked() {
        if lostAt != nil { locked = true }
    }

    /// The detail for `focus_regained`, then forgets the departure. Nil when no
    /// loss was seen (a return with nothing to describe).
    public mutating func regained(at date: Date) -> [String: String]? {
        guard let start = lostAt else { return nil }
        defer { self = FocusDeparture() }
        var detail = ["away_seconds": String(max(0, Int((date.timeIntervalSince(start)).rounded())))]
        if slept {
            detail["cause"] = Cause.sleep.rawValue
        } else if locked {
            detail["cause"] = Cause.lock.rawValue
        }
        return detail
    }
}
