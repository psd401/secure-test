import Foundation

/// What the sign-in sheet may load.
///
/// The sheet runs before any secure session, and until this change it allowed
/// every `https` page — Google's sign-in passes through several of its own
/// domains, then ClassLink and its MFA, and that route changes under us. But a
/// student could also follow Google's "Help", "Privacy" or "Terms" links to
/// support pages, Google search and from there the open web, inside the testing
/// app. Even when nothing is under test yet, that is the wrong message.
///
/// The rule separates what the STUDENT does from what the sign-in flow does:
///   - a navigation the flow makes on its own (a redirect, a script) may go to
///     any `https` page, so a new hop on Google's or ClassLink's side never
///     strands a student mid-sign-in;
///   - a form submission is treated the same way: sign-in pages hand off by
///     form (a SAML response auto-posted to the next host, a password or MFA
///     page posting to its verification service), WebKit cannot tell an
///     auto-posted form from one the student sent, and refusing one to a host
///     we did not list would leave the student unable to sign in;
///   - a link the student clicks, Back/Forward, or a new window may go only
///     to a sign-in host, or stay on the page's own host (so an MFA page
///     reached by redirect still works);
///   - Google's own ways out of sign-in (`escapeHosts`: help, policies,
///     search, YouTube) are refused whatever started the navigation, since a
///     scripted link would otherwise pass as part of the flow.
/// The same rules apply in every frame.
///
/// Known gap, accepted: WebKit reports a redirect and a link a page wires up
/// with script (`onclick`, `location.href`) the same way (`.other`), and its
/// public API cannot tell whether the student started one. Treating every
/// `.other` as the student's would refuse the flow's own hops to hosts we
/// cannot list ahead of time — ClassLink's MFA, a new Google step — and leave
/// students unable to sign in. So a scripted link to a host that is neither a
/// sign-in host nor in `escapeHosts` still loads, and so does a form posted
/// to one. Google's known exits are in
/// `escapeHosts`; a refused or unexpected host is logged so the list can grow.
public enum SignInNavigationPolicy {
    public enum Trigger: Equatable, Sendable {
        /// The student clicked a link.
        case link
        /// A form was submitted — by the student or by the page's script.
        /// Allowed like `.flow` (see the type's doc comment).
        case form
        /// Back or Forward.
        case history
        /// A page asked for a new window (loaded in the same sheet if allowed).
        case newWindow
        /// A redirect, a script, a reload: the flow, not the student.
        case flow
    }

    public enum Decision: Equatable, Sendable {
        case allow
        /// Refused; `host` is what was asked for, for the log (no path, no query).
        case refuse(host: String)
    }

    /// The hosts a student may click through to. A host matches itself or any
    /// subdomain (`launchpad.classlink.com` matches `classlink.com`).
    public static let signInHosts: [String] = [
        "accounts.google.com",
        "classlink.com",
    ]

    /// Google pages a sign-in never needs, refused even as a redirect. Exact
    /// hosts only: `accounts.youtube.com` is part of Google's sign-in.
    public static let escapeHosts: [String] = [
        "support.google.com",
        "policies.google.com",
        "www.google.com",
        "google.com",
        "www.youtube.com",
        "youtube.com",
        "m.youtube.com",
    ]

    /// A request for a new window: a link the student clicked with
    /// `target=_blank` (0) is the student's, `.newWindow`; one the page's
    /// script opened is mapped like any other navigation (`trigger`), so a
    /// flow's own popup is `.flow`.
    public static func popupTrigger(navigationType raw: Int) -> Trigger {
        raw == 0 ? .newWindow : trigger(navigationType: raw)
    }

    /// `WKNavigationType`'s raw values, mapped without importing WebKit:
    /// 0 link, 1 form, 2 back/forward, 4 form resubmitted; reload (3) and
    /// other (-1, redirects and scripts) are the flow.
    public static func trigger(navigationType raw: Int) -> Trigger {
        switch raw {
        case 0: return .link
        case 1, 4: return .form
        case 2: return .history
        default: return .flow
        }
    }

    public static func decide(target: URL, trigger: Trigger, currentHost: String?) -> Decision {
        let scheme = target.scheme?.lowercased() ?? ""
        let host = target.host?.lowercased() ?? ""
        if scheme == "about" { return .allow }
        guard scheme == "https", !host.isEmpty else { return .refuse(host: host.isEmpty ? scheme : host) }
        if escapeHosts.contains(host) {
            return .refuse(host: host)
        }
        if trigger == .flow || trigger == .form { return .allow }
        if isSignInHost(host) { return .allow }
        if trigger != .newWindow, let current = currentHost?.lowercased(), !current.isEmpty, current == host {
            return .allow
        }
        return .refuse(host: host)
    }

    /// A page-load error that is not a failed sign-in, so the sheet stays up:
    /// `NSURLErrorCancelled` (-999), a navigation superseded by another; and
    /// WebKit's "frame load interrupted by policy change" (102), reported when
    /// a load is cancelled by a policy decision — this sheet's refusals
    /// (hand-check 2026-12-15: a refused Privacy or Terms link ended sign-in
    /// with "Could not sign in") or any other policy cancel, neither of which
    /// is a failed sign-in.
    public static func isBenignLoadError(domain: String, code: Int) -> Bool {
        (domain == NSURLErrorDomain && code == NSURLErrorCancelled)
            || (domain == "WebKitErrorDomain" && code == 102)
    }

    public static func isSignInHost(_ host: String) -> Bool {
        let host = host.lowercased()
        return signInHosts.contains { host == $0 || host.hasSuffix("." + $0) }
    }
}
