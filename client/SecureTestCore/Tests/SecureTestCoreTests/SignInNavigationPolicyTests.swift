import XCTest
@testable import SecureTestCore

final class SignInNavigationPolicyTests: XCTestCase {
    private func decide(_ url: String, _ trigger: SignInNavigationPolicy.Trigger, from current: String? = "accounts.google.com") -> SignInNavigationPolicy.Decision {
        SignInNavigationPolicy.decide(target: URL(string: url)!, trigger: trigger, currentHost: current)
    }

    func testTheFlowMayRedirectAnywhereOverHTTPS() {
        XCTAssertEqual(decide("https://mfa.example.org/challenge", .flow), .allow)
        XCTAssertEqual(decide("https://accounts.youtube.com/accounts/SetSID", .flow), .allow)
    }

    func testClickingThroughToHelpOrSearchIsRefused() {
        XCTAssertEqual(decide("https://support.google.com/accounts?hl=en", .link), .refuse(host: "support.google.com"))
        XCTAssertEqual(decide("https://policies.google.com/privacy", .link), .refuse(host: "policies.google.com"))
        XCTAssertEqual(decide("https://www.google.com/search?q=x", .form, from: "support.google.com"), .refuse(host: "www.google.com"))
        XCTAssertEqual(decide("https://www.google.com/", .newWindow), .refuse(host: "www.google.com"))
    }

    func testSignInHostsAndTheirSubdomainsAreAllowedForClicks() {
        XCTAssertEqual(decide("https://accounts.google.com/signin/v2/usernamerecovery", .link), .allow)
        XCTAssertEqual(decide("https://launchpad.classlink.com/district", .link), .allow)
        XCTAssertEqual(decide("https://classlink.com/", .form), .allow)
        XCTAssertEqual(decide("https://launchpad.classlink.com/x", .newWindow), .allow)
    }

    func testALookalikeHostIsNotASignInHost() {
        XCTAssertFalse(SignInNavigationPolicy.isSignInHost("evilclasslink.com"))
        XCTAssertFalse(SignInNavigationPolicy.isSignInHost("accounts.google.com.example.org"))
        XCTAssertTrue(SignInNavigationPolicy.isSignInHost("Launchpad.ClassLink.com"))
    }

    func testAClickThatStaysOnTheCurrentHostIsAllowed() {
        // An MFA page reached by redirect keeps working when its own buttons are links.
        XCTAssertEqual(decide("https://mfa.example.org/resend", .link, from: "mfa.example.org"), .allow)
        XCTAssertEqual(decide("https://mfa.example.org/resend", .history, from: "mfa.example.org"), .allow)
        // ...but a new window never rides on the current host.
        XCTAssertEqual(decide("https://mfa.example.org/x", .newWindow, from: "mfa.example.org"), .refuse(host: "mfa.example.org"))
    }

    func testOnlyHTTPSAndAboutLoad() {
        XCTAssertEqual(decide("about:blank", .flow), .allow)
        XCTAssertEqual(decide("http://accounts.google.com/", .link), .refuse(host: "accounts.google.com"))
        XCTAssertEqual(decide("http://example.org/", .flow), .refuse(host: "example.org"))
        XCTAssertEqual(decide("file:///etc/passwd", .flow), .refuse(host: "file"))
    }
}
