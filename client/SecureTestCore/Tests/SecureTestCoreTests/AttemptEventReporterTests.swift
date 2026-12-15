import XCTest
@testable import SecureTestCore

/// Slice 92: fire-and-forget event reporting.
///
/// The property under test is the reporter's one rule — a failed post is
/// logged and dropped, never rethrown, never retried, never awaited by the
/// caller. The `report` methods return their `Task` purely so these tests can
/// await completion deterministically; production callers discard it.
final class AttemptEventReporterTests: XCTestCase {

    private final class Recorder: @unchecked Sendable {
        private let lock = NSLock()
        private var _posts: [(AttemptEventKind, [String: String]?)] = []
        private var _logs: [String] = []
        var posts: [(AttemptEventKind, [String: String]?)] {
            lock.lock()
            defer { lock.unlock() }
            return _posts
        }
        var logs: [String] {
            lock.lock()
            defer { lock.unlock() }
            return _logs
        }
        func post(_ kind: AttemptEventKind, _ detail: [String: String]?) {
            lock.lock()
            defer { lock.unlock() }
            _posts.append((kind, detail))
        }
        func log(_ message: String) {
            lock.lock()
            defer { lock.unlock() }
            _logs.append(message)
        }
    }

    func testReportPostsKindAndDetail() async {
        let recorder = Recorder()
        let reporter = AttemptEventReporter(
            log: { recorder.log($0) },
            post: { kind, detail in recorder.post(kind, detail) }
        )

        await reporter.report(.emergencyExit, detail: ["via": "button"]).value

        XCTAssertEqual(recorder.posts.count, 1)
        XCTAssertEqual(recorder.posts[0].0, .emergencyExit)
        XCTAssertEqual(recorder.posts[0].1, ["via": "button"])
        XCTAssertTrue(recorder.logs.isEmpty)
    }

    func testFailedPostIsLoggedAndSwallowed() async {
        let recorder = Recorder()
        let reporter = AttemptEventReporter(
            log: { recorder.log($0) },
            post: { _, _ in throw APIError.refused(status: 400, code: "invalid_body") }
        )

        await reporter.report(.quit).value

        XCTAssertTrue(recorder.posts.isEmpty)
        XCTAssertEqual(recorder.logs.count, 1)
        XCTAssertTrue(recorder.logs[0].contains("quit"), "log should name the lost event")
    }

    /// The lockdown lifecycle maps onto the wire kinds the server accepts,
    /// reasons carried as detail.
    func testSessionEventsMapToWireKinds() async {
        let recorder = Recorder()
        let reporter = AttemptEventReporter(
            log: { recorder.log($0) },
            lockdownFailureDetail: ["os_version": "26.4.1", "model": "Mac15,12"],
            post: { kind, detail in recorder.post(kind, detail) }
        )

        await reporter.report(AssessmentLockdown.SessionEvent.didBegin).value
        await reporter.report(AssessmentLockdown.SessionEvent.didEnd).value
        await reporter.report(AssessmentLockdown.SessionEvent.failedToBegin("no entitlement")).value
        await reporter.report(AssessmentLockdown.SessionEvent.interrupted("dropped")).value

        XCTAssertEqual(recorder.posts.map(\.0), [
            .lockdownBegin, .lockdownEnd, .lockdownFailed, .lockdownInterrupted,
        ])
        XCTAssertEqual(recorder.posts[0].1, nil)
        // Field report 2026-10-08: a failed begin also says which macOS and
        // which Mac; an interruption does not (it is not a start refusal).
        XCTAssertEqual(recorder.posts[2].1, [
            "reason": "no entitlement", "os_version": "26.4.1", "model": "Mac15,12",
        ])
        XCTAssertEqual(recorder.posts[3].1, ["reason": "dropped"])
    }

