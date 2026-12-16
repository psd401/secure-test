# Releasing the client

The app-specific facts the `psd-sign` skill (PSD-wide, 0.6.0+) cannot know.
`docs/client-release-plan.md` is the design record; this file is the
checklist. First release: `v1.0.0`, 2026-09-07.

## Inputs

- **Bundle id** `net.psd401.securetest.client`; **pkg identifier** the same.
- **Signing**: Release configuration is Manual, `Developer ID Application`,
  hardened runtime, provisioning profile `SecureTest Developer ID`
  (Developer ID type, carries the AAC capability, expires 2044-08-30). The
  profile must be in Xcode's store: `~/Library/Developer/Xcode/UserData/
  Provisioning Profiles/<UUID>.provisionprofile`. Double-clicking the file
  did not install it on 2026-09-07 — copy it there by its UUID
  (`security cms -D -i <file> | plutil -p - | grep UUID`).
- **Identities** (login keychain, private keys on the maintainer's Mac):
  one `Developer ID Application: Peninsula School District (<TEAM_ID>)` and
  one `Developer ID Installer: …`; `security find-identity -v -p
  codesigning | grep "Developer ID Application"` must print exactly one line.
- **Notarization**: keychain profile `notarytool` (shared with LessonLens).
- **Release repository**: `psd401/secure-test` (public). Tag `v<version>`,
  one `.pkg` asset named `SecureTest-<version>.pkg`, never draft or
  prerelease.
- **How the fleet gets it (IT, 2026-09-15)**: a custom **AutoPkg** recipe
  (GitHub releases → Jamf), NOT Installomator — GitHub allows only 60
  unauthenticated API calls per hour per IP, so IT uses AutoPkg for every
  GitHub-hosted app. The pipeline auto-updates any release past 1.3.0
  (confirmed by the fleet moving to v1.3.1 on its own). The release shape
  above is what both tools key on, so it does not change; the Installomator
  label drafted in the ops repository is moot. The recipe runs a few
  times a day and does not install over a running app, so a release never
  lands mid-session.

## Version rule

`MARKETING_VERSION` in the pbxproj is the version (digits and dots only —
the update pipeline reads it from the tag). Bump it before archiving; the build
stamps the git sha into `PSDBuildCommit`, so About shows
`<version> (<sha>)`. Tag = `v<MARKETING_VERSION>`; never reuse a tag.

Gotcha (2026-09-21): a Debug `xcodebuild` that is otherwise up to date
re-runs only the stamp phase, which rewrites Info.plist AFTER codesign — the
sandboxed app is then SIGKILLed at exec with nothing logged
(`codesign --verify --deep --strict` reports "invalid Info.plist"). Use
`clean build` when HEAD moved but no source changed. The archive path is
unaffected (psd-sign step 2c checks the stamp on a fresh archive).

## Steps

The `psd-sign` skill (0.6.0+) runs the whole thing from the archive: its
pre-flight (clean tree, HEAD = `origin/main`, version newer than
`/releases/latest`), then

```
cd client
xcodebuild archive -project SecureTest.xcodeproj -scheme SecureTest \
  -configuration Release -destination 'generic/platform=macOS' \
  -archivePath <work>/SecureTest.xcarchive
```

**Archive-only is the canonical path (decided 2026-09-15).** The Release
configuration's manual Developer ID signing produces the final signature,
the hardened runtime and the embedded profile in the archive itself, so the
app is taken straight from `Products/Applications/` — no `-exportArchive`,
no `export.plist`. v1.3.0–1.3.2 shipped this way. The skill's step 2 gate
(Authority = Developer ID, `flags=0x10000(runtime)`) must pass without a
re-sign; if it ever does not, the pbxproj has drifted — fix the build
settings rather than reaching for export.

Then, in the skill's order: 2a entitlement check (nothing lost by signing
AND every key in `expected-entitlements.txt` present), 2b profile embedded
+ expiry ≥ 90 days, 2c `PSDBuildCommit` = HEAD, `notarytool submit --wait`
on a zip of the app, `stapler staple`, `pkgbuild --root <payload>
--identifier net.psd401.securetest.client --version <v> --install-location /
--sign "Developer ID Installer: …"`, notarize + staple the pkg,
`pkgutil --check-signature`. Step 9 prints the `gh release create v<v>
<pkg> --repo psd401/secure-test --title "SecureTest v<v>" --notes-file …`
command for the maintainer to run (the session's classifier denies it),
then verifies `/releases/latest/download/` redirects to the NEW tag. Step
10 appends the entry below.

## What to check on the exported app, every release

`codesign -d --entitlements :- <app>` must list every key in
**`client/expected-entitlements.txt`** (the machine-read contract — the
skill's step 2a aborts on any absent key; edit the file, not this prose,
when the app's needs change):

- `com.apple.developer.automatic-assessment-configuration` = true
- `com.apple.security.app-sandbox` = true
- `com.apple.security.network.client` = true
- `com.apple.security.files.user-selected.read-only` = true

plus the profile's `application-identifier` and `team-identifier` (step 2b).

`Contents/embedded.provisionprofile` present; `codesign -dvv` shows
`flags=0x10000(runtime)`; `spctl -a -vv` says `Notarized Developer ID` after
stapling; `plutil -p Contents/Info.plist | grep PSDBuildCommit` matches the
release commit.

## Release vs Debug behaviour

Security slice 2 (2026-09-15) put every development affordance behind
`BuildPosture` (`#if DEBUG`, app target only — `SecureTestCore` stays
configuration-agnostic and takes explicit parameters, because SwiftPM builds it
in debug for `swift test`). **An exported Release build therefore has none of
the following**, and a hand-run that expects one is testing the wrong binary:

