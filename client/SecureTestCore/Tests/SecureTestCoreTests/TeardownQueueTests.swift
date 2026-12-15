import XCTest
@testable import SecureTestCore

/// Security scan F31: an emergency end, then a confirmed quit before the
/// session confirms it is gone. Both callers must run at DID END — the quit's
/// used to be dropped, so the app neither quit nor went home.
final class TeardownQueueTests: XCTestCase {
    /// A session that confirms its end only when told to.
    private final class LateSession: AssessmentLockdown.Session {
        var onEvent: ((AssessmentLockdown.SessionEvent) -> Void)?
        private(set) var endCount = 0
        func begin() { onEvent?(.didBegin) }
        func end() { endCount += 1 }
        func confirmEnd() { onEvent?(.didEnd) }
    }

    func testASecondTeardownCallerRunsAtTheSameConfirmation() {
        let session = LateSession()
        let subject = AssessmentLockdown(
            timings: .init(watchdog: 300, grace: 20),
            scheduler: ManualLockdownScheduler(),
            backstopScheduler: ManualLockdownScheduler(),
            makeSession: { session }
        )
        subject.begin()

        var emergencyEnd = 0
        var quit = 0
        subject.endBeforeTeardown { emergencyEnd += 1 }
        subject.endBeforeTeardown { quit += 1 }
        XCTAssertEqual(session.endCount, 1, "the session is asked to end once")
        XCTAssertEqual(emergencyEnd + quit, 0, "nothing runs before the confirmation")

        session.confirmEnd()
        XCTAssertEqual(emergencyEnd, 1)
        XCTAssertEqual(quit, 1, "the quit must not be dropped")
        XCTAssertEqual(subject.state, .idle)
    }

    func testTheBackstopRunsEveryWaitingCaller() {
        let session = LateSession()
        let backstop = ManualLockdownScheduler()
        let subject = AssessmentLockdown(
            timings: .init(watchdog: 300, grace: 5),
            scheduler: ManualLockdownScheduler(),
            backstopScheduler: backstop,
            makeSession: { session }
        )
        subject.begin()
        var calls = 0
        subject.endBeforeTeardown { calls += 1 }
        subject.endBeforeTeardown { calls += 1 }
        backstop.advance(by: 5)
        XCTAssertEqual(calls, 2)
    }
}
