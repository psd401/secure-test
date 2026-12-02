# Client attestation — proving a student request comes from the genuine app

Design note, 2026-12-01. Closes the remainder of security-scan finding
**F32** (and the "bearer outside the client" half of **F22**) from the
2026-12-01 scan. Decisions marked **D-n** are James's and are listed at the
end. **Nothing is built.** Client changes ship in client releases (psd-sign,
IT's AutoPkg recipe).

**Direction (James, 2026-12-01):** the fleet stays on macOS 26.7 for at least
a couple more months, and has no Intel Macs. So: **detect now, attest on
macOS 27.** Phase 1 runs on 26.7 and prevents nothing a determined forger
can't fake, but it closes the cheap paths and shows the teacher the rest.
Phase 2 is App Attest, which needs macOS 27.

## The problem, after #292

PR #292 (merged 2026-12-01, group 2 of the scan's fix plan) narrows
F22/F32 on the server: student-plane routes take the session only as a
bearer, require a 2.0+ client version, refuse the web client's audience for
students, and charge working time on writes. What the server still cannot
do is tell the genuine, notarized app from another client: nothing the
shipped client sends (its sign-in token, its session, its version header)
is something only that app can produce, and the client does not yet check
how the server's TLS certificate is trusted. The details stay in the scan
report, not this public note.

So the server needs one thing another client cannot have: a key that only
the PSD-team-signed, notarized Release app on a real Mac can use.

**Scope limit, stated up front.** The bundle is fetched before
`AEAssessmentSession.begin()` (and attestation needs the network, which a
real AAC session breaks for other processes — finding 10.7). Attestation
therefore proves **which app is asking, not that the Mac is locked**. What
it buys is that the lock-state reports come from our code: the Release app
refuses to run unentitled (`BuildPosture`), so "genuine Release app" ⇒ "real
`AEAssessmentSession` or a refusal". Nothing here stops a student with the
genuine app from photographing the screen.

## What each mechanism proves, and whether it runs on 26.7

| Mechanism | Runs on 26.7? | Proves | Does not prove |
|---|---|---|---|
| **App Attest** (`DCAppAttestService`) | **No.** macOS 27+ only, main app bundle only; Secure-Enclave keys that on macOS require Full Security + SIP [1][2][3]. Before 27, `isSupported` was false on every Mac [6] | Requests are signed by a key Apple attested to an app whose relying-party id = `<TEAM_ID>.<bundle id>` on genuine Apple hardware [1]. Only PSD-team-signed code can claim that id | Lock state; which student; that the Mac is district-managed |
| **Jamf device certificate + mutual TLS** (ACME, hardware-bound key, macOS 14+ on Apple silicon) [7][8] | Yes | The request comes from a district-managed Mac | **Which app.** The profile's key-access control is all-or-nothing (`AllowAllAppsAccess`) [9][10], so any process on that Mac can use it. Costs IT a CA, a profile and ALB mutual-TLS setup |
| **Secure Enclave key in the team keychain** (CryptoKit) | Yes | Requests are signed by a key only team-signed code can reach | Nothing, without a trusted enrollment: the server cannot tell our app's new key from a student's own app's new key |
| **Per-build key** (SEB's Browser Exam Key model) [4] | Yes | That the caller knows a value baked into the release | Anything, against a student: the value is in a binary on their own disk |

So on 26.7, **no mechanism proves the request comes from SecureTest.**
Phase 1 does what can be done without that proof; Phase 2 adds it.

Sources (all read 2026-12-01; the forum threads are developer reports
and Apple staff replies, not documentation — recheck before step 0):
[1] WWDC26 session 201, *App Attest* —
https://developer.apple.com/videos/play/wwdc2026/201 ;
[2] forum thread 831560 (Apple: works the same on macOS 27) —
https://developer.apple.com/forums/thread/831560 ;
[3] thread 831492 (Apple staff: app extensions cannot use it on macOS) —
https://developer.apple.com/forums/thread/831492 ;
[4] SEB Config Key / BEK — https://www.safeexambrowser.org/developer/seb-config-key.html ;
[5] macOS 27 requires Apple silicon —
https://www.macrumors.com/2026/06/08/will-my-mac-run-macos-27/ ;
[6] thread 682488 (DTS: not supported on Macs before 27) —
https://developer.apple.com/forums/thread/682488 ;
[7] ACME hardware-bound keys, macOS 14+ —
https://soti.net/mc/help/v2025.1/en/console/reference/dialogs/profiles/apple/acme_macos_user.html ;
[8] SCEP payload — https://support.apple.com/guide/deployment/scep-payload-settings-dep495a6d79/web ;
[9] Configuration Profile Reference —
https://developer.apple.com/business/documentation/Configuration-Profile-Reference.pdf ;
[10] https://www.hexnode.com/mobile-device-management/help/configure-scep-settings-for-macos-devices/ .

## Phase 1 — now, on 26.7: close the cheap paths, show the rest

### 1a. Client: refuse roots only the user trusts (next client release)

A `URLSessionDelegate` on the client's session runs the normal trust
evaluation, then refuses the connection if the chain's anchor is trusted
**only** through the user's own trust settings
(`SecTrustSettingsCopyCertificates(.user)`) — what a student can add
without admin. Roots in the system store and roots an admin or MDM profile
installed (the admin trust domain) still work. This keeps the app's
session and the test content inside connections the district trusts; it
also matters for Phase 2, which binds attestation to that session.

Two alternatives were not chosen. **System anchors only**
(`SecTrustSetAnchorCertificatesOnly`) would also refuse an MDM-installed
TLS-inspection root. The district does inspect TLS on its Macs (D-10,
answered 2026-12-02), so the moment the filter's routing sent SecureTest
traffic through it, every sign-in would fail. **Full
certificate pinning** strands every Mac until the next release when the ALB
certificate rotates (ACM).

The delegate is attached where the client's `URLSession` is created — the
session `APIClient`'s transport sends every request through (`sendRaw`) —
and to the session the sign-in exchange uses. Testable under `swift test` with a fake
trust evaluator; the real refusal is a hand-check (row 1 below), and the
managed-root case is hand-check 1b on a fleet Mac.

**What IT reported (2026-12-02, D-10).** District Macs are TLS-inspected:
a Jamf profile installs the district web filter's root in the **System**
keychain (MDM-installed, so trusted through the admin domain, not the
user's) and sets a proxy auto-config. Today the auto-config sends the
SecureTest production and staging hosts **direct**, so the client sees the
server's real certificate; there is no explicit exclusion, and when IT
forced production through the proxy it came back re-signed by the filter
like any other site. 1a refuses neither path: direct traffic anchors in the
system store, and re-signed traffic anchors in the admin domain. IT
measured this on a staff Mac on the district network; the profile scope and
the auto-config decision on a signed-in student Mac are not yet confirmed,
which hand-check 1b covers. Vendor, profile and host specifics are kept in
the ops repository, not here.

### 1b. Mark answers that were not written inside a session (report only)

The obvious signal — "answers with no `lockdown_begin` event" — misfires on
the genuine app. `AttemptEventReporter` tries `lockdown_begin` 4 times over
about 14 s and then drops it (the 2026-08-29 hand-run lost exactly this
event: `client/MANUAL-CHECKS.md`, finding 10.8), and every event that could
explain the drop (`lockdown_end`, `focus_loss`, the `event_not_delivered`
client error) travels over the same failing network or waits for the error
drain, which runs only at the next sign-in. So events are not used.

Instead the mark rides on the one thing the genuine app always gets to the
server: **its answers.** Answers are spooled and retried until they land
(the same hand-run: all 6 answers spooled through the outage and delivered
after `DID END`), and a hand-in is refused until every one has.

- **Client (next release):** each spooled answer records whether it was
  written while a secure session was active (`real`, `simulated`, or
  `none`), taken when the student typed it, not when it is sent. A spool row
  written by an older build (the spool is an on-disk SQLite file that
  survives the update, and the new column is added by `ALTER TABLE` on
  re-open, so old rows have no state) sends `unknown`. The answer
  PUT carries it as `X-SecureTest-Session: <state>`, so an answer written
  in a session and delivered after `DID END` still says `real`.
- **Server:** stores the state on the response write and marks the attempt
  **"answers saved outside a secure session"** on the monitor's attendance
  view (`app/dashboard/[id]/attendanceView.ts`) when an answer arrives
  saying `none` or `simulated`, or with no header at all from a client whose
  `X-SecureTest-Version` is the release that sends it. `unknown` is
  recorded and never marked: it means an answer queued before the update,
  which the new build cannot vouch for either way. Older clients
  (v2.0.x) send no header and get no mark. The mark can show live: the
  state travels with each answer, so there is nothing to wait for. Because
  the version header is the client's own claim, a client that reports an
  older version, or simply sends `real`, is not marked — see the limit
  below.
- **Not a new mark: long silences.** #292 already writes a `clock_gap`
  event when a write follows a gap of more than 2 minutes, counts the gap as
  working time, and shows it on the monitor ("Offline during the test").
  Phase 1 adds no poll signal of its own, so nothing double-counts.
- **Requests from outside the district network** (the ALB sees the source
  address; the egress range is already in the identifier sweep, so it lives
  in config, not source). Optional — see D-3.

**Honest limit:** the state is reported by the client, so this is a
signal, not proof. It tells the teacher to look; it proves nothing. The mark says "unusual client
activity", never "cheating". No refusal in Phase 1.

## Phase 2 — when the fleet is on macOS 27: App Attest

### Step 0 (hand-run, before any PR)

No Apple source confirms App Attest for a Developer ID (non-App-Store) app.
One report has `isSupported` false on macOS 27 for a Developer ID–signed
sandboxed app (thread 836329 — https://developer.apple.com/forums/thread/836329;
Apple's reply covered only its daemon/extension cases), and another has a Mac
development build producing **production** evidence (thread 850096 —
https://developer.apple.com/forums/thread/850096). Our Release build already
embeds a Developer ID provisioning profile (`SecureTest Developer ID`,
`client/RELEASING.md`), the prerequisite for the capability.

So: add the App Attest capability to the App ID, regenerate the profile,
archive a notarized Release test build that calls `isSupported`,
`generateKey` and `attestKey`, and run it on an Apple-silicon Mac on 27. If
`isSupported` is false, Phase 2 stops and we revisit the Jamf option.

### 1. Key and attestation (once per app install per macOS user, at launch)

1. Release build on macOS 27+: if no key id is stored, the app calls
   `DCAppAttestService.shared.generateKey()` and keeps the key id in its own
   container (the key id is not secret; the private key never leaves the
   Secure Enclave). On 26 the code path is skipped (`#available(macOS 27, *)`).
2. `GET /api/attest/challenge` → a random 32-byte challenge, stored
   server-side, single use, 5-minute life. No session needed; rate-limited.
3. `attestKey(keyId, clientDataHash: SHA256(challenge))` — contacts Apple,
   so it runs at launch, never inside a session.
4. `POST /api/attest/register { key_id, attestation, challenge }`. The server
   follows Apple's verification steps: chain to the Apple App Attestation
   Root CA (pinned in the repo); nonce = SHA256(authData ‖ clientDataHash)
   matches the certificate extension; public key hashes to `key_id`;
   `rpIdHash` = SHA256(`<TEAM_ID>.<Release bundle id>`); counter 0. It stores
   `{key_id, public_key, counter, receipt, created_at}` in `attested_keys`.
   **The key belongs to the app install, not to a student** — one lab Mac,
   many students. A second macOS user account on the same Mac has its own
   app container, so it generates and registers its own key the first time
   it launches the app.

### 2. Binding to the session at `/api/auth/exchange`

The exchange body gains an optional `attest: { key_id, assertion, challenge }`,
where the assertion is over `SHA256(challenge ‖ SHA256(id_token))`, so it
cannot be lifted onto another student's token. The server checks it against
the stored key, checks the counter rises and saves it, and mints a session
JWT carrying `att: <key_id>` (new optional `SessionPayload` field).

### 3. Re-proof at the delivery fetch

`GET /api/assessments/[id]/delivery` is the test itself. The client sends
`X-SecureTest-Assertion: <key_id>.<assertion>` over
`SHA256(challenge ‖ "GET" ‖ path ‖ session jti)`, with a fresh challenge;
`key_id` must equal the session's `att`. Other student routes only check
that the session carries `att`. Per-request assertions everywhere were left
out (D-4): autosave and polling are concurrent, so a strictly increasing
counter would reject out-of-order requests, and each poll would cost an
Aurora write. With 1a in place the bearer is not readable off the wire.

Both calls go through `APIClient.sendRaw`; the attestor is an injected
wrapper so `swift test` covers it with a fake.

### Server modes and rollout

One setting, `CLIENT_ATTESTATION = off | report | enforce`, changeable
without a deploy (D-5):

| Mode | Exchange (student) | Delivery | Other student routes | Monitor |
|---|---|---|---|---|
| `off` | as today | as today | as today | Phase 1 marks only |
| `report` | verifies if present, records; never refuses | same | — | adds **verified app / not verified** with the reason |
| `enforce` | refuses without a valid assertion (403 `client_not_verified`) | for a session minted after the **first** switch: refuses without an assertion matching `att` | for a session minted after the **first** switch: refuse one with no `att` | same |

**Sessions minted before the first switch are grandfathered on every
route.** The server records the instant `enforce` was **first** set, and
never moves it. A session whose `iat` is earlier is handled as in `report`
(verified if it can be, never refused) until it expires under the 8-hour
TTL — autosave, poll, submit, and a relaunch that re-fetches the delivery
bundle all keep working.

A later trip back to `report` (step 6) grandfathers nothing. Any session
minted after the first switch without `att` — including one minted during
a `report` window — is refused on every student route as soon as `enforce`
is set again; otherwise a session minted during the window would outlive
enforce by up to 8 hours. What this costs a genuine student is small:
assertions are made on the Mac and need no call to Apple, so a Mac that
registered its key before an Apple outage still signs in with `att`
throughout it. Only a Mac that had not yet registered gets a session
without one; when enforce returns, that student sees the sign-in screen,
signs in again (the app registers once Apple is reachable), and resumes —
answers already spooled are kept and sent.

1. Step 0. Stop if Developer ID does not work.
2. Server to `report`, deployed before the attesting client so it is never
   refused by an older server.
3. Client release with attestation (inactive on 26).
4. Fleet moves to 27. Measure a full school week in `report`: unverified
   student attempts from the attesting client on 27 should be zero; any
   other number is a bug to find first.
5. `enforce`, switched outside school hours. **No student is stranded
   mid-test:** enforce applies to sessions minted after the switch; an
   earlier session keeps working on every route until it expires (the
   grandfathering rule under the table). Enforce also
   raises the minimum `X-SecureTest-Version` to the attesting release, using
   the "update the app" refusal the client already shows before `begin()`.
6. If Apple's attestation service is down at the start of a school day and
   Macs that have not yet registered a key cannot sign in, set the mode back
   to `report` — no deploy. (Registered Macs are unaffected: assertions need
   no call to Apple.)

A forged client will try **claiming it cannot attest** ("I'm on 26"). The
server cannot verify that claim, so enforce has no client-claimed
exception. With no Intel Macs, the only real exception is a Mac not yet on
27 — which is why enforce waits for the whole fleet (step 4).

### Debug and simulated-lockdown posture

- **Separate bundle id for Debug** (`…SecureTest.debug`). The relying-party
  id is team id + bundle id, so a Debug build — even one signed by the team
  — produces attestations the production server rejects. That is the real
  gate; the AAGUID environment is not (thread 850096). Production accepts
  only the Release bundle id; dev and staging accept both
  (`ATTEST_ALLOWED_APP_IDS`). The AAC entitlement is granted per App ID
  (`client/README.md`), so a second App ID needs AAC requested for it, or
  Debug stays unentitled — simulated sessions only, as today (D-6).
- `SECURE_TEST_SIMULATE_LOCKDOWN` is unchanged and Debug-only. On production
  a Debug build cannot attest, so under `enforce` it cannot get a student
  session.
- `swift test` uses a fake attestor; the server verifier is tested against
  attestation fixtures captured in step 0 on the Debug app id, never from a
  student.
- Practice sittings: a staff principal is marked but never refused (D-7).

## AAC hard rule

Nothing here calls `AEAssessmentSession.begin()` or changes the exit path.
All network work — the trust check, attestation, both assertions — happens
before `begin()`. A later change that moves any of it inside a session will
fail under finding 10.7.

## Hand-checks for `client/MANUAL-CHECKS.md`

Phase 1 (with the next client release):

1. **User-only trust:** with a TLS root trusted only in the user's own
   trust settings sitting in the path, the Release app refuses the
   connection and says so. Without it, sign-in and a test work.
1b. **Managed inspection root (fleet Mac, with IT):** on a **student** fleet
   Mac, signed in as a student, on the district network, with the filter
   profile installed:
   - **Before the build — confirm the starting point.** The filter's root
     is in the System keychain, not the login keychain; the proxy
     auto-config sends the SecureTest host direct; the certificate the Mac
     receives for that host is the server's own, not re-signed. (Record
     the answers in the ops repository.)
   - **Direct:** the Release app signs in and sits a test.
   - **Forced through the filter:** IT routes the SecureTest host through
     the proxy for that Mac (as it did for the staff-Mac check); the
     server's certificate now arrives re-signed by the filter. The Release
     app still signs in and sits a test — the MDM-installed root is not
     refused. IT restores the routing afterwards.
   - **Same Mac, user-only root:** add a test root of our own (not the
     filter's, which the Mac already trusts through MDM) to the student's
     login keychain only, and route the app through a proxy that re-signs
     with it: refused (row 1's case, on fleet hardware).
2. **Monitor marks:** sit a test in the Release app — no mark. PUT one
   answer from outside the app with no session-state header — the attempt is
   marked live, with the reason. Then a genuine Release session with the
   network cut for the first minute after `begin()` (so `lockdown_begin` is
   dropped and answers spool): after the answers land, **no mark**, and the
   stored state on each is `real`.
2b. **Update with answers queued:** on the previous build, answer in a real
   session with the network cut, quit with answers still spooled, install
   the new build, relaunch and let the spool drain: **no mark**, and the
   stored state on those answers is `unknown`.
3. **Real AAC session** (THE MAC LOCKS — the maintainer drives): the Release app,
   real `begin()`, answer, submit, exit; no false mark.

Phase 2 (with the attesting release):

4. Release on 27, server `report`: sign in, open a test → **verified**; one
   register, one exchange assertion, one delivery assertion in the log.
5. Same Mac relaunched: no second register; counter rises.
6. Release on 26 in `report`: works; **not verified — OS**.
7. Debug build against an `enforce` server: student sign-in refused before
   any `begin()`.
8. A sign-in from outside the app against `enforce`: exchange 403.
9. Switch to `enforce` with a student mid-test on a session minted before
   the switch (on a 26 Mac, so it has no `att`): autosave, poll and submit
   all succeed; quit and relaunch, and the delivery re-fetch succeeds too.
   A fresh sign-in after the switch on that Mac is refused.
10. Mode back to `report` without a deploy.
10b. **No allowance from a report window:** with `enforce` set once, switch
   to `report`, sign in from outside the app (no `attest`), switch back to
   `enforce`: that session is refused on autosave and on the delivery
   fetch. A session minted before the first switch still works.
11. Real AAC session on the attesting build (the maintainer drives).

## Decisions for James

- **D-1 — Phase 1 mark.** Recommend the single answer-borne mark
  (`X-SecureTest-Session` on each answer, taken when it was written), not
  event-based marks, which misfire when `lockdown_begin` is dropped.
  Silences are already covered by #292's `clock_gap`.
- **D-2 — Phase 1 shipping.** System-roots trust rides the next client
  release; the server marks ride an ordinary server PR. Recommend both.
- **D-3 — Off-network requests.** Flag answers from outside the district's
  egress range? Useful at school, noisy for take-home tests. Recommend off by
  default, a per-assessment or global switch later if wanted.
- **D-4 — Per-request assertions.** Recommend sign-in + delivery only.
- **D-5 — Where the mode lives.** Recommend a single-row database setting
  (an env var needs a deploy, which breaks the escape hatch).
- **D-6 — Debug bundle id.** Recommend a separate App ID; decide whether to
  request AAC for it or keep Debug unentitled.
- **D-7 — Staff.** Recommend marked, never refused.
- **D-8 — Step 0 timing.** Needs one Apple-silicon Mac on 27 (not a fleet
  Mac). Recommend running it before the fleet moves, so Phase 2 is ready
  when it does.
- **D-9 — Unmanaged Macs.** App Attest admits any genuine Apple-silicon Mac
  on 27 running the notarized app, district or personal. Refusing personal
  Macs too needs the Jamf certificate option. Recommend accepting this.
- **D-10 — District TLS inspection. Answered by IT 2026-12-02:** yes,
  with an MDM-installed root in the System keychain; the SecureTest hosts
  are routed direct by the proxy auto-config, not excluded. 1a stands as
  written; hand-check 1b is required, on a student Mac. IT agrees the
  approach fits and recommended the fleet-Mac test.
- **D-11 — Make the direct routing an explicit exclusion?** Today the
  SecureTest hosts skip the filter only because of a routing choice that can
  change. If they were inspected, the filter would see every student's
  session token and the full test content — district-controlled, but a
  third party holding live tests. Recommend asking IT (in the next batch of
  IT asks) for an explicit inspection exclusion for the SecureTest hosts.

## Unresolved questions

- Spare 27 Mac for step 0?
- Off-network flag: wanted?
- Mode in DB?
- Debug App ID: request AAC?
- Fleet 27 rollout date?
- Explicit filter exclusion for SecureTest hosts (D-11)?

## §Progress

**State at 2026-12-02 (design only — nothing built, nothing deployed):**

- **Decided (James, 2026-12-01):** detect now, attest on macOS 27 — Phase 1
  on 26.7, Phase 2 App Attest when the fleet moves. The fleet has no Intel
  Macs and stays on 26.7 for at least a couple more months.
- **IT answered D-10 (2026-12-02):** district Macs are TLS-inspected with
  an MDM-installed root; the SecureTest hosts are routed direct today. 1a
  stands as written; hand-check 1b (a student fleet Mac, direct and forced
  through the filter) is required before the release ships.
- **Still open for James:** whether Phase 1 keeps the answer-borne mark (1b)
  or ships 1a alone; D-1 to D-9; D-11.

**Outstanding work:**

1. Settle the Phase 1 scope, D-1–D-9 and D-11 with James.
2. Phase 1 as two PRs, client and server apart:
   - **Client** (next client release, with the scan's other client-group
     fixes): 1a trust check in `APIClient`'s session delegate and the
     sign-in exchange; 1b session state on spool rows + `X-SecureTest-Session`
     on the answer PUT (`unknown` for pre-update rows). `swift test` for
     both; `client/MANUAL-CHECKS.md` rows 1, 1b, 2, 2b, 3. Row 1b needs IT
     for the forced-proxy step and a student fleet Mac; its "before the
     build" checks can run now.
   - **Server**: store the state on the response write, the monitor mark in
     `attendanceView.ts`, versioned so v2.0.x is never marked. Deploy before
     the client release.
3. Phase 2 waits for the fleet's macOS 27 date; step 0 (the Developer ID
   spike) can run earlier on any Apple-silicon Mac on 27 (D-8).