- **No watchdog.** `Timings.watchdog` is nil and `SECURE_TEST_WATCHDOG_SECONDS`
  is not read. (Debug keeps the 600 s default. The watchdog counts from
  `begin()` and never resets, which ended every fleet sitting at ten minutes —
  the 2026-09-15 finding.) The teardown grace backstop is NOT the watchdog and
  is unchanged.
- **No `SECURE_TEST_SIMULATE_LOCKDOWN`.** A Release build always takes the real
  path; the knob used to be read before the entitlement.
- **No `--token` / `SECURE_TEST_TOKEN`.** Google sign-in only.
- **No `SECURE_TEST_NO_FULLSCREEN`**, **no `SECURE_TEST_DEBUG_CRASH`** menu
  item.
- **No offline bundle path.** `--bundle` is ignored and there is no File menu,
  so no File → Open Test Bundle… (Cmd-O).
- **Managed preferences outrank everything.** A profile's `ServerURL` /
  `GoogleClientID` beats `--server` and `SECURE_TEST_SERVER` (which remain the
  fallback when no profile is installed, so an unmanaged Release build is still
  configurable).
- **No entitlement means no session.** A Release build whose AAC entitlement is
  missing or stripped refuses to begin (`RefusedLockdownSession`) and shows
  "Couldn't start a secure session" — it does NOT fall back to the cooperative
  simulation a Debug build uses.

At launch the app logs `build posture: RELEASE — development overrides ignored`
on stderr. Check for it before running any Release row in `MANUAL-CHECKS.md`.

## Configuration profile

**The app is unusable without one.** It reads its server origin and its
Google client id from its own managed preferences first in a Release build
(security slice 2: a forced profile value cannot be overridden from a Terminal
launch), falling back to launch arguments and then the environment when no
profile is installed — and a Finder or Jamf launch supplies neither argument
nor environment. There is no longer a localhost fallback (v1.2.0 shipped one
and district Macs came up with a blank card, 2026-09-11); an unconfigured Mac
now shows "This Mac isn't set up for SecureTest yet." (builds before Row NM
slice 3 say "Secure Test")

Deploy a `com.apple.ManagedClient.preferences` profile alongside the pkg —
`client/config-profile.example.mobileconfig` is the skeleton:

| Preference domain | Key | Type | Value |
|---|---|---|---|
| `net.psd401.securetest.client` | `ServerURL` | string | the design-tool origin, e.g. `https://<origin>` |
| `net.psd401.securetest.client` | `GoogleClientID` | string | the NATIVE OAuth client id (not the web client) |

`ServerURL` must be an `http(s)` URL with a host; anything else is logged as
unusable and treated as missing. An empty or whitespace-only value counts as
unset at every level, so a blank key in a profile does not shadow the
environment.

Precedence, highest first:

1. `--server <url>` / `--google-client-id <id>` launch arguments
2. `SECURE_TEST_SERVER` / `SECURE_TEST_GOOGLE_CLIENT_ID` environment
3. the `ServerURL` / `GoogleClientID` managed preferences

The launch log names the source of each value at startup:
`config: server URL from managed preference`,
`config: google client id from environment`,
`config: server URL not configured`.

### Checking it without Jamf

```
defaults write net.psd401.securetest.client ServerURL https://<origin>
defaults write net.psd401.securetest.client GoogleClientID <native-google-client-id>
# launch /Applications/SecureTest.app from Finder, then:
defaults delete net.psd401.securetest.client
```

A profile's `Forced` payload and a local `defaults write` land in the same
place as far as the app is concerned, so this exercises the real code path.
The dev launcher (`client/scripts/launch-client.ts`) always sets the
environment variables, so development is unaffected either way.

## Hand-run before announcing

One real AAC session from the packaged copy (install the `.pkg` on a
district Mac, launch from `/Applications`, sign in, join, answer, hand in)
with the log's `lockdown session: REAL AEAssessmentSession` line, and no
TCC prompt (the client needs no Screen Recording grant — D-R4). For a dev
launch against the origin, blank the simulator variable on the command
line: `SECURE_TEST_SIMULATE_LOCKDOWN= SECURE_TEST_SERVER=<origin> bun
--env-file=design-tool/.env.local client/scripts/launch-client.ts <app>` —
`.env.local` sets it and the launcher forwards it. Record in
`client/MANUAL-CHECKS.md` under "Signed build".

## Released

