---
type: Application Overview
title: macOS student client (SecureTest) architecture
description: Structure of the SecureTest client, with the AppKit shell versus the headless SecureTestCore package, the student flow from sign-in to hand-in, the server API client, the offline response spool, the in-app renderer page and how the Swift types mirror the TypeScript wire formats.
tags: [client, swift, appkit, securetestcore, student]
openwiki:
  roles: [architecture, domain]
  change_kinds: [public-api, lifecycle, cross-system]
  source_paths:
    - client/README.md
    - client/SecureTestCore/Package.swift
    - client/SecureTest/AppDelegate.swift
    - client/SecureTest/AssessmentViewController.swift
    - client/SecureTest/SessionEntryViewController.swift
    - client/SecureTest/LockedDownWebView.swift
    - client/SecureTest/RealLockdownSession.swift
    - client/SecureTest/WebViewAuthPresenter.swift
    - client/SecureTest/SecureTest.entitlements
    - client/SecureTestCore/Sources/SecureTestCore/AssessmentLockdown.swift
    - client/SecureTestCore/Sources/SecureTestCore/PageShell.swift
    - client/SecureTestCore/Sources/SecureTestCore/ZoomLevel.swift
    - client/SecureTestCore/Sources/SecureTestCore/OfflineBundle.swift
    - client/SecureTestCore/Sources/SecureTestCore/APIClient.swift
    - client/SecureTestCore/Sources/SecureTestCore/ResponseSpool.swift
    - client/SecureTestCore/Sources/SecureTestCore/DeliveryBundle.swift
    - client/SecureTestCore/Sources/SecureTestCore/DeliveryItem.swift
    - client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
    - client/scripts/vendor-katex.mjs
    - client/scripts/vendor-fonts.mjs
  symbols: [APIClient, HTTPTransport, TokenStore, ResponseSpool, DeliveryBundle, DeliveryItem, AssessmentPage, AttemptEventKind, ClientConfiguration, OfflineBundle]
  test_paths:
    - client/SecureTestCore/Tests/SecureTestCoreTests/APIClientTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/DeliveryBundleTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/ResponseSpoolTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/ResponseSpoolMidSendTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/AnswerWriteTimeoutTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/AssessmentPageTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/OfflineBundleTests.swift
  invariants:
    - All decision logic lives in SecureTestCore so it is testable with swift test and no window server.
    - Answers are written to the local SQLite spool before they are sent.
    - A sent spool row is deleted only if it still holds the payload that was sent; a newer answer written mid-send stays queued.
    - Flushes run one at a time, and each reads the queue at its turn.
    - The Swift delivery model has no case or field that can hold an answer key.
  validation_commands:
    - cd client/SecureTestCore && swift test --filter DeliveryBundleTests
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-61fafffac07a0fdf636cac43
    resource: repo://client/README.md
  - id: openwiki-source-94c21558a859ca882d7a5640
    resource: repo://client/scripts/vendor-fonts.mjs
  - id: openwiki-source-fcc7ff2ecab95f4e104126aa
    resource: repo://client/scripts/vendor-katex.mjs
  - id: openwiki-source-88873ae0cbe00f92562f5ecc
    resource: repo://client/SecureTest/AppDelegate.swift
  - id: openwiki-source-550c5c8e32b6cc4a902e5969
    resource: repo://client/SecureTest/AppVersion.swift
  - id: openwiki-source-c7316b98bce6a62cb555c9d3
    resource: repo://client/SecureTest/AssessmentViewController.swift
  - id: openwiki-source-45dd7c24172545c436fcb727
    resource: repo://client/SecureTest/LockedDownWebView.swift
  - id: openwiki-source-c373b757c206f3b7a01c8bbd
    resource: repo://client/SecureTest/RealLockdownSession.swift
  - id: openwiki-source-9efcd76c2bbe2c2ec0e31f87
    resource: repo://client/SecureTest/SecureTest.entitlements
  - id: openwiki-source-06710559d043249b8b963359
    resource: repo://client/SecureTest/WebViewAuthPresenter.swift
  - id: openwiki-source-8f069d60cb6d184d723fd572
    resource: repo://client/SecureTestCore/Package.swift
  - id: openwiki-source-0181cea933dda169b1bc9deb
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/APIClient.swift
  - id: openwiki-source-dd4d0d90150c6105022ba500
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentLockdown.swift
  - id: openwiki-source-4c14fd6209229dc9b38dd51a
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  - id: openwiki-source-baf1562466de145b7d690937
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/ClientConfiguration.swift
  - id: openwiki-source-be7dded71dd0a9b3a4327906
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/OfflineBundle.swift
  - id: openwiki-source-a67f8ed3baa55e28f5eb63ba
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/PageShell.swift
  - id: openwiki-source-51a823b9ec6fc642580453f0
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/ResponseSpool.swift
  - id: openwiki-source-813af6c57f33b6d4877737b7
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/ZoomLevel.swift
  - id: openwiki-source-deda691463a29a02f631b59c
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/ResponseSpoolMidSendTests.swift
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# macOS student client

