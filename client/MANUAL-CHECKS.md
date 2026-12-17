# Manual lockdown checks

The list a person runs by hand, because nothing here can be verified in this
repo's test suite.

Everything in `SecureTestCore` is covered by `swift test`. What is NOT, and
cannot be, is the AppKit and WebKit surface: drag destinations, Touch Bar,
auxiliary web views, file pickers, and the menu bar all need a running window
server and a human doing the gesture. Headless Chrome and Playwright both hang
in this environment (ADR 0013), so there is no automated substitute available —
which is exactly why PoC-B verified its own hardening this way
(`poc-b-test-loop/RESULTS.md`, "Verification results") and why these items sat
untested for as long as they did.

Run against a debug build:

```bash
cp SecureTestCore/Tests/SecureTestCoreTests/Fixtures/delivery-bundle.json \
  ~/Library/Containers/net.psd401.securetest.client/Data/
./SecureTest.app/Contents/MacOS/SecureTest --bundle \
  ~/Library/Containers/net.psd401.securetest.client/Data/delivery-bundle.json
```

The copy is not optional for the ARGV path (found 2026-08-27): the app is
sandboxed (added with Google sign-in), and `files.user-selected.read-only`
covers open-panel picks, not argv paths — a repo-relative `--bundle` fails with
`could not read bundle`. The app's own container is the one place an argv path
is readable. **File → Open Test Bundle… (Cmd-O) is the way in from anywhere
else** — launch with no arguments and pick the fixture straight out of the
repo; rows under "File → Open Test Bundle" below.

Watch stderr — every refusal below logs a `[security]` line, so a check that
passes silently has not actually been exercised.

## Ported from PoC-B, already verified there

| Check | Expected |
|---|---|
| Right-click on plain page area | No menu |
| Right-click in a text field | No menu, no Autofill |
| Right-click on selected text | No menu, no Services |
| Drag the page's own text out to Finder or another app | Nothing drags |
| Cmd-Q | Quits |

## Slice 72 — closed but never verified by hand

| Check | Expected |
|---|---|
| Drag a file from Finder onto the page | Refused; no drop indicator appears |
| Drag selected text from another app onto an answer field | Refused |
| Touch Bar (or the Touch Bar simulator) with a text field focused | No suggestions, emoji or app controls |
| A page that calls `window.open` | `BLOCKED attempt to open a second web view` |
| A page containing `<input type="file">`, clicked | `BLOCKED file picker request`; no panel |
| A page that calls `alert()` / `confirm()` / `prompt()` | Dismissed, `BLOCKED js …` logged, no modal |

## Clipboard policy (slice 69)

Run twice: once with an assessment whose `allow_clipboard` is false, once true.

| Check | Locked | Permitted |
|---|---|---|
| Cmd-C on selected stem text | Nothing copied | Copies |
| Cmd-V into an answer field | Nothing pasted | Pastes |
| Edit menu | Cut/Copy/Paste greyed | Enabled |
| Edit menu with a text field focused | Still greyed | Enabled |

The last row is the one that matters. AppKit re-enables those items from the
responder chain the moment a text field takes focus unless `autoenablesItems` is
off, which is precisely when a student would try.

## Sign-in (slice 80) — cannot be verified here; nine rows verified by hand 2026-08-27

**2026-08-27:** first live run on James's PSD Mac against a local design tool,
with the real native client id (GCP `psd-applications`, "secure-test macOS
client", bundle id `net.psd401.securetest.client`) and a `psd401.net` staff
account, then the remaining rows in a second pass the same afternoon. Rows
marked ✅ below were observed; the rest are still unverified. Two things the
table did not anticipate: Google's consent screen for this project is
**Internal**, so a personal Gmail is refused by Google before our domain
check runs; and after a relaunch the status reads "Signed in" with no email
(see "Still open").
One defect found on the way: the sandboxed app had no
`com.apple.security.network.client` entitlement, so the token exchange to
`oauth2.googleapis.com` failed with `NSURLErrorDomain -1003` ("hostname could
not be found") — the sheet itself worked because `ASWebAuthenticationSession`
is out-of-process. Fixed by `ENABLE_OUTGOING_NETWORK_CONNECTIONS = YES` in
both configurations.

`GoogleSignInFlow` (URL building, PKCE, state/nonce, token exchange, the
design-tool exchange) is covered by `swift test`. The sheet itself —
`ASWebAuthenticationSession` in `GoogleAuthPresenter` — needs a window
server and a Google account, so every row below is unverified until someone
runs it. Needs `SECURE_TEST_GOOGLE_CLIENT_ID` (the native client's id) and a
design tool whose `OIDC_AUDIENCE` lists that id (slice 77).

```bash
SECURE_TEST_GOOGLE_CLIENT_ID=<native-client-id> SECURE_TEST_SERVER=http://localhost:3000 \
  ./SecureTest.app/Contents/MacOS/SecureTest
```

| Check | Expected |
|---|---|
| Launch with no client id | ✅ 2026-08-27 — No sign-in button (and no sign-out); stderr `no SECURE_TEST_GOOGLE_CLIENT_ID — sign-in button hidden`. Code field and Join were enabled because the Keychain still held the JWT from the previous Google sign-in — the same "seeded" case as `--token`; status read "Signed in" with no email |
| Launch with a client id, nothing in the Keychain | ✅ 2026-08-27 — "Sign in with Google" shown; code field and Join disabled; status says to sign in first |
| Click sign in | ✅ 2026-08-27 — A system sheet opens on Google's sign-in page, not Safari; stderr logs `sign-in: opening accounts.google.com …` |
| Close the sheet | ✅ 2026-08-27 — "Sign-in was cancelled."; button re-enabled; stderr `sign-in failed: cancelled` |
| Sign in with a `@edtools.psd401.net` student account | ✅ 2026-08-29 — real Google account `<demo-student-A>@edtools.psd401.net` (a PowerSchool demo student, seeded into the local dev roster's section 5001 — see "2026-08-29 student-account run" below): the sheet closed, status "Signed in as <demo-student-A>@edtools.psd401.net", code field enabled; stderr `sign-in: session minted for role student` → `signed in as role student` → `my-sittings: 1 row(s)`; server `POST /api/auth/exchange 200`. Quit + relaunch came up signed in with the email, no sheet, straight to `my-sittings: 1 row(s)` (Keychain JWT) |
| Sign in with a `@psd401.net` staff account | ✅ 2026-08-27 — "Signed in as <email>", code field enabled; server log `POST /api/auth/exchange 200`, client log `session minted for role staff`. (The 403 at join not yet tried.) |
| Sign in with a personal Gmail account | ⚠️ 2026-08-27 — **Google refused it first**: the sheet showed "Access blocked: Peninsula School District Applications can only be used within its organization" (consent screen is Internal), closing it logged `sign-in failed: cancelled`. Our own "That Google account cannot be used here…" path never ran and stays unverified; the outcome is stricter, not weaker |
| Student account, Workspace has NOT trusted the app | ✅ 2026-08-29 — **did not occur**: the Internal consent screen admits the `edtools.psd401.net` secondary domain; no admin-approval page, no `access_denied`, on either of two student accounts. ADR 0017 "Depends on" #2 is answered YES. The refusal path itself therefore stays unobserved (as with the Gmail row: Google's own block is the stricter outcome) |
| Quit, relaunch | ✅ 2026-08-27 — Still signed in, no sheet; Join with the staff session then failed with the expected 403 ("tell your teacher" message; stderr `join failed: refused(status: 403 …)`). **But** the status read "Signed in" without the email — fixed in code the same day (email now read from the stored JWT's claims); re-run verified below |
| Quit, relaunch after the fix above | ✅ 2026-08-27 — "Signed in as <email>" with only the Keychain JWT to read it from; the email now comes from the stored session JWT's claims, not the exchange response. (First attempt showed no email because a stale pre-fix binary from another checkout was launched — three DerivedData builds existed; check the build path before concluding a regression) |
| Sign out | ✅ 2026-08-27 — Button back to "Sign in with Google"; code field disabled; stderr `signed out`; a relaunch after signing out came up signed-out (Keychain cleared) |
| Sign in as student A, sign out, sign in as student B | ✅ 2026-08-29 — A = `<demo-student-A>@…` (had already joined + handed in), Sign out → stderr `signed out`, button back to "Sign in with Google"; sign in as B = `<demo-student-B>@…` → the sheet again (ephemeral session: no silent reuse of A), `session minted for role student` (second `POST /api/auth/exchange 200`), `my-sittings: 1 row(s)`; B then joined the same sitting and got its own attempt `d90e2ac3…` (A's `ae4bca27…` stayed submitted) |

## Sign-in re-run (UX pass 2 slice 9 — WKWebView presenter) — ALL ROWS CLOSED 2026-08-31

**Decision (James, 2026-08-31): sign-in failures return silently to the
sign-in prompt.** Every failure path lands back on "Sign in with your school
Google account first." because `refreshSignInState()` overwrites the status
label after `startSignIn`'s error copy is set — reviewed and kept as-is: for
a cancel it is the better message, and for real failures "try again / tell
your teacher" is what happens anyway; diagnostics stay in stderr. Cost
accepted: the dedicated `account_not_allowed` copy never shows — a
wrong-account loop would be silent on screen. If that surfaces in the pilot,
the fix is reordering the two statements in
`SessionEntryViewController.startSignIn`.

The ✅ rows above describe the retired system sheet
(`ASWebAuthenticationSession`). Slice 9 replaced it with our own sheet — a
plain `WKWebView` on `WKWebsiteDataStore.nonPersistent()`, fresh per attempt
(`WebViewAuthPresenter`) — because a lingering Google session in the
AuthenticationServices daemon's store survived `prompt=login` and every
ephemeral setting. The rows below re-verify the surface on the new presenter.
Launch as for slice 80 (or `client/scripts/launch-client.ts`).

**Row 1 is the gate for the whole slice**: Google refuses OAuth in web views
it recognises as embedded ("disallowed_useragent" / "this browser or app may
not be secure"), keyed on the user agent; the presenter ships a Safari-shaped
`applicationNameForUserAgent` to avoid that. If row 1 fails, stop — the slice
reverts in one commit and the fallback (system browser + loopback redirect)
becomes its own proposal.

**2026-08-31 (James):** one launch of the freshly built app (the real code is
in `SecureTest.debug.dylib` — the outer binary is Xcode's launcher stub, so
verify a build by grepping the dylib, not `Contents/MacOS/SecureTest`),
local dev server, real Google accounts `<demo-student-C>@…` and `<demo-student-B>@…`. Full
stderr in `~/securetest-student.log`.

| Check | Expected |
|---|---|
| Click Sign in | ✅ 2026-08-31 — **Gate row PASSED**: our sheet opened on Google's real sign-in page; no "disallowed_useragent" / "this browser or app may not be secure" on any of four authorize round-trips. The Safari-shaped UA holds (for now — Google-side detection can still tighten) |
| Cancel button; Esc | ✅ 2026-08-31 — twice: sheet closed, button re-enabled, stderr `sign-in failed: cancelled` ×2. (The "Sign-in was cancelled." copy does NOT appear on screen — the refresh prompt replaces it; per the decision above that's the intended message) |
| Student sign-in | ✅ 2026-08-31 — `<demo-student-C>@…`: email AND password demanded (James), sheet closed, stderr `session minted for role student`; every authorize line shows `prompt=login` by value |
| Sign out → Sign in again, same app run | ✅ 2026-08-31 — covered by the A→B run below: after `signed out`, the next Sign in went through a full fresh authorize with credentials demanded — no chooser pre-filled, no one-click account |
| Sign out, quit, relaunch, sign in | ✅ 2026-08-31 (in-memory build) — relaunch came up signed out (no purge line: the sign-out had already cleared the legacy row); sign-in as `<demo-student-A>@…` demanded full credentials. **The sign-in traversed Google → ClassLink SSO + MFA entirely inside the sheet and completed** — evidence for the no-hostname-allowlist policy (a Google-only list would have broken PSD sign-in), and it means students hit ClassLink + MFA at every launch now, accepted under 1.1 |
| Quit + relaunch while signed in | ~~Still signed in from the Keychain, no sheet~~ ✅ 2026-08-31 on the Keychain build (relaunch fetched sittings straight away, no authorize line) — then **SUPERSEDED the same day**: James decided a fresh sign-in must be forced every launch, so the session store went in-memory (`InMemoryTokenStore`; `KeychainTokenStore` deleted, legacy row purged at startup). New expectation: relaunch comes up **signed out**, sign-in demanded — see the row below |
| Quit + relaunch while signed in (in-memory store) | ✅ 2026-08-31 — signed in as `<demo-student-A>@…` at quit; relaunch came up **signed out** (stderr: no sittings fetch, no authorize line, no seeded token). James confirmed "Sign in with Google" on screen. The `legacy keychain session token purged` line stays unobserved (every quit so far followed a sign-out, which had already cleared the row) — it needs a Mac that quit an OLD build while signed in |
| A signs in, signs out; B signs in | ✅ 2026-08-31 — A = `<demo-student-C>@…` signed out (`signed out`), B = `<demo-student-B>@…` minted on its own fresh authorize (`session minted for role student` again); credentials demanded both times (James); no trace of A in B's flow |
| Cmd-Q with the sheet open | ❌ 2026-08-31 — beeped on every sign-in page (Google, ClassLink, MFA); James had to complete sign-in to reach a screen where Cmd-Q worked. Cause: with the sheet's WKWebView as first responder, WebKit consumes Cmd-key equivalents ahead of the main menu (same family as the Cmd-E beep finding), so the nil-target Quit item never fires. **FIXED same day**: `AuthSheetWindow.performKeyEquivalent` catches Cmd-Q before the web view → cancels the sheet → `NSApp.terminate(nil)` (the lockdown guard in `applicationShouldTerminate` still runs). Re-test ✅ 2026-08-31 — quit cleanly from the open sheet (James); relaunch came up signed out |
| Cmd-V into Google's password field | ✅ 2026-08-31 — pasted (James), during the `<demo-student-A>@…` sign-in |
| Staff account with 2FA/passkey | ✅ 2026-08-31 — James signed in with MFA completing inside the sheet. **No passkeys are tied to PSD Google accounts**, so the WKWebView no-platform-authenticator risk is moot for this district. (Student sign-ins also traverse ClassLink + MFA — second-factor rendering is exercised on every flow) |
| (optional) `kill -9` the SecureTest "Web Content" process mid-sheet | ✅ 2026-08-31 — killed the sheet's WebContent process (identified by PID diff against a pre-sheet snapshot): sheet closed, app survived, button re-enabled, stderr `sign-in failed: webContentProcessTerminated`. On screen the app returns to the sign-in prompt (the "Could not sign in" copy is replaced by the refresh prompt — the decision above) |

## "Your tests" list (slice 84) — needs a window server and the dev roster

The list logic (`MySittings` decoding, `SittingRowModel` states and wording,
the authenticated GET) is covered by `swift test`; the wire shape was also
checked live against the dev server's seeded roster with a minted student JWT
(2026-08-27). What needs eyes is the layout and the join-from-row flow:

```bash
SECURE_TEST_TOKEN=$(cat dev-student-token.txt) SECURE_TEST_SERVER=http://localhost:3000 \
  ./SecureTest.app/Contents/MacOS/SecureTest
```

| Check | Expected |
|---|---|
| Launch signed in as a rostered student | ✅ 2026-08-27 (Ada Fixture, minted JWT, seeded dev roster) — "Your tests" lists their open sittings, newest first; stderr `my-sittings: 1 row(s)` |
| Row content | ✅ 2026-08-27 — Assessment name; section label (or scope wording) — teacher email · "closes <time>". **Since 10.5 (2026-08-29) the detail leads with the sitting code**: ✅ 2026-08-29 (screen capture) — `DBXQVU · Assigned to you — <the lead teacher's email, truncated>…`, "Done ✓" at right. **Layout note:** the 250-px detail now truncates the teacher and drops "closes <time>" on this row; the code survives (the point), the expiry does not — a second line or a wider row is a UX-pass-1 item |
| Row with no attempt | ✅ 2026-08-27 — **Join** landed in the assessment with no code typed (5-item seed, code 82X6S4 never entered) |
| Row with an in-progress attempt | ✅ 2026-08-27 — **Resume** resumed the same attempt id (stderr `joined listed sitting … (resumed)`). The first run stalled on the loading message — at first blamed on the assessment having 0 items, actually the one-shot navigation bug below; re-run after the fix with a 5-item assessment |
| After Join/Resume, the items render | ✅ 2026-08-27 — all 5 seed items rendered, were answerable and handed in. The `.server` path loads the web view TWICE (the "Loading your test…" notice, then the real page); the original one-navigation-only lock cancelled the second load, so every server-delivered test came up blank or stuck on the notice (found 2026-08-27, first time eyes were on a server-delivered bundle). Fixed by counting host-issued loads (`pendingHostLoads`); page-initiated navigation is refused exactly as before |
| Row with a submitted attempt | ✅ 2026-08-27 — after answering all 5 items and handing in, the relaunched list showed "Done ✓", no button; the wire carried `submitted` |
| Handed in through a sitting that has since closed; teacher opens a new one (10.2) | The new sitting's row reads "Done ✓", no button (server resolves by assessment now). ✅ 2026-08-29 — <demo-student-A> (submitted in `NBVC8P`, closed) signed in with sitting `DBXQVU` open on the same assessment: the row read "Done ✓", no button; the dev server had hot-reloaded `mySittings.ts` |
| Join a test already handed in, against a server WITHOUT 10.2 (or by code) (10.1) | Status reads "You already handed this test in.", the app stays on "Your tests", the list re-reads; stderr `join declined: attempt … is already submitted — staying on the entry screen` and NO `lockdown begin() called`; no new attempt, no events on the server. Same by typing the sitting's code: ✅ 2026-08-29 — typed `DBXQVU` (the row had no button): status "You already handed this test in.", still on "Your tests"; stderr `join declined: attempt ae4bca27… at sitting 6356e844… is already submitted — staying on the entry screen` then `my-sittings: 1 row(s)`, no `lockdown begin() called`; server `redeem 200` → `POST /api/attempts 200` → list; attempts still 2, the submitted one untouched |
| Refresh button | ✅ 2026-08-27 — teacher closed the open sitting from the Sittings tab; Refresh dropped it (stderr `my-sittings: 2 row(s)` → `1 row(s)`) |
| Signed in with an account problem (e.g. not on roster) | Empty list with the reason in a student's words ("You are not on the list…") |
| Staff account | List area says "No test list for this account."; the code field still works |
| Code field | Still joins an ad-hoc sitting by code exactly as before |

## Lockdown lifecycle (AAC-1, simulated session) — needs an open sitting

The session is SIMULATED — nothing actually locks — until the entitlement and
the `AEAssessmentSession` adapter land (AAC-2). What these rows verify is the
lifecycle the real session will inherit: begin on bundle load, every exit
path, and the failure modes, produced on demand with
`SECURE_TEST_SIMULATE_LOCKDOWN=cooperative|refuses|hangs|interrupts`. The
watchdog defaults to 600s (testing posture); `SECURE_TEST_WATCHDOG_SECONDS`
overrides. All state transitions log to stderr as `[security] lockdown: …`.

All nine rows were hand-run 2026-08-27 evening (James at the keyboard, the
session's Claude driving launches and verifying stderr + `attempt_events`
rows after each; dev server local, Ben Sample via a minted student JWT,
sitting 82X6S4 on the 5-item seed assessment).

| Check | Expected |
|---|---|
| Join a server-delivered test | ✅ 2026-08-27 — Titlebar shows "secure session active" + "End secure session"; stderr `lockdown begin() called` then `lockdown DID BEGIN` (observed on every server run) |
| Open the offline `--bundle` path | ✅ 2026-08-27 — No lockdown, no titlebar controls; 8-item fixture rendered, six item types answered, `drawing ignored: no server session` / `submit ignored: no server session`; zero rows in `attempt_events`. First attempt failed on the sandbox/argv issue documented above |
| Hand in | ✅ 2026-08-27 — all 5 items answered, `attempt … handed in`, `lockdown ending: hand-in confirmed`, `DID END`; controls disappeared; attempt `submitted` in the DB |
| Cmd-Q mid-attempt | ✅ 2026-08-27 — `quit requested with lockdown active — ending the session first`, session confirmed, app exited; decision 2.1. The quit event was delivered (slice-92 rows below) |
| "End secure session" button | ✅ 2026-08-27 — session ended, attempt kept going unlocked, `emergency end control pressed` logged |
| `SECURE_TEST_WATCHDOG_SECONDS=15`, join, wait | ✅ 2026-08-27 — countdown in the titlebar; `WATCHDOG: 15s elapsed — ending lockdown` exactly 15 s after begin (DB timestamps 20:09:50 → 20:10:05); session auto-ended, app stayed up unlocked |
| `SECURE_TEST_SIMULATE_LOCKDOWN=hangs`, join, Cmd-Q | ✅ 2026-08-27 — `end() called`, 5 s of silence, `did not confirm within 5s — unrecoverable`, app EXITED rather than hanging. The row that mattered most |
| `SECURE_TEST_SIMULATE_LOCKDOWN=refuses`, join | ~~✅ 2026-08-27 — `lockdown FAILED TO BEGIN — simulated refusal`; the test rendered and was answerable; no titlebar controls~~ **SUPERSEDED 2026-09-15 by security slice 1** — that expectation was the defect: a failed begin must NOT render the test. Re-run as the `=refuses` row in "Content only while locked (2026-09-15)" below |
| `SECURE_TEST_SIMULATE_LOCKDOWN=interrupts`, join | ✅ 2026-08-27 — began then dropped (`lockdown INTERRUPTED`); titlebar controls disappeared |

## Event reporting to the teacher monitor (slice 92) — needs the dev server + an open sitting

The client now posts quit / emergency-exit / focus / lockdown-lifecycle
events to `POST /api/attempts/:attemptId/events` (contract:
`docs/phase-7-slices.md`, "Client contract for slice 91"). Fire-and-forget:
a failed post logs `[security] event <kind> not delivered` and is dropped —
it must never delay an exit. Verify against the teacher's monitor page
(`/dashboard/<id>/monitor/<sittingId>`) or the Sittings tab, polling every
5 s. The mapping and request shape are covered by `swift test`; these rows
are the end-to-end sighting.

Hand-run 2026-08-27 evening alongside the lockdown rows (same runs, monitor
page watched in the browser). One accepted limitation surfaced (decision
7.1 with James, 2026-08-27): **a quit while the app is UNLOCKED loses its
event** — `.terminateNow` ends the process before the fire-and-forget post
leaves (observed 3 of 3 times). A quit while locked is delivered by the
teardown grace window. Accepted as within the documented best-effort
contract; a bounded pre-exit head start is a deferred improvement.

| Check | Expected |
|---|---|
| Join a server-delivered test | ✅ 2026-08-27 — "Last event: Lockdown started" on the card; no red pill |
| Click another app, then click back | ✅ 2026-08-27 — red "Left the test window" pill; cleared on regain (three loss/regain pairs in the DB, all matched). Also observed live: while the app sat unfocused, the pill correctly stayed; one click back cleared it and the alert fell back to the older sticky pill |
| "End secure session" button | ✅ 2026-08-27 — red "Emergency exit" pill; STAYED through a later focus loss/regain pair (sticky, `{via: "button"}` in the DB) |
| `SECURE_TEST_WATCHDOG_SECONDS=15`, join, wait | ✅ 2026-08-27 — "Emergency exit" pill with `{via: "watchdog"}`, then "Last event: Lockdown ended" |
| Cmd-Q mid-attempt | ✅ 2026-08-27 — `quit {via: terminate}` landed (grace window); red "Quit the app" pill. First sighting needed a browser refresh; later runs arrived on the 5 s poll unaided — watch item, not reproduced |
| Hand in, then Cmd-Q | ✅ 2026-08-27 — teardown's `lockdown_end` accepted on the already-`submitted` attempt (10 ms race, decision 2.1 proven); post-hand-in focus changes and quit produced zero events |
| Kill the dev server, click away and back | Not run — the dev server hosted the monitor being watched. The drop path is covered by `swift test` (reporter logs and swallows a refusal); the live sighting stays open |

## Real AAC session (AAC-2a) — THE MAC LOCKS. Read before running.

The entitled build begins a real `AEAssessmentSession` on join (stderr says
`lockdown session: REAL AEAssessmentSession (entitled binary)` — if it says
SIMULATED, you are not testing AAC; check `codesign -d --entitlements -` on
the binary you actually launched, and remember the stale-binary gotcha).
Nothing outside the app can rescue a stuck session, so before the first run:
know that the watchdog is 600 s by default (`SECURE_TEST_WATCHDOG_SECONDS=60`
is a sane first-run override) and that the exits below were each verified in
a REAL session by PoC-A (RESULTS #12) — but this binary's wiring of them has
not been until these rows pass. `SECURE_TEST_SIMULATE_LOCKDOWN=cooperative`
forces the simulation on the entitled build if you need a no-lock rehearsal.

Hand-run 2026-08-27 night (James at the keyboard, the session driving
launches and verifying stderr + `attempt_events` after each; four real
sessions on his Mac, macOS 26.6.2, development-signed against PoC-A's App ID).

| Check | Expected |
|---|---|
| Join a server-delivered test (short watchdog first run) | ✅ 2026-08-27 — stderr `lockdown session: REAL AEAssessmentSession (entitled binary)`, framework `DID BEGIN`; the Mac visibly locked |
| "End secure session" button | ✅ 2026-08-27 — the Mac came back (~2.7 s from `end()` to the framework's `DID END` — the real session takes a beat the simulation doesn't); events landed. **Design fact observed:** the attempt stays on screen UNLOCKED afterward and can be handed in — decision 2.3 (the button ends the SESSION, not the attempt). There is NO re-lock mid-attempt; the only way back into lockdown is quit-and-rejoin. Recorded in phase-7 "Hand-run findings" |
| Cmd-Q mid-session | ✅ 2026-08-27 — session ended first (real `DID END`), app quit, Mac back; `quit {via: terminate}` pill delivered. The teardown's `lockdown_end` post lost the exit race this once (quit won the grace window) — same best-effort contract, noted |
| Watchdog at zero | ✅ 2026-08-27 — 60 s override; `WATCHDOG: 60s elapsed`, real `DID END` ~3 s later, the Mac came back with no input; `emergency_exit {via: watchdog}` + `lockdown_end` landed |
| Hand in (while locked) | ✅ 2026-08-27 — `handed in` → `lockdown ending: hand-in confirmed` → real `DID END`; Mac back on the teardown |
| Cmd-Tab / Mission Control / Dock / Spotlight | ✅ 2026-08-27 — all non-functional inside the session (PoC-A finding #15's pattern, now in the shipping client) |
| Cmd-Shift-3 / 4 / 5 (screenshot keys) | ✅ 2026-08-27 — all three beeped (suppressed). (Header note: `allowsScreenshots` governs the CLIPBOARD variants Cmd-Ctrl-Shift-3/4 — untested, and we ship it off anyway) |
| Hardware function keys (Mission Control / Spotlight row) | Covered by the row above (the features they invoke were dead); a per-key pass is still open. **Spotlight nuance** (2026-08-27): Cmd-Space silently OPENED Spotlight in the background — invisible and unusable while locked, revealed only after the app quit. Finding #15's pattern (AAC gates visibility, not invocation); not an escape |
| Dictation key | ❌ 2026-08-27 — **dictation was ACTIVE inside the real session, and AAC on macOS CANNOT close it**: `allowsDictation` is `API_UNAVAILABLE(macos)` in the framework headers (iOS-only; verified in the 26.x SDK after a pin attempt failed to compile). Platform gap, not a configuration miss. Re-verified same night in a dictation-only run on the final binary: text landed in a short-text field mid-session. Mitigation: Jamf configuration profile disabling dictation on the test fleet, with per-student exceptions where speech-to-text is an entitled accommodation — added to the IT conversation list. Re-test after each macOS release (the PoC-A regression harness) in case Apple adds the flag |
| Monitor pills during a real session | ✅ 2026-08-27 — same slice-92 pills as the simulated runs; no focus events while locked (their absence is itself the check) |
| `SECURE_TEST_SIMULATE_LOCKDOWN=cooperative` on the entitled build | Not run this night — the override path is exercised by every simulated run; a one-line sighting on the entitled build stays open |

## Accommodations → session config (AAC-2b) — needs a student granted them

The mapping itself is `swift test` territory (`LockdownConfigurationPlanTests`
— which catalog ids open which knobs, everything else restrictive). What only
a hand-run can show is the OS honouring the opened knob inside a REAL
session. Two facts shape these rows: the knobs ALLOW, they don't enable — the
matching macOS Setting must already be on (spell check / predictive text
under Keyboard, Live Captions under Accessibility) — and the effective set is
resolved server-side, so the student must actually be granted the tool
(assessment's allowed list + the student overlay) before the bundle carries
it. Every begin logs `[security] lockdown config plan: spellCheck=…
predictiveKeyboard=… liveCaptions=…` for real AND simulated backings — read
it before trusting any row below.

Dev seed for this run (2026-08-28, dev DB): the seed assessment 9dacd281
("Your tests seed", has the short_text item) now allows all three tools, and
**Ben Sample is granted all three** (`student_accommodations`, subject ELA,
value On, source manual — verified through `resolveEffectiveAccommodations`:
Ben all three, Ada none). Sitting **ACC2BG** (open, 7 days) serves both runs
on identical content: Ben joins it → resumes his in_progress attempt →
plan all true; **Ada joins the same sitting as the ungranted control** →
plan all false (her fabricated submitted attempt was deleted 2026-08-28 so
she can rejoin — dev-seed reset, the 82X6S4 monitor evidence stands in the
docs). Mint her JWT the same way as Ben's (`scripts/smoke-sign.mjs`).

Hand-run 2026-08-28 (James at the keyboard, this session driving launches and
reading stderr; two real sessions as Ben on his Mac, macOS Settings for spell
check / predictive text / Live Captions all on). Headline: **the AAC-2b
wiring verified end-to-end (bundle → plan → real session config), but three
of four observable-effect rows are blocked OUTSIDE the slice — two by the
app's own web view, one by the OS baseline.** An essay item was seeded onto
the assessment mid-run (the short_text field hardcodes `spellcheck=false` by
design — first run had no surface that could ever show a squiggle).

| Check | Expected |
|---|---|
| Plan log line on any join (simulated is fine) | ✅ 2026-08-28 — the full A/B on one sitting (ACC2BG), one binary, three real sessions: both Ben runs logged `lockdown config plan: spellCheck=true predictiveKeyboard=true liveCaptions=true`, Ada's control run logged all three `false` on a fresh attempt (f0196afe) — each followed by `REAL AEAssessmentSession` + `DID BEGIN`, each matching its server-resolved bundle exactly |
| Real session, `spell_check` granted | ✅ 2026-08-28 (probe) — the 3.1 spike found WebKit's TextCheckerMac.mm reads `boolForKey:WebContinuousSpellCheckingEnabled` (absent = NO; only Safari sets it), which is why the first runs showed nothing locked OR unlocked. Launching the unmodified binary with `-WebContinuousSpellCheckingEnabled YES` (argument domain) produced **squiggles in the essay INSIDE a real session** — mechanism and the AAC `allowsSpellCheck=true` knob proven in one run. Fix landed as `registerDefaults` in 3.1 (`b1a37ce`) and **✅ CONFIRMED same night on the built binary, no launch args** — squiggles in the essay AND (3.3) the short_text field inside a real session as Ben |
| Real session, NO `spell_check` | ✅ 2026-08-28 — Ada (ungranted) on the same sitting, same built binary: plan logged all false, real session began, **no squiggles in essay or short_text** despite the checker being on — the per-student `spellcheck` attribute is the gate, exactly as designed |
| Real session, `word_completion` granted | ❌ 2026-08-28 evening — FAILED with both knobs open: a high-probability phrase typed inside a real session, plan `predictiveKeyboard=true`, binary carries `allowsInlinePredictions = true` — no inline prediction appeared. Something else still gates predictions in the WKWebView (candidates: the `writingsuggestions` attribute, per-field heuristics, the OS prediction model). Investigation queued (8.4) |
| Real session, `closed_captioning` granted | ⏸ 2026-08-28 (updated same night) — OS baseline now ESTABLISHED: Live Captions works outside the app, but it does not caption dictation input, so the in-session row needs an **audio stimulus** (an item with audio, or another in-app sound source) to have anything to transcribe — the seed assessment has none. Rolled into the next client test round together with the word_completion prediction retry |

Observations, not conclusions (2026-08-28): dictation was inconsistent
across the night's three sessions — run 1b: UI opened, mic never engaged;
unlocked afterwards: mic worked, text landed (James suspects an unrelated OS
setting); Ada's run: menu appeared but dictation never activated within the
app. The 2026-08-27 platform-gap row (dictation ACTIVE in-session, text
landed) stands as the worst case, which is the one that matters — the Jamf
mitigation is unchanged. Run 1's Cmd-Q left no `quit` line in stderr — the
documented quit-after-unlock best-effort loss (7.1), the session having
already been ended by the button.

## On-demand peek (P2/P4) — needs the dev server; the real-session row THE MAC LOCKS

P2 wires the client: a 5 s poll (`PeekResponder`, swift-test-covered) for a
pending teacher request; on pickup the banner shows BEFORE anything is
rendered, the app renders ITSELF (`cacheDisplay` — PoC-A finding #14's
mechanism, no screen capture, no TCC), downscales to ≤1280 px JPEG and
uploads fire-and-forget. Until P3's monitor button exists, the teacher side
can be driven with curl (staff cookie): `POST /api/attempts/:id/peek` then
`GET /api/attempts/:id/peek/image`.

Hand-run 2026-08-28 evening (James at the keyboard and in the browser, this
session driving launches, the dev server, and DB/stderr verification; real
sessions on his Mac, single machine for both roles — the locked-peek
choreography below exists because the browser is invisible behind the
lockdown). All seven rows ✅.

| Check | Expected |
|---|---|
| Peek during a REAL locked session | ✅ 2026-08-28 — single-Mac choreography: Peek clicked in the browser FIRST, then join within the 30 s pending window. stderr proves the cycle ran entirely inside the session: `DID BEGIN` → `peek requested by teacher` → `peek image delivered` → `DID END`; the modal held the locked screen with full content INCLUDING the banner — finding #14 on the shipping client, the load-bearing row |
| Banner order + sticky notice | ✅ 2026-08-28 — banner at pickup, before the upload; sticky "viewed at H:MM" observed persisting. **Feedback (8.1): James wants the student able to DISMISS the sticky notice** — BUILT 2026-08-28 (`fcdcea1`, × `0c99de0`); rows in "2026-08-28 workflow round" |
| Peek while unlocked (after "End secure session") | ✅ 2026-08-28 — two full cycles (requested → delivered ~4 s → viewed) with the Mac unlocked; decision 6.2 confirmed in practice |
| After hand-in | ✅ 2026-08-28 — better than written: the Peek button is gated to in-progress rows, so it simply disappears from the submitted card; the 409 path stays covered by the server tests |
| Dead server mid-attempt | ✅ 2026-08-28 — listener killed ~16 s (3+ ticks): exactly ONE `peek poll failing (logged once until it recovers)` line; restart: exactly one `peek poll recovered`; the app never blinked |
| Delete-on-read observed | ✅ 2026-08-28 — DB row after the collect: `viewed_at` stamped 1.1 s after delivery, `image_base64` NULL, `requested_by` + all three timestamps intact as audit |
| Rate limit | ✅ 2026-08-28 — second click showed "Just requested — give it a few seconds." |

## File → Open Test Bundle… (offline) — needs a window server

The open panel lands on the same offline `.file` path as `--bundle`: no
attempt, no event reporter, no lockdown, `drawing ignored` / `submit ignored`
in stderr. The rules the panel runs on — which file type it offers, when the
menu item is enabled, what a pick decodes into — are `OfflineBundle` in Core
and covered by `swift test` (`OfflineBundleTests`, 11 tests); the rows here
are the AppKit half. The item is pinned by `isEnabled` with autoenabling off,
so a greyed item is the rule holding, not AppKit's guess.

Launch with no arguments; the fixture is
`SecureTestCore/Tests/SecureTestCoreTests/Fixtures/delivery-bundle.json` and
needs NO copy into the container.

Hand-run 2026-08-28 evening, same round as the peek rows (one binary, the
post-merge build). All rows ✅ except the two noted.

| Check | Expected |
|---|---|
| File menu on the entry screen | ✅ 2026-08-28 — present, enabled, Cmd-O |
| Cmd-O / the item on the entry screen | ✅ 2026-08-28 — sheet dropped; the filter refused selection of non-`.json` files |
| Pick the fixture from the repo (no container copy) | ✅ 2026-08-28 — 8-item fixture rendered straight from the repo path; stderr `open test bundle:` + `bundle source:` + `bundle loaded: 8 items`; zero lockdown lines, no titlebar controls |
| Answer items, draw, hand in on the opened bundle | ✅ 2026-08-28 — `drawing ignored: no server session` (×2), `submit ignored: no server session`. **Cosmetic finding (8.5): the page's status labels stick at "saving…" / "handing in…"** — the ignore is deliberate but the label never resolves, and it persists across a later sheet |
| Cancel the sheet | ✅ 2026-08-28 — `open test bundle: cancelled`, screen unchanged |
| Cmd-O again over an opened bundle | ✅ 2026-08-28 — sample-delivery picked, replaced the fixture (`bundle loaded: 8 items, test_id=2a4bd69d…`) |
| Pick a `.json` that is not a bundle (e.g. any `package.json`) | ✅ 2026-08-28 — notice shown; stderr `BUNDLE REJECTED: DecodingError.keyNotFound … "test_id"` |
| Join a server-delivered sitting (simulated lockdown is fine) | ✅ 2026-08-28 — greyed; Cmd-O beeps; no `open test bundle` line (run against a REAL session) |
| Press "End secure session", then Cmd-O | ✅ 2026-08-28 — still greyed (beep) with the attempt unlocked on screen |
| Hand in, then Cmd-O | ✅ 2026-08-28 — still greyed (beep) on the done screen |
| Join with a code, then Cmd-O before the join lands, then pick | Not provoked (expected — the sheet blocks the window); the documented no-show, not a failure |
| `--bundle` from the container (the recipe at the top) | Not re-run this round; last verified 2026-08-27. The open-panel path is now the primary way in |

## 2026-08-28 workflow round — rows pending a hand-run

Built on branches by the workflow (`docs/phase-7-slices.md` "Workflow
round"), merged the same night. Server/Core logic is under `swift test` /
`bun test`; these rows are the AppKit/WebKit surface and the real framework.

### 8.3 — an exit requested while the session is STARTING

| Check | Expected | Status |
|---|---|---|
| Rehearsal on any Mac: `SECURE_TEST_SIMULATE_LOCKDOWN=slow`, join, Cmd-Q (or Cmd-E) within the 2 s before `DID BEGIN` | stderr: `[security] lockdown: lockdown end() requested while STARTING — deferred until DID BEGIN (finding 8.3)` → `DID BEGIN` → `... DID BEGIN with an end deferred — issuing the physical end() now (finding 8.3)` → `DID END`; the app quits cleanly, NO `did not confirm within 5s — unrecoverable`, NO exit code 70 | ✅ 2026-08-28 (re-run, James at the keyboard, this session launching the fresh Debug build and reading stderr) — exact sequence: `quit requested with lockdown active — ending the session first` → `end() called` → `end() requested while STARTING — deferred until DID BEGIN (finding 8.3)` → `DID BEGIN` → `DID BEGIN with an end deferred — issuing the physical end() now (finding 8.3)` → `DID END`; exit code 0, no grace-expiry line. A second `quit requested…` line appeared before `DID BEGIN` (a repeated Cmd-Q): `endBeforeTeardown`'s `teardownCompletion` guard made it a no-op — exactly one `end() called` |
| Same, inside a REAL `AEAssessmentSession` (THE MAC LOCKS): Cmd-Q within ~1 s of the session starting | Same stderr sequence; the Mac is released by the deferred `end()`, not by the backstop. If `DID END` never comes and the backstop exits with 70, finding 9.3 applies (re-entrant `end()` inside the delegate callback) | ✅ 2026-08-28 — `lockdown session: REAL AEAssessmentSession (entitled binary)`, the Mac locked, Cmd-Q inside the STARTING window: the identical deferred sequence, real `DID END`, exit code 0, Mac released by the deferred `end()` — no backstop, no 70. **The re-entrant `end()` from inside `didBegin` is NOT dropped by the framework → 9.3 closed, no main-queue hop needed.** Same repeated-Cmd-Q no-op observed. (A first take quit at the entry screen before Join — no `begin()` in stderr — and was simply re-run) |
| `slow` rehearsal, no quit | `DID BEGIN` arrives ~2 s after join; the session is normal from there; hand-in ends it | ✅ 2026-08-28 — on a throwaway sitting (`RW3QT7`, a clone of the seed assessment, so the Keychain identity's standing ACC2BG attempt stayed in_progress — the Keychain JWT was Ada Fixture's all night, not Ben's; Ben's AAC-2b fixture attempt was never touched): `begin() called` → `DID BEGIN` with no deferral line → three `response:` lines → `handed in` → `lockdown ending: hand-in confirmed` → `end() called` → `DID END`; exit 0; attempt `submitted` with 3 responses. Side note: a first code containing an O was refused by both sides (client copy, then server `400 malformed_code`) — the alphabet excludes O/I/L/0/1 by design |

### 8.1 — dismissable peek notice

| Check | Expected | Status |
|---|---|---|
| Dismiss the peek notice | After a peek's "Your teacher viewed your screen at H:MM" strip appears, click the × at its right edge: the strip disappears, the test page is undisturbed and keyboard focus stays in the page (keep typing in a short-text item without re-clicking). Nothing new in stderr, no new DB row | ✅ 2026-08-28 (James at the keyboard + browser, simulated lockdown, Ada on ACC2BG) — James: strip dismissed, page undisturbed, typing continued without a re-click. Verified here: stderr shows only `peek requested by teacher (3ccff38a…)` → `peek image delivered`, nothing for the ×; `attempt_events` between the two peeks are the focus_loss/focus_regained pair from switching to the browser, nothing else; `peek_requests` +1 for the peek, +0 for the dismiss; `viewed_at` stamped 0.3 s after delivery, image NULL |
| A later peek re-discloses after dismissal | With the strip dismissed, Peek again from the monitor: "Your teacher is viewing your screen" shows again at pickup, flips to a fresh "viewed at H:MM", and the teacher's modal shows the strip in the frame (the finding-#14 render paints the new `PeekBannerView`). × works again | ✅ 2026-08-28 — James: the "viewing" strip re-appeared, flipped to a fresh "viewed at", the modal image carried the strip, × worked again. Verified here: second `peek requested by teacher (59753c37…)` → `peek image delivered` 5 s later, `viewed_at` stamped, image NULL; clean Cmd-Q afterwards (`DID END`, exit 0) |

### 8.5 — the offline page tells the offline truth

| Check | Expected | Status |
|---|---|---|
| Standing notice | Open a bundle via `--bundle` or File → Open Test Bundle…: an amber "Offline mode: answers are not saved to a server." box sits under the title, above the first item. A server-delivered attempt shows no such box | ✅ 2026-08-29 — Cmd-O on the repo fixture (`bundle loaded: 8 items`), amber box present; the server-delivered attempts the same night showed none |
| Offline labels resolve | Same bundle: draw on the drawing item, Save drawing → "Offline mode: not saved to a server." (not "Saving…"); Finish and hand in → "Finished. Offline mode: nothing was sent to a server.", button stays disabled; stderr still shows `drawing ignored: no server session` / `submit ignored: no server session`; Cmd-O → Cancel leaves those labels as-is, no stale "Saving…" / "Handing in…" | ✅ 2026-08-29 — all three labels as written; stderr `drawing ignored: no server session`, `submit ignored: no server session`, `open test bundle: cancelled`; zero lockdown lines |
| Server labels unchanged | On a server-delivered attempt: Save drawing → "Saving…" then "Saved."; Finish → "Handing in…" then "Handed in. You can close the app."; a failed hand-in still shows "Could not hand in. Tell your teacher." with the button re-enabled | ⚠️ 2026-08-29 — labels read "Saving…" → "Saved." and "Handing in…" → "Handed in…" as written (one-item drawing assessment, sitting `AJ8XVZ`, <demo-student-C>, real session), **but "Saved." was false**: with `STORAGE_PROVIDER=s3` the presigned upload landed in S3 (12,845 B) while the slot stayed `pending`, the response PUT got `409 upload_incomplete`, the spool dropped it as permanent (the new 10.1 line fired: `responses DROPPED: 1`), and the attempt was handed in with 0 responses. Finding 10.10. The failed-hand-in variant was seen for real earlier tonight on Aurora (DNS outage) |
| Server labels on S3 storage AFTER the 10.10 fix | Save drawing → "Saving…" → "Saved." with the response actually stored: server `PUT …/responses/<item> 200` (no 409), the slot `complete`, `responses` row present; stderr has NO `responses DROPPED` line; Finish → "Handed in…" with 1 response on the attempt: ✅ 2026-08-29 — sitting `5CXRZP`, <demo-student-C>, real session. Inside the session the settle HEAD hit finding 10.7 (`ENOTFOUND …s3.us-west-2.amazonaws.com` from the dev server) → `PUT 500` ×5, spool KEPT the answer (`submit refused: 1 answers still unsent`, zero `responses DROPPED`), "Could not hand in" (correct). After End secure session, Finish again → `PUT … 200`, slot `complete`, `responses` row `{type: drawing_upload, upload_id: …}`, `submit 200`, "Handed in." |

### 8.2 — rejoin through a new sitting (client + monitor together)

| Check | Expected | Status |
|---|---|---|
| Rebind on rejoin | Student joins sitting A, answers ≥1 item; teacher closes/expires A and opens sitting B for the same assessment; student rejoins through B (code or Your tests): B's monitor lists the student In progress with the answered count intact; A's monitor no longer lists them; Peek from B's row works and the image arrives | ✅ 2026-08-29 — <demo-student-B> in progress in A (`NBVC8P`, 1 answer) → teacher closed A, opened B (`NP2HTQ`) → client Refresh → **Resume** → stderr `joined listed sitting bd68dad7… attempt d90e2ac3… (resumed)`; DB: the attempt's `test_session_id` moved to B; B's monitor In progress 2/6 (one more answer saved through B); A's monitor: Not joined; Peek from B's card delivered in 1.5 s and was viewed (`peek_requests` row, image null after read) |
| Submitted stays put | Student submits in A; teacher opens B; student rejoins through B: the client shows the attempt as submitted, B's monitor lists them as NOT joined, A's monitor still shows Submitted | ⚠️ 2026-08-29 — **server ✅, client ❌.** <demo-student-A> (submitted in A) signed in, B's row read **Join** (not Done — the list keys attempts by sitting, `lib/api/mySittings.ts:74`); pressing it: `POST /api/attempts 200` returned the submitted attempt unmoved (`resumed: true`), B's monitor kept them Not joined, A's kept Submitted, DB unchanged. But the client rendered the test, **began a real AAC session**, and accepted three answers — every `PUT …/responses/… → 409`, nothing logged, no message to the student. See Phase 7 finding 10.1 |
| Scope still gates | Teacher opens B scoped to an explicit list that omits the student; student tries to join B: refused (session unavailable / not in sitting) and A's monitor still shows their in-progress attempt | ✅ 2026-08-29 — sitting C (`DBXQVU`) with Picked students omitting <demo-student-B>; signed in as <demo-student-B>: `my-sittings: 0 row(s)`; typed the code: stderr `join failed: refused(status: 404, code: session_unavailable)`, status "That code is not open right now. Check it with your teacher."; no new attempt; their in-progress attempt still on B (closed by then). Copy note: the 404 is deliberate non-disclosure, but "not open right now" reads as a teacher-side problem — finding 10.6 |

## 2026-08-29 student-account run — first real student Google sign-ins

Setup: local dev server + local dev DB (`secure_test_design_tool_dev`), the
fresh HEAD binary (`1bef224`), launched with the native client id read from
`OIDC_AUDIENCE` by a bun launcher (`--env-file`), stderr to a log. Three
PowerSchool **demo** students (`<demo-student-A>`, `<demo-student-B>`, `<demo-student-C>`; all student
Google accounts are `<ps_id>@edtools.psd401.net`) are NOT in the data
engineer's extract (grepped snapshot `roster/20260829T130013Z`), so they
were seeded by hand into the local roster only: `roster_students` (grade
9, school 200, status 0) + `roster_enrollments` into section 5001 (Algebra
1, the lead teacher's account as Lead Teacher), snapshot id
`dev-seed-2026-08-29`. Teacher side: sitting
`NBVC8P` on "Your tests seed (5 items, PoC-B copy)" scoped to 5001.

| Check | Result |
|---|---|
| Student A (`<demo-student-A>`) sign-in, relaunch, Join from the row, answer, hand in | ✅ real `AEAssessmentSession` began (`lockdown DID BEGIN`), 2 responses `PUT … 200`, `POST …/submit 200`, `lockdown DID END`, app exit 0; monitor: "1 of 5 joined · 1 submitted", Student <demo-student-A> **Submitted** 2/6, last event "Lockdown ended"; `students` overlay row auto-created with `roster_ps_id <demo-student-A>` |
| Student B (`<demo-student-B>`) after A signed out: sign in, Join, answer one, **End secure session** without handing in | ✅ own attempt `d90e2ac3…` `in_progress` with 1 response; events `lockdown_begin`, `emergency_exit`, `focus_loss`, `lockdown_end`; left in progress on purpose as the 8.2 rejoin fixture |
| The two other demo students on the monitor | ✅ listed "Not joined" alongside Ada/Ben (5 rostered) |

Later the same night the 8.2 rows ran on the same fixtures (see the 8.2
table): rebind and scope gating pass; "Submitted stays put" passes on the
server and FAILS on the client. Findings 10.1–10.6 in `docs/phase-7-slices.md`.

### Aurora run (later the same night) — the real student, the real import

Setup: SG opened to James's IP (`cdk deploy … allowedIngressCidr`, run by
James), Aurora migrated 0020 → 0022, the dev server on :3000 restarted with
`DATABASE_URL` = the cluster (the Google redirect URIs are bound to that
origin), the seed assessment imported + published there as James
(`d2c39017…`). Two ONE-DAY hand edits, both rewritten by the 06:00 PT import:
James as Lead Teacher on section `<section-id>` (ALGEBRA 1 S1), and that one
enrollment's `dateenrolled` backdated from 2026-09-02 to 2026-08-01 — see the
finding below. Real student (the test student — number kept out of the repo; SSID present, today's snapshot).

| Check | Result |
|---|---|
| Sign in as the real student against the real import | ✅ `session minted for role student`, `my-sittings: 0 row(s)` with NO reason (resolved by email on `roster_students`); the demo account on the same server said `reason not_on_roster` — the right negative |
| Sitting on the real section → row → Join | ✅ sitting `FFWUPC` on `<section-id>`; row appeared after Refresh; join created the attempt and auto-bound the `students` overlay row with `roster_ps_id the test student` + the real SSID |
| Answer inside a real AAC session, hand in | ⚠️ **every save / event / peek poll during the session got HTTP 500** — the dev server, on the same Mac, could not resolve the cluster hostname (`getaddrinfo ENOTFOUND …rds.amazonaws.com`) from `begin()` until `DID END`; the spool kept all 6 answers, `submit refused: 6 answers still unsent` ×3, page "Could not hand in. Tell your teacher." (correct). After End secure session: `peek poll recovered`, **Finish again → all 6 `PUT … 200`, `submit 200`**, attempt `submitted` with 6 responses; monitor "1 of 1 joined · 1 submitted", 6/6. Finding 10.7 |
| Events during the outage | ❌ `lockdown_begin` was never delivered (`event lockdown_begin not delivered: refused(status: 500)`), and unlike responses it is not retried — Aurora holds `emergency_exit`, `focus_*`, `lockdown_end` only. Finding 10.8 |
| The teacher's section list / monitor roster | ✅ shows exactly the students whose enrollment is current — tonight that is ONE (the backdated row); everyone else in `<section-id>` starts 2026-09-02. Finding 10.9 |

## Still open

- **File → Open Test Bundle… — built 2026-08-28, every row above unrun.**
  Core rules are in `swift test` (`OfflineBundleTests`); the panel, the
  greyed item during a server attempt, and the repo-path pick all wait on
  a hand-run. The "Deferred: File → Open for the offline bundle" bullet in
  `docs/phase-7-slices.md` is owned by the design-tool session (this
  branch touches `client/` only) — close it there once this lands.
- **Status label after relaunch has no email — fixed in code 2026-08-27,
  one hand-run pending.** The session JWT the design tool mints carries the
  verified email as a claim, so `SessionEntryViewController` now reads it
  from the stored token (`SessionTokenClaims.decodeUnverified`, display
  only — the server still verifies every request) instead of remembering
  the exchange response. Same change: a token whose `exp` has passed reads
  as signed out at launch, so a next-morning relaunch shows the sign-in
  button instead of "Signed in" followed by a 401 on Join. An opaque
  `--token` dev credential has no readable claims and behaves as before.
  All of that is covered by `swift test`; the relaunch row above was
  re-run and verified by hand 2026-08-27. What has NOT been observed live
  is the expiry path (needs a token past its 8-hour TTL); its logic is in
  `swift test` (`APIClientSignedInStateTests`).
- ~~**Student-account sign-in** and the A→B ephemeral-session row~~ **DONE
  2026-08-29** — see the sign-in table and "2026-08-29 student-account run"
  below. The secondary domain IS inside Internal (ADR 0017 "Depends on" #2).

- **Function keys that bypass the responder chain.** The Touch Bar path is
  closed, but hardware function keys mapped to system actions (Mission Control,
  Spotlight, Dictation) are governed by the OS, not by this app. They are an AAC
  question, not a WebKit one, and belong in the layered-lockdown checklist in
  `docs/plan.md`. The entitlement landed 2026-08-26, so what these now wait on is
  the `AEAssessmentSession` being written here plus PoC-A's characterization run
  (`docs/unblock-checklist.md` step 5).

- **Leaving a session.** Not yet checkable — this app has no `AEAssessmentSession`.
  It becomes the highest-priority row here the moment one is added, because PoC-A
  demonstrated on 2026-08-26 that a session with no exit path costs a forced
  shutdown. Rows to add then: hand-in returns the Mac to the student; quitting
  ends the session; a crash or force-kill does not leave the Mac locked; the
  end control is visible and truthfully labelled at all times.

  Most of those are testable WITHOUT the entitlement if the session is written
  behind a simulation seam, as PoC-A's is. That matters here more than there:
  this list exists because the AppKit surface cannot be tested headlessly, and a
  simulated session moves the quit-path rows off it and into `swift test`. It is
  also how PoC-A caught RESULTS finding #11 — a quit handler that hung the app
  with the session still live — before any Mac was locked by it.

## 2026-08-31 UX pass 2 slice 6 — a way home + join copy (10.3 / 10.6 / P2-6)

AppKit surface — cannot be asserted headless (ADR 0013). Run with the dev
server and a demo student.

| Check | Expected | Result |
|---|---|---|
| Hand a test in | The WebKit page still says "Handed in. You can close the app."; a **Back to your tests** button appears in the titlebar; clicking it lands on "Your tests" with the list refreshed and the attempt surface torn down (no peek polling in the log) | ⚠️ 2026-08-31 run 1 (James) — worked, but the titlebar button alone is too subtle; same-day refinement adds an in-page Back to your tests button beside the handed-in notice → re-check below |
| End secure session (button), stay in the app | Same **Back to your tests** button appears once `DID END` lands; it returns to "Your tests"; answers stay spooled | ⚠️ 2026-08-31 run 1 (James, via Cmd-E) — session ended and the titlebar button appeared, but too subtle; refinement adds a centered "Secure session ended" sheet (Back to your tests / Stay here) → re-check below. **SUPERSEDED 2026-09-15 by security slice 1**: there is no choice any more — the end lands on "Your tests" by itself |
| Join a sitting whose attempt is already submitted | Status line reads "You already handed this test in. Ask your teacher if you need it reopened." and the app stays on the entry screen | ✅ 2026-08-31 (James) — exact copy confirmed |
| Join with a code for a sitting you are not in | "That code is not open for you right now. Check it with your teacher." | ✅ 2026-08-31 (James, code AAAAAA) — exact copy confirmed |
| Back to your tests, then join and hand in again on another sitting | The button re-appears for the new attempt; no stale peek/event traffic from the old one | ✅ 2026-08-31 (James) — flow completed on FAWXJ7 after the 2PZP7E hand-in |

## 2026-08-31 UX pass 2 slice 8 — Cmd-E (Session menu)

Diagnosis first: the shipping client never had a Cmd-E item (PoC-A did);
the hand-run beep was an unbound key, not a regression.

| Check | Expected | Result |
|---|---|---|
| Cmd-E with a session active, focus inside an answer field | Session ends exactly like the End secure session button (`emergency end control pressed` in the log, `emergency_exit` event, Back to your tests appears); no beep | ✅ 2026-08-31 (James) — ended like the button, no beep (affordance note above) |
| Cmd-E with no session active (entry screen, or after DID END) | Nothing happens (item disabled); a beep here is fine | ✅ 2026-08-31 (James) — nothing happens |

### Re-check after the same-day refinements (dialog + in-page button)

| Check | Expected | Result |
|---|---|---|
| End secure session (Cmd-E or button) | A centered "Secure session ended" sheet: Back to your tests / Stay here; Stay here keeps the unlocked attempt; Back lands on Your tests | ~~✅ 2026-08-31 (James) — sheet shown; Stay here and Back both behave~~ **SUPERSEDED 2026-09-15 by security slice 1**: "Stay here" is gone — it left the whole test rendered on an unlocked Mac. The end now lands on "Your tests" first and the sheet has one button. Re-run below |
| Hand a test in | A "Back to your tests" button appears beside "Handed in. You can close the app." and lands on Your tests | ✅ 2026-08-31 (James) — in-page button beside the notice lands on Your tests |
| Cmd-Q mid-session | No sheet flashes on the way out; the app quits cleanly | ✅ 2026-08-31 (James) — clean quit, no sheet flash |

## 2026-09-01 E5 slice 2 — stimulus / item sets on the student page

Built the same night as the design tool's slice 1 (`docs/stimulus-design.md`). The
page renders a set's stimulus once, above the first of its questions, through the
same text-and-image path a stem uses; the questions of a set are indented under it.
`own_page` renders like `inline` on this one-scrolling-page client (James: one page is
the MVP shape; per-question paging is on the roadmap). `swift test` proves the tree
the renderer builds (RendererStimulusTests, DeliveryBundleTests on the regenerated
fixture); these rows are what WebKit shows.

Setup: on the design tool (local dev or the origin once deployed + migrated), a
draft with three questions, "Add stimulus above" on question 2, an image and a line
of text in the stimulus, "Join stimulus above" on question 3, publish, start a test
session; the client with `SECURE_TEST_SIMULATE_LOCKDOWN=1` unless a real session is
wanted.

| Check | Expected | Result |
|---|---|---|
| Join and open the test | A shaded block labelled "Questions 2–3" sits between question 1 and question 2 with the text and the image; questions 2 and 3 are indented under it; question 1 and any later question are not | ✅ 2026-09-02 (James at the screen, Claude driving setup). Local dev `localhost:3000`, `SECURE_TEST_SIMULATE_LOCKDOWN=1`, minted student token (no Google sign-in), rebuilt app 2026-09-02 08:45. Fixture seeded straight into the dev DB — 8 items, an inline set over Q2–Q3 carrying a real PNG (Unit 0's Table 1) plus a line of text, and an `own_page` set over Q5–Q6. Block present between Q1 and Q2 with the image and the text; exactly Q2 and Q3 indented, Q1 and Q4 not. **The block's label text was not separately checked** — the walkthrough asked about presence, image and indentation, so "Questions 2–3" as wording is unverified. |
| Answer questions 2 and 3, hand in | Answers save and hand in exactly as before (the block is display-only, nothing posts for it) | ✅ 2026-09-02. Confirmed server-side, not just on screen: attempt `21d83546-…` is `submitted` with **8 responses** — one per item, including both set members; nothing posted for the set itself. Client stderr shows one `response:` line per item, then `attempt … handed in`, `lockdown ending: hand-in confirmed`, `DID END`. |
| The same bundle through File → Open Test Bundle… (~~`.securetest`~~ **`.json`** — see note) | Same block, same layout, offline notice as usual | ✅ 2026-09-02. Delivery bundle exported straight from `/api/assessments/<id>/delivery` to `~/Desktop/client-checks-bundle.json` (81 KB), opened with Cmd-O from the entry screen. Same block, same layout as online — image included. Stderr: `open test bundle: …`, `bundle source: …`, `bundle loaded: 8 items, test_id=11f44796-…`. Worth knowing: the image renders from **base64 inlined in the bundle** (one asset, 78,808 b64 chars), not a fetch — the page's CSP forbids it making a request at all, so this is the path that would break first if assets ever stopped being inlined. |
| A stimulus set to "On its own page" in the editor | Renders exactly like inline on the client (no page break, no separate screen) — expected for the MVP; note it here if it reads wrong to a student | ✅ 2026-09-02 — "pass for MVP" (James). The `own_page` set over Q5–Q6 renders inline like every other block; James did not flag it as reading wrong to a student. Per-question paging stays on the roadmap. |
| ~~A stimulus containing `$x^2$`~~ **(expectation superseded)** | ~~Shows the raw `$x^2$`~~ — written the same evening, hours before the KaTeX slice landed the same night. **Rendered math is now the correct outcome**, not raw source; the live check is the KaTeX table below. | ✅ 2026-09-02 under the corrected expectation: the `own_page` stimulus's `$$E = mc^2$$` renders, centred and larger than body text. No `$` visible. |

> **Extension correction (2026-09-02).** The rows above say `.securetest`.
> The open panel actually filters on **`.json`** — `OfflineBundle.fileExtension`
> is `"json"` (`client/SecureTestCore/Sources/SecureTestCore/OfflineBundle.swift:21`),
> on the reasoning that a delivery bundle is `DeliveryBundleSchema` JSON on the
> wire. A file named `.securetest` is not offered by the panel. Either the doc
> or the extension should change; the code is what ships today.

## 2026-09-01 KaTeX in the shipping client (ADR 0009 port)

The Phase 5 page had reserved the CSP for KaTeX but never carried the library
over from PoC-B, so `$x^2$` reached students as source (found during E5 slice 2,
James queued this next). Now `client/scripts/vendor-katex.mjs` vendors the design
tool's own KaTeX build (0.16.47, the version the preview renders with) plus the K12
macros into the package; `KatexBundle` inlines CSS with woff2 data URIs, the
library and auto-render; the renderer calls `renderMathInElement` on the built
tree with the design tool's options (errors red, never thrown; strict off; trust
off). `swift test` proves the assets load and `renderToString` renders a macro under
JavaScriptCore; these rows are WebKit.

Setup: a draft with a stem `Solve $\frac{1}{2}x = \half$`, a choice `$x^2$`, a
matching item with `$\mathrm{H_2O}$` on one side, a stimulus with `$$E = mc^2$$`
on its own line, and a stem with a deliberately broken `$\frac{1}{$`; publish,
start a session.

| Check | Expected | Result |
|---|---|---|
| Open the test | Rendered math in the stem, the choice, the match side and the stimulus — no `$` visible; the display-mode line is centred and larger; fonts look like KaTeX's (serif math), not a fallback | ✅ 2026-09-02. All four surfaces: stem `Solve $\frac{1}{2}x = \half$` (the `\half` K12 macro resolves, so the vendored macros load), choice `$x^2$`, match sides `$\mathrm{H_2O}$` / `$\mathrm{CO_2}$`, and the display-mode `$$E = mc^2$$` in the stimulus — centred and larger. No `$` anywhere. |
| The broken expression | Renders in red as its source (`\frac{1}{`) and the rest of the page is unaffected | ✅ 2026-09-02 — the deliberately malformed `$\frac{1}{$` in Q8's stem rendered red as source, rest of the page unaffected (every later item still rendered and answered). |
| Answer every item type and hand in | Unchanged: radios/checkboxes still post, match still pairs, hand-in lands | ✅ (partial) 2026-09-02 — **not every item type**. The fixture carried `multiple_choice_single`, `short_text` and `match` only; radios posted, match paired (two `response:` lines as pairs were set), hand-in landed with 8/8 responses. `multiple_choice_multi`, `essay`, `order`, `hotspot` and `drawing_upload` were NOT exercised with math on this run. |
| Page load feel | No visible delay opening the test compared with before (the page carries ~600 KB more inline; PoC-B measured this as fine) — note if a real session on the test fleet's Macs feels slower | NOT ASSESSED 2026-09-02 — not asked during the walkthrough, and a dev Mac on localhost is the wrong place to judge it. Belongs to a real session on a test-fleet Mac. |
| File → Open Test Bundle… with the same bundle | Same rendering offline | ✅ 2026-09-02 — same bundle, same session as the E5 offline row above. Every math surface identical to online: the `\frac{1}{2}x = \half` stem, the `$x^2$` choice, the `$\mathrm{H_2O}$` / `$\mathrm{CO_2}$` match sides, the centred `$$E = mc^2$$`, and the broken `$\frac{1}{$` still red. KaTeX is inlined in the app (CSS with woff2 data URIs), so offline was never expected to differ — now shown, not assumed. |


## 2026-09-02 E6 — bold and italic in the shipping client

Fixture on the origin: `E6 / E7(b) hand-run 2026-09-02` (`ea0284c1-c8cb-4fb6-896c-21349ef282a6`),
Published 2026-09-02 with the stems, choices, match pairs and stimulus below and
the two E7(b) short-text items. Start a session from its Test sessions tab with
**Picked students** (James's account has no sections). Rebuilt app: DerivedData
`SecureTest-gwoymhsfucmcdzaznczoqsmmosaf/Build/Products/Debug/SecureTest.app`
(2026-09-02 11:55; E6 + E7(b) verified in `SecureTest.debug.dylib`).

**2026-09-02 attempt: NOT RUN.** Setup got as far as a one-day
`roster_section_teachers` row for James on one of the test student's current
sections, so that student appears under Picked students (the row expires at
the 06:00 PT import — absence-deactivates), and the client launched against
the origin with simulated lockdown. Then the district-wide reset of student
usernames and passwords that day meant no student sign-in was possible; the
rows wait for the replacement credentials. The student's number stays out of
the repo: it lives in the script in James's home directory,
`~/secure-test-hand-teacher-row.sh` (the README's ad-hoc recipe — temporary SG
rule, read-only checks, one insert, verification, revoke on exit; the Mac's
public address on the district network is the shared NAT, so the rule stays
as brief as the script makes it). To retry: run that script from a normal
terminal, reload the fixture's Test sessions tab, Picked students → the
student → Start session, then launch the client:
`SECURE_TEST_SERVER=https://<origin> SECURE_TEST_SIMULATE_LOCKDOWN=1 bun --env-file=design-tool/.env.local client/scripts/launch-client.ts <the .app>`.
Observed on the way: the Test sessions tab sat on loading skeletons for about
ten seconds before the form appeared (the SittingsPanel stall on file).

Rebuild first: the installed app predates E6. Fixture: a draft with the row-38
stem (`Which is **NOT** an _abiotic_ factor? Solve $x_1$`), a choice `a **fern**`,
a match item with `_Dog_` → `**Puppy**`, and a stimulus `**Read** the _passage_ first.`

| Check | Expect | Result |
|---|---|---|
| Open the test | The stem shows NOT in bold and abiotic in italic with no `**` or `_` visible; `$x_1$` is rendered math; the choice's "fern" is bold; the match left "Dog" is italic; the match dropdown reads "Puppy" with no markers; the stimulus block shows "Read" bold and "passage" italic | |
| Answer and hand in | Unchanged — the markup is display-only, responses post as before | |

## 2026-09-02 E7(b) — formula-aware short-text answers

Rebuild first. Fixture: a short-text item whose stem carries math (e.g.
"Formula of water, given $\mathrm{H}$ and $\mathrm{O}$?", key `H2O`) and a
plain one ("Capital of Washington?", key `Olympia`).

| Check | Expect | Result |
|---|---|---|
| Open the test | The math item shows the hint line under its field; the plain item shows none | |
| Type `H_2O` in the math item | A rendered H₂O appears under the field as you type; the field keeps the raw `H_2O` | |
| Type `x^2 50%` then clear the field | Preview shows x² 50% (no red); clearing empties the preview | |
| Type `Olympia` in the plain item | No preview appears | |
| Hand in, then score (design tool Results) | The `H_2O` response scores 1 against key `H2O`; `Olympia` scores 1 | |

## E12 slice 3 — the outline written in place (2026-09-02)

Rebuild first. Fixture on local dev: an Outline assessment with one essay
question; an Essay assessment whose stimulus set names that question as its
source (PATCH `source_item_id`) with lead-in "Your outline:"; the student
admitted to the Essay only (no Outline attempt).

| Check | Expect | Result |
|---|---|---|
| Join the Essay | The stimulus block shows "Your outline:" and, under it, "You have not written your outline yet…" with an empty writing area above the essay question | ✅ 2026-09-03 on the origin (the hand-run fixture's Q1 set, own_page, source = the Outline question): the passage page showed "Your outline:" and the writing area with the "You have not written your outline yet…" hint. |
| Type an outline, click away | "Saved." under the area; server: a response on the Essay attempt keyed by the Outline question's id, `{type: essay, text}` | ✅ 2026-09-03 — "Saved."; the log shows `response: item=<Outline question> type=essay` on the hand-run attempt; the queue read "Outline: written inline (4 words)". |
| Quit, relaunch, rejoin | The block reads "Your outline. You can still change it here." with the text prefilled; editing and clicking away saves again | NOT CHECKED 2026-09-03 in this form — the relaunch happened on the import copy after the Outline was handed in (next row). |
| Now answer the Outline assessment itself (a second sitting), then rejoin the Essay | The block shows the lead-in, a blank line and the Outline answer as plain text — no writing area | ✅ 2026-09-03 — the student handed in the Outline, then joined an import copy of the test: the passage showed the lead-in and the Outline text as plain text, no writing area (James at the screen). |

## E3 slice 3 — the table the student fills in (2026-09-02)

Rebuild first (the installed app predates the type; an older client refuses
the whole bundle with `unknown item type "table"` — by design, so a student
is never handed a shortened test). Fixture on local dev: a Published
assessment with one table question — stem "Enter the counts", columns
`Observed (o)` / `Expected (e)` / `$(o-e)^2$`, rows `Middle` / `**Total**`,
corner "Chamber position", expected answers `12` in Middle × Observed and
`1.5` in Total × Expected, scoring Auto — plus a second table whose row
labels are all blank (three trials × `Mass (g)`).

| Check | Expect | Result |
|---|---|---|
| Open the test | A bordered grid under the stem: the corner caption, the three headings (the third rendered as math, no `$`), two labelled rows (Total in bold, no `**`), one text field per body cell; the second table shows only its heading row and three rows of fields — no label column | ✅ 2026-09-03 (origin, rev 9; James at the screen, Claude on the teacher side). Fixture: `Hand-run 2026-09-03 rows 43–56`, paged, three tables (hand-made keyed, hand-made unlabelled, the Unit 0 import). Grids rendered with headings, the math heading as KaTeX, the corner, one field per cell; the unlabelled table with no label column. |
| Tab from the stem | Focus moves left-to-right, top-to-bottom through the cells; each field is announced as "<row>, <column>" (VoiceOver) | NOT CHECKED 2026-09-03 — VoiceOver announcement not tried. |
| Type `12` in Middle × Observed and click away | stderr: one `response:` line with `type: table` and `cells: {r1: {c1: "12"}}` — nothing for the other cells | ✅ 2026-09-03 — the log shows one `response: … type=table` per edited cell (3 for the keyed table, 6 for the unlabelled one, 3 for the Unit 0 table); cell-by-cell contents not read from the log (it names the type, not the cells). |
| Type `1.50` in Total × Expected, then clear Middle × Observed | Two more `response:` lines; the last carries only `{r2: {c2: "1.50"}}` | PARTIAL 2026-09-03 — posts observed per edit; the exact cells were not compared against the log. |
| Clear the last field too | No further `response:` line (an all-blank grid is no response) | NOT CHECKED 2026-09-03. |
| Hand in, then the design tool's Results | The table's cell reads `1 / 2` — `1.50` matched `1.5` (numbers compare as numbers), the cleared cell scored 0 | ✅ 2026-09-03 on the second attempt (import copy): 12 / 4 / 1.5 in the keyed table → Results `3 / 3` after the scoring pass. First attempt: the student's 12 / 1.50 went into the keyless Unit 0 table, so the keyed table read 0 / 3 — not a defect; the `1.50` = `1.5` case stays test-covered only. |
| Scoring queue (set the item to Hand-scored, hand in again from a second student) | The card shows the grid with the student's text in each cell and "✓ / ✗ expected …" under the two keyed cells; "Points (of 2)" | NOT RUN 2026-09-03 — and finding E3-F1: a keyless table left on the default (auto) never reaches the queue at all; see docs/design-tool-manual-checks.md row 52. |
| File → Open Test Bundle… with an exported delivery bundle carrying the table | Same grid offline; typing posts `response:` lines that the host logs and ignores | NOT RUN 2026-09-03. |

## Client paging — one question at a time (2026-09-02)

Rebuild first (the same rebuild as E12 / E3). Fixture on local dev: a
Published assessment with Settings → "How students move through the test" =
**One question at a time**, nine questions, an **own_page** stimulus over
questions 2–3 and an **inline** stimulus over questions 5–6; a second copy of
the same assessment left on **One scrolling page**.

| Check | Expect | Result |
|---|---|---|
| Open the paged test | Only question 1 shows, headed "QUESTION 1 OF 9"; a bar fixed to the bottom reads Previous (disabled) · "Question 1 of 9" · Next, with a strip of page buttons `1 P 2 3 4 5–6 7 8 9 Review` and `1` highlighted | ✅ 2026-09-03 (origin, rev 9; James at the screen). The fixture's Q1 sat in an own_page set, so the PASSAGE page came first, then one question per page; bar and strip as described. |
| Next | The passage page: "PASSAGE FOR QUESTIONS 2–3" with the stimulus (text and image) and nothing else; the page scrolls to the top and VoiceOver announces the label | ✅ 2026-09-03 — passage page with the stimulus (and, on this fixture, the E12 writing area). |
| Next again | Question 2 alone, with "Show the passage" collapsed above it; opening it shows the same passage; Previous returns to the passage page (the passage is back there, not duplicated) | ✅ 2026-09-03 — "Show the passage" collapsed above the question; the passage travels back on Previous. |
| Jump to `5–6` on the strip | One page headed "QUESTIONS 5–6 OF 9" with the inline stimulus on top and both questions beneath, scrolling within the page | ✅ 2026-09-03 — the inline set pages (two hand-made tables; the Unit 0 set of four) rendered stimulus on top, questions beneath. |
| Answer on several pages, then `Review` | "REVIEW AND HAND IN", "9 questions. Go back to any of them, or hand in.", ten buttons (the nine questions and the passage) that jump, and the Finish and hand in button; Next is disabled here | ✅ 2026-09-03 — review page with the jump list and the hand-in button. |
| Hand in from the review page | Same as today: "Handed in. You can close the app." and the way home | ✅ 2026-09-03 — "handed in" in the log, DID END. |
| Open the scrolling copy | Exactly as before this build: one page, no bar, the own_page stimulus rendered inline | NOT RE-CHECKED 2026-09-03 (the scrolling client was verified 2026-09-02 before paging existed; the scroll path's tree is byte-identical by construction and test). |
| An E12 assessment set to paged, the outline not yet written | The passage page carries the writing area; on question pages it sits inside "Show the passage"; typing there saves ("Saved.") from either place, and there is only ever one writing area | ✅ 2026-09-03 — the writing area sat on the passage page; typing there posted `type=essay` under the Outline question's id (log) and the queue later read "written inline (4 words)". The disclosure copy was not separately exercised. |
| File → Open Test Bundle… with a paged bundle | Same paging offline; a bundle without the field is one scrolling page | Second half ✅ 2026-09-03 afternoon — the harness fixture (no `layout`) opened as one scrolling page. A paged bundle offline: NOT RUN. |
| Answer questions 1 and 4, quit the app, relaunch and rejoin the paged test | The strip shows `1 ✓` and `4 ✓` in green from the start (the server's saved answers, not this session's), the review page reads "2 of 9 answered." with "Question 1 · answered" and "Question 2 · not answered"; answering another question turns its button green at once; a saved drawing turns green only after "Saved."; the `5–6` button turns amber with one of its two answered | ✅ marks / ❌ experience, 2026-09-03: after the relaunch the client rejoined the same attempt ("resumed"), the strip showed green checks on 1, 4 and the keyed table from the start and the review page read "3 of 12 answered" — but the fields were EMPTY (no prefill from saved answers, the documented v1 limit), and James read that as lost answers and re-answered. **Finding P-1, DECIDED 2026-09-03: prefill from the server, high-priority build** (`docs/client-paging-design.md`). |

## Client-fixes batch 1b — the essay box (2026-09-03)

`docs/client-fixes-batch-2026-09.md` §1b, #4. Rebuild first (the batch's
single rebuild). Fixture: any Published assessment with an essay question and,
for the last row, an E12 set whose outline is not yet written.

| Check | Expect | Result |
|---|---|---|
| Open a test with an essay question | The answer box is about ten lines tall and full width, styled like the short-text field (border, padding, the page font) — not WebKit's two-row default | ✅ 2026-09-03 (origin, rev 10, the client-fixes hand-run fixture; James at the screen): "the essay box looked great" — the tall bordered box, not the two-row default. Noted on the way: predictive text auto-completed in the box under SIMULATED lockdown (the simulator applies no keyboard config; finding 8.4 under a real session — `docs/roadmap-2026-09.md`, "Findings from the 2026-09-03 sitting"). |
| Drag the box's corner | It grows taller (vertical only); the width stays the column's | ✅ 2026-09-03 — the drag succeeded (James). |
| An E12 set with the outline unwritten | The writing area is unchanged from before this build (its own 140 px rule) | NOT RUN 2026-09-03 (no E12 set in the fixture). |

## Client-fixes batch 1b — Clear answer (2026-09-03)

`docs/client-fixes-batch-2026-09.md` §1b, #3. Rebuild first (the same
rebuild as the essay box). Fixture: any Published assessment with a
multiple-choice single and a multiple-choice multi question.

| Check | Expect | Result |
|---|---|---|
| Answer a multiple-choice question, then click Clear answer | stderr shows a withdrawal / DELETE and no response line | ✅ 2026-09-03 (origin, rev 10; James at the screen, Claude reading stderr): `response: item=… type=multiple_choice_single` then `withdraw: item=…` for Q1, nothing further for that item. |
| Quit and relaunch, rejoin the same attempt | No green mark on that question on the strip/review; the field shows no selection | ✅ 2026-09-03 — "resumed"; Q1 came back empty with no mark (James). |
| The teacher's review (Scoring queue / Results) for that attempt | Shows no answer for that item | ✅ 2026-09-03 — Results reads `no_response` for Q1 (and for Q2, cleared on the resumed attempt — the P-1 row); neither is in the Scoring queue. |
| Click Clear answer on a never-answered item | The DELETE returns 204 (idempotent) and nothing else happens | NOT EXERCISABLE — the button is disabled until a choice is made (by design), so the page cannot produce the case; the route's idempotent 204 stays covered by its test. |
| File → Open Test Bundle… (offline), answer then Clear | stderr shows `withdraw ignored` and no crash | ✅ 2026-09-03 — the harness fixture via Cmd-O: `response: … type=multiple_choice_single` then `withdraw ignored: no server session`; the app quit cleanly. |

## P-1 — saved answers come back on resume (2026-09-03)

`docs/resume-prefill-design.md` slice 3. Rebuild first (the batch's single
rebuild) and DEPLOY the design-tool side first — the prefill rides the
delivery bundle, so an un-deployed server sends no `saved_responses` and
every row below reads as "not built". Fixture: one Published assessment
carrying every item type (multiple choice single and multi, short text,
essay, match, order, hotspot, drawing, table), set to **One question at a
time** so the strip marks are visible beside the fields.

| Check | Expect | Result |
|---|---|---|
| Answer one of EVERY type, including a drawing saved to "Saved.", then quit the app (Cmd-Q) | stderr shows a response line per answer and an upload for the drawing; the session ends cleanly | ✅ 2026-09-03 (origin, rev 10, fixture `Client-fixes hand-run 2026-09-03`, paged, 11 questions; James at the client, Claude on the teacher side): a response line per answer (multi ×2, short_text, essay ×2, match ×3, order ×4, hotspot ×5, table ×4; the MC single answered then withdrawn on purpose) and `drawing saved` ×4 (the three drawings, the grid one twice around a Clear); Cmd-Q → `quit requested with lockdown active — ending the session first` → `DID END`. |
| Relaunch, sign in, rejoin the same test | "resumed" in the log, and every field holds the answer given before the quit: the chosen radio / checkboxes, the typed short text (with its formula preview), the essay text and its word count, each match dropdown on its saved right, the order rows in the saved arrangement, the marked hotspot region highlighted, every filled table cell | ✅ 2026-09-03 — `joined listed sitting … (resumed)`, `bundle fetched: 11 items`; the fields came back with their answers (James: Q2's boxes, the Q9 picture, Q3's text, Q1 empty as cleared). The per-type detail — formula preview, word count, order rows, hotspot highlight, table cells — was not itemised in the report. |
| The drawing question after the relaunch | The canvas shows the PICTURE that was saved, and the status beside Clear / Save drawing reads "Saved." | ✅ 2026-09-03 — "saw prior drawing" on the grid question (James). |
| The strip and review page after the relaunch | The green marks are exactly the questions whose fields show an answer — no mark over an empty field, no filled field without a mark; the review count agrees | NOT ITEMISED 2026-09-03 — no mismatch reported; the count was not read out. |
| Nothing is re-sent by the restore | stderr shows NO response / upload lines between the join and the student's first change (a restore is not an answer) | ✅ 2026-09-03 — between `DID BEGIN` and the first change (the Q2 withdrawal) stderr holds only focus lines. |
| Change one restored answer and hand in | The change posts as usual, and the teacher's Scoring queue / Results shows the CHANGED answer, not the original | ✅ 2026-09-03 — Q3 changed 42 → 43: one `response: … type=short_text`, `attempt … handed in`, `lockdown ending: hand-in confirmed`; after the scoring pass Results reads 0 / 1 for Q3 (key 42) — the changed answer was scored, not the original. |
| Clear answer on a restored multiple-choice question | The button is enabled from the start (no need to re-pick first); clicking it withdraws — the selection clears, the strip mark drops, and the teacher's review shows no answer for that item | ✅ 2026-09-03 — Q2 (multi): "clear answer works" (James); stderr `withdraw: item=…` as the first change after the resume; Results reads `no_response` for Q2. |
| Press Save drawing on a restored drawing without drawing again | It uploads rather than answering "Draw something first." (the restored canvas counts as marked) | ✅ 2026-09-03 — Q9 Save with no new stroke: `drawing saved for item …` (15:49 PT) and a new S3 object under the attempt. |
| A drawing too large to inline (over 2 MB) or stored as something other than PNG/JPEG | The canvas is blank but the status still reads "Saved."; the strip mark is still green | NOT RUN 2026-09-03 — not producible by hand; `delivery-api` covers the pending-slot / non-image cases. |
| File → Open Test Bundle… (offline), and any fresh attempt | Unchanged from before this build: no bundle field, no prefill, empty fields | ✅ 2026-09-03 — fresh attempt: pass 1 opened with empty fields and no marks; offline: the harness fixture via Cmd-O opened with every field empty and no marks (James). Seen on the way: the fixture's only asset is a 1 × 1 PNG, so its stem, stimulus and hotspot images render as single dots — images do render offline; and the hotspot's two regions sat as grey buttons beside the dot, the CSS defect recorded in `docs/roadmap-2026-09.md` (batch 0b). |

## Batch 0b slice 1 — hotspot regions over the image (2026-09-03)

`docs/roadmap-2026-09.md` "Findings from the 2026-09-03 sitting". Rebuild
first. Fixture: any Published assessment with a hotspot whose image is a real
PNG (the 2026-09-03 client-fixes fixture's hotspot image is corrupt — add a
hotspot with an Images-page asset, or the harness fixture offline, whose image
is 1 × 1 and useless for this).

| Check | Expect | Result |
|---|---|---|
| Open the hotspot question | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac (reading H-Y: the hover box is the theme `--accent`, dashed yellow — this row predates batch 4's tokens; expectation superseded) |
| Click a region, then another | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Tab to a region | ❌ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — finding HS-1: Tab never reaches a region and the arrows do nothing (the regions are plain `<button>`s; WebKit skips buttons on Tab unless the Mac's keyboard navigation is on — the math pad works because it sets `tabindex`) |
| Narrow the window until the picture shrinks | NOT EXERCISABLE 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — fullscreen lockdown cannot be narrowed |
| Quit, relaunch, rejoin (P-1) | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |

## Batch 0b slice 2 — the math preview on every short-text answer (2026-09-03)

`docs/roadmap-2026-09.md` "Findings from the 2026-09-03 sitting" (James: a
math answer should always render, not only when `_` / `^` are typed).
Rebuild first. Fixture: any Published assessment with a short-text question.

| Check | Expect | Result |
|---|---|---|
| Type `mitochondria` | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Type `New York` | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Type `H_2O`, then `x^2` | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Clear the field (or leave only spaces) | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Type `a {b` | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac by current design — the preview shows "a" plus the S-4 note "Can't read that as math yet — keep typing." (math entry 4b replaced the red raw text; expectation superseded) |

## Batch 0b slice 3 — a match is answered when every pair is set (2026-09-03)

`docs/roadmap-2026-09.md` "Findings from the 2026-09-03 sitting" (James: the
strip showed a check on the first match rather than when all were made).
Rebuild first. Fixture: a Published assessment set to **One question at a
time** with a three-pair match question. Order and table keep the old rule
(marked on the first post) by decision.

| Check | Expect | Result |
|---|---|---|
| Set the first pair, then the second | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Set the third pair | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Put one dropdown back to "Choose…" | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Quit with two of three pairs set, relaunch, rejoin | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |

## Drawing background — grid and axes (2026-09-03)

`docs/drawing-background-design.md` slice 2. Rebuild first (the batch's
single rebuild) and DEPLOY the design-tool side first — the background rides
the delivery bundle inside `canvas`, so an un-deployed server sends no
`background` and every row below reads as blank. Fixture: one Published
assessment with three drawing questions — Blank, Grid, and Grid with axes —
plus one drawing already answered in an earlier sitting (for the resume row).

| Check | Expect | Result |
|---|---|---|
| Open the question whose Background is **Grid** | The canvas is white graph paper: 40 px squares, light grey lines with every fifth line darker; no axes | ✅ 2026-09-03 (origin, rev 10; the fixture's 800 × 500 Grid question) by the stored PNG read back from S3: white paper, 40 px cells, every fifth line darker, no axes. The on-screen look was not itemised by James. |
| Open the question whose Background is **Grid with axes** | The same paper plus an x and a y axis through the centre in the pen's dark colour, an arrowhead on the right end and on the top end, and small ticks at every cell along both axes; no numbers | ✅ 2026-09-03 by the stored PNG (800 × 600): the paper, both axes through the centre in the pen colour, arrowheads at the right and top ends, a tick per cell, no numbers. |
| Draw on either of them | The pen is dark and thick (2.5 px) over the paper — not a thin grid-coloured line — and the strokes sit on top of the grid | ✅ 2026-09-03 by the stored PNGs: dark thick strokes on top of the grid on both. |
| Press Clear on the grid or axes question | The strokes go, the paper stays exactly as it was | ✅ 2026-09-03 — the grid question was saved, cleared and saved again in pass 1 (`drawing saved` twice); the second PNG carries the paper intact with the new stroke. |
| Save the drawing, then open the stored PNG (teacher review, or the S3 object) | The image carries the paper as well as the strokes — the grid is IN the picture, not behind it | ✅ 2026-09-03 — the S3 objects under `responses/<attempt>/<item>/` read back with `aws s3 cp`: grid and axes are in the pictures. (Teacher review cannot show them — F-1.) |
| Quit, relaunch and rejoin, then look at that question | The restored picture sits on the paper with no doubled or misaligned grid (the saved PNG already carries its own) | ✅ 2026-09-03 — the prior drawing came back on the grid question (James); no doubling reported. |
| Open the question whose Background is **Blank** | Unchanged from before this build: a transparent canvas, no white paper, no lines | ✅ 2026-09-03 by the stored PNG: RGBA, transparent, the circle only. |
| A canvas whose height is not a whole number of cells (e.g. 1000 × 700) | The last row of squares is simply cut off at the bottom edge — accepted, not a bug | ✅ 2026-09-03 — the 800 × 500 grid (12.5 cells tall): the last row is cut at the bottom edge in the PNG. |
| If an OLDER client build is at hand: join with it and open the Grid question | A blank canvas, and the question still works — the older build ignores a field it has never heard of | NOT RUN 2026-09-03. |

## Signed build / branding (release plan slice 1, 2026-09-03)

`docs/client-release-plan.md` slice 1 + `docs/client-ui-pass-design.md` §C.
Nothing here is testable in `swift test` or by `xcodebuild`: an icon, a
panel, a sheet header and a drawn colour all need eyes. Rebuild first —
`cd client && xcodebuild -project SecureTest.xcodeproj -scheme SecureTest
-destination 'platform=macOS' build` — and note the sha the build stamped
(`plutil -p <app>/Contents/Info.plist | grep PSDBuildCommit`) before
starting, because two rows compare against it.

| Check | Expect | Result |
|---|---|---|
| Launch the built app and look at the Dock | The PSD emblem in white on a dark Pacific rounded tile — not the generic blank-page macOS app icon | ✅ 2026-09-07 — the notarized Developer ID build (`1.0.0 (c719eb586e45)`), James at the screen: the emblem tile in the Dock |
| Reveal `SecureTest.app` in Finder, and look at it in icon view and in a Get Info window | The same tile, sharp at every size; the Get Info name reads "Secure Test" | Not looked at 2026-09-07 |
| Secure Test → About Secure Test | A standard About panel: "Secure Test", and a version line reading `1.0.0 (<sha>)` where `<sha>` is the 12-character sha the build stamped. No second version line repeating "1" | ✅ 2026-09-07 — "Secure Test", `1.0.0 (c719eb586e45)` matching the stamp in the exported app's Info.plist |
| Close About; check the app menu itself | The first item is "About Secure Test", then a separator, then "Quit Secure Test" (Cmd-Q) — and Cmd-Q still ends a live session the way it did before | Not looked at 2026-09-07 (Cmd-Q not pressed this run; hand-in ended the session) |
| The main window's title bar | "Secure Test" (unchanged by this slice — the row is here to catch a regression from the display-name change) | Not looked at 2026-09-07 |
| Sign in: press Sign in with Google and look at the top of the sheet | A dark Pacific header strip carrying the white PSD emblem at the left, then "Sign in with your school account" in white, and Cancel at the right. The Google page below is unchanged, and sign-in completes as before | ✅ 2026-09-07 — Pacific header with the emblem; sign-in completed under the hardened runtime (real ClassLink + MFA) |
| With the sheet open, press Cmd-Q | Still tears the sheet down and quits — no beep (the `AuthSheetWindow` catch is untouched by the header change) | Not run 2026-09-07 |
| In a sitting, have the teacher request a peek and watch the student's notice strip | The strip is PSD Whulge (a mid blue-teal), not the previous indigo, and the text is still readable on it | Not run 2026-09-07 (no peek requested) |
| Look at the peek frame the teacher receives for that same request | The strip appears in the captured image in the same Whulge — `cacheDisplay` still paints it | Not run 2026-09-07 |

## Signed build — the notarized Developer ID app (release plan slice 2, 2026-09-07)

`docs/client-release-plan.md` slice 2. The app under test is the
`xcodebuild archive` → `-exportArchive` (method developer-id) → `notarytool
submit` (Accepted) → `stapler staple` output of `c719eb5`, signed with the
profile IT issued 2026-09-04 (`SecureTest Developer ID`, AAC capability,
expires 2044-08-30; Xcode's double-click did not install it — copied by UUID
into `~/Library/Developer/Xcode/UserData/Provisioning Profiles/`). Launched
through `client/scripts/launch-client.ts` against the origin with
`SECURE_TEST_SIMULATE_LOCKDOWN=` blanked (the variable sits in
`design-tool/.env.local`, and the launcher forwards it — the first launch of
the day ran SIMULATED for that reason; check the log's `lockdown session:`
line before trusting a run). Demo student, one-day teacher row inserted by
the ad-hoc script, `Chemistry sample` (16 items — an assessment the student
had never attempted, because an attempt is unique per assessment + student
and there is no delete path; roadmap finding 2026-09-07).

| Check | Expect | Result |
|---|---|---|
| Static checks on the exported app | `codesign -d --entitlements -` lists AAC + app-sandbox + network.client + files.user-selected.read-only; `Contents/embedded.provisionprofile` present; `codesign -vvv --deep --strict` valid; `spctl -a -vv` accepted, `source=Notarized Developer ID` after stapling; Info.plist carries `PSDBuildCommit` | ✅ 2026-09-07 — all six, before and after notarization (four entitlement keys plus the profile's application- and team-identifier) |
| Launch, sign in, join — any TCC or permission prompt | None (D-R4: self-render monitoring needs no Screen Recording) | ✅ 2026-09-07 — none at any point. **D-R4 CONFIRMED: no TCC grant, no PPPC profile needed for the shipping client** |
| Join a sitting on the entitled, hardened-runtime build | log: `lockdown session: REAL AEAssessmentSession (entitled binary)` → `begin() called` → `DID BEGIN`; the Mac visibly locks | ✅ 2026-09-07 — exact sequence; menu bar / Dock / switching gone |
| Answer and hand in inside the session | responses saved (`response: item=… type=…`), `handed in`, then `lockdown ending: hand-in confirmed` → `end() called` → `DID END`; the Mac comes back | ✅ 2026-09-07 — two essays + two short texts saved, handed in, clean `DID END`, desktop back |
| Join a sitting whose attempt is already submitted | refused client-side: `join declined: attempt … is already submitted — staying on the entry screen` (finding 10.1) | ✅ 2026-09-07 — seen on the `E6 / E7(b)` sitting during the (simulated) first launch, on the origin |
| KaTeX in the real session | sub/superscripts render in stems | ✅ 2026-09-07 — James: subscripts and superscripts displayed correctly in `Chemistry sample` |
| Predictive text in the essay inside the REAL session (finding 8.4) | no inline completion with `predictiveKeyboard=false` | **OPEN** 2026-09-07 — James did not watch for it; re-check on the next real sitting before closing 8.4 |
| Install the configuration profile (`client/config-profile.example.mobileconfig`, real values from the ops repo) FIRST, then install `SecureTest-1.0.0.pkg` from the release on a district Mac (Jamf or by hand), launch `/Applications/SecureTest.app` | Gatekeeper opens it with no warning; the card shows Sign in with Google (NOT the not-set-up message) and stderr reads `config: server URL from managed preference` / `config: google client id from managed preference`; sign in, join, one real session (`REAL AEAssessmentSession` → `DID BEGIN` → hand in → `DID END`), no TCC prompt; About reads `1.0.0 (c719eb586e45)` | **✅ 2026-09-14 — installed through Jamf** (v1.3.0: the pkg by policy plus the `com.apple.ManagedClient.preferences` profile; IT's install went without incident) on a district student Mac, James at the keyboard, Claude on the teacher side: a Finder launch showed Sign in with Google (the managed preferences reached the sandboxed app — NOT the not-set-up message), no Gatekeeper warning reported; a real student signed in, "Your tests" listed the section sitting, join → the Mac locked (real session), the pilot assessment's four sources rendered, a teacher peek notice arrived and was dismissed, hand in → the Mac came back and Your tests showed the test as handed in; no TCC prompt at any point. A second real session the same afternoon ran to the time limit and ended on its own. Not read: stderr (Finder launch) and About's version string. **Batch 2's last row — closed** |

Wanted after seeing the signed app (James, 2026-09-07), for batch 4's UI
pass: brand the grey AAC background, the home (entry) screen and the
hand-in buttons — recorded in `docs/client-ui-pass-design.md` §D.

## Observability slice 4 — `errors.log`, the drain, crash capture (2026-09-07)

`docs/observability-design.md` slice 4. The sink's line shape and the drain's
batching ARE covered by `swift test` (Core). What is not, and cannot be, is
everything below: each row needs a running app, a real server, and — for two
of them — a process that dies.

The file under test is
`~/Library/Containers/net.psd401.securetest.client/Data/Library/Application Support/SecureTest/errors.log`
(the sandbox container's Application Support, beside `responses.sqlite`). JSON
lines; read it with `tail -n 5 <that path>`. Every line carries `kind`,
`message`, `app_version`, `app_commit`, and `attempt_id` when an attempt was
open.

The crash row needs the app launched with `SECURE_TEST_DEBUG_CRASH=1`, which
is the only thing that puts **Session → Trigger Debug Crash (SIGABRT)** on the
menu. A shipped build has no such item.

| Check | Expect | Result |
|---|---|---|
| Launch the app and look at stderr | `[security] errors.log open at …/SecureTest/errors.log` — the sink opened. (If it says "errors.log unavailable", every row below is moot and that is the finding) | ✅ 2026-09-08 (client sitting, real AAC session, Debug build of `a755671`): the sink opened at launch and stayed empty through the whole sitting — nothing failed |
| Signed OUT, enter a wrong session code and press Join | On screen: the usual join message. In `errors.log`: one new line, `"kind":"join_failed"`, `"context":{"via":"code"}`, this build's `app_version` / `app_commit`, and no `attempt_id` | Not run |
| Now sign in with Google (student account) | Within a second or two of the sign-in landing, stderr says `[security] errors: client-error drain sent N of N line(s)` and `errors.log` is EMPTY. Server side: a `client_error_events` row for that `join_failed` carrying this build's `app_commit` | Not run |
| Repeat the failed join with the SERVER STOPPED, then sign in against the stopped server | Nothing sent, and `errors.log` still holds the line — a failure keeps the file. Start the server and sign in again: it drains then | Not run |
| Launch with `SECURE_TEST_DEBUG_CRASH=1`, sign in, join a sitting, then Session → Trigger Debug Crash (SIGABRT) | The app dies at once (macOS may show its own crash report — that is the OS, not us). `errors.log` gained ONE line: `"kind":"crash"`, `"message":"fatal signal SIGABRT"`, this build's version and commit, and the `attempt_id` of the sitting just joined. It has NO `occurred_at` — a signal handler cannot read a clock | ✅ 2026-09-08 (sitting pass two; the launcher forwards `SECURE_TEST_DEBUG_CRASH`, `528833f`): the app died at once; `errors.log` held exactly one line — `{"kind":"crash","message":"fatal signal SIGABRT","app_version":"1.0.0","app_commit":"5b65f4cc28ca"}`, no `occurred_at` |
| Relaunch and sign in after that crash | The drain sends the crash line; the server row carries `occurred_at` stamped at drain time (documented, not a bug) and `context.attempt_id` naming the attempt that died | ✅ / ⚠️ half 2026-09-08: the next launch's sign-in logged `client-error drain sent 1 of 1 line(s)` and the file was empty afterwards; the server-side `client_error_events` row (its `occurred_at` and `context.attempt_id`) was not read back |
| Cause an error INSIDE an attempt — simplest is to join, stop the server, then answer an item (`SPOOL FAILED` / `responses DROPPED`) | The teacher's monitor row for that student flips to **Needs attention** while the sitting is still open (D-4, the `client_error` attempt event). The same error is also one line in `errors.log` | Not run |
| Same run, teacher side: open that attempt's event history | A `client_error` event with detail `{ kind, message }` — the kind is the short token (`spool_failed`, `responses_dropped`), not prose | Not run |
| `exit(70)`: launch with `SECURE_TEST_SIMULATE_LOCKDOWN=hangs`, join a sitting, press Cmd-E and wait out the teardown escalation | stderr: `lockdown UNRECOVERABLE — exiting`, process exits 70. `errors.log` gained one line, `"kind":"lockdown_unrecoverable"`, carrying the attempt id — written the same pre-formatted way the crash line is, because the main thread is presumed gone | Not run |
| Leave the attempt (Back to your tests), then cause any error on the entry screen | The new line has NO `attempt_id` — the binding is cleared when the attempt screen is torn down | Not run |
| Look at a line whose `message` came from a long error | Truncated at 2 000 characters; and nothing in any line is response text, a stem, a choice, a student name or a token (the design page's redaction rule) | Not run |

## Client sitting 2026-09-08 — results across the open row blocks

One real AAC sitting on the origin (James at the client, Claude on the
teacher side; fixture `Client rows hand-run 2026-09-08`, section-scoped
sitting, Debug build of `a755671`): `REAL AEAssessmentSession` → `DID BEGIN`
→ 23 responses across all ten items → handed in → `DID END`, no line in
`errors.log`. The first two launches hung on "Loading…" — the slice D
constraint defect fixed in `a755671` (see that commit; the lesson: an ObjC
exception inside a main-actor Task silently kills the main actor). What
each open block got from the sitting:

- **Batch 0b** — slice 1 (hotspot CSS): picture visible, regions clickable,
  multi-select posts (8 hotspot responses) ✅; **the selected fill is too
  subtle** (finding S-5). Slice 2 (math preview on every answer): the
  preview rendered; on malformed notation it shows raw `\mathrm{…` KaTeX
  error markup (finding S-4). Slice 3 (match mark on completion): three
  pairs posted; the mark itself was not watched.
- **Observability slice 4** — the sink opened at launch and stayed empty
  (nothing failed). **Pass two: crash + drain ✅** — with
  `SECURE_TEST_DEBUG_CRASH=1` (the launcher now forwards it, `528833f`)
  Session → Trigger Debug Crash wrote one line to `errors.log`
  (`{"kind":"crash","message":"fatal signal SIGABRT","app_version":"1.0.0","app_commit":"5b65f4cc28ca"}`, no `occurred_at` by design) and the
  app died; the next launch's sign-in logged `client-error drain sent 1 of 1
  line(s)` and the file is empty. The in-attempt `client_error` event row is
  still not run (no forced failure inside an attempt).
- **Slice A (theme)** — the page rendered on the tokens (James: Q7–Q10
  "all displays and functionality as expected"); **order rows sit too close
  to the stem and are too small** (finding S-3); the finish block, pips and
  focus ring were not called out either way.
- **Slice B (accommodations)** — NOT run (second pass with the overlay).
- **Slice D (entry screen)** — Pacific ground, white card, emblem, two
  rows, Join: ✅ ("good"); **the session-code field shows before sign-in**
  (finding S-2 — the old controller hid it); the hang fix above.
- **Slice E (drag-and-drop)** — **the gate FAILED under a real session:
  drag starts and the row follows the pointer, the drop never lands — the
  row snaps back** (finding S-1, the predicted `LockedDownWebView` outcome;
  the Move buttons still worked — 3 order responses posted). Fallback =
  pointer tracking driving the same `move()`.
- **Finding 8.4 CLOSED** — no predictive text appeared in the essay inside
  the real session with `predictiveKeyboard=false` (Q6), on this build.
- **Pass two + three (same afternoon, the copy fixture with Yellow on Black +
  Atkinson + 2.5×):** S-1 pointer drag ✅ under a real session, S-2 ✅, S-4 ✅,
  S-5/S-5b ✅, S-8 fullscreen at launch + after lock ✅, S-9 ✅; slice B's
  contrast / font / zoom rendered ("good"); crash + drain ✅ (above).
- **New asks (James):** a calculator-style keypad for math entry and
  handwriting input from the touchpad on short-text math (S-6); drawing
  tools — pen size / colour, eraser, undo — on the drawing item (S-7).

## Client UI pass — slice A (theme) (2026-09-07)

`docs/client-ui-pass-design.md` §A, decisions D-A1 (palette mapping) and D-A2
(light only). What `swift test` covers is the stylesheet TEXT — the token block
exists, no retired hex survives, the finish rules and the pip glyph and the
focus ring are present, both faces inline as `data:`. What it cannot cover is
anything with pixels in it, which is every row below.

Run them in one short sitting on a **Published, paged** assessment carrying a
stimulus set, a match, a short text with math, a drawing and a hotspot — the
same fixture shape the batch 0b rows want, so both sets can run together.
Screenshots are worth keeping: this is the first time the student page has had
a designed look, and a later pass will want the before.

| Check | Expect | Result |
|---|---|---|
| Open any test and look at the page as a whole | White paper, dark blue-green (Pacific) text — not the old near-black body ink. Nothing louder than the item | Not run |
| Body and heading type | Body text is **Inter**, the assessment title is **Josefin Sans** — compare against the design tool's own header in a browser beside it. If either falls back to the system face (San Francisco), the vendored woff2 did not load: check `PageFonts.shared.missing` | Not run |
| A stimulus set | Sea Foam panel, Driftwood hairline, a **Whulge** (teal-blue) left rule — not the old bright blue. Its eyebrow label ("Questions 3–5") is Josefin Sans, uppercase, in the soft ink | Not run |
| A passage on its own page, then a question page | "Show the passage" is Whulge, not bright blue | Not run |
| Paged strip, an answered question | Cedar green border and text, and the pip's own label carries a check mark ✓ | Not run |
| Paged strip, a partly-answered set (answer one of its two questions) | Ochre/amber border and text **and** a trailing `…` glyph — state is never colour alone (WCAG 1.4.1) | Not run |
| The current page's pip | Filled Whulge with Skylight text (5.97:1); an answered or partial pip that is also current still reads its label | Not run |
| Press Next / Previous, then look at the page heading | The heading takes focus AND shows a visible Whulge ring around it (2 px, offset). Before slice A the ring was suppressed and nothing appeared to move | Not run |
| Tab through one question page with the keyboard only | Every control shows a ring; the hotspot regions show their dashed Whulge outline on focus (unchanged from batch 0b) | Not run |
| The review page's "Finish and hand in" | A real filled button: Whulge fill, Skylight text, rounded, and it dims when disabled. The words are unchanged — "Finish and hand in", then "Handing in…", then "Handed in. You can close the app." in the soft ink below it | Not run |
| Hand in, then the way-home button | "Back to your tests" sits beside the (now disabled) hand-in button and still works | Not run |
| Offline: `--bundle` / Cmd-O on a saved bundle | The notice under the title is the Ochre pair on a pale amber wash (`--warn`), not the old yellow; it still reads "Offline mode: answers are not saved to a server." | Not run |
| A stem carrying `$x^2$`, and a short-text answer's math preview | KaTeX renders exactly as before — its own stylesheet is untouched and its faces still inline | Not run |
| A drawing item with `grid` / `axes` paper | The graph paper is unchanged (its colours are canvas paint, deliberately NOT tokens — they are baked into the uploaded PNG) | Not run |
| Teacher side: peek this student while all of the above is on screen | The returned frame shows the new palette and the peek strip is unchanged (still drawn in `draw(_:)`) | Not run |
| An item type this build does not know (older bundle) | "This item type (…) is not available yet." in the soft ink, italic — readable, not the old near-black grey | Not run |

**Payload note (measured 2026-09-07, one-item page, KaTeX inlined as always):**
the built page is **718 067 → 821 244 characters**, +103 177 (+14.4 %). All of
it is the two brand faces (`PageFonts.shared.css` is 103 138 characters —
~101 KB of base64 for a 48 KB and a 29 KB woff2). The page is built once per
attempt and never fetched again, so this is paid once at bundle load. Slice B's
optional dyslexia face would add a third; D-B2 (inline only the SELECTED
optional font) is what keeps that from compounding.

## Client UI pass — slice D (entry screen, AppKit branding, a11y) (2026-09-07)

`docs/client-ui-pass-design.md` §D, D-D1. Everything below is AppKit drawing
and layout, so none of it is reachable from `swift test` (no window server) —
each row needs the app on screen. Build first:
`cd client && xcodebuild -project SecureTest.xcodeproj -scheme SecureTest -destination 'platform=macOS' build`,
then launch the built app (`client/scripts/launch-client.ts`).

The entry screen is now a white card, capped at 520 pt and centred on a
Pacific ground, headed by the white PSD emblem and "Secure Test" — the same
shape as the sign-in sheet's header. The window's minimum content size is
720 × 620.

| Check | Expect | Result |
|---|---|---|
| Launch and look at the window before signing in | The ground around the card is Pacific `#25424c`, edge to edge — no system grey anywhere, including the strip under the titlebar | Not run |
| Join a sitting and watch the moment between screens | While "Loading your test…" is up, and in any gap before the page paints, the ground behind the web view is Pacific, not grey | Not run |
| Inside a session, press "End secure session", then look at the window | Still Pacific behind and around the page; the "Back to your tests" titlebar button is a filled Whulge button with light text | Not run |
| The card header | White PSD emblem at 24 pt, "Secure Test" beside it in light text on Pacific; nothing clipped | Not run |
| At 980 × 700 (the launch size), signed in with 2+ sittings | Each row is TWO lines — assessment name on top, `<code · where — teacher> · closes <time>` underneath — across the card's full width, with NOTHING truncated on the second line (this is the `docs/phase-7-slices.md` 250-px finding) | Not run |
| Drag the window down to its minimum | It stops at 720 × 620. The card is still whole: header, account row, three sitting rows, code row and the status line all visible; the two-line rows still do not truncate | Not run |
| Make the window very wide (full screen on a large display) | The card stays 520 pt and stays centred — it does not stretch | Not run |
| The primary buttons (Join / Resume, Sign in with Google, and the two titlebar buttons) | Whulge `#346780` fill, Skylight `#fffaec` text, rounded; pressing one darkens it; a disabled one (Join before sign-in) is visibly faded | Not run |
| Tab to a primary button (Full Keyboard Access on: System Settings → Keyboard) | A standard macOS focus ring is drawn around the button's rounded shape — not suppressed | Not run |
| A sitting whose attempt is submitted | The row reads "Done" as a word PLUS a Cedar `checkmark.circle.fill` symbol — state is never the tick or the colour alone | Not run |
| Notice pages: launch with no bundle (`--bundle` with a missing file, or File → Open on a non-bundle) | The notice is a Sea Foam card with a Driftwood border on white, Pacific heading, the detail line in `#5a6c73` — no grey `#6b6b70` anywhere | Not run |
| Notice page: "Loading your test…" | Same treatment as above | Not run |
| VoiceOver (Cmd-F5) over the entry screen, signed in | Every control is read with a useful name: "Peninsula School District" (emblem), "Sign in with your school Google account" / "Sign out of this Mac", "Refresh the list of your tests", each row as "<assessment>. <detail>" with its button as "Join <assessment>" / "Resume <assessment>" or "<assessment>: handed in", "Session code" for the field (with its help text), "Join the test with the session code you typed", and the status line | Not run |
| Keyboard-only join by code | Tab from the code field to Join and press Space/Return — the join runs; no mouse touched | Not run |
| Keyboard-only join from the list | Tab reaches each row's Join/Resume button in list order and activates it | Not run |
| The sign-in sheet (Sign in with Google) | Unchanged from before this slice: 520 × 760, Pacific header, emblem, "Sign in with your school account", Cancel; Google's page below | Not run |
| Peek frame while a teacher views the screen | The captured frame is unchanged: the Whulge notice strip still appears in it, the page content is intact | Not run |
| Exit paths, unchanged | The titlebar "End secure session" button ends the session; Cmd-E does too; Cmd-Q mid-session ends then quits; the watchdog still fires | Not run |

## Client UI pass — slice B (accommodations) (2026-09-07)

`docs/client-ui-pass-design.md` §B, decisions D-B1 (Atkinson Hyperlegible) and
D-B2 (inline only the selected optional font). `swift test` covers the layer
under the paint — which attribute lands on `<html>` for every catalog value,
that the stylesheet carries all eight contrast sets and all nine zoom rules,
that the recorded ratios match their hexes, and that an unaccommodated page
carries no attribute and none of Atkinson's bytes. Everything below has pixels
in it and cannot be covered here.

**Setup — one sitting, values cycled rather than one student per pair.**
Eight students with eight different contrast entitlements is not a realistic
ask, so: one demo student, one Published **paged** assessment carrying a
stimulus set, a match, a short text with math, a drawing (`grid` paper) and a
hotspot with a real PNG — the same fixture the batch 0b and slice A rows want,
so all three sets run together. Between rows, edit that student's
accommodations overlay in the design tool (Students → the student → the
per-student edit), then **rejoin** — the attributes are resolved when the page
is built, so a change needs a fresh page, not a reload of the same one.

Keep a screenshot per contrast pair; they are the record that the eight sets
ship, and a later pass will want the before.

| Check | Expect | Result |
|---|---|---|
| No contrast / font / zoom entitlement at all (start here) | The slice A page exactly: white paper, Pacific ink, Whulge accent. In Web Inspector the `<html>` tag has NO `data-` attribute | Not run |
| Set Color Contrast = **Black on Rose**, rejoin | Pale rose page, pure black text everywhere — including the stimulus eyebrow, the formula hint and the finish status, which are the soft ink in the default palette and are NOT softened here. Stimulus panel is a deeper rose, not Sea Foam | Not run |
| **Black on White** | White page, pure black text. Distinguishable from the default page: the accent is black, not Whulge — the current pip and the finish button are black-filled with white text | Not run |
| **Medium Gray on Light Gray** | Light grey page, medium grey text — the lowest-contrast set, deliberately. It must still be comfortably readable: the shipped values are `#595959` on `#e0e0e0`, 5.31:1, adjusted up from the dictionary's literal pair (2.63:1, below AA) | Not run |
| **Red on White** | White page, deep red text (`#d40000`, 5.53:1 — the dictionary's literal `#ff0000` is 4.00:1). Green / amber / red state colours are still each distinguishable from the red ink | Not run |
| **Reverse Contrast** | Black page, white text. Check the KaTeX math specifically — it inherits `currentColor`, so a formula must be white, not an invisible black-on-black | Not run |
| **White on Red** | Deep red page (`#c40000`), white text. The pale green / amber / pink state colours read on it | Not run |
| **Yellow on Black** | Black page, yellow text | Not run |
| **Yellow on Blue** | Deep blue page, yellow text | Not run |
| In ANY contrast set: tab to the "Finish and hand in" button | The focus ring is visible ON the filled button — a pale halo hugging it with a dark ring outside. (Slice A drew a plain `--ink` ring, which would be invisible on an `--ink` fill in every set here) | Not run |
| In ANY contrast set: the answered / partial pips in the pager strip | Answered = green border + ✓ in its label; partial = amber border + trailing `…`. Both readable against that set's ground | Not run |
| In ANY contrast set: the offline notice (Cmd-O on a saved bundle) | The amber wash follows the set — it is `--warn` mixed into `--paper`, so it is never a pale-yellow box on a black page | Not run |
| Set Optional Font = **On** (contrast off), rejoin | Every word on the page is **Atkinson Hyperlegible** — the give-aways are the flat-topped `l`, the tailed `I`, the slashless but heavily differentiated `0`/`O` and `b`/`d`. The assessment title too, not just the body: the heading token switches with the body token | Not run |
| Same, a stem containing bold text and the pager's current-page label | The bold is a REAL bold face, not a smeared synthetic one (the 700 weight is vendored alongside the 400) | Not run |
| Optional font ON, then look at a KaTeX formula | Math still renders in KaTeX's own fonts — that is correct and deliberate; the accommodation swaps the prose faces, not the mathematical typography | Not run |
| Optional font OFF again, rejoin | Back to Inter / Josefin Sans. In Web Inspector, search the document source for "Atkinson" — the `@font-face` block is GONE (D-B2: the ~46 KB is inlined only when selected; the CSS rule stays and matches nothing) | Not run |
| Set Zoom = **1X (Default)** | Indistinguishable from no zoom entitlement | Not run |
| Set Zoom = **2.5X** | Everything is 2.5× — body, heading, buttons, the pager. Nothing is left behind at its old size (a px value that should have been `rem`) | Not run |
| Zoom **3X**, on a question page, at the default 980 × 700 window | No horizontal scrollbar on the page body. The pager bar at the bottom **wraps** — Previous / "Question 3 of 8" / Next stack rather than pushing off the edge, and the jump strip wraps under it | Not run |
| Zoom 3X, scroll to the bottom of the review page | The "Finish and hand in" block is reachable and NOT hidden behind the fixed pager bar (the body's bottom gutter is `7rem`, so it grows with the zoom) | Not run |
| Zoom 3X, then shrink the window to its minimum | Still no horizontal scroll of the body; the pager bar is capped at 60 % of the window height and scrolls internally if it needs to | Not run |
| Zoom 3X, a drawing item: draw a stroke and check where the ink lands | The ink lands under the pointer. The canvas is CSS-scaled to the column but records in canvas coordinates — the mapping divides by the live `getBoundingClientRect()` width on every pointer move, so this is expected to be unchanged; the row exists to prove it | Not run |
| Zoom 3X, save the drawing, then view it teacher-side in the review queue | The saved PNG is the canvas's own resolution — unaffected by zoom | Not run |
| Zoom 3X, a stem with `$\frac{a}{b}$` | The formula scales with the text, not independently of it | Not run |
| **Contrast + zoom + optional font together** (e.g. Yellow on Blue, 2.5X, font On) | All three at once, no interference: yellow-on-blue Atkinson at 2.5×. This is the realistic accommodated student | Not run |
| Teacher side: peek this student mid-sitting with all three on | The returned frame shows the accommodated page — the contrast set, the face and the zoom — because the client renders itself (`cacheDisplay`, finding #14). A teacher seeing the default page here would mean the peek path re-renders instead of capturing | Not run |
| Set a streamlined-only zoom level (**10X (Streamlined Mode Only)**) | The page renders at **2×**, not at 10× — the streamlined levels are clamped into the 1.0–3.0 range this layout is verified to hold, because Streamlined Interface Mode is not implemented. **This is a decision awaiting James**: confirm the clamp or schedule the streamlined layout | Not run |
| Set a value this client does not know (hand-edit the overlay to a nonsense value if the UI allows it) | The page renders with NO attribute — the default palette, default font, zoom 1. It never renders a half-applied theme | Not run |

**Payload note (measured 2026-09-07, one-item page, KaTeX and the two brand
faces inlined as always):** an unaccommodated page goes **821 244 → 825 725
characters** (+4 481, +0.5 %) — the accommodation stylesheet is 3 028 of that
and ships on every page so the attributes have something to match. A contrast
or zoom page adds only the attribute itself (+31). Selecting the optional font
adds **46 677 characters** (+5.7 %) — the base64 of Atkinson's 400 and 700
latin subsets, and only for the students who asked for it (D-B2).

## Client UI pass — slice E (order drag-and-drop), rewritten by fix slice S-1

Written 2026-09-07, **rewritten 2026-09-08 for the pointer path**
(`docs/client-ui-pass-design.md` §E + the S-1 row of the 2026-09-08 findings).
The first version of these rows used HTML5 drag-and-drop; the 2026-09-08
sitting proved the drop never lands inside a real AAC session — the row lifts
and snaps back — so the interaction is now pointer tracking
(`pointerdown` / `pointermove` / `pointerup` with pointer capture) and the
HTML5 path is gone entirely. `LockedDownWebView` was NOT changed.

`swift test` covers the reorder itself: a pointer drop and the equivalent run
of Move presses leave the same `ordered_ids`, a drop posts exactly once,
`pointermove` posts nothing, Escape and `pointercancel` change nothing, and a
press that starts on a Move button does not start a drag. What it cannot cover
is what a real pointer does inside WebKit, what the indicator looks like, or
VoiceOver.

**Row 1 is the gate, and it runs under a REAL AAC session** — the failure this
slice exists to fix only appears there. A simulated session is not evidence.

Needs a Published assessment with an order item of four or more entries, a
sitting, and the log of the response posts (stderr `SPOOL`/`POST` lines, or the
teacher's event history) to count them.

| Check | Expect | Result |
|---|---|---|
| **Under a real AAC session** (entitled build, `SECURE_TEST_SIMULATE_LOCKDOWN` blank): press a row and drag it **down two places** | The row follows the pointer at reduced opacity and does NOT snap back; an accent line shows on the row under the pointer, on the side the pointer is nearer; on release the row lands where the line promised and the numbers 1..n renumber. **Exactly ONE response posted** for the drag (not one per pointer move) — count it in the log | Not run |
| Same session: drag a row **up two places** | Same, upward; one post | Not run |
| Drag the last row to the **first** position (release on the top half of row 1) | It lands first, everything else shifts down one; one post | Not run |
| Drag the first row to the **last** position (release on the bottom half of the last row) | It lands last; one post | Not run |
| Release the pointer **above the first row / below the last** (overshoot the list) | The move still lands at that end rather than being discarded; one post | Not run |
| Start a drag and press **Escape** before releasing | The drag ends, the indicator clears, the dragged row returns to its place, the list is exactly as it was, and NO response is posted | Not run |
| Release a row **on itself** (press and let go without moving) | Nothing moves, nothing posted, no stray selection or context menu | Not run |
| Press and hold on a **Move button** and drag from there | No drag starts (the row does not lift); releasing over the button still performs the button's move, once | Not run |
| **Move up / Move down still work**, and VoiceOver | The buttons reorder as before; VoiceOver reads "Drag to reorder, or use the Move buttons" as the list's description, still announces each button as "Move up" / "Move down", and after every move (button or drag) speaks "<label> moved to position k of n" | Not run |
| Drag with a **trackpad** (click-and-hold, then move) as well as a mouse | Identical behaviour — a touchpad is a pointer; the page does not scroll or select text while dragging | Not run |
| Under **zoom 3.0** (accommodation) | Rows, labels and buttons scale; the drop indicator scales with them (it is in rem) and is still clearly on one edge of a row, not a smudge | Not run |
| Under a **contrast pair** (any of the eight), start a drag | The indicator line is visible against that pair's paper — it takes the pair's accent, not the default blue | Not run |
| After a drag, check the **answered mark** | The item marks answered exactly as a Move press marks it — green in the pager strip, counted in "k of N answered". Hand in, and the teacher's queue shows the dragged order | Not run |

## Fix slice S-8 / S-9 / S-5b (2026-09-08, pass two)

Three small fixes from a second sitting on 2026-09-08
(`docs/client-ui-pass-design.md` §Progress "Fix slice S-8 / S-9 / S-5b
BUILT 2026-09-08"). No prior "Fix slice S-1…S-5" section existed in this
file or in the design doc's §Progress at the time these rows were written
— the heading name below anticipates that numbering rather than renaming
an existing section. Needs a Published assessment with a match item, a
hotspot item carrying a real PNG, and either a real AAC session or a
simulated one (S-8's launch-time fullscreen is independent of AAC and can
be checked in either).

| Check | Expect | Result |
|---|---|---|
| Launch the app (real or simulated session) | The main window fills the screen full-screen almost immediately after the entry screen (or the assessment, on `--bundle`) appears — no separate action needed | Not run |
| Join a sitting and let the AAC session reach `DID BEGIN` (real session) | The window is (or becomes) full screen at that point; if it was already full screen from launch nothing visibly changes | Not run |
| Launch with `SECURE_TEST_NO_FULLSCREEN=1` | The window stays windowed at its normal launch size; stderr logs `SECURE_TEST_NO_FULLSCREEN=1 — staying windowed` | Not run |
| Exit full screen mid-session (green button or the gesture) | It exits normally — the app does not fight it or force it back | Not run |
| Open an assessment with a 2+ pair match item | Each pair row is visibly taller and roomier than before (not flush against the stem or against each other), the row spacing reads as deliberate, and the dropdown is comfortably wide (not clipped to the option text) | Not run |
| Under zoom 3.0 (accommodation), same match item | The rows and dropdown scale with the rest of the page (rem sizing) | Not run |
| Open an assessment with a hotspot item, select a region | The selected region reads as a light accent tint over the picture (not a near-solid block) — the picture underneath the selected region is still legible; the 3px border and inset paper hairline are unchanged | Not run |
| Resume: answer by dragging, quit, relaunch, Resume | The dragged order is restored (P-1 prefill), the status line is empty again, and nothing is posted by the restore itself | Not run |

## Fix slice S-1…S-5 (2026-09-08)

The five findings from the 2026-09-08 sitting
(`docs/client-ui-pass-design.md`, "Findings from the 2026-09-08 sitting" and
its §Progress). S-1's rows are the slice E block above, rewritten for the
pointer path — run those first, and the real-session row before any of them.
S-2 is AppKit, so `swift test` says nothing about it at all; S-3 and S-5 are
CSS, which is not harness-testable by construction; S-4's copy and its
"keep the last render" behaviour are covered headlessly, its appearance is not.

| Check | Expect | Result |
|---|---|---|
| **S-2** Launch the client signed out (every launch is signed out) | The sign-in prompt is all that shows: NO "Or enter a code from your teacher" heading, NO code field, NO Join button, and no rule above where they were. The layout closes up rather than leaving a gap | Not run |
| **S-2** Sign in with the school Google account | The heading, the code field, the Join button and the rule appear, below the tests list, and the code field accepts a code and joins as before | Not run |
| **S-2** Sign out again from the entry screen | The block disappears again, and the status line says to sign in first | Not run |
| **S-2** Launch with `--token` / `SECURE_TEST_TOKEN` (dev path, no Google sign-in) | Counts as signed in: the tests list AND the code block both show, and joining by code works | Not run |
| **S-3** On the order item, read the rows at default zoom | Each row is at least ~44 pt tall with comfortable padding, the label is body-sized (not the old small type), and the position number and the Move buttons are easy to hit with a mouse | Not run |
| **S-3** Same item under zoom 2.5 / 3.0 and under one contrast pair | Everything scales together (all rem, all tokens) — no fixed-size row, no clipped label, no button overlapping the label | Not run |
| **S-4** In a short-text item, type an incomplete formula (e.g. `\frac{`) | Under the field: the plain grey note "Can't read that as math yet — keep typing." — NOT KaTeX's red error text and NOT the raw source in red | Not run |
| **S-4** Type a valid formula (`H_2O`), then break it (`H_2O \frac{`) | The rendered `H₂O` STAYS on screen with the note beside it; it does not blank out | Not run |
| **S-4** Finish the formula so it parses again | The note disappears and the new render replaces it; clearing the field empties the preview entirely | Not run |
| **S-4** With VoiceOver on, type an incomplete formula | The note is announced politely (it does not interrupt typing), and the field's own value is unaffected — the answer posted is still the raw typed text | Not run |
| **S-5** On a hotspot item, select a region | The chosen region is unmistakable: a solid accent wash with a heavy accent border and a light hairline inside it, readable over both light and dark artwork | Not run |
| **S-5** Hover a different region while one is selected | The hover wash is clearly LIGHTER than the selected one — the two states are never confusable | Not run |
| **S-5** Tab to the regions with the keyboard | Every region shows a visible focus ring, including the selected one; the ring is distinguishable from the selected fill | Not run |
| **S-5** Repeat under one contrast pair and at zoom 3.0 | The selected state takes that pair's accent and stays visible; the region still tracks the picture | Not run |

## Drawing tools — pen size, colour, eraser, undo, auto-save (2026-09-08)

`docs/drawing-tools-design.md` slices 1 (tools, commit `2cba37e`) and 2
(auto-save, commit `5530cee`). Client only — no deploy needed. Rebuild
first — `cd client && xcodebuild -project SecureTest.xcodeproj -scheme
SecureTest -destination 'platform=macOS' build` per CLAUDE.md — and verify
the built page carries `drawing-tools` before starting. Fixture: a
Published, paged assessment with a **blank** drawing, a **grid** drawing
and a **grid with axes** drawing, one of them with a picture already saved
in an earlier sitting (for the restored-picture rows) — the `Client rows
hand-run 2026-09-08` fixture carries the grid + axes one; add a blank and a
grid one, or re-import. Re-run the one-day teacher-row script first. Demo
student (`<demo-student-A>`-style placeholders only — never a real name or
number). The Cmd-Z and hand-in rows need a **real** AAC session — blank
`SECURE_TEST_SIMULATE_LOCKDOWN` on the command line. stderr's `drawing
saved for item …` and `submit refused: … still in flight` are the evidence
for the save rows; where a stored PNG is the evidence, read it back with
`aws s3 cp` on `responses/<attempt>/<item>/` the same way the background
section does.

| Check | Expect | Result |
|---|---|---|
| Open a drawing item and look above the canvas | A toolbar strip with ten buttons in order: Pen, Eraser, Thin, Medium, Thick, Black, Red, Blue, Green, Undo; Pen / Medium / Black pressed; Undo greyed | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Select Thin, then Medium, then Thick and draw a stroke each time | Thin is visibly the thinnest line, Medium matches today's pen, Thick is visibly the thickest | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac (reading: the Thin→Medium step looks smaller than Medium→Thick — 1.5 / 2.5 / 5 per D-1) |
| Select each colour in turn and draw a stroke | The stroke is that colour's ink (black, red, blue, green) and the swatch dot beside the button's label matches it | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Select the Eraser | The four colour buttons grey out (disabled) | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Draw ink over a grid or axes drawing, then erase across it, including across a grid line | The eraser removes ink in a smooth round band about 4× the pen width; the grid and axes lines are intact under and around the erased band (open the saved PNG) | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — the stored Q11 picture shows the erased gap with the grid intact (teacher side) |
| Erase on the **blank** canvas | The saved PNG stays transparent where erased — no white blobs | Not run |
| Relaunch and rejoin a question with a restored picture, then erase part of it | The baseline under the erased band is gone and the paper (grid/axes, or transparent for blank) shows through | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Draw several strokes (pen and eraser mixed), then press Undo repeatedly | Each press removes exactly one stroke, in reverse order; the paper is never removed; Undo greys out once the list is empty | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Relaunch onto a question with a restored picture, then press Undo | Undo stays greyed — the restored picture cannot be undone — until a new stroke is drawn | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Press Clear, then press Undo | Nothing happens; Undo stays greyed (Clear is not an undo step) | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Undo every stroke, then press Save drawing | "Draw something first." | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| **Real AAC session:** focus a toolbar button, draw a stroke, press Cmd-Z | The stroke is undone | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — the stroke is undone (the page's own keydown handler; the menu has no Undo) |
| **Real AAC session:** click the canvas to focus it, draw a stroke, press Cmd-Z | The stroke is undone | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| **Real AAC session:** Tab into an essay item's textarea, type text, press Cmd-Z | The essay's own undo removes the typed text; no drawing on the page is affected | Not run |
| Save a drawing carrying every colour, an erased band and the paper | The stored PNG (read via `aws s3 cp`) shows ink in every colour used, the erasures, and the paper intact | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — teacher side shows all four inks, the erasure and the grid (read through the upload route, not `aws s3 cp`) |
| Set Color Contrast = **Reverse Contrast**, rejoin, open a drawing item | The toolbar's pressed state is readable, every swatch dot is visible with its name beside it | Not run |
| Set Color Contrast = **Yellow on Blue**, rejoin, open a drawing item | Same: pressed state readable, every swatch dot visible with its name | Not run |
| Under either dark contrast set, look at the **blank** canvas on screen, then draw with Black | The canvas shows as white paper on screen (D-6) and the black ink is visible against it | Not run |
| Under either dark contrast set, save that blank drawing and read the stored PNG | Still transparent — D-6 is a screen-only ground, the PNG contract is unchanged | Not run |
| Set Zoom = **3X**, open a drawing item | The toolbar strip wraps into multiple rows instead of overflowing; drawing still lands under the pointer | Not run |
| VoiceOver (Cmd-F5) over the toolbar | Each button reads its name and its pressed / dimmed state; the canvas reads "Drawing area" | Not run |
| Look at Clear and Save drawing | Styled like the page's other buttons, not WebKit's default button chrome | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Draw one stroke and wait ~5 s without touching the canvas again | Status reads "Saving…" then "Saved."; stderr shows exactly ONE `drawing saved` line for the whole idle period | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — status "Saving…" → "Saved."; stderr NOT read (second launch was from Finder) |
| Draw several strokes within the same 5 s window, then stop | Still exactly one `drawing saved` line after the idle period, not one per stroke | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — one Saving/Saved cycle; stderr not read |
| Draw continuously (never idle 5 s) for 15 s, then stop | No `drawing saved` line appears until 5 s after the LAST stroke | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — status only; stderr not read |
| Draw a stroke during the "Saving…" moment of a prior save | A second `drawing saved` line follows the first at once, not after another 5 s wait | Not run |
| Draw two strokes, then press Undo once | A save fires ~5 s later (Undo dirties the picture) | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — status only |
| Undo every stroke, or press Clear | No new `drawing saved` line follows; the earlier saved picture stays the answer on the server | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — after Clear the server still held the earlier picture (teacher side) |
| On an untouched canvas, press Save drawing | Still "Draw something first." — the manual button and its guard are unchanged | Not run |
| Paged mode: draw a stroke, then press Next immediately (well under 5 s) | `drawing saved` appears at once, before the idle timer would have fired | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — the stroke is on the server (teacher side) |
| Draw a stroke, then Tab focus out of the drawing item to the next question | `drawing saved` appears at once (flush on focus-out) | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — "Saving…" showed as focus left; the server matched the screen |
| Draw a stroke, then press Finish and hand in within a second | stderr shows the upload's `drawing saved` before the submit; the attempt's stored answer for that item carries the new drawing (check teacher-side); no `submit refused: … still in flight` unless the upload genuinely stalled | Not run |
| Cmd-O offline bundle: draw a stroke and wait 10 s | Nothing posts — no `drawing ignored` line appears until the button is pressed | Not run |
| Cmd-O offline bundle: press Save drawing | stderr shows `drawing ignored`; on screen: "Offline mode: not saved to a server." | Not run |
| Relaunch (fresh sign-in) onto a question with a restored picture, and do not draw | Status shows "Saved." with no new stroke; no auto-save fires until a new stroke is drawn | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |

## Math entry — the keypad on short-text items (2026-09-08)

`docs/math-entry-design.md` slice 2 (`docs/math-entry-design.md` §Slices), on
top of slice 1's two commits: `182cfb9` (server, the scorer's fold gains
`canonicalizeMath`) and `ae86af8` (client, the keypad itself — `MATH_KEY_ROWS`,
`insertMath`, `mathKeypad` in `AssessmentPage.swift`). The client half needs
no deploy; **the server half does, and it must be DEPLOYED to the origin
before any teacher-side auto-score row below can pass** (`182cfb9` is
additive and safe to deploy on its own — it can only add matches — see the
design note §Model and effort for the `cdk deploy` call). Until that deploy
happens, every keyed item below will show 0 points on the teacher side even
though the client-side rows behave correctly; that gap is expected, not a
client bug — note the deploy status when running the teacher-side rows.
Rebuild the client first — `cd client && xcodebuild -project
SecureTest.xcodeproj -scheme SecureTest -destination 'platform=macOS' build`
per CLAUDE.md — and verify the built page carries the new code before
starting:
```
find ~/Library/Developer/Xcode/DerivedData -name SecureTest.debug.dylib \
  | xargs grep -ac 'math-keys\|MATH_KEY_ROWS\|insertMath'
```
each should come back non-zero (the real code lives in the dylib; the outer
binary is Xcode's launcher stub).

Fixture: a Published, paged assessment with short-text items whose stems
carry `$` (so the pad opens by default) and PLAIN keys, one per notation —
key `1/2` (fraction), `x^2` (exponent), `H2O` (subscript), `sqrt(2)` (root),
`3.2 x 10^5` (scientific notation / times), `45°C` (degree), `π` (a
teacher's Option-P, Greek), `<=` (a stem asking for the ≤ symbol) — plus
ONE prose short-text item with no `$` in the stem (a one-word answer, to
prove the pad's default stays collapsed there). Build it from a file, per
the 2026-09-03 rule (import fixtures from a file, never a hand-pasted
base64 — that is how the hotspot picture lost bytes) — `design-tool/samples/
_build-client-rows-fixture.ts` is the pattern; extend it or write a sibling
script. Import it on the origin; re-run the one-day teacher-row script
first; delete the fixture after the rows are run. Demo student
(`<demo-student-A>`-style placeholders only — never a real name or number).
Rows marked **real session** need the actual AAC framework, not the
simulator — blank `SECURE_TEST_SIMULATE_LOCKDOWN` on the command line.

| Check | Expect | Result |
|---|---|---|
| Open a `$`-stem short-text item | The "Math keys" toggle reads expanded (`aria-expanded="true"`) and the 22-key pad is visible with no click needed | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Open the prose short-text item (no `$` in its stem) | The toggle reads collapsed (`aria-expanded="false"`) and the pad is hidden | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Click the toggle on the prose item | The pad opens; a second click collapses it again | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Look at the pad on any `$`-stem item | 22 keys in three rows — Structure (Fraction, Exponent, Subscript, Square root, `(`, `)`), Operators (`× ÷ ± ≤ ≥ ≠ °`), Greek (`π θ α β Δ λ μ Σ Ω`); the four structure keys show rendered KaTeX faces — a small stacked a-over-b, x², x₂, √a — not their glyph text | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Clear the field, caret at the end, press Fraction | The field reads `\frac{}{}`; the caret sits inside the first pair of braces (typing next lands in the numerator); the preview shows an EMPTY fraction bar | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Continuing: type `1`, press Right twice, type `2` | The field reads `\frac{1}{2}`; the preview shows one-half stacked | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Clear the field, type `x+1`, select it, press Fraction | The field reads `\frac{x+1}{}`; the caret is in the denominator | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Clear the field, type `10` (caret at the end, nothing selected), press Exponent | The field reads `10^{}`; the caret is between the braces; typing `5` gives `10^{5}` | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Clear the field, type `3.2` then the × key then `105`, select the trailing `5`, press Exponent | The field reads `3.2×10^{5}`; the caret lands after the closing brace; the preview shows a properly stacked exponent | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Clear the field, type `H`, press Subscript, type `2`, press Right, type `O` | The field reads `H_{2}O` (the Right press was needed to leave the braces before typing `O`); the preview shows H₂O | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Clear the field, type `H2O`, select the `2`, press Subscript | The field reads `H_{2}O`; the caret lands after the closing brace; the preview shows H₂O | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Clear the field, caret in the empty field, press Square root, then type `2` | The field reads `\sqrt{2}` (caret was between the braces right after the key); the preview shows √2 | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Clear the field, type `2`, select it, press Square root | The field reads `\sqrt{2}`; the caret lands after the closing brace; the preview shows √2 | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Clear the field, press `(` then `)` | The field reads `()`; each key inserts only its own character after the caret — no wrapping | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Clear the field, press each operator key in turn (×, ÷, ±, ≤, ≥, ≠, °), clearing between presses | Each key inserts exactly its character after the caret and the preview shows that same symbol | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Clear the field, press each Greek key in turn (π, θ, α, β, Δ, λ, μ, Σ, Ω), clearing between presses | Each key inserts the Unicode letter after the caret and the preview shows it | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Click a key with the mouse, then immediately type more characters (do not click back into the field) | The typed characters land right after the inserted key's text — the click never moved focus off the field | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Tab from the short-text field | Focus moves to the "Math keys" toggle | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Tab again, with the pad open | Focus moves into the pad, landing on Fraction — ONE Tab stop for the whole 22-key pad, not 22 | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| With focus on Fraction, press Right twice, then Home, then End | Right/Right moves two keys into the Structure row; Home returns focus to Fraction; End moves it to Omega, the last key in the pad | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac (Home / End = Fn-← / Fn-→ on a MacBook) |
| With focus on any key, press Space | The key's insertion fires and focus STAYS on that key, not the field | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| With focus on a key, press Shift-Tab (twice) | Focus returns to the toggle, then to the field | ❌ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — finding ME-1: Shift-Tab from a key goes straight to the field, skipping the toggle; a second Shift-Tab leaves no visible focus. Forward Tab (field → toggle → Fraction) is right |
| **Roving stop vs. a pointer click:** click the Times key with the mouse, then Tab out of the item and Tab back in to the pad | Focus lands on Fraction, not Times — a pointer click never moves the roving Tab stop (the click handler inserts but never calls the roving-index update) | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| **THE TRAP:** clear the field, type `10`, Tab to the pad (lands on Fraction), press Right to reach Exponent, press Space, then press Next at once with no click back into the field | The teacher-side response for that item is `10^{}` — a keyboard-driven insertion posts immediately. If the teacher side instead shows the pre-keypad `10`, that is the bug this row exists to catch | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — the teacher side holds `10^{}` (an empty superscript in the rendered answer; an early read before the post landed showed an older value) |
| Type `\frac{1}` (one closing brace short) into a field | The S-4 note appears: "Can't read that as math yet — keep typing." | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Continue typing to close it (`\frac{1}{2}`) | The S-4 note disappears and the fraction preview renders | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| **Real session:** press a key, then immediately press Cmd-Z | The insertion is undone (WebKit's own undo stack on the field; `setRangeText` participates in it) | ACCEPTED 2026-09-23 (James) — finding ME-2: Cmd-Z beeps; the client's Edit menu has no Undo by design (PoC-B, `AppDelegate.swift`), so text fields have no Cmd-Z at all. The drawing canvas's Cmd-Z works (its own handler) |
| VoiceOver (Cmd-F5) on the "Math keys" toggle | Announces "Math keys, [collapsed/expanded], button" | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — VoiceOver must be ON (welcome screen dismissed) BEFORE lockdown; inside a session its start dialog cannot be clicked |
| VoiceOver on three keys — Fraction, Times, Pi | Announces the word from the table ("Fraction, button" / "Times, button" / "Pi, button"), never the glyph or the LaTeX | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| VoiceOver on the preview after pressing Fraction and filling it to `1/2` | Record exactly what is announced — expected "one half" from KaTeX's MathML twin, not "backslash f r a c one over two" | ❌ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — finding ME-3: VoiceOver reads the literal `\frac{1}{2}`, not "one half" |
| Color Contrast = Reverse Contrast, open a `$`-stem item | Every key is readable against its background; the pressed/active instant on a key press is visible | Not run |
| Color Contrast = Yellow on Blue, open a `$`-stem item | Same: keys readable, active state readable | Not run |
| Zoom = 3X, open a `$`-stem item | The pad wraps into more rows instead of overflowing sideways; each key's hit target visibly grows with its label | Not run |
| Optional font = Atkinson Hyperlegible, look at the Greek row | The Greek letters are legible; per the design note they may render in Inter rather than Atkinson (partial Greek coverage) — either is acceptable | Not run |
| Look at the hint line under a `$`-stem item | Reads "Use the math keys below, or type _ for a subscript and ^ for an exponent. Your answer shows below as it will be read." | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Answer every keyed item with the notation shown above, hand in | The client accepts the hand-in with no errors | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| Teacher side, **after slice 1a is deployed** — check auto-scoring on each keyed item | Every item scores 1 against its plain key: `\frac{1}{2}` vs `1/2`, `x^{2}` vs `x^2`, `H_{2}O` vs `H2O`, `\sqrt{2}` vs `sqrt(2)`, `3.2×10^{5}` vs `3.2 x 10^5`, `45°C` vs `45°C`, `π` vs `π`, `≤` vs `<=` | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — Q1–Q8 each 1/1 auto-scored against the plain keys (rev 48) |
| Teacher side, the per-student results page | Shows the student's raw typed text for each item (the keypad's Unicode/LaTeX mix), not a rendered picture | SUPERSEDED — since 4b-f the page renders short-text answers as KaTeX, not raw text; `10^{}` reads as an empty superscript |
| Download the gradebook CSV for the sitting | Each column carries the same raw text as the results page | Not run |
| Teacher side, the prose item (no `$` stem) | Scores exactly as it did before this slice — a plain exact-match comparison, untouched by the fold changes | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — 1/1 exact match |
| **Regression, E7(b):** type `H_2O` by keyboard only, no keypad keys pressed | The preview still renders H₂O and the posted response is the typed text `H_2O`, unaffected by the keypad's presence | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac |
| **Regression, resume:** after answering a keyed item, relaunch and rejoin the same sitting | The restored field shows the keypad-produced text (e.g. `\frac{1}{2}`) and its formula preview is repainted to match, exactly as P-1 built for typed text | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — after a pass back + rejoin, `\frac{1}{2}` and `H_{2}O` restored with their previews |

## Multi-source stimulus — sources beside the question (2026-09-09)

`docs/multi-source-stimulus-design.md` slice 4 (the client), on top of slice 2
(`ed59110`, the server contract: `item_sets[].sources` and the third layout
`side_by_side` on both wire formats). Client only — the server half of what
these rows read is already on `main` but **is NOT deployed to the origin**, so
the fixture has to be authored on a design tool that carries slice 2 (local
dev, or the origin once it is deployed). Rebuild the client first — `cd client
&& xcodebuild -project SecureTest.xcodeproj -scheme SecureTest -destination
'platform=macOS' build` — and check the built page carries the new code before
starting:

```
find ~/Library/Developer/Xcode/DerivedData -name SecureTest.debug.dylib \
  | xargs grep -ac 'source-pane\|side-by-side\|Show the sources'
```
each should come back non-zero (the real code lives in the dylib; the outer
binary is Xcode's launcher stub).

**Fixture.** An assessment with **paged** student layout carrying, in order:
one ordinary question, then an item set over ONE essay with layout **Side by
side** and **two sources** — "Source A" whose text has an authored blank line
and a `**bold**` heading line, "Source B" whose text carries an image (add one
from the Images page, so the bytes are real — a hand-pasted base64 loses bytes,
2026-09-03) — then a second set with exactly ONE source, then a plain question.
Build it either with `design-tool/samples/_build-client-rows-fixture.ts` (add
the sourced sets to it) and File → Open the exported bundle, or author it in
the editor and publish. Run the one-day teacher-row script first if the sitting
is against the origin.

| Check | Expect | Result |
|---|---|---|
| Join the sitting, reach the side-by-side question on the fullscreen client | One page: the introduction and the source tabs on the left (about 55 % of the width), the essay box on the right; the page does not scroll as a whole | ⚠️ split: ❌ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`) — the page BUILT NARROW inside the real session and took the own_page fallback (a passage page, then the question with the collapsed pane); ✅ 2026-09-09 pass 2 (simulated lockdown, fixture `… (accommodations)`) — sources left, essay right on one page. Finding **C-1** (`docs/multi-source-stimulus-design.md`): the AAC begin() transition resizes the window at build time |
| Click "Source B", then "Source A" | The panel under the strip swaps; exactly one source is visible at a time; the selected tab carries the accent underline and fill | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`): tabs clearly identified, one panel at a time |
| Scroll inside a long source panel | The panel scrolls on its own; the essay box on the right stays where it is | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`) |
| Tab into the tab strip, then press Right, Right | The strip is ONE Tab stop; Right moves the selection AND the focus and wraps from the last tab back to the first | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`) (James: "tab and home are good"; the Right-wrap was not called out separately) |
| Press Left, then Home, then End | Left wraps backwards; Home opens the first source; End opens the last | ⚠️ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`): Home ✅; Left and End not called out |
| Tab once more from the selected tab | Focus lands on the open panel (it is focusable so the source can be scrolled by keyboard), then on the essay box | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`) (keyboard pass reported good; the panel focus stop not called out separately) |
| VoiceOver (Cmd-F5) on a tab | Announces the label, "tab", selected state and the position in the strip ("Source A, selected, tab, 1 of 2") | ❌→not run 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`): Cmd-F5 opened VoiceOver's first-run Quick Start, which is another app and is invisible / unresponsive under AAC (finding **C-3**). The tutorial was dismissed outside the session afterwards; the VoiceOver rows were NOT re-run — next sitting |
| VoiceOver on the open panel | Announces the panel as labelled by its tab, then reads the source text; an image in Source B is read by its alt text | Not run (see the row above) |
| Look at Source A's text | The authored blank line is still a line break — the paragraphs did not collapse into one run of prose; the `**bold**` heading is bold | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`) |
| Look at Source B | The image renders at a sensible size inside the panel, not overflowing it | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`) — on this fixture the images are the three charts in Source C: rendered at a sensible size under their titles. James asks for student-side chart zoom → finding **C-4** |
| The set with exactly one source | No tab strip at all — a heading with the source's label above its text | Not exercised — the fixture has one set with three sources |
| Type an answer in the essay box, then click a tab and come back | The typed text is untouched; switching sources never touches the answer | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`) |
| Move to the next question and back with the pager | The source that was open is still the one open (kept in memory, nothing posts) | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`): the open source persisted |
| Accommodations: Zoom 150 % on the side-by-side page | Both columns stay usable; if the window is now effectively narrow the columns stack rather than crushing — record which happens (the note's open question: is 1100 px the right threshold at 150 %?) | ✅ 2026-09-09 pass 2 (simulated lockdown, fixture `… (accommodations)`) with `zoom = 1.5X` on the demo student's override for the copy; stack-vs-side-by-side at 1.5X not recorded. **Setup finding C-5:** there is NO student toolbar — the three accommodations paint from the VALUE in the student's row (TIDE strings: `1.5X`, `Reverse Contrast`, `On`), gated by the assessment's allowed list, and overrides are PER ASSESSMENT (the first attempt set them on the original while the student sat the copy). Pass 1 had none set, so nothing showed |
| Accommodations: Color Contrast = Reverse Contrast (and one more set, e.g. Yellow on Blue) | Tab labels, the selected tab's fill and the source text are all readable; the selected tab is distinguishable by more than colour (it also carries the underline) | ✅ 2026-09-09 pass 2 (simulated lockdown, fixture `… (accommodations)`): Reverse Contrast readable on tabs, fill and text; Yellow on Blue not run separately |
| Optional font = Atkinson Hyperlegible | The source text and the tab labels both take the font | ✅ 2026-09-09 pass 2 (simulated lockdown, fixture `… (accommodations)`) |
| **Narrow fallback:** relaunch with `SECURE_TEST_NO_FULLSCREEN=1` and drag the window under about 1100 px, then join and reach the set | The set is a passage page ("Passage for question N") carrying the sources, then the question page with a collapsed disclosure reading **"Show the sources"** (not "Show the passage") | ✅ by accident in 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`): the real session built narrow (C-1), so the student saw the passage page and then the question with the collapsed pane — James: "having them on both pages was good". The disclosure's exact label was not read out. The launcher does NOT forward `SECURE_TEST_NO_FULLSCREEN` (finding **C-7**), so pass 2 stayed fullscreen |
| On that question page, open the disclosure | The same source pane appears in place — tabs still work, and there is only ever one copy of the pane on the page | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`): the pane worked in place; single-copy not verified |
| A set with no sources, narrow | Its disclosure still reads "Show the passage" | Not exercised — no such set on the fixture |
| Drag the window narrower AFTER the page has built (side-by-side already on screen) | The two columns stack instead of crushing; the page does not re-page (the layout is chosen once at build — this is the CSS safety net, deliberate) | ✅ 2026-09-09 pass 2 (simulated lockdown, fixture `… (accommodations)`): sizing down moved the sources above the question; widening put them back on the left (the CSS media query, no re-page) |
| **Resume:** answer the essay, quit, relaunch, sign in, rejoin the same sitting | The essay text is restored (P-1) and the side-by-side page rebuilds; the open source starts at the first tab again (in memory only, by design) | ✅ 2026-09-09 pass 2 (simulated lockdown, fixture `… (accommodations)`): essay text restored on rejoin; first-tab state not called out |
| Hand in from the side-by-side page's Review page | The hand-in succeeds; the teacher side shows the essay answer | ⚠️ half 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`): hand-in confirmed (log: `attempt … handed in` → `lockdown ending: hand-in confirmed` → DID END); the teacher-side Results view of the essay was not opened. **Teacher half ✅ 2026-09-14** on `2026 AP Seminar EOC B` (an `own_page` set with four sources, v1.3.0 from Jamf, real session, a real student): the per-student results page showed the essay answer after the hand-in |
| **Real session** (no `SECURE_TEST_SIMULATE_LOCKDOWN`): repeat the tab clicks and one keyboard pass inside a real `AEAssessmentSession` | Same behaviour; no beep, no focus loss, and Cmd-E still ends the session | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 16, fixture `Multi-source hand-run 2026-09-09`) was the real session: tab clicks and the keyboard pass worked inside AAC; Cmd-E / Cmd-Q after hand-in were absorbed because the session was already ending on hand-in (8.3's deferred end — the log shows the two presses between end() and DID END), which is the designed order, not a fault |

## Row S-f — multi-source follow-ups C-1 / C-2 / C-4 (2026-09-09)

`docs/multi-source-stimulus-design.md` "Row S-f progress" (C-2, C-1, C-4; C-6
and C-7 are design-tool-only / launcher-only and are not client rows). Client
v1.2.0 candidate. Rebuild first — `cd client && xcodebuild -project
SecureTest.xcodeproj -scheme SecureTest -destination 'platform=macOS' build`
— and verify the built page carries the new code before starting:

```
find ~/Library/Developer/Xcode/DerivedData -name SecureTest.debug.dylib \
  | xargs grep -ac 'renderMathIn\|layout-toggle\|image-overlay\|page load gate'
```
each should come back non-zero (the real code lives in the dylib; the outer
binary is Xcode's launcher stub).

**Fixture.** A fresh Published, **paged** assessment on `<origin>`, named
`Row S-f hand-run 2026-09-09`: one item set, layout **Side by side**, with
two sources — Source A's text includes the money prose `Costs rose from
$57,600 to between $30,000–$120,000 a year.`, an escaped `\$5`, a real math
run `$x^2 + 1$`, and a digit-start math run written `${5x+3}$`; Source B
carries a `![chart](asset:…)` picture (a real image from the Images page, per
the 2026-09-03 rule — never a hand-pasted base64) — over one essay whose stem
also has a picture and a literal `$5x$`; one hotspot item with its own
picture; one plain multiple-choice or short-text question outside the set.
Build it from a file (`design-tool/samples/_build-client-rows-fixture.ts` is
the pattern) and import it on `<origin>`, or author it directly in the editor
and Publish. Re-run the one-day teacher-row script first so the demo
student's roster row is current. `docs/design-tool-manual-checks.md` row 93
checks the same fixture's stem/source text in the design tool first — a row
below says "cross-reference" against that row number.

Rows marked **real session** need the actual `AEAssessmentSession` — blank
`SECURE_TEST_SIMULATE_LOCKDOWN` on the command line; **simulated** rows use
it as usual. `SECURE_TEST_NO_FULLSCREEN=1` is now forwarded by the launcher
(C-7) for the narrow rows — no manual env-var surgery needed.

| Check | Expect | Result |
|---|---|---|
| Open Source A | `Costs rose from $57,600 to between $30,000–$120,000 a year.` renders with every `$` literal — none of the four dollar signs opens math | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) — James's step-2 pass (money literal, `$5`, both math runs, `$5x$` literal, display block) |
| In the same source, find `\$5` | Renders as the literal text `$5` | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) — James's step-2 pass (money literal, `$5`, both math runs, `$5x$` literal, display block) |
| In the same source, find `$x^2 + 1$` | Renders as math: x², properly spaced | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) — James's step-2 pass (money literal, `$5`, both math runs, `$5x$` literal, display block) |
| In the same source, find `${5x+3}$` | Renders as math (the brace escape hatch for a digit-start expression) | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) — James's step-2 pass (money literal, `$5`, both math runs, `$5x$` literal, display block) |
| Open the essay stem | `$5x$` renders as literal text `$5x$`, not math | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) — James's step-2 pass (money literal, `$5`, both math runs, `$5x$` literal, display block) |
| Cross-reference: compare Source A's rendering here against the design tool's preview of the same set (row 93) | Both surfaces agree on which runs are money and which are math | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`): the design tool's preview and print of the same set (rows 93–94, Claude in Chrome) show the same split — every `$` literal, `$5`, `x² + 1`, `5x + 3`, `y = 2x + 1` display |
| Look for a `$$…$$` display block anywhere on the fixture (add one to Source A if none was authored) | Unchanged — still renders as a display equation | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) — James's step-2 pass (money literal, `$5`, both math runs, `$5x$` literal, display block) |
| **Real session:** join, reach the side-by-side set | Two columns (source pane left, essay right), not the own_page passage-page fallback; before the page appears the student log shows `page load gate: opened` | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`): two columns on the first page (James); student log order `lockdown session: REAL AEAssessmentSession` → `lockdown DID BEGIN` → `page load gate: opened` → the build |
| **Simulated session:** same set | Same two-column layout; log shows `page load gate: opened` too | |
| Across both passes, grep the student log for the backstop line | `page load gate: backstop after 5 s — building anyway` never appears in a normal run (the gate should open promptly, not time out) | ✅ 2026-09-09 pass 1: no backstop line in the log (real session only — the simulated pass is not yet run) |
| Look at the two-column page | A `role="group"` toggle reads "Sources: Beside the question \| Above the question" sits above the split | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 3) |
| Click "Above the question", then "Beside the question" | The source pane moves above the essay (the split gains `stacked`), then returns beside it | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 3) |
| Under Color Contrast = Reverse Contrast, look at the toggle | The pressed button ("Beside" or "Above") is visibly distinguished (not colour alone) | |
| Tab to the toggle group, then Tab again | Both buttons are reachable by Tab; Space or Enter on a focused button activates it | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 3: Tab reached both, Space activated) |
| Set the toggle to "Above", turn to the next question with the pager, then back to the set's page | The "Above" choice is still in effect (in-memory, per set) | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 6) |
| If the fixture has a second side-by-side set, set its toggle independently of the first | The two sets' toggle states do not affect each other | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 6: the C / D set's toggle independent) |
| Type a few words into the essay box, then click the toggle | The typed text is untouched by toggling | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 3) |
| **Narrow fallback:** join with `SECURE_TEST_NO_FULLSCREEN=1` and a window under ~1100 px | The set renders as a passage page + "Show the sources" disclosure, own_page style, with NO beside/above toggle | |
| Force a failed begin: join with `SECURE_TEST_SIMULATE_LOCKDOWN=refuses` | ~~The page still appears promptly once lockdown settles to `.idle` — the gate opens on `.idle`, not only `.active`~~ **SUPERSEDED 2026-09-15 by security slice 1**: the gate opens ONLY on `.active`, so a failed begin shows no test at all. Re-run below | |
| Join with `SECURE_TEST_SIMULATE_LOCKDOWN=slow` (finding 8.3: begin lands after 2 s) | The page appears only after DID BEGIN (~2 s, log `page load gate: opened`), not before — the backstop line does NOT appear (2 s < 20 s; the backstop was raised from 5 s to 20 s in security slice 1 and still has no simulator value, so it stays a unit-tested path) | |
| **Real session, C-4:** on the side-by-side page, pinch in on the trackpad | The page magnifies | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 4) |
| Pinch further past 3× and let go | Magnification snaps back to 3× once the pinch settles (KVO clamp) — record whether KVO actually fires for a real pinch or only for the menu path | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession): the page snapped back after a pinch past 3× (James, 5.2). The log has NO `zoom: pinch clamped` line, so the snap-back is WebKit's own pinch bounds (rubber-band to 3×), not the KVO clamp — the KVO path stayed idle and is belt-and-braces only |
| Press ⌘= three times from Actual Size | Magnification steps ×1.25 each press, capping at 3× (no further growth on a fourth press) | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`): log `zoom: 1.25x` → `1.56x` → `1.95x` → `2.44x` on four presses (the 3× cap itself not reached in this pass) |
| Press ⌘- from 3× | Steps back out ×1.25 per press toward 1× | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`): log shows ⌘- stepping 1.56x → 1.25x → 1.00x (from 1.56×, not from 3×) |
| Press ⌘0 | Returns to Actual Size (1×) from any zoom level | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`): log `zoom: 1.00x` after ⌘0 from 2.44x |
| With the demo student's 1.5X zoom accommodation active, repeat ⌘= a few times | The page's own zoom and the pinch/menu zoom compose without breaking layout or scroll | |
| On the entry / sign-in screen (before joining), check the Session menu | Actual Size, Zoom In, Zoom Out are all disabled | |
| Click a picture inside a source | An overlay opens: the picture large, a caption reading "<source label> — <alt>", a Close button that is focused | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 5: caption "B — chart", Close focused) |
| Click a picture in the essay stem (not inside a source) | Overlay opens with the alt text alone as the caption (no source-label prefix) | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 5) |
| Press Esc while the overlay is open | Closes; focus returns to the picture that opened it (visible focus ring) | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 5: focus ring back on the chart) |
| Click the dark backdrop area of the overlay | Closes the overlay | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 5) |
| Click the enlarged picture itself inside the overlay | Also closes the overlay | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 5) |
| Press Enter, then separately Space, on a focused (not-yet-open) picture | Both open the overlay | |
| Click the hotspot item's picture | It does NOT enlarge — no overlay opens, and the hotspot regions still respond to clicks for answering | ✅ 2026-09-09 pass 1 (REAL AEAssessmentSession, fullscreen, origin rev 17, client from 09a0b65, fixture `Row S-f hand-run 2026-09-09`) (step 6: answered, no overlay) |
| Under Color Contrast = Reverse Contrast, open the overlay | The dark scrim and caption text stay readable | |
| Under Color Contrast = Yellow on Blue, open the overlay | Same: scrim and caption readable | |
| With the overlay open, press Tab repeatedly from Close | Focus is free to leave the dialog (not trapped) — record this as known/expected, not a bug | |
| Open one picture's overlay, then click a different picture (e.g. the essay stem's) without closing first | The same one dialog swaps to the second picture rather than stacking a second dialog | |
| Start dragging an order item (if the fixture has an order question), open an image overlay from elsewhere, close it with Esc, then press Esc again to cancel the drag | The order-drag's own Escape still cancels a drag after the overlay's Escape has been used once | |
| VoiceOver (Cmd-F5, outside a session first per finding C-3 — dismiss Quick Start before joining) on the beside/above toggle group | Announces the group label "Where the sources appear" and each button with its pressed state | |
| VoiceOver on an enlargeable picture and the overlay's Close button | The picture announces as a button with its enlarge label; opening the overlay moves focus to Close, which announces as a button | |

## Time limit — countdown banner, notices, session ends at zero (2026-09-11)

`docs/time-limit-and-unfinished-attempts-design.md` §Progress, slice 2
(D-2/D-3/D-4), BUILT 2026-09-11, NONE run. Client v1.3.0 candidate. Rebuild
first — `cd client && xcodebuild -project SecureTest.xcodeproj -scheme
SecureTest -destination 'platform=macOS' build` — and verify the built page
carries the new code:

```
find ~/Library/Developer/Xcode/DerivedData -name SecureTest.debug.dylib \
  | xargs grep -ac 'time-limit-hide\|__timeLimit\|time_expired'
```
each should come back non-zero.

**Fixture.** Use the design-tool hand-run's two fixtures on `<origin>`
(`docs/design-tool-manual-checks.md` "Time limit + unfinished attempts"):
**`Time limit hand-run 2026-09-11`** — a **3-minute** limit, two MC + one
essay, paged — and **`Time limit hand-run 2026-09-11 (no limit)`**, the same
items with no limit set. A 3-minute limit is short enough to reach zero in
one sitting and puts the countdown under 5 minutes from the very first tick
— the design's "late-start" case — so the 5-minute notice fires immediately
and the 1-minute notice fires about two minutes later; no need for a longer
fixture. Re-run the one-day teacher-row script first.

Rows marked **real session** need the actual `AEAssessmentSession` (blank
`SECURE_TEST_SIMULATE_LOCKDOWN` on the command line) because they exercise
the exit path at zero (`endLockdown` → `DID END`) — D-2's hard rule that
anything ending a session ships a real exit. Rows marked **simulated** use
`SECURE_TEST_SIMULATE_LOCKDOWN` as usual; the countdown model itself
(`TimeLimitCountdown`) is the same code either way.

| Check | Expect | Result |
|---|---|---|
| **Simulated.** Join the limited fixture, look under the header | A "Time left 3:00" banner appears immediately (first tick fires on `start()`, never a blank minute) | ✅ 2026-09-14 in a REAL session (v1.3.0 from Jamf on a district student Mac, a real student, James's report; the log not read — Finder launch): the banner was there from the start and counted from 3:00 |
| **Simulated.** Join the no-limit fixture | No banner anywhere on the page | |
| **Simulated.** Watch the banner for several seconds | Counts down one second at a time (2:59, 2:58, …) | ✅ 2026-09-14 (real session): watched down to 2:11 |
| **Simulated.** At the very first tick on the 3-minute fixture | The "5 minutes left" amber notice already shows (late-start case: 3:00 remaining is already under the 5-minute threshold) | ✅ 2026-09-14 (real session): the 5-minute notice appeared as the test was loading, then the 3-minute countdown ran |
| **Simulated.** Leave the notice alone | Auto-dismisses on its own after about 8 seconds | |
| **Simulated.** Bring up a new notice and click its dismiss / let it re-appear | Dismissable early by the student; never appears a second time for the same threshold | |
| **Simulated.** Click the banner's × | Banner disappears immediately; its accessible label is "Hide the timer" | ❌ 2026-09-14 (real session) — **finding T-1**: the strip did NOT disappear; it froze at 2:11 (the host stopped pushing text, the element stayed on screen). Cause: `.time-limit { display: flex }` outranks the UA stylesheet's `[hidden] { display: none }`, and the page has no `.time-limit[hidden]` rule (every other hideable on the page has one). Fix = that one rule + a test; ships in v1.3.1. **BUILT 2026-09-14** (`.time-limit[hidden] { display: none; }` + `testTheStylesheetHidesTheStripOnceHidden`) — re-run on v1.3.1 |
| **Simulated.** After hiding the banner (previous row), wait for the 1-minute notice | The notice still appears — hiding the banner does not hide the notices (D-3: they are not the student's to switch off) | ⚠️ 2026-09-14 (real session) — **not observed (finding T-3)**: after the × at 2:11 no 1-minute notice was seen before the session ended at zero. Unverified whether it fired — the notice is host-driven (`clock.onNotice` → `showTimeNotice`) and independent of the strip, but the log was not readable on a Finder launch. Re-check with a Terminal launch (`time limit: 1 minute left` in stderr) once T-1 is fixed |
| **Simulated.** Wait until about two minutes have elapsed (around 1:00 remaining) | The "1 minute left" notice fires once | |
| **Simulated.** While a notice is showing, keep typing in an answer field (e.g. the essay box) | The notice never steals focus or interrupts typing — keystrokes and cursor position are untouched | |
| **Simulated.** With the banner still visible, watch it cross under 1:00 remaining | The banner switches to the Clay danger colour | |
| **Simulated.** On the paged layout, turn to the next page and back while the banner is visible | The banner is still there, still counting, after the page turn | |
| **Simulated.** Under a dark / Reverse Contrast contrast set, look at the banner and a notice | Both render on the contrast set's tokens — readable, not hardcoded light-mode colours | |
| **Real session.** Let the limited fixture's countdown reach zero | The secure session ends on its own (log shows `time limit reached — ending the secure session` → `endLockdown(reason: "time_expired")` → `DID END`); no beep, no stuck window | ✅ 2026-09-14 (REAL session, v1.3.0 from Jamf, a real student): the session ended on its own at zero and the Mac came back; the teacher timeline read "Time ran out 4:12 PM · Secure session ended 4:12 PM" (log lines not read — Finder launch) |
| **Real session.** After the session ends at zero | The sheet reads "Time is up." / "Your answers are saved." with exactly one button, "Back to your tests" (no "Stay here") | ✅ 2026-09-14 (real session): "Time is up." with a single button back to the tests list (James). **Changed 2026-09-15 by security slice 1**: the app now goes back to "Your tests" BY ITSELF and the sheet appears there, with its one button relabelled "OK" — re-run as the time-limit row below |
| **Real session.** Click "Back to your tests" on that sheet | Returns to the Your-tests list; the client does not attempt to hand in on the student's behalf | ✅ 2026-09-14 (real session): back on Your tests; the teacher's matrix still read "Not handed in — 3 of 3 answered" until James handed it in from the design tool |
| **Simulated.** After zero (real or simulated), from the student's own machine try to save an answer (e.g. change an MC choice) | The POST is refused 409 `time_expired`; the log records the drop but nothing is shown to the student — no error banner, no interruption | |
| **Simulated.** Cross-check the teacher's Monitor / results matrix for this attempt after it expires (no hand-in yet) | Still shows as in-progress ("Not handed in — k of N answered") — the client does not submit at zero (D-2) | ✅ 2026-09-14: "Not handed in — 3 of 3 answered" on the matrix after the session ended at zero; Hand in still disabled while the sitting was open (design-tool finding T-2, row 162) |
| **Simulated.** Quit before zero, relaunch, sign in, rejoin the same sitting | The banner resumes counting from the SAME deadline as before quitting (started_at-based), not a fresh 3:00 from the moment of rejoining | |
| **Simulated.** Set the Mac's clock 10 minutes fast, then join (or rejoin) the limited fixture | The banner still shows the correct remaining time for the attempt (the bundle's `server_now` offset corrects for the skewed clock), not a countdown thrown off by 10 minutes | |


## Managed-preference configuration (2026-09-11)

`ClientConfiguration` (Core) decides where the server origin and the Google
client id come from; `swift test` covers the precedence itself. What it cannot
cover is the part that broke on district Macs: a Finder / Jamf launch with no
arguments and no environment, and whether an MDM `Forced` payload actually
reaches a sandboxed app's `UserDefaults`. Every row below needs the packaged
app in `/Applications` and a look at stderr (`log stream --predicate
'process == "SecureTest"'`, or launch from Terminal to watch the `[security]`
lines directly).

Clear the local state between rows with
`defaults delete net.psd401.securetest.client`.

| Check | Expect | Result |
|---|---|---|
| (a) No profile, no `defaults`, no environment — launch `/Applications/SecureTest.app` from Finder | The card carries "This Mac isn't set up for Secure Test yet. Ask your teacher or IT for help." and nothing else — no Sign in with Google, no code box. stderr has BOTH `config: server URL not configured` and `config: google client id not configured` | NOT RUN |
| (b) `defaults write net.psd401.securetest.client ServerURL https://<origin>` and `… GoogleClientID <native id>`, relaunch from Finder | No message; Sign in with Google is back. stderr: `config: server URL from managed preference` and `config: google client id from managed preference`. Sign in, see Your tests, join a sitting — all as normal | ✅ in substance 2026-09-14 through the REAL Jamf profile (an MDM `Forced` payload, not `defaults write`): a Finder launch with no arguments and no environment showed Sign in with Google; sign in, Your tests, join, a real session — all as normal. The stderr half and the `defaults write` form NOT run |
| (c) With (b)'s defaults still written, launch from Terminal with `SECURE_TEST_SERVER=<origin> SECURE_TEST_GOOGLE_CLIENT_ID=<id>` set | stderr says `from environment` for both — the environment beats the managed preference | NOT RUN |
| (d) Same again plus `--server <url> --google-client-id <id>` on the command line | stderr says `from launch argument` for both — arguments beat the environment | NOT RUN |
| (e) `defaults delete …` then write ONLY `ServerURL`; launch from Finder | The not-set-up message is shown; stderr reads `config: server URL from managed preference` AND `config: google client id not configured` | NOT RUN |
| (f) Dev launcher against local dev, unchanged: `bun --env-file=design-tool/.env.local client/scripts/launch-client.ts <app>` | Exactly as before this slice — sign-in button, sign in, join. stderr: `from environment` for both | NOT RUN |
| (g) Dev `--token` posture with no client id: launch with `SECURE_TEST_SERVER=<origin>` and `SECURE_TEST_TOKEN=<jwt>`, no client id anywhere | NO not-set-up message (a token session suppresses it); the code box and Your tests are shown as before; stderr: `no SECURE_TEST_GOOGLE_CLIENT_ID — sign-in button hidden…` | NOT RUN |
| (h) A typo'd origin: `defaults write net.psd401.securetest.client ServerURL example.invalid`, relaunch | stderr: `config: server URL from managed preference is not a usable http(s) URL — ignored` then `config: server URL not configured`; the not-set-up message is shown rather than a silent failure later | NOT RUN |


## C-8 — Beside / Above on own_page sets (2026-09-15)

Finding C-8 (`docs/multi-source-stimulus-design.md`), option (a): the
"Sources: Beside | Above" group C-1 built for `side_by_side` pages now also
appears on every QUESTION page of an `own_page` set — only where two columns
fit (the same >= 1100 px rule, read once at build). **Above is the default and
is exactly the old presentation**, so the first thing to confirm is that
nothing changed for a student who never presses a button.

What `swift test` already proves headlessly (`RendererLayoutToggleTests`):
the group is on both question pages of a two-member set and on neither the
passage page nor a non-member's page; Above is pressed at build; Beside
splits the page and moves the one block into `.side-source` with the question
in `.side-questions`; Above hides the split and puts the block back in the
disclosure; a press on one member's group repaints the other's; the block is
never in two places; a narrow build has no group at all. What it cannot
prove is the layout itself, the real viewport threshold, and that nothing is
disturbed while a student is mid-answer.

Fixture: any Published **paged** assessment with an `own_page` set over **two
or more** questions carrying sources (`Multi-source hand-run 2026-09-09`
qualifies). Run fullscreen (the default) on a display wide enough for two
columns.

| Check | Expect | Result |
|---|---|---|
| (a) Join, page to the first question of the own_page set and look before touching anything | "Sources: Beside the question / Above the question" above the collapsed "Show the sources" disclosure, with **Above** pressed; the question below, exactly as it looked before this slice. The passage page "P" is still in the strip | NOT RUN |
| (b) Type an answer (essay: a sentence; MC: pick a choice), then press **Beside** | The page becomes two columns — sources left, the question right; the disclosure is gone. **The answer typed is still there, the caret is still in the box** (nothing is rebuilt). Beside is pressed | NOT RUN |
| (c) Press **Above** again | Back to the collapsed disclosure over the question, the answer untouched; Above pressed | NOT RUN |
| (d) With Beside chosen, Next to the set's second question | It is already two columns, with Beside pressed — the choice belongs to the set, not the page — and the sources are in ITS left column | NOT RUN |
| (e) With Beside chosen, go back to the passage page "P" | The sources are on the passage page as always (one element, it travels); Next returns to the question with them beside it | NOT RUN |
| (f) With Beside chosen on a set with a drawing or a math-keypad question among its members, page away and back | No stroke, no keypad state and no saved answer is lost; the drawing's auto-save behaves as on any other page turn | NOT RUN |
| (g) A narrow window (dev only: `SECURE_TEST_NO_FULLSCREEN=1`, drag under ~1100 px BEFORE joining), same fixture | NO group on the question pages — the disclosure presentation only, as before this slice | NOT RUN |

## Content only while locked (2026-09-15) — security slice 1

The 2026-09-15 end-state audit found that nothing but a screen change ever
removed assessment content from the window: `lockdownStateChanged` only swapped
titlebar accessories and put up a sheet. So an emergency end left the whole
test rendered and still saving on an unlocked Mac behind a **"Stay here"**
button, a failed `begin()` opened the page-load gate like any other settled
state and delivered the test unlocked, and the gate's 5 s backstop built the
page "anyway" when a session hung.

What changed (James, 2026-09-15): **the test page is on screen only while the
assessment session is active.** The gate opens on `.active` and nothing else;
`.idle` reached before it ever opened REFUSES it; the backstop is 20 s and a
refusal or a timeout builds no page at all. After any end that is not a
hand-in the student is taken back to "Your tests" first and told there, with a
one-button sheet. **Hand-in is unchanged** (the in-page handed-in notice and
its own "Back to your tests" button), and so is Cmd-Q.

Needs the dev server or the origin, a joined sitting and a look at stderr for
the `[security]` lines. Rebuild the client first.

| Check | Expect | Result |
|---|---|---|
| Join a sitting, answer an item, press **Cmd-E** | The session ends and the app lands on "Your tests" by itself — no test content anywhere on screen at any point — then a one-button sheet: "Secure session ended" / "Your answers are saved. You can rejoin from Your tests." / **OK**. No "Stay here". stderr: `emergency end control pressed`, `DID END`, `secure session ended without a hand-in — leaving the test screen` | ✅ 2026-09-22 — Debug build from `5b5bf41` (1.3.5), simulated lockdown, origin rev 48, practice sitting on `Math entry + drawing tools hand-run 2026-09-22`, Claude driving the client (computer use) + Chrome: typed into the essay, Cmd-E → home first, then the one-button "Secure session ended" sheet, no "Stay here"; stderr `emergency end control pressed` → `DID END` → `leaving the test screen` |
| Same again with the titlebar **End secure session** button | Identical to the Cmd-E row | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown: identical landing and stderr |
| Press **Escape** on that sheet instead of clicking OK | Nothing else happens (the sheet stays until Return / OK — F-B) — the student is still on "Your tests", no test is re-rendered, no second sheet | ❌ 2026-09-22 — 1.3.5 Debug, simulated lockdown: Escape does nothing — the sheet stays up; Return / OK dismiss it. **F-B**: NSAlert binds Escape only to a button titled "Cancel". ACCEPTED as-is (James, 2026-09-22) — the `presentOnEntryWindow` comment corrected; nothing else happens on Escape, which is the part that matters |
| Rejoin the same sitting after an emergency end | The attempt resumes with every earlier answer prefilled (P-1 restore) — nothing spooled was lost by the trip home | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown: Resume restored the short-text answer and the essay |
| Join with `SECURE_TEST_SIMULATE_LOCKDOWN=refuses` | **No test is rendered at any point.** The app returns to "Your tests" with a one-button sheet: "Couldn't start a secure session" / "Your test didn't open. Ask your teacher for help." / OK. stderr: `lockdown FAILED TO BEGIN — simulated refusal`, `page load gate: REFUSED …`, `SECURE START REFUSED (session_refused) …`, and a `secure_start_refused` line in `errors.log` | ✅ after the F-A fix — 2026-09-22 — 1.3.5 Debug, simulated lockdown: no test rendered; stderr `FAILED TO BEGIN — simulated refusal`, `page load gate: REFUSED`, `SECURE START REFUSED (session_refused)`, `secure_start_refused` drained to the server. **F-A** (first run, `5b5bf41`): after OK a SECOND sheet "Secure session ended" appeared — the `.idle` return-home path had passed its guard and was waiting on the async input flush when `couldNotStartSecurely` went home; its late `goHome` stacked the second sheet. Fixed: `goHome` returns unless the attempt screen is still up; re-run on the fixed build showed one sheet and one `showEntry` |
| Join with `SECURE_TEST_SIMULATE_LOCKDOWN=interrupts` | Same as the `=refuses` row if the interruption lands before the page built; if it lands after, the ordinary "Secure session ended" landing. Record which happened | ✅ (same landing as `=refuses`) 2026-09-22 — 1.3.5 Debug, simulated lockdown: `DID BEGIN` then `INTERRUPTED` before the page built → the refusal path, same stderr. Showed the F-A double sheet before the fix (same cause, same fix) |
| Join with `SECURE_TEST_SIMULATE_LOCKDOWN=slow` (begin lands after 2 s) | The test DOES open, about 2 s after the join, with `page load gate: opened` in stderr and no refusal or timeout line — the simulated path the launcher and every rehearsal depend on still works | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown: `begin() called` then `DID BEGIN` then `page load gate: opened`; no refusal / timeout line |
| Join with `SECURE_TEST_SIMULATE_LOCKDOWN=cooperative` (or no value — the default simulated session) | The test opens immediately; `page load gate: opened`. A cooperative session is active synchronously and must not wait on anything | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown (`=1`): the gate opened at once on the first join |
| **Time limit.** A sitting whose clock runs out mid-attempt | At zero the session ends and the app lands on "Your tests" by itself, then a one-button sheet "Time is up." / "Your answers are saved." / **OK**. The test is not left on screen behind it | ✅ 2026-09-17 — Debug build from `d4f9e13` (v1.3.4 candidate), simulated lockdown, 3-minute fixture: "Time is up." sheet at zero, back on Your tests (James at the client). Earlier the same sitting: Close on `TGJDM6` → "Your teacher ended the test session." sheet + return home on this build too |
| **Hand-in, unchanged.** Answer and hand in normally | Exactly as before this slice: the in-page handed-in notice stays on screen with its own "Back to your tests" button and the titlebar one; NO "Secure session ended" sheet and no automatic trip home | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown: in-page "Handed in. You can close the app." + "Back to your tests" in the page and the titlebar; no sheet, no trip home after 5 s; `hand-in confirmed` → `DID END` |
| **Cmd-Q mid-session, unchanged.** Join, then Cmd-Q with the session up | Exactly as before: `quit requested with lockdown active — ending the session first`, the session confirms, the app exits. No sheet flashes and no trip home on the way out | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown (Quit Secure Test from the menu — same action as Cmd-Q; the automation tool blocks the raw chord): `quit requested with lockdown active — ending the session first` → `DID END` → exit; no sheet, no trip home; ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — real session: `quit requested with lockdown active` → `DID END`, clean exit |
| **Real session.** Repeat the Cmd-E row inside a REAL `AEAssessmentSession` | Same landing as the simulated row, and the Mac unlocks (`DID END`) before the entry screen is on view — check the order in stderr | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — stderr: `emergency end control pressed` → `DID END` → `leaving the test screen` → `controller retired`; the rejoin resumed |
| **Watchdog.** `SECURE_TEST_WATCHDOG_SECONDS=30`, join, wait it out | The watchdog end lands home like every other end: "Your tests" plus the one-button "Secure session ended" sheet. stderr: `WATCHDOG: 30s elapsed — ending lockdown` then the leaving-the-test-screen line | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown: `WATCHDOG: 30s elapsed — ending lockdown` → `DID END` → `leaving the test screen`, the "Secure session ended" sheet on Your tests |
| Type into the essay (do not leave the field), then Cmd-E; sign in again and Resume | The typed text is present in the field — the page blurred the focused field and flushed dirty drawings before the view came down (`__secureTestFlushInput`), so the last `change` reached the spool | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown: typed " Flushed words." into the essay and pressed Cmd-E before the 5 s autosave; an essay post landed after `DID END`; Resume showed the words |
| **Real session, hung begin() — recovery.** After a "Couldn't start a secure session" refusal (simulate with `SECURE_TEST_SIMULATE_LOCKDOWN=hang` if the simulator gains that value; otherwise only a real begin() that never answers), press Cmd-Q on the entry screen | The app quits at once — `applicationShouldTerminate` defers only on `.active`; a `.starting` session that never began holds nothing to release. stderr shows no `quit requested with lockdown active` | NOT RUN |
| **Real session, hung begin() — relaunch.** Relaunch after that quit, sign in, Join the same sitting | A fresh lockdown object: `REAL AEAssessmentSession` → `DID BEGIN` → the test opens (`page load gate: opened`). Without the relaunch a second Join would be refused again after 20 s, because `begin()` is a no-op while the stale `.starting` session is up — the object is kept on purpose (a late DID BEGIN must still find its owner to end it) | NOT RUN |

## Release hardening (2026-09-15) — security slice 2

The same audit found the other half: the client had **no `#if DEBUG` anywhere**,
so every knob written for development shipped live in the notarized app. A
student with a Terminal window could set `SECURE_TEST_SIMULATE_LOCKDOWN=1` and
get a cooperative fake instead of a real session (it was checked BEFORE the
entitlement), seed a bearer token with `--token`, stay windowed with
`SECURE_TEST_NO_FULLSCREEN=1`, point the app at their own server with
`--server`, or open any delivery bundle with Cmd-O. And the **watchdog** — a
development backstop that counts from `begin()` and never resets — was ending
every fleet session at ten minutes.

What changed (James, 2026-09-15): a `BuildPosture` flag in the app target
(`#if DEBUG`) gates all of it. **Release**: no watchdog at all; the simulate,
token, no-fullscreen and debug-crash knobs are not read; `--bundle` is ignored
and the File menu is absent; a managed-preference `ServerURL` / `GoogleClientID`
outranks the launch argument and the environment; and a Release build with no
AAC entitlement REFUSES to start a session (`RefusedLockdownSession`) instead of
falling back to a cooperative simulation. **Debug is unchanged** — the dev
launcher's whole posture still works.

Needs a Debug build via `client/scripts/launch-client.ts` for the first row and
a **notarized Release build** for the rest (`client/RELEASING.md`), launched
from Terminal so stderr is readable.

| Check | Expect | Result |
|---|---|---|
| **Debug, unchanged.** Launch through `scripts/launch-client.ts` with `SECURE_TEST_SIMULATE_LOCKDOWN=1`, `SECURE_TEST_TOKEN`, `SECURE_TEST_NO_FULLSCREEN=1` and `SECURE_TEST_DEBUG_CRASH=1` set, and try Cmd-O | All five still work exactly as before: simulated session, token seeded, windowed, the Trigger Debug Crash item present, the open panel opens. stderr: `build posture: DEBUG — development overrides honoured` | NOT RUN |
| **Release ignores the simulate knob.** Launch the notarized Release app from Terminal with `SECURE_TEST_SIMULATE_LOCKDOWN=1` and join a sitting | A REAL session begins anyway — stderr says `lockdown session: REAL AEAssessmentSession (entitled binary) — the Mac will lock` and never mentions the override | NOT RUN |
| **Release ignores `--token`.** Same app with `--token <jwt>` | The entry screen still asks for Google sign-in; no `session token seeded` line on stderr | NOT RUN |
| **Release ignores `SECURE_TEST_NO_FULLSCREEN`.** Same app with it set to `1` | The window goes full screen anyway; no `staying windowed` line | NOT RUN |
| **Managed preference wins.** On a Mac carrying the Jamf configuration profile, launch the Release app with `--server https://example.invalid` | The app talks to the managed origin — stderr `config: server URL from managed preference` — and signs in normally. Repeat with `SECURE_TEST_SERVER=https://example.invalid`: same line | NOT RUN |
| **Unmanaged Release still configurable.** On a Mac with NO profile, launch the Release app with `SECURE_TEST_SERVER` + `SECURE_TEST_GOOGLE_CLIENT_ID` set | It comes up configured — `config: server URL from environment` — and can sign in. (This is how a Release build is tested off the fleet at all) | NOT RUN |
| **Release has no Cmd-O.** Open the File menu on the Release app; then press Cmd-O | There is no File menu at all, and Cmd-O does nothing (a beep at most). Launching with `--bundle <path>` starts on the entry screen and logs `--bundle ignored: offline bundles are development-only` | NOT RUN |
| **Release has no crash item.** Session menu on the Release app, with `SECURE_TEST_DEBUG_CRASH=1` set | No "Trigger Debug Crash (SIGABRT)" item | NOT RUN |
| **The watchdog is off.** A real session on the Release app: join and sit in the test for **15 minutes** without touching anything | The session is still up at 15 minutes and the Mac is still locked. stderr at begin: `lockdown begin() called; no watchdog armed for this build`, and NO `WATCHDOG:` line ever. (Before this slice the session ended itself at 10:00) | ✅ in part 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — `no watchdog armed for this build` at every begin; the 15-minute idle wait was not timed |
| **The watchdog knob is ignored.** Same, launched with `SECURE_TEST_WATCHDOG_SECONDS=30` | Identical — no watchdog, no countdown, nothing ends at 30 s | NOT RUN |
| **Debug watchdog still there.** Debug build, `SECURE_TEST_WATCHDOG_SECONDS=30`, join and wait | `WATCHDOG: 30s elapsed — ending lockdown` and slice 1's trip home, as recorded in the section above | NOT RUN |
| **Release with the entitlement stripped.** Take a Release build, ad-hoc re-sign it WITHOUT the AAC entitlement (`codesign -f -s -` with entitlements omitted), launch it and join a sitting | **No test is rendered at any point.** stderr: `lockdown session: REFUSED — no AAC entitlement in this RELEASE binary`, `lockdown FAILED TO BEGIN`, `SECURE START REFUSED`. The app lands on "Your tests" with "Couldn't start a secure session" / "Your test didn't open. Ask your teacher for help." | NOT RUN |
| **Debug with no entitlement, unchanged.** A Debug build with no entitlement (the ordinary dev posture), join | The cooperative simulated fallback as always — `lockdown session: SIMULATED (no AAC entitlement in this binary)` — and the test renders. CI and unsigned dev builds must not become unusable | NOT RUN |
| **Hand-in on the Release build.** One ordinary sitting end to end on the notarized Release app | Unchanged by this slice: join, answer, hand in, handed-in notice, back to your tests | ✅ 2026-09-23 — v1.3.4 Release (fleet), real AAC session, district Mac — two hand-ins on the Jamf-installed build |

## Client hygiene (2026-09-15) — v1.3.3 candidate

The audit's Medium items (`docs/roadmap-2026-09.md` §Progress 2026-09-15):
`responses.sqlite` kept a finished attempt's plaintext answers forever (#17),
`errors.log` grew without bound (#18), and the assessment web view used the
on-disk WebKit store (#19).

What changed: the spool gains `purge(keeping:olderThan:)`, run at launch and on
every return to "Your tests"; it deletes rows belonging to any attempt other
than the one on screen **once they are older than 24 hours** — a row is removed
the moment the server takes it, so everything still spooled is unsent, and an
unsent row from this morning is a student's only copy (finding 10.7). The
assessment `WKWebViewConfiguration` now uses `.nonPersistent()`. `errors.log` is
capped at the newest 500 lines / 512 KB; the drain still prunes from the front.

Needs a Debug build via `client/scripts/launch-client.ts`, launched from
Terminal so stderr is readable, and two attempts on two different assessments.

| Check | Expect | Result |
|---|---|---|
| **A finished attempt's stale rows go at launch.** Join a sitting, answer two items, then quit mid-test WITHOUT handing in (Cmd-Q). Age the rows: `sqlite3 ~/Library/Containers/net.psd401.securetest.client/Data/Library/Application\ Support/SecureTest/responses.sqlite "UPDATE pending_responses SET queued_at = queued_at - 90000;"`. Relaunch | stderr carries `spool purged: N stale row(s) from other attempts removed`, and the table is empty afterwards (`SELECT count(*)` = 0) | NOT RUN |
| **A fresh unsent row survives.** Repeat, but do NOT age the rows — relaunch straight away | No `spool purged` line (or a count that excludes them); the rows are still there. The student can rejoin and hand in | NOT RUN |
| **The purge does not touch the attempt on screen.** Join, answer, go Back to your tests, rejoin the SAME attempt, hand in | Normal hand-in — no answers lost, the handed-in notice appears, the teacher's queue shows every answer | NOT RUN |
| **The assessment view leaves no WebKit site data.** Delete `~/Library/Containers/net.psd401.securetest.client/Data/Library/WebKit` and `.../Caches`, then run a full sitting (join, answer, hand in) and quit | No new per-site WebKit storage under the container from the test page — `WebsiteData`/`LocalStorage` do not reappear with an entry for the assessment. (The sign-in sheet was already non-persistent.) Everything renders exactly as before: images, KaTeX, drawings, paging | NOT RUN |
| **errors.log is capped.** With the app not running, append 900 junk JSON lines to `.../Application Support/SecureTest/errors.log`, then launch the app and let it record at least one error (e.g. sign in with the server unreachable) | The file settles at **500 lines or fewer** and under 512 KB; the NEWEST lines are the ones kept, and the newly recorded line is the last one in the file | NOT RUN |
| **The drain still sends and prunes.** With a reachable server and a few lines in `errors.log`, sign in | `errors: client-error drain sent N of N line(s)`; the file shrinks by exactly those lines; a line recorded straight after lands at the end | NOT RUN |

## Close session ends the sitting (row CS, 2026-09-15) — v1.3.3

`docs/close-session-ends-attempts-design.md` slice 2. The teacher's **Close
session** (and a session that runs out) now reaches a student who is still
working: the peek poll answers `sitting: "closed"` within 5 s, every write is
refused 409 `sitting_closed`, and the client ends the secure session, sends the
student back to "Your tests" and tells them. It is **not** a hand-in (D-1) —
the attempt stays in progress and Resume comes back as soon as some open
session admits them.

Needs the **server half deployed** (the origin), a real session, and the
one-day teacher-row script re-run for the student. Rows marked "real session"
cannot be exercised with `SECURE_TEST_SIMULATE_LOCKDOWN`.

| Check | Expect | Result |
|---|---|---|
| **Close ends the student's session (real session).** Student joined and typing in an essay; teacher presses Close session on the Monitor | Within ~5 s the Mac unlocks, the test comes off the screen, "Your tests" is back, and a one-button sheet reads **"Your teacher ended the test session."** / "Your answers are saved." stderr: `sitting closed (peek) — ending the secure session`, then `DID END` | ✅ 2026-09-16 **REAL session on the released v1.3.3 (arrived through Jamf / AutoPkg on the student device, Finder launch, About = 1.3.3 (f2cc2e57ea4d))**: Close 19:46:46.06Z → `sitting_closed {via: peek}` 19:46:46.48Z → `lockdown_end` 19:46:49.56Z (real AAC teardown); sheet copy exact. (First pass 2026-09-15 on the Debug build under simulated lockdown: 0.4 s to the event as well.) |
| **The event lands on the timeline.** Same student, on the teacher's per-student results page afterwards | A `sitting_closed` event at that moment (detail `via: peek`), and the attempt still reads **In progress** — no hand-in | ✅ 2026-09-15 — `sitting_closed` `via: peek`, "Session closed by the teacher — returned to Your tests" on the per-student page; attempt In progress, Hand in enabled |
| **A student mid-typing loses at most the unflushed field (D-3).** Student typing in an essay when Close lands; compare what the teacher's queue shows | Everything posted before Close is there; at most the field still holding focus is short of its last keystrokes — an autosave in flight at the moment of Close can be refused. No error dialog about lost answers | ✅ 2026-09-15 / 2026-09-16 — essay "Here I am writing." (posted on leaving the field earlier) intact on the teacher page; the words typed in the still-focused essay right before the real-session Close were NOT saved (refused, D-3 as designed); no error dialog; no Needs-attention from the close |
| **A refused write ends it too (real session).** Close the session, then have the student answer one more item BEFORE the next poll lands (within 5 s) | The same landing and the same sheet, reached through the write instead: stderr `responses DROPPED because the sitting is closed — expected, not reported`, `sitting closed (write)`, event detail `via: write`. **No** `responses_dropped` error row and nothing lights "Needs attention" | NOT RUN (the poll won both times within 0.5 s) |
| **An expired session ends the same way.** Start a sitting whose "How long" runs out while the student is working (a short session), do not press Close | At expiry + one poll the student lands home with the same sheet and a `sitting_closed` event. Nothing fires at the exact instant of expiry — it is lazy (D-2) | ✅ 2026-09-15 — 2-minute sitting `YEA769` created 23:24:05Z; `sitting_closed {via: peek}` 23:26:02.5Z then `lockdown_end`; same sheet; nothing fired at the instant, the next poll did |
| **Resume comes back only with an open session.** After the sheet, look at "Your tests"; then have the teacher open a NEW session for the same section and look again | First: the test is not offerable (no Resume). After the new session: the test is listed with **Resume**, and resuming shows every earlier answer prefilled | ✅ 2026-09-15 — after the sheet "No tests assigned right now"; new session `XSXUS7` → Resume, answers and essay restored |
| **One sheet, not two.** Close the session on a student whose time limit is also nearly up; or press Close twice | Exactly one sheet, whichever end arrived first, and exactly one attempt event for it. A second Close is a no-op on the client | ✅ 2026-09-15 (second Close half) — a second Close via the route returned 200 `in_progress: 1`; one `sitting_closed` per close on the timeline. Time-limit race half NOT RUN |
| **Hand in is still the teacher's.** After the student is home, teacher presses Hand in on the Monitor row | The attempt finalises with the answers as they stood; the student's screen is unaffected (they are already on "Your tests") | ✅ 2026-09-16 — Hand in from the per-student page after the real-session close: "Handed in by teacher 12:47 PM", essay exactly as it stood, auto-score ran (2 / 13, 1 unscored); the student was already on Your tests |
| **Cmd-Q after the sheet is clean.** Dismiss the sheet, then Cmd-Q | The app quits with no beep and no second sheet; stderr shows no crash line, and `errors.log` gains nothing | ✅ 2026-09-16 — real session on v1.3.3 (student device): quit cleanly after the sheet |
| **A v1.3.2 client against the new server (D-7).** Same sitting from a Mac still on v1.3.2, closed mid-test | The student's screen KEEPS GOING — the old client has no sitting field and no 409 handling — and every write is refused: stderr `responses DROPPED: N refused permanently by the server`. The teacher's view is right and Hand in works. This is the fallback the quick-start documents, not a bug | NOT RUN — the student device is on v1.3.1 (AutoPkg has not moved it); the v1.3.3 pkg goes on it by hand instead |
| **An open sitting is untouched.** One ordinary sitting end to end (join, answer every type, drawings, hand in) with nothing closed | Unchanged by this slice: no `sitting closed` line anywhere, peek still works (ask for a look mid-test), hand-in and the handed-in notice as always | NOT RUN (covered by the row CS sitting only up to the close) |

## Text autosave + deferred spool (v1.3.4, 2026-09-16)

`docs/client-autosave-and-deferred-spool-design.md` slices 1–2. Essay,
short_text, table cells and the E12 inline outline now post 5 s after the
last keystroke (30 s ceiling if the student never pauses), so the Monitor
sees answers without waiting for a blur and a crash loses at most 30
seconds of typing. Separately, the spool no longer drops a 409
`sitting_closed` write outright — it holds the row and retries it once the
same attempt resumes through a later sitting, so a Close that lands while
the Mac is asleep or offline no longer costs the student their last words.

Needs a Debug build via `client/scripts/launch-client.ts` (Terminal, so
stderr is readable) for most rows; two rows need a **real AAC session**
(marked below) — everything else runs under
`SECURE_TEST_SIMULATE_LOCKDOWN`. Fixture: `Row S-f hand-run 2026-09-09` or
`Client rows hand-run 2026-09-08` on the origin — re-run the one-day
teacher-row script for the student first.

| Check | Expect | Result |
|---|---|---|
| **Idle autosave lands without a blur.** Join, click into an essay, type a sentence, then stop typing and do nothing else (don't click away) | Within ~5 s the teacher's Monitor / results page shows the answer and marks the item answered, with no `change` event on the client (no click-away) | ✅ 2026-09-17 — Debug build from `d4f9e13`, simulated lockdown, origin rev 38: typed in the essay with no click-away; the Monitor row read In progress · 1 of 10 answered on the next poll (predictive text visible under the simulator, as expected) |
| **The 30 s ceiling saves a non-stop typist.** Type continuously into an essay for a full minute without pausing 5 s and without leaving the field | At least one save lands on the teacher's side partway through the minute (the ceiling firing), not just at the end | ✅ 2026-09-21 — Debug build from `4e2da9f` (v1.3.4 + H-1), simulated lockdown, origin rev 46, sitting on `Client rows hand-run 2026-09-08 (copy)`: 60 s of continuous typing → three essay posts ~30 s apart (16:11:2x / 16:11:5x / 16:12:2x PT) in stderr; the ceiling fired |
| **Force-quit mid-essay loses at most the ceiling window (Debug).** Type into an essay, wait for at least one autosave to land, keep typing for under 30 s, then force-quit with `SECURE_TEST_DEBUG_CRASH=1` (Session menu "Trigger Debug Crash") | On the next launch, Resume shows the text up to the last autosave — at most ~30 s of the most recent typing is missing, nothing older | ✅ 2026-09-21 — autosave landed (essay post count 7→8), ~15 s more typing, Session → Trigger Debug Crash (SIGABRT line in stderr, no further post); relaunch + Resume showed the text up to the autosave, the last sentence ("row seven…") missing; the crash line drained on the next sign-in |
| **Word counter and answered mark are unchanged.** Type into an essay and short-text field, letting autosave fire | The word counter updates on every keystroke as before; the answered mark behaves exactly as it does on a `change` post today (non-empty text marks answered, no new rule) | ✅ 2026-09-21 — counter moved per keystroke; the Monitor read 1 of 10 answered after the first essay save |
| **An unchanged field posts nothing.** Click into an essay that already has saved text, then click out without typing anything (or type and delete back to the exact same text) and wait past 5 s | No new POST for that item — the teacher's "last activity" timestamp does not move and the server log shows nothing for it | ✅ 2026-09-21 — isolated click-in / click-out with no typing, 10 s: essay post count stayed at 5. Reading **AS-1**: after an autosave, LEAVING the field posts the same text once more (`change` fires because the value differs from focus-time; the handler posts unconditionally) — seen on essay, short_text and table; one extra post per focus, no data effect; proposal = a `current() === lastPosted` guard in the change handler |
| **short_text autosaves and keeps its math preview.** Type a `$…$` short-text answer and pause 5 s without leaving the field | The formula preview renders as it does today, and the answer autosaves the same as essay | ✅ 2026-09-21 — `$…$` answer, 5 s pause: preview rendered, one short_text post |
| **A table cell autosaves independently.** Open a table item, type into one cell, pause 5 s without leaving the cell or the grid | That cell's value reaches the server (whole-grid post as `change` does); a second cell left untouched does not post | ✅ 2026-09-21 — one cell, 5 s pause in the cell: one table post (the grid); the second post came only on leaving the item (AS-1) |
| **The E12 inline outline autosaves.** On a per-student stimulus with the inline outline field, type a line and pause 5 s | The outline text autosaves the same as essay, and a later `change` (leaving the field) still posts once with no duplicate | NOT EXERCISABLE 2026-09-21 — the fixture has no per-student stimulus; same code path as essay (`textAutosave`) |
| **A Cmd-Tab-away field still saves on page turn.** Type into an essay on a paged assessment, Cmd-Tab to another app before the 5 s timer fires (leaving the field unblurred), then Cmd-Tab back and turn the page (Next) | The dirty text is flushed and saved when the page turns, even though the field never lost focus in the browser sense | ✅ 2026-09-21 — typed, Cmd-Tab away within 5 s, back, Next: the essay post landed on the page turn |
| **Close mid-essay while offline defers the write (real AAC session).** Turn the Mac's network OFF, then have the teacher press Close session while the student is mid-essay | The client's own "Your teacher ended the test session." sheet appears (from the poll once network returns, or the write's own 409); the student's most recent unsent words are NOT yet on the teacher's page | ✅ 2026-09-21 — REAL AAC session, Mac on the phone's hotspot (the Wi-Fi menu is suppressed in-session; the first try failed because the Mac auto-rejoined the room's Wi-Fi — turn Auto-Join OFF for every other saved network first): hotspot off → typed "deferred words" → Close from the phone → hotspot on → the sheet appeared; stderr `1 answer(s) deferred until the next session`, the spool row carried the text with `deferred_at` set; the teacher's page did NOT have the words. Observation: the peek poll reported closed on the tick after the student pressed Esc — timing of the hotspot rejoin, not Esc |
| **A deferred write lands on the next Resume (real AAC session).** Continuing from the row above: open a new session for the same student and Resume | The essay shows the deferred text restored, and it now appears on the teacher's page (the deferred flush ran before the page rendered) | ✅ 2026-09-21 — new sitting, Resume: the essay showed "deferred words", stderr `deferred spool: 1 sent, 0 dropped, 0 still deferred`, spool empty, the teacher's per-student page carried the words |
| **A hand-in before Resume wins over the deferred row.** Repeat the offline-Close scenario (simulated lockdown is fine here), then have the teacher Hand in the attempt from the Monitor BEFORE the student resumes; then let the student resume | The resume drops the deferred row silently (no error, no sheet about lost text); the teacher's already-handed-in copy stands unchanged | ✅ 2026-09-21 — simulated lockdown: offline Close deferred the row; Hand in from the Monitor (session closed); new sitting → the list row read Done and the code field gave the H-1 wording; no error about lost text; the handed-in essay had neither "offline words" nor the crash-cut sentence. Reading **AS-2**: the deferred row stayed in the spool (the refusal returns before the bundle fetch) and was dropped on the next join (`deferred spool: 0 sent, 1 dropped`) — inert, no user effect |
| **T-3 verify-only: the 1-minute notice after the banner is hidden (Terminal launch).** On `Time limit hand-run 2026-09-11` (3-minute limit), hide the countdown banner with its × as soon as it appears, then wait; watch stderr | `time limit: 1 minute left` in stderr and the 1-minute notice on screen about two minutes in, banner hidden or not (the notice is host-driven, independent of the strip). If it does NOT fire, T-3 becomes a build item | ✅ 2026-09-21 — `FBUGQ7` then a second sitting `MJS2V3` on the 3-minute fixture, banner hidden at once both times: stderr `time limit: banner hidden by the student` → `time limit: 1 minute left` → `time limit reached — ending the secure session`, the session ended at zero; on the second run James watched the screen and the 1-minute notice appeared with the banner hidden. T-3 CLOSED — verify-only, not a build item |
| **Drawing toolbar is one Tab stop (4b-f).** On a drawing item, Tab from the stem to the toolbar, then Right / Left / Home / End; switch to Eraser and press Right through the colours | Tab lands on Pen only; arrows move focus along the strip and wrap; with Eraser on, the disabled colour buttons are skipped; Undo is skipped until a stroke exists; a further Tab leaves the strip for the canvas | ✅ 2026-09-21 — James: Tab lands on Pen, arrows / Home / End move and wrap, Eraser skips the colours, Tab leaves for the canvas |
| **Keypad tap then typing posts once (1.3).** On a `$` short-text item, tap a keypad key, then type two characters and pause 5 s | One autosave post for the typing; no second post carrying the keypad text alone (stderr / server log) | ✅ 2026-09-21 — keypad tap + two characters + 5 s pause: exactly one short_text post (two total with the `$…$` row before it) |
| **A v1.3.3 spool migrates cleanly.** Using a spool database left over from a v1.3.2/v1.3.3 install (no `deferred_at` column), launch the v1.3.4 client | No crash and no error line at launch (the migration is silent — a `PRAGMA table_info` check then one `ALTER TABLE`); the app behaves normally afterward and any rows already in the spool still flush | NOT RUN 2026-09-21 — the hand DROP COLUMN did not take (the column was still present at the relaunch); `ResponseSpoolTests.testTheDeferredColumnMigrationIsIdempotent` opens a hand-written v1.3.3 shape and migrates it — accepted on the unit test unless James re-runs the hand check |
| **H-1: joining a new sitting after an earlier one was handed in.** A student whose only attempt on the assessment was submitted during an EARLIER sitting joins a NEW sitting for the same assessment | The entry screen reads "You already handed this test in during an earlier session. Ask your teacher if you need to take it again." (not today's same-sitting wording), and no session begins | ✅ 2026-09-21 — the listed row read Done (finding 10.2 resolves Done per assessment, so the list never reaches the join); typing the code in the session-code field gave "You already handed this test in during an earlier session…", no session began |

## v1.3.5 — teardown grace, sign-in, AS-1, practice copy (2026-09-22)

`docs/client-v1-3-5-design.md` (D-1…D-4) and `docs/practice-sitting-design.md`
slice 3 + its follow-up. Build from `main` at or after `5cf4639` with
`MARKETING_VERSION` 1.3.5. Rows marked **real AAC** need the signed build (or
a Release build from Xcode) outside the simulator; the rest run on a Debug
build via `client/scripts/launch-client.ts` from Terminal (stderr readable)
with `SECURE_TEST_SIMULATE_LOCKDOWN=1`. Staff rows sign in with a
`psd401.net` account; the teacher side (practice sitting, Close, Monitor)
can be driven from Chrome on the origin. Run the v1.3.4 sitting first
(roadmap §Progress 2026-09-22) — this build is released only after both.

| Check | Expect | Result |
|---|---|---|
| **Version.** About Secure Test | Reads 1.3.5 and the build commit | ✅ 2026-09-22 — "Version 1.3.5 (5b5bf41e0f82)" |
| **Close while locked, slowest Mac available (real AAC, D-1).** Join, answer one question, teacher presses Close session | The "Your teacher ended the test session." sheet; stderr shows `DID END` and never `lockdown did not confirm within 20s`; if the end took over 10 s, `still waiting for DID END after 10s (grace 20s)` precedes `DID END`; the app does NOT exit 70 | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: the "Your teacher ended the test session." sheet appeared (James); teacher Close → `peek: sitting reported closed by the server` → `lockdown ending: sitting_closed` → `DID END`; no `still waiting` / `did not confirm` line (under 10 s); no exit 70 |
| **Every exit still ends a real session (real AAC, AAC exit-path rule).** Three joins: Cmd-E; the titlebar exit; Cmd-Q | Cmd-E and the titlebar return to Your tests with the session ended (`DID END`); Cmd-Q quits with exit 0; none waits more than 20 s | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: five Cmd-E / titlebar ends (`emergency end control pressed` → `DID END`, none reached the 10 s line — the log does not tell the two controls apart; James ran both) and Cmd-Q (`quit requested with lockdown active` → `DID END`, the app quit; exit code not captured — the launcher detaches the app) |
| **Time is up still ends at zero (real AAC).** `Time limit hand-run 2026-09-11` (3-minute limit), let it run out | "Time is up." sheet, `DID END`, back to Your tests; no unrecoverable line | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: after the EX-1 earlier change: `5 minutes left` → `1 minute left` → `time limit reached` → `time_expired` → `DID END`; no unrecoverable line. Run on an Extend-timed attempt rather than the 3-minute fixture (same path) |
| **Unrecoverable line carries its own time (D-2).** Not forceable — the simulator has no hanging-end mode; covered by `CrashReporterTests`. If any session this week ends in `lockdown_unrecoverable` (exit 70) | The drained `client_error_events` row's message carries `occurred_at` (the exit time, not the drain time) and `os_version` — read with `query-aurora.sh` | NOT EXERCISABLE unless it happens |
| **Cancelled sign-in keeps its words (D-3).** Sign in, press Cancel in the sheet | The card reads "Sign-in was cancelled." and keeps it after the refresh (it used to snap back to the bare "Sign in with your school Google account first.") | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown: "Sign-in was cancelled." still on the card after the refresh; stderr `signin_failed: cancelled`. Re-run on `19a4d8b` (sign-in log trim): unchanged |
| **Failed sign-in keeps its words (D-3).** Network off, press Sign in | "Could not sign in…" (or the presenter's failure line) stays on the card after the refresh | ✅ 2026-09-22 — 1.3.5 Debug (`5b26889`), Wi-Fi off, James at the keyboard: the sheet closed at once, "Could not sign in. Tell your teacher." appeared and stayed through the refresh; stderr `signin_failed` NSURLErrorDomain -1009 ("The Internet connection appears to be offline."). Reading: that line carried the full authorize URL (client id, single-use state / nonce / PKCE challenge) into `errors.log` and the drained `client_error_events` row — trimmed in `19a4d8b` (`signInFailureSummary`). Re-run on `19a4d8b` the same evening: same card behaviour; stderr + `signin_failed` now read `NSURLErrorDomain -1009: The Internet connection appears to be offline.` with no URL |
| **A superseded navigation no longer ends sign-in (D-3, -999).** Sign in through the full Google → ClassLink → MFA chain, first sign-in of the day if possible (SI-1's shape) | The sheet stays up through every redirect and completes; stderr has no `signin_failed` carrying `-999`; no silent return to the card | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown: six sign-ins through the full chain (prompt=login), staff and a demo student, every one minted; no `-999` anywhere in stderr |
| **Leaving a field after an autosave posts nothing more (D-4, AS-1).** Type in an essay, wait 5 s for the autosave, then click out without typing | One post only (stderr / server log); the Monitor's last activity does not move on the click-out. Type one more character and click out → one post | ✅ 2026-09-22 — Debug build from `5b5bf41` (1.3.5), simulated lockdown, origin rev 48, practice sitting on `Math entry + drawing tools hand-run 2026-09-22`, Claude driving the client (computer use) + Chrome: short_text — autosave + click-out = 1 post, one more character + click-out = 2; essay — autosave + click-out, then "." + click-out = 2 posts |
| **Practice row label (practice slice 3).** Teacher opens Practice on my Mac; sign in to the client as that teacher | Your tests lists the row labelled "Practice — only you"; joining starts the attempt (simulated lockdown here; real on the signed build) | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown: "K5T6YB · Practice — only you — <teacher>" |
| **Staff with nothing to practise.** Sign in as staff with no open practice sitting | The list reads "No practice tests right now. Start one from your assessment's Test sessions tab." — not the student `not_on_roster` copy | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown: "No practice tests right now. Start one from your assessment's Test sessions tab." |
| **Staff wrong code (follow-up 5cf4639).** Signed in as staff, type a class sitting's code, then a closed code | Both read "That code is not open for you. A practice test opens only for the teacher who started it." | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown: an open class sitting's code and a closed code both read "That code is not open for you. A practice test opens only for the teacher who started it." (server 404 `session_unavailable`) |
| **Student wrong code unchanged.** Signed in as a demo student, type a closed code | "That code is not open for you right now. Check it with your teacher." | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown, demo student: a closed code read "That code is not open for you right now. Check it with your teacher." |
| **Practice joined by code.** Staff, type their own open practice sitting's code | Joins the practice attempt (the redeem route admits a practice principal) | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown: typing the practice code joined the attempt (13 items, gate opened) |
| **Practice refusal from the list.** Not reachable by hand — the list shows only the teacher's own practice sittings; covered by `MySittingsTests` (`not_in_sitting` with `isPractice`) | — | NOT EXERCISABLE |
| **Security slice 1 end rows, re-run on 1.3.5.** The "Content only while locked" rows for Cmd-E, the Close sheet and rejoin | As recorded in that section | ✅ 2026-09-22 — 1.3.5 Debug, simulated lockdown — see "Content only while locked": every simulated row run; F-A found + fixed, F-B accepted |

## v1.3.5 — EX-1 client, keyboard reach, ME-3 (2026-09-23)

Findings from the 2026-09-23 district-Mac sitting (`docs/roadmap-2026-09.md`
§Progress 2026-09-23), built the same afternoon: `ab7df2e` (EX-1 client —
the poll's deadline restarts the countdown), `db26100` (keyboard reach —
HS-1 / ME-1), `dc223c2` (ME-3 — KaTeX's TeX annotation stripped). The
server half of EX-1 (`542842930822b6d2`) is live on the origin (rev 49). Run on the
v1.3.5 build in a REAL session on a fleet Mac with **Keyboard navigation
OFF** (System Settings › Keyboard — the fleet default). VoiceOver rows:
turn VoiceOver on and dismiss its welcome BEFORE joining.

| Check | Expect | Result |
|---|---|---|
| **EX-1 later.** Timed attempt in progress; the teacher presses Extend time on the Monitor row and picks a LATER time | Within ~5 s: the notice "Your teacher changed your time. The test now ends at <time>." and the countdown jumps to the new deadline; stderr `time limit: deadline changed by the teacher — Ns left` | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: `deadline changed by the teacher — 903s left` within one poll; notice + countdown jumped |
| **EX-1 earlier.** Same, a time a few minutes from now (under 5 min) | The countdown drops; the 5-minute notice (and the 1-minute one when due) follows the change notice; at zero the session ends with "Time is up." | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: `— 83s left`, then the 5- and 1-minute notices, then "Time is up." at zero |
| **EX-1 untimed → timed.** An untimed test in progress; the teacher extends it to a time 10 min from now | A "Time left" strip appears at the top of the page where a timed test shows it, counting to the new time, plus the change notice | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: untimed attempt (no `time limit:` line at join) → Extend → `— 494s left`; the strip appeared with the notice |
| **EX-1 hidden timer.** Hide the timer (×), then the teacher extends | The strip stays hidden; the change notice still shows | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: `banner hidden by the student` → `— 608s left`; strip stayed hidden, notice shown |
| **EX-1 no churn.** Timed test, no teacher action, sit for 1 minute | No change notice, no `deadline changed` line (poll jitter is not a change) | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: a minute with no teacher action: no notice, no `deadline changed` line |
| **Keyboard reach — choices.** Single-choice question: click the stem area, press Tab | Focus lands on ONE choice (the selected one, else the first) with a visible ring; ↓ / → select the next choice and ↑ / ← the previous, wrapping; each move saves (the teacher side shows the new answer); Tab leaves the group | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: one stop, arrows select and wrap, 13 saves logged for 13 moves |
| **Keyboard reach — multi, order, match.** Multi-select, order (Move buttons), match | Tab reaches every checkbox, every Move button and every dropdown, each with a visible ring (the dropdowns had none before) | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: every checkbox, Move button and dropdown reached with a ring |
| **Keyboard reach — hotspot (HS-1).** Tab through a hotspot question | Each region is its own Tab stop with the thick ring; Space toggles it | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: each region its own stop, Space toggles |
| **Keyboard reach — Math keys (ME-1).** Short-text `$` item: Tab from the field, Tab again, then Shift-Tab twice | Field → the "Math keys" toggle → Fraction; Shift-Tab: Fraction → toggle → field | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: field → toggle → Fraction and back |
| **Keyboard reach — page controls.** Paged test: keep tabbing past the last question control | Previous / Next, the page-strip buttons, Clear answer, and on the review page Finish, each reachable with a ring | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: Previous / Next, strip, Clear answer, Finish reached |
| **Keyboard reach — added later.** After a page turn, after the time strip appears (EX-1 untimed row), and in the picture overlay | The new controls (the strip's ×, the overlay's close) are reachable by Tab — the MutationObserver path, not testable headlessly | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: after a page turn, the strip's × (closed from the keyboard) and the overlay close |
| **Keyboard reach — roving groups unchanged.** Drawing toolbar and math keypad | Still ONE Tab stop each, arrows move within | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: drawing toolbar and keypad still one stop each |
| **ME-3 preview.** VoiceOver on; type `\frac{1}{2}` in a short-text field | The preview is announced as a fraction ("1 over 2" / "one half"), never the literal `\frac{1}{2}`. If it goes silent, record that — the fallback is a visually hidden spoken-text span | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: VoiceOver on before joining; the VO cursor (Control-Option-Right from the field) lands on the preview and reads the fraction correctly. The field itself is spelled letter by letter (it holds the literal text) and typing echo speaks each key — both expected. The preview is not a Tab stop and not mouse-selectable (the page disables selection outside inputs) — by design |
| **ME-3 stem.** VoiceOver on a stem carrying `$\frac{1}{4}$` | Read as math, not LaTeX | ✅ 2026-09-24 — Release 1.3.5 (26f482406fd8) from `~/Applications`, real AAC session, Keyboard navigation OFF: VO cursor on the `$\frac{1}{4}$` stem reads it as math |

Reading **EX-2** (2026-09-24, proposal only): joining an attempt whose deadline had
already passed (`time limit: -81226s left`) still called `begin()`; the end was
deferred until `DID BEGIN` (finding 8.3's path), `page load gate: opened` logged
between the deferred `end()` and `DID END`, then the app returned home. No content
outside a lock, and the server refuses writes — but the client could refuse before
`begin()` when the bundle's deadline is already past (v1.3.6 candidate).
**BUILT 2026-10-05** (unreleased; rows in "EX-2 — refuse an expired attempt
before begin() (2026-10-05)" below): the client refuses before `begin()` when
the bundle's deadline is past by more than the server's 30 s grace, and treats
the delivery route's 409 `time_expired` the same way.

## v1.3.5 — No time limit mid-test (2026-09-24)

The teacher's "No time limit" (`3daef55`, migration 0043) makes the peek poll
drop the deadline pair — which the client already reads as "no news" — so
the server now says `time_limit_removed: true` explicitly and the client
stops the countdown, takes the strip off the page and shows a notice
(`PeekResponder.onTimeLimitRemoved` → `AppDelegate.timeLimitRemovedByPoll`
→ `window.__timeLimit.remove()`). Needs the design-tool deploy carrying the
`time_limit_removed` poll field AND a v1.3.5 build from this change. The
unit tests cover the decode, the responder's choice and the page's
remove-then-rebuild; these rows cover the app wiring. Simulated lockdown is
enough unless a row says otherwise — nothing here depends on AAC.

| Check | Expect | Result |
|---|---|---|
| **Removed for one student.** Timed attempt in progress with a few minutes left; on the Monitor tick that student, Adjust time for selected → No time limit | Within ~5 s: the "Time left" strip leaves the page, the notice "Your teacher removed the time limit." shows (and takes itself down after 8 s); stderr `time limit: removed by the teacher` ONCE (later polls log nothing); the session is NOT ended when the old deadline passes — keep working past it and save an answer | ✅ 2026-09-24 (Debug build of `89f989c`, simulated lockdown, windowed, local dev; Claude drove the client + the Monitor in Chrome) — a 3-minute override, then Monitor tick → Adjust time for selected → No time limit: the strip left the page and "Your teacher removed the time limit." showed within the poll interval; stderr `time limit: removed by the teacher` once; the old deadline (+30 s grace) passed with the session up and an answer saved at 16:10:05, after it. Reading: computer-use mouse clicks did not select a radio in the web view (keyboard Tab + Space did) — a tooling artefact, not the app |
| **Removed for the whole session.** Two students in one timed sitting; Adjust time from the header → No time limit | Both clients drop the strip and show the notice; neither ends at the old zero. A third student joining afterwards gets no strip at all | ✅ 2026-09-24 — one client on screen (a second instance of the same bundle can't run beside it), the second student through the API: header Adjust time → No time limit dropped the on-screen strip ~1 s after the press with the notice; the second student's peek poll read `time_limit_removed: true`; a third student joining afterwards inherited the removal and got a bundle with no `time_limit_ends_at`. "Neither ends at the old zero" rests on row 1 (the old deadline here was 20 min out) |
| **Set again after removal.** Continue from the first row: Adjust time for that student → a time 10 min from now | The strip comes back at the top of the page counting to the new time, with the change notice "Your teacher changed your time…"; stderr `deadline changed by the teacher — Ns left`; the 5- and 1-minute notices and "Time is up." follow as usual | ✅ 2026-09-24 — continuing from row 1 with a 3-minute deadline (not 10, to reach zero quickly): the strip came back at the top ("Time left 2:58"), stderr `deadline changed by the teacher — 179s left`, then the 1-minute notice and "Time is up." at the new deadline (`lockdown DID END`, sheet "Time is up. Your answers are saved."). Reading: with under 5 minutes left the "5 minutes left" notice replaced the change notice in the same second; the change notice itself ("Your teacher changed your time. The test now ends at 4:25 PM.") was seen on the row-4 run with 10 minutes |
| **Hidden timer.** Timed attempt; hide the timer (×); then the teacher removes the limit | The strip stays gone; the removal notice still shows; the session does not end at the old zero. If the teacher then sets a deadline again, the strip stays hidden (the choice carries over) and only the notices show | ✅ in part 2026-09-24 — strip visible (10-min deadline), hidden with ×, then the limit removed: the strip stayed gone, the removal notice showed, stderr `banner hidden by the student` then `removed by the teacher`. NOT RUN: the "set a deadline again, strip stays hidden" half |
| **Real session, end at old zero.** One REAL AAC session on a fleet Mac: remove the limit with under a minute left and let the old deadline pass | No "Time is up.", no `DID END`; the session stays locked until hand-in or Cmd-E — the one row where the lock itself matters | ✅ 2026-09-24 (James at the client, teacher side from a second machine on the origin at `89f989c`; Release build of `d5db328` from `~/Applications`, REAL `AEAssessmentSession`) — resumed with 169 s left; the teacher removed the limit with under a minute left; stderr `time limit: removed by the teacher` inside the locked session; the session stayed locked past the old deadline + 30 s grace (James) with no `time limit reached` / `time_expired`, and ended only by End secure session. Reading: a first attempt at this row launched without `SECURE_TEST_SERVER` and landed on local dev (the launcher's localhost fallback) — check the Your tests list before joining |


## MIN-1 — no minimize during a test (2026-10-01)

Pilot report: a student clicked the yellow minimize button during a preview
sitting and was left on a grey screen until the Mac was restarted. Under a
real AAC session the Dock is suppressed, so a minimized window has no way
back. Fix: the main window is built without `.miniaturizable`, and a
`NSWindow.didMiniaturizeNotification` observer deminiaturizes it as a
backstop (stderr `window minimized — restoring (MIN-1)`). Rows 1–2 can run
under simulated lockdown; rows 3–4 need a REAL AAC session.

| Check | Expect | Result |
|---|---|---|
| **Button disabled, entry screen.** Launch; leave full screen (green button); look at the traffic lights | Yellow button greyed out; clicking it does nothing |  ✅ 2026-10-01 (Debug build, simulated lockdown, windowed) — yellow button greyed out; clicking it did nothing |
| **Title-bar double-click.** System Settings → Desktop & Dock → "Double-click a window's title bar to" = Minimize; double-click the title bar on the entry screen and on an assessment page | Window stays (or comes straight back); if it flickered, stderr shows `window minimized — restoring (MIN-1)` |  ✅ 2026-10-01 (same run; title-bar double-click set to Minimize) — no minimize on the entry screen or the test page (sitting SKRKS9); stderr has NO `window minimized — restoring (MIN-1)` line, so the backstop was never needed |
| **Real session, minimize attempt.** REAL session on a fleet Mac, attempt open; leave full screen; click the yellow button, then double-click the title bar | Nothing happens; the test stays on screen; no grey screen |  ✅ 2026-10-01 (Release build of `1603ec6` from Finder, REAL AAC session, sitting SKRKS9) — left full screen, clicked the yellow button, double-clicked the title bar: nothing happened, the test stayed on screen (James). James's own Mac, not a fleet Mac |
| **Workaround on the OLD build (≤ 1.3.5).** REAL session on v1.3.5; leave full screen; minimize; then press Cmd-Q (then, on a second run, Cmd-E) | Confirms what to tell teachers until 1.4.0 reaches the fleet: Cmd-Q / Cmd-E ends the session and returns the Mac without a restart; rejoin resumes with answers saved. If neither works, the advice is "don't minimize" only |  ⏭ SKIPPED 2026-10-01 (James) — risk of a forced restart; the advice for v1.3.5 stays "don't minimize" until 1.4.0 reaches the fleet |


## Dictation under the Jamf configuration (2026-10-01)

Re-test of the 2026-08-27 "Dictation key" row (❌ — text landed inside a real
session; `allowsDictation` is iOS-only, so the app has no knob). The
mitigation was IT's dictation declaration (DDM, macOS 26.4+). These rows
measure what the Mac's CURRENT Jamf configuration actually does. Without
sudo the installed declarations can't be listed from a shell; a read-only
check on 2026-10-01 found no dictation key in any Managed Preferences
domain (`com.apple.applicationaccess` carries only Apple Intelligence /
Private Relay / Safari / screen-capture keys), which proves nothing about a
DDM declaration — those don't land there. Record WHICH Mac (staff or
student fleet) and its macOS version on every row: IT may scope the
declaration to the student fleet only. All session rows need a REAL AAC
session (Release build, Finder launch) — simulated lockdown proves nothing
here. A real session breaks DNS for every other process on the Mac
(finding 10.7), so the teacher side runs from another machine or before /
after the session.

| Check | Expect | Result |
|---|---|---|
| **Declaration visible.** System Settings → General → Device Management → the Jamf profile(s); look for a Restrictions / dictation item | Note what is listed (names only). A dictation item present = the declaration reached this Mac | Not checked 2026-10-01 — the baseline row below answered the question for this Mac |
| **Baseline outside the app.** Notes; press the dictation key (or Edit → Start Dictation); speak a sentence | Fleet-wide block: no mic / menu item disabled. If text lands, the declaration is absent or not system-wide | ❌ (no block) 2026-10-01 — James's staff Mac, macOS 26.7.1, v1.3.5 Release from `~/Applications`, Jamf-enrolled with the Secure Test managed prefs: dictated text landed in the client's own Enter-a-code field on Your tests, UNLOCKED. No dictation block reaches this Mac. James (2026-10-01): IT planned the dictation declaration for Secure Test but it looks never to have been deployed — so the fleet has no dictation block either, and the in-session rows below are AAC alone |
| **Real session, short text.** Join a sitting with a short-text and an essay item; once locked, focus the short-text field; press the dictation key; speak | PASS = no mic UI, no text. FAIL = the mic engages and text lands (the 2026-08-27 result). Note whether the mic UI appears without text — the 2026-08-28 "inconsistent" reading | ✅ in part 2026-10-01 — same Mac, REAL AAC session (sitting `RMZZ2A` on `Client rows hand-run 2026-09-08 (copy) (copy)`, demo student): the dictation menu appeared, dictation never started, no text landed. With the Jamf block absent (baseline row), this is AAC on 26.7.1 stopping it — unlike 26.6.2 on 2026-08-27, where text landed. ONE run, and one of the 2026-08-28 runs looked identical before the 2026-08-27 failure was reproduced; not a close of the gap until repeated and seen on a student Mac |
| **Real session, essay.** Same session; focus the essay; dictation key; speak; then try Edit → Start Dictation if the menu bar is reachable | As above; record the menu path separately | ✅ in part 2026-10-01 — same session: menu appeared, dictation never started, no text. Edit → Start Dictation is NOT reachable: the Edit menu is unavailable once AAC lockdown begins, so the dictation key is the only path |
| **Answer saved.** If any dictated text landed: leave the field (autosave), hand in, read the answer on the per-student results page | Records whether dictated text reaches the server — the construct-hole severity | N/A 2026-10-01 — nothing landed; the results page reads "Not handed in — 0 of 10 answered" for the attempt |
| **After the session.** Back in Notes after `DID END` | Same result as the baseline row (the session leaves no lasting dictation state) | |
| **Exempted student (if IT has one).** A Mac or student scoped OUT of the declaration (a speech-to-text accommodation); real session; dictation key in the essay | Text lands — the accommodation path works. Not exercisable until IT names an exempted device | |


## Text-to-speech — test content (slice 1, 2026-10-01)

`docs/speech-tools-design.md` slice 1 (D-1 `AVSpeechSynthesizer`, D-4 the
LaTeX-to-words mapper, D-5 `tts_for_ela_reading` = stimulus read-aloud, D-6
English only). A Speak control above each block the student's value covers;
Speak / Pause / Resume / Stop per block, one page-wide speed (Slow / Normal /
Fast, applied from the NEXT Speak), the spoken word highlighted. Unit tests
cover the value mapping, the math mapper, the word-range mapping and the
page's controls in JavaScriptCore; nothing below has been run. Set the value
on the student's Accommodations row (or the assessment's per-student
override) and check the client's stderr for `tts: items=… stimuli=…` after
the bundle loads. Fixture: a paged assessment with a `$`-math stem (start the
math with a letter — M-1), a stem with a prose dollar (`$57,600`), a stem with
a picture, an inline set with an introduction and two sources, a multiple
choice (one choice with math), an order, a match, a table with header labels,
and an essay. Rows 1–13 run under simulated lockdown; the last row needs a
REAL AAC session.

| Check | Expect | Result |
|---|---|---|
| **Items.** `tts_test_content` = Items; join | A Speak button above every question stem; none on the passage or the sources; "Reading speed: Slow Normal Fast" under the heading, Normal pressed | |
| **Items read the options.** Speak each question: multiple choice, order, match, table, essay | MC: the stem, then "Choice 1, … Choice 2, …" in order (math in a choice read through the mapper). Order: "Items to put in order:" then the entries as they sit on screen — move one and Speak again, the new order is read. Match: the left prompts, then "Options:" and each option once, no "Choose…". Table: the column and row header text, never a typed cell. Essay: the stem only. Nothing says "selected" and no chosen / typed answer is read; the whole question is outlined while it is read |  ✅ in part 2026-10-01 (Debug build, simulated lockdown, Terminal launch; fixture `Speech tools hand-run 2026-10-01`, sitting 9NMVAV, demo student with Stimuli+Items / responses On / STT On) — the MC question read its stem with `x^2` as words, then "Choice 1, 6 … Choice 3, 3 over 2 …" (James: sounded as expected). Order / match / table not on this fixture |
| **Stimuli.** = Stimuli; rejoin | Speak above the passage introduction and inside each source panel (the second appears when its tab is opened); none on the stems | |
| **Both.** = Stimuli+Items, then a hand-typed On | Speak on stems AND passage / sources, both times |  ✅ in part 2026-10-01 (Debug build, simulated lockdown, Terminal launch; fixture `Speech tools hand-run 2026-10-01`, sitting 9NMVAV, demo student with Stimuli+Items / responses On / STT On) — Speak on the stems and on each source; the hand-typed On half not run |
| **Off.** = None (Default) (or the row removed) | No Speak button and no speed control anywhere; stderr `tts: items=false stimuli=false` | |
| **ELA reading.** `tts_test_content` off, `tts_for_ela_reading` = On | Speak on the passage and the sources only | |
| **Play / pause / stop.** Speak a long stem; Pause; Resume; Stop | Audible en-US voice; the button reads Pause → Resume → Pause; Stop appears only while reading; after Stop the voice stops at once, the button reads Speak and has the keyboard focus |  ✅ 2026-10-01 (Debug build, simulated lockdown, Terminal launch; fixture `Speech tools hand-run 2026-10-01`, sitting 9NMVAV, demo student with Stimuli+Items / responses On / STT On) — audible, Pause / Resume / Stop as expected (stderr `tts: speak` / `tts: stopped (stop pressed)`) |
| **One at a time.** Speak one stem, then Speak a source mid-sentence | The first voice stops at once and the second starts; only one block outlined | |
| **Speed.** Slow, Speak; Fast, Speak the same stem | Audibly slower, then faster; a change mid-sentence applies from the next Speak |  ✅ 2026-10-01 (Debug build, simulated lockdown, Terminal launch; fixture `Speech tools hand-run 2026-10-01`, sitting 9NMVAV, demo student with Stimuli+Items / responses On / STT On) — Slow and Fast audibly different (stderr `speak slow` / `speak fast`) |
| **Word highlight.** Speak a stem with bold text, a multiple-choice question and a source | Each word is filled with the accent colour as it is spoken, in step with the voice, through the bold word and on into each choice's text (the "Choice 1," words themselves are not highlighted; match options inside the drop-down are not highlighted); the block being read carries an accent outline; both clear when it ends |  ✅ after `c7848ad` 2026-10-01 (Debug build, simulated lockdown, Terminal launch; fixture `Speech tools hand-run 2026-10-01`, sitting 9NMVAV, demo student with Stimuli+Items / responses On / STT On) — first run: NO text word highlighted, only formulas (WebKit paints no ::highlight under user-select: none); after fix 1 the words painted but earlier words / choices stayed painted until the end (WebKit missed the repaint); after fix 2 (forced repaint per word) only the current word or choice is highlighted — James confirmed |
| **Keyboard only.** No mouse: Tab to the speed buttons and a Speak button; Space / Return to Speak, Pause, Resume; Tab to Stop and press it | Every control is reached with macOS Keyboard navigation OFF and shows a focus ring; focus returns to Speak after Stop | |
| **Contrast + zoom.** `color_contrast` = Yellow on Blue and `zoom` = 2.5X (one sitting); then Reverse Contrast | Buttons, the pressed speed, the outline and the word highlight are legible in each set; nothing clipped or overlapping at 2.5X |  ✅ 2026-10-01 (Debug build, simulated lockdown; fixture `Speech tools hand-run 2026-10-01 (fresh)`, sitting SKRKS9; demo student granted Yellow on Blue + 2.5X, then Reverse Contrast + 2.5X) — buttons, the pressed speed button, focus rings, block outline and word highlight (text and the fraction) readable under both sets (James) |
| **Math read aloud.** Speak the `$`-math stem (e.g. `x^2 + \frac{1}{2}`), a prose-dollar stem, and a stem with math outside the subset (e.g. `\int_0^1 x\,dx`) | "x squared plus 1 over 2" with the formula outlined while it is spoken; "$57,600" read as money; the unsupported formula read as "math expression" and the words around it read normally |  ✅ in part 2026-10-01 (Debug build, simulated lockdown, Terminal launch; fixture `Speech tools hand-run 2026-10-01`, sitting 9NMVAV, demo student with Stimuli+Items / responses On / STT On) — `x^2` in the stem and `\frac{3}{2}` as a choice read as words; the out-of-subset fallback and a prose-dollar stem not exercised |
| **Stops.** Speak, then: turn the page (Next / strip); Speak, switch source tab; Speak, Finish and hand in | The voice stops on the page turn, on the tab change and on Finish; stderr `tts: stopped (…)` each time | |
| **Real session.** REAL AAC session (Release build, Finder launch), Stimuli+Items. Speak a stem and a source, pause / resume once; then Speak and let each end path happen in turn: time limit reaches zero, teacher Closes the session, Cmd-E, Cmd-Q | Audible inside the locked session with the highlight moving; the voice stops at once on every end path (stderr `tts: stopped (session ending)` / `(attempt screen torn down)` / `(quit)`), never continuing over the "Time is up." / session-ended sheet |  ✅ 2026-10-01 (Release build of `1603ec6` from Finder, REAL AAC sessions; fixture `Speech tools hand-run 2026-10-01 (fresh)`, sitting SKRKS9, demo student) — read-aloud on stems and sources, pause / resume, highlighting as on the Debug build (James: "rest went fine") |


## Text-to-speech — student responses (slice 2, 2026-10-01)

`docs/speech-tools-design.md` slice 2: `tts_student_responses` = On puts a
"Read my answer" control (the slice-1 Speak / Pause-Resume / Stop bar) under
every field the student types into — short text, essay, the E12 outline
writing area, and one per table. It reads the field's value at the moment of
the press; keypad LaTeX goes through the math mapper; the FIELD is outlined
while it reads (since the follow-up, the spoken word is highlighted in a mirror over the field — row "Answer word highlight"); typing in that field stops
it. Unit tests cover the gating, what is read and the stops in
JavaScriptCore; nothing below has been run. Fixture: a short text with a `$`
stem (keypad open), an essay, a table with row and column labels, an E12 set
with an inline outline, and a multiple choice. Stderr after the bundle loads
reads `tts: items=… stimuli=… responses=true`. Rows 1–10 run under simulated
lockdown; the last needs a REAL AAC session.

| Check | Expect | Result |
|---|---|---|
| **Responses only.** `tts_student_responses` = On, `tts_test_content` off | "Read my answer" under the short text, the essay, the outline and the table; no Speak on any stem, passage or source; the speed control shows | |
| **Off.** `tts_student_responses` = Off (and content TTS off) | No Read my answer, no speed control; stderr `responses=false` | |
| **With content TTS.** `tts_test_content` = Stimuli+Items as well | Speak on stems / passage / sources AND Read my answer on the fields; one reading at a time across both |  ✅ 2026-10-01 (Debug build, simulated lockdown, Terminal launch; fixture `Speech tools hand-run 2026-10-01`, sitting 9NMVAV, demo student with Stimuli+Items / responses On / STT On) — Speak on stems / sources and Read my answer on the fields together |
| **Current value.** Type an answer in the short text; click Read my answer; change it; click again | Reads exactly what is in the field each time, never an older copy |  ✅ in part 2026-10-01 (Debug build, simulated lockdown, Terminal launch; fixture `Speech tools hand-run 2026-10-01`, sitting 9NMVAV, demo student with Stimuli+Items / responses On / STT On) and 2026-10-01 (Debug build from Finder, REAL AAC session, both permissions reset first; same fixture and sitting) — Read my answer read the typed answers. Reading: the answer text is not word-highlighted, only the field is outlined (by design; follow-up recorded in docs/speech-tools-design.md) |
| **Empty.** Read my answer on an untouched essay | "No answer yet." | |
| **Math answer.** In the short text use the keypad: Fraction (1 over 2) then type ` + x^2`; Read my answer. Then type `It costs $5`; read again | "1 over 2 plus x squared"; then "It costs 5 dollars" (money, not math). An expression the mapper cannot read says "math expression" | |
| **Table.** Fill two cells (one row 1, one row 2), leave the rest empty; Read my answer under the table | "Row <row label>, <column label>: <value>." for the two filled cells only, in reading order | |
| **Field untouched.** Type in the essay, then click (pointer) Read my answer while the caret is in the box; after it ends, keep typing | The caret stays in the box where it was; no extra "Saved" / post at the press; typing continues normally and autosaves as before; the box is outlined while read and the outline clears at the end | |
| **Typing stops it.** Read my answer on the essay; type a letter into the essay mid-sentence. Then read the essay and type into the short text | The voice stops at the first keystroke in the field being read; typing in a DIFFERENT field does not stop it | |
| **Keyboard + contrast.** Keyboard navigation OFF, `color_contrast` = Yellow on Black, `zoom` = 2.5X: Tab from the field to Read my answer, Space, Tab to Stop, Space | Every control reachable and ringed; the field outline is visible in the contrast set; nothing clipped at 2.5X |  ✅ in part 2026-10-01 (Debug build, simulated lockdown; fixture `Speech tools hand-run 2026-10-01 (fresh)`, sitting SKRKS9; demo student granted Yellow on Blue + 2.5X, then Reverse Contrast + 2.5X) — Tab from the essay to Read my answer and Speak my answer, visible rings, Space starts them, outline + highlight readable; run with Yellow on Blue (not Yellow on Black) and macOS Keyboard navigation as set on this Mac |
| **Stops.** Read an answer, then: turn the page; Finish and hand in | The voice stops each time | |
| **Answer word highlight** (follow-up, 2026-10-01). Read my answer on: a short text ("forty two"), an essay of two sentences, an essay long enough to scroll (start reading with the box scrolled to the top), a keypad formula answer (`\frac{1}{2}`), a table with two filled cells; then repeat one under `color_contrast` = Yellow on Blue at `zoom` = 1.5X | Each spoken word is filled with the accent colour exactly over the word in the field (no doubled or offset letters), one word at a time with nothing left behind; in the long essay the box scrolls itself so the spoken word stays in view; the formula answer is highlighted whole; in the table the highlight moves from cell to cell with the voice and the labels ("Row …") are not highlighted; the field keeps its outline; nothing changes in the field and no "Saved" happens because of reading; the highlight is gone when reading ends, on Stop, and on the first keystroke in the field; under the contrast set the highlight is the set's accent pair and still sits on the words at 1.5X. Also note: with a mouse attached (or "Always show scrollbars"), the long essay still wraps the highlight onto the right lines |  ✅ in part 2026-10-01 (Release build of `1603ec6` from Finder, REAL AAC sessions; fixture `Speech tools hand-run 2026-10-01 (fresh)`, sitting SKRKS9, demo student) — James: fine, including a long essay; checked earlier in Safari against the rendered page (short text + wrapped essay, highlight exactly over the word). contrast + zoom ✅ 2026-10-01 (Debug build, simulated lockdown; fixture `Speech tools hand-run 2026-10-01 (fresh)`, sitting SKRKS9; demo student granted Yellow on Blue + 2.5X, then Reverse Contrast + 2.5X): the highlight inside the answer readable under both sets |
| **Real session.** REAL AAC session (Release build, Finder launch), `tts_student_responses` = On: type an essay sentence and a keypad fraction; Read my answer on each; then let the time limit run out (or the teacher Close) mid-reading | Audible inside the locked session; the voice stops at once on the end path and does not continue over the sheet; on resume the typed answers are intact (reading changed nothing) |  ✅ 2026-10-01 (Release build of `1603ec6` from Finder, REAL AAC sessions; fixture `Speech tools hand-run 2026-10-01 (fresh)`, sitting SKRKS9, demo student) — Read my answer in the locked session |


## Speech-to-text (slice 3, 2026-10-01)

`docs/speech-tools-design.md` slice 3 (D-2 on-device `SpeechAnalyzer` /
`SpeechTranscriber`, D-3 prompt only for granted students before lockdown;
PoC-A RESULTS finding #16). For a student whose bundle grants
`speech_to_text`, the client asks for the microphone and speech recognition
and installs the transcriber's assets AFTER the bundle arrives and BEFORE the
secure session begins (stderr `stt: pre-flight mic=… recognition=…
transcriber=… assets=… → ready|unavailable`; capped at 20 s). Only `ready`
draws "Speak my answer" under short text, essay and the E12 outline (not
tables in v1); anything else shows "Speech-to-text isn't available on this
Mac — tell your teacher." and no control. A student not granted it never sees
a prompt. Unit tests cover the gating, the pre-flight outcome, the phrase
spacing, the auto-stop and the page in JavaScriptCore; nothing below has been
run. Microphone state between rows: `tccutil reset Microphone
net.psd401.securetest.client` and `tccutil reset SpeechRecognition
net.psd401.securetest.client` start a Mac fresh. Launch from Finder (`open`),
not Terminal — a Terminal launch charges the microphone request to Terminal
(finding #16). Fixture: a paged assessment with a short text, an essay, an
E12 set with an inline outline, a table, and a multiple-choice stem for the
TTS row.

| Check | Expect | Result |
|---|---|---|
| **Time limit counts from the bundle's arrival.** Timed fixture, granted student, first launch on a Mac (`tccutil reset` both): leave the first prompt open ~10 s before Allow | stderr `time limit: Ns left` is the full limit MINUS the preparation time (not the full limit); at the end the client's "Time is up." lands within a second or two of the server's deadline (the Monitor's row), and the last answer saves (30 s write grace intact) | ✅ 2026-10-01 (Release build of `1603ec6` from Finder, REAL AAC sessions; fixture `Speech tools hand-run 2026-10-01 (fresh)`, sitting SKRKS9, demo student) — fresh attempt, first prompt left ~10 s before Allow: the countdown read 54:42 when the lock began (55:00 minus the ~18 s preparation); pre-flight `ready` 23:28:07, lockdown_begin 23:28:11 |
| **Granted, first launch.** Reset both permissions; `speech_to_text` = On; join under simulated lockdown | After the bundle loads and BEFORE the session starts: the microphone prompt, then the speech-recognition prompt; Allow both; stderr `stt: pre-flight … → ready`; the test opens with "Speak my answer" under the short text, essay and outline, none under the table |  ✅ via the real-session row below 2026-10-01 (Debug build from Finder, REAL AAC session, both permissions reset first; same fixture and sitting) |
| **Already granted.** Rejoin the same attempt | No prompt; pre-flight `→ ready` in about a second (asset check only); the controls are there |  ✅ in part 2026-10-01 (Debug build, simulated lockdown, Terminal launch; fixture `Speech tools hand-run 2026-10-01`, sitting 9NMVAV, demo student with Stimuli+Items / responses On / STT On) — pre-flight `mic=authorized recognition=authorized transcriber=true assets=true → ready` (the permissions were credited to Terminal on this launch) |
| **Denied.** Reset; join; Don't Allow the microphone | The test still opens, no control anywhere, the notice "Speech-to-text isn't available on this Mac — tell your teacher." under the heading; stderr `mic=denied … → unavailable`. Later joins show the notice again until the permission is turned on in System Settings |  ✅ 2026-10-01 (Release build of `1603ec6` from Finder, REAL AAC sessions; fixture `Speech tools hand-run 2026-10-01 (fresh)`, sitting SKRKS9, demo student) — Don't Allow: test opened, notice shown, no Speak my answer (James); server: `speech_preflight {outcome: denied, step: microphone}` 23:38:01, lockdown_begin 23:38:05 |
| **Not granted.** `speech_to_text` = Off (or no row); permissions reset | No prompt at any point, no control, no notice; stderr has NO `stt: pre-flight` line — the begin sequence is unchanged | |
| **Prompt left open.** Reset; join; leave the microphone prompt unanswered for 20 s | The session begins anyway after ~20 s (`TIMED OUT → unavailable`), the notice shows, the test works; answering the prompt later does not start anything |  ✅ 2026-10-01 (Release build of `1603ec6` from Finder, REAL AAC sessions; fixture `Speech tools hand-run 2026-10-01 (fresh)`, sitting SKRKS9, demo student) — prompt untouched: the session began with the notice (James); server: `speech_preflight {outcome: timed_out}` 23:40:51, lockdown_begin 23:40:55 |
| **Asset download, fresh Mac.** On a Mac (or user) that has never used dictation / speech: granted student, first join | stderr `stt: transcriber assets downloading` before the session; `→ ready` if it finishes within the 20 s budget, otherwise `→ unavailable` with the notice (rejoin later: ready). Note the time it took |  ⏭ first fleet use (James, 2026-10-01) — no Mac here has never used speech; after v1.4.0 ships, watch `speech_preflight` outcomes with step `assets` in the usage query (`design-tool/infra/README.md` "Speech-to-text pre-flight outcomes") |
| **Dictate into short text.** Click in the short text, "Speak my answer", say a short phrase, then "Stop listening" | While speaking "Hearing: …" shows the words firming up; the final phrase lands at the caret with a capital at the start of the field; the math preview updates; the button and the field show the listening state (accent fill / outline) while on |  ✅ 2026-10-01 (Debug build, simulated lockdown, Terminal launch; fixture `Speech tools hand-run 2026-10-01`, sitting 9NMVAV, demo student with Stimuli+Items / responses On / STT On) (`stt: stopped (pressed), 67 chars inserted`) and 2026-10-01 (Debug build from Finder, REAL AAC session, both permissions reset first; same fixture and sitting) |
| **Dictate into essay and outline.** Type "The result was", dictate "higher than expected", then dictate a second sentence; repeat in the outline | "The result was higher than expected." with one space between (no double, no missing); the second sentence starts with a capital after the full stop; the word count updates; same in the outline |  ✅ in part 2026-10-01 (Debug build from Finder, REAL AAC session, both permissions reset first; same fixture and sitting) — dictated into the essay with the Hearing line; no outline item on this fixture |
| **Autosave after dictation.** Dictate into the essay, wait 6 s without touching anything; check the Monitor / per-student page | The dictated text is saved (as typed text would be) without leaving the field; also saved at once on Stop listening | |
| **One at a time.** Listening in the essay, press Speak my answer under the short text | The essay stops (button back to Speak my answer), the short text listens | |
| **TTS / STT exclusion.** `tts_test_content` = Items and `tts_student_responses` = On as well: Speak a question, then press Speak my answer; then while listening press Speak / Read my answer | Starting to listen stops the voice at once; starting to read stops the listening; never both |  ✅ 2026-10-01 (Debug build, simulated lockdown, Terminal launch; fixture `Speech tools hand-run 2026-10-01`, sitting 9NMVAV, demo student with Stimuli+Items / responses On / STT On) (`tts: stopped (listening started)`) and 2026-10-01 (Debug build from Finder, REAL AAC session, both permissions reset first; same fixture and sitting) — each stopped the other |
| **Auto-stop.** Start listening and say nothing for 10 s; then start and talk continuously for over a minute | Stops on its own after ~10 s of silence (stderr `stt: stopped (silence)`); stops at 60 s however much is said (`(max)`); whatever was finalized is in the field | |
| **Stops.** Listening, then in turn: type a key in the field; turn the page; Finish and hand in | Each stops the listening (stderr `stt: stopped (…)`), and what was dictated before is in the field / handed in | |
| **Keyboard.** Keyboard navigation OFF: Tab to Speak my answer, Space, speak, Space | Reached and ringed; dictated text goes where the caret was in the field | |
| **Real session, ready.** REAL AAC session (Release build from Finder, already granted from a row above): dictate a sentence into the essay and a phrase into the short text; hand in | Text lands inside the locked session with no prompt and no network; the handed-in answers on the per-student page carry the dictated text; stderr has the lengths only, never the words |  ✅ 2026-10-01 (Debug build from Finder, REAL AAC session, both permissions reset first; same fixture and sitting) — dictation worked in the essay and the short text while locked (lockdown_begin 23:03:12 → End secure session 23:04:07); 2 of 3 answered on the Monitor, answers from pass 1 preserved |
| **Real session, end paths.** REAL AAC session, listening in the essay, then in separate runs: the time limit reaches zero, the teacher Closes the session, Cmd-E, Cmd-Q | The microphone stops at once on each (the menu-bar microphone indicator goes away; stderr `stt: stopped (session ending)` / `(attempt screen torn down)` / `(quit)`); the dictated text up to that point is saved | |
| **Real session, first prompt never inside.** Reset both permissions; REAL AAC session for a granted student | Both prompts appear BEFORE the screen locks (finding #16's hang cannot happen); if they are dismissed, the session starts without speech-to-text and the notice shows |  ✅ 2026-10-01 (Debug build from Finder, REAL AAC session, both permissions reset first; same fixture and sitting) — both prompts appeared after pressing Resume and BEFORE the lock (James) |
| **Teacher sees a denied run (2026-10-01).** Reset both permissions; granted student joins with the Monitor open in a browser; Don't Allow the microphone | stderr has no `event speech_preflight … not delivered` line; within one Monitor poll the student's row carries "Speech-to-text unavailable on this Mac" (grey note, not a Needs-attention alert); after allowing the microphone in System Settings and rejoining, the note is gone. Not granted: no `speech_preflight` event at all |  ✅ 2026-10-01 (Release build of `1603ec6`, sitting SKRKS9) — after the denied and timed-out joins the Monitor row shows "Speech-to-text unavailable on this Mac" (checked in Chrome on the origin, rev 67) |
| **Timeline wording (2026-10-01).** After the row above (one denied join, one ready rejoin), open the student's per-student results page | The integrity timeline lists "Speech-to-text unavailable — microphone permission denied <time>" then "Speech-to-text ready <time>", each before that join's "Secure session started"; the print view's Integrity line does not mention speech-to-text |  ✅ 2026-10-01 (Release build of `1603ec6`, sitting SKRKS9) — the per-student timeline lists "Speech-to-text ready 4:28 PM", "Speech-to-text unavailable — microphone permission denied 4:38 PM", "Speech-to-text unavailable — timed out while preparing 4:40 PM" |

## Instant feedback page (IF slice 3, 2026-10-03)

`docs/instant-feedback-design.md` (D-2, D-3, D-6) is the record. The results
page appears after the student's OWN hand-in, only once the secure session
has ended (`DID END`), in the normal window, on the attempt's own web view;
Done (or Return / Escape) goes to Your tests. Nothing here is run. Fixture: a
Published assessment with a correct-able MC, a short text with a KaTeX key
(`\frac{1}{2}` shown as `$\frac{1}{2}$` in a choice or key), a multi-select or
table (partial credit), an essay (pending); set **Instant feedback** on the
Settings tab per row. Server needs rev 82 or later (`feedback` in the submit
response). stderr marks: `attempt … handed in — instant feedback received
(<level>)`, `instant feedback: showing the results page (<level>, N rows)`.

| Check | Expect | Result |
|---|---|---|
| **Score only.** Level `Score only`; hand in with one MC right, one wrong, the essay written (simulated lockdown) | After the session ends: "Your results", "You scored 1 of 2 on the questions scored right away." (numbers per the fixture), "Your teacher will score 1 more question."; no question list; Done → Your tests | ✅ 2026-10-03, Debug build from `0f34833`, simulated lockdown, local dev on the `_demo` DB (fictional student), Claude driving the app: "You scored 2 of 3 on the questions scored right away." + "Your teacher will score 1 more question.", no rows; Done returned to Your tests |
| **Right / wrong.** Level `Right / wrong` | The score and pending lines, then one row per question in order: "Question 1 — Right", "Question 2 — Not right", "Question 3 — Partly right (1 of 2)", "Question 4 — Scored by your teacher", each with "Your answer: …" ("(no answer)" for a skipped one); NO "Correct answer" anywhere | ✅ 2026-10-03 (Black on Rose run): score + pending lines, then "Question 1 — Not right / Your answer: Nucleus", "Question 2 — Right / Your answer: 6", "Question 3 — Not right / (no answer)", "Question 4 — Scored by your teacher"; no "Correct answer" and no note |
| **Correct answers, before release.** Level `Correct answers`, "after I release them", not released | Right / wrong rows plus the line "Your teacher will go over the correct answers."; no "Correct answer" line | ✅ 2026-10-03: right / wrong rows, "Your teacher will go over the correct answers.", no "Correct answer" anywhere; unanswered questions read "(no answer)" |
| **Correct answers, released / at hand-in.** Release answers (or choose "at hand-in"), new attempt | "Correct answer: …" under the missed and partly-right rows only — never under a right or a teacher-scored one; table keys one cell per line | ✅ 2026-10-03 (at hand-in): "Correct answer: 6" under the wrong short answer and the full pairing under the wrong match, none under the right MC or the essay; an incomplete match (2 of 3 pairs, 1 right) scored 0 → "Not right", so "Partly right" was not seen |
| **Feedback off / older server.** Level `Off` (or a server before rev 82) | Exactly the old behaviour: the "Handed in." notice and "Back to your tests", no results page | ✅ 2026-10-03, third Debug run (simulated lockdown, `_demo` DB): level Off → "Handed in. You can close the app." + Back to your tests, no results page, no `feedback_shown` (an older server not tried) |
| **Only after DID END — REAL AAC session.** Release build, real session, level `Right / wrong`; hand in | stderr order: `handed in — instant feedback received` → `lockdown ending: hand-in confirmed` → `DID END` / state idle → `instant feedback: showing the results page`; the results page is never on screen while the Mac is locked (the "Handed in." notice is, briefly); the hand-in itself is not delayed |❌ then ✅ 2026-10-05 — Release 1.5.0, real sessions against the origin. On `0700efd` the student pressed Back to your tests on the Handed in. screen before `DID END` and the page was dropped (fixed, "v1.5.0 smoke test fixes" below). On `1bb469a`: `handed in — instant feedback received` → `end() called` → `DID END` → `instant feedback: showing the results page`, with and without the early press |
| **Done and Return (Escape is not Done — IF-2).** On the results page, in separate runs: click Done; press Return; press Escape | Done and Return each go to Your tests, once (no double transition); Escape only leaves fullscreen (macOS) and otherwise does nothing; the titlebar "Back to your tests" also works | ◐ 2026-10-03: Return → Your tests ✅; Done (click) → Your tests ✅; **Escape did nothing** (Return right after worked, so the page had focus) — finding IF-2 |
| **Teacher hand-in shows nothing (D-6).** Student mid-test; teacher presses Hand in / Hand in everyone (then Close) | The student gets the session-ended sheet ("Your teacher ended the test session." / "Time is up."), never a results page | ✅ 2026-10-03: Close then Hand in everyone → the session-ended sheet ("Your teacher ended the test session. Your answers are saved."), no results page; no `feedback_shown` event for that attempt |
| **Time out shows nothing (D-6).** Timed fixture, let it reach zero | "Time is up." sheet, no results page | ✅ 2026-10-03: 60-second fixture ran out → "Time is up. Your answers are saved.", no results page, no `feedback_shown` |
| **Passed back shows nothing (D-3).** Teacher passes back a handed-in attempt; student resumes and hands in again | The old "Handed in." notice only, no results page | ✅ 2026-10-03: first hand-in showed the page; teacher pass back; the resumed attempt (answer restored) handed in again → "Handed in." only; one `feedback_shown` (the first) |
| **Cmd-Q / emergency end.** Mid-test, Cmd-E (or Cmd-Q) | Today's paths unchanged — no results page | ✅ 2026-10-03: Quit mid-test → "quit requested with lockdown active — ending the session first" → `DID END` → app exited, no results page; End secure session mid-test (earlier run) → the session-ended sheet only |
| **Contrast sets.** Student with each `color_contrast` set (at least black-on-white, a dark set, rose) | Page, rows, labels, the Done button and the result marks are legible on every set; the left rule of each row is green / amber / red / grey within the set | ◐ 2026-10-03: seven of the eight sets on the results page across the runs — Black on White, Reverse Contrast, Black on Rose, Medium Gray on Light Gray, White on Red, Yellow on Blue, Red on White (KaTeX run); Yellow on Black not shown on the results page (set but no hand-in landed on it) — every heading, line, row, mark and Done legible. (Reading, not this slice: the test page's essay box stays white under Reverse Contrast.) |
| **Zoom and font.** Student with the largest `zoom` and the optional font; also ⌘= / ⌘- from the Session menu | Text scales; rows wrap without horizontal scroll; Done stays reachable; the optional font is used | ◐ 2026-10-03: 3X + optional font (Atkinson) — text scales, rows wrap with no horizontal scroll, Done reachable at the bottom; ⌘= / ⌘- not tried |
| **VoiceOver order.** VoiceOver on BEFORE joining; on the results page read with VO-arrows | Heading "Your results", score line, pending line, note, "list, N items", then each row as "Question N — Right / Not right / …" followed by its answer lines; the ✓ / ✗ marks are not read; then Read aloud (if granted) and Done | SKIPPED 2026-10-03 (James: risk-based): plain semantic markup (h1, p, `role="list"`, marks `aria-hidden`, results as words) asserted by static tests; the ME-3 TeX-annotation strip is the shared math pass. Revisit if a beta student reports it |
| **Keyboard, Keyboard navigation OFF.** Tab from the page top | Tab reaches Read aloud (if granted) and Done, with a focus ring; Return on Done leaves; Return on Read aloud starts reading and does not leave | ◐ 2026-10-03 (`AppleKeyboardUIMode` = 0 on this Mac): one Tab from the page put a visible focus ring on Done (no Read aloud button — no TTS grant); Return on Done left. Read aloud's Tab stop not exercised |
| **Read aloud.** Student with `tts_test_content` (or `tts_student_responses`) On; press Read aloud, then Stop reading; read again and press Done mid-reading | Reads heading, score, pending, note and each row with a pause between, a formula as words; Stop reading stops; Done stops the voice and goes home. Without a TTS grant the button is absent. No word highlight on this page (by design) | ✅ 2026-10-03 (Debug, simulated lockdown, `_demo` student with `tts_test_content` = Stimuli+Items on a fixture allowing it): Read aloud beside Done; pressing it logged `tts: speak normal, 148 chars` (heading, score, one row) and the button read Stop reading; it reset to Read aloud when speech ended; Stop reading → `tts: stopped (stop pressed)`; Done mid-speech → `tts: stopped (attempt screen torn down)` and Your tests. Voice quality not judged (log only) |
| **KaTeX answers.** A key or answer with `$\frac{1}{2}$` and a multi-line answer (match / order / table) | The formula renders as math; a `$57,600` in prose stays a dollar amount; each line of a multi-line answer on its own line; nothing renders as markup (`<b>` typed into a short text shows as the literal text) | ✅ 2026-10-03 (Red on White): "Your answer: ⅓ / Correct answer: ½" rendered as fractions; "$57,600" / "$30,000" stayed dollar amounts; the order answer and key showed one numbered step per line |

Rows filled 2026-10-03 in two Debug runs (simulated lockdown, local dev on the `_demo` DB, fictional student, Claude driving the app; accommodations need the assessment's `allowed_accommodations`). Still open: the REAL AAC ordering row — deferred to the v1.5.0 smoke test on the signed build (James, 2026-10-03: the release waits for any other client work before Monday). Skipped by risk: VoiceOver (above) and Yellow on Black (colours are tokens only, enforced by a test; seven sets passed through the same variables).

Finding from the 2026-10-03 Debug run: **IF-2** — Escape does not close the
results page (Return and the Done button do). **Closed as not wanted (James,
2026-10-03):** macOS uses Escape to leave fullscreen, the client's default
state; the page no longer handles Escape at all. The page's key handler
or the window may never see Escape (AppKit's `cancelOperation:` / the exit
menu's key handling are candidates). Fix or drop Escape from the page's copy
and these rows. Also observed: stderr order on the simulated run was `handed in —
instant feedback received (answers)` → `lockdown ending: hand-in confirmed` →
`DID END` → `instant feedback: showing the results page (answers, 4 rows)`,
and each student hand-in wrote one `feedback_shown` event.

## EX-2 — refuse an expired attempt before begin() (2026-10-05)

Reading EX-2 above, after a real student hit "Time is up." eleven times in a
row resuming an attempt whose time had already run out. The controller checks
`DeliveryBundle.isPastDeadline(receivedAt:)` (deadline + `deadlineGrace` = 30 s,
the server's own grace) right after the bundle arrives — before the STT
pre-flight and before `onBundleLoaded`, which is what calls `begin()` — and a
delivery refused 409 `time_expired` (newer servers) takes the same path:
`AssessmentViewController.onTimeRanOutBeforeStart` →
`AppDelegate.timeRanOutBeforeStart(via:)` → one `time_expired` event (detail
`{ at: arrival, via: bundle | server }`) → `showEntry()` → the sheet "Your time
for this test has run out." / "Your answers are saved. Ask your teacher to
adjust your time if you need to keep working." A join refused `time_expired`
shows the same words in the status line. Core logic unit-tested
(`DeliveryBundleTests`, `APIClientTests`, `JoinErrorMessageTests`); the app
wiring is hand-run only. Set an override in the past with Adjust time on the
Monitor (or let a short limit run out, then rejoin).

| Check | Expected | Result |
|---|---|---|
| **Expired, older server.** Server that answers 200 for an expired attempt (any rev before the delivery-route change); attempt's deadline more than 30 s in the past; Resume from Your tests | stderr has `time limit: already past on arrival — not starting the secure session` and NO `lockdown begin`, `DID BEGIN` or `page load gate` line; the "Loading your test…" notice gives way to Your tests with the sheet "Your time for this test has run out." / "Your answers are saved. Ask your teacher to adjust your time if you need to keep working."; no test content ever drawn; OK leaves Your tests usable (another test joins normally); the teacher's timeline shows one `time_expired` | NOT EXERCISABLE — no pre-change server exists anywhere now (the origin carries the delivery 409); accepted on the unit tests, 2026-10-07 |
| **Expired, newer server.** Same attempt against a server whose delivery route answers 409 `time_expired` | stderr has `server refused the bundle (time_expired)`, no `BUNDLE FETCH FAILED`, no `lockdown begin` / `DID BEGIN`; the same sheet and the same landing; no "This test could not be opened." page | ✅ 2026-10-05 — Release 1.5.0 (`0700efd16321`) from the archive, real AAC session on James's Mac against the origin (rev 88), managed-preference config: stderr `server refused the bundle (time_expired)` → `already past on arrival (server)`, no `lockdown begin`, the sheet, Mac never locked; proves `X-SecureTest-Version` is sent (the origin answers the 409 only to clients that send it) |
| **Expired, join refused.** If a server ever refuses the join POST itself with `time_expired` | Status line on Your tests reads the same two sentences; nothing begins | NOT EXERCISABLE — no server refuses the join POST with `time_expired`; accepted on the unit tests, 2026-10-07 |
| **Within the grace.** Override set so the attempt is under 30 s past its deadline on arrival (or a limit that ends while the bundle loads) | The session begins as today; the countdown ends it at once with "Time is up." — the grace mirrors the server's, which still accepts the last saves | ✅ 2026-10-05 — Release 1.5.0 (`0700efd16321`) from the archive, real AAC session on James's Mac against the origin (rev 88), managed-preference config: resumed 20 s past the deadline → `begin()`, `time limit: -20s left`, the end deferred until DID BEGIN (finding 8.3) → `DID END`, the time-up sheet. The questions flashed for an instant between DID BEGIN and the end → finding **EX-3**, fixed in the next commit (re-run below) |
| **No time limit.** Untimed assessment, join / resume | Unaffected: `lockdown begin` → `DID BEGIN` → `page load gate: opened`, the test as before | ✅ 2026-10-05 — Release 1.5.0 (`0700efd16321`) from the archive, real AAC session on James's Mac against the origin (rev 88), managed-preference config: after Adjust time → No time limit, Resume began with no countdown (`lockdown begin` → `DID BEGIN` → `page load gate: opened`) |
| **Future deadline.** Timed assessment with time left | Unaffected: begins, countdown shows the remaining time | ✅ 2026-10-05 — Release 1.5.0 (`0700efd16321`) from the archive, real AAC session on James's Mac against the origin (rev 88), managed-preference config: `time limit: 1799s left`, `DID BEGIN`, gate opened; Cmd-E ended it cleanly |
| **Adjust time then rejoin.** After the sheet, the teacher moves the deadline into the future; student resumes | Begins normally with the new time left | ✅ 2026-10-05 — same run: after the sheet, No time limit, then Resume began normally |

### v1.5.0 smoke test fixes (2026-10-05)

Found running the rows above and the instant feedback ordering row on the
Release build:

- **Back to your tests drops instant feedback.** The ordering row FAILED:
  `handed in — instant feedback received (right_wrong)` → `end() called` →
  `back to your tests pressed (in-page)` → controller retired → `DID END`
  a few seconds later with no screen to show the results page on. Under
  simulated lockdown `DID END` is instant, so the window never existed.
  Fix: `BackToTests.decide` (Core) — while feedback is pending and the
  session is still up, the in-page press waits (`waiting for DID END`), and
  the results page shows at `DID END`.
- **EX-3 — questions flash on a resume inside the grace.** DID BEGIN with an
  end already owed (finding 8.3) opened the page gate before the owed end
  went out. Fix: `AssessmentLockdown.endIsOwedOnBegin`; the host holds the
  gate (`page load gate: held … (EX-3)`).

| Check | Expected | Result |
|---|---|---|
| **Feedback after an early press.** Real session, level Right / wrong; hand in and press "Back to your tests" on the Handed in. screen at once | stderr: `instant feedback received` → `end() called` → `… still ending — waiting for DID END` → `DID END` → `instant feedback: showing the results page`; the results page appears once the Mac unlocks; Done goes to Your tests | ✅ 2026-10-05 — Release 1.5.0 (`6cab230`), real AAC session against the origin (fixture A): `instant feedback received` → `end() called` → two presses logged `… still ending — waiting for DID END` → `DID END` → `showing the results page (right_wrong, 2 rows)`; Done → Your tests |
| **Feedback without a press.** Same, but wait | The results page appears after `DID END` (the IF ordering row above) | ✅ 2026-10-05 — Release 1.5.0 (`1bb469a`), real AAC session against the origin (fixture B after No time limit): `handed in — instant feedback received (right_wrong)` → `end() called` → `DID END` → `showing the results page (right_wrong, 2 rows)`; Done → Your tests |
| **EX-3.** Resume inside the 30 s grace after the deadline | `page load gate: held … (EX-3)`; no questions drawn at any point; the time-up sheet | ❌ 2026-10-05 — Release 1.5.0 (`6cab230`), real AAC session against the origin (fixture B, resumed 5 s past the deadline): no `held` line, `page load gate: opened`, the questions flashed. Cause: `onState` hops to the main actor in a Task, and `didBegin` issues the owed end() and clears `endDeferred` before the hop runs — the host read the flag too late. Fixed in the next commit (the flag is captured inside `onState`, before the hop); re-run below |
| **No feedback.** Level Off; hand in, press Back to your tests at once | Leaves at once as before (`leaving the attempt screen`) | ✅ 2026-10-05 — Release 1.5.0 (`6cab230`), real AAC session against the origin (fixture C): `handed in` → `end() called` → `leaving the attempt screen` at once |
| **EX-3 re-run.** Same, on the build with the flag captured before the hop | `page load gate: held … (EX-3)`; no questions drawn; the time-up sheet | ✅ 2026-10-05 — Release 1.5.0 (`1bb469a`), real AAC session against the origin (fixture B, resumed 16 s past the deadline): `end() requested while STARTING — deferred` → `DID BEGIN with an end deferred` → `page load gate: held … (EX-3); the test is not drawn` → `DID END` → `page load gate settled after the attempt screen went away — discarded`; no questions seen; the time-up sheet |

## U-12 + U-15 — one row per test; "Time ran out" (2026-10-05, v1.5.1)

Server half (one row per assessment, `time_ran_out`) is LIVE since rev 90
(2026-10-05) for every client version; the disabled Resume + note ships in
**v1.5.1** — run these rows on the v1.5.1 build before release.

| Check | Expected | Result |
|---|---|---|
| **One row per test.** Teacher opens two sittings of one assessment (all sections + one section) | Your tests lists the test once (on ANY client version once the server is deployed) | ✅ 2026-10-07 evening, v1.6.0 Debug build (`4fa4f41`), simulated lockdown, local `_demo`, fixture `U-15 hand-run 2026-10-07` (1-minute limit), a third demo student (Claude via computer use; teacher steps through the local API): two sittings (all sections + one section) → one row |
| **Resume lands on the attempt's sitting.** Start the test through the row, quit, teacher opens a third sitting, relaunch | One row, Resume; joins the same attempt with answers restored | ✅ 2026-10-07 evening, v1.6.0 Debug build (`4fa4f41`), simulated lockdown, local `_demo`, fixture `U-15 hand-run 2026-10-07` (1-minute limit), a third demo student (Claude via computer use; teacher steps through the local API): answered, quit, a third sitting opened, relaunch → one row, Resume on the attempt's own sitting, answer restored |
| **Time ran out.** Timed test, let the time run out, quit, relaunch and sign in again | Row shows "Time ran out — ask your teacher" beside a disabled Resume; VoiceOver reads "<title>: Time ran out — ask your teacher" | ✅ 2026-10-07 evening, v1.6.0 Debug build (`4fa4f41`), simulated lockdown, local `_demo`, fixture `U-15 hand-run 2026-10-07` (1-minute limit), a third demo student (Claude via computer use; teacher steps through the local API): "Time is up." sheet at zero; after the 30 s grace + relaunch the row reads "Time ran out — ask your teacher" beside a disabled Resume. VoiceOver half NOT RUN |
| **Cleared by the teacher.** From the row above, teacher Adjust time → a later time (or No time limit), student presses Refresh / relaunches | Row returns to an enabled Resume; joining works | ✅ 2026-10-07 evening, v1.6.0 Debug build (`4fa4f41`), simulated lockdown, local `_demo`, fixture `U-15 hand-run 2026-10-07` (1-minute limit), a third demo student (Claude via computer use; teacher steps through the local API): per-attempt No time limit → Refresh → Resume enabled, joins with no timer, answer restored |


## Fill in the blank (v1.6.0, FB slice 5, 2026-10-07)

`docs/fill-in-blank-design.md` slice 5: the sentence renders with its blanks
inline — a dropdown blank is a native `<select>` ("Choose…" then the options
in the teacher's order), a typed blank an inline text field. Posting, the
answered mark, resume, keyboard reach, read-aloud and contrast / zoom /
font all follow the existing rules (the match rule for the mark, the text
autosave for typed blanks). **v1.5.1 is skipped by decision**: the version
is 1.6.0, so the "U-12 + U-15" rows above run on this build too. Rebuild
first; a v1.5.0 client is refused by the server before lockdown — that is
row 523 in `docs/design-tool-manual-checks.md`, not a client row.

Fixture: a Published, paged test with (a) one sentence carrying a dropdown
blank and a typed blank with **bold** and a `$x^2$` in the text around them,
(b) a dropdown whose options carry `_italic_` and `$\frac{1}{2}$`, (c) a
sentence with three blanks. Debug build under simulated lockdown unless the
row says otherwise.

| Check | Expected | Result |
|---|---|---|
| **Inline render.** Open (a) | The sentence reads as one line of prose with the select and the text field in place of the markers; bold and math render around them; no `[[b1]]` shows anywhere | ✅ 2026-10-07 Debug, simulated lockdown, local `_demo` (Claude via computer use): the dropdown and the text field sit in the sentence; $10^2$ renders; no `[[b1]]` |
| **Option text.** Open (b)'s select | "Choose…", then the options in the teacher's order; `_italic_` shows without underscores; the fraction shows as its source `$\frac{1}{2}$` (native select holds text only — v1 limit, recorded) | ⚠️ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard): underscores gone, the fraction shown as its source — the recorded v1 limit. James: formatted options must ship in v1.6.0 → **FB-S2** (an in-page pick-one control, `docs/fill-in-blank-design.md` §Progress). ✅ 2026-10-07 evening, after FB-S2 (`4fa4f41`), simulated lockdown as Hana (Claude via computer use): italic *one half* and a typeset ½ in the list AND on the button once picked |
| **Pick posts.** Pick an option in (a) | stderr: one response post for the item with `answers` = {b1: <option id>}; the strip button stays unanswered (one of two blanks) | ✅ 2026-10-07 Debug, simulated lockdown, local `_demo` (Claude via computer use): one post on the pick; the strip stayed unanswered until the typed blank was filled |
| **Typed blank autosaves.** Type in (a)'s field and wait 5 s without leaving it | One post carrying both blanks; the field widens as the text grows; then the strip button turns answered | ✅ 2026-10-07 Debug, simulated lockdown, local `_demo` (Claude via computer use): a second post after 5 s idle; then the strip button read "1✓" |
| **Answered only when complete.** In (c), fill two of three blanks, turn the page, come back | Strip and review page show (c) as not answered; fill the third → answered; clear one → not answered again | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard); ✅ 2026-10-07 evening simulated lockdown (Hana: Yellow on Black, 3X, Atkinson, no spell check; James) |
| **Clear everything withdraws.** In (a), set the select back to "Choose…" and empty the field, leave it | stderr: `withdraw: item=<id>`; teacher's results show no answer for the item | NOT RUN by hand — covered by RendererFillBlankTests (the pick control's "Choose…" withdraws, a typed blank emptied withdraws) |
| **Keyboard.** Keyboard navigation OFF (fleet default); Tab through (c) | Focus goes Blank 1 → Blank 2 → Blank 3 in sentence order, each with the visible ring; Space / arrows open and change a select; no mouse needed | ✅ 2026-10-07 evening simulated lockdown (Hana: Yellow on Black, 3X, Atkinson, no spell check; James) (Tab Blank 1 → 2 → 3 with rings). ✅ 2026-10-07 evening, after FB-S2 (`4fa4f41`), simulated lockdown as Hana (Claude via computer use): Down / Down / Enter picks and posts once, Tab closes the list without picking and moves on; Escape does NOT reach the page in full screen (reading FB-S3 — macOS takes it), Tab / click close instead |
| **Resume.** Answer (a) and part of (c), Cmd-Q, relaunch, Resume | Every blank comes back as left (select and text), no new posts at load; (a) marked answered, (c) not | ✅ 2026-10-07 evening simulated lockdown (Hana: Yellow on Black, 3X, Atkinson, no spell check; James); ✅ 2026-10-07 evening, after FB-S2 (`4fa4f41`), simulated lockdown as Hana (Claude via computer use): both picks back on their buttons (one a typeset ½), no post at load |
| **Spell check.** A student WITH the spell-check grant types a misspelling in a typed blank; one without | Underline only for the granted student | ◐ 2026-10-07 evening simulated lockdown (Hana: Yellow on Black, 3X, Atkinson, no spell check; James): no underline without the grant; with the grant the underline was seen in RT (a) (Ethan, real AAC), not separately in a typed blank |
| **Contrast / zoom / font.** A student with a dark contrast set, 3X zoom and Atkinson | Select and field take the set's colours and the font; the sentence wraps at 3X with no sideways scroll; the field stays legible | ✅ 2026-10-07 evening simulated lockdown (Hana: Yellow on Black, 3X, Atkinson, no spell check; James). Reading **FB-S4** (FIXED in `4fa4f41`): the typed blank was the UA's white box under Yellow on Black — now `--paper` / `--ink` |
| **Read aloud — the question.** Items read-aloud on; Speak on (a) | Reads the sentence with "blank 1", "blank 2" in place of the gaps (never the pick), then "Blank 1 options: …" | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) |
| **Read aloud — the answer.** Responses read-aloud on; answer (a), press "Read my answer" | "Blank 1: <picked option>. Blank 2: <typed text>." with the word highlight in the typed field; typing in a blank stops it | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) |
| **VoiceOver.** VoiceOver ON before joining; move through (a) | Each control announces "Blank 1, pop-up button" / "Blank 2, edit text" (wording is VoiceOver's) with the current value; the text around reads in order | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) (native select, VoiceOver on before joining); the FB-S2 control ✅ 2026-10-07 evening, James, simulated (Hana) |
| **Teacher side.** After hand-in, the per-student page and review queue | The filled sentence with the student's pick (as option text) and typed text — slice 3's rendering of what this client posted | ✅ 2026-10-07 (design-tool rows 504–508 on the same fixture) |
| **Real AAC session.** Release build of 1.6.0 against the origin, real lockdown: answer (a) and (c) with keyboard only, hand in | Selects open inside the session (a native popup is not blocked by AAC); posts and the hand-in succeed; `DID END` | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard): keyboard picks inside the session, posts, hand-in, `DID END`. The FB-S2 control in a real session: the Release smoke on the origin before psd-sign |

## FB-S2 + FB-S1 — the in-page dropdown and emphasis around a blank (v1.6.0, 2026-10-07 evening)

`4fa4f41` (client) after the evening sitting: a dropdown blank is a button
inside the sentence plus an in-page listbox (options keep emphasis and math;
"Choose…" first takes a pick back); a stem rendered whole so bold / italic
around a blank renders. Teacher twins: `bf69d8f` (stems whole on the preview,
queue, per-student page, packet) and `79799566d0` (the preview's dropdown is a
closed "Choose… ▾" box with the options rendered after the sentence).
Fixture `FB + RT sitting 2026-10-07` on the local `_demo` DB.

| Check | Expected | Result |
|---|---|---|
| **Emphasis around a blank.** FB (a) `**[[b1]]**` | No `**`; the control sits inside the bold text | ✅ 2026-10-07 evening, simulated (Hana, computer use); teacher preview `<strong><select…` → then the closed box, no `**` |
| **Options formatted.** FB (b) open the list | Italic *one half*, a typeset ½, "two"; the pick shows formatted on the button | ✅ same run |
| **Themed.** Yellow on Black, 3X, Atkinson | Button, list, highlight and the typed blank take the set | ✅ same run (typed blank after FB-S4) |
| **Keyboard.** Down opens on the current pick; Down / Up / Home / End move; Enter picks; Tab closes; Escape closes (windowed only) | One post per pick; focus back on the button | ✅ same run; Escape not delivered in full screen (FB-S3, accepted) |
| **Resume.** Quit, relaunch, Resume | Picks back on their buttons, no post at load | ✅ same run |
| **VoiceOver.** VoiceOver on before joining | "Blank n" + the shown value, pop-up button; options with their state | ✅ 2026-10-07 evening, James, simulated |
| **Real AAC.** Release build on the origin: pick from a formatted dropdown with the keyboard, hand in | As above inside the session; `DID END` | ✅ 2026-10-07 evening, the signed v1.6.0 build (`84a30b2`, then the shipped `fdba1d9`) against the origin, real AAC (James): bold around the blank renders, italic + typeset ½ in the list, keyboard picks, both auto-scored ✓, `DID END` |
| **Teacher preview.** Open the preview | Closed "Choose… ▾" box per dropdown; options listed rendered after the sentence; print unchanged | ✅ 2026-10-07 evening (browser pane, the sitting fixture) |

## Formatting in essays + undo (v1.6.0, RT slice 3, 2026-10-07)

`docs/rich-text-essay-design.md` slice 3. An essay the teacher marked "Let
students format their answer" (D-1) renders as a formatted box
(`contenteditable`) under a toolbar — Bold, Italic, Underline, Bulleted list,
Numbered list, Indent first line, Undo, Redo — with Cmd-B / Cmd-I / Cmd-U,
Shift-Cmd-8 / Shift-Cmd-7, Cmd-] / Cmd-[, Cmd-Z / Shift-Cmd-Z. The toolbar is
ONE Tab stop (Left / Right / Home / End inside it — the keypad / drawing
strip pattern). Every other field the student types into (plain essay, short
text, table cell, typed blank, E12 outline) gains the page's own Cmd-Z /
Shift-Cmd-Z (D-6, closes ME-2 for text fields; no Edit-menu Undo is added).
The headless suite (`RendererRichTextTests`) stubs WebKit's editing commands
and the selection; everything below is what only WebKit and AAC can show.
"Read my answer" over the formatted box reads the text WITHOUT the word
highlight until slice 4.

Fixture: a Published, paged test with (a) an essay with formatting ON and a
max word count, (b) an essay with formatting OFF, (c) a short text with a `$`
stem (math keys), (d) a table, (e) a fill-in-the-blank with a typed blank.
Debug build under simulated lockdown unless the row says otherwise; rebuild
first.

| Check | Expected | Result |
|---|---|---|
| **Toolbar only where asked.** Open (a), then (b) | (a): the toolbar above a white box, the placeholder in the box; (b): today's textarea, no toolbar | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) |
| **Bold / italic / underline by button.** In (a) type a sentence, select a word, press B, then I, then U | The word becomes bold, italic, underlined; each button shows pressed while the caret is in the word and unpressed outside it; the caret / selection stays in the box | ◐ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard): B / I / U applied by KEY (stored `<em>` / `<strong>` / `<u>`); the buttons not separately reported |
| **Bold / italic / underline by key.** Select another word, Cmd-B, Cmd-I, Cmd-U; at a collapsed caret, Cmd-B then type | Same result as the buttons; typing after Cmd-B at a caret comes out bold; no beep | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard): stored `<p>Here <em>I am </em><strong>typing </strong><u>my answer</u>…</p>` |
| **Lists.** Shift-Cmd-8 on a line, Enter, type, Enter twice; Shift-Cmd-7 on another line | A bulleted list with two items, the double Enter leaves it; a numbered list "1." on the other line; the list buttons show pressed inside a list | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) (bulleted and numbered; undone afterwards) |
| **One level only (D-9).** Inside a list item press Tab; then Shift-Cmd-7 inside a bulleted item | Tab moves focus OUT of the box (no nested list, no tab character); the list command converts or toggles the list, never nests one inside an item | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): Tab left the box, no nested list or tab character; Shift-Cmd-7 in a bulleted item converted the list, never nested |
| **Indent first line (D-4).** Caret in a paragraph, press Indent; Cmd-[ ; select across two paragraphs, Cmd-] | The paragraph's first line indents (about two characters' width) and the button shows pressed; Cmd-[ removes it; Cmd-] indents both selected paragraphs | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) (Cmd-] / Cmd-[) |
| **Tab keeps moving focus (D-5).** Keyboard navigation OFF (fleet default); Tab from the page heading through (a) | Focus goes to the toolbar (one stop, visible ring), Left / Right move between its buttons, Tab goes into the box, Tab again LEAVES the box to the next control; no keyboard trap | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard): Tab leaves the box |
| **Undo / Redo in the box.** Type two sentences with a pause, bold a word, then Cmd-Z three times, Shift-Cmd-Z once; then the Undo / Redo buttons | Each Cmd-Z takes back one step (the bold, then the second sentence, …), the caret lands near the change, Redo re-applies; the buttons do the same and dim when there is nothing to undo / redo; no beep | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) |
| **Undo saves.** After an undo in (a), wait 0 s and check stderr | A response post for (a) right after the Cmd-Z, carrying the undone `html` | ◐ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard): essay posts follow the edits in stderr; one-post-per-undo not isolated; ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): the Cmd-Z in (a) posted (James confirmed the save) |
| **Paste is plain.** Clipboard allowed for the test: copy formatted text from another field (or a styled source when simulated), paste into (a) | The words arrive with the formatting at the caret, none of the source's (no font, colour, size, link); line breaks become paragraphs | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): a bold word pasted into plain text arrived plain; two lines copied from (b) became two paragraphs |
| **Paste refused when locked.** Clipboard NOT allowed: Cmd-V and Edit → Paste in (a) | Nothing is inserted | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard): clipboard off for the test, Cmd-V inserted nothing |
| **Drop refused.** Drag text from elsewhere onto (a); drag a selected word inside (a) | Nothing is inserted or moved | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): dragging inside (a) and from (b) onto (a) moved / inserted nothing |
| **Posted shape.** Format some text, leave the box; read stderr / the teacher's per-student page | One post with `text` (plain, list items as "• " / "1. ") and `html`; the teacher sees the same formatting (slice 2) | ✅ 2026-10-07 Debug, simulated lockdown, local `_demo` (Claude via computer use): `<p data-indent="first">The <strong>windward</strong> side gets rain.</p><ul><li>clouds</li></ul>`, text "The windward side gets rain.\n• clouds" |
| **Word count.** In (a) type five words, two of them in a bulleted list | The counter reads 5 (the bullet is not a word); over the limit it turns red and nothing is cut | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): three words + a two-item bulleted list read 5 |
| **Empty again.** Select all in (a) and delete, leave the box | The placeholder returns; stderr: a post with `text: ""` and no `html` | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): placeholder returned; (a)'s last save (17:02:55) `text: ""`, no `html` (read from `_demo`) |
| **Resume.** Format (a) (bold, a list, an indent), Cmd-Q, relaunch, Resume | The box comes back formatted exactly, no posts at load, Undo dimmed (the restored answer is the start) | ✅ 2026-10-07 Debug, simulated lockdown, local `_demo` (Claude via computer use): bold, indent and the list came back; no posts at load |
| **Resume of a plain answer.** An attempt that saved (a) as plain text (older client, or before the teacher ticked the box) | Each saved line is a paragraph; the student can format from there | NOT RUN |
| **Spell check.** A student WITH the spell-check grant types a misspelling in (a); one without | Underline only for the granted student | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) (underline with the grant); ✅ 2026-10-07 evening simulated lockdown (Hana: Yellow on Black, 3X, Atkinson, no spell check; James) (no underline without it) |
| **Contrast / zoom / font.** A dark contrast set, 3X zoom, Atkinson | Box, toolbar and pressed buttons take the set's colours; the font applies inside the box; the toolbar wraps at 3X with no sideways scroll | ✅ 2026-10-07 evening simulated lockdown (Hana: Yellow on Black, 3X, Atkinson, no spell check; James) |
| **Undo in plain fields (D-6).** Type in (b), (c), a cell of (d) and the typed blank of (e), pause, type more, Cmd-Z, Shift-Cmd-Z in each | Each takes back the last step and redoes it; the word count / formula preview follow; stderr shows a post after each undo | ◐ 2026-10-07 evening simulated lockdown (Hana: Yellow on Black, 3X, Atkinson, no spell check; James): undo / redo seen in the plain essay, a table cell and the typed blank; the posts after each undo were not captured (those items reached the server only later — plain-essay autosave re-checked ✅ the same evening) |
| **Math key undo.** In (c) type `x`, press the π key, Cmd-Z | Only the π goes; the preview and a post follow | ◐ 2026-10-07 evening simulated lockdown (Hana: Yellow on Black, 3X, Atkinson, no spell check; James): only the π went (seen); the post not captured; ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): only the π went; the last save of (c) is `x`, so the undo posted |
| **Drawing undo untouched.** Draw a stroke, then Cmd-Z with focus in the drawing item; then Cmd-Z in an essay | The stroke goes (the canvas's own undo); the essay's undo touches only the essay | ✅ 2026-10-07 evening simulated lockdown (Hana: Yellow on Black, 3X, Atkinson, no spell check; James) |
| **Read my answer (degraded until slice 4).** Responses read-aloud on; in (a) press "Read my answer" | The answer is read in full (list items with their markers); NO word highlight over the box; typing stops the reading | SUPERSEDED by the slice 4 rows below |
| **Speak my answer.** Speech-to-text granted and ready; caret mid-paragraph in (a), dictate a phrase | The phrase is inserted at the caret as plain text in the surrounding formatting; it is saved | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard): `stt: stopped (pressed), 5 chars inserted`, saved in the essay |
| **VoiceOver.** VoiceOver ON before joining; move to (a)'s toolbar and box | "Formatting, toolbar"; each button by name with its pressed state ("Bold, toggle button, not selected" — wording is VoiceOver's); the box as "Your answer, edit text" | ◐ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard): VoiceOver on before joining read the toolbar and its buttons; the box's own announcement not reported. Reading **RT-S1**: the question's read-aloud (Speak) does not read the formatting buttons — by design (it reads test content; VoiceOver covers controls) |
| **Real AAC — format keys.** Release build of 1.6.0 against the origin, REAL lockdown: in (a) Cmd-B, Cmd-I, Cmd-U, Shift-Cmd-8, Cmd-] | Each works inside the session exactly as under simulation (the chords reach the page — the main unknown); no beep | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) |
| **Real AAC — undo.** Same session: Cmd-Z / Shift-Cmd-Z in (a) and in (c) | Undo / redo work inside the session; the drawing canvas's own Cmd-Z still works | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) |
| **Real AAC — paste / Tab / hand in.** Same session: Cmd-V (clipboard per the test's setting), Tab out of (a), hand in | Paste as above; Tab leaves the box; the hand-in succeeds and the teacher sees the formatting; `DID END` | ◐ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard): paste refused (clipboard off), Tab leaves the box, hand-in → `DID END`; paste-allowed not run in a real session; ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): paste with the clipboard ON is plain (above); handed in → `DID END` |

## RT-S2 — Indent after a list (v1.6.0, 2026-10-07 evening)

Found by the Release smoke: Indent did nothing on the line typed right after
leaving a list (WebKit had put the line inside the list's wrapper paragraph,
`docs/rich-text-essay-design.md` §Progress). Fixed in `fdba1d9`.

| Check | Expected | Result |
|---|---|---|
| **Indent after a list.** A line, a numbered list of two items, Enter twice, a sentence, press the Indent button | The sentence indents at once; the list stays; typing continues at the caret; Undo takes the indent back | ✅ 2026-10-07 Debug, simulated (Claude via computer use, DOM dump: `<p>…</p><ol>…</ol><p data-indent="first">…</p>`); ✅ the signed `fdba1d9` build, real AAC on the origin (James): the button worked right away, stored answer ends `<ol>…</ol><p data-indent="first">…</p>` |

## Formatting in essays — read aloud, dictation, VoiceOver (v1.6.0, RT slice 4, 2026-10-07)

`docs/rich-text-essay-design.md` slice 4. "Read my answer" over the formatted
box now highlights each spoken word with a range on the box's own text (no
mirror — the box is real DOM with `user-select: text`); list markers ("• ",
"1. ") are spoken but never highlighted. "Speak my answer" spaces a phrase
from the text around the CARET (slice 3 used the end of the answer). The box
is described by its word count (`aria-describedby`); the toolbar names the box
it formats (`aria-controls`). RT-1 (an empty paragraph appearing after Undo
around a list) and RT-2 (the caret after Undo) have fixes to confirm. The
headless suite stubs the Highlight API, the selection and WebKit's editing;
what only WebKit, the synthesizer and VoiceOver can show is below.

Fixture: the slice 3 fixture — (a) an essay with formatting ON and a max word
count. Responses read-aloud and speech-to-text granted to the student. Debug
build under simulated lockdown unless the row says otherwise; rebuild first.

| Check | Expected | Result |
|---|---|---|
| **Highlight follows the voice.** In (a) type a paragraph with a **bold** word and an *italic* word, then a bulleted list of two items and a numbered list of one; press Read my answer | Every word is highlighted as it is spoken, including the bold / italic words (the highlight sits on the word, not shifted); the box carries the reading outline | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) |
| **Markers spoken, not highlighted.** Same reading, at the lists | The voice says the bullet ("bullet" or a pause — VoiceOver-voice wording) and "1."; while a marker is spoken nothing is highlighted; the item's words then highlight in the list item | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James) |
| **No stale paint.** Same reading, watch the previous word | Only the current word is painted; no earlier word stays highlighted (the `ttsRepaint` toggle) | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) |
| **Long answer scrolls.** Type enough paragraphs that (a) scrolls inside its box; scroll to the top; Read my answer | When the spoken word goes below the visible part, the box scrolls to keep it in view | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): the box scrolls to follow the voice. Note (accepted by James): when the student has resized the box tall enough not to scroll inside itself, the page does not scroll to follow |
| **Typing stops reading.** Start Read my answer, type a letter in (a) | Reading stops at once, the highlight clears, the button reads "Read my answer" again | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) |
| **Ends clean.** Let a reading finish; then start one and press Stop | The highlight and the outline clear both times | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James) |
| **Empty box.** Empty (a), press Read my answer | "No answer yet." is spoken | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): "No answer yet." |
| **Formula in the answer.** Type `So $x^2$ grows` in (a), Read my answer | The formula is read as math and highlighted whole; "grows" is highlighted after it | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James) |
| **Dictation mid-paragraph.** Type "The cat sat." and a second paragraph; put the caret between "The " and "cat"; Speak my answer, say "big" | "The big cat sat." — one space each side, lower case, no doubled space | ◐ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard): dictated with the caret after a sentence end → "Big." capitalised and spaced (the sentence-start rule); the exact mid-sentence case not run |
| **Dictation at a paragraph start.** Caret at the start of the second paragraph; dictate a phrase | The phrase starts with a capital letter and no leading space; a space separates it from the word after | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James) |
| **Dictation never focused.** Reload (Resume) so the box has no caret; press Speak my answer without clicking the box; dictate | The phrase is added at the END of the answer (not the start), spaced after the last word | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): rejoined, (a) not clicked; the phrase went to the end |
| **RT-1: no gap after Undo.** Type a line, Bold, Enter, Bulleted list, type two items, Undo, Undo | No empty line ever appears between the first line and the list; each Undo takes back one step | ✅ 2026-10-07 Debug offline fixture (main session, Dump Formatting Box): no blank line after Undo — see `docs/rich-text-essay-design.md` §Progress |
| **RT-2: caret after Undo.** Type "Some bold part"; select "bold", press B; click at the end of the text; press Undo | "bold" is plain again and the caret / selection is back on "bold" (where the change was made), not mid-word elsewhere | ◐ 2026-10-07: after two Undos + Indent a typed character landed at the end of the text; this exact sequence not run; ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): this exact sequence |
| **RT-2: Indent then Undo.** Click mid-paragraph, press Indent, press Undo | The indent goes; the caret is where it was when Indent was pressed | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James) |
| **VoiceOver: toolbar.** VoiceOver ON before joining; move to (a)'s toolbar, Left / Right through it | "Formatting, toolbar"; each button by its name ("Bold", "Bulleted list", "Indent first line", …) with its state — selected / not selected for the six toggles, "dimmed" for Undo / Redo when there is nothing to undo / redo; one Tab stop for the strip | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) |
| **VoiceOver: pressed state follows the caret.** In (a) put the caret in a bold word, VO to the Bold button | "Bold, selected" (and not selected outside bold text) | ✅ 2026-10-23 real AAC (Debug build of `4751ee2c`, AAC-entitled, REAL lockdown, against local `_demo`, sitting X6GKPQ, clipboard ON, Read + Speak my answer granted; James): "Bold, selected" in bold text, "not selected" in plain, reaching the button by Shift-Tab from the box (the first try VO-moved onto the SELECTED word and heard "<word>, selected" — VoiceOver reading the selection, not the button) |
| **VoiceOver: the box.** Tab into (a) | "Your answer, edit text" (multi-line), then the word count ("0 / 400 words") as its description; typing is echoed | SUPERSEDED by WC-3 (the count is no longer the box's description; "Word count heard on request" rows ✅ 2026-10-23) |
| **Real AAC — read and dictate.** Release build of 1.6.0, REAL lockdown: Read my answer and Speak my answer in (a) | Both behave as under simulation; the highlight paints inside the session | ✅ 2026-10-07 evening real AAC (Ethan; Debug build of e110de8 with the AAC entitlement, REAL lockdown, against local dev on the `_demo` DB — localhost survives 10.7; James at the keyboard) |

## SS-1 — a slow secure start is waited out (v1.6.1, 2026-10-08)

A student's Mac answered `begin()` after ~36 s; the 20 s backstop sent them
home six times (`docs/roadmap-2026-09.md` "Beta field report 2026-10-08").
The backstop is 60 s now, with a "still starting" notice after 20 s. A slow
`begin()` cannot be produced on demand — the `slow` simulator value is a 2 s
begin — so rows 1–2 are real sessions, row 3 a reading of stderr.

| Check | Expected | Result |
|---|---|---|
| **Normal start (real AAC).** Release build of 1.6.1, join a sitting | The test opens within a few seconds; no "Still starting" notice; stderr `page load gate: opened` | ✅ 2026-10-08 signed Release 1.6.1 (`703a18f2914`, the pkg build) in a REAL AAC session against the origin, demo student, fixture "v1.6.1 Release smoke 2026-10-08 (feedback off)" (James at the client, Claude on the teacher side) — opened normally; `lockdown_begin` 11:08:23 PT |
| **Slow start (real AAC, if a slow Mac is available).** Join on the reporting student's Mac or another slow one | After 20 s "Still starting the secure session…" with "This Mac is taking longer than usual…"; the test opens by itself when the session begins; stderr `still shut after 20 s` then `opened` | NOT RUN |
| **Never starts.** Any run where `begin()` never answers | Home at 60 s with "Couldn't start a secure session"; stderr `TIMED OUT after 60 s`; `secure_start_refused` / `session_timeout` on the Monitor | NOT RUN |

## RD-1 — after a hand-in with no feedback, the test page goes (v1.6.1, 2026-10-08)

With instant feedback Off, a hand-in used to leave the test page on screen,
editable, on an unlocked Mac; every later autosave was refused 409
`attempt_submitted` and reported as `responses_dropped` ("Needs attention").
10 attempts in 30 days, one with 25 minutes of lost typing
(`docs/roadmap-2026-09.md` "Beta field report 2026-10-08"). Rows 1–3 run
under simulated lockdown on a Debug build; row 4 is a real session.

| Check | Expected | Result |
|---|---|---|
| **Feedback Off.** An assessment with instant feedback Off and an essay; type, Finish, confirm | "Handed in. You can close the app." while the session ends, then at `DID END` the page is REPLACED by "Handed in" / "Your answers are saved. Your teacher will review them." / Done; no field left to type in; stderr `handed in: showing the handed-in page` | ✅ 2026-10-08 Debug build of `1618d52`, simulated lockdown, local dev on the `_demo` DB, two demo students (Claude driving the client) |
| **Done.** On that page press Done (and once more with Return) | "Your tests"; the attempt reads Handed in | ✅ 2026-10-08 Debug build of `1618d52`, simulated lockdown, local dev on the `_demo` DB, two demo students (Claude driving the client) — Done pressed; the row reads Done |
| **No false alarm.** Type into the essay in the second between Finish and the page change | stderr `response ignored … already handed in` (or `refused because the attempt is already handed in — expected, not reported`); the Monitor row reads Handed in, NOT "Needs attention" | ✅ 2026-10-08 with `SECURE_TEST_SIMULATE_LOCKDOWN=hangs` to hold the session open after the hand-in: typed into the essay AND the short answer — stderr `response ignored … already handed in` ×2, 0 `client_error` events on the attempt, the stored essay is the handed-in text. (`hangs` then exits at the 20 s grace — the existing unrecoverable path, so the handed-in page is not reached in that mode; row 1 covers it) |
| **Feedback On unchanged.** Same with instant feedback on Score | The results page shows at `DID END`, as in v1.6.0 | ✅ 2026-10-08 Debug build of `1618d52`, simulated lockdown, local dev on the `_demo` DB, two demo students (Claude driving the client) — "Your results … 1 of 1 …" |
| **Real AAC (signed 1.6.1).** Feedback Off, hand in | The handed-in page appears after the lock lifts; the test is not visible on the unlocked Mac | ✅ 2026-10-08 signed Release 1.6.1 (`703a18f2914`, the pkg build) in a REAL AAC session against the origin, demo student, fixture "v1.6.1 Release smoke 2026-10-08 (feedback off)" (James at the client, Claude on the teacher side) — "Handed in" page seen; attempt Submitted 11:08:58, `lockdown_end` 11:09:02, no `client_error` event |

## Bridge hardening — server-delivered renderer slice 1 (v1.6.2, 2026-10-08)

The host now validates every page payload (`docs/server-delivered-renderer-design.md`
§Progress, B-1…B-7): `home` refused during a live, un-handed-in session
(H-1); item ids and response types checked against the bundle (H-2); answer
text, HTML, cells and drawings held to the server's limits, drawings checked
for the PNG signature before upload (H-3, B-7); microphone / camera requests
from the page denied (H-4); the drawing result and the time-limit text
JSON-quoted into the page (H-5); read-aloud requests capped at 120,000
characters / 2,000 segments (H-6). The refusals themselves are unit-tested
(`BridgeChecksTests`, `BackToTestsTests`) — the shipped renderer never sends
a refused payload, so the rows below check that NOTHING legitimate is now
refused. Any `BLOCKED … refused` line in stderr during these rows is a
failure. Rows 1–6 run under simulated lockdown on a Debug build; row 7 is a
real session.

| Check | Expected | Result |
|---|---|---|
| **Every item type saves.** A fixture with every item type (MC single + multi, short text, essay with formatting, match, order, hotspot, drawing, table, fill in the blank); answer each, hand in | The results matrix shows every answer; stderr has no `BLOCKED` line; no `client_error` event on the attempt | ✅ 2026-10-08 Debug build of `4769da7`, simulated lockdown, local dev on the `_demo` DB, fixture "Bridge hardening hand-run 2026-10-08" (Claude driving the client) — all 12 answers stored with the values entered (read from `responses`: formatted essay HTML with `<strong>` / `<ul>` / indent, match all three pairs, order, hotspot `r2`, table four cells, fill in the blank `o1` + `100`); 0 `BLOCKED` lines over three launches; the attempt's events are only `lockdown_begin` / `deadline_extended` / `lockdown_end`. Reading: a Return pressed right after ending a bulleted list did not start a new line (the next text joined the last item, then took the indent) — seen once via synthetic keystrokes, not a bridge refusal; not chased |
| **Drawing.** Draw, wait for the auto-save, then Save | "Saved" under the canvas (the drawing result callback, H-5); the teacher's queue shows the picture | ✅ 2026-10-08 Debug build of `4769da7`, simulated lockdown, local dev on the `_demo` DB, fixture "Bridge hardening hand-run 2026-10-08" (Claude driving the client) — "Saved." after the idle auto-save and again after Save drawing; upload row `complete`; the owner-only `GET /api/responses/<id>/upload` served a 600×400 PNG (queue page itself not opened) |
| **E12 inline outline.** A set whose source is missing, write the outline inline | The outline saves (stderr `response: item=<inline id> type=essay`); no `BLOCKED` | ✅ 2026-10-08 Debug build of `4769da7`, simulated lockdown, local dev on the `_demo` DB, fixture "Bridge hardening hand-run 2026-10-08" (Claude driving the client) — "You have not written your outline yet…" shown; "Saved."; stderr `response: item=a42fae65… type=essay` (the source essay's id); stored on the attempt |
| **Time-limit banner text.** A timed assessment | The banner reads e.g. "12 minutes left" with no stray quote marks; the 5-minute notice appears | ✅ 2026-10-08 Debug build of `4769da7`, simulated lockdown, local dev on the `_demo` DB, fixture "Bridge hardening hand-run 2026-10-08" (Claude driving the client) — 40-minute limit: banner "Time left 39:57", no stray quotes; Adjust time to 5½ minutes out → stderr `deadline changed by the teacher — 325s left` then `5 minutes left`, banner "4:48" |
| **Read aloud, long.** A student granted read-aloud; Speak on the longest source, then "Read my answer" on a long essay | Both read, with the word highlight; no `BLOCKED malformed tts message` | ✅ 2026-10-08 Debug build of `4769da7`, simulated lockdown, local dev on the `_demo` DB, fixture "Bridge hardening hand-run 2026-10-08" (Claude driving the client) — period grant of both read-aloud tools; Speak on a 12,000-character source and Read my answer on a 676-character essay both read with the word highlight; no `BLOCKED` |
| **Ways home still work.** (a) Feedback Off: hand in → Done; (b) feedback On: Done on the results page; (c) Close the sitting from the Monitor → the sheet → home | Each reaches Your tests; stderr has no `BLOCKED home` | ✅ 2026-10-08 Debug build of `4769da7`, simulated lockdown, local dev on the `_demo` DB, fixture "Bridge hardening hand-run 2026-10-08" (Claude driving the client), three demo students — (a) "Handed in" → Done → Your tests reads Done; (b) feedback Score: "Your results … 1 of 8" → Done → Your tests; (c) close via `POST /api/test-sessions/<id>/close` (the Monitor's route, not its button): `sitting_closed` → `lockdown_end` the same second, "Your teacher ended the test session." over Your tests; no `BLOCKED` |
| **Real AAC.** Signed build; join, answer two items, hand in | Normal session; stderr has no `BLOCKED` line; `DID END` | ✅ in part 2026-10-09, signed Release archive of `0112ed4` (Developer ID, hardened runtime, AAC entitlement; not notarized) launched from Finder against the origin (rev at `0112ed4`), real AAC, James at the keyboard, demo student, fixture `v1.6.2 Release smoke + E11 2026-10-08`, sitting `7P4W5C` — three real sessions (`lockdown_begin` / `lockdown_end` paired: 8:29:43–8:29:58, 8:30:57–8:31:07, 8:31:41–8:31:46 PT), handed in 8:31:43; Q1 + Q2 auto-scored, the essay stored for scoring; no `client_error` / `lockdown_failed` event. The `BLOCKED` half NOT checked — a Finder launch captures no stderr |

## Secure-start refusal — device detail + retry copy (v1.6.2, 2026-10-08)

Field report 2026-10-08: `AEAssessmentErrorDomain` code 1 ("Unknown") refused
17 students' secure sessions in 30 days on 1.3.5, 1.4.0 and 1.5.0. 15 of the 17
got in by retrying within minutes (one took 36 minutes). Two changes:
`lockdown_failed` now carries `os_version` and `model` beside `reason`
(`DeviceInfo`), and the refusal sheet tells the student to wait a minute and
try again before asking the teacher (`JoinErrorCopy.secureStartFailed*`).
Unit-tested in `AttemptEventReporterTests` / `APIClientTests`; the rows check
the real wiring. Debug build, `SECURE_TEST_SIMULATE_LOCKDOWN=refuses`.

| Check | Expected | Result |
|---|---|---|
| **Detail on the wire.** Join a sitting with the client launched `refuses` | The attempt's `lockdown_failed` row (read-only Aurora or local DB) has `reason`, `os_version` = this Mac's "26.x.y", `model` = its `hw.model` (`sysctl -n hw.model`) | ✅ 2026-10-08 Debug build of `4769da7`, simulated lockdown, local dev on the `_demo` DB, fixture "Bridge hardening hand-run 2026-10-08" (Claude driving the client) — `{"model": "Mac16,12", "reason": "simulated refusal …", "os_version": "26.7.1"}`, both matching `sysctl` / `sw_vers` |
| **The sheet.** Same join | "Couldn't start a secure session" / "Your test didn't open. Wait a minute, then open it again from Your tests. If it still won't start, ask your teacher." — one sheet, Your tests behind it | ✅ 2026-10-08 Debug build of `4769da7`, simulated lockdown, local dev on the `_demo` DB, fixture "Bridge hardening hand-run 2026-10-08" (Claude driving the client) — exactly that copy, one sheet, Your tests behind it with Resume |
| **Retry works.** Relaunch without `refuses`, open the test again from Your tests | The test opens normally; the teacher's timeline shows Lockdown failed then Lockdown started | ✅ 2026-10-08 Debug build of `4769da7`, simulated lockdown, local dev on the `_demo` DB, fixture "Bridge hardening hand-run 2026-10-08" (Claude driving the client) — Resume opened the test; events `lockdown_failed` + `client_error` 15:46:21, `lockdown_begin` 15:46:45 |

## Expired sign-in returns to the sign-in card (v1.6.2, 2026-10-08)

Field data 2026-10-08: the session token lasts 8 hours; with the app left open
longer, every request answered 401 and the entry screen said "No test list for
this account." / "Could not join. Tell your teacher." with no sign-in button
(30 students on Join, 18 on the list, 14 days). The client only treated a
MISSING token as signed out. Now a server 401 drops the token and shows the
sign-in card (`APIError.isSessionExpired`, `signOutAfterExpiry`). Debug build;
to force a 401 without waiting 8 hours, launch with a token minted by a
different `DESIGN_TOOL_SESSION_SECRET` (or any well-formed but invalid JWT).

| Check | Expected | Result |
|---|---|---|
| **Expired on the list.** Launch with an invalid token | The test list does not show "No test list for this account."; the card shows "Your sign-in has expired. Sign in again." with Sign in with Google; stderr `session expired (server 401) — signing out` once (no loop) | ✅ 2026-10-08 Debug build of `16447b0`, simulated lockdown, local dev on the `_demo` DB, fixture "Exit confirm hand-run 2026-10-08" (Claude driving the client) — a demo token with its signature altered: the card shows exactly that line and the button; stderr `my-sittings failed: refused(status: 401 …)` then `session expired … signing out`, once |
| **Expired on Join.** Signed in, then make the token invalid (relaunch with the invalid token and type a code before the list loads) and Join | Same card and line; no "Could not join." | NOT EXERCISABLE 2026-10-08 — the list's 401 signs out before a code can be typed; both Join paths call the same `signOutAfterExpiry` (code-read) |
| **Sign in again.** Press Sign in with Google | Normal sign-in; Your tests lists the open sitting | NOT RUN |

## Confirm before leaving a test (v1.6.2, 2026-10-08)

Field data 2026-10-08: "End secure session" pressed 409 times on 204 attempts
in 14 days, 199 in a session's first 10 minutes, 148 repeats; 168 of those
attempts were later handed in normally. Decision (James): confirm on the
button, Cmd-E and Cmd-Q. `ExitConfirmation`: only while a test is open in a
live session and not handed in; "Keep working" is the default button; a quit
the SYSTEM sends (logout, restart, MDM) is never held. The window's close
button asks too (`windowShouldClose`, 6.3).
Debug build, simulated lockdown, except the last row.

| Check | Expected | Result |
|---|---|---|
| **Button.** In a test, press End secure session | Sheet "End the secure session?" / "Your answers are saved. You can come back to this test from Your tests." / Keep working (default) · End session. Keep working → back in the test, no `emergency_exit` event. Again → End session → the session ends as before, `emergency_exit` `via: button` | ✅ 2026-10-08 Debug build of `16447b0`, simulated lockdown, local dev on the `_demo` DB, fixture "Exit confirm hand-run 2026-10-08" (Claude driving the client) — exact copy, Keep working highlighted as default; Keep working posted nothing; End session → `emergency_exit` + `lockdown_end` the same second, "Secure session ended" sheet over Your tests |
| **Cmd-E.** Same with Session → End Secure Session (Cmd-E) | Same sheet and outcomes | ✅ 2026-10-08 Debug build of `16447b0`, simulated lockdown, local dev on the `_demo` DB, fixture "Exit confirm hand-run 2026-10-08" (Claude driving the client) — Cmd-E keystroke: the same sheet; Return kept working |
| **Repeat presses.** With the sheet up, press the button and Cmd-E again; press Return | One sheet only (stderr `exit confirm already showing`); Return = Keep working | ✅ 2026-10-08 Debug build of `16447b0`, simulated lockdown, local dev on the `_demo` DB, fixture "Exit confirm hand-run 2026-10-08" (Claude driving the client) — one sheet; the button press logged `exit confirm already showing`; Cmd-E with the sheet up did not reach the action (AppKit holds the menu during a sheet); Return → kept working, still in the test |
| **Cmd-Q.** In a test, Cmd-Q | Sheet "Quit Secure Test?" / "Your test is still open. Your answers are saved, and you can come back to it from Your tests." / Keep working · Quit. Keep working → still in the test. Quit → session ends, app quits (`quit` event) | ✅ 2026-10-08 Debug build of `16447b0`, simulated lockdown, local dev on the `_demo` DB, fixture "Exit confirm hand-run 2026-10-08" (Claude driving the client) — via Secure Test → Quit (the same `terminate:` action as the Cmd-Q key equivalent; the automation cannot send Cmd-Q itself): exact copy; Keep working stayed; Quit → `quit` + `lockdown_end` the same second, app gone |
| **Close button.** In a test (window not full screen), press the red close button | The Quit sheet; Keep working keeps the window; Quit ends the session and quits | ✅ 2026-10-08 Debug build of `16447b0`, simulated lockdown, local dev on the `_demo` DB, fixture "Exit confirm hand-run 2026-10-08" (Claude driving the client) — the Quit sheet (stderr `exit confirm shown (quit)`); the window stayed (Quit itself exercised by the Cmd-Q row) |
| **No confirm outside a test.** Cmd-Q on Your tests; Cmd-Q after hand-in on the Handed in page | Quits at once, no sheet | ✅ in part 2026-10-08 Debug build of `16447b0`, simulated lockdown, local dev on the `_demo` DB, fixture "Exit confirm hand-run 2026-10-08" (Claude driving the client) — Quit on Your tests quit at once; the after-hand-in half NOT RUN |
| **Session ends under the sheet.** Open the confirm, then the teacher closes the sitting | The confirm goes; "Your teacher ended the test session." shows alone | ✅ 2026-10-08 Debug build of `16447b0`, simulated lockdown, local dev on the `_demo` DB, fixture "Exit confirm hand-run 2026-10-08" (Claude driving the client) — Quit confirm up, sitting closed through the close route: the confirm went, the teacher-ended sheet showed alone over Your tests |
| **System quit.** In a test, Apple menu → Log Out (cancel the logout afterward if offered) | No Secure Test confirm holds the logout; the session ends | NOT RUN |
| **Real AAC (signed 1.6.2).** In a real session, the button → Keep working → End session; then Cmd-Q → Quit | Sheets appear inside the lockdown; both exits work; `DID END` | ✅ in part 2026-10-09, signed Release archive of `0112ed4` (Developer ID, hardened runtime, AAC entitlement; not notarized) launched from Finder against the origin (rev at `0112ed4`), real AAC, James at the keyboard, demo student, fixture `v1.6.2 Release smoke + E11 2026-10-08`, sitting `7P4W5C` — Cmd-Q → the confirm sheet appeared inside the lockdown → Quit: `quit` (terminate) 8:31:04 then `lockdown_end` 8:31:07, Resume worked after relaunch. The End secure session → Keep working → End session half NOT RUN in a real session (Cmd-Q used instead; that path passed on the Debug build under simulated lockdown) |

## Exit-70 evidence: sleep / wake on the unrecoverable report (v1.6.2, 2026-10-08)

Field data 2026-10-08 (6.2 a): 60 of 61 `lockdown_unrecoverable` exits in 14
days followed a teacher's Close; 83 of 198 Closes did not end the session
within 30 s (hand-ins: 336 of 337 within 5 s); the exits landed 19 s to ~1.8 h
after the Close although the backstop is 20 s — on the uptime clock, which
stops in sleep. Reading: lids shut at the end of class before `DID END`. The
client now logs `mac going to sleep` / `mac woke` and the exit report's
context carries `slept_during_teardown`, `teardown_wall_s` and `woke_s_ago`
(`SleepWakeRecorder`). No behaviour change. Debug build.

| Check | Expected | Result |
|---|---|---|
| **Sleep is logged.** Simulated lockdown, in a test; Apple menu → Sleep; wake | stderr `mac going to sleep (lockdown active)` then `mac woke (lockdown active)` | NOT RUN |
| **Exit report after a sleep.** `SECURE_TEST_SIMULATE_LOCKDOWN=hangs`, join, End session (the end never confirms), Sleep within 20 s, wake after a minute | The app exits on wake; next launch drains a `lockdown_unrecoverable` whose context has `slept_during_teardown: "true"`, `teardown_wall_s` ≈ the minute plus, `woke_s_ago` small | NOT RUN |
| **Exit report without sleep.** Same, no sleep | Exit at 20 s; context `slept_during_teardown: "false"`, `teardown_wall_s` ≈ 20 | NOT RUN |

## One product name: SecureTest (Row NM slice 3, next client release, 2026-10-09)

The client's display name and every string a student reads come from
`Brand.productName` (Core) and the `PRODUCT_DISPLAY_NAME` build setting
(Info.plist display name + both permission prompts); `BrandTests` keeps the
two equal. Identifiers are unchanged: `SecureTest.app`, the pkg, the bundle
id, the managed-preferences domain. Already checked headlessly: `swift test`
(BrandTests) and the built Info.plist of Debug + Release (display name and
both usage descriptions read "SecureTest"). Debug build, simulated lockdown,
except the last row.

| Check | Expected | Result |
|---|---|---|
| **Entry card.** Launch to Your tests | Wordmark "SecureTest"; window title "SecureTest" | ✅ 2026-10-13, Debug `189b0a36b2` (1.6.3), simulated lockdown, local `_demo` |
| **Menus.** App menu | "About SecureTest" → panel names "SecureTest" with the build stamp; "Quit SecureTest" | ✅ 2026-10-13, Debug `189b0a36b2` (1.6.3), simulated lockdown, local `_demo` — "About SecureTest" → "SecureTest Version 1.6.3 (189b0a36b2)"; "Quit SecureTest" |
| **Quit confirm.** In a test, Cmd-Q | Sheet "Quit SecureTest?" | ✅ 2026-10-13, Debug `189b0a36b2` (1.6.3), simulated lockdown, local `_demo` (menu Quit inside the test; Keep working returned to it) |
| **Not set up.** Launch with no server / client id (no profile, no env) | "This Mac isn't set up for SecureTest yet. Ask your teacher or IT for help." — VoiceOver reads the same | NOT EXERCISABLE on this Mac 2026-10-13 — the managed-preference profile configures every launch (`config: … from managed preference`); needs a Mac without the profile |
| **Update required.** Join a test carrying an item type the server marks newer than this build (or a server forced to answer `client_update_required`) | "This test needs a newer version of SecureTest. Open Self Service, update SecureTest, then join again." | NOT EXERCISABLE 2026-10-13 — no item type is newer than 1.6.3; the string comes from `JoinErrorCopy` through `Brand.productName` |
| **Notice page.** Any in-page notice (e.g. a refused bundle) | Heading "SecureTest" | ✅ 2026-10-13, Debug `189b0a36b2` (1.6.3), simulated lockdown, local `_demo` — `--bundle` at a missing file: heading "SecureTest", "No assessment bundle available." |
| **Permission prompt.** A Mac that has never granted the microphone, a test with Speech-to-Text | The macOS prompt starts "SecureTest uses the microphone only when…" | NOT EXERCISABLE on this Mac (microphone already granted); the built Info.plist carries the string |
| **Finder / Dock (signed Release).** `/Applications` after the pkg installs; the Dock while running | "SecureTest" in both (was "Secure Test" in the Dock) | ✅ 2026-10-13, Release payload of `b8e06aa74f29` (1.6.3), real AAC session on the origin, James — run from `~/Desktop/st-smoke-1.6.3/` (pkg payload; no admin on this Mac, so no installer run) |

## Word count without a limit (U-22, next client release, 2026-10-13)

`docs/roadmap-2026-09.md` row U-22 is the record (decisions 2.1–2.6). An
essay with `show_word_count` and no `max_word_count` shows "n words" below
the box (plain and formatted alike), never flagged over; a maximum keeps
"n / max words". Already checked headlessly: `swift test` (the plain and
formatted counters, the decode). Debug build, simulated lockdown, against
local dev; a fixture with four essays — plain + count, formatted + count,
count + maximum, neither.

| Check | Expected | Result |
|---|---|---|
| Plain essay with the count on, no maximum: type, paste a long passage, delete it all | "0 words" → the running count ("1 word" for one) → "0 words"; never red | ✅ 2026-10-13, Debug `189b0a36b2` (1.6.3), simulated lockdown, local `_demo` — "0 words" → "1 word" → "100 words" (hand-counted) → "0 words", never red. Paste is disabled in this assessment, so the long passage was typed |
| Formatted essay with the count on: two paragraphs and a bulleted list | List markers never count; the count matches the words typed | ✅ 2026-10-13, Debug `189b0a36b2` (1.6.3), simulated lockdown, local `_demo` — two paragraphs + an empty bullet = "8 words"; two bullet items added = "11 words" |
| Count on AND a maximum of 50 | "n / 50 words", red past 50, text never cut | ✅ 2026-10-13, Debug `189b0a36b2` (1.6.3), simulated lockdown, local `_demo` — "50 / 50 words" → "52 / 50 words", text never cut (264 characters saved). Not red at first: **finding WC-1** — the page set class `word-count over` but no stylesheet rule existed for it, and none had since v1.0.0. **Fixed the same day** (`.word-count.over` = `--danger`, bold; stylesheet test) and re-run on a rebuilt Debug as a second demo student: "50 / 50 words" neutral, "51 / 50 words" red and bold ✅ |
| Neither | No counter (as before) | ✅ 2026-10-13, Debug `189b0a36b2` (1.6.3), simulated lockdown, local `_demo` |
| VoiceOver into the formatted box with the count on | The count is read as the box's description | ❌ 2026-10-13, Release payload of `b8e06aa74f29` (1.6.3), real AAC session on the origin, James — **finding WC-2**: VoiceOver skips the count arriving in the formatted box. `aria-describedby` has pointed at the counter since RT slice 4 (v1.6.0) and was never verified (the RT row "VoiceOver: the box" is unrun too). Shipped as a known issue (James). **VO-1**: pressing Cmd-F5 to turn VoiceOver on DURING the real secure session restarted the Mac (16:05 PT; the attempt logged `lockdown_begin` 16:03:57 with no end); no app crash report, the panic report needs admin and was not read — turn VoiceOver on BEFORE joining |
| v1.6.2 (or older) client against the same bundle | The counted essay shows no counter, nothing else differs | ✅ 2026-10-13, Release payload of v1.6.2 (`c179cfeed217`) on the origin, real AAC session, James — no counter on Essay A, "n / 50 words" on Essay C (grey, as v1.6.2 always drew it), answers saved |

## Word count VoiceOver hears (WC-2, client v1.6.4, 2026-10-14)

`docs/roadmap-2026-09.md` "Findings from the v1.6.3 hand-run" → WC-2 is the
record. Both essay boxes are named by `aria-labelledby`: "Your answer" + the
count worded for listening ("12 of 50 words", "12 of 50 words, over the
limit", "12 words" with no maximum). The visible counter is `aria-hidden`
and `aria-describedby` is gone. A polite live region says "Over the 50-word
limit" / "Back within the limit" once per crossing. Already checked
headlessly: `swift test` (999; six new — the name in all three states for
the plain and formatted box, one announcement per crossing, none with no
maximum, a still-named box with no count, the `.sr-only` rule). Also checked
on a Debug build without lockdown (2026-10-14): the accessibility tree
names the plain textarea "Your answer 0 of 50 words" → "Your answer 3 of 50
words" after typing, and the formatted box "Your answer 4 of 3 words, over
the limit" past a maximum of 3 — WebKit exposes the labelledby name as
written. Not yet heard: what VoiceOver SPEAKS.

**Turn VoiceOver on BEFORE joining (VO-1 — Cmd-F5 during a real secure
session restarted the Mac).** Fixture: four essays — plain with a maximum,
formatted with a maximum, a count with no maximum, neither.

| Check | Expected | Result |
|---|---|---|
| VoiceOver into the plain essay with a maximum | Arriving speaks "Your answer, 0 of 50 words, edit text" (VoiceOver's own wording around the name); the placeholder may follow | ✅ 2026-10-14, Release v2.0.0 RC (`4fe3d7b`) against production after the deploy at `3e1ecc58` signed renderer v1792017314, real AAC session, James — passed as a set ("it passes"; rows not itemised). The first try on renderer v1791933698 failed: it predated WC-2. Finding WC-3 (James dislikes the count in the box's name) DECIDED b, roadmap |
| VoiceOver into the formatted essay with a maximum | Arriving speaks "Your answer, 0 of 50 words" and its text-entry role; the count is heard once, not twice | ✅ 2026-10-14, Release v2.0.0 RC (`4fe3d7b`) against production after the deploy at `3e1ecc58` signed renderer v1792017314, real AAC session, James — passed as a set ("it passes"; rows not itemised). The first try on renderer v1791933698 failed: it predated WC-2. Finding WC-3 (James dislikes the count in the box's name) DECIDED b, roadmap |
| Type past the maximum in either box | VoiceOver says "Over the 50-word limit" once, not on every word; leaving and re-entering the box speaks "… 52 of 50 words, over the limit" | ✅ 2026-10-14, Release v2.0.0 RC (`4fe3d7b`) against production after the deploy at `3e1ecc58` signed renderer v1792017314, real AAC session, James — passed as a set ("it passes"; rows not itemised). The first try on renderer v1791933698 failed: it predated WC-2. Finding WC-3 (James dislikes the count in the box's name) DECIDED b, roadmap |
| Delete back under the maximum | "Back within the limit" once | ✅ 2026-10-14, Release v2.0.0 RC (`4fe3d7b`) against production after the deploy at `3e1ecc58` signed renderer v1792017314, real AAC session, James — passed as a set ("it passes"; rows not itemised). The first try on renderer v1791933698 failed: it predated WC-2. Finding WC-3 (James dislikes the count in the box's name) DECIDED b, roadmap |
| Count with no maximum | Arriving speaks "Your answer, 3 words"; nothing is announced while typing | ✅ 2026-10-14, Release v2.0.0 RC (`4fe3d7b`) against production after the deploy at `3e1ecc58` signed renderer v1792017314, real AAC session, James — passed as a set ("it passes"; rows not itemised). The first try on renderer v1791933698 failed: it predated WC-2. Finding WC-3 (James dislikes the count in the box's name) DECIDED b, roadmap |
| An essay with no count | Arriving speaks "Your answer" (the plain textarea used to have no name) | ✅ 2026-10-14, Release v2.0.0 RC (`4fe3d7b`) against production after the deploy at `3e1ecc58` signed renderer v1792017314, real AAC session, James — passed as a set ("it passes"; rows not itemised). The first try on renderer v1791933698 failed: it predated WC-2. Finding WC-3 (James dislikes the count in the box's name) DECIDED b, roadmap |
| VoiceOver cursor (VO-arrows) across the page | The count is read once, in its spoken form; the visible "12 / 50 words" is not read separately | ✅ 2026-10-14, Release v2.0.0 RC (`4fe3d7b`) against production after the deploy at `3e1ecc58` signed renderer v1792017314, real AAC session, James — passed as a set ("it passes"; rows not itemised). The first try on renderer v1791933698 failed: it predated WC-2. Finding WC-3 (James dislikes the count in the box's name) DECIDED b, roadmap |
| Sighted check: contrast set + 3X zoom | The visible counter looks as in v1.6.3 (red past the maximum); no stray hidden text shows | ✅ 2026-10-14, Release v2.0.0 RC (`4fe3d7b`) against production after the deploy at `3e1ecc58` signed renderer v1792017314, real AAC session, James — passed as a set ("it passes"; rows not itemised). The first try on renderer v1791933698 failed: it predated WC-2. Finding WC-3 (James dislikes the count in the box's name) DECIDED b, roadmap |
| Real AAC session on the signed v1.6.4 build | The first five rows hold inside the lock | ✅ 2026-10-14, Release v2.0.0 RC (`4fe3d7b`) against production after the deploy at `3e1ecc58` signed renderer v1792017314, real AAC session, James — passed as a set ("it passes"; rows not itemised). The first try on renderer v1791933698 failed: it predated WC-2. Finding WC-3 (James dislikes the count in the box's name) DECIDED b, roadmap |

## Word count heard on request (WC-3, ships with v2.0, 2026-10-14)

`docs/roadmap-2026-09.md` WC-3 is the record (James, option b). WC-2 put
the count in the essay box's name; James did not want it in the intro read
on every arrival. Now both essay boxes are named just "Your answer"; the
count, worded for listening ("12 of 50 words, over the limit"), is a hidden
node right after the visible counter (which VoiceOver skips, so no
"slash"); the "Your answer" label is hidden too, so it is heard only as
the name. The once-per-crossing announcements are unchanged. No key speaks
the count (James: none for now). Already checked headlessly: `swift test`
999 (the WC-2 tests now assert the name "Your answer", the spoken count
through `__spokenCount`, the hidden label, and that the spoken count is the
node right after the counter). A served renderer carries it only after a
production deploy re-signs one — run these on a v2.0 client after that.

**Turn VoiceOver on BEFORE joining (VO-1).** Fixture: four essays — plain
with a maximum of 50, formatted with a maximum of 50, a count with no
maximum, neither.

| Check | Expected | Result |
|---|---|---|
| Arrive in the plain essay with a maximum | "Your answer, edit text" (VoiceOver's wording) — no count | ✅ 2026-10-23, Debug build of `main` (`da6e28a1`, bundled renderer) against local `_demo`, simulated lockdown, Yellow on Black + 3X, James |
| Arrive in the formatted essay with a maximum | "Your answer" and its text-entry role — no count | ✅ 2026-10-23, Debug build of `main` (`da6e28a1`, bundled renderer) against local `_demo`, simulated lockdown, Yellow on Black + 3X, James |
| From either box, VO-Right (Control-Option-Right) | "0 of 50 words" — not "0 slash 50 words"; "Your answer" is not read again | ✅ (speech) 2026-10-23; VoiceOver's cursor outlined an invisible box below the visible counter (the 1 px `sr-only` twin), finding WC-5 — fixed the same day (the spoken count laid over the visible one in a `.word-count-box`); re-run on sitting F7Z5JZ: the outline sits on the visible counter ✅. First run: Debug build of `main` (`da6e28a1`, bundled renderer) against local `_demo`, simulated lockdown, Yellow on Black + 3X, James |
| Type past 50, then VO-Right from the box | "Over the 50-word limit" once while typing; the counter then reads "52 of 50 words, over the limit" | ❌ 2026-10-23 (same run): nothing heard while typing past 50 in either box; VO-Right then read "52 of 50 words, over the limit" as expected. Finding WC-4 — fixed the same day (assertive, said after a 1 s pause in typing, emptied after 5 s); re-run on sitting CDKE5P: "Over the 50-word limit" heard once after the pause ✅ |
| Delete back under 50 | "Back within the limit" once | ✅ 2026-10-23, Debug build of `main` (`da6e28a1`, bundled renderer) against local `_demo`, simulated lockdown, Yellow on Black + 3X, James |
| Count with no maximum: arrive, then VO-Right | "Your answer" on arrival; "3 words" after; nothing announced while typing | ✅ 2026-10-23, Debug build of `main` (`da6e28a1`, bundled renderer) against local `_demo`, simulated lockdown, Yellow on Black + 3X, James |
| No count | "Your answer"; VO-Right reaches the next question | ✅ 2026-10-23, Debug build of `main` (`da6e28a1`, bundled renderer) against local `_demo`, simulated lockdown, Yellow on Black + 3X, James |
| Sighted: a contrast set + 3X zoom | The visible counter unchanged ("12 / 50 words", red past the maximum); no stray text shows | ✅ 2026-10-23, Debug build of `main` (`da6e28a1`, bundled renderer) against local `_demo`, simulated lockdown, Yellow on Black + 3X, James |

## Passage highlighting (U-21, slices 2–3, ships with v2.0, 2026-10-14)

`docs/passage-highlighting-design.md` is the record. With the assessment's
"Let students highlight passages" on, stimulus and source bodies are
selectable; a Highlight button marks a selection; the "Highlight mode"
button gives the keyboard sentence cursor. Nothing is saved or posted.
Already checked headlessly: `swift test` (RendererHighlightTests, 35).

**How to run:** rows 1–17 on a Debug build of `main` with the offline
bundle `highlight-spike.json` plus `"allow_highlighting": true` (the
server's 2.0 gate does not apply to a local bundle), windowed; rows 18–19
on the v2.0 RC and a v1.6.3 client against production after the deploy
that signs the renderer. **VoiceOver rows: quit or hide the Claude app first, VoiceOver
on before joining (VO-1); report afterwards.**

| # | Check | Expected | Result |
|---|---|---|---|
| 1 | Bundle without the flag | No Highlight button on selection, no "Highlight mode" button, passages not selectable | ✅ 2026-10-14, Debug `05776a722b36`, offline bundle, computer use |
| 2 | Drag across part of a sentence; press Highlight | The button appears just under the selection; exactly the selected words are marked, underlined | ✅ 2026-10-14, Debug `05776a722b36`, offline bundle, computer use — the mark began mid-word where the drag began |
| 3 | Drag across two paragraphs | Two marks, none across the blank line | ◐ 2026-10-14 — the drag ended at the start of paragraph 2, so only paragraph 1 was marked; no mark crossed the blank line and an existing mark was not doubled; the two-mark split is covered by RendererHighlightTests. ✅ 2026-10-15, Debug `9a66272` (main, KaTeX 0.18.11), offline bundle, computer use — a drag from mid-paragraph 1 to mid-paragraph 2 gave two marks, the blank line unmarked. Reading H-6 (cosmetic): when a selection starts on the passage's first line, the Highlight button sits over the "Highlight mode" button |
| 4 | Drag across inline math | The whole formula is marked as one piece; no gap | ✅ 2026-10-14, Debug `05776a722b36`, offline bundle, computer use — reading H-4 (underline skipped the formula) FIXED + re-checked 2026-10-14 |
| 5 | Select in a question stem or across two passages | No Highlight button | ✅ 2026-10-14, Debug `05776a722b36`, offline bundle, computer use (stem; nothing selects) |
| 6 | Click a mark | That mark only is removed; "Clear highlights" disappears with the last mark | ✅ 2026-10-14, Debug `05776a722b36`, offline bundle, computer use |
| 7 | "Clear highlights" | Every mark in that passage removed, other passages untouched | ✅ 2026-10-14, Debug `05776a722b36`, offline bundle, computer use |
| 8 | Cmd-C on a selected passage word (clipboard locked) | Clipboard unchanged | ✅ 2026-10-15, Debug `d524610af89d` (rebased `v2-renderer`), offline bundle, computer use — a sentinel set with `pbcopy` read back unchanged; stderr `clipboard disabled for this assessment` |
| 9 | Scroll a source panel with the button showing | The button hides | ✅ 2026-10-15, Debug `d524610af89d` (rebased `v2-renderer`), offline bundle, computer use — `highlight-longsource.json` (Source A at 20 paragraphs, window zoomed to full width): scrolling Source A's own panel hid the button, the selection stayed; a page scroll hides it too |
| 10 | Tab to "Highlight mode" (macOS Keyboard navigation OFF), Space | Mode on, button pressed, first sentence outlined | ✅ 2026-10-14, Debug `05776a722b36`, offline bundle, computer use (two Tabs from the page) |
| 11 | Down / Up / Home / End | The outline moves by sentence and stops at the ends | ✅ 2026-10-14, Debug `05776a722b36`, offline bundle, computer use |
| 12 | Space on a sentence, again on the same sentence | Marked, then the mark removed; a mouse mark reaching into the next sentence keeps its outside part | ✅ 2026-10-14, Debug `05776a722b36`, offline bundle, computer use (the formula sentence, formula marked whole) — reading H-2 (outline crossed the formula) FIXED + re-checked 2026-10-14 |
| 13 | Escape; then Tab away while in the mode | Focus returns to "Highlight mode", unpressed; Tab also leaves the mode | ✅ 2026-10-14, Debug `05776a722b36`, offline bundle, computer use |
| 14 | Contrast sets (Yellow on Black, Black on White, Medium Gray on Light Gray) + 3X zoom | Marks readable and underlined in each; the outline visible | ◐ 2026-10-14 — marks readable and underlined in all three at 3X; the outline not looked at under these sets. Readings H-3 (first mark shifted the passage) and H-5 (button covered the next line) FIXED + re-checked 2026-10-14 at 1X. ✅ 2026-10-15, Debug `9a66272` (main, KaTeX 0.18.11), offline bundle, computer use, `hl-*.json` at 3X — in all three sets the outline is visible on plain text and on a marked sentence and Space toggles the mark; under Yellow on Black the outline over a yellow mark is a yellow box with a black gap (visible, weakest of the three). One Space right after clicking Highlight mode did not mark under Medium Gray; three repeats did, so it was not reproduced |
| 15 | VoiceOver: arrive on a highlighted word, a highlighted phrase | Announced as highlighted, once | ✅ 2026-10-14 (spike build, James) |
| 16 | VoiceOver: enter Highlight mode, VO hears the instruction; arrows move (not VoiceOver's own cursor); Space | "Highlight mode. Arrow keys move by sentence…", each sentence read with ", highlighted" when marked, "Highlighted" / "Highlight removed" | ✅ 2026-10-15, Debug `d524610af89d`, offline `highlight-tts.json`, James — every announcement as expected, ", highlighted" heard at the END of a marked sentence. Changed the same day (James): the state now LEADS ("Highlighted: …" / "Partly highlighted: …") so it is heard before a student arrows on; re-checked ✅ 2026-10-15 with VoiceOver on the rebuilt Debug app (James): "Highlighted: …" and "Partly highlighted: …" heard first |
| 17 | Read aloud a passage with marks (an accommodation fixture) | Reads the whole passage in order | ✅ 2026-10-15, Debug `d524610af89d` (rebased `v2-renderer`), offline bundle, computer use — `highlight-tts.json` (`tts_test_content` Stimuli+Items), two marks: the word cursor ran through both marks in order to the last word; stderr `tts: speak normal, 512 chars` with the marks and again after Clear highlights (marks do not change the script) |
| 18 | v2.0 RC, real AAC session, production with the setting on | Rows 2, 6, 8, 10 hold inside the lock | ✅ 2026-10-24, the signed v2.0.0 Release build (`bebf933e`, notarized, run from the expanded pkg) against production `27824b88` (renderer v1792799107), real AAC session, practice sitting on `v2.0.0 RC sitting 2026-10-23`, James: rows 2, 6, 8, 10 held inside the lock |
| 19 | v1.6.3 client on the same assessment | Test works as before; no highlighting, no refusal | ✅ 2026-10-23 evening, v1.6.3 (Self Service install) against production `27824b88`, practice sitting HCTNW4 on the same assessment, real AAC session, James: the test worked, no Highlight button, no refusal, the picture showed; handed in |

## v2.0 — served renderer (slice 4c)

`docs/server-delivered-renderer-design.md` D-6 / D-11. After the bundle
arrives and its deadline is checked — before the STT pre-flight and
`onBundleLoaded` (which begins lockdown) — the client loads the signed
renderer the bundle names (`RendererLoader`, cache in
`~/Library/Containers/net.psd401.securetest.client/Data/Library/Application Support/SecureTest/renderers/<sha256>/`)
and builds the page from it (`AssessmentPage.html(renderer:)`: the served
`renderer.js` replaces the bundled script, `renderer.css` is ONE style
element). A Release build refuses a bundle with no `renderer` field; a Debug
build falls back to the bundled page. Any load failure refuses the join with
no secure session: "Your test couldn't load." plus either the
`client_update_required` line (a renderer needing a capability this build
lacks) or "Check your connection, then open it again from Your tests. If it
still won't open, ask your teacher." (a bundle with NO renderer field reads
"Ask your teacher." instead — a server configuration problem, James
2026-10-13); the failure lands in errors.log /
stderr and on the teacher's timeline as a `client_error` event
(`kind: renderer_load_failed`). Already checked headlessly: `swift test`
(`RendererStartTests` — byte-identical bundled page, the served page's
shape, the bridge-mode page differing only at the style boundary, the
plan / resolve / copy / log line; `RendererLoaderTests` for cache and
verification). Staging rows need a staging sitting with
`RENDERER_DELIVERY=on`; the Debug rows can use local dev signed with the dev
key.

| Check | Expected | Result |
|---|---|---|
| **A v1.x client ignores the bundle's `renderer` field.** The RELEASED v1.6.2 (a Debug build of the `v1.6.2` tag, own DerivedData) against staging, where every bundle carries `renderer` | The test loads, answers save, hand-in works — a v1.x decoder that failed on the field would stop at "Loading your test…" | ✅ 2026-10-13 Debug build of tag `v1.6.2`, simulated lockdown, against staging, demo student A, sitting UPJZYF — `bundle fetched: 2 items` → `DID BEGIN` → both answers → handed in → `DID END`; staging results: submitted, 2 of 2 answered, the MC auto-scored; no staging warnings. That the bundle carried the field is shown by the next row (the v2.0 client read it from the same server) |
| **Served renderer loads.** Debug build against staging, join a sitting | stderr `renderer: served v<version> <sha12>` before `tts:` / the begin line; the test renders and saves as on v1.x; the cache directory holds `<sha256>/` with four files | ✅ 2026-10-13 Debug build of `v2-renderer` (969b10a + 7dd3ffe), simulated lockdown, against staging (`f759488`, renderer v1791922087 `c281e8db…` = the real page in bridge mode), demo student B, sitting UPJZYF — `bundle fetched: 2 items` → `renderer: served v1791922087 c281e8db63e0` → `DID BEGIN` → both answers recorded → handed in → `DID END`; no error / `BLOCKED` lines |
| **Second start comes from cache.** Back to Your tests, join again (same renderer) | `renderer: from cache v<version> <sha12>`; no `/api/renderer/` requests in the server log for that start | ✅ 2026-10-13 same build, same student, a second test (sitting MW7UB4, not yet handed in): `bundle fetched: 1 items` → `renderer: from cache v1791922087 c281e8db63e0` → `DID BEGIN` → page loaded |
| **Cache tampering → refetch.** Quit; edit one byte of the cached `renderer.js`; join | stderr `renderer cache <sha12> discarded: renderer integrity: renderer.js does not match the manifest`, then `renderer: served …`; the test renders; the cached file is the server's again | ✅ 2026-10-13 same build, same student: Cmd-Q, one byte appended to the cached `renderer.js` (263,468 → 263,469 B), relaunch, a fresh test (sitting FRRS3S — a handed-in test is refused before the renderer step, so the cache stays untouched there): `renderer cache c281e8db63e0 discarded: renderer integrity: renderer.js does not match the manifest` → `renderer: served v1791922087 c281e8db63e0` → `DID BEGIN`; the cached file is back to 263,468 B with the signed hash |
| **No field, Release refuses.** Release build against a server WITHOUT `RENDERER_DELIVERY` (local dev, `SECURE_TEST_SERVER` set, sign in) | No secure session starts (no `DID BEGIN`); sheet "Your test couldn't load." / "Ask your teacher."; stderr `renderer missing: …`; errors.log `renderer_load_failed` with `reason: missing`; teacher timeline shows a client error | ACCEPTED on its unit test 2026-10-14 (James) — `RendererStartTests`; staging and production both send a renderer, so no live server lacks the field |
| **No field, Debug falls back.** Debug build against local dev | `renderer: bundled (Debug fallback) — the bundle names no renderer …`; the test renders as before | ✅ 2026-10-13 Debug build of `v2-renderer` (cf1d4dc), simulated lockdown, local dev on the `_demo` DB WITHOUT `RENDERER_DELIVERY`, minted session for a fictional student, sitting HS46RC: `bundle fetched: 1 items` → `renderer: bundled (Debug fallback) — the bundle names no renderer (server without RENDERER_DELIVERY)` → `DID BEGIN` → normal page, answered |
| **Unknown capability → update sheet.** A staging renderer signed with `requires` naming a term this build lacks (dev-key signed, Debug) | No secure session; sheet "Your test couldn't load." / "This test needs a newer version of SecureTest. Open Self Service, update SecureTest, then join again."; `reason: update_needed` | ✅ 2026-10-13 Debug build of `v2-renderer`, simulated lockdown, local dev (`_demo` DB, `RENDERER_DELIVERY=on`, local-fs storage) with the server's vocabulary TEMPORARILY extended by `test.future_capability` (uncommitted, reverted after — the server rejects a term it does not know, so the realistic case is a term the server knows and an older shell lacks); a manifest = the staging renderer's files with `requires` + that term, version 1791922088, signed with the working key (Touch ID) and served as current: Resume → `bundle fetched` → `renderer: REFUSED — renderer refused: shell lacks test.future_capability; not starting the secure session` → `renderer refused (update_needed)`, no `DID BEGIN`; the update sheet (James) |
| **Server down at start → try again.** Block `/api/renderer/` (stop the server after the bundle, or a proxy rule) and join with an empty cache | No secure session; sheet "Your test couldn't load." / "Check your connection…"; stderr `renderer unavailable: …`; reopening once the server is back opens the test | ✅ 2026-10-13 same build and student, local dev WITH `RENDERER_DELIVERY=on` and the staging-signed renderer copied into local-fs storage (the local bundle then carried `renderer: {sha256: c281e8db…, version: 1791922087}`); client cache emptied; `renderer.js` deleted from local storage right after the server's 60 s check refreshed, then Resume within the window: `(resumed)` → `bundle fetched` → `renderer: REFUSED — renderer unavailable: renderer.js not found on the server; not starting the secure session` → no `DID BEGIN`; sheet 'Your test couldn't load.' / the try-again line (James); errors.log `renderer_load_failed`, `client-error drain sent 1 of 1` |
| **Offline Debug path unchanged.** Debug, File → Open Test Bundle… / `--bundle` | Bundled page as before; no `renderer:` line, no `/api/renderer/` request | ✅ 2026-10-13 same build, the binary run directly with `--bundle` on the 10-item fixture in the app container's tmp: `bundle loaded: 10 items` and NO `renderer:` line; all 10 questions shown (James) |
| **Eviction.** Set a cached entry's modification date 31 days back (`touch -t`), plus a stray file in `renderers/`; relaunch | stderr `renderer cache: N unused entries removed`; the old entry and the stray file are gone; an entry used today stays | ✅ 2026-10-13 same build: a fake 64-hex entry aged 31 days (`touch -t`) plus `stray-file.txt` in `renderers/`, the real `c281e8db…` entry used the same day; relaunch → `renderer cache: 2 unused entries removed`; only `c281e8db…` remains |

## v2.0.0 RC on production (2026-10-14)

`docs/server-delivered-renderer-design.md` §Progress 2026-10-14 evening is
the record. The RC: Release, archived from `4fe3d7b`, Developer ID +
hardened runtime, the six entitlements, profile to 2044, notarized +
stapled, run from `~/Desktop/st-rc-2.0.0/app/` (no install, no admin). This
Mac's managed profile points a Release build at production, so the run is
against production's served renderer; real AAC sessions, James at the
client, the teacher side from Chrome between sessions. AirDrop to the
student tester (staging profile) was refused for the student account.

| Check | Expected | Result |
|---|---|---|
| About | 2.0.0 (`4fe3d7b23405`) | ✅ 2026-10-14 |
| Join a sitting (10 item types, paged) | No update sheet; the served renderer is fetched and cached BEFORE `DID BEGIN`; the test renders as on v1.6.3 | ✅ 2026-10-14 — cache `fa425afe…` (v1791933698) written 15:50, `lockdown_begin` 15:50:40 |
| Answer and hand in | Every answer saved; drawings readable on the teacher side; no `client_error` | ✅ 2026-10-14 — 10 of 10, both PNGs load, timeline `lockdown_begin` → `lockdown_end` only |
| Pass back, resume | Earlier answers restored | ✅ 2026-10-14 |
| Cmd-Q in a test | "Quit SecureTest?" confirm; Keep working returns to the test | ✅ 2026-10-14 |
| A production deploy mid-evening re-signs the renderer | The next join fetches the NEW renderer; the old one stays cached beside it | ✅ 2026-10-14 — `7ae2429a…` (v1792017314) beside `fa425afe…` |
| WC-2 VoiceOver rows | See "Word count VoiceOver hears" | ✅ after the re-sign (see that section) |


## Graphing calculator in the test page (row DC slice 3, branch `graphing-calculator`, 2026-10-20)

`docs/graphing-calculator-design.md` is the record. The page shows a
Calculator button only when the bundle has a `calculator` field (nothing
sends one yet — slice 5 adds the setting), so these rows run on the
offline path with `packages/graphing/fixtures/calculator-bundle.json`
(Debug, File → Open Test Bundle… or `--bundle`). Rows marked "probe" were
checked on 2026-10-20 by an off-screen WKWebView loading the real page
(`AssessmentPage.html`, real CSP, real KaTeX) — real WebKit, but not the
app, not a real AAC session, and no human eyes on it.

| Check | Expected | Result |
|---|---|---|
| **No field, no button.** Any bundle without `calculator` | The page exactly as before: no button, no extra style element | ✅ unit (`RendererCalculatorTests`) |
| **Button and panel.** Open the fixture; press Calculator | A "Calculator" button top right; a movable panel opens with the expression list, graph and Degrees selected (state-test preset); × and Esc close it; the button returns to un-pressed | probe ✅ 2026-10-20 (panel, fields, canvas, Degrees on); NOT RUN in the app; ❌ in the app 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`): everything but Esc — Esc does not close the panel (since `a82dabb9` focus lands in the first expression, and MathLive binds Escape there to its LaTeX mode); Tab to × closes it |
| **Typing.** Type `y=x^2-4`, Enter, `y=2x+1` | Both graph; selecting a curve shows grey points of interest; pressing one labels it | probe ✅ 2026-10-20 (two rows drawn, zeros / vertex / intersections dotted); NOT RUN in the app; ✅ in the app 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`) |
| **No network, no CSP report.** Watch stderr / Web Inspector console while opening | No CSP violation; MathLive logs one "Can't use relative paths…" console error at first open (its asset-path probe; fonts and sounds are switched off) and nothing else | probe ✅ 2026-10-20 (no `securitypolicyviolation`; the one console error as described); the MathLive console error ACCEPTED as documented (James, 2026-10-24): once at first open, harmless (its fonts and sounds are off) |
| **Fonts.** Look at the math in the expression rows | KaTeX glyphs (italic x, proper fraction bars), not a fallback font | probe ✅ 2026-10-20 (`document.fonts.check('16px KaTeX_Main')` true; snapshot shows KaTeX) |
| **Drag the panel** by its title bar | Moves; stays inside the window | ✅ 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`) |
| **Nothing covers the button** (finding CB-1, 2026-12-16: the title bar hid its top half as a test opened). Full screen; touch the top edge with the pointer so the title bar slides down; then with the zoom accommodation at 2.5X and 3X | The whole button shows below the title bar, and above the strip under the heading (timer, notices); the open panel starts below the button | ✅ 2026-12-16 (Claude; Debug build, offline test, no secure session, MacBook Air): normal size, 2.5X, 3X |
| **The same in a real session.** Join on a student Mac; look as the test opens; have the teacher press View screen | The button is whole in both cases; "Your teacher is viewing your screen" sits above it | NOT RUN |
| **Inside a real AAC session** (James): open, type, pan with a trackpad, pinch | Keyboard, trackpad pan and pinch all work; nothing leaves the session | ✅ 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`): keyboard, trackpad pan and pinch |
| **Zoom 3X and each contrast set** (accommodations) | Panel and calculator follow the page's colours and size | NOT RUN (the panel maps `--gc-*` onto the page tokens; the canvas does not yet read them — slice 5); ◐ 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`), Yellow on Black + 2.5X: the panel follows the colours and size, but at 2.5X it covers most of the screen, and Tab leaves the panel for fields hidden behind it (findings Z-1 / Z-2 below) |
| **Teacher peek** while the panel is open | The peek frame shows the panel; if the canvas is blank, note it (design note: "Not verified") | NOT RUN — moved to the post-deploy smoke (James, 2026-10-24); if the canvas is blank in peek the expression list still shows |
| **VoiceOver** (James, Claude quit; VoiceOver method) | Button, panel, fields and keypad keys are named; the graph is announced as a graph | COVERED 2026-10-24 (James): by the specific VoiceOver rows that passed in real AAC sessions — every stem read with the panel open and closed, S read via focus (S-1), the help read in full |
| **Scientific and four-function** (slice 5). Bundles with `"mode":"scientific"` / `"four_function"` | No graph; the keypad open; values show as "= 8.75"; four-function has no angle buttons and, with the state-test setup, no √ | probe ✅ 2026-10-20 (both modes evaluate `3/4+√16×2` to 8.75; four-function keypad as designed); the angle buttons were still visible in that run — fixed the same day (a CSS rule beat `hidden`); re-probed: angle buttons `display: none`, no graph, keypad open, no √ key on the state-test setup; ✅ in the app 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`): scientific; four-function (state-test setup) shows ( ), a/b, a², % — exactly the Desmos WA sheet for SY2026-27 (a fraction key replaces √). James: too much for a four-function calculator — finding FF-1 |
| **No calculator on this question** (slice 5). Paged test, one question marked | On that question's page the button reads "No calculator on this question" and is disabled, and an open panel closes; other pages offer it again; one scrolling page ignores the mark | ✅ unit (`RendererCalculatorTests`); NOT RUN in the app; ✅ in the app 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`) |
| **Dark contrast and zoom** (slice 5). Yellow on Black, zoom 2.5X | Curves lifted to readable colours, quiet grid, text and list scale, toolbar fits | probe ✅ 2026-10-20 (snapshot checked by eye) |
| **Stimulus graph** (slice 6). A question with a teacher's graph, paged, on page 2 | The teacher's exact view (not a default), legend typeset, "Describe this graph" opens the description; pan / zoom / home work; if drawing fails the description stands in | probe ✅ 2026-10-20 (x −6…6, y −6…10 shown exactly on a page hidden at load; KaTeX legend; disclosure present); fallback ✅ unit (JSC); pan / zoom / VoiceOver NOT RUN; ✅ in the app 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`): exact view, legend, description, pan / zoom / home |
| **Graph it question** (slice 7). A `graph` item, a saved answer | The board with its tools; the saved point back on resume; clicking, the arrow keys + Enter, and typed coordinates each add objects; each change posts `{type: "graph", objects}`; Remove / Undo / Clear all; at most the board's number | probe ✅ 2026-10-20 (saved point restored; a typed line added and posted through the `response` handler as `{type: graph, objects: [point, line]}`; list reads "point (2, 2)", "y = 2x + 1"); clicking ✅ in the playground (Chrome); keyboard placement, VoiceOver, a real AAC session NOT RUN; ✅ in the app 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`): click, arrows + Enter, typed coordinates, Remove / Undo, the limit; Q5's saves reach the server |
| **Graph in words and sound** (slice 8). A graph stimulus or the calculator's graph, focused | S (or ≡) shows and speaks each curve's crossings and turning points, then the view; T traces the selected curve: arrows step, Shift+arrows jump to the next point of interest ("x-intercept (2, 0)", "Intersection (3, 5)"), up / down change curve, Esc leaves; H (or ♪) plays a 3-second sweep — rising notes for a rising line, silence where the curve is off screen; H or Esc stops it | probe ✅ 2026-10-20 (summary text, trace announcements, POI jumps, curve switch, "Playing …" announcement; `AudioContext` constructs under the CSP, `suspended` without a real key press); hearing the notes, VoiceOver reading the announcements, a real AAC session NOT RUN; ◐ in the app 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`): T traces and is spoken, H plays; S shows the description but VoiceOver does not read it (a long polite live-region message — fix: move focus to the description) |
| **In-question graphs follow contrast and zoom** (review fix F17). A stimulus graph and a Graph it board, Yellow on Black, zoom 2.5X | Legend, "Describe this graph", the answer hint, the object list and the typed-entry labels take the set's ink and grow with zoom (they were dark 15 px text on black) | ❌ 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`): the Graph it board's axis labels and grid stay grey and are hard to read on Yellow on Black — `graphAnswer.ts` reads only `--gc-paper`; its grid, axis and label colours are hard-coded |
| **Clearing a graph answer** (review fix F15). Place a point, Clear all; quit and resume | The question shows as unanswered in the strip / review; nothing comes back on the board (corrected 2026-10-24: there is no unanswered-question warning at hand-in for any type) | NOT RUN (unit: the page source withdraws on empty); ✅ 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`): unanswered in the strip and review, board empty on resume. The "Hand in warns" half was a wrong expectation: the client has no unanswered-question warning for any type (roadmap, later) |
| **Edge of a board** (review fix F8). A board −5…5 with snap 2 (import or edit the bundle); arrow to the right edge, Enter; click the far edge | The point stops at 4, not 6; the answer saves (no refused write in stderr) | NOT RUN (unit: `snapInside`); ✅ 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`): the point stops at 4 |
| **A real AAC session with the calculator** (student Mac, James) | Open the panel, graph, play a sound (H), close; hand in. The session ends normally; DID END logged | ◐ 2026-10-21 (James; Debug build of `13c6a3a7` with the AAC entitlement, REAL lockdown, local dev :3010 on `_gc_demo`, sitting "Client hand-run — graphing"): `DID BEGIN` → Q1 answered with the calculator → emergency end → `DID END`. Sound, hand-in not run. Findings (below): no way to put the graph away; VoiceOver's outline on the answer box showed through the open panel; VoiceOver skipped Q1's stem reading down the page (calculator probably open — to confirm); the keypad's VoiceOver reading felt unfamiliar (James to retest); ✅ 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`): graphing sitting handed in (DID END), handed back by the teacher and resumed, scientific handed in |
| **Graph on / off** (2026-10-21, James's ask). Open the calculator; press Graph | Graph reads "Graph, toggle button, selected"; pressing it hides the graph and the panel narrows to the list (values still shown, "= 8.75"); pressing again brings the graph back at the same view | probe ✅ 2026-10-21 (panel 898 → 418 px, `= 8.75` shown, back at 898 px, canvas redrawn); NOT RUN in the app; ✅ in the app 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`) |
| **Focus follows the panel** (2026-10-21, the outline seen through the panel). VoiceOver on; open the calculator, then close it with × and with Esc | Opening puts the keyboard and VoiceOver's cursor in the first expression (nothing outlined behind the panel); either close returns them to the Calculator button | probe ✅ 2026-10-21 (focus on the first `math-field` inside the panel after opening; on the Calculator button after ×); VoiceOver NOT RUN; ✅ keyboard half in the app 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`) (Esc: see Button and panel) |
| **VoiceOver reads every stem with the calculator open** (2026-10-21 finding). VoiceOver on; with the panel open and then closed, read down the page with VO-right arrow | Each question's stem is read; VO-arrows reach it in both states | ✅ 2026-10-24 (James; Debug `25ae6386`, REAL AAC, local :3010 `_gc_demo`): VO-right reads every stem with the panel open and closed. James: it works, but students will need practice with it |
| **Esc closes the calculator** (finding E-1 fix, 2026-10-24). Open the calculator (focus lands in the first expression); press Esc | The panel closes and focus returns to the Calculator button; Esc with the graph's description open closes only the description | ✅ 2026-10-24 (James, real AAC, throwaway Debug of `a5b9c1a0` + the race fix, Yellow on Black + 2.5X) (unit: `withoutEscape`; a real browser shows 0 Escape bindings on the fields) |
| **S is read by VoiceOver** (finding S-1 fix). VoiceOver on; focus the graph; press S | Focus moves to the description and VoiceOver reads it; Esc or × returns focus to the graph | ✅ 2026-10-24 (James, real AAC, throwaway Debug of `a5b9c1a0` + the race fix, Yellow on Black + 2.5X) |
| **Graph it board in contrast** (finding C-1 fix). Yellow on Black, zoom 2.5X; a Graph it question | Grid, axes and numbers in the set's colours, numbers larger at zoom; placed objects readable | ✅ 2026-10-24 (James, real AAC, throwaway Debug of `a5b9c1a0` + the race fix, Yellow on Black + 2.5X) (unit: board colours reach 4.5:1 on dark papers) |
| **Desmos-style keypads + ans** (finding FF-1 fix). Four-function (state test) and scientific sittings | Four-function keys exactly `↶ ↷ clear ⌫ / ( ) a/b ÷ / 7 8 9 × / 4 5 6 − / 1 2 3 + / 0 . ans ↵`; scientific as the Desmos WA scientific; `3×4`, ↵, `ans+1` shows 13; `ans` on the first line says there's no answer above | Before the app: unit-pinned layouts; checked by eye and `ans` 12 → 13 → 6.5 in the playground, 2026-10-24; `ans` ❌ then ✅ in the app 2026-10-24 (James, real AAC, throwaway Debug of `a5b9c1a0` + the race fix): first "unknown function \left(12\right)" — MathLive re-serialises the key's `\operatorname{ans}` as `\operatorname{\mathrm{ans}}` once you type after it; fixed in `a5b9c1a0`, then `3 × 4`, ↵, `ans + 1` = 13 on four-function; layouts ✅ 2026-10-24 (James, real AAC, throwaway Debug of `a5b9c1a0` + the race fix, Yellow on Black + 2.5X) |
| **Math keys on a four-function test** (finding FF-2 fix). A short-text question with `$` in its stem | The Math keys toggle starts closed; opened, six keys: a/b, %, −, ×, ÷, . | ✅ 2026-10-24 (James, real AAC, throwaway Debug of `a5b9c1a0` + the race fix, Yellow on Black + 2.5X) (renderer test) |
| **Calculator help** (2026-10-24). In each sitting press **?** in the calculator toolbar; read it; press Esc; open it again and press Close help | A help page over the calculator titled "How to use this calculator", listing only what this calculator has (four-function: no powers, angles or graph; state-test four-function: a/b, not √); focus lands on its heading; Esc and Close help close it and return focus to **?**, and Esc does NOT close the calculator | ✅ 2026-10-24 (James, real AAC, Debug `b1e9affa`, fresh sittings), except the panel's × in the top right closed the whole calculator instead of only the help — fixed next (× closes the help first and reads "Close help" while it is open) (help.test.ts: per-calculator content, reading level ≤ grade 8 — measured ≈ 2–3; playground 2026-10-24: opens with focus on the heading, Esc closes and is cancelled) |
| **Help with VoiceOver** (VoiceOver method). Open the help | VoiceOver reads "Calculator help", the heading, then each section and item | ✅ 2026-10-24 (James, real AAC, Debug `b1e9affa`, fresh sittings) |
| **Exponent hint** (2026-10-24). Type `2`, press a^b (or `^`), type `10`; then →. Repeat in a fraction (a/b) and a root; then inside ( ) | While the caret is in the power / fraction / root a line under the expressions reads "You're in the power. Press → to move back out." (fraction, root); it disappears after →; nothing inside brackets; a single digit like x² drops out by itself and clears it; VoiceOver says the line once on the way in | ✅ 2026-10-24 (James, real AAC, Debug `b1e9affa`, fresh sittings) (help.test.ts on MathLive's real offsets; playground: power and fraction show it, after → and in brackets it is empty) |
| **× with the help open** (2026-10-24, James). Open **?**, then press the calculator panel's × (top right) | The help closes and the calculator stays open, focus on **?**; VoiceOver calls × "Close help" while the help is up and "Close the calculator" after; a second × closes the calculator | ✅ 2026-10-24 (James, real AAC, Debug with this change) (no harness test: the page's calculator handle is out of the JavaScriptCore harness's reach) |

Findings from the 2026-10-24 client hand-run (James, real AAC, Debug `25ae6386`, the demo student with Yellow on Black + 2.5X zoom):

- **E-1 — Esc does not close the calculator.** Cause: `a82dabb9` puts focus in the first expression on open, and MathLive 0.111.1 binds Escape in a math field to its LaTeX mode, cancelling the key before the panel's handler. Fix planned: remove MathLive's Escape bindings from our fields.
- **S-1 — VoiceOver does not read the S description.** T's short trace messages are spoken through the same live region, so the long polite message is what is dropped. Fix planned: move focus to the description; × / Esc return to the graph.
- **C-1 — Graph it board ignores the contrast set.** Axis labels and grid are hard-coded greys (`graphAnswer.ts`); fix planned: read the page tokens as the calculator's graph does.
- **Z-1 — At 2.5X zoom the calculator panel covers most of the screen** and the question is hard to work with. **Z-2 — Tab leaves the panel** for fields hidden behind it, so a zoomed student can type where they cannot see. The panel is deliberately not modal; no good alternative yet. Both, with VoiceOver's learning curve, are an accessibility finding: **students and teachers need to try contrast, zoom and VoiceOver with the calculator in a low-stakes setting before a real test.** This goes into the calculator help and the teacher help page.
- **FF-1 — the four-function calculator is more than students expect.** The state-test setup matches the Desmos WA sheet exactly (SY2026-27: a fraction key replaces √, so ( ), a/b, a², % remain); OSPI's paper policy describes "a four-function calculator with square root and percentage functions." James (2026-10-24): Desmos is the target for graphing and maybe scientific, not for four-function — redesign to match a handheld four-function calculator.
- **FF-2 — the answer box's Math keys open on a four-function test** (the stem has `$`), offering symbols the question doesn't need. James (2026-10-24): closed by default when the test's calculator is four-function, and much more limited.
- **R-1 — a test opened under the previous test's ending session (not calculator code; `main`).** Hand in, press Back to your tests before DID END, open another sitting: `lockdown already up` → `page load gate: opened` → the old session's DID END throws the student out of the new test. Fixed separately on `main` (high priority).
- Row 668 (a client older than 2.0 refused) is still to run, with a Debug build of `v1.6.3` (the installed Release 1.6.3 obeys this Mac's managed ServerURL).

## Graph it: keyboard placement only, no typed coordinates (2026-11-13)

`docs/graph-keyboard-entry-design.md` is the record (James, 2026-11-13:
Option B). The student's board loses the typed-coordinate form; arrows,
Shift + arrow and Escape-to-leave are the keyboard model. Page script only:
it reaches 2.0+ clients with the next re-signed renderer, so run these on a
build or renderer from the merge. The slice-7 row above ("typed
coordinates") describes the board before this change.

| Steps | Expected | Result |
|---|---|---|
| **No typed entry.** A Graph it question, every tool ticked; look below the grid | No coordinate fields, tool menu or Add button; the tool bar, hint and object list are as before | ✅ 2026-11-17 staging, student test Mac (client v2.0.3, renderer v1794936974) |
| **Arrows + Enter.** Tab to the board; arrows to (2, 3); Point; Enter | The ring moves one snap step per press; a point at (2, 3); the list reads "point (2, 3)" | ✅ 2026-11-17 staging, student test Mac (client v2.0.3, renderer v1794936974) |
| **Shift + arrow.** A board at snap ½, grid 1; Shift + → twice from (0, 0) | The ring jumps one grid line per press, to (2, 0) | ✅ 2026-11-17 staging, student test Mac (client v2.0.3, renderer v1794936974) |
| **Two-point tool.** Line: Enter at one point, move, Enter at another | First Enter: the first point ringed and the hint asks for the second; second Enter: the line drawn and listed | ✅ 2026-11-17 staging, student test Mac (client v2.0.3, renderer v1794936974) |
| **Escape twice.** Line: Enter, then Escape; Escape again | No first-point ring and "Cancelled." announced to screen readers (it is not shown on screen); the second Escape puts focus on the Line tool button (VoiceOver reads it) | ✅ 2026-11-17 staging, student test Mac (client v2.0.3, renderer v1794936974); "Cancelled." heard under VoiceOver in the VoiceOver row |
| **Edges.** Hold an arrow, and Shift + arrow, past each edge | The ring stops at the edge; the page doesn't scroll | ✅ 2026-11-17 staging, student test Mac (client v2.0.3, renderer v1794936974) |
| **VoiceOver** (James; if run on the Mac where Claude runs, quit Claude first — VoiceOver method). Tab to the board, move, place a circle, Remove it; Line, Enter, Escape | The label is read (extent, keys incl. Shift and Escape); each move speaks "(x, y)"; placing speaks the object; Remove buttons are named and "Cancelled." is spoken | ✅ 2026-11-17 staging, student test Mac (client v2.0.3, renderer v1794936974) (on a separate test Mac, so Claude stayed open) |
| **Resume an old answer.** An attempt saved with a typed answer before the change | The objects are back on the board and can be removed | N/A 2026-11-17: no attempt with a typed answer from before the change exists on staging |
| **Teacher key board** (design tool). A Graph it question's key | The coordinate fields are still there; a typed key point saves | ✅ 2026-11-17 staging design tool (Claude): (2, 3) typed into the key, still there after a reload |

## Ending-session race (next client release, 2026-10-24)

Found on James's real-session hand-run 2026-10-24 (Debug, local server):
after a hand-in with no instant feedback, "Back to your tests" pressed
before `DID END` left at once; the student joined another test, its
`begin()` was a no-op against the still-ending session, its page was drawn
under that session, and that session's `DID END` threw the student out.
Fix: `BackToTests` waits for `DID END` after every hand-in (with no feedback
it then goes home on its own), and `beginLockdown()` never opens the gate
when `begin()` started nothing. Real AAC sessions, Debug build, James at the
client.

| Check | Expected | Result |
|---|---|---|
| **No feedback: hand in, press Back to your tests at once, open another test.** Assessment with instant feedback off | The page shows "Finishing your secure session…" (no second press needed); at `DID END` the client goes to "Your tests" (stderr `waiting for DID END, then leaving` → `lockdown DID END` → `leaving the attempt screen, as asked`); the next join logs its OWN `lockdown begin() called` → `DID BEGIN` → `page load gate: opened`, and no `secure session ended without a hand-in` follows | ✅ 2026-10-24 ~15:23–15:45, throwaway Debug build of the `graphing-calculator` branch (`8fe60f66` / `a5b9c1a0`) with `a00ae8de` merged in, uncommitted, against local dev; real AAC sessions; evidence is James's terminal stderr. Three times (graphing; scientific with feedback off, after a pass back; four-function), each: `back to your tests pressed (in-page) while the secure session is still ending — waiting for DID END, then leaving` → `handed in: showing the finishing-secure-session notice` → `lockdown DID END` → `secure session ended after a hand-in — leaving the attempt screen, as asked` → next join → its own `lockdown begin() called` → `DID BEGIN` → `page load gate: opened`; no kick-out |
| **Feedback on: hand in, press Back to your tests at once.** | "Finishing your secure session…" shows, then the results page at `DID END`; its Done goes to "Your tests" | ✅ 2026-10-24 evening, same build, a FRESH attempt (never passed back) with instant feedback = score: `handed in — instant feedback received (score)` → `lockdown ending: hand-in confirmed` → `lockdown end() called` → `back to your tests pressed (in-page) while the secure session is still ending — waiting for DID END; the results page shows then` → `handed in: showing the finishing-secure-session notice` → `lockdown DID END` → `instant feedback: showing the results page (score, 0 rows)` → Done → `back to your tests pressed (in-page) — leaving the attempt screen` → Your tests. (An earlier run the same afternoon was ◐: the press came only after the results page.) |
| **Press after `DID END`.** Hand in, wait for the handed-in page, then press its Back to your tests | Goes home at once, as before | ✅ 2026-10-24, same build: `DID END` → `handed in: showing the handed-in page (no instant feedback)` → `back to your tests pressed (in-page) — leaving the attempt screen` |
## Ending-session race — server-side stopgap (renderer, 2026-10-24)

The served renderer no longer adds "Back to your tests" beside "Handed in."
(the button that let a student leave before `DID END` and join another test
under the still-ending session). The status now reads "Handed in. Finishing
your secure session…"; the shell's own handed-in / results page replaces it
at `DID END` and is the way home. Reaches v2.0.0 clients with the next
production deploy (the renderer is re-signed); clients before 2.0 keep
their bundled page. Real AAC sessions, v2.0.0 client, James at the client.

| Check | Expected | Result |
|---|---|---|
| **No feedback: hand in.** v2.0.0 client, renderer from this change | "Handed in. Finishing your secure session…" with NO Back to your tests button; at `DID END` the handed-in page replaces it, and its button goes to "Your tests"; the next join logs its own `lockdown begin() called` → `DID BEGIN` → `page load gate: opened` | ✅ 2026-10-24 evening, a Debug build of `0e197d31` (the stopgap branch = `main` + this change) against local dev on a fresh sitting, signed in as `<demo-student-A>` by token; the page is the app's bundled copy (`renderer: bundled (Debug fallback) — the bundle names no renderer`), byte-identical to the served renderer per `check-extraction.sh` — a dev-signed renderer is not served by a local server, and the production key signs only `main`. Real AAC session; James at the client, by eye and stderr. No button beside "Handed in." (James); stderr `handed in` → `hand-in confirmed` → `end() called` → `DID END` → `showing the handed-in page (no instant feedback)` → `back to your tests pressed (in-page)` (the handed-in page's button) — no in-page press before `DID END`; the next join (graphing, 5 items) logged its own `begin() called` → `DID BEGIN` → `page load gate: opened` (that session was then ended with the emergency control, the ordinary no-hand-in path) |
| **Feedback on: hand in.** | Same notice, no button; the results page at `DID END`; its Done goes to "Your tests" | ✅ 2026-10-24 evening, same build and student, a fresh attempt with feedback = score: no button beside "Handed in." (James); `handed in — instant feedback received (score)` → `hand-in confirmed` → `end() called` → `DID END` → `instant feedback: showing the results page (score, 0 rows)` → Done → `back to your tests pressed (in-page) — leaving the attempt screen` |
| **Stranded: `DID END` never arrives after a hand-in.** Debug build of this branch with `SECURE_TEST_SIMULATE_LOCKDOWN=hangs` (end() is accepted and never answered), any server-delivered test; hand in (review on #85, 2026-10-24) | "Handed in. Finishing your secure session…" with no in-page button; the titlebar End secure session control is still there; stderr `still waiting for DID END after 10s (grace 20s)` → `lockdown did not confirm within 20s — unrecoverable` → `lockdown UNRECOVERABLE — exiting` (exit 70, with its `errors.log` line); the `handed in` line precedes the end, so the hand-in is recorded — check the teacher side shows it handed in. Not stranded past the grace — the same bound as before this change, when the in-page button only left the screen with the Mac still locked | NOT RUN |

## Bundle fetch refused 409 (server SEC-01, next client release, 2026-10-25)

The server (PR #94, SEC-01) now refuses the delivery bundle with 409
`sitting_closed` for a closed sitting and 409 `attempt_submitted` for a
handed-in attempt. The client fetches the bundle right after flushing any
answers spooled while a sitting was closed, so a teacher's Close session or
Hand in during that flush lands here. Before this change both read as
`BUNDLE FETCH FAILED` + a `bundle_fetch_failed` error event + "This test
could not be opened." The window is narrow (seconds); the rows below widen
it by closing / handing in while "Loading your test…" shows. No secure
session is begun in either case.

| Check | Expected | Result |
|---|---|---|
| **Close the session while the test loads.** Student presses Resume; teacher presses Close session on the Monitor before the test page draws | stderr `bundle refused: the sitting is closed — not starting the secure session` → `sitting closed: the server refused the test for this attempt …`, then the student is sent home told (the Row CS path); the teacher's timeline gets `sitting_closed` with `via: "bundle"`; no `BUNDLE FETCH FAILED`, no `bundle_fetch_failed` in `errors.log` | ✅ 2026-10-25 evening, a Debug build of `f5c0567b` (simulated lockdown) against local dev, a demo student signed in by token, James at the client. **Forced:** the server refuses a closed sitting's bundle only after its 10 s close grace (`SITTING_CLOSE_GRACE_SECONDS`), and the 5 s peek poll reports the close first (an earlier try took the peek path), so a scratchpad proxy in front of the server pressed Close through the Monitor's API when the delivery GET arrived, held that GET 12 s and held peek polls until it was answered — a stalled network. Delivery → 409; stderr `bundle refused: the sitting is closed — not starting the secure session` → `sitting closed: the server refused the test for this attempt (teacher closed the session, or it expired)` → `sitting closed (bundle) — ending the secure session` → home; no `begin()`; timeline `sitting_closed` `{"via": "bundle"}`; no `BUNDLE FETCH FAILED`. Without the forcing this path is near-unreachable — the client branch is a safety net |
| **Hand in from the Monitor while the test loads.** Same, but the teacher presses Close session and then Hand in on the student's row (Hand in is refused, 409 `session_open`, while the sitting is open and time remains) | stderr `bundle refused: the attempt is already handed in — not starting the secure session` → `attempt already handed in on arrival — no secure session, back to Your tests`; the student is on "Your tests" with a sheet carrying the join's handed-in line; no `bundle_fetch_failed`, and no further peek or countdown lines for that attempt | ✅ 2026-10-25 evening, same build and set-up; the proxy pressed Close then Hand in (both 200) when the delivery GET arrived, no hold. Delivery → 409; stderr `bundle refused: the attempt is already handed in — not starting the secure session` → `attempt already handed in on arrival — no secure session, back to Your tests`; no `begin()`, no `BUNDLE FETCH FAILED`, no peek or countdown lines for that attempt after; "Your tests" with the handed-in sheet (James, by eye) |

## Corrections mode in the test page (row U-25 slice 3c, branch `feat/bulk-pass-back`, 2026-11-02)

`docs/bulk-pass-back-and-corrections-design.md`, D-8 / D-21…D-27. The page
draws `corrections` from the bundle: a note above each marked question
("✓ Correct last time", "◐ Partly correct last time", "✗ Not correct last
time") and, on a locked question, "✓ Correct — locked" with the answer
read-only. It reaches a student only after slice 3d sets the renderer floor
and the renderer from this change is signed and current, so these rows run
after that deploy, with the design tool's rows 902–920. Real AAC sessions,
v2.0+ client, James at the client. VoiceOver rows follow the VoiceOver
testing method (quit or hide Claude first; steps written beforehand). None
of these rows has been run: the build session drove the page only in the
JavaScriptCore harness (`RendererCorrectionsTests`).


**Still not run (2026-11-04).** The server sends these fields only to a
named, signed served renderer at or above the floor. Production has one
(`v1793688298`, deployed 2026-11-02) but serves it only to a signed-in
student; a local dev server has none unless a renderer is signed with the
Touch ID key, so a local Debug run would show the page without the panel and
prove nothing. These rows need James: a real session on a second Mac
against production with a demo student, or a locally signed renderer.
| Check | Expected | Result |
|---|---|---|
| **Marks only.** A demo test with a multiple-choice, a short answer and an essay; `<demo-student-A>` hands in one right, one wrong, the essay scored partial; pass back with **Show right/wrong** | Each question shows its note above the stem, glyph and words; every answer can still be changed and saves | ✅ 2026-11-09, signed v2.0.3 in a real AAC session on production (served renderer v1793688298): ✓ on the multiple-choice, ✗ on the short answer, ◐ on the essay (scored 0.5 of 1); the corrected short answer and the edited essay both saved (the short answer re-scored 1/1, the essay back in the queue) |
| **Locks only.** Same student, pass back with **Lock correct answers** only | The right question shows "✓ Correct — locked"; its choices can't be clicked or reached with Tab; the others show no note and stay editable | ✅ 2026-11-09, same build and session setup: the multiple-choice and the short answer (both 1/1 by then) showed locked; the essay (unscored) did not lock, and hand-in went through; the locked answers were unchanged on the server |
| **Both.** Pass back with both boxes | Notes on every scored question; the full-credit one locked, the partial essay editable | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: `<demo-student-A>` passed back with both boxes — ✓ / ✗ / ◐ notes on every scored question; the multiple-choice, fill-in-the-blank and graph (full credit) showed "✓ Correct — locked"; the wrong short answer and the partial essay stayed editable |
| **Locked fill-in-the-blank and essay.** A test whose fill-in-the-blank and essay earned full credit; lock them | The blanks' dropdowns / boxes in the sentence are disabled; the essay text is readable but can't be typed in or formatted | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: `<demo-student-B>` at full credit on every question — the blanks' dropdown and box disabled; the essay readable, not typeable or formattable |
| **Locked graph answer.** A graph question with full credit, locked | The board shows the answer; clicking or dragging changes nothing; Tab may still reach the board — record what happens (the page refuses to save it either way) | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: clicking and dragging changed nothing. **Tab still reaches the board** (recorded as the row asks) |
| **Contrast sets.** Each contrast set (system default, dark, high contrast) with marks showing | The ✗ note in that set's danger colour, every note readable at 4.5:1 or better | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: default, Reverse Contrast and Black on White (set as `<demo-student-A>`'s Color Contrast support; the test must allow it). Every note readable. **Finding:** in Reverse Contrast the ✗ note's `--danger` `#ffdada` (14.9:1 on the panel) reads as near-white and its 45 % border nearly vanishes — passes, but not clearly "wrong"; queued for the next client release as `#ff8a8a` (8.45:1) with a full-strength border |
| **Contrast sets, after the fix.** Reverse Contrast and Yellow on Black with a ✗ note showing; then Yellow on Blue; then the default set and Black on White | Dark grounds: the ✗ note reads clearly red (`#ff8a8a`, 9.25:1 on black). Yellow on Blue keeps `#ffdada`. Every set, light ones included, now draws the note's border in full `--danger` (intended: on the light sets a dark red `#7f1d1d` border where it was a 45 % tint) | ◐ 2026-11-30 — v2.0.4 Release from `~/Applications`, real AAC sessions on production (James), Reverse Contrast only (set as a test exception on `<demo-student-A>`, after a pass back with Show right/wrong): the ✗ note read clearly red with a full border ✅. Yellow on Black, Yellow on Blue, default and Black on White not run |
| **VoiceOver.** Navigate to a marked and a locked question | VoiceOver reads the note's words ("Not correct last time", "Correct — locked") without the glyph name, then the stem; the locked answer is read as dimmed / unavailable, its text still read | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: VoiceOver reads "Correct — locked, note" / "Not correct last time" / "Partly correct last time" in words; the stem follows on the next VO-Right (VoiceOver reads one element at a time — VO-A reads on). Tab skips a locked question's choices; VO-Right still reaches and reads them |
| **Older client.** A 1.x client (if one remains) on the same passed-back attempt | No notes, nothing locked, every answer saves (D-27) | N/A 2026-11-13 — no 1.x client remains to test with |
| **Paged layout.** The same test with the paged layout | Notes on each question page; the page strip and review page are unchanged (marks are not shown there) | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: notes on each question's page; page strip and review page unchanged |

## Scorer feedback in the test page (competency assessments slice 7, client half, branch `feat/cba-feedback-panel`, 2026-11-02)

`docs/competency-assessment-design.md` §Release and results, D-16. The page
draws `revision_feedback` from the bundle: on the question being revised, a
read-only "Scorer feedback" panel between the question and the answer — a
row per rubric criterion ("Claim: Meets", then the scorer's rationale under
it) and the scorer's note last ("Note: …"). It reaches a student only after
the server slice emits the field behind a renderer floor and a renderer from
this change is signed and current, so these rows run after that deploy.
Real AAC sessions, v2.0+ client, James at the client, a demo competency
assessment passed back as Needs Revision for `<demo-student-A>` with
feedback typed on every criterion and an overall note. VoiceOver rows follow
the VoiceOver testing method (quit or hide Claude first; steps written
beforehand). None of these rows has been run: the build session drove the
page only in the JavaScriptCore harness (`RendererRevisionFeedbackTests`).


**Still not run (2026-11-04).** The server sends these fields only to a
named, signed served renderer at or above the floor. Production has one
(`v1793688298`, deployed 2026-11-02) but serves it only to a signed-in
student; a local dev server has none unless a renderer is signed with the
Touch ID key, so a local Debug run would show the page without the panel and
prove nothing. These rows need James: a real session on a second Mac
against production with a demo student, or a locally signed renderer.
| Check | Expected | Result |
|---|---|---|
| **Panel shows.** `<demo-student-A>` rejoins the passed-back attempt | The final-response question shows "Scorer feedback" under its stem and above the answer: one row per criterion (name: level, rationale under it), the note last; the scorer's line breaks kept; nothing in the panel can be clicked into, typed in or reached with Tab | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: `<demo-student-A>` scored Needs Revision (3/2/2) with a rationale per criterion and an overall note — panel under the stem, one row per criterion, note last, line breaks kept, nothing clickable or reachable with Tab. **Finding:** the scoring queue has no field for a per-criterion rationale (it always sends `""`), so only an AI proposal can carry one; the rationales for this run were posted through `POST /api/responses/:id/score` |
| **Only that question.** Same attempt, any other question | No panel; the question looks as it did before the pass back | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: no panel on Q1 |
| **Beside a rich-text essay.** The final response is an essay with "Let students format their answer" on | The panel sits above the formatting toolbar, not inside the box; typing, formatting and saving work as before; a long rationale wraps inside the panel rather than widening the page | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: panel above the toolbar; the long Claim rationale wrapped inside the panel; typing and formatting worked |
| **Paged layout.** The same assessment with the paged layout | The panel is on that question's page only; the page strip and review page are unchanged | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: panel on Q2's page only; page strip and review page unchanged |
| **Zoom.** Session › Zoom In (Cmd-=) to the ceiling (3×) and back to Actual Size | The panel's text scales with the page, stays inside the content column, and nothing overlaps the answer box | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: Cmd-= / Cmd-0 and trackpad pinch (the zoom items are in the **Session** menu — the row said View) |
| **Contrast sets.** Each contrast set (system default, dark, high contrast) | Panel text, heading and left border readable at 4.5:1 or better on the panel background; no hard-coded colour shows through | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: default, Reverse Contrast, Black on White |
| **VoiceOver.** Navigate into the question with VO-arrow and by the rotor's Landmarks / Headings | "Scorer feedback" is listed as a region and a heading; inside it VoiceOver reads "list, N items", then each row's "Name: level" and its rationale, then the note; markup typed by the scorer (e.g. `<b>`) is read as the characters typed | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: each row's "Name: level" then its rationale on VO-Right; the typed `<b>` read as the characters; VO-Cmd-H lands on the "Scorer feedback" heading. The rotor opens from the keyboard but not with the trackpad gesture in a secure session; the landmark listing was not separately confirmed |
| **Answer still saves.** Revise the essay and hand in | The revised answer saves and the hand-in goes through; the teacher side shows no new response for the panel | ✅ 2026-11-13, staging (served renderer 1794280796), client v2.0.3, real AAC session on the student Mac: the revised essay saved to the same response and returned to the scoring queue; hand-in went through |
| **Older renderer.** A served renderer from before this change (if the floor is not yet set) | No panel, the page exactly as before; the server should not have sent the field at all (renderer floor) | N/A 2026-11-13 — staging and production both serve renderers above the floor; none older remains |


**Run 2026-11-13 on staging (both sets above).** Fixtures were made-up
bundles imported through `POST /api/assessments/import`; the demo accounts
come from the staging roster seed. Findings from the run:

- **Graph answers could be typed.** The typed `(x, y)` fields let a student
  place a point without reading the grid — removed for students in PR #213
  (arrow keys place points; `docs/graph-keyboard-entry-design.md`).
- **No per-criterion rationale in the scoring queue.** A teacher scoring by
  hand cannot write the rationale the Scorer feedback panel shows; only AI
  proposals carry one. Open.
- **"Allowed on this test" is locked while published.** Giving a student an
  accommodation mid-assessment needs unpublish → tick → publish. Open.
- **Reverse Contrast ✗ note too pale** (see corrections Contrast sets) —
  fixed for the next client release (`#ff8a8a` on the black grounds, full
  border); hand-check row "Contrast sets, dark grounds (after the fix)".
- **Assign search** finds `<demo-student-A>` by first name alone but not
  by first and last name together. Minor, open.

## Answer changed mid-send; answer-write timeout (next client release, branch `fix/spool-mid-send-change`, 2026-11-04)

The answer spool now deletes a sent row only if it still holds the payload
that was sent, and runs flushes one at a time, so an answer changed while
the previous version is uploading is neither lost nor overwritten by the
older one (`ResponseSpoolMidSendTests`). Answer PUT/DELETE give up after
20 s without a byte instead of the system's 60 s, so one write stuck on a
dead connection holds hand-in for at most that long; the write stays
spooled and the next flush retries it (`AnswerWriteTimeoutTests`). The
interleavings were reproduced only with a fake transport; these rows check
them over real sockets.

**Method (changed 2026-11-09).** The rows first called for Network Link
Conditioner in a real AAC session. It needs installing on a Mac where the
maintainer has no admin rights, and the rows change the throttle mid-test,
which lockdown should prevent. So the first four rows run on a Debug build
with simulated lockdown (`SECURE_TEST_SIMULATE_LOCKDOWN=1`,
`SECURE_TEST_SERVER=http://localhost:3012`) against the local dev server,
through a local TCP proxy that listens on :3012 (where the client points)
and forwards to the dev server on :3000, with these modes:

- **normal:** passes bytes through, and closes any connection that lost
  bytes in a stall.
- **slow:** holds every chunk 5 s in each direction, in order.
- **arm:** passes bytes through until the next HTTP PUT, then switches to
  stall.
- **stall:** discards every byte and answers nothing.

This covers real sockets and the app's real timers, not a real Wi-Fi link
or real lockdown. The last row runs in a real AAC session on the packaged
build.

**Run 2026-11-09** (Debug build of `origin/main` `fca1cef9`, the local
`_demo` database, two fictional demo students launched with minted tokens,
James at the client, Claude on the proxy and the server side). Rows 1–4
pass. **Proxy artifact, fixed during the run:** at first the proxy closed a
connection as soon as the server closed its keep-alive, cutting off replies
still held by slow mode. The client logged 8 `-1017 cannot parse response`
errors on event and peek requests, never on an answer write, and 2 events as
`event_not_delivered`. After the fix (close only once both directions'
queues drain) none recurred.

| Check | Expected | Result |
|---|---|---|
| **Change mid-send.** Proxy on slow; type a short answer, wait for the proxy to log the PUT, change the answer, then set the proxy to normal | The teacher's view shows the CHANGED answer, not the first; the client log shows no answer dropped | ✅ 2026-11-09: the server kept "second answer", and the revision history shows "first answer" before it; the second PUT went out after the first finished (flushes one at a time); no answer dropped |
| **Rapid edits under throttle.** Proxy on slow; edit one answer several times over a minute, then set the proxy to normal and hand in | Hand-in goes through; the teacher's view shows the last version typed | ✅ 2026-11-09: three PUTs under slow; the server held the last version typed, with four earlier versions in its revision history; hand-in went through |
| **Stuck write at hand-in.** Proxy on arm; type an answer so the autosave's PUT trips the stall; click Hand in after ~5 s | Hand-in is refused ("answers still unsent") within about 40 s (estimate) of the stuck write starting (its 20 s, then hand-in's own retry of it, 20 s), not two minutes; the answer is still on the Mac | ✅ 2026-11-09: stuck write at 0 s; Hand in at +5 s sent its own write of the answer, which also stalled; `submit refused: 1 answers still unsent` at +25 s; the spool still held the answer and the server had none. Faster than the 40 s estimate, because hand-in's write did not wait for the stuck one |
| **Recovers.** Set the proxy to normal and hand in again | Hand-in goes through; the teacher's view shows the latest answer | ✅ 2026-11-09: proxy back on normal; hand-in went through at once, and the attempt is submitted with the answer typed in row 3 |
| **Normal network.** Real AAC session, packaged build, no proxy; answer every question and hand in | Unchanged from before: autosave and hand-in feel as fast as they did | ✅ 2026-11-09 (in part): three real AAC sessions on the signed v2.0.3 against production each began, saved, handed in and ended (`DID END`), with no refusals or client errors logged; speed was not rated separately |

## Working-time clock slice 4 — waiting for "Let back in" (2026-11-26)

Needs the dev server (or staging) at server `a8f309e1` or later, a test set
to the working-time clock (Settings → Clock), an open sitting and a demo
student. The refusal comes at the bundle fetch, before begin(), so the wait
itself holds no secure session; rows 1–3 can run simulated, row 4 locks the
Mac. Core logic (`RejoinWait`, `JoinErrorCopy`) is covered by
`RejoinWaitTests`.

| Check | Expected | Result |
|---|---|---|
| **Asks to come back.** Join, answer one question, quit the app; wait over a minute; relaunch and open the test again | The page reads "Your teacher needs to let you back in." / "Ask them, then this will open on its own."; no secure session begins; the log shows `rejoin: waiting for the teacher's Let back in`; the teacher's Monitor shows "Asks to continue" | ❌ then ◐ 2026-11-30 — v2.0.4 Release from `~/Applications`, real AAC sessions on production (James). First pass (sitting 1): the notice appeared, then about 14 s after each refusal the retry was admitted with no Let back in — a server bug (the 5 s peek poll ticked the clock, and the gate read a fresh tick as a reload). Fixed by #277/#278, deployed `3d003096`. Second pass (sitting 2): the notice held 19 min; the Monitor showed "Asks to continue". The log line was not captured (launched from Finder), so ◐ until it is |
| **Opens on its own.** Teacher presses Let back in | Within about 10 s the test opens (secure session begins) without the student pressing anything; the saved answer is back | ◐ 2026-11-30 — v2.0.4 Release from `~/Applications`, real AAC sessions on production (James): `rejoin_approved` 15:29:14 → `lockdown_begin` 15:29:28, no press; again on sitting 3. The saved answer was not checked separately, so ◐ until it is |
| **Stops asking.** Repeat row 1 and leave it 10 minutes without Let back in | The page changes to "Your teacher hasn't let you back in yet." / "…then open the test again from Your tests."; no secure session; Let back in then re-opening from Your tests opens the test | ✅ 2026-11-30 — v2.0.4 Release from `~/Applications`, real AAC sessions on production (James): the give-up notice appeared after 10 min; re-opening showed the waiting notice again and Let back in opened the test |
| **Real session.** Row 1–2 on the packaged build | Same as rows 1–2; `DID END` at hand-in as usual | ✅ 2026-11-30 — rows 1–3 above ran on the packaged build; `DID END` not read (no log captured) |
| **Waiting is not test time** (server #279, deployed `94529f48`). Note the Monitor's "used" when the waiting notice appears and again a few minutes later | "used" does not grow while the student waits | ✅ 2026-11-30 — v2.0.4 Release from `~/Applications`, real AAC sessions on production (James), sitting 3: 21 of 45 min used at the notice and still 21 after about 3 min. Before #279 the same wait added ~17 min (sitting 2: 1244 s used, under 2 min in the test) |

## A way home from the no-session failure notices (2026-11-26)

Client release queue item 3. "This test could not be opened." and the rejoin
give-up notice now carry an in-page "Back to your tests" button (posts on
`home`, like the results page's Done). Both come before any secure session.
Core logic (`NoticeHomeButton`) is covered by `NoticeHomeButtonTests`.

| Check | Expected | Result |
|---|---|---|
| **Give-up notice.** Let the 10-minute rejoin wait run out (slice 4 row 3), then press "Back to your tests" | The student lands on Your tests; the log shows `back to your tests pressed (in-page) — leaving the attempt screen` | ✅ 2026-11-30 — v2.0.4 Release from `~/Applications`, real AAC sessions on production (James): landed on Your tests. The log line was not captured |
| **Keyboard.** On the same notice, press Return without touching the mouse | Same as the press: the button has focus on arrival | Not confirmed 2026-11-30 — asked for in the run, not reported |
| **Could not be opened.** Stop the dev server after the join, before the test loads (or otherwise make the bundle fetch fail), then press the button | "This test could not be opened." shows the button; the press lands on Your tests | |
| **Not during a session.** Watch "Loading your test…" and "Still starting the secure session…" | No button on either | |

## CBA page flow — page break and answer sources (2026-12-01)

Branch `feat/cba-page-break-answer-sources`. A question in an inline or
side_by_side set can start a new page (paged layout), the set's stimulus and
sources showing on every page; a set can show the student's own answers to
other essay / short-text questions of the test as extra, read-only source
tabs. Served-renderer change only — no new client field, no version floor.
The harness (`RendererPageFlowTests`) covers the page split, labels, the
single travelling pane, the Beside / Above choice across pages, the answer
tabs' order and keyboard model, live text from another page, plain / rich
essays, escaping and "Nothing written yet."; it cannot prove layout, focus as
WebKit draws it, or VoiceOver. Needs the dev server (or staging) at this
branch's server commit and a paged test with a side_by_side set over three
questions, the third ticked "Start a new page here", and the set's stimulus
card listing question 1 (short answer) and the set's first essay as answer
sources.

| Check | Expected | Result |
|---|---|---|
| **Two pages, one stimulus.** Wide window (≥ 1100 px); open the set's first page, then Next | The strip shows "2–3" then "4"; both pages show the sources on the left and only their own questions on the right; the stimulus does not flash or scroll oddly on the turn | |
| **Inline set.** Same test with the set switched to "Shown above its questions" | The stimulus sits above the question on both pages of the set; nothing is duplicated | |
| **Narrow window.** Below 1100 px | Unchanged from before: a passage page, then a page per question with "Show the sources" | |
| **Answer tab, live.** Type in question 1 (no Tab-out), go to the set's second page, open the answer tab | The tab shows what was just typed, as plain text; a rich essay's paragraphs and list items show one per line | |
| **Empty.** Open the answer tab of a question not yet answered | "Nothing written yet." in the muted italic style | |
| **VoiceOver on the tabs.** VO on (quit or hide Claude first — see the VoiceOver testing method); move through the strip with the arrow keys, then into the answer panel | Each answer tab is announced as a tab "n of m" after the content sources; the panel reads the answer text; Tab still makes the strip one stop | |
| **Autosave unaffected.** Write in the set's essay for over 30 s without leaving the field, watch the host log | Autosave posts on its usual 5 s / 30 s rhythm; switching answer tabs posts nothing | |
| **Hand-in.** Finish the test | Every answer (including those shown in answer tabs) is saved once; the review page lists the set's pages under their own labels | |
| **Instructions page (P-1).** Give the test "Before you begin" text on the Settings tab with **bold**, _italics_, two lines and `$x^2$`; open it in the client (paged) | The first page is "Before you begin", labelled "Start" in the strip with no answered mark; the text shows bold, italics, the line break and typeset math; Previous is off; Next goes to Question 1; the review page does not list it | |
| **Instructions, scroll.** Same test switched to one scrolling page | A "Before you begin" section with the same text sits above question 1 | |
| **Instructions, VoiceOver.** VO on (quit or hide Claude first); open the test | Focus lands on the "Before you begin" page label; VO reads the instructions text; the strip's "Start" button is announced as "Before you begin" | |
| **Instructions, accommodations.** A student with a contrast set, zoom and an optional font; then one with read-aloud for items | The instructions take the contrast colors, zoom and font like a stem; with read-aloud, a Speak control above the text reads it | |
| **Instructions, older client.** A client from before this change (if one is to hand) on the same test | The test opens normally with no instructions page | |

## Rubric as a matrix (rubric matrix slice 2, 2026-12-06)

The visible rubric under an essay is now a criteria × levels table (levels
lowest to highest points, left to right), a port of the design tool's
`lib/rubric/matrix.ts`. `swift test` covers the grid's content; these rows
cover how it looks and reads. Use a test with three essays whose rubrics are
visible during the test: an analytic rubric with four levels on two criteria
and two levels on a third, a single-point rubric, and a holistic rubric.

| Check | Expected | Result |
|---|---|---|
| **Analytic.** Open the first essay | A bordered table under the answer box: "Criterion" then the level names across the top, highest on the right; the two-level criterion's cells sit in the two right-hand columns, the left two empty; columns whose labels differ have a blank header and each cell starts with its level name | ✅ 2026-12-06, real Mac, SecureTest 2.0+, renderer v1796578387 (production) |
| **Single point.** Open the second essay | Columns Concerns, Target, Advanced; only Target has text (points and descriptor) | ✅ 2026-12-06, real Mac, SecureTest 2.0+, renderer v1796578387 (production) |
| **Holistic.** Open the third essay | One row, the levels as columns | ✅ 2026-12-06, real Mac, SecureTest 2.0+, renderer v1796578387 (production) |
| **Narrow window / zoom.** Shrink the window, or a student with the largest zoom | The table scrolls sideways inside its own box; the page itself does not scroll sideways | ✅ 2026-12-06, real Mac, SecureTest 2.0+, renderer v1796578387 (production) |
| **Contrast sets.** A student with Yellow on Black, then Reverse Contrast | Borders, header shading and points text follow the contrast set; nothing is unreadable | ✅ 2026-12-06, real Mac, SecureTest 2.0+, renderer v1796578387 (production): Yellow on Black and Reverse Contrast |
| **VoiceOver.** VO on (quit or hide Claude first — see the VoiceOver testing method); move through the table with VO's table navigation | VO announces a table; moving across a row reads the column header (level) with each cell, and moving down reads the criterion name | ✅ 2026-12-06, real Mac, SecureTest 2.0+, renderer v1796578387 (production), VoiceOver on the student Mac |

## What takes focus in a real session (2026-12-15)

A student's timeline showed nine "Left the test window" departures in one
sitting, some of 0–6 seconds, without the secure session ending. These rows
find out what causes one. Real AAC session, shipped client 2.0.4, a staff
MacBook Air (M4, macOS 26.7.3) signed in as `<demo-student-A>` (production,
a practice-style one-section sitting). A logger beside the app recorded the
front app, sleep, wake and screen lock; during the session it saw no front
app at all ("none"), but did see sleep and lock. Before each step the
tester typed its number into the essay.

| Check | Expected | Result |
|---|---|---|
| **F1–F12**, then the same with fn held | No departure | ✅ 2026-12-15, two runs: no departure |
| **fn/globe** tapped, then twice; **Command-Space** held (Siri) | No departure | ✅ 2026-12-15, two runs: no departure |
| **Three-finger swipe** up and sideways; **Command-Option-Escape** | No departure | ✅ 2026-12-15, two runs: no departure |
| **Control-Command-Q** (lock screen), unlock after a minute | A departure for the time locked | ⚠️ 2026-12-15: no departure in either run; whether the lock took effect inside the session was not noted |
| **Touch ID key**, tapped once | No departure | ✅ 2026-12-15: nothing visible changed, no departure |
| **Lid closed** a minute, reopened, unlocked | One departure for the time closed | ✅ 2026-12-15: Mac slept and locked at 10:10:38, the login window came to the front, SecureTest returned at unlock — one departure, 10:10:38–10:12:04, matched to the second |
| **Dock plugged in** mid-session, unplugged after 20 s | The test stays visible | ⚠️ 2026-12-15: on plugging in, the laptop screen showed only the app's gray background and the external monitor nothing — the test was invisible until the dock was unplugged, when it came back at once. No departure. Noted, not fixed (James) |
| **First run, around step 30** | — | ❌ 2026-12-15 ~9:52: the screen went black with the cursor still moving; re-plugging the dock did not bring it back; a forced shutdown was needed. The server logged one departure, 9:54:48–9:56:25, and no session end. Not reproduced in the second run; cause unknown |

**Student MacBook Neo, same day** (shipped client, district student
profile, `<demo-student-A>`, server record only — no logger):

| Check | Expected | Result |
|---|---|---|
| **Lock key** tapped, then the trackpad at once / after 3 s / after 10 s; **lid** shut and reopened at once, after 5 s and after 20 s | One departure each, matching the student's short ones | ✅ 2026-12-15: departures of 2, 4, 4 and 14 seconds, each followed by an extra "Back in the test" line — the same pattern as the student's timeline. No password was asked for at any point, even after 20 s with the lid shut. Not every step produced its own departure, and the tester's step times were not matched one to one |

Open items, each with its next step:
- **Black screen, forced shutdown (❌):** repeat steps 29–32 on the student
  MacBook Neo with the dock unplugged throughout; if it recurs, note the step and
  wait two minutes before forcing a shutdown.
- **Control-Command-Q (⚠):** repeat and note whether the lock screen
  appeared inside the session; the next client's `focus_regained` cause
  ("lock") will also show it.
- **Dock hides the test (⚠):** noted, not fixed (James, 2026-12-15).
- **Which MacBook Neo action made which departure:** repeat one action at a time
  with the time noted; the next client reports the cause itself.

**Student MacBook Neo, afternoon, one action at a time** (same Mac and
profile, `<demo-student-A>`, a new sitting that resumed the morning's
attempt; the teacher's Monitor read after each step, server record only):

| Check | Expected | Result |
|---|---|---|
| **Lid** shut 10 s, reopened | One departure | ❌ 2026-12-15 ~14:05: the test was on screen at once; no departure |
| **Lid** shut 30 s, reopened | One departure | ❌ 2026-12-15: no departure |
| **Lock key** pressed once | One departure | ❌ 2026-12-15: nothing visible changed; no departure |
| **Display slept** from inactivity, then woken | — | 2026-12-15: the test was on screen at wake; no departure, no lock screen |
| **Hand in** after the above | Session ends | 2026-12-15: a lock screen appeared right after the hand-in |

Not one action took focus this afternoon, so the morning's MacBook Neo departures
are not explained by the lid or the lock key alone. The lock screen at the
hand-in suggests macOS holds a lock request while the secure session runs
and applies it when the session ends; not established. The morning's
finding below is therefore in doubt.

**Student MacBook Neo, later the same afternoon: text tools and pop-ups**
(the attempt passed back, rejoined; the Monitor's count read after each
step). The reported attempt being matched: 8 departures, each paired with
a return (2 s to 2 min); none of the other eight students in that sitting
lost focus at the same times.

| Check | Expected | Result |
|---|---|---|
| **Look Up**: force click on a word; three-finger tap; Control-Command-D | No departure | ✅ 2026-12-15: nothing opened (Control-Command-D beeped); no departure |
| **Writing Tools**: a word selected | No departure | ✅ 2026-12-15: no Writing Tools icon or panel; no departure |
| **Emoji viewer**: fn-E; Control-Command-Space | No departure | ✅ 2026-12-15: fn-E typed "e"; Control-Command-Space beeped; no departure |
| **Notification Center**: two fingers from the trackpad's right edge | No departure | ✅ 2026-12-15: nothing opened; no departure |
| **View screen** from the Monitor | Notice only | ✅ 2026-12-15: the notice appeared; no departure |
| **AirDrop** to the MacBook Neo from a staff device | — | Not run: the MacBook Neo was not offered as a target (AirDrop likely off by profile; not checked outside a session) |

Nothing tried reproduces the reported attempt's departures. What took
focus is still unknown.

**Round 2, same MacBook Neo, ~14:53–15:00** (new sitting, the attempt rejoined):

| Check | Expected | Result |
|---|---|---|
| **Leave full screen** (green button), click the gray backdrop, click back into the test | No departure | ❌ 2026-12-15, twice: the window shrank onto the gray backdrop; clicking the gray did nothing visible; each time one clean, paired departure (11 s; then 26 s, from about the moment the window left full screen to the click back into it). Same shape as the reported attempt: one loss, one return, no extra "Back in the test" |
| **Edit menu** by mouse | — | No menu bar or Edit menu appeared |
| **Shift-Command-Q**; **Option-Command-F5** | No departure | ✅ no visible change; no departure |
| **Four-finger swipe** left | No departure | ⚠️ the first time, macOS logged the user out at once: the server got "Quit the app" (`via: terminate`) and the session ended; after signing back in to macOS, SecureTest was at its own sign-in screen, and the rejoin needed no "Let back in" (by design: only working-time tests wait for one, `lib/api/rejoinApproval.ts`). Repeated swipes did not log out again; likely a district process forcing a fresh MFA sign-in, not the swipe |

Finding: taking the window out of full screen is a student-driven,
repeatable departure that lasts until the student clicks back into the
window; it shows nothing else on screen. It fits all 17 of the reported
student's departures that day (clean pairs, 0 s–2 min, saves resuming at
the student's normal pace). Not proven to be what that student did. The one
logout during the swipe row did not repeat; likely a district sign-in
process, not the gesture. Either way a forced logout ends the session
and is logged as a quit.

Finding (morning; in doubt, see the afternoon table above): on a student MacBook Neo, the lock key or the lid sleeps the Mac and wakes
it without a password, and the secure session survives; each produces a
short "Left the test window" with a doubled "Back in the test". That
explains the student's 0–14 second departures without any other app taking
focus. The staff Mac's district profile asks for the password 1 second
after a lock (`askForPasswordDelay` = 1); the student profile was not read.

## Hardening: sign-in sheet, departure cause, return retry (next client release, 2026-12-15)

Server half first (the `focus_regained` detail and its timeline words ship
on the server; an older server stores the detail but shows no cause).

| Check | Expected | Result |
|---|---|---|
| **Student sign-in**, the full Google → ClassLink → MFA chain on a student Mac, with the district's real MFA step (it may post a form to, or open a popup on, its verification service) | Signs in as before; the log shows no "sign-in web view refused navigation" during the chain | ✅ 2026-12-15, same RC: the full Google → ClassLink → MFA chain signed in (staff MacBook Air, `<demo-student-A>`) |
| **Help / Privacy / Terms** on Google's sign-in page | Nothing opens; the sheet stays on the sign-in page. The log has `sign-in web view refused navigation to <host>` | ❌ 2026-12-15, 2.1.0 RC (`b2c19b75`) on a staff MacBook Air as `<demo-student-A>`: Help did nothing; Privacy and Terms were refused but ended sign-in ("Could not sign in. Tell your teacher."). Fixed by #344/#345; ✅ re-check 2026-12-15 on the rebuilt RC (`8207abfa`): Privacy and Terms refused and the sheet stayed on sign-in |
| **Any other link on Google's or ClassLink's pages** that leads off them (e.g. a language picker, "Learn more") | Refused if it is an ordinary link; if one still opens, note its host here — scripted links to hosts outside the denylist are a known, accepted gap (see `SignInNavigationPolicy`) | ❌ 2026-12-15, same RC: refused, but ended sign-in the same way. ✅ re-check on the rebuilt RC: refused, stayed on sign-in |
| **"Forgot email?" / "Try another way"** on Google's page | Works (stays on accounts.google.com) | ✅ 2026-12-15, same RC |
| **Choose an account / use another account** | Works | ✅ 2026-12-15, same RC |
| **Staff sign-in** (not a security-key account) | Works | |
| **Lid closed 10 s** in a real session, reopened | The timeline line reads "Left the test window … (10 sec, Mac asleep)" | ✅ 2026-12-15, same RC: one departure, "17 sec, Mac asleep" on the timeline; no password on wake (a Watch unlocked the Mac) |
| **Lock key tapped** in a real session (MacBook Neo) | If a departure is logged, it reads "… screen locked" or "… Mac asleep" | 2026-12-15, same RC on the Air: nothing visible, no departure |
| **Another departure with no sleep or lock** (if one can be produced) | No cause in brackets — just the time away | |
| **Network off during a return, then on** | The return arrives on retry; the departure is not left open | |
| **Green button** during a real session (move the pointer to the top edge) | The green button is greyed out; no "Exit Full Screen" | ✅ 2026-12-15, same RC: greyed out |
| **Control-Command-F** during a real session | The window stays full screen; no departure | ✅ 2026-12-15, same RC: stayed full screen (a beep); no departure |
| **After the session ends** (hand in or End secure session) | The green button works again; leaving full screen is allowed on the entry screen |  ✅ 2026-12-15, rebuilt RC (`8207abfa`): on the entry screen the green button worked and the window left and re-entered full screen |
| **Plug in a display / dock** during a real session | Note what happens; if macOS takes the window out of full screen, the log shows "window left full screen during a secure session" and the app does not push it back | ⚠️ 2026-12-15, same RC: the external monitor went black with only the cursor, test content hidden, until unplugged; no departure, no log line. The known dock issue, unchanged by the hold |
| **End secure session, then quit at once** (real session): press End secure session, confirm, and within 2 s press Command-Q and confirm Quit | Once the session has ended the app quits; the test is never left on screen on an unlocked Mac | ✅ 2026-12-15, same RC: the app quit once the session ended. Gap: the server got "Quit the app" and the session end, but no "ended by the student" event for the End press (likely still sending when the quit took the app down) |
| **Scalar-escaped title** (security scan F60): an assessment named with an Arabic number sign (U+0600) right before a `<` | The title shows as typed; no markup | ✅ 2026-12-15, same RC: the title showed the literal `<b>` tags |
| **Shared-Mac residue** (F61, F78, F79): after a hand-in, look in the app container's Caches and the spool | No `Cache.db` response data for the test; the spool file has no copy of the handed-in answers | ✅ 2026-12-15, same RC: after a hand-in, a marker word typed into the essay was in none of responses.sqlite, its WAL (0 bytes), Cache.db or its WAL; no API responses in the cache |
