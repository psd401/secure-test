import XCTest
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
