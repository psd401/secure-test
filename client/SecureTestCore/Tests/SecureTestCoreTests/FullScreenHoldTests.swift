import XCTest
@testable import SecureTestCore

final class FullScreenHoldTests: XCTestCase {
    func testLeavingFullScreenIsRefusedDuringASession() {
        XCTAssertFalse(FullScreenHold.allowsToggle(isFullScreen: true, sessionActive: true))
    }

    func testEnteringFullScreenIsAlwaysAllowed() {
        XCTAssertTrue(FullScreenHold.allowsToggle(isFullScreen: false, sessionActive: true))
        XCTAssertTrue(FullScreenHold.allowsToggle(isFullScreen: false, sessionActive: false))
    }

    func testOutsideASessionTheWindowBehavesNormally() {
        XCTAssertTrue(FullScreenHold.allowsToggle(isFullScreen: true, sessionActive: false))
    }
}
