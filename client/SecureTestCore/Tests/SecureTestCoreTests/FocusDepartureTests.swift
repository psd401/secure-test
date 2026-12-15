import XCTest
@testable import SecureTestCore

final class FocusDepartureTests: XCTestCase {
    private let t0 = Date(timeIntervalSince1970: 1_000)

    func testAPlainDepartureCarriesOnlyTheTimeAway() {
        var d = FocusDeparture()
        d.lost(at: t0)
        XCTAssertEqual(d.regained(at: t0.addingTimeInterval(58.4)), ["away_seconds": "58"])
    }

    func testSleepWinsOverLock() {
        var d = FocusDeparture()
        d.lost(at: t0)
        d.screenLocked()
        d.willSleep()
        XCTAssertEqual(d.regained(at: t0.addingTimeInterval(4)), ["away_seconds": "4", "cause": "sleep"])
    }

    func testALockAloneIsALock() {
        var d = FocusDeparture()
        d.lost(at: t0)
        d.screenLocked()
        XCTAssertEqual(d.regained(at: t0.addingTimeInterval(2)), ["away_seconds": "2", "cause": "lock"])
    }

    func testSleepOutsideADepartureIsIgnoredAndEachReturnStartsClean() {
        var d = FocusDeparture()
        d.willSleep()
        d.screenLocked()
        XCTAssertNil(d.regained(at: t0))
        d.lost(at: t0)
        d.willSleep()
        _ = d.regained(at: t0.addingTimeInterval(10))
        d.lost(at: t0.addingTimeInterval(20))
        XCTAssertEqual(d.regained(at: t0.addingTimeInterval(21)), ["away_seconds": "1"])
        XCTAssertNil(d.regained(at: t0.addingTimeInterval(22)))
    }

    func testALockOrSleepJustBeforeTheLossStillCounts() {
        var d = FocusDeparture()
        d.screenLocked(at: t0)
        d.lost(at: t0.addingTimeInterval(1))
        XCTAssertEqual(d.regained(at: t0.addingTimeInterval(5)), ["away_seconds": "4", "cause": "lock"])
        d.willSleep(at: t0.addingTimeInterval(10))
        d.lost(at: t0.addingTimeInterval(20)) // ten seconds later: not this departure's cause
        XCTAssertEqual(d.regained(at: t0.addingTimeInterval(21)), ["away_seconds": "1"])
    }
}
