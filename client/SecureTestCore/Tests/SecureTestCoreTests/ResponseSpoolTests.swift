import SQLite3
import XCTest
@testable import SecureTestCore

/// Slice 67: the offline spool.
///
/// The property under test throughout is that a student's work survives things
/// the student cannot see going wrong — a dropped network, a crash, a lid
/// closed between rooms. Losing an answer is invisible to them and only
/// surfaces at scoring time, which is far too late to fix.
final class ResponseSpoolTests: XCTestCase {
    private var path = ""

    override func setUp() {
        super.setUp()
        path = NSTemporaryDirectory() + "spool-\(UUID().uuidString).sqlite"
    }

    override func tearDown() {
        for suffix in ["", "-wal", "-shm"] {
            try? FileManager.default.removeItem(atPath: path + suffix)
        }
        super.tearDown()
    }

    private func spool() async throws -> ResponseSpool {
        try ResponseSpool(path: path)
    }

    private let pick = #"{"type":"multiple_choice_single","choice_id":"c1"}"#

    func testQueuesAnAnswer() async throws {
        let spool = try await self.spool()
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)

        let pending = try await spool.pending()
        XCTAssertEqual(pending.count, 1)
        XCTAssertEqual(pending[0].attemptID, "at1")
        XCTAssertEqual(pending[0].responseJSON, pick)
    }

    /// Only the student's latest intent is worth sending. A row per keystroke
    /// would replay their whole edit history at the server, and a retry could
    /// land an earlier answer after a later one.
    func testAnswersReplaceRatherThanAccumulate() async throws {
        let spool = try await self.spool()
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        let second = #"{"type":"multiple_choice_single","choice_id":"c2"}"#
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: second)

        let pending = try await spool.pending()
        XCTAssertEqual(pending.count, 1)
        XCTAssertEqual(pending[0].responseJSON, second)
    }

    func testDifferentItemsQueueSeparately() async throws {
        let spool = try await self.spool()
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        try await spool.enqueue(attemptID: "at1", itemID: "i2", responseJSON: pick)
        let queued = try await spool.count()
        XCTAssertEqual(queued, 2)
    }

    /// A student who answers then clears has, on balance, not answered.
    func testAWithdrawalReplacesAnUnsentAnswer() async throws {
        let spool = try await self.spool()
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        try await spool.enqueueWithdrawal(attemptID: "at1", itemID: "i1")

        let pending = try await spool.pending()
        XCTAssertEqual(pending.count, 1)
        XCTAssertNil(pending[0].responseJSON)
    }

    /// The whole point: the queue is on disk, so the app dying does not take
    /// the student's answers with it.
    func testTheQueueSurvivesTheProcessForgettingAboutIt() async throws {
        do {
            let spool = try await self.spool()
            try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        }
        let reopened = try await self.spool()
        let pending = try await reopened.pending()
        XCTAssertEqual(pending.count, 1)
        XCTAssertEqual(pending[0].responseJSON, pick)
    }

    func testAnswersFlushInTheOrderTheyWereGiven() async throws {
        let spool = try await self.spool()
        for index in 1...3 {
            try await spool.enqueue(attemptID: "at1", itemID: "i\(index)", responseJSON: pick)
        }
        let ids = try await spool.pending().map(\.itemID)
        XCTAssertEqual(ids, ["i1", "i2", "i3"])
    }
}

final class ResponseSpoolFlushTests: XCTestCase {
    private var path = ""

    override func setUp() {
        super.setUp()
        path = NSTemporaryDirectory() + "flush-\(UUID().uuidString).sqlite"
    }

    override func tearDown() {
        for suffix in ["", "-wal", "-shm"] {
            try? FileManager.default.removeItem(atPath: path + suffix)
        }
        super.tearDown()
    }

    private let pick = #"{"type":"multiple_choice_single","choice_id":"c1"}"#

    private func client(_ transport: RecordingTransport) -> APIClient {
        APIClient(
            baseURL: URL(string: "https://design.example")!,
            transport: transport,
            tokens: InMemoryTokenStore(token: "tok"),
        )
    }

    func testASuccessfulFlushClearsTheQueue() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        try await spool.enqueue(attemptID: "at1", itemID: "i2", responseJSON: pick)

