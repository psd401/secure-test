import Foundation

/// What the `focus_regained` event says about the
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

    /// A sleep or lock this soon BEFORE the loss still counts as its cause:
    /// the notifications and the loss of focus are not ordered by macOS.
    public static let leadIn: TimeInterval = 3

    private var lostAt: Date?
    private var slept = false
    private var locked = false
    private var lastSleep: Date?
    private var lastLock: Date?

    public init() {}

    public mutating func lost(at date: Date) {
        lostAt = date
        slept = lastSleep.map { date.timeIntervalSince($0) <= Self.leadIn } ?? false
        locked = lastLock.map { date.timeIntervalSince($0) <= Self.leadIn } ?? false
    }

    /// The Mac is going to sleep.
    public mutating func willSleep(at date: Date = Date()) {
        lastSleep = date
        if lostAt != nil { slept = true }
    }

    public mutating func screenLocked(at date: Date = Date()) {
        lastLock = date
        if lostAt != nil { locked = true }
    }

    /// The detail for `focus_regained`, then forgets the departure. Nil when no
    /// loss was seen (a return with nothing to describe).
    public mutating func regained(at date: Date) -> [String: String]? {
        guard let start = lostAt else { return nil }
        defer {
            lostAt = nil
            slept = false
            locked = false
            lastSleep = nil
            lastLock = nil
        }
        var detail = ["away_seconds": String(max(0, Int((date.timeIntervalSince(start)).rounded())))]
        if slept {
            detail["cause"] = Cause.sleep.rawValue
        } else if locked {
            detail["cause"] = Cause.lock.rawValue
        }
        return detail
    }
}
