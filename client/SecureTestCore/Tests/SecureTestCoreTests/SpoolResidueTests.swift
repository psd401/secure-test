import XCTest
import SQLite3
@testable import SecureTestCore

/// Security scan F79: a cleared or purged answer leaves no readable copy in
/// the spool's file or its write-ahead log.
final class SpoolResidueTests: XCTestCase {
    private var path = ""
    private let marker = "RESIDUE-MARKER-7f3a"

    override func setUp() {
        super.setUp()
        path = NSTemporaryDirectory() + "residue-\(UUID().uuidString).sqlite"
    }

    override func tearDown() {
        for suffix in ["", "-wal", "-shm"] {
            try? FileManager.default.removeItem(atPath: path + suffix)
        }
        super.tearDown()
    }

    private func onDisk() -> Bool {
        for suffix in ["", "-wal"] {
            guard let data = FileManager.default.contents(atPath: path + suffix) else { continue }
            if data.range(of: Data(marker.utf8)) != nil { return true }
        }
        return false
    }

    func testClearLeavesNoCopyOnDisk() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "a1", itemID: "i1", responseJSON: "{\"text\":\"\(marker)\"}")
        XCTAssertTrue(onDisk(), "precondition: the answer is on disk while queued")
        try await spool.clear(attemptID: "a1")
        XCTAssertFalse(onDisk())
    }

    func testPurgeLeavesNoCopyOnDisk() async throws {
        let spool = try ResponseSpool(path: path)
        try await spool.enqueue(attemptID: "old", itemID: "i1", responseJSON: "{\"text\":\"\(marker)\"}")
        let removed = try await spool.purge(olderThan: 0, now: Date().addingTimeInterval(60))
        XCTAssertEqual(removed, 1)
        XCTAssertFalse(onDisk())
    }

    func testTransportKeepsNoDiskCache() {
        let configuration = URLSessionTransport.noStoreSession.configuration
        XCTAssertNil(configuration.urlCache)
        XCTAssertEqual(configuration.requestCachePolicy, .reloadIgnoringLocalCacheData)
    }
}

/// F78/F79 upgrade: what an earlier client left behind.
final class SpoolUpgradeScrubTests: XCTestCase {
    private var path = ""
    private let marker = "LEGACY-MARKER-91c2"

    override func tearDown() {
        for suffix in ["", "-wal", "-shm"] {
            try? FileManager.default.removeItem(atPath: path + suffix)
        }
        super.tearDown()
    }

    private func onDisk() -> Bool {
        ["", "-wal"].contains { suffix in
            FileManager.default.contents(atPath: path + suffix)?.range(of: Data(marker.utf8)) != nil
        }
    }

    /// A spool written the old way (no secure_delete) keeps a deleted answer
    /// in its free pages; the first open by this client scrubs it, once.
    func testTheFirstOpenScrubsAnOldSpool() async throws {
        path = NSTemporaryDirectory() + "legacy-\(UUID().uuidString).sqlite"
        do {
            let old = try ResponseSpool(path: path)
            try await old.enqueue(attemptID: "a", itemID: "i", responseJSON: "{\"text\":\"\(marker)\"}")
        }
        // Make it look like an earlier client's file: never scrubbed, and a
        // plain delete with secure_delete off.
        var db: OpaquePointer?
        XCTAssertEqual(sqlite3_open(path, &db), SQLITE_OK)
        sqlite3_exec(db, "PRAGMA secure_delete=OFF; DELETE FROM pending_responses; PRAGMA wal_checkpoint(TRUNCATE); PRAGMA user_version=0;", nil, nil, nil)
        sqlite3_close(db)
        XCTAssertTrue(onDisk(), "precondition: the deleted answer is still in the file")

        _ = try ResponseSpool(path: path)
        XCTAssertFalse(onDisk())
    }

    func testTheTransportUsesTheNoStoreSessionByDefault() {
        XCTAssertTrue(URLSessionTransport().session === URLSessionTransport.noStoreSession)
    }
}