The student app renders an assessment delivered by the design tool inside a locked-down `WKWebView`. It supersedes `poc-b-test-loop/client` (kept as the empirical record). Consult this page for the shape of the client and its server contract; the lockdown state machine and the web view hardening are in [lockdown and security](lockdown-and-security.md).

## Two targets, on purpose

| Target | Path | Contents |
|---|---|---|
| `SecureTestCore` (SwiftPM, macOS 14) | `client/SecureTestCore/Sources/SecureTestCore/` | Every decision: API client, bundle models, the spool, the lockdown state machine, the page generator, accommodation mapping, [speech](speech-accommodations.md), countdown, event reporting. `swift test` runs it with no Xcode or window server. |
| `SecureTest` (Xcode app) | `client/SecureTest/` plus `SecureTest.xcodeproj` | Thin AppKit shell: `AppDelegate`, `SessionEntryViewController` (sign-in, "Your tests", code entry), `AssessmentViewController` (the web view), `LockedDownWebView`, `RealLockdownSession`, `SpeechListener`/`SpeechReader`, `WebViewAuthPresenter`. `AppVersion.swift` reads the marketing version and the stamped build commit from `Bundle.main` (it cannot live in Core, which has no app bundle), and `PSDColor.swift` holds the AppKit palette that matches the web page's tokens. |

Why an `.xcodeproj`: SwiftPM packages do not expose the Signing & Capabilities tab where the restricted Automatic Assessment Configuration (AAC) entitlement lives. `RealLockdownSession.swift` is the only file that touches `AutomaticAssessmentConfiguration`; `client/expected-entitlements.txt` records the entitlements a built app should carry (verify with `codesign -d --entitlements -`). The UI cannot be driven headlessly in this environment (per the comments in `APIClient.swift`), so anything not unit-testable in Core is a manual hand-check.

## App shell, web view and session selection

- **Shell.** `AppDelegate` owns the app lifecycle, the one `AssessmentLockdown` controller that lives for the whole app, the in-memory token store and the attempt's event reporter. `AssessmentViewController` hosts the page: it owns the `LockedDownWebView`, the `WKUserContentController` message channels, and the `PageLoadGate` that holds the page back until a lockdown session is active.
- **Session selection.** `AppDelegate.makeLockdown()` picks the `AssessmentLockdown.Session` backing on every `begin()`, in this order: a Debug-only `SECURE_TEST_SIMULATE_LOCKDOWN` override gives a `SimulatedLockdownSession`; a binary whose `RealLockdownSession.binaryHasEntitlement` check passes gets `RealLockdownSession`, which wraps a real `AEAssessmentSession`; otherwise a Debug build falls back to a cooperative `SimulatedLockdownSession`, and a Release build gets `RefusedLockdownSession`. A refused session reports `failedToBegin`, so the test is never drawn on an unlocked Mac. The state machine, watchdog and teardown rules are in [lockdown and security](lockdown-and-security.md).
- **Begin and gate.** For a server-delivered attempt, the lockdown begins when the delivery bundle arrives (`onBundleLoaded` calls `beginLockdown()`), before the page is built. The page build opens only when the lockdown reaches `.active`, and it is refused when the lifecycle returns to `.idle`. The offline `--bundle` path has no lockdown and no gate.
- **Web view.** `LockedDownWebView` is a `WKWebView` subclass that unregisters dragged types, swallows right-mouse menus, opts out of Services requestors and returns no Touch Bar. `AssessmentViewController` builds it with a non-persistent website data store, no JavaScript-opened windows and inline predictions enabled. Host pages load through `loadHostPage` with `baseURL: nil`, and the navigation delegate allows only `about`-scheme loads while a host load is pending. Every other navigation is cancelled and logged.
- **Page channel.** The page's CSP is `default-src 'none'`, with inline style and script allowed and only `data:` fonts and images. Its only way out is one of eight named `WKScriptMessage` channels: `response`, `upload`, `submit`, `home`, `withdraw`, `timer`, `tts` and `stt`.
- **Sign-in is outside the lockdown.** `WebViewAuthPresenter` uses a plain `WKWebView`, not `LockedDownWebView`, with a non-persistent store. It runs on the entry screen, before any session exists.
- **Simulated session.** `SimulatedLockdownSession` has five behaviours: cooperative, refuses to begin, hangs on `end()`, interrupts after begin, and slow to begin. Like the real framework, it drops an `end()` that arrives before `didBegin`. The `SECURE_TEST_SIMULATE_LOCKDOWN` variable selects the behaviour.
- **Build posture caveat.** `AppDelegate` gates development knobs, the offline path and the fallback on `BuildPosture`. That type is referenced but not defined anywhere in the checked-out sources, so the Debug and Release rules on this page follow the call sites and the README. Verify them against the built app before relying on them.