- **v2.1.0 — 2026-12-15** (pkg built from `8207abfa037d`, the #345 merge on
  `main`; `gh release create` tagged `main` at publish time, `21253448`,
  one README-only commit (#343) later — no client difference). Minor
  version: the sign-in sheet stays on Google/ClassLink sign-in hosts and a
  refused link leaves the student on the page (#338, #344, #345); the test
  window stays full screen during a secure session; departures carry time
  away and a sleep/lock cause, returns sent in order and retried (#338);
  security-scan group 9 (#342: F31, F33, F60, F61, F78, F79). psd-sign 0.6.1:
  pre-flight clean (HEAD = `origin/main`; 2.1.0 > v2.0.4), archive-only
  Developer ID + hardened runtime (no re-sign), entitlements =
  `expected-entitlements.txt`, profile embedded (expires 2044-08-30),
  `PSDBuildCommit` = HEAD. App and pkg notarized (Accepted) and stapled;
  `latest` resolves to v2.1.0. Hand-run on production from `~/Applications`
  on a staff MacBook Air as `<demo-student-A>` (MANUAL-CHECKS, hardening
  section): the first RC (`b2c19b75`) found that a refused sign-in link
  ended sign-in; fixed and rebuilt, re-checked. Known: the dock can hide the
  test; no "ended by the student" event when End is followed at once by a
  quit.

- **v2.0.4 — 2026-11-30** (built from `a8b976439fca`, the #276 merge on
  `main`; tag on that commit via `--target <full sha>`, since `main` moved
  on before release): the rejoin wait (#260, "Your teacher needs to let you
  back in", auto-retry every 10 s for 10 min), Back to your tests on the
  no-session notices (#261), and the dark-ground danger colour (#275).
  psd-sign 0.6.1: pre-flight clean (HEAD = `origin/main`; 2.0.4 > v2.0.3),
  archive-only Developer ID + hardened runtime (no re-sign), entitlements =
  `expected-entitlements.txt`, `PSDBuildCommit` = HEAD. App and pkg notarized
  (Accepted) and stapled; `latest` resolves to v2.0.4. Before publishing,
  two real-session hand-runs on production with `<demo-student-A>` from
  `~/Applications` (no-admin smoke):
  - The first found the server's rejoin gate bypassed about 14 s after each
    refusal; held for server fixes #277/#278 (gate) and #279 (waiting time
    counted as test time), deployed the same day. No client change.
  - The second: waiting notice held 19 min; the 10-minute give-up notice and
    its button worked; Let back in opened the test on its own; weighted
    instant feedback read 1.5 of 3 on a half-answered two-blank question.
  - Not run: the corrections note in Reverse Contrast (needs a pass back
    with marks).
- **v2.0.3 — 2026-11-09** (built from `33cf8b5d3e44`, the #205 merge on
  `main`; tag on that commit via `--target <full sha>`): the answer-spool
  fix (#182). A sent row is deleted only if it still holds what was sent,
  flushes run one at a time, and answer PUT/DELETE give up after 20 s. Also
  the bundled fallback page, matching the signed renderer production has
  served since 2026-11-02. psd-sign 0.6.1: pre-flight clean (HEAD =
  `origin/main`; 2.0.3 > v2.0.2), archive-only Developer ID + hardened
  runtime (no re-sign), all seven entitlements = `expected-entitlements.txt`,
  profile `SecureTest Developer ID` to 2044, `PSDBuildCommit` = HEAD. App and
  pkg notarized (Accepted) and stapled; `latest` resolves to v2.0.3. Before
  publishing:
  - "Answer changed mid-send" rows 1–4 on Debug behind a proxy (2026-11-09).
  - Three real AAC sessions of this signed build against production with
    `<demo-student-A>`, run from the expanded pkg payload: Normal network (in
    part, speed not rated), Corrections Marks only and Locks only, all ✅.
  - Not yet run: Scorer feedback "Panel shows" and "Answer still saves",
    which need a production competency fixture.
- **v2.0.2 — 2026-10-25** (built from `c7641e7dcbd1`, the #112 merge on
  `main`; tag on that commit via `--target <full sha>`): the bundle-fetch
  409s (#97) — a closed sitting (`sitting_closed`) or a handed-in attempt
  (`attempt_submitted`) refused at the delivery fetch (server SEC-01, #94)
  is an expected answer, not `BUNDLE FETCH FAILED`: a closed sitting sends
  the student home told (timeline `sitting_closed` `via: "bundle"`), a
  handed-in attempt goes back to Your tests with the handed-in sheet, and no
  secure session is begun. psd-sign 0.6.1: pre-flight clean (HEAD =
  `origin/main`; 2.0.2 > v2.0.1), archive-only Developer ID + hardened
  runtime (no re-sign), all seven entitlements = `expected-entitlements.txt`,
  profile `SecureTest Developer ID` to 2044, `PSDBuildCommit` = HEAD. App and
  pkg notarized (Accepted) and stapled; `latest` resolves to v2.0.2.
  Hand-run: both "Bundle fetch refused 409" rows passed on a Debug build of
  `f5c0567b` with simulated lockdown (row 1 only with a forced stalled
  network); the signed build was not smoke-run before publishing. Same
  configuration profile as before.
- **v2.0.1 — 2026-10-24** (built from `44663c6fe519`; the tag landed on
  `d794cbe3`, one OpenWiki-only commit later, because the release command had
  no `--target <full sha>` — pass it next time): the ending-session race fix
  (#84: Back to your tests waits for `DID END` after every hand-in, with a
  "Finishing your secure session…" notice; the page gate never opens when
  `begin()` started nothing), plus, in the built-in page, the stopgap (#85)
  and the graphing calculator that production already serves in signed
  renderer v1792904331. psd-sign 0.6.1: pre-flight clean (HEAD =
  `origin/main`; 2.0.1 > v2.0.0), archive-only Developer ID + hardened
  runtime (no re-sign), all seven entitlements = `expected-entitlements.txt`,
  profile `SecureTest Developer ID` to 2044, `PSDBuildCommit` = HEAD. App and
  pkg notarized (Accepted) and stapled; `latest` resolves to v2.0.1.
  Hand-run: the ending-session rows passed in real AAC sessions on a
  development build carrying the fix; this signed build was smoke-run from an
  expanded pkg against production (Release posture, served renderer from
  cache v1792904331, calculator test opened, real lockdown, emergency end) —
  the race-fix path itself was not repeated on the signed build. Same
  configuration profile as before.
- **v2.0.0 — 2026-10-24** (built from `bebf933ea9d2`, tag on `main`):
  the server-delivered renderer (`docs/server-delivered-renderer-design.md`
  slices 4a–4f: the page is a signed renderer the server sends with each
  bundle, verified before `begin()`; a Release build refuses a bundle
  without one), passage highlighting (U-21), WC-2 / WC-3 / WC-4 / WC-5 (the
  essay word count with VoiceOver) and KaTeX 0.18.11 with its licence
  notice. psd-sign 0.6.1: pre-flight clean (HEAD = `origin/main` after a
  fast-forward over an OpenWiki bot commit; 2.0.0 > v1.6.3), archive-only
  Developer ID + hardened runtime (no re-sign), all seven entitlements =
  `expected-entitlements.txt`, profile `SecureTest Developer ID` to 2044,
  `PSDBuildCommit` = HEAD. App and pkg notarized (Accepted) and stapled;
  entitlements intact after stapling; pkg sha256 `52defb92…bd648eae`.
  Server side live first: `main` `da6e28a1` (2026-10-23 14:51 PT, v2.0
  server + migrations 0060–0062) then `27824b88` (WC-4 / WC-5 renderer
  v1792799107). RC sitting on production before publishing: v1.6.3 on the
  same highlighting test (U-21 row 19) and this build in a real AAC session
  (U-21 row 18, design-tool rows 255 / 593), practice rows 258 / 259 / 277.
  `/releases/latest/download/SecureTest-2.0.0.pkg` → v2.0.0. Configuration
  profile unchanged. Published Saturday so AutoPkg moves the fleet over the
  weekend (next-day delivery).
- **v1.6.3 — 2026-10-13** (built from `b8e06aa74f29`, tag on `main`):
  U-22 ("n words" under an essay with `show_word_count` and no maximum),
  WC-1 (an over-limit count is red and bold; the `over` class had no rule
  since v1.0.0) and Row NM slice 3 ("SecureTest" everywhere a person
  reads). Cut ahead of v2.0 because IT's backup signing key has no date.
  psd-sign 0.6.1: pre-flight clean (HEAD = `origin/main`, 1.6.3 > v1.6.2),
  archive-only Developer ID + hardened runtime (no re-sign), all seven
  entitlements = `expected-entitlements.txt`, profile `SecureTest
  Developer ID` to 2044, `PSDBuildCommit` = HEAD. **Notarized + stapled**
  (app and pkg Accepted — the first notarized release since v1.3.5; Apple's
  agreement block is cleared). pkg sha256 `ffbab824…7d71fa`, verified
  against the downloaded asset; `/releases/latest` → v1.6.3. Smoke: Debug
  rows on local `_demo`, then the Release payload (run from
  `~/Desktop/st-smoke-*`, James has no admin) in real AAC sessions on the
  origin — v1.6.2 first against the same bundle (no counter on A, "n / 50"
  on C), then v1.6.3 (counter on A, red on C, Finder / Dock "SecureTest").
  Known issues carried in the notes: **WC-2** (VoiceOver does not read the
  count in the formatted box — linked since v1.6.0, never verified) and
  **VO-1** (Cmd-F5 during a real secure session restarted the Mac; panic
  report not read — needs admin; not version-specific). **Notarization
  backfill the same evening:** the v1.4.0, v1.5.0, v1.6.0, v1.6.1 and
  v1.6.2 pkgs (each byte-identical to its published asset) were all
  Accepted; not stapled and assets not replaced, so Gatekeeper finds the
  ticket online ("Notarized Developer ID" on 1.4.0 and 1.6.2).

- **v1.6.2 — 2026-10-09** (built from `c179cfeed217`, tag on `main`):
  exit confirms (End secure session, Cmd-E, Cmd-Q and the close button ask
  first while a test is on screen — 409 presses on 204 attempts in 14 days,
  most as "back"; system quits pass), expired sign-in returns to the
  sign-in card (8-hour token; a 401 used to read as "Could not join"),
  secure-start refusal copy + `os_version` / `model` on `lockdown_failed`,
  bridge hardening H-1…H-6 (+ the B-7 schema limits on the server, already
  live), and sleep / wake evidence on exit-70 reports (no behaviour
  change). psd-sign 0.6.1: pre-flight (clean tree, HEAD = `origin/main`,
  1.6.2 > v1.6.1), archive-only Developer ID + hardened runtime (no
  re-sign), all seven entitlements = `expected-entitlements.txt`, profile
  expires 2044, `PSDBuildCommit` = HEAD, pkg Installer-signed
  (`net.psd401.securetest.client`), `/releases/latest` → v1.6.2, asset
  sha256 `218b429263e6…` = the Desktop pkg. NOT notarized (Apple 403,
  unchanged). No server change needed. Smoke: a Release archive of
  `0112ed4` (the client is identical at `c179cfe` — only check rows
  changed) in a real AAC session against the origin — clean starts /
  ends, the Cmd-Q confirm inside the lock → Quit, Resume, hand-in, scores
  stored (`client/MANUAL-CHECKS.md` v1.6.2 "Real AAC" rows, both in part:
  stderr not captured from a Finder launch; the End-secure-session confirm
  path not run in a real session, passed under simulated lockdown).

- **v1.6.1 — 2026-10-08** (built from `703a18f2914`, tag on `main`): SS-1
  (secure-start backstop 60 s with a "Still starting the secure session…"
  notice after 20 s — a student's Mac began its session after ~36 s and was
  sent home six times) and RD-1 (with instant feedback Off a hand-in replaces
  the test page with a "Handed in" page at `DID END`; writes after a hand-in
  are ignored and not reported — 10 attempts in 30 days had kept saving
  after hand-in, one losing ~25 minutes of typing). psd-sign 0.6.1:
  pre-flight (clean tree, HEAD = `origin/main`, 1.6.1 > v1.6.0),
  archive-only Developer ID + hardened runtime (no re-sign), all seven
  entitlements = `expected-entitlements.txt`, profile "SecureTest Developer
  ID" (expires 2044), `PSDBuildCommit` = HEAD, pkg Installer-signed
  (`net.psd401.securetest.client`), `/releases/latest` → v1.6.1, asset
  sha256 `694c5fd5e516…` = the Desktop pkg. NOT notarized (Apple 403,
  unchanged). No server change. Smoke on THIS build in a real AAC session
  against the origin: normal start, hand-in, the "Handed in" page after the
  lock lifted, no `client_error` (`client/MANUAL-CHECKS.md` "SS-1" row 1,
  "RD-1" row 5); RD-1 rows 1–4 on a Debug build under simulated lockdown.
- **v1.6.0 — 2026-10-07** (built from `fdba1d927c98`, tag on `main` via
  `--target`; v1.5.1 skipped by decision, so its U-15 rides here): fill in
  the blank (dropdowns are the in-page pick-one control with formatted
  options since FB-S2; emphasis around a blank, FB-S1; themed typed blank,
  FB-S4), formatted essays + page-level undo / redo in every text field,
  U-15 ("Time ran out — ask your teacher"), and RT-S2 (Indent reaches a line
  typed right after a list — found by this release's own smoke, `fdba1d9`;
  the first signed build from `84a30b2` was discarded). psd-sign 0.6.1:
  pre-flight (clean tree, HEAD = `origin/main`, 1.6.0 > v1.5.0),
  archive-only Developer ID + hardened runtime (no re-sign), all seven
  entitlements = `expected-entitlements.txt`, profile "SecureTest Developer
  ID" (expires 2044), `PSDBuildCommit` = HEAD, pkg Installer-signed
  (`net.psd401.securetest.client`), `/releases/latest` → v1.6.0, asset
  sha256 `82190e8e…254ee` = the Desktop pkg. NOT notarized (Apple 403,
  unchanged). The design-tool deploy went first the same evening (rev 97,
  `84a30b2`) — the server refuses a fill-in-the-blank test to clients below
  1.6.0 (row 523). Smoke on THIS build in real AAC sessions against the
  origin: formatted dropdowns picked by keyboard, a formatted essay with
  lists and the Indent button after a numbered list, hand-in, `DID END`.
  Records: `client/MANUAL-CHECKS.md` "Fill in the blank (v1.6.0)", "FB-S2 +
  FB-S1", "Formatting in essays" ×2, "U-12 + U-15".
- **v1.5.0 — 2026-10-05** (built from `1bb469ab9657`, tag on `main` via
  `--target`; a feature release): the instant feedback results page after
  `DID END` (IF slice 3, IF-2), EX-2 (an attempt already past its deadline
  + 30 s, or a delivery refused 409 `time_expired`, never reaches
  `begin()`), the `X-SecureTest-Version` header on every request, and two
  fixes found by its own smoke test: the in-page "Back to your tests"
  waits for `DID END` while instant feedback is pending (it used to drop
  the results page — `6cab230`), and EX-3, no questions drawn when the
  session begins with an end already owed (`6cab230` + `1bb469a`; the
  first version read the flag after the main-actor hop and never fired).
  psd-sign 0.6.1: pre-flight (clean tree, HEAD = `origin/main`, 1.5.0 >
  v1.4.0), archive-only Developer ID + hardened runtime (no re-sign), all
  seven entitlements = `expected-entitlements.txt`, profile "SecureTest
  Developer ID" (expires 2044), `PSDBuildCommit` = HEAD, pkg
  Installer-signed (`net.psd401.securetest.client`), `/releases/latest`
  → v1.5.0, asset sha256 `878ba0ce…74da3f1b` = the Desktop pkg. Smoke test
  on THIS build in real AAC sessions on the maintainer's Mac against the
  origin (rev 88), teacher side in Chrome between sessions:
  `client/MANUAL-CHECKS.md` "EX-2" and "v1.5.0 smoke test fixes" (two EX-2
  rows not run: older server, refused join). **NOT NOTARIZED — the same
  deviation as v1.4.0:** the notary service still answers HTTP 403 "A
  required agreement is missing or has expired" (three submissions
  2026-10-05); Jamf / AutoPkg installs are unaffected, browser downloads
  are blocked until notarized, the release notes say so. **Follow-up (now
  two releases):** when Apple accepts submissions, notarize the SAME
  v1.4.0 and v1.5.0 pkgs (and apps) without replacing the assets.
- **v1.4.0 — 2026-10-01** (built from `5dd8d32726f8`, tag on `main`;
  renamed from 1.3.6 the same day — a feature release): read-aloud for
  test content and for students' own answers (word highlight, incl. inside
  answers), on-device speech-to-text with the pre-lockdown permission
  pre-flight and the `speech_preflight` event, and MIN-1 (no minimize).
  First release with `com.apple.security.device.audio-input` (in
  `expected-entitlements.txt`). psd-sign 0.6.1: pre-flight (clean tree,
  HEAD = `origin/main`, 1.4.0 > v1.3.5), archive-only Developer ID +
  hardened runtime (no re-sign), all seven entitlements present, profile
  "SecureTest Developer ID" (expires 2044), `PSDBuildCommit` = HEAD, pkg
  Installer-signed (`net.psd401.securetest.client`), `/releases/latest`
  → v1.4.0, asset sha256 `da20190b…acb799` = the Desktop pkg.
  **NOT NOTARIZED — deliberate deviation:** Apple's notary service
  answered every submission with HTTP 403 "A required agreement is missing
  or has expired"; IT opened a ticket with Apple and confirmed that the
  Jamf / AutoPkg install path does not need notarization (no quarantine
  flag, so no Gatekeeper notarization check). Browser downloads are
  blocked until notarized; the release notes say so. **Follow-up:** when
  Apple's service accepts submissions, notarize the SAME pkg (and app)
  WITHOUT stapling or replacing the asset — Gatekeeper checks the ticket
  online, and AutoPkg has already pulled the file.
- **v1.3.5 — 2026-09-24** (built from `0082272bd4fe`, tag on `main`): the
  EX-1 client (a teacher-moved deadline restarts the running countdown),
  the No-time-limit client half (the peek poll's `time_limit_removed`
  stops the countdown and removes the strip with a notice), keyboard reach
  with macOS Keyboard navigation off (HS-1 + ME-1), ME-3 (KaTeX's TeX
  annotation stripped for VoiceOver), F-A (one sheet on a refused secure
  start), the teardown grace and sign-in logging slices, and the practice
  sitting copy. psd-sign 0.6.0 end to end: pre-flight (clean tree, HEAD =
  `origin/main`, 1.3.5 > v1.3.4), archive-only Developer ID + hardened
  runtime (no re-sign), six entitlements = `expected-entitlements.txt`,
  profile `SecureTest Developer ID` to 2044-08-30, `PSDBuildCommit` = HEAD,
  app + pkg notarized (Accepted) and stapled; pkg sha256 `c0ba0e0d…31f5`,
  and the `/releases/latest/download/` redirect resolves to `/v1.3.5/`
  with the same hash. Hand-run first: the v1.3.5 rows in
  `client/MANUAL-CHECKS.md`, real AAC sessions on a Release build
  (2026-09-22 to 2026-09-24), including "No time limit mid-test" row 5.
  Profile unchanged from v1.3.0.
- **v1.3.4 — 2026-09-21** (built from `2168089cfe31`, tag on `main`): text
  autosave (5 s idle / 30 s ceiling on essay, short_text, table cells,
  inline outline), the deferred spool (a `sitting_closed` write is held
  and sent on the next Resume), H-1 join wording, drawing toolbar roving
  tabindex, the client-hygiene slice (24 h stale-spool purge, nonPersistent
  web view, errors.log cap), and the new app icon. psd-sign 0.6.0 end to
  end: pre-flight (clean tree, HEAD = `origin/main`, 1.3.4 > v1.3.3),
  archive-only Developer ID + hardened runtime, six entitlements =
  `expected-entitlements.txt`, profile `SecureTest Developer ID` to
  2044-08-30, `PSDBuildCommit` = HEAD, app + pkg notarized (Accepted) and
  stapled; pkg sha256 `a8179e3a…2734`. Hand-run first: 15 of 17 v1.3.4
  rows incl. two real AAC sessions (`client/MANUAL-CHECKS.md`). Profile
  unchanged from v1.3.0. Caveat: deployment target 26.4 still has no real
  session on a 26.4 Mac (carried from v1.3.1).
- **v1.3.3 — 2026-09-15** (built from `f2cc2e5`, tag on `main`): row CS —
  Close session / sitting expiry end the student's secure session and
  return them to Your tests ("Your teacher ended the test session." — not a
  hand-in; `docs/close-session-ends-attempts-design.md`), the client
  hygiene slice (24 h stale-spool purge, non-persistent WebKit store,
  `errors.log` cap), `LSApplicationCategoryType` education (archive
  warning gone). First release through psd-sign **0.6.0**: pre-flight
  (clean tree, HEAD = `origin/main`, 1.3.3 > v1.3.2), archive-only,
  Developer ID + hardened runtime already on the archive, six entitlements
  with all four of `expected-entitlements.txt` present, profile to
  2044-08-30, `PSDBuildCommit` = HEAD; app + pkg notarized and stapled
  from the session; `gh release create` by James. Requires the design tool
  at rev 34 / migration 0036 (deployed the same day). Hand-run before
  publishing: the CS path on the Debug build with simulated lockdown
  against the origin (close → sheet in 0.4 s, expiry → sheet, Resume,
  timeline). **Reached the student device through Jamf / AutoPkg
  overnight** (published ~16:35 PT, on the Mac the next morning — the
  realistic expectation is "next day", not "same afternoon"); the real
  session on that build 2026-09-16 closed the row CS rows (Close → sheet
  0.4 s, Hand in, Cmd-Q). No hand install was needed.
- **v1.3.2 — 2026-09-15** (built from `fa39945`, tag on `main`, published
  ~11:25 PT): the end-state audit's two security slices (`ebe20ab` the
  test page exists only while the session is active — no "Stay here", a
  failed or hung begin() refuses instead of rendering; `49ac102` the dev
  watchdog is OFF in Release — v1.3.1 ended every real session at 600 s —
  and every development knob is Debug-only, no-entitlement refuses,
  managed preferences outrank arguments) plus C-8(a) Beside / Above on
  own_page sets. Archive already Developer ID + hardened runtime, six
  entitlements intact, profile embedded; app + pkg notarized and stapled
  from the session (psd-sign 0.5.0), `gh release create` by James.
  `/releases/latest` = 1.3.2, 302. The v1.3.0 profile works unchanged. The
  37 rows of the three 2026-09-15 sections in `MANUAL-CHECKS.md` are the
  hand-run on THIS build (a real session). v1.3.1's 10-minute self-end is
  the reason to move the fleet promptly.
- **v1.3.1 — 2026-09-14** (built from `48afe60`, tag on `main`): deployment
  target 26.4 (was 26.5; IT asked — see "Open" below for the evidence) and
  the T-1 time-limit banner fix. Archive already Developer ID + hardened
  runtime, six entitlements intact, profile embedded; app + pkg notarized
  and stapled from the session (psd-sign 0.5.0), `gh release create` by
  James. `/releases/latest` = 1.3.1, 302. Release notes flag that no real
  session has run on 26.4; the v1.3.0 configuration profile works unchanged.
- **v1.3.0 — 2026-09-11** (built from `c37921e`): managed-preference
  configuration (the section above), no localhost fallback, the not-set-up
  message; plus the time limit, math keypad, drawing tools and the
  multi-source follow-ups since v1.2.0. Release notes carry the "Requires
  configuration profile" block (placeholders). First release that needs the
  profile scoped alongside the pkg. **Installed through Jamf (policy +
  profile) on district Macs 2026-09-14**; the first real-student sittings
  on a Jamf-installed build ran the same day.

## Open

- ~~**Next release: v2.0.3**~~ PUBLISHED 2026-11-09 (see Released). (`MARKETING_VERSION` = 2.0.3, from `main`). The
  native change since v2.0.2 is the answer spool (#182): a sent row is
  deleted only if it still holds what was sent, flushes run one at a time,
  and answer PUT/DELETE give up after 20 s (`APIClient.answerWriteTimeout`).
  It also compiles in the bundled (fallback) page code that production's
  signed renderer has served since 2026-11-02: corrections mode, the scorer
  feedback panel, choice pictures and the stimulus fixes. No server change,
  no version gate. Before publishing: rows 1–4 of "Answer changed mid-send;
  answer-write timeout" ✅ 2026-11-09 (Debug, proxy). The packaged build's
  real AAC session also covers that section's "Normal network" row and the
  core rows of "Corrections mode in the test page" (Marks only, Locks only)
  and "Scorer feedback in the test page" (Panel shows, Answer still saves).
- ~~**Next release: v2.0.2**~~ PUBLISHED 2026-10-25 (see Released). (`MARKETING_VERSION` = 2.0.2, from `main`) — the
  bundle-fetch 409s (#97): since SEC-01 (#94) the delivery route refuses a
  closed sitting (`sitting_closed`) and a handed-in attempt
  (`attempt_submitted`); the client now treats both as expected answers, not
  `BUNDLE FETCH FAILED`. A closed sitting sends the student home told
  (timeline `sitting_closed` `via: "bundle"`); a handed-in attempt goes back
  to Your tests with the handed-in sheet; no secure session is begun in
  either. Both "Bundle fetch refused 409" rows in `MANUAL-CHECKS.md` passed
  2026-10-25 on a Debug build (simulated lockdown; row 1 needed a forced
  stalled network). No server change, no version gate. Built with psd-sign
  from a clean worktree at `origin/main` after this bump merges.
- ~~**Next release: v2.0.1**~~ PUBLISHED 2026-10-24 (see Released). (`MARKETING_VERSION` = 2.0.1, from `main`) — the
  ending-session race fix (#84: Back to your tests waits for `DID END` after
  every hand-in; the page gate never opens when `begin()` started nothing),
  real-AAC rows passed 2026-10-24. Also carries, in the built-in page, what
  production already serves through the signed renderer (v1792904331): the
  race stopgap (#85) and the graphing calculator (row DC) — a Release build
  runs the served renderer, so for students nothing else changes. Built with
  psd-sign from a clean worktree at `origin/main` after this bump merges.
- ~~**Next release: v2.0.0**~~ PUBLISHED 2026-10-24 (see Released). (`MARKETING_VERSION` = 2.0.0, branch
  `v2-renderer`) — the server-delivered renderer
  (`docs/server-delivered-renderer-design.md` slices 4a–4f). Carries WC-2
  (VoiceOver hears the essay word count, no v1.6.4) and everything else on
  `main` at the rebase. Before psd-sign, in order: (1) the slice-3b
  rehearsal with IT (backup key signs a test manifest); (2) a staging
  deploy so staging serves a renderer at or above the minimum version
  (v1791926804 — staging still points at an older one); (3) the "v2.0 —
  served renderer" row "No field, Release refuses"; (4) the RC run on the
  staging Mac (Self Service "Switch to Staging"), real AAC session;
  (5) rebase onto `main`, merge, and release on a light-testing day. No new
  item types or large page edits until the fleet is on v2.0.
- ~~**Next release: v1.6.3**~~ PUBLISHED 2026-10-13 (see Released).
- ~~**Next release: v1.6.1**~~ PUBLISHED 2026-10-08 (see Released). (`MARKETING_VERSION` = 1.6.1). Carries
  **SS-1** (the secure-start backstop is 60 s with a "Still starting the
  secure session…" notice after 20 s — a student's Mac began its session
  after ~36 s and was sent home six times on 2026-10-08) and **RD-1** (with
  instant feedback Off a hand-in replaces the test page with a "Handed in"
  page at `DID END`; writes after a hand-in are ignored and not reported).
  No server change, no version gate. Before psd-sign: `client/MANUAL-CHECKS.md`
  "RD-1" rows 1–4 on a Debug build, then "SS-1" row 1 and "RD-1" row 5 in
  one real AAC session on the signed build.
- ~~**Next release: v1.6.0**~~ PUBLISHED 2026-10-07 (see Released). (`MARKETING_VERSION` = 1.6.0; v1.5.1 SKIPPED by
  decision 2026-10-07, so its U-15 change rides this release). Carries:
  **fill in the blank** (`docs/fill-in-blank-design.md` — sentence with inline
  blanks; dropdowns are an in-page control with formatted options since
  FB-S2), **formatting in essays + page-level undo / redo in every text field**
  (`docs/rich-text-essay-design.md`), **U-15** (`6104c1c`, "Time ran out — ask
  your teacher" beside a disabled Resume). The server refuses a
  fill-in-the-blank test to any client below 1.6.0 before begin()
  (`lib/items/clientSupport.ts`, 409 `client_update_required`, row 523), so
  the design-tool deploy and this release go out the SAME day, deploy first.
  Hand-run 2026-10-07: the v1.6.0 sections of `client/MANUAL-CHECKS.md` plus
  "U-12 + U-15" (EX-2's two remaining rows not exercisable). Before psd-sign:
  the Release smoke on the origin (real AAC: a formatted dropdown blank by
  keyboard, a formatted essay with B / I / U, a list and an indent, hand in),
  then rows 539 / 540 from that essay. Notarization: still blocked unless
  Apple has cleared (Jamf / AutoPkg does not need it).

- ~~No `LSApplicationCategoryType` yet (archive warning).~~ DONE 2026-09-15
  (v1.3.3): `INFOPLIST_KEY_LSApplicationCategoryType =
  public.app-category.education` in both configurations.
- ~~The packaged copy's hand-install on a district Mac (slice 4's last
  row).~~ DONE 2026-09-14 — v1.3.0 reached a district student Mac through
  Jamf (the pkg policy plus the configuration profile above, installed by
  IT without incident); a Finder launch showed Sign in with Google, a real
  student sat two real sessions and handed in, no TCC prompt.
  `MANUAL-CHECKS.md` "Signed build" is the record.
- ~~Next release~~ v1.3.1 (PUBLISHED 2026-09-14) carries the
  time-limit banner fix (the × froze the strip instead of hiding it —
  finding T-1, `docs/time-limit-and-unfinished-attempts-design.md`) and
  **drops the deployment target from 26.5 to 26.4** (IT asked, 2026-09-14).
  Nothing in the client needs 26.5: the highest-gated API it calls is
  `allowsAccessibilityLiveCaptions` at macOS 26.1, there are no
  `#available` checks, and the compiler enforces the floor (a 26.5+ symbol
  would fail the build). The 26.5 floor was a 2026-09-07 decision matching
  the measurement Mac (26.6.2), not a requirement. **26.4 is unverified in a
  real session** — every AAC / TCC / DNS measurement so far ran on 26.6.2
  and James has no 26.4 Mac; the release notes must say so, and IT runs one
  real session on a 26.4 district Mac before the fleet scope widens.