    /// The real values are well-formed: "major.minor.patch" and a non-empty
    /// model that is not a serial-number-shaped string.
    func testDeviceInfoShape() {
        XCTAssertNotNil(DeviceInfo.osVersion.range(of: #"^\d+\.\d+\.\d+$"#, options: .regularExpression))
        XCTAssertFalse(DeviceInfo.model.isEmpty)
        XCTAssertEqual(Set(DeviceInfo.lockdownFailureDetail.keys), ["os_version", "model"])
    }

    /// Every case the client can send is one the server's contract names —
    /// the two enums were written from the same table and must stay that way.
    func testLifecycleKindRetriesUntilDelivered() async {
        let recorder = Recorder()
        let counter = Counter()
        let reporter = AttemptEventReporter(
            log: { recorder.log($0) },
            retryDelay: { _ in 0 }
        ) { kind, detail in
            if counter.next() < 3 { throw URLError(.notConnectedToInternet) }
            recorder.post(kind, detail)
        }
        await reporter.report(.lockdownBegin).value
        XCTAssertEqual(recorder.posts.count, 1)
        XCTAssertEqual(recorder.posts.first?.0, .lockdownBegin)
        XCTAssertTrue(recorder.logs.contains { $0.contains("delivered on attempt 3") })
    }

    func testLifecycleKindGivesUpAfterTheBudget() async {
        let recorder = Recorder()
        let counter = Counter()
        let reporter = AttemptEventReporter(
            log: { recorder.log($0) },
            retryDelay: { _ in 0 }
        ) { _, _ in
            _ = counter.next()
            throw URLError(.timedOut)
        }
        await reporter.report(.lockdownEnd).value
        XCTAssertEqual(counter.value, 4)
        XCTAssertTrue(recorder.logs.contains { $0.contains("not delivered") })
    }

    func testFocusAndQuitStaySingleShot() async {
        let recorder = Recorder()
        let counter = Counter()
        let reporter = AttemptEventReporter(
            log: { recorder.log($0) },
            retryDelay: { _ in 0 }
        ) { _, _ in
            _ = counter.next()
            throw URLError(.timedOut)
        }
        await reporter.report(.focusLoss).value
        await reporter.report(.quit).value
        XCTAssertEqual(counter.value, 2)
    }

    private final class Counter: @unchecked Sendable {
        private let lock = NSLock()
        private var n = 0
        var value: Int {
            lock.lock()
            defer { lock.unlock() }
            return n
        }
        func next() -> Int {
            lock.lock()
            defer { lock.unlock() }
            n += 1
            return n
        }
    }

    func testWireNamesMatchTheServerContract() {
        XCTAssertEqual(
            Set(AttemptEventKind.allCases.map(\.rawValue)),
            [
                "quit", "emergency_exit", "focus_loss", "focus_regained",
                "lockdown_begin", "lockdown_end", "lockdown_failed", "lockdown_interrupted",
                // Observability slice 4 (D-4). The server's CHECK constraint
                // and ALERT_EVENT_KINDS gained it in the same batch.
                "client_error",
                // Time limit slice 2 (D-2). Slice 1 widened the server's kind
                // CHECK and listed it in the client-postable set in the same
                // batch; `teacher_hand_in`, added by the same migration, is
                // deliberately NOT here — the client can never post it.
                "time_expired",
                // Row CS (D-1 / D-5). Client-postable, like `time_expired`
                // and unlike `teacher_hand_in`.
                "sitting_closed",
                // STT failure visibility (2026-10-01), migration 0049.
                "speech_preflight",
            ]
        )
    }
}

extension AttemptEventReporterTests {
    /// Row CS: the wire name, and the retry budget the lifecycle kinds get —
    /// this is the event that explains an unfinished attempt on the teacher's
    /// timeline, so losing it to a flaky network would be a silent gap.
    func testSittingClosedIsRetriedLikeTheRestOfTheLifecycle() {
        XCTAssertEqual(AttemptEventKind.sittingClosed.rawValue, "sitting_closed")
        XCTAssertTrue(AttemptEventReporter.retriedKinds.contains(.sittingClosed))
    }
}

extension AttemptEventReporterTests {
    /// STT failure visibility: the wire name, and it is retried — it is the
    /// teacher's only sign that speech-to-text never reached the student.
    func testSpeechPreflightIsRetried() {
        XCTAssertEqual(AttemptEventKind.speechPreflight.rawValue, "speech_preflight")
        XCTAssertTrue(AttemptEventReporter.retriedKinds.contains(.speechPreflight))
    }
}

extension AttemptEventReporterTests {
    /// Hardening (2026-12-15): the return is retried (it carries the
    /// departure's length and cause); the loss is not.
    func testFocusRegainedIsRetriedAndFocusLossIsNot() {
        XCTAssertTrue(AttemptEventReporter.retriedKinds.contains(.focusRegained))
        XCTAssertFalse(AttemptEventReporter.retriedKinds.contains(.focusLoss))
    }

    /// A return that fails twice is delivered on the third try — and a loss
    /// reported meanwhile goes out after it, never before (the server pairs
    /// by arrival order).
    func testARetriedReturnStaysAheadOfALaterLoss() async {
        let recorder = Recorder()
        let failures = FailFirst(2, of: .focusRegained)
        let reporter = AttemptEventReporter(
            log: { recorder.log($0) },
            retryDelay: { _ in 1_000_000 }
        ) { kind, detail in
            if failures.shouldFail(kind) { throw URLError(.timedOut) }
            recorder.post(kind, detail)
        }
        let back = reporter.report(.focusRegained, detail: ["away_seconds": "4"])
        let leftAgain = reporter.report(.focusLoss)
        await back.value
        await leftAgain.value
        XCTAssertEqual(recorder.posts.map(\.0), [.focusRegained, .focusLoss])
        XCTAssertEqual(failures.attempts, 3)
    }

    private final class FailFirst: @unchecked Sendable {
        private let lock = NSLock()
        private var left: Int
        private var count = 0
        private let kind: AttemptEventKind
        init(_ n: Int, of kind: AttemptEventKind) {
            left = n
            self.kind = kind
        }
        var attempts: Int {
            lock.lock()
            defer { lock.unlock() }
            return count
        }
        func shouldFail(_ k: AttemptEventKind) -> Bool {
            lock.lock()
            defer { lock.unlock() }
            guard k == kind else { return false }
            count += 1
            if left > 0 {
                left -= 1
                return true
            }
            return false
        }
    }
}