## Student flow

```mermaid
sequenceDiagram
  participant S as Student
  participant App as AppDelegate and entry screen
  participant API as APIClient
  participant Srv as Design tool
  participant LD as AssessmentLockdown
  participant WV as WKWebView page
  participant Sp as ResponseSpool
  S->>App: Sign in with Google (PKCE)
  App->>API: POST /api/auth/exchange
  API->>Srv: id_token
  Srv-->>API: session JWT (held in memory only)
  App->>API: GET /api/me/sittings or POST redeem code
  App->>API: POST /api/attempts then GET delivery bundle
  App->>LD: begin() before showing content
  App->>WV: load AssessmentPage html (no origin)
  WV->>App: named message handler with answer
  App->>Sp: write answer first
  Sp->>Srv: PUT /api/attempts/id/responses/itemId
  S->>WV: Finish
  App->>Srv: POST submit then end lockdown
```

The session JWT lives only in memory (`InMemoryTokenStore`): every launch is signed out and demands a fresh Google sign-in, so nothing outlives the process on a shared lab Mac. The sign-in pieces are `GoogleSignIn.swift`, `PKCE.swift`, `SessionTokenClaims.swift`; the server side is in [auth and access](../design-tool/auth-and-access.md).

## Server contract (`APIClient.swift`)

- Transport is the `HTTPTransport` protocol (`URLSessionTransport` in the app, fakes in tests) and the token store is the `TokenStore` protocol, so every request and response decode is testable offline. The app builds its client with `AppVersion.marketing`, so requests carry the version header `X-SecureTest-Version` that the server's `requiredClientUpgrade` reads ([sittings and attempts](../design-tool/sittings-and-attempts.md)). The header is sent only when the client was constructed with a version, so a client built without one sends no version.
- Server errors are `{ ok: false, error }`; `APIError.refused(status:code:)` carries the string. Codes the UI branches on: `sitting_closed`, `time_expired`, `attempt_submitted`, `session_unavailable`, `not_on_roster`; a 401 means the 8-hour session ended (`isSessionExpired`). The bundle fetch's reaction to `time_expired`, `sitting_closed` and `attempt_submitted` before any session begins is in [refusals before a secure session begins](lockdown-and-security.md#refusals-before-a-secure-session-begins).
- Student-plane endpoints used: `/api/me/sittings` (`MySittings`), `/api/test-sessions/redeem`, `/api/attempts`, `/api/assessments/:id/delivery`, `/api/attempts/:id/responses/:itemId`, upload slots, `/events`, `/peek/pending`, `/submit`, `/api/client-errors`.
- Configuration (`ClientConfiguration`) resolves the server URL and Google client id from launch argument, environment, then MDM managed preference; a Release build inverts the order so a managed preference always wins.

## Wire-format mirror