        let transport = RecordingTransport(replies: [
            .init(status: 200, body: "{}"), .init(status: 200, body: "{}"),
        ])
        let result = await spool.flush(using: client(transport), only: nil)

        XCTAssertEqual(result, ResponseSpool.FlushResult(sent: 2, remaining: 0))
        XCTAssertEqual(transport.sent.map(\.httpMethod), ["PUT", "PUT"])
        XCTAssertEqual(transport.sent[0].url?.path, "/api/attempts/at1/responses/i1")
    }

    /// Security scan F61: a flush for the attempt on screen sends only that
    /// attempt's rows. Another attempt's row (another student's, on a shared
    /// Mac) is neither sent with this token nor dropped on a refusal.
    func testAFlushScopedToAnAttemptLeavesOtherAttemptsAlone() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "someone-else", itemID: "i1", responseJSON: pick)
        try await spool.enqueue(attemptID: "mine", itemID: "i1", responseJSON: pick)

        // A 404 would drop a row: only "mine" may be tried.
        let transport = RecordingTransport(replies: [.init(status: 404, body: #"{"error":"not_found"}"#)])
        let result = await spool.flush(using: client(transport), only: "mine")

        XCTAssertEqual(transport.sent.map { $0.url?.path }, ["/api/attempts/mine/responses/i1"])
        XCTAssertEqual(result.dropped, 1)
        let left = try await spool.pending().map(\.attemptID)
        XCTAssertEqual(left, ["someone-else"])
    }

    /// The hand-in gate reads `remaining`: another attempt's row, which this
    /// flush may not send, must not count against the attempt on screen.
    func testRemainingCountsOnlyTheScopedAttempt() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "someone-else", itemID: "i1", responseJSON: pick)
        try await spool.enqueue(attemptID: "mine", itemID: "i1", responseJSON: pick)

        let transport = RecordingTransport(replies: [.init(status: 200, body: "{}")])
        let result = await spool.flush(using: client(transport), only: "mine")

        XCTAssertEqual(result, ResponseSpool.FlushResult(sent: 1, remaining: 0))
        let all = try await spool.count()
        XCTAssertEqual(all, 1, "the other attempt's row is still queued")
    }

    func testADeferredFlushScopedToAnAttemptLeavesOtherAttemptsAlone() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "someone-else", itemID: "i1", responseJSON: pick)
        try await spool.enqueue(attemptID: "mine", itemID: "i1", responseJSON: pick)
        // Defer both: the server refuses with sitting_closed.
        let closed = RecordingTransport(replies: [
            .init(status: 409, body: #"{"error":"sitting_closed"}"#),
        ])
        _ = await spool.flush(using: client(closed), only: "someone-else")
        let closed2 = RecordingTransport(replies: [
            .init(status: 409, body: #"{"error":"sitting_closed"}"#),
        ])
        _ = await spool.flush(using: client(closed2), only: "mine")

        let transport = RecordingTransport(replies: [.init(status: 200, body: "{}")])
        let result = await spool.flushDeferred(using: client(transport), only: "mine")

        XCTAssertEqual(transport.sent.map { $0.url?.path }, ["/api/attempts/mine/responses/i1"])
        XCTAssertEqual(result.sent, 1)
        let left = try await spool.pending(includeDeferred: true).map(\.attemptID)
        XCTAssertEqual(left, ["someone-else"])
    }

    func testTheResponseIsWrappedTheWayTheServerExpects() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        let transport = RecordingTransport(status: 200, body: "{}")
        _ = await spool.flush(using: client(transport), only: nil)

        let body = String(data: transport.sent[0].httpBody ?? Data(), encoding: .utf8)
        XCTAssertEqual(body, #"{"response":{"type":"multiple_choice_single","choice_id":"c1"}}"#)
    }

    func testAWithdrawalFlushesAsADelete() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueueWithdrawal(attemptID: "at1", itemID: "i1")
        let transport = RecordingTransport(status: 200, body: "{}")
        let result = await spool.flush(using: client(transport), only: nil)

        XCTAssertEqual(transport.sent[0].httpMethod, "DELETE")
        XCTAssertNil(transport.sent[0].httpBody)
        XCTAssertEqual(result.remaining, 0)
    }

    /// A network failure must leave the work queued. This is the case the spool
    /// exists for.
    func testWorkStaysQueuedWhenTheServerCannotBeReached() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)

        let transport = RecordingTransport(status: 503, body: "{}")
        let result = await spool.flush(using: client(transport), only: nil)

        XCTAssertEqual(result, ResponseSpool.FlushResult(sent: 0, remaining: 1))
        let remaining = try await spool.count()
        XCTAssertEqual(remaining, 1)
    }

    /// Stops at the first failure rather than pressing on: the rest will fail
    /// too, and continuing would deliver later answers before earlier ones.
    func testAFailureStopsTheFlushInsteadOfReorderingAnswers() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        try await spool.enqueue(attemptID: "at1", itemID: "i2", responseJSON: pick)

        let transport = RecordingTransport(replies: [
            .init(status: 503, body: "{}"), .init(status: 200, body: "{}"),
        ])
        let result = await spool.flush(using: client(transport), only: nil)

        XCTAssertEqual(result.sent, 0)
        XCTAssertEqual(transport.sent.count, 1, "must not have tried the second")
        let stillQueued = try await spool.count()
        XCTAssertEqual(stillQueued, 2)
    }

    /// A permanently-rejected entry at the head of the queue would otherwise
    /// block every answer behind it, forever.
    func testAnEntryTheServerWillNeverAcceptIsDropped() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        try await spool.enqueue(attemptID: "at1", itemID: "i2", responseJSON: pick)

        let transport = RecordingTransport(replies: [
            .init(status: 400, body: #"{"error":"response_type_mismatch"}"#),
            .init(status: 200, body: "{}"),
        ])
        let result = await spool.flush(using: client(transport), only: nil)

        XCTAssertEqual(result.sent, 1, "the second entry still went")
        XCTAssertEqual(result.remaining, 0, "the rejected one was not left to block the queue")
        XCTAssertEqual(result.dropped, 1, "finding 10.1: the drop is counted so the host can say so")
        XCTAssertEqual(result.droppedAfterHandIn, 0, "a 400 is not the aftermath of a hand-in")
    }

    /// RD-1 (2026-10-08): a write refused because the attempt is already handed
    /// in is still dropped, and counted apart so the host does not report it as
    /// lost answers.
    func testAnAttemptSubmittedRefusalIsCountedApart() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        try await spool.enqueue(attemptID: "at1", itemID: "i2", responseJSON: pick)

        let transport = RecordingTransport(replies: [
            .init(status: 409, body: #"{"ok":false,"error":"attempt_submitted"}"#),
            .init(status: 400, body: #"{"ok":false,"error":"response_type_mismatch"}"#),
        ])
        let result = await spool.flush(using: client(transport), only: nil)

        XCTAssertEqual(result.dropped, 2)
        XCTAssertEqual(result.droppedAfterHandIn, 1)
        XCTAssertEqual(result.remaining, 0)
    }

    /// Row CS (D-5) as amended for v1.3.4: a 409 `sitting_closed` is the one
    /// refusal that is NOT final. The row is held, not deleted — the same
    /// attempt resumes through the next sitting and the write lands then — and
    /// the flag is still how the host tells "the teacher ended the session"
    /// apart from "the server threw your answers away".
    func testASittingClosedRefusalIsDeferredAndFlagged() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        try await spool.enqueue(attemptID: "at1", itemID: "i2", responseJSON: pick)

        let transport = RecordingTransport(replies: [
            .init(status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#),
            .init(status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#),
        ])
        let result = await spool.flush(using: client(transport), only: nil)

        XCTAssertEqual(transport.sent.count, 2, "a held row must not stop the queue behind it")
        XCTAssertEqual(result.deferred, 2)
        XCTAssertEqual(result.dropped, 0, "nothing was thrown away")
        XCTAssertTrue(result.sittingClosed)

        let stillHere = try await spool.deferredCount()
        XCTAssertEqual(stillHere, 2, "the student's words are still on this Mac")
        XCTAssertEqual(result.remaining, 0, "and out of the normal queue's way")
    }

    /// The normal queue must not see a held row: trying it every flush would
    /// refuse it every flush, for as long as the sitting stays shut.
    func testPendingHidesADeferredRowUnlessAskedForIt() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        _ = await spool.flush(using: client(RecordingTransport(
            status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#
        )), only: nil)

        let normal = try await spool.pending()
        XCTAssertTrue(normal.isEmpty)
        let everything = try await spool.pending(includeDeferred: true)
        XCTAssertEqual(everything.map(\.itemID), ["i1"])
    }

    /// A held row is out of the way, not in front: later answers still go.
    func testALaterAnswerFlushesPastADeferredRow() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        _ = await spool.flush(using: client(RecordingTransport(
            status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#
        )), only: nil)

        try await spool.enqueue(attemptID: "at1", itemID: "i2", responseJSON: pick)
        let transport = RecordingTransport(status: 200, body: "{}")
        let result = await spool.flush(using: client(transport), only: nil)

        XCTAssertEqual(result.sent, 1)
        XCTAssertEqual(transport.sent.count, 1, "only the new row was tried")
        XCTAssertEqual(transport.sent[0].url?.path, "/api/attempts/at1/responses/i2")
        let held = try await spool.deferredCount()
        XCTAssertEqual(held, 1, "the held row is untouched")
    }

    /// The student typed again, so the held copy is stale. The upsert replaces
    /// it AND clears the mark — the fresh words flush like anything else.
    func testANewerAnswerReplacesADeferredRowAndClearsTheMark() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        _ = await spool.flush(using: client(RecordingTransport(
            status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#
        )), only: nil)

        let second = #"{"type":"multiple_choice_single","choice_id":"c2"}"#
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: second)
        let held = try await spool.deferredCount()
        XCTAssertEqual(held, 0, "the newer write cleared the hold")

        let transport = RecordingTransport(status: 200, body: "{}")
        let result = await spool.flush(using: client(transport), only: nil)
        XCTAssertEqual(result.sent, 1)
        let body = String(data: transport.sent[0].httpBody ?? Data(), encoding: .utf8)
        XCTAssertEqual(body, #"{"response":{"type":"multiple_choice_single","choice_id":"c2"}}"#)
    }

    /// A withdrawal is a write like any other, so it clears the hold too.
    func testAWithdrawalReplacesADeferredRow() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        _ = await spool.flush(using: client(RecordingTransport(
            status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#
        )), only: nil)

        try await spool.enqueueWithdrawal(attemptID: "at1", itemID: "i1")

        let held = try await spool.deferredCount()
        XCTAssertEqual(held, 0)
        let queued = try await spool.pending()
        XCTAssertEqual(queued.count, 1)
        XCTAssertNil(queued[0].responseJSON)
    }

    /// The point of the whole slice: the next sitting takes the words.
    func testFlushDeferredSendsTheHeldRowAndClearsIt() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        _ = await spool.flush(using: client(RecordingTransport(
            status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#
        )), only: nil)

        let transport = RecordingTransport(status: 200, body: "{}")
        let result = await spool.flushDeferred(using: client(transport), only: nil)

        XCTAssertEqual(result.sent, 1)
        XCTAssertEqual(transport.sent[0].url?.path, "/api/attempts/at1/responses/i1")
        let held = try await spool.deferredCount()
        XCTAssertEqual(held, 0)
        let left = try await spool.pending(includeDeferred: true)
        XCTAssertTrue(left.isEmpty, "sent rows leave the spool")
    }

    /// The retry pass touches only held rows — a fresh answer waiting on the
    /// network is the normal flush's business.
    func testFlushDeferredLeavesTheNormalQueueAlone() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        _ = await spool.flush(using: client(RecordingTransport(
            status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#
        )), only: nil)
        try await spool.enqueue(attemptID: "at1", itemID: "i2", responseJSON: pick)

        let transport = RecordingTransport(status: 200, body: "{}")
        let result = await spool.flushDeferred(using: client(transport), only: nil)

        XCTAssertEqual(result.sent, 1)
        XCTAssertEqual(transport.sent.count, 1)
        XCTAssertEqual(transport.sent[0].url?.path, "/api/attempts/at1/responses/i1")
        XCTAssertEqual(result.remaining, 1, "i2 is still queued for the normal flush")
    }

    /// D-5: the teacher handed the attempt in while the words were held. Their
    /// copy is the one that counts, so the held row is dropped rather than
    /// resurrected.
    func testADeferredRowIsDroppedIfTheAttemptWasHandedInMeanwhile() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        _ = await spool.flush(using: client(RecordingTransport(
            status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#
        )), only: nil)

        let result = await spool.flushDeferred(using: client(RecordingTransport(
            status: 409, body: #"{"ok":false,"error":"attempt_submitted"}"#
        )), only: nil)

        XCTAssertEqual(result.dropped, 1)
        XCTAssertEqual(result.deferred, 0)
        XCTAssertFalse(result.sittingClosed)
        let left = try await spool.pending(includeDeferred: true)
        XCTAssertTrue(left.isEmpty)
    }

    /// Still shut (a join into another closed sitting, an expiry between the
    /// two): the row stays held for the sitting after that, and the retry does
    /// NOT end the session the student has just joined.
    func testASecondSittingClosedOnTheRetryKeepsTheRowDeferred() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        _ = await spool.flush(using: client(RecordingTransport(
            status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#
        )), only: nil)

        let result = await spool.flushDeferred(using: client(RecordingTransport(
            status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#
        )), only: nil)

        XCTAssertEqual(result.deferred, 1)
        XCTAssertEqual(result.dropped, 0)
        XCTAssertFalse(result.sittingClosed, "the retry must not send the student home")
        let held = try await spool.deferredCount()
        XCTAssertEqual(held, 1)
    }

    /// D-6: no new lifetime. A held row is a row, and the 24-hour purge takes
    /// it like any other — by then the teacher has handed the attempt in.
    func testPurgeTakesADeferredRowLikeAnyOther() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "yesterday", itemID: "i1", responseJSON: pick)
        _ = await spool.flush(using: client(RecordingTransport(
            status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#
        )), only: nil)

        let removed = try await spool.purge(
            keeping: "current",
            now: Date().addingTimeInterval(25 * 3600)
        )

        XCTAssertEqual(removed, 1)
        let left = try await spool.pending(includeDeferred: true)
        XCTAssertTrue(left.isEmpty)
    }

    /// And not before then — it is still the only copy of the student's words.
    func testPurgeKeepsAFreshDeferredRow() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "earlier-today", itemID: "i1", responseJSON: pick)
        _ = await spool.flush(using: client(RecordingTransport(
            status: 409, body: #"{"ok":false,"error":"sitting_closed"}"#
        )), only: nil)

        let removed = try await spool.purge(
            keeping: "current",
            now: Date().addingTimeInterval(6 * 3600)
        )

        XCTAssertEqual(removed, 0)
        let held = try await spool.deferredCount()
        XCTAssertEqual(held, 1)
    }

    /// The additive migration: an existing spool file (created before the
    /// column existed) opens, migrates and keeps its rows; a re-open is a
    /// no-op.
    func testTheDeferredColumnMigrationIsIdempotent() async throws {
        // The v1.3.3 shape, written by hand: no `deferred_at`.
        var handle: OpaquePointer?
        XCTAssertEqual(
            sqlite3_open_v2(path, &handle, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, nil),
            SQLITE_OK
        )
        XCTAssertEqual(
            sqlite3_exec(
                handle,
                """
                CREATE TABLE pending_responses (
                  attempt_id TEXT NOT NULL,
                  item_id    TEXT NOT NULL,
                  payload    TEXT,
                  queued_at  REAL NOT NULL,
                  PRIMARY KEY (attempt_id, item_id)
                );
                """,
                nil, nil, nil
            ),
            SQLITE_OK
        )
        sqlite3_close_v2(handle)

        do {
            let spool = try ResponseSpool(path: path)
            try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        }
        do {
            let reopened = try ResponseSpool(path: path)
            let queued = try await reopened.pending()
            XCTAssertEqual(queued.count, 1, "re-opening must not throw or lose rows")
        }
        let again = try ResponseSpool(path: path)
        let held = try await again.deferredCount()
        XCTAssertEqual(held, 0)
    }

    /// Any other permanent refusal must NOT read as a closed sitting — it is
    /// the `responses_dropped` error path, not the way home.
    func testAnotherPermanentRefusalDoesNotFlagTheSitting() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)

        let transport = RecordingTransport(replies: [
            .init(status: 409, body: #"{"ok":false,"error":"attempt_submitted"}"#),
        ])
        let result = await spool.flush(using: client(transport), only: nil)

        XCTAssertEqual(result.dropped, 1)
        XCTAssertFalse(result.sittingClosed)
    }

    /// The mapping itself, so the app's 409 handling has one place to read it.
    func testTheSittingClosedErrorCodeMapping() {
        XCTAssertTrue(APIError.refused(status: 409, code: "sitting_closed").isSittingClosed)
        XCTAssertFalse(APIError.refused(status: 409, code: "attempt_submitted").isSittingClosed)
        XCTAssertFalse(APIError.refused(status: 409, code: "time_expired").isSittingClosed)
        XCTAssertFalse(APIError.refused(status: 409, code: nil).isSittingClosed)
        XCTAssertFalse(APIError.notAuthenticated.isSittingClosed)
    }

    /// The bundle fetch tells a handed-in attempt apart from a failed fetch
    /// (server SEC-01 answers 409 `attempt_submitted` on delivery).
    func testTheAttemptSubmittedErrorCodeMapping() {
        XCTAssertTrue(APIError.refused(status: 409, code: "attempt_submitted").isAttemptSubmitted)
        XCTAssertFalse(APIError.refused(status: 409, code: "sitting_closed").isAttemptSubmitted)
        XCTAssertFalse(APIError.refused(status: 409, code: "time_expired").isAttemptSubmitted)
        XCTAssertFalse(APIError.refused(status: 409, code: nil).isAttemptSubmitted)
        XCTAssertFalse(APIError.notAuthenticated.isAttemptSubmitted)
    }

    func testRetryableStatusesAreNotDropped() async throws {
        for status in [408, 429] {
            let spoolPath = NSTemporaryDirectory() + "retry-\(status)-\(UUID().uuidString).sqlite"
            defer { try? FileManager.default.removeItem(atPath: spoolPath) }

            let spool = try ResponseSpool(path: spoolPath)
            try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
            let result = await spool.flush(using: client(RecordingTransport(status: status, body: "{}")), only: nil)
            // The server explicitly asked for a retry, so the answer is kept.
            XCTAssertEqual(result.remaining, 1, "status \(status) must be retried")
            XCTAssertEqual(result.dropped, 0)
        }
    }

    func testPermanenceRule() {
        XCTAssertTrue(ResponseSpool.isPermanent(400))
        XCTAssertTrue(ResponseSpool.isPermanent(404))
        XCTAssertTrue(ResponseSpool.isPermanent(409))
        XCTAssertFalse(ResponseSpool.isPermanent(408))
        XCTAssertFalse(ResponseSpool.isPermanent(429))
        XCTAssertFalse(ResponseSpool.isPermanent(500))
        XCTAssertFalse(ResponseSpool.isPermanent(503))
    }
}

