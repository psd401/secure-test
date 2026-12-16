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
        // A sign-in page's form may post to a verification host we did not
        // list (MFA vendor, SAML hand-off): allowed, like the flow's redirects.
        XCTAssertEqual(decide("https://verify.example-mfa.com/check", .form, from: "launchpad.classlink.com"), .allow)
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

    func testGooglesWaysOutAreRefusedEvenAsPartOfTheFlow() {
        XCTAssertEqual(decide("https://support.google.com/accounts", .flow), .refuse(host: "support.google.com"))
        XCTAssertEqual(decide("https://www.google.com/search?q=x", .flow), .refuse(host: "www.google.com"))
        XCTAssertEqual(decide("https://www.youtube.com/", .flow), .refuse(host: "www.youtube.com"))
        // ...but Google's sign-in hops on youtube.com are not ways out.
        XCTAssertEqual(decide("https://accounts.youtube.com/accounts/SetSID", .flow), .allow)
    }

    func testNavigationTypesMapToTriggers() {
        XCTAssertEqual(SignInNavigationPolicy.trigger(navigationType: 0), .link)
        XCTAssertEqual(SignInNavigationPolicy.trigger(navigationType: 1), .form)
        XCTAssertEqual(SignInNavigationPolicy.trigger(navigationType: 4), .form)
        // Popups: a clicked target=_blank link is the student's; a script's is the flow's.
        XCTAssertEqual(SignInNavigationPolicy.popupTrigger(navigationType: 0), .newWindow)
        XCTAssertEqual(SignInNavigationPolicy.popupTrigger(navigationType: -1), .flow)
        XCTAssertEqual(decide("https://verify.example-mfa.com/", SignInNavigationPolicy.popupTrigger(navigationType: -1)), .allow)
        XCTAssertEqual(decide("https://verify.example-mfa.com/", SignInNavigationPolicy.popupTrigger(navigationType: 0)), .refuse(host: "verify.example-mfa.com"))
        XCTAssertEqual(decide("https://support.google.com/", SignInNavigationPolicy.popupTrigger(navigationType: -1)), .refuse(host: "support.google.com"))
        XCTAssertEqual(SignInNavigationPolicy.trigger(navigationType: 2), .history)
        XCTAssertEqual(SignInNavigationPolicy.trigger(navigationType: 3), .flow)
        XCTAssertEqual(SignInNavigationPolicy.trigger(navigationType: -1), .flow)
    }

    /// Hand-check 2026-12-15: a refused link must not end sign-in.
    func testRefusedAndSupersededLoadsAreNotFailures() {
        XCTAssertTrue(SignInNavigationPolicy.isBenignLoadError(domain: NSURLErrorDomain, code: NSURLErrorCancelled))
        XCTAssertTrue(SignInNavigationPolicy.isBenignLoadError(domain: "WebKitErrorDomain", code: 102))
        XCTAssertFalse(SignInNavigationPolicy.isBenignLoadError(domain: NSURLErrorDomain, code: NSURLErrorNotConnectedToInternet))
        XCTAssertFalse(SignInNavigationPolicy.isBenignLoadError(domain: "WebKitErrorDomain", code: 101))
    }
}