`DeliveryBundle.swift` and `DeliveryItem.swift` are the Swift mirror of `DeliveryBundleSchema`: an enum with associated values so a `switch` without a default is exhaustive and a new item type breaks the build everywhere it must be handled. `AttemptEventKind` mirrors the server's client-postable event set (`CLIENT_ATTEMPT_EVENT_KINDS`); a new kind must land on both sides together because the server answers 400 to unknown kinds. `GeneratedKatexMacros.swift` is generated from `K12_MACROS` by `client/scripts/vendor-katex.mjs` (fonts by `vendor-fonts.mjs`); never edit it by hand. See [wire formats](../architecture/wire-formats.md) for the recipe that keeps both sides in step.

## Durability: the spool

`ResponseSpool` (an actor over the system SQLite C API, WAL mode) keys rows by (attempt, item) with latest-write-wins, mirroring the server's unique constraint; a `nil` payload is a withdrawal. Rows refused with 409 `sitting_closed` are **held** (`deferred_at` column) rather than dropped, because the same attempt resumes through the next sitting and the write is then accepted. Other permanent refusals are dropped. `UploadGate` and the drawing flow use registered upload slots (presigned to S3 where available, otherwise via an authenticated app route).

Sending is serialized and mid-send safe. `flush(using:only:)` and `flushDeferred(using:only:)` each wait for the previous flush to finish (`serialized`) and read the queue only at their turn, so two flushes never race and the newest queued answer is the one sent. Both take the attempt on screen as `only` (security scan F61): the spool is one file for the whole macOS account, so the signed-in student's token sends and deletes only that attempt's rows, and other attempts' rows wait until that attempt is open again or the purge removes them. A row is deleted only if it still holds the payload that was sent (`removeIfUnchanged`, `payload IS ?`), so an answer the student changed while its previous version was on the wire stays queued. The loop stops at the first network or server failure; a permanent 4xx (not 408 or 429) is dropped, or held when it is `sitting_closed`. Answer PUT and DELETE calls carry a 20-second timeout (`APIClient.answerWriteTimeout`), so a stuck write cannot hold hand-in for the default minute.

```mermaid
flowchart TD
  F[flush or flushDeferred] --> W[wait for the previous flush]
  W --> Q[read the queue at this turn]
  Q --> R{send next row}
  R -->|2xx| D[delete row only if payload unchanged]
  R -->|sitting_closed refusal, a 4xx other than 408 and 429| H[set deferred_at, keep row]
  R -->|other 4xx, not 408 or 429| X[drop row]
  R -->|network error, 408, 429, 5xx or timeout| S[stop, rows stay queued]
```

Caption: a flush sends one row at a time and keeps any row the server has not accepted.

After a successful hand-in the attempt's rows are cleared from the spool (`spool.clear(attemptID:)`). Submit runs only after the spool flush leaves no unsent rows and no drawing upload is in flight, so the server holds every answer before the local copies are removed. Rows of other attempts are purged at launch and whenever the app returns to the entry screen (`AppDelegate.purgeStaleSpooledResponses`, called from launch and `showEntry()`; the store call is `ResponseSpool.purge(keeping:olderThan:)`). Only rows older than `ResponseSpool.staleAfter` (24 hours) go, so a student's only copy of unsent work survives a day offline.

Typed text is saved while the student types, not only on blur (v1.3.4, `docs/client-autosave-and-deferred-spool-design.md`). `AssessmentPage.swift` posts a free-text field through the same send path its `change` handler uses, five seconds after the last keystroke and within thirty seconds of the first unsaved one (`TEXT_AUTOSAVE_IDLE_MS`, `TEXT_AUTOSAVE_CEILING_MS`). Before teardown the page's `flushAllText` saves any dirty field that is not focused, so text typed just before the student switches apps during the timer is not lost. The spool and the server still see one latest-write-wins row per answer, so an autosave is an ordinary write.

## The page