/// Slice 73: clearing an attempt's queue once the server has the answers.
final class ResponseSpoolClearTests: XCTestCase {
    private var path = ""

    override func setUp() {
        super.setUp()
        path = NSTemporaryDirectory() + "clear-\(UUID().uuidString).sqlite"
    }

    override func tearDown() {
        for suffix in ["", "-wal", "-shm"] {
            try? FileManager.default.removeItem(atPath: path + suffix)
        }
        super.tearDown()
    }

    private let pick = #"{"type":"multiple_choice_single","choice_id":"c1"}"#

    func testClearingRemovesOnlyThatAttemptsWork() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)
        try await spool.enqueue(attemptID: "at1", itemID: "i2", responseJSON: pick)
        try await spool.enqueue(attemptID: "at2", itemID: "i1", responseJSON: pick)

        try await spool.clear(attemptID: "at1")

        let remaining = try await spool.pending()
        XCTAssertEqual(remaining.count, 1)
        XCTAssertEqual(remaining[0].attemptID, "at2")
    }

    func testClearingAnAttemptWithNothingQueuedIsFine() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.clear(attemptID: "never-seen")
        let count = try await spool.count()
        XCTAssertEqual(count, 0)
    }

    /// The residue this removes is only residue once the server HAS the work.
    /// A student who never gets back online must keep theirs — clearing on any
    /// other path would destroy the only copy.
    func testClearingIsNotWiredToFailure() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "at1", itemID: "i1", responseJSON: pick)

        let transport = RecordingTransport(status: 503, body: "{}")
        let client = APIClient(
            baseURL: URL(string: "https://design.example")!,
            transport: transport,
            tokens: InMemoryTokenStore(token: "tok"),
        )
        _ = await spool.flush(using: client, only: nil)

        let survived = try await spool.count()
        XCTAssertEqual(survived, 1, "a failed flush must never clear the queue")
    }
}

