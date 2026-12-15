import AppKit
import SecureTestCore
import WebKit

/// Hosts the locked-down WKWebView that presents the assessment.
///
/// Slice 53 renders multiple-choice and short-text items from a delivery
/// bundle. The remaining five types show a "not available yet" notice rather
/// than an unanswerable stem; slices 54-57 fill them in.
///
/// `.server` fetches the bundle for a joined attempt. `.file` reads one from
/// disk with no server behind it — the embedded sample, `--bundle <path>`, or
/// a File → Open Test Bundle… pick — for exercising the renderer without a
/// rebuild; that path records nothing, reports nothing and never locks down.
final class AssessmentViewController: NSObject, WKScriptMessageHandler, WKNavigationDelegate,
                                       WKUIDelegate {
    /// The one named channel the page may use to reach the host. CSP blocks
    /// fetch/XHR/WebSocket, so this is the only way out of the document.
    static let responseChannel = "response"
    /// Slice 68: drawings come over their own channel because the page cannot
    /// upload anything itself — its CSP forbids every network request — so the
    /// host takes the bytes and does the upload on its behalf.
    static let uploadChannel = "upload"
    /// Slice 73: handing the test in. The host makes the call and then clears
    /// the local queue, which the page cannot do for itself.
    static let submitChannel = "submit"
    /// UX pass 2 (James, 2026-08-31): the in-page "Back to your tests"
    /// button beside the handed-in notice. The page can only ask; the host
    /// owns the navigation.
    static let homeChannel = "home"
    /// Client-fixes batch 1b (#3, 2026-09-03): "Clear answer" on a
    /// multiple-choice item. The page cannot delete its own saved response —
    /// the ingest API is server-side — so it asks the host to withdraw it.
    static let withdrawChannel = "withdraw"
    /// Time limit slice 2 (D-3): the countdown banner's ×. The page hides its
    /// own strip; this tells the host to stop pushing text into it. Nothing
    /// else rides this channel — the clock itself is the host's.
    static let timerChannel = "timer"
    /// Text-to-speech slice 1 (`docs/speech-tools-design.md`): the page's
    /// Speak / Pause / Resume / Stop. The page sends the block's spoken form;
    /// the host owns the voice (`SpeechReader`) and calls back per word.
    static let ttsChannel = "tts"
    /// Speech-to-text slice 3: the page's "Speak my answer" (listen / stop).
    /// The host owns the microphone (`SpeechListener`) and calls back with the
    /// live line and each final phrase.
    static let sttChannel = "stt"

    let view: NSView
    private let webView: LockedDownWebView
    private let log: (String) -> Void
    /// Drawing auto-save (`docs/drawing-tools-design.md` §Auto-save, slice 2):
    /// uploads run in their own Tasks, so the hand-in has to know whether any
    /// is still out. The page flushes its dirty drawings when Finish is
    /// pressed; this is what keeps the submit from overtaking them.
    private let uploadGate = UploadGate()
    /// TTS slice 1: built on the first Speak, so a student without the
    /// accommodation never has a synthesizer at all.
    private var speechReader: SpeechReader?
    /// STT slice 3: what the pre-flight decided for this attempt — `.off`
    /// unless the bundle grants `speech_to_text`. The page is built with it,
    /// and the `stt` channel is refused unless it is `.ready`.
    private(set) var speechToText: SpeechToTextAvailability = .off
    /// Built on the first "Speak my answer".
    private var speechListener: SpeechListener?
    /// On-demand peek: the student-facing notice strip (decision 6.6). The
    /// state is Core's `PeekNotice` (finding 8.1: dismissable, re-shown by
    /// every later peek); the strip below mirrors it — one label plus a
    /// Dismiss button, created on first use, updated in place after that —
    /// "is viewing" at request time, "viewed at H:MM" once the frame has
    /// gone.
    private var peekNotice = PeekNotice()
    private var peekBanner: PeekBannerView?
    private var peekLabel: NSTextField?
    private var peekDismissButton: NSButton?
    /// Time limit slice 2: which notice the strip is currently carrying, so the
    /// auto-dismiss a "5 minutes left" schedules cannot take a peek disclosure
    /// down with it (the peek notice stays until the student closes it — 8.1).
    private var noticeToken = 0
    /// Time limit slice 2: set once the clock has run out. The server answers
    /// 409 `time_expired` to anything the spool sends after that, which the
    /// spool already treats as permanent and drops (`isPermanent`); this stops
    /// the drop from ALSO being reported as a client error. The student has
    /// been told the test is over by the sheet — a red notice on the teacher's
    /// monitor for the expected aftermath is noise, not a signal.
    var timeExpired = false
    /// Row CS (`docs/close-session-ends-attempts-design.md`, D-5): set once the
    /// server has said this attempt's sitting is closed (or expired). Same
    /// purpose as `timeExpired` above — from here the server refuses every
    /// write with 409 `sitting_closed`, which the spool drops, and those drops
    /// are the EXPECTED aftermath rather than a client error worth a red row on
    /// the teacher's monitor.
    var sittingClosed = false
    /// How many navigations the HOST still owes the web view. Every
    /// `loadHTMLString` this controller issues goes through `loadHostPage`,
    /// which increments this; the navigation delegate allows an `about:`
    /// navigation only while it is positive. A bool was the original shape and
    /// blanked the `.server` path, which legitimately loads twice — the
    /// "Loading your test…" notice and then the real page.
    private var pendingHostLoads = 0

    /// C-4 / D-7: the pinch clamp. `allowsMagnification` gives WKWebView the
    /// gesture but no bounds of its own, and there is no "the gesture ended"
    /// callback on the view — so the clamp is applied to the gesture's RESULT:
    /// KVO reports each magnification the pinch settles on and this pulls it
    /// back inside 1–3× when it went outside.
    private var magnificationObservation: NSKeyValueObservation?
    /// Set while this controller is the one writing `magnification`, so the
    /// observer above does not re-enter on its own correction.
    private var settingMagnification = false

    /// Observability slice 4: the `BLOCKED …` family in one place. The stderr
    /// text is unchanged — the file line is the addition. `what` is the short
    /// stable token that becomes the error kind's context; nothing from the
    /// page's content ever goes in (redaction rule, design page).
    private func blocked(_ what: String, detail: String = "") {
        log("BLOCKED \(what)\(detail.isEmpty ? "" : ": \(detail)")")
        var context = ["what": what]
        if !detail.isEmpty { context["detail"] = detail }
        AppDelegate.logError(kind: "blocked", message: what, context: context)
    }

    /// Kept so later slices can resolve an item id back to the item it answers
    /// (word caps, required-item checks) without re-parsing the payload.
    private(set) var bundle: DeliveryBundle? {
        didSet { itemTable = nil }
    }
    /// Built once from `bundle` on the first page payload (bridge audit H-2).
    private var itemTable: BridgeItemTable?
    /// When the server bundle arrived. The time limit counts from HERE
    /// (`DeliveryBundle.deadline(receivedAt:)`), not from the lockdown begin:
    /// the STT pre-flight (slice 3, up to 20 s) sits between the two, and a
    /// countdown started after it would run up to 20 s past the server's
    /// deadline, eating the 30 s write grace (James, 2026-10-01: preparation
    /// time comes out of the student's time).
    private(set) var bundleReceivedAt: Date?

    /// Slice 69: the clipboard policy lives on the bundle, so the host cannot
    /// know it until the bundle arrives. Called on the main actor once it has.
    var onBundleLoaded: ((DeliveryBundle) -> Void)?
    /// STT failure visibility (2026-10-01): the pre-flight's report, once per
    /// load, only for a student granted `speech_to_text`. The host posts it
    /// as a `speech_preflight` attempt event.
    var onSpeechPreflight: ((SpeechToTextPreflight) -> Void)?
    /// AAC-1: fires after the server CONFIRMS the hand-in. The host ends the
    /// assessment session here — hand-in returns the Mac to the student.
    ///
    /// IF slice 3: carries the instant feedback the submit response held, or
    /// nil (feedback off, an older server, an unreadable object). The host
    /// keeps it and shows it only after the session has ended — never inside
    /// the lockdown, and the hand-in never waits on it.
    var onHandedIn: ((InstantFeedback?) -> Void)?

    /// UX pass 2: the page asked to go back to "Your tests" (post-hand-in).
    var onBackToTests: (() -> Void)?

    /// Time limit slice 2 (D-3): the student pressed the countdown banner's ×.
    var onTimerDismissed: (() -> Void)?

    /// Row CS (D-4 / D-5): the server refused a write with 409
    /// `sitting_closed` — the teacher closed the test session, or it ran out.
    /// Fires at most once per controller; the host ends the secure session and
    /// sends the student home. NOT called on the main actor (the spool's flush
    /// runs on its own Task), so the host hops.
    /// The argument says what was refused — "write" (a response, drawing
    /// slot or the submit) or "bundle" (the delivery fetch, SEC-01) — for the
    /// log and the teacher's timeline.
    var onSittingClosed: ((String) -> Void)?

    /// C-1 (`docs/multi-source-stimulus-design.md`): the page build waits on
    /// this before it reads the viewport width, because `onBundleLoaded` begins
    /// lockdown and the AAC transition is still resizing the window at that
    /// moment. Set by the host immediately after `init`, which is before the
    /// fetch Task gets to run; nil (the offline path, and any host that does not
    /// lock down) means no wait at all.
    ///
    /// Security slice 1 (2026-09-15): it is also the thing that decides whether
    /// the test is built AT ALL — only `.opened` (the session is active) may.
    var pageLoadGate: PageLoadGate?

    /// Security slice 1: the gate refused or timed out, so no test page was
    /// built and none will be. The host ends whatever is up, goes back to
    /// "Your tests" and tells the student. The string is a short stable token
    /// for the log, never page content.
    var onCouldNotStartSecurely: ((String) -> Void)?

    /// EX-2 (2026-10-05): this attempt's time had already run out when it
    /// arrived — either the bundle's own deadline is past (beyond the server's
    /// 30 s grace) or the delivery route refused it 409 `time_expired`. Fired
    /// BEFORE `onBundleLoaded`, so no secure session is begun and no page is
    /// built; the host goes home and says so. The string is a short stable
    /// token for the log ("bundle" or "server").
    var onTimeRanOutBeforeStart: ((String) -> Void)?

    /// Server-delivered renderer slice 4c (D-6, D-11): the signed renderer the
    /// bundle names could not be fetched or verified, or (Release) the bundle
    /// named none. Fired BEFORE `onBundleLoaded`, so no secure session is
    /// begun and no page is built; the host goes home and says so.
    var onRendererRefused: ((RendererStart.Refusal) -> Void)?

    /// SEC-01 (server PR #94): the delivery route refused the bundle 409
    /// `attempt_submitted` — a teacher handed the attempt in while it loaded.
    /// Fired BEFORE `onBundleLoaded`, so no secure session is begun and no
    /// page is built; the host goes home and says so (the attempt screen's
    /// peek poll and countdown go with it).
    var onHandedInBeforeStart: (() -> Void)?

    /// Slice 4c: the verified served renderer this attempt's page is built
    /// from; nil until it loads, and nil on the bundled paths (offline, Debug
    /// fallback). The host keeps its hash out of the cache eviction.
    private(set) var loadedRenderer: LoadedRenderer?

    /// Security slice 1: set by the host when this controller leaves the
    /// screen (`showEntry`). The fetch Task below checks it after every
    /// suspension, so a gate that opens late — after an emergency end has
    /// already sent the student home — cannot load the test into a controller
    /// nobody is looking at.
    ///
    /// A flag rather than cancelling the Task, and rather than relying on
    /// deallocation: `WKUserContentController` retains its message handlers,
    /// so this object outlives the window it was built for.
    private(set) var isRetired = false

    /// RD-1 (2026-10-08): set once the server has confirmed the hand-in. From
    /// then on the page's response, drawing and withdraw messages are ignored:
    /// the server refuses every write to a submitted attempt, and before this
    /// a student still typing into the test page (instant feedback Off) had
    /// each autosave spooled, refused and reported as lost answers.
    private var handedIn = false

    /// Security slice 1: before the host tears the attempt screen down after a
    /// session end, give the page one chance to post what is still only in a
    /// field — an essay or short text posts on `change`, which needs a blur —
    /// and to flush dirty drawings. The message hop from the page to
    /// `record()` is asynchronous, so `done` runs a beat later; the spool row
    /// is written before anything is sent, so the trip home loses nothing
    /// that reached it.
    func flushPendingInput(then done: @escaping @MainActor () -> Void) {
        // TTS slice 1: every non-hand-in end comes through here first.
        stopSpeech(reason: "session ending")
        stopListening(reason: "session ending")
        webView.evaluateJavaScript(
            "window.__secureTestFlushInput ? window.__secureTestFlushInput() : false;"
        ) { _, _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                MainActor.assumeIsolated { done() }
            }
        }
    }

    /// Called by the host as it tears the attempt screen down.
    func retire() {
        guard !isRetired else { return }
        isRetired = true
        stopSpeech(reason: "attempt screen torn down")
        stopListening(reason: "attempt screen torn down")
        webView.stopLoading()
        log("assessment controller retired — no further page loads")
    }

    /// Where the assessment comes from. `.file` keeps the offline path that
    /// slice 53 established — it is the only way to look at the renderer in this
    /// environment — while `.server` is the real one. The file URL is whatever
    /// the host resolved (argv, embedded sample, or an open-panel pick, which
    /// is the one the sandbox's `files.user-selected` entitlement covers); nil
    /// shows the "no bundle" notice.
    enum Source {
        case file(URL?)
        case server(client: APIClient, assessmentID: String, attemptID: String)
    }

    private let source: Source
    private var spool: ResponseSpool?

    init(source: Source = .file(nil), log: @escaping (String) -> Void = { _ in }) {
        self.source = source
        self.log = log

        let config = WKWebViewConfiguration()
        let controller = WKUserContentController()
        config.userContentController = controller
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        // Client hygiene (2026-09-15, audit #19): nothing this web view touches
        // is written to the on-disk WebKit store, matching what
        // `WebViewAuthPresenter` already does for the sign-in sheet. The page
        // is loaded with `baseURL: nil` (a no-origin document — no
        // localStorage, no cookies), served from a string rather than the
        // network, under `default-src 'none'` with images inline as base64, so
        // there is nothing here that persistence was carrying: no cache entry,
        // no site data, no favicon record of a student's test left in the
        // container for the next user of a shared Mac.
        config.websiteDataStore = .nonPersistent()
        // AAC-2b follow-up 3.2: inline predictions default OFF on macOS, so
        // the `word_completion` accommodation could never render (2026-08-28
        // hand-run). Unconditionally true is safe: the bundle isn't known
        // when this configuration is built, and inside a real session the
        // AAC `allowsPredictiveKeyboard` knob (slice 94's plan) enforces
        // per-student — an ungranted student's session keeps it suppressed.
        config.allowsInlinePredictions = true

        self.webView = LockedDownWebView(frame: .zero, configuration: config)
        self.webView.allowsLinkPreview = false
        // C-4 / D-7 (2026-09-09, docs/multi-source-stimulus-design.md): a chart
        // imported from a PDF prints small, and a student cannot read it. The
        // trackpad pinch is the gesture they already know; the Session menu's
        // three items are the keyboard path, and both go through `ZoomLevel`.
        self.webView.allowsMagnification = true

        let container = NSView(frame: NSRect(x: 0, y: 0, width: 980, height: 700))
        // Batch 4 slice D: the ground behind and around the web view is
        // Pacific, so what shows before the first paint, in the gap between
        // host loads, and after "End secure session" is district colour and
        // not system grey (James, 2026-09-07). The web view still covers the
        // whole container, so this changes no pixel the page itself owns —
        // including the `cacheDisplay` peek frame.
        container.wantsLayer = true
        container.layer?.backgroundColor = PSDColor.pacific.cgColor
        webView.frame = container.bounds
        webView.autoresizingMask = [.width, .height]
        container.addSubview(webView)
        self.view = container

        super.init()
        controller.add(self, name: Self.responseChannel)
        controller.add(self, name: Self.uploadChannel)
        controller.add(self, name: Self.submitChannel)
        controller.add(self, name: Self.homeChannel)
        controller.add(self, name: Self.withdrawChannel)
        controller.add(self, name: Self.timerChannel)
        controller.add(self, name: Self.ttsChannel)
        controller.add(self, name: Self.sttChannel)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        magnificationObservation = webView.observe(\.magnification, options: [.new]) {
            [weak self] view, _ in
            guard let self, !self.settingMagnification else { return }
            let current = Double(view.magnification)
            let clamped = ZoomLevel.clamp(current)
            guard abs(clamped - current) > 0.001 else { return }
            self.applyMagnification(clamped)
            self.log(String(format: "zoom: pinch clamped to %.2fx", clamped))
        }

        // baseURL: nil produces a no-origin document, which WebKit denies
        // localStorage and document.cookie outright (PoC-B auto-probes). A test
        // page therefore cannot persist anything across items or relaunches.
        switch source {
        case .file(let url):
            loadHostPage(loadPage(from: url))
        case .server(let client, let assessmentID, let attemptID):
            loadHostPage(Self.noticePage("Loading your test…", detail: ""))
            Task { @MainActor [weak self] in
                guard let self else { return }
                do {
                    // v1.3.4 (`docs/client-autosave-and-deferred-spool-design.md`
                    // D-5): answers the server refused with 409 `sitting_closed`
                    // are still on this Mac. The join that got us here rebound
                    // the attempt to an open sitting, so they will be accepted
                    // now — and they go BEFORE the bundle is fetched, because
                    // the bundle carries the P-1 prefill: sent first, the
                    // restored field shows the student's own last words instead
                    // of the server's older copy.
                    await self.flushDeferredResponses(using: client, attemptID: attemptID)
                    guard !self.isRetired else {
                        self.log("deferred flush completed after the attempt screen went away — bundle not fetched")
                        return
                    }
                    // Working-time clock slice 4 (D2): a same-sitting rejoin
                    // on a working-time test is refused 409
                    // `rejoin_needs_approval` until the teacher presses "Let
                    // back in". Refused here, before begin() — so the wait
                    // holds no secure session — and asked again on its own.
                    let (bundle, json) = try await RejoinWait.run(
                        shouldContinue: { [weak self] in self.map { !$0.isRetired } ?? false },
                        onWaiting: { [weak self] in
                            guard let self else { return }
                            self.log("rejoin: waiting for the teacher's Let back in — retrying every 10 s")
                            self.loadHostPage(Self.noticePage(
                                JoinErrorCopy.rejoinWaitingMessage,
                                detail: JoinErrorCopy.rejoinWaitingInformative))
                        }
                    ) {
                        try await client.fetchBundle(assessmentID: assessmentID)
                    }
                    guard !self.isRetired else {
                        self.log("bundle fetch completed after the attempt screen went away — discarded")
                        return
                    }
                    self.bundle = bundle
                    self.bundleReceivedAt = Date()
                    self.log("bundle fetched: \(bundle.items.count) items")
                    // EX-2: an attempt whose time already ran out never gets a
                    // secure session — before the STT pre-flight (no prompts for
                    // a test that will not open) and before `onBundleLoaded`,
                    // which is what calls begin(). Older servers still answer
                    // 200 for such an attempt, so this check stays even now
                    // that the route refuses it.
                    if bundle.isPastDeadline(receivedAt: self.bundleReceivedAt ?? Date()) {
                        self.log("time limit: already past on arrival — not starting the secure session")
                        self.onTimeRanOutBeforeStart?("bundle")
                        return
                    }
                    // Server-delivered renderer slice 4c (D-6, D-11): the
                    // page's code is fetched and verified HERE — after the
                    // bundle and the deadline check, before the STT pre-flight
                    // and `onBundleLoaded` (which begins lockdown) — so a
                    // refusal never starts a secure session or asks for the
                    // microphone. The "Loading your test…" notice stays up
                    // meanwhile. A failure refuses in Debug too; only a bundle
                    // that names NO renderer falls back to the bundled page,
                    // and only in Debug (local dev servers do not set
                    // RENDERER_DELIVERY).
                    let isDebug = BuildPosture.isDebug
                    let rendererOutcome = await RendererStart.resolve(
                        ref: bundle.renderer,
                        allowsBundledFallback: isDebug
                    ) { ref in
                        await RendererLoader.load(
                            ref: ref,
                            fetcher: client,
                            cache: RendererCache(),
                            publicKeysPEM: RendererStart.trustedKeys(includeDevKey: isDebug),
                            minimumVersion: RendererPolicy.minimumVersion,
                            supported: RendererCapabilities.supported,
                            log: { AppDelegate.log($0) }
                        )
                    }
                    guard !self.isRetired else {
                        self.log("renderer load completed after the attempt screen went away — discarded")
                        return
                    }
                    switch rendererOutcome {
                    case .served(let renderer):
                        self.loadedRenderer = renderer
                        self.log(RendererStart.logLine(for: renderer))
                    case .bundled:
                        self.log(RendererStart.logLine(for: nil)
                            + " — the bundle names no renderer (server without RENDERER_DELIVERY)")
                    case .refused(let refusal):
                        self.log("renderer: REFUSED — \(refusal.logLine); not starting the secure session")
                        self.onRendererRefused?(refusal)
                        return
                    }
                    self.log("tts: \(TextToSpeechScope(accommodations: bundle.accommodations).logDescription)")
                    // STT slice 3 (PoC-A finding #16): the microphone and
                    // speech-recognition prompts and the transcriber's assets
                    // are settled HERE — after the bundle says the student is
                    // granted `speech_to_text`, and before `onBundleLoaded`,
                    // which is what begins lockdown. A first prompt inside the
                    // session would be hidden behind the lockout and hang.
                    // Capped (`SpeechToText.preflightBudget`); any outcome
                    // other than ready proceeds without speech-to-text. A
                    // student without the grant skips this entirely, so their
                    // begin sequence is unchanged.
                    if SpeechToText.isGranted(bundle.accommodations) {
                        let report = await SpeechPreflight.run(log: self.log)
                        self.speechToText = report.availability
                        // Failure visibility (2026-10-01): one
                        // `speech_preflight` event, whatever the outcome, so
                        // the teacher's Monitor can say when it was not ready.
                        self.onSpeechPreflight?(report)
                        guard !self.isRetired else {
                            self.log("stt pre-flight completed after the attempt screen went away — discarded")
                            return
                        }
                    }
                    self.onBundleLoaded?(bundle)
                    // C-1: `onBundleLoaded` is what begins lockdown, and the
                    // AAC begin() transition resizes the window — so build the
                    // page only once the session is ACTIVE, or the renderer's
                    // one-shot width read takes a `side_by_side` set to the
                    // own_page fallback. The student sees the "Loading your
                    // test…" notice meanwhile; the offline path passes no gate
                    // and never waits.
                    //
                    // Security slice 1 (2026-09-15 end-state audit): the other
                    // two outcomes do NOT build the page. A begin() that failed
                    // (`.refused`) used to open this gate like any other settled
                    // state and hand the whole test to an unlocked Mac; a
                    // session that never answers (`.timedOut`) used to be built
                    // "anyway" after 5 s. A real begin() usually answers in
                    // about two seconds; SS-1 (2026-10-08) found a student's
                    // Mac answering after ~36 s, which the old 20 s backstop
                    // sent home six times. So the backstop is 60 s, and past
                    // 20 s the notice says the session is still starting. A
                    // hung one still costs the student a rejoin rather than
                    // the test's protection.
                    if let gate = self.pageLoadGate {
                        let outcome = await gate.wait(
                            timeout: .seconds(60),
                            slowAfter: .seconds(20),
                            onSlow: { @MainActor [weak self] in
                                guard let self, !self.isRetired else { return }
                                self.log("page load gate: still shut after 20 s — waiting up to 60 s")
                                self.loadHostPage(Self.noticePage(
                                    "Still starting the secure session…",
                                    detail: "This Mac is taking longer than usual. Please wait — your test will open by itself."))
                            })
                        guard !self.isRetired else {
                            self.log("page load gate settled after the attempt screen went away — discarded")
                            return
                        }
                        switch outcome {
                        case .opened:
                            self.log("page load gate: opened")
                        case .refused:
                            self.log("page load gate: REFUSED — the secure session never became active; the test is NOT being shown")
                            self.onCouldNotStartSecurely?("session_refused")
                            return
                        case .timedOut:
                            self.log("page load gate: TIMED OUT after 60 s — the secure session never answered; the test is NOT being shown")
                            self.onCouldNotStartSecurely?("session_timeout")
                            return
                        }
                    }
                    self.loadHostPage(AssessmentPage.html(
                        title: bundle.title, bundleJSON: json, speechToText: self.speechToText,
                        renderer: self.loadedRenderer))
                } catch let error as APIError where error.isTimeExpired {
                    // EX-2: the delivery route refused the attempt as past its
                    // deadline. Not a fetch failure — the expected answer for a
                    // resume after time ran out — so no error log line.
                    guard !self.isRetired else { return }
                    self.log("time limit: server refused the bundle (time_expired) — not starting the secure session")
                    self.onTimeRanOutBeforeStart?("server")
                } catch let error as APIError where error.isRejoinNeedsApproval {
                    // Slice 4: still not let back in when `RejoinWait` stopped
                    // asking (or the screen went away). Expected, so no error
                    // log line; lockdown was never begun.
                    guard !self.isRetired else { return }
                    self.log("rejoin: no Let back in within the wait — not starting the secure session")
                    self.loadHostPage(Self.noticePage(
                        JoinErrorCopy.rejoinGaveUpMessage,
                        detail: JoinErrorCopy.rejoinGaveUpInformative,
                        homeButton: true))
                } catch let error as APIError where error.isSittingClosed {
                    // SEC-01 (server PR #94): the delivery route now refuses a
                    // closed sitting. The teacher closed it during the deferred
                    // flush above — an expected answer, not a fetch failure.
                    // Lockdown was never begun, so the host sends the student
                    // home told (`sittingClosedDuringAttempt`).
                    guard !self.isRetired else { return }
                    self.log("bundle refused: the sitting is closed — not starting the secure session")
                    self.noteSittingClosed(via: "bundle")
                } catch let error as APIError where error.isAttemptSubmitted {
                    // SEC-01 (server PR #94): refused because the attempt was
                    // handed in (a teacher's hand-in during the flush above).
                    // Expected, so no error log line; same words as the join.
                    guard !self.isRetired else { return }
                    self.log("bundle refused: the attempt is already handed in — not starting the secure session")
                    self.onHandedInBeforeStart?()
                } catch {
                    // Refusing beats rendering a partial test: a student handed
                    // fewer items than assigned has no way to know.
                    self.log("BUNDLE FETCH FAILED: \(error)")
                    AppDelegate.logError(
                        kind: "bundle_fetch_failed",
                        message: "\(error)",
                        context: ["assessment_id": assessmentID]
                    )
                    self.loadHostPage(Self.noticePage(
                        "This test could not be opened.",
                        detail: SessionEntryViewController.message(for: error),
                        homeButton: true
                    ))
                }
            }
        }
    }

    // MARK: Page construction

    /// The ONLY way this controller loads content into the web view: the
    /// navigation it triggers is pre-authorized by the counter the delegate
    /// spends. `baseURL: nil` keeps the no-origin posture.
    private func loadHostPage(_ html: String) {
        pendingHostLoads += 1
        webView.loadHTMLString(html, baseURL: nil)
    }

    /// The offline path. Reading happens here, in the app, because it is the
    /// process the sandbox granted: an open-panel pick is readable for this
    /// launch by `files.user-selected.read-only`, an argv path only from the
    /// app's own container. What the bytes become is `OfflineBundle.load`
    /// (Core, tested): decode to prove them sound, then hand the page the
    /// ORIGINAL text — re-encoding from the model would silently drop any
    /// field this build does not yet know about.
    private func loadPage(from url: URL?) -> String {
        guard let url else {
            return Self.noticePage(
                "No assessment bundle available.",
                detail: "Use File → Open Test Bundle…, pass --bundle <path>, or rebuild with Resources/sample-delivery.json in place."
            )
        }
        guard let data = try? Data(contentsOf: url) else {
            log("could not read bundle at \(url.path)")
            return Self.noticePage(
                "No assessment bundle available.",
                detail: "The file could not be read: \(url.lastPathComponent)"
            )
        }
        log("bundle source: \(url.path)")
        do {
            let loaded = try OfflineBundle.load(data)
            self.bundle = loaded.bundle
            log("bundle loaded: \(loaded.bundle.items.count) items, test_id=\(loaded.bundle.testId)")
            onBundleLoaded?(loaded.bundle)
            // Finding 8.5: the page is told this is the offline path, so its
            // save / hand-in labels state that instead of waiting on a host
            // callback that (by design, above) never comes.
            return AssessmentPage.html(title: loaded.bundle.title, bundleJSON: loaded.json, offline: true)
        } catch {
            // An undecodable bundle means client/design-tool version skew (or,
            // from the open panel, simply not a bundle). Refusing beats
            // rendering a partial test: a student handed fewer items than
            // assigned has no way to know.
            log("BUNDLE REJECTED: \(error)")
            AppDelegate.logError(kind: "bundle_rejected", message: "\(error)")
            return Self.noticePage(
                "This assessment could not be opened.",
                detail: "The test package is not readable by this version of the app."
            )
        }
    }

    /// The notice pages (loading / bundle failed / no bundle) on the PSD
    /// palette.
    ///
    /// Passed through `PageShell.document(styles:)` — an existing hook —
    /// rather than edited into `PageShell.baseStyles`, which the theme-layer
    /// slice (A) owns. Every colour reads a token with the literal as its
    /// fallback, so this page is correct both before slice A lands and after,
    /// when `:root` supplies the same values.
    ///
    /// TODO (slice A follow-up): once the theme layer is in, drop the
    /// fallbacks here and let the tokens stand alone.
    static let noticeStyles = """
    body { background: var(--paper, #ffffff); color: var(--ink, #25424c); }
    .notice { max-width: 560px; margin: 8vh auto 0; }
    .notice h1 {
      font: 600 24px var(--font-heading, -apple-system, system-ui, sans-serif);
      color: var(--ink, #25424c);
      margin: 0 0 20px;
    }
    .notice-card {
      background: var(--panel, #eeebe4);
      border: 1px solid var(--panel-line, #d7cdbe);
      border-radius: 10px;
      padding: 20px 24px;
    }
    .notice-message { margin: 0; font-size: 17px; line-height: 1.4; }
    .notice-detail {
      margin: 10px 0 0;
      font-size: 14px;
      line-height: 1.5;
      color: var(--ink-soft, #5a6c73);
    }
    """

    /// `homeButton` (client release queue item 3): only for a failure notice
    /// shown before any secure session began — see `NoticeHomeButton`.
    private static func noticePage(_ message: String, detail: String, homeButton: Bool = false) -> String {
        PageShell.document(
            title: Brand.productName,
            styles: homeButton ? [noticeStyles, NoticeHomeButton.styles] : [noticeStyles],
            scripts: homeButton ? [NoticeHomeButton.script] : [],
            body: """
            <div class="notice">
              <h1>\(HTMLEscape.text(Brand.productName))</h1>
              <div class="notice-card">
                <p class="notice-message">\(HTMLEscape.text(message))</p>
                <p class="notice-detail">\(HTMLEscape.text(detail))</p>
              </div>
              \(homeButton ? NoticeHomeButton.markup : "")
            </div>
            """
        )
    }

    // MARK: instant feedback (IF slice 3)

    /// D-2: the results page, loaded into this controller's web view after
    /// the secure session has ended. Reusing the attempt's web view rather
    /// than a new screen keeps what the student already has: the bundle's
    /// accommodations (contrast, font, zoom — and the read-aloud grant, which
    /// `handleSpeech` checks against this same bundle), the magnification
    /// they set, and the `home` channel the Done button posts on, which the
    /// host already routes to "Your tests".
    func showFeedback(_ feedback: InstantFeedback) {
        guard !isRetired else { return }
        stopSpeech(reason: "results page")
        stopListening(reason: "results page")
        log("instant feedback: showing the results page (\(feedback.level.rawValue), \(feedback.items?.count ?? 0) rows)")
        loadHostPage(InstantFeedbackPage.html(
            feedback,
            accommodations: bundle?.accommodations ?? [:]
        ))
        // Return / Escape are handled by the page; it needs the key focus.
        view.window?.makeFirstResponder(webView)
    }

    /// RD-1: the hand-in's landing when the assessment sends no feedback —
    /// replaces the test page at the session's end, the way `showFeedback`
    /// does, so nothing on screen can still be typed into.
    func showHandedIn() {
        guard !isRetired else { return }
        stopSpeech(reason: "handed-in page")
        stopListening(reason: "handed-in page")
        log("handed in: showing the handed-in page (no instant feedback)")
        loadHostPage(InstantFeedbackPage.handedInHTML(
            accommodations: bundle?.accommodations ?? [:]
        ))
        view.window?.makeFirstResponder(webView)
    }

    /// Ending-session race (2026-10-24): "Back to your tests" was pressed
    /// after the hand-in, before `DID END`. The press waits for the session to
    /// end; this says so instead of leaving the button looking dead. The
    /// results page, the handed-in page or "Your tests" replaces it at
    /// `DID END`.
    func showFinishingSession() {
        guard !isRetired else { return }
        stopSpeech(reason: "finishing secure session")
        stopListening(reason: "finishing secure session")
        log("handed in: showing the finishing-secure-session notice")
        loadHostPage(Self.noticePage(
            "Finishing your secure session…",
            detail: "Your test is handed in. This takes a few seconds."
        ))
    }

    // MARK: zoom (C-4 / D-7)

    /// The three Session-menu items land here. They go through the MENU rather
    /// than through the page's own key handling so the shortcuts still work
    /// inside a real AAC session, the same reasoning as Cmd-E.
    func zoomIn() { setZoom(ZoomLevel.zoomedIn(from: Double(webView.magnification))) }

    func zoomOut() { setZoom(ZoomLevel.zoomedOut(from: Double(webView.magnification))) }

    func actualSize() { setZoom(ZoomLevel.minimum) }

    /// RT-1 / RT-2 diagnostics (docs/rich-text-essay-design.md §Progress,
    /// Debug builds only — the menu item does not exist in Release): writes
    /// each formatting box's live DOM and the selection to the app log, so the
    /// WebKit structure behind the stray empty line and the caret jump can be
    /// read without an inspectable web view. Host-initiated; adds nothing to
    /// the page's message bridge.
    func debugDumpFormattingBoxes() {
        let script = """
        (function () {
          function path(node, root) {
            var p = [];
            while (node && node !== root) {
              var parent = node.parentNode;
              if (!parent) break;
              p.unshift(Array.prototype.indexOf.call(parent.childNodes, node) +
                (node.nodeType === 1 ? ':' + node.nodeName.toLowerCase() : ':#text'));
              node = parent;
            }
            return p.join('/');
          }
          var sel = window.getSelection();
          return JSON.stringify(Array.prototype.map.call(
            document.querySelectorAll('[contenteditable="true"]'),
            function (box) {
              var inBox = sel && sel.rangeCount && box.contains(sel.anchorNode);
              return {
                html: box.innerHTML,
                anchor: inBox ? path(sel.anchorNode, box) + '@' + sel.anchorOffset : null,
                focus: inBox ? path(sel.focusNode, box) + '@' + sel.focusOffset : null
              };
            }));
        })()
        """
        webView.evaluateJavaScript(script) { [log] result, error in
            if let text = result as? String {
                log("rich box dump: \(text)")
            } else {
                log("rich box dump failed: \(error.map { "\($0)" } ?? "no result")")
            }
        }
    }

    func setZoom(_ factor: Double) {
        let clamped = ZoomLevel.clamp(factor)
        applyMagnification(clamped)
        log(String(format: "zoom: %.2fx", clamped))
    }

    /// The one place `magnification` is written, with the re-entrancy flag the
    /// KVO observer reads.
    private func applyMagnification(_ factor: Double) {
        settingMagnification = true
        webView.magnification = CGFloat(factor)
        settingMagnification = false
    }

    // MARK: on-demand peek (P2)

    /// The student's notice, shown BEFORE any pixel leaves the machine and
    /// kept once it flips to the "viewed at" form until the student closes
    /// it — the notified contract from docs/on-demand-peek-design.md 6.6,
    /// with hand-run finding 8.1's Dismiss. Every call shows: a dismissal
    /// never outlives the next peek (the rule lives in Core's `PeekNotice`,
    /// under test). An overlay strip rather than a layout change, so showing
    /// it cannot disturb the page mid-answer; it deliberately sits inside the
    /// view the render captures, so the teacher's frame shows the student
    /// was told.
    func showPeekNotice(_ text: String) {
        noticeToken += 1
        peekNotice.show(text)
        syncPeekBanner(tint: PSDColor.whulge, dismissLabel: "Dismiss the teacher viewing notice")
    }

    // MARK: time limit (slice 2)

    /// The banner text, once a second, from `TimeLimitCountdown`. Straight into
    /// the page — the strip lives there (D-3) so it is inside what the
    /// locked-down web view shows, follows the student's contrast set and zoom,
    /// and is captured into the peek frame like everything else they see.
    func updateTimeLimit(text: String, danger: Bool) {
        // Bridge audit H-5: JSON-quoted, not stripped of quotes.
        webView.evaluateJavaScript(
            "window.__timeLimit && window.__timeLimit.update(\(JavaScriptString.quoted(text)), \(danger));",
            completionHandler: nil
        )
    }

    /// No time limit (2026-09-24): the teacher removed this attempt's limit,
    /// so the strip comes off the page. A later `updateTimeLimit` (the teacher
    /// setting a deadline again) rebuilds it — the page resets its references.
    func removeTimeLimit() {
        webView.evaluateJavaScript(
            "window.__timeLimit && window.__timeLimit.remove && window.__timeLimit.remove();",
            completionHandler: nil
        )
    }

    /// "5 minutes left" / "1 minute left" (D-3), on the SAME strip the peek
    /// disclosure uses — it is already the client's one unobtrusive,
    /// non-modal, focus-preserving notice surface.
    ///
    /// Two differences from a peek notice, and only two: it is Ochre rather
    /// than Whulge, and it takes itself down after eight seconds. The
    /// disclosure's own behaviour is untouched — it has no auto-dismiss,
    /// because it is a statement about privacy the student chooses when to
    /// clear, and a later peek always re-shows it.
    func showTimeNotice(_ text: String) {
        noticeToken += 1
        let token = noticeToken
        peekNotice.show(text)
        syncPeekBanner(tint: PSDColor.warn, dismissLabel: "Dismiss the time notice")
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in
            // Only if nothing has been shown since: a peek disclosure that
            // arrived in those eight seconds must not be cleared by this.
            guard let self, self.noticeToken == token else { return }
            self.peekNotice.dismiss()
            self.syncPeekBanner(tint: PSDColor.warn, dismissLabel: "Dismiss the time notice")
        }
    }

    /// Finding 8.1: the Dismiss button. Only the strip goes — nothing is
    /// reported, nothing server-side changes — and the next peek's
    /// `showPeekNotice` brings it back.
    @objc private func dismissPeekNotice(_ sender: Any?) {
        noticeToken += 1
        peekNotice.dismiss()
        peekBanner?.isHidden = true
    }

    /// Mirror the `PeekNotice` value into the strip: hidden while there is
    /// nothing to say, otherwise built on first use and updated in place.
    private func syncPeekBanner(tint: NSColor, dismissLabel: String) {
        guard let text = peekNotice.text else {
            peekBanner?.isHidden = true
            return
        }
        let banner = peekBanner ?? makePeekBanner()
        peekLabel?.stringValue = text
        peekDismissButton?.setAccessibilityLabel(dismissLabel)
        banner.fill = tint
        banner.needsDisplay = true
        banner.isHidden = false
    }

    private func makePeekBanner() -> PeekBannerView {
        let height: CGFloat = 24
        let banner = PeekBannerView(
            frame: NSRect(
                x: 0,
                y: view.bounds.height - height,
                width: view.bounds.width,
                height: height
            )
        )
        banner.autoresizingMask = [.width, .minYMargin]

        let label = NSTextField(labelWithString: "")
        label.alignment = .center
        label.font = .systemFont(ofSize: 12, weight: .semibold)
        label.textColor = .white
        label.frame = banner.bounds
        label.autoresizingMask = [.width, .height]
        banner.addSubview(label)

        // Borderless white × at the right edge (James, 2026-08-28: an icon,
        // not the word). It refuses first responder so a click never pulls
        // the keyboard out of the test page.
        let dismiss = NSButton(
            title: "×",
            target: self,
            action: #selector(dismissPeekNotice(_:))
        )
        dismiss.isBordered = false
        dismiss.attributedTitle = NSAttributedString(
            string: "×",
            attributes: [
                .foregroundColor: NSColor.white,
                .font: NSFont.systemFont(ofSize: 18, weight: .semibold),
            ]
        )
        dismiss.refusesFirstResponder = true
        dismiss.toolTip = "Hide this notice"
        dismiss.setAccessibilityLabel("Dismiss the teacher viewing notice")
        dismiss.sizeToFit()
        dismiss.frame = NSRect(
            x: banner.bounds.width - dismiss.frame.width - 12,
            y: 0,
            width: dismiss.frame.width,
            height: height
        )
        dismiss.autoresizingMask = [.minXMargin, .height]
        banner.addSubview(dismiss)

        view.addSubview(banner)
        peekBanner = banner
        peekLabel = label
        peekDismissButton = dismiss
        return banner
    }

    /// PoC-A finding #14's mechanism on the shipping client: the app renders
    /// its own view tree — no ScreenCaptureKit, no window-server capture, no
    /// TCC — which is what survives a real AAC session with full content.
    /// Downscaled to ≤1280 px wide, JPEG 0.7 (~100-250 KB), base64 for the
    /// upload route. Main-thread by requirement (`cacheDisplay`) and by
    /// choice for the encode too: a quarter-megabyte JPEG is milliseconds,
    /// and PoC-A measured this exact path inline.
    func renderPeekFrame() -> String? {
        guard let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) else {
            return nil
        }
        view.cacheDisplay(in: view.bounds, to: rep)
        guard let full = rep.cgImage else { return nil }

        let scale = min(1.0, 1280.0 / CGFloat(full.width))
        let width = max(1, Int(CGFloat(full.width) * scale))
        let height = max(1, Int(CGFloat(full.height) * scale))
        guard
            let context = CGContext(
                data: nil,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: 0,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue
            )
        else { return nil }
        context.interpolationQuality = .medium
        context.draw(full, in: CGRect(x: 0, y: 0, width: width, height: height))
        guard let scaled = context.makeImage() else { return nil }

        let out = NSBitmapImageRep(cgImage: scaled)
        guard
            let jpeg = out.representation(
                using: .jpeg,
                properties: [.compressionFactor: 0.7]
            )
        else { return nil }
        return jpeg.base64EncodedString()
    }

    // MARK: WKScriptMessageHandler

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        if message.name == Self.uploadChannel {
            handleDrawing(message.body)
            return
        }
        if message.name == Self.submitChannel {
            handleSubmit()
            return
        }
        if message.name == Self.homeChannel {
            onBackToTests?()
            return
        }
        if message.name == Self.withdrawChannel {
            handleWithdraw(message.body)
            return
        }
        if message.name == Self.timerChannel {
            log("time limit: banner hidden by the student")
            onTimerDismissed?()
            return
        }
        if message.name == Self.ttsChannel {
            handleSpeech(message.body)
            return
        }
        if message.name == Self.sttChannel {
            handleDictation(message.body)
            return
        }
        guard message.name == Self.responseChannel else {
            blocked("message on unexpected channel", detail: message.name)
            return
        }
        do {
            let parsed = try ItemResponseMessage.decode(fromMessageBody: message.body)
            guard !handedIn else {
                log("response ignored: item=\(parsed.itemID) — the attempt is already handed in")
                return
            }
            // Bridge audit H-2 / H-3: one of this bundle's items, the item's
            // own response type, within the server's length limits.
            if let refusal = bridgeCheck({ $0.check(parsed) }) {
                blocked("response refused", detail: refusal.description)
                return
            }
            log("response: item=\(parsed.itemID) type=\(parsed.response.typeName)")
            record(parsed)
        } catch {
            // The page is ours, so a malformed message means a renderer bug —
            // but this is the one boundary the document can reach the host
            // through, so it validates rather than trusts.
            blocked("malformed response message", detail: "\(error)")
        }
    }

    /// Finding 10.1: the spool drops what the server refuses permanently
    /// (409 on a submitted attempt being the case seen live); say so in the
    /// [security] log rather than letting the answers vanish silently.
    /// Row CS (D-5): once per controller, whatever refused first — a response
    /// write, a drawing upload slot, or the submit.
    private func noteSittingClosed(via source: String = "write") {
        guard !sittingClosed else { return }
        sittingClosed = true
        let what = source == "bundle" ? "the test for this attempt" : "a write for this attempt"
        log("sitting closed: the server refused \(what) (teacher closed the session, or it expired)")
        onSittingClosed?(source)
    }

    /// v1.3.4 (D-5): the one retry pass, run before the bundle is fetched.
    /// Silent by design (D-7) — nothing is lost and the student is not waiting
    /// on it — so a failure here is a log line and never a reported error.
    private func flushDeferredResponses(using client: APIClient, attemptID: String) async {
        do {
            let spool = try await spoolForSession()
            let result = await spool.flushDeferred(using: client, only: attemptID)
            guard result.sent > 0 || result.dropped > 0 || result.deferred > 0 else { return }
            log(
                "deferred spool: \(result.sent) sent, \(result.dropped) dropped, "
                    + "\(result.deferred) still deferred"
            )
        } catch {
            log("deferred flush failed: \(error)")
        }
    }

    @discardableResult
    private func noteDropped(_ result: ResponseSpool.FlushResult) -> ResponseSpool.FlushResult {
        // v1.3.4 (D-5): held for the next sitting, not thrown away. One line,
        // and no `responses_dropped` event — nothing was lost.
        if result.deferred > 0 {
            log("\(result.deferred) answer(s) deferred until the next session")
        }
        // Row CS: checked before the count, because a closed sitting is not an
        // error — it is the end of the session, and the host's landing for it
        // says so. Fired even if this flush happened to drop nothing else.
        if result.sittingClosed {
            log("responses DROPPED because the sitting is closed — expected, not reported")
            noteSittingClosed()
            return result
        }
        // RD-1: a write refused because the attempt is already handed in is
        // the aftermath of the hand-in, not a lost answer — logged, not
        // reported, like `time_expired` and `sitting_closed`.
        if result.droppedAfterHandIn > 0 {
            log("responses DROPPED: \(result.droppedAfterHandIn) refused because the attempt is already handed in — expected, not reported")
        }
        let reportable = result.dropped - result.droppedAfterHandIn
        if reportable > 0 {
            log("responses DROPPED: \(reportable) refused permanently by the server")
            // Time limit slice 2: after the clock ran out the server answers
            // 409 `time_expired` to every answer, so a drop here is the
            // EXPECTED aftermath of a session that ended on time. Logged (the
            // line above), not retried (the spool's `isPermanent` rule), and
            // not raised as an error the student or the monitor sees — the
            // "Time is up" sheet already said what happened.
            if timeExpired {
                log("responses DROPPED after the time limit — expected, not reported")
                return result
            }
            // Slice 4: the single most consequential client failure there is
            // — a student's answers refused for good. In-attempt, so it also
            // lights "Needs attention" on the teacher's monitor (D-4).
            AppDelegate.logError(
                kind: "responses_dropped",
                message: "\(reportable) response(s) refused permanently by the server",
                context: ["dropped": String(reportable)]
            )
        }
        return result
    }

    // MARK: handing in

    /// Flush whatever is still queued, then submit, then clear.
    ///
    /// The order is the point. Submitting before flushing would hand in an
    /// attempt the server has an incomplete picture of, and the server stops
    /// accepting writes the moment it is submitted — so an answer still sitting
    /// in the spool at that instant could never be delivered. The flush has to
    /// succeed COMPLETELY or the hand-in does not happen.
    ///
    /// The queue is cleared only after the submit returns. Until then the
    /// student's answers exist in exactly one place that survives a crash, and
    /// that place is this machine.
    private func handleSubmit() {
        // TTS slice 1: the page stopped its own reading on Finish; make sure.
        stopSpeech(reason: "hand-in")
        stopListening(reason: "hand-in")
        guard case .server(let client, _, let attemptID) = source else {
            log("submit ignored: no server session")
            return
        }
        Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                // Drawing uploads first: the page has just flushed its dirty
                // drawings, and a response that names an upload slot cannot be
                // spooled until those bytes are stored. Bounded, so a wedged
                // upload delays the hand-in rather than blocking it.
                let pending = await self.uploadGate.waitForIdle(timeout: .seconds(20))
                if pending > 0 {
                    self.log("submit refused: \(pending) drawing upload(s) still in flight")
                    AppDelegate.logError(
                        kind: "submit_blocked",
                        message: "\(pending) drawing upload(s) still in flight",
                        context: ["uploads_in_flight": String(pending)]
                    )
                    self.reportSubmit(ok: false)
                    return
                }
                let spool = try await self.spoolForSession()
                let flushed = self.noteDropped(await spool.flush(using: client, only: attemptID))
                guard flushed.remaining == 0 else {
                    self.log("submit refused: \(flushed.remaining) answers still unsent")
                    AppDelegate.logError(
                        kind: "submit_blocked",
                        message: "\(flushed.remaining) answer(s) still unsent",
                        context: ["remaining": String(flushed.remaining)]
                    )
                    self.reportSubmit(ok: false)
                    return
                }
                let feedback = try await client.submit(attemptID: attemptID)
                self.handedIn = true
                // Now residue: the server has them, and the local copies are a
                // second copy of a child's work sitting on a shared machine.
                try await spool.clear(attemptID: attemptID)
                self.log("attempt \(attemptID) handed in"
                    + (feedback.map { " — instant feedback received (\($0.level.rawValue))" } ?? ""))
                self.onHandedIn?(feedback)
                self.reportSubmit(ok: true)
            } catch let error as APIError where error.isSittingClosed {
                // Row CS: not a failure to report — the teacher ended the
                // session while this student was handing in. The host takes it
                // from here; their answers are already spooled and sent.
                self.log("submit refused: the sitting is closed")
                self.noteSittingClosed()
                self.reportSubmit(ok: false)
            } catch {
                self.log("SUBMIT FAILED: \(error)")
                AppDelegate.logError(kind: "submit_failed", message: "\(error)")
                self.reportSubmit(ok: false)
            }
        }
    }

    private func reportSubmit(ok: Bool) {
        webView.evaluateJavaScript(
            "window.__secureTestSubmitResult(\(ok));",
            completionHandler: nil
        )
    }

    // MARK: text-to-speech (slice 1)

    /// The page's `tts` channel. Refused unless this student's bundle grants
    /// read-aloud: the page draws no control without it, so a message here
    /// without the grant is a renderer bug, and the host does not speak for a
    /// student the server did not entitle. The offline path has no bundle in
    /// hand and reads the page's own grant, which came from the same file.
    private func handleSpeech(_ body: Any) {
        if let bundle, !TextToSpeechScope(accommodations: bundle.accommodations).isEnabled {
            blocked("tts message without the accommodation")
            return
        }
        do {
            let command = try SpeechCommand.decode(fromMessageBody: body)
            // STT slice 3: never speaking and listening at once.
            if case .speak = command { stopListening(reason: "read-aloud started") }
            let reader = speechReader ?? SpeechReader(log: log) { [weak self] script in
                self?.webView.evaluateJavaScript(script, completionHandler: nil)
            }
            speechReader = reader
            reader.handle(command)
        } catch {
            blocked("malformed tts message", detail: "\(error)")
        }
    }

    /// Silences the read-aloud, if any. Called on every way off the attempt
    /// screen — hand-in, a session end, the teardown, a quit.
    func stopSpeech(reason: String) {
        speechReader?.stop(reason: reason)
    }

    // MARK: speech-to-text (slice 3)

    /// The page's `stt` channel. Refused unless this attempt's pre-flight came
    /// back ready (finding #16, rule 2: the engine never starts inside a
    /// session on a permission that was not already granted). The page draws
    /// no control otherwise, so a message here is a renderer bug.
    private func handleDictation(_ body: Any) {
        guard speechToText == .ready else {
            blocked("stt message without a ready pre-flight")
            return
        }
        do {
            let command = try DictationCommand.decode(fromMessageBody: body)
            if case .listen = command { stopSpeech(reason: "listening started") }
            let listener = speechListener ?? SpeechListener(log: log) { [weak self] script in
                self?.webView.evaluateJavaScript(script, completionHandler: nil)
            }
            speechListener = listener
            listener.handle(command)
        } catch {
            blocked("malformed stt message", detail: "\(error)")
        }
    }

    /// Turns the microphone off, if it is on. Called beside `stopSpeech` on
    /// every way off the attempt screen.
    func stopListening(reason: String) {
        speechListener?.stop(reason: reason)
    }

    // MARK: drawing uploads

    /// Take a data: URL from the page, put the bytes in storage, then write the
    /// response that points at them.
    ///
    /// The response is written only AFTER the upload succeeds. The server
    /// refuses a response naming a slot with no bytes, so doing it the other way
    /// round would simply fail — and the student would be told their drawing was
    /// saved when nothing had been stored.
    private func handleDrawing(_ body: Any) {
        guard !handedIn else {
            log("drawing ignored: the attempt is already handed in")
            return
        }
        guard case .server(let client, _, let attemptID) = source else {
            log("drawing ignored: no server session")
            return
        }
        guard let payload = body as? [String: Any],
              let itemID = payload["item_id"] as? String,
              let dataURL = payload["data_url"] as? String else {
            blocked("malformed drawing message")
            return
        }
        // Bridge audit H-2 / H-3: a drawing item of this bundle, and a PNG
        // within the server's limit — checked before the base64 is decoded.
        if let refusal = bridgeCheck({ $0.check(itemID: itemID, expecting: .drawingUpload) }) {
            blocked("drawing refused", detail: refusal.description)
            return
        }
        let bytes: Data
        switch DrawingPayload.pngBytes(fromDataURL: dataURL) {
        case .success(let decoded):
            bytes = decoded
        case .failure(let refusal):
            blocked("drawing refused", detail: refusal.description)
            return
        }

        Task { @MainActor [weak self] in
            guard let self else { return }
            // Counted for the whole Task, ok or not: a failed upload is no
            // longer in flight and must not hold the hand-in open. `defer`
            // cannot await, so the release is its own small Task — which can
            // only ever make the gate close LATER, never sooner.
            let gate = self.uploadGate
            await gate.begin()
            defer { Task { await gate.end() } }
            do {
                // The size is declared before the URL is signed: a presigned
                // PUT binds an exact Content-Length and cannot express a
                // maximum, so the server applies its cap to the declaration.
                // An oversized drawing is refused there, not here.
                let target = try await client.requestUpload(
                    attemptID: attemptID,
                    itemID: itemID,
                    contentType: "image/png",
                    contentLength: bytes.count
                )
                try await client.uploadBytes(bytes, to: target)

                let response = ItemResponse.drawingUpload(uploadID: target.uploadID)
                let encoded = try JSONEncoder().encode(response)
                guard let json = String(data: encoded, encoding: .utf8) else { return }
                let spool = try await self.spoolForSession()
                try await spool.enqueue(attemptID: attemptID, itemID: itemID, responseJSON: json)
                _ = self.noteDropped(await spool.flush(using: client, only: attemptID))

                self.log("drawing saved for item \(itemID)")
                self.reportDrawing(itemID: itemID, ok: true)
            } catch let error as APIError where error.isSittingClosed {
                // Row CS: the upload slot (or the response that names it) was
                // refused because the sitting is closed. Same landing as any
                // other write, and not a `drawing_upload_failed` error row.
                self.log("drawing upload refused: the sitting is closed")
                self.noteSittingClosed()
                self.reportDrawing(itemID: itemID, ok: false)
            } catch {
                self.log("DRAWING UPLOAD FAILED: \(error)")
                AppDelegate.logError(
                    kind: "drawing_upload_failed",
                    message: "\(error)",
                    context: ["item_id": itemID]
                )
                self.reportDrawing(itemID: itemID, ok: false)
            }
        }
    }

    /// Bridge audit H-2: the item table of the bundle this controller fetched
    /// (or, offline, read from the file). No bundle means nothing the page
    /// names can be checked, so the payload is refused.
    private func bridgeCheck(_ check: (BridgeItemTable) -> BridgeRefusal?) -> BridgeRefusal? {
        guard let bundle else { return .unknownItem("(no bundle loaded)") }
        let table = itemTable ?? BridgeItemTable(bundle: bundle)
        itemTable = table
        return check(table)
    }

    private func reportDrawing(itemID: String, ok: Bool) {
        // Bridge audit H-5: JSON-quoted, not stripped of quotes.
        webView.evaluateJavaScript(
            "window.__secureTestDrawingResult(\(JavaScriptString.quoted(itemID)), \(ok));",
            completionHandler: nil
        )
    }

    // MARK: response spooling

    /// Slice 67: written to disk FIRST, sent afterwards.
    ///
    /// A classroom Mac loses its network mid-test often enough that treating an
    /// upload failure as lost work is not acceptable — the student cannot tell
    /// it happened, and the teacher only finds out at scoring time.
    private func record(_ message: ItemResponseMessage) {
        guard case .server(let client, _, let attemptID) = source else { return }
        Task { [weak self] in
            guard let self else { return }
            do {
                let spool = try await self.spoolForSession()
                let payload = try JSONEncoder().encode(message.response)
                guard let json = String(data: payload, encoding: .utf8) else { return }
                try await spool.enqueue(
                    attemptID: attemptID,
                    itemID: message.itemID,
                    responseJSON: json,
                )
                let result = self.noteDropped(await spool.flush(using: client, only: attemptID))
                if result.remaining > 0 {
                    // Not an error the student should see: the answer is safe on
                    // disk and the next flush will carry it.
                    self.log("spool: \(result.sent) sent, \(result.remaining) still queued")
                }
            } catch {
                self.log("SPOOL FAILED: \(error)")
                AppDelegate.logError(kind: "spool_failed", message: "\(error)")
            }
        }
    }

    /// Client-fixes batch 1b (#3): "Clear answer" on a multiple-choice item.
    /// Mirrors `record` — enqueue, then flush — except the payload is a
    /// withdrawal (nil, not a response) and there is no typed decoder for it,
    /// so the shape is validated here the way `handleDrawing` validates its
    /// own page→host payload.
    private func handleWithdraw(_ body: Any) {
        guard !handedIn else {
            log("withdraw ignored: the attempt is already handed in")
            return
        }
        guard case .server(let client, _, let attemptID) = source else {
            log("withdraw ignored: no server session")
            return
        }
        guard let payload = body as? [String: Any],
              let itemID = payload["item_id"] as? String else {
            blocked("malformed withdraw message")
            return
        }
        if let refusal = bridgeCheck({ $0.check(itemID: itemID) }) {
            blocked("withdraw refused", detail: refusal.description)
            return
        }
        log("withdraw: item=\(itemID)")
        Task { [weak self] in
            guard let self else { return }
            do {
                let spool = try await self.spoolForSession()
                try await spool.enqueueWithdrawal(attemptID: attemptID, itemID: itemID)
                let result = self.noteDropped(await spool.flush(using: client, only: attemptID))
                if result.remaining > 0 {
                    // Not an error the student should see: the withdrawal is
                    // safe on disk and the next flush will carry it.
                    self.log("withdraw: \(result.sent) sent, \(result.remaining) still queued")
                }
            } catch {
                self.log("SPOOL FAILED: \(error)")
                AppDelegate.logError(kind: "spool_failed", message: "\(error)")
            }
        }
    }

    private func spoolForSession() async throws -> ResponseSpool {
        if let spool { return spool }
        let created = try ResponseSpool(path: Self.spoolPath())
        spool = created
        return created
    }

    /// Application Support rather than a temporary directory: the queue has to
    /// outlive a relaunch, which is most of the reason it exists.
    static func spoolPath() -> String {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)
            .first ?? URL(fileURLWithPath: NSTemporaryDirectory())
        let directory = base.appendingPathComponent("SecureTest", isDirectory: true)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory.appendingPathComponent("responses.sqlite").path
    }

    // MARK: WKUIDelegate

    /// Slice 72: the third gap PoC-B left open — "multi-instance behaviour is
    /// undefined".
    ///
    /// Returning nil refuses to create a second web view. `target="_blank"`, a
    /// window.open that slipped past the preference, and WebKit's own
    /// auxiliary-view paths all land here, so the assessment cannot acquire a
    /// second surface that none of this controller's hardening is attached to.
    /// That is what made the undefined behaviour worth closing: a second view
    /// would have had no navigation delegate, no message handlers and no
    /// context-menu suppression.
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        blocked("attempt to open a second web view")
        return nil
    }

    /// A file picker is a filesystem browser. `<input type="file">` should not
    /// be reachable from an assessment page — the drawing item uploads through
    /// the host, and nothing else has a reason to read the disk.
    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        blocked("file picker request")
        completionHandler(nil)
    }

    /// JS dialogs are dismissed rather than shown. A modal alert during an
    /// assessment is at best a distraction and at worst a way to make the window
    /// look like it is asking for something it is not.
    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        blocked("js alert")
        completionHandler()
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        blocked("js confirm")
        completionHandler(false)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        blocked("js prompt")
        completionHandler(nil)
    }

    /// Bridge audit H-4 (B-4): the app holds `audio-input` for speech-to-text,
    /// which runs natively; the page itself never gets the microphone or the
    /// camera. Denied without a prompt, as the sign-in sheet does — a system
    /// prompt inside a session hangs behind the lockout (finding #16).
    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        blocked("media capture request")
        decisionHandler(.deny)
    }

    // MARK: WKNavigationDelegate

    /// Allows only the navigations this controller itself triggered through
    /// `loadHostPage` — the counter is spent one allow per host load — and
    /// cancels every other one.
    ///
    /// The scheme is checked alongside the counter rather than relying on the
    /// counter alone, so a page navigating anywhere real is refused even while
    /// a host load is in flight (PoC-B's note on this exact ordering). The
    /// original one-shot flag blanked the `.server` path, whose notice page
    /// and real page are two legitimate host loads.
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        let url = navigationAction.request.url
        let scheme = url?.scheme ?? ""
        let absolute = url?.absoluteString ?? "<no-url>"

        if pendingHostLoads > 0 && (scheme == "about" || scheme.isEmpty) {
            pendingHostLoads -= 1
            decisionHandler(.allow)
            return
        }
        blocked("navigation", detail: absolute)
        decisionHandler(.cancel)
    }
}

/// The peek notice's strip (finding 8.1). Its background is drawn in
/// `draw(_:)` rather than set on a layer so `cacheDisplay` — the peek render
/// itself — paints it the way the original background-drawing label was:
/// the teacher's frame keeps showing the student was told.
private final class PeekBannerView: NSView {
    /// PSD Whulge #346780 (client-ui-pass-design.md §C) rather than
    /// systemIndigo: the strip is district chrome, and a system colour shifts
    /// with the OS accent. Literal sRGB so the captured peek frame is the same
    /// colour on every Mac. Slice D: named once in `PSDColor`.
    ///
    /// Time limit slice 2: the same strip carries the two countdown notices in
    /// Ochre (`--warn`), so "5 minutes left" does not read as a privacy
    /// disclosure. A property rather than two views — the notice is one strip,
    /// one label, one × for the whole attempt.
    var fill: NSColor = PSDColor.whulge

    override var isOpaque: Bool { false }

    override func draw(_ dirtyRect: NSRect) {
        fill.withAlphaComponent(0.92).setFill()
        bounds.fill()
    }
}