`AssessmentPage.html(...)` builds the whole document from the delivery bundle's **original JSON bytes** (not a re-encoding of the Swift model, so unknown fields are never dropped), vendored KaTeX, item styles and the renderer script, via `PageShell`. `JSONEmbedding.escapeForScriptElement` escapes `<`, `>`, `&`, U+2028/9. Page features are separate files: paging (`BackToTests`, layout), `PageAccommodations` (contrast, font, zoom as attributes on `<html>`; the host's pinch and menu magnification is clamped and stepped by `ZoomLevel.swift`, 1× to 3× in multiplicative 1.25 steps, before it reaches `WKWebView.magnification`), `TextToSpeech`/`SpeechToText`/`MathSpeech`, `TimeLimitCountdown`, the [formatted essay editor](rich-text-essay.md) for rich-text essays, the [math keypad and formula preview](math-keypad.md) on short-text fields, `fillBlankField` for fill-in-the-blank items (dropdown blanks are a page-built pick control rather than a native `<select>`, typed blanks are plain fields, and the question is marked answered only when every blank holds an answer; the full contract is in [fill-in-the-blank items](../design-tool/fill-in-the-blank.md#student-answer)), [`InstantFeedbackPage`](instant-feedback.md), `PeekResponder`/`PeekNotice`, and the drawing canvas ([drawing canvas](drawing-canvas.md)). When the bundle names a calculator, `AssessmentPageCalculator.swift` adds the Calculator button and mounts the vendored graphing engine on first open ([test calculator](../graphing/calculator.md)). Passage highlighting is page code too: when the bundle carries `allow_highlighting`, the page opts stimulus and source bodies into text selection, adds the floating Highlight button and a keyboard sentence cursor, and keeps every mark in page memory ([passage highlighting, client page](../design-tool/passage-highlighting.md#client-page-securetest)). When the bundle names a renderer, the shell fetches it, verifies it and inlines the verified script and styles in place of the bundled copies. Only a Debug build falls back to the bundled page when the bundle names none ([client verification path](signed-renderer.md#client-verification-path); the manifest and signing code are in [signed renderer delivery](signed-renderer.md)). ADR 0018 is still Proposed in the repository, and `BridgeChecks.swift` treats every page message as untrusted input. On a resumed attempt the page refills fields from the bundle's `saved_responses` and `saved_uploads`, as described in [resume prefill](../design-tool/sittings-and-attempts.md#resume-prefill).

Withdrawing an answer is a page action, not a server call of its own. The **Clear answer** button that `choiceList` renders on single- and multiple-choice items is disabled until a box is checked. Pressing it unchecks the item and posts `withdraw` through the bridge; clearing every box of a multiple-choice item does the same. The host turns that into a nil-payload spool row, so the server sees the same `DELETE` as any other withdrawal (see [durability](#durability-the-spool)). A choice's label is rendered through `textWithAssets`, so a choice may hold a picture (`![alt](asset:…)`, added 2026-10-28); a click on that picture selects the choice rather than opening the picture overlay. Plain `essay` answers use the `.essay` rule in `itemStyles`, which gives the box about ten lines of height and lets the student drag it taller.

Keyboard reach is set in page code, not in the host. With macOS Keyboard navigation off (the fleet default), WebKit's Tab stops only at text fields, so `reachByKeyboard` in `AssessmentPage.swift` gives every button, select and checkbox an explicit `tabindex="0"`, including the controls added after the first build through the same observer. Roving groups keep their own 0 / -1 stops (the math keypad, the drawing toolbar, source tabs), and single-choice radios get theirs in `choiceList`. This was the fix for findings HS-1 and ME-1 (the 2026-09-23 district-Mac sitting). Check it with a real Tab walk on a Mac with Keyboard navigation off, not only in Debug.

## Vendored and generated resources

Three scripts in `client/scripts/` produce files that the Swift package ships. The package never runs Bun, so every output is checked in:

- `vendor-katex.mjs` copies KaTeX's JS, CSS, auto-render script and woff2 faces from the design tool's `node_modules/katex` into `SecureTestCore/Sources/SecureTestCore/Resources/katex/`. That is the same version the design tool renders with, so a stem looks the same in the preview and on the student's screen. It also writes `GeneratedKatexMacros.swift` from `K12_MACROS` in `packages/schema/src/macros.ts`. Re-run it after bumping KaTeX or editing the macros: `cd client && bun scripts/vendor-katex.mjs`.
- `vendor-fonts.mjs` copies the brand faces (Inter and Josefin Sans) from `design-tool/app/fonts`. It also downloads the Atkinson Hyperlegible release, which backs the `optional_font` accommodation, at a version pinned in the script. The download is the only network step, and it runs only when re-vendoring. The script fetches before it clears the output directory, so a failed fetch leaves the existing fonts in place. It writes a `MANIFEST` of byte count and SHA-256 per file.
- `launch-client.ts` is a developer-only launcher. It starts a built `SecureTest.app` against a local server and derives the native Google client id from `OIDC_AUDIENCE`. It also passes through development variables such as `SECURE_TEST_SIMULATE_LOCKDOWN`, `SECURE_TEST_DEBUG_CRASH` and `SECURE_TEST_NO_FULLSCREEN`. It is not part of the delivered app or the test path.

Drift is checked by `KatexBundleTests.testVendoredVersionMatchesTheGeneratedConstant`, `PageFontsTests.testVendoredFilesMatchTheManifestAndTheDesignToolOriginals` and the schema package's `packages/schema/test/macros.test.ts`. Never hand-edit `GeneratedKatexMacros.swift`, `Resources/katex` or `Resources/fonts`.

## Offline bundles (no server)

A delivery bundle can also be opened from a file, with no server, attempt or lockdown. This lets the renderer be inspected outside a real sitting. Two entry points feed the same path: the `--bundle <path>` launch argument (`OfflineBundle.argumentPath`) and File → Open Test Bundle…, an open panel. `AssessmentViewController.loadPage` reads the file in the app process, because the sandbox grants read access to open-panel picks, and an argv path only from the app's own container. `OfflineBundle.load` (`SecureTestCore`) rejects non-UTF-8 bytes, decodes through `DeliveryBundle.decode` to prove the bundle is sound, and keeps the original JSON text for `AssessmentPage.html(..., offline: true)`. A decode failure is refused rather than rendered partially, because a student handed fewer items than assigned has no way to notice.

The offline screen is a separate state from a server attempt. `OfflineBundle.canOpen(on:)` allows opening another bundle on the entry or offline screens, and never while a server attempt is on screen (`.serverAttempt`), because replacing the view would drop that attempt's event reporter and spool. Both the menu item and the open command are gated by the app's build-posture check (`BuildPosture.allowsOfflineBundle` in `AppDelegate`). The offline path is a look-at-the-renderer tool, not a delivery path: it sends no events and writes no answers. Its tests are `OfflineBundleTests`.

## Change navigation

| Intent | Start at | Tests |
|---|---|---|
| Offline bundle open path or screen state | `OfflineBundle.swift`, `AssessmentViewController.loadPage`, `AppDelegate` open handlers | `OfflineBundleTests`; the offline page's standing notice is `RendererOfflineNoticeTests`, and the offline flag is in `AssessmentPageTests` |
| New or changed item rendering | `AssessmentPage*.swift` renderer script, `DeliveryItem.swift` | `Renderer*Tests.swift` (e.g. `RendererMatchTests`, `RendererFillBlankTests`) run through `RendererHarness.swift` |
| New API call or error code | `APIClient.swift`, `JoinOutcome.swift`, `JoinErrorCopy.swift` | `APIClientTests`, `JoinOutcomeTests` |
| Changed delivery field | `DeliveryBundle.swift` | `DeliveryBundleTests` plus the TypeScript `delivery.test.ts` |
| Offline/durability behaviour | `ResponseSpool.swift`, `UploadGate.swift` | `ResponseSpoolTests`, `UploadGateTests` |
| Answer sent while changed, flush order, answer write timeout | `ResponseSpool.swift` (`send`, `removeIfUnchanged`, `serialized`), `APIClient.swift` (`answerWriteTimeout`) | `ResponseSpoolMidSendTests` (a changed answer survives its own send), `AnswerWriteTimeoutTests` (writes use the 20 s timeout) |
| One question at a time: pages, pager bar, answered marks | `AssessmentPage.swift` (`buildPaged`, `show`, `refreshMarks`), `DeliveryBundle.swift` (`Layout`) | `RendererPagingTests`, `DeliveryBundleTests` ([paged delivery](paged-delivery.md)) |
| Time limit or closed-sitting UX | `TimeLimitCountdown.swift`, `AttemptEventReporter.swift` | `TimeLimitCountdownTests`, `RendererTimeLimitTests`, `AttemptEventReporterTests` |
| Student's list of sittings (home screen, `/api/me/sittings`) | `MySittings.swift`, `APIClient.swift` | `MySittingsTests` |
| Teacher peek (screenshot request, notice, poll) | `PeekResponder.swift`, `PeekNotice.swift` (see [lockdown and security](lockdown-and-security.md#telemetry-and-diagnostics)) | `PeekResponderTests`, `PeekNoticeTests` |
| Error log, crash lines, error upload | `ClientErrorLog.swift`, `ClientErrorDrain.swift`, `CrashReporter.swift` | `ClientErrorLogTests`, `ClientErrorDrainTests`, `CrashReporterTests` |
| Fill-in-the-blank or table answer capture | `ItemResponse.swift`, `AssessmentPage.swift` (`fillBlankField`) | `ItemResponseFillBlankTests`, `ItemResponseTableTests`, `RendererFillBlankTests`, `RendererTableTests` |
| Hotspot region buttons and region answers ([hotspot items](../design-tool/hotspot-items.md#delivery-and-the-students-answer)) | `AssessmentPage.swift` (`hotspotField`), `DeliveryItem.swift` (`HotspotItem`), `ItemResponse.swift` (`hotspot`) | `RendererHotspotTests`, `RendererKeyboardReachTests`, `RendererPrefillTests`, `RendererImageOverlayTests` |
| "Graph it" board, graph answers on the generic channel, `response.generic` and its caps ([graph items](../graphing/graph-items.md#student-answer-on-the-client)) | `AssessmentPageCalculator.swift` (`graphField`, `mountGraphAnswers`), `ItemResponse.swift` (`generic`), `BridgeChecks.swift` (generic caps), `RendererKeys.swift` | `GraphAnswerShellTests`, `GenericAnswerChannelTests`, `GraphingScriptTests` |
| Formatted essay box, toolbar, undo/redo, paste rule ([rich-text essay editor](rich-text-essay.md)) | `AssessmentPageRichText.swift`, `AssessmentPage.swift` (`richEssayField`, `RICH_TOOLS`) | `RendererRichTextTests` (plus `RendererTextAutosaveTests` for save timing) |
| Drawing canvas tools, auto-save, paper background | `AssessmentPage.swift` drawing section, `PageShell.swift` | `RendererDrawingToolsTests`, `RendererDrawingAutoSaveTests`, `RendererDrawingBackgroundTests` ([drawing canvas](drawing-canvas.md)) |
| Math keypad, formula preview on short-text fields ([math keypad](math-keypad.md)) | `AssessmentPage.swift` (`MATH_KEY_ROWS`, `insertMath`, `mathKeypad`, `formulaTex`) | `RendererMathKeysTests`, `RendererFormulaInputTests`, `RendererKeyboardReachTests`; screen-reader text without the LaTeX source is `RendererTexAnnotationTests`, and the page-wide math pass is `RendererMathPassTests` |
| Order item: numbered rows, Move up and Move down, pointer drag, saved order ([ordering items](../design-tool/order-items.md#student-page-macos-client)) | `AssessmentPage.swift` (`orderField`, `order-row`, `order-move`) | `RendererOrderTests`, `RendererOrderDragTests`, `RendererPrefillTests` |
| `**bold**` and `_italic_` markup in stems, choices, pairs, table labels and stimulus (built as elements, never inside math) | `AssessmentPage.swift` (page renderer) | `RendererEmphasisTests`, `RendererTableTests` |
| Calculator button, panel open and close, and the page glue for a calculator that cannot start ([test calculator](../graphing/calculator.md)) | `AssessmentPageCalculator.swift`, `AssessmentPage.swift` | `RendererCalculatorTests` |
| Single- or multiple-choice answer, Clear answer, one tab stop per single-choice question | `AssessmentPage.swift` (choice rendering, `refreshClear`, `refreshRadioStop`) | `RendererClearAnswerTests`, `RendererKeyboardReachTests`, `RendererPrefillTests` |
| Vendored KaTeX, fonts or macros | `client/scripts/vendor-katex.mjs`, `vendor-fonts.mjs` | `KatexBundleTests`, `PageFontsTests`, `packages/schema/test/macros.test.ts` |

Narrow check: `cd client/SecureTestCore && swift test --filter <TestClass>`. The full `swift test` is moderate; `xcodebuild` of the app is conditional on changes under `client/SecureTest/` or the project file. Never hand-edit generated or vendored resources (`GeneratedKatexMacros.swift`, `Resources/katex`, `Resources/fonts`); rerun the vendor scripts.

Related: [architecture overview](../architecture/overview.md), [testing](../testing/testing-and-validation.md).