/// Client hygiene (2026-09-15, audit #17): `responses.sqlite` holds plaintext
/// answers, and before the purge an abandoned attempt left the previous
/// student's work readable by the next person to use a shared lab Mac.
///
/// The property under test is the balance the purge has to strike: a row is
/// deleted the moment the server takes it, so everything still spooled is
/// UNSENT — the offline case (finding 10.7) where the spool is the only copy
/// there is. Deleting by attempt alone would destroy a student's work; the
/// purge deletes another attempt's rows only once they are stale.
extension ResponseSpoolTests {
    private var answer: String { #"{"type":"short_text","text":"42"}"# }

    func testPurgeKeepsTheAttemptOnScreenHoweverOldItIs() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "current", itemID: "i1", responseJSON: answer)

        // A week later, still the attempt on screen.
        let removed = try await spool.purge(
            keeping: "current",
            now: Date().addingTimeInterval(7 * 24 * 3600)
        )

        XCTAssertEqual(removed, 0)
        let survived = try await spool.count()
        XCTAssertEqual(survived, 1, "the attempt being sat must never be purged")
    }

    func testPurgeRemovesAnotherAttemptsStaleRows() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "yesterday", itemID: "i1", responseJSON: answer)
        try await spool.enqueue(attemptID: "yesterday", itemID: "i2", responseJSON: answer)
        try await spool.enqueue(attemptID: "current", itemID: "i1", responseJSON: answer)

        let removed = try await spool.purge(
            keeping: "current",
            now: Date().addingTimeInterval(25 * 3600)
        )

        XCTAssertEqual(removed, 2)
        let left = try await spool.pending()
        XCTAssertEqual(left.map(\.attemptID), ["current"])
    }

    /// A student who lost Wi-Fi yesterday afternoon and comes back this
    /// morning still hands in. Under the 24-hour floor nothing goes, whoever
    /// the row belongs to.
    func testPurgeKeepsAnotherAttemptsFreshUnsentRows() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "earlier-today", itemID: "i1", responseJSON: answer)

        let removed = try await spool.purge(
            keeping: "current",
            now: Date().addingTimeInterval(6 * 3600)
        )

        XCTAssertEqual(removed, 0)
        let survived = try await spool.count()
        XCTAssertEqual(survived, 1, "an unsent row younger than a day is still a student's only copy")
    }

    /// The launch and entry-screen call sites: no attempt is on screen, so
    /// every stale row goes and every fresh one stays.
    func testPurgeWithNoAttemptOnScreenTakesEveryStaleRow() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "a", itemID: "i1", responseJSON: answer)
        try await spool.enqueue(attemptID: "b", itemID: "i1", responseJSON: answer)

        let removed = try await spool.purge(
            keeping: nil,
            now: Date().addingTimeInterval(25 * 3600)
        )

        XCTAssertEqual(removed, 2)
        let survived = try await spool.count()
        XCTAssertEqual(survived, 0)
    }

    func testPurgeKeepsAWithdrawalLikeAnyOtherRow() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueueWithdrawal(attemptID: "current", itemID: "i1")

        let removed = try await spool.purge(
            keeping: "current",
            now: Date().addingTimeInterval(25 * 3600)
        )

        XCTAssertEqual(removed, 0)
        let survived = try await spool.count()
        XCTAssertEqual(survived, 1)
    }
}
