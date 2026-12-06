import Foundation

/// Builds the page that presents an assessment.
///
/// The bundle reaches the page as its ORIGINAL JSON bytes rather than being
/// re-encoded from `DeliveryBundle`. The Swift model exists to validate the
/// payload and to give the host typed access to it; round-tripping through it
/// on the way to the renderer would mean any field the model does not yet know
/// about is silently dropped from what the student sees. Decode first to prove
/// the bytes are sound, then hand the page the bytes.
public enum AssessmentPage {
    /// - Parameters:
    ///   - title: assessment title, used for `<title>` and the heading.
    ///   - bundleJSON: the delivery response body, verbatim.
    ///   - offline: true on the offline path (`--bundle`, File → Open Test
    ///     Bundle…), where the host deliberately ignores uploads and hand-ins
    ///     (`drawing ignored` / `submit ignored`). Finding 8.5: with no result
    ///     callback ever coming, "Saving…" / "Handing in…" stuck forever, so
    ///     the page is told up front and labels the offline truth instead.
    ///     The server path leaves this at its default; the only difference in
    ///     the emitted document is the value of the `OFFLINE` constant.
    ///   - katex: the KaTeX assets to inline (ADR 0009). The default is the
    ///     vendored bundle; tests pass an empty one to see the page without it.
    ///   - accommodations: client UI pass slice B. The rendering
    ///     accommodations — contrast, optional font, zoom — become attributes
    ///     on `<html>` (`PageAccommodations`). The default reads them back out
    ///     of `bundleJSON`, which is what the two app callers get: they already
    ///     hand over the bundle's own bytes, and the effective per-student map
    ///     is a field of those bytes, so no caller has to learn a new argument
    ///     for the page to honour a student's settings. Passing the map
    ///     explicitly is for tests.
    ///   - speechToText: STT slice 3. What the host's pre-flight (run before
    ///     lockdown, only for a student granted `speech_to_text`) came back
    ///     with; the page draws the "Speak my answer" control only for
    ///     `.ready`. Every caller without a pre-flight leaves it `.off`.
    ///   - renderer: server-delivered renderer slice 4c
    ///     (docs/server-delivered-renderer-design.md, packages/renderer
    ///     README). A verified served renderer replaces exactly two things:
    ///     `rendererScript` (by `renderer.script`, same position — last) and
    ///     the two adjacent `itemStyles` / `richTextStyles` elements (by ONE
    ///     element holding `renderer.styles`, same position). KaTeX, the page
    ///     globals, `PageShell`'s base and accommodation styles, the CSP and
    ///     the body are unchanged. nil — the offline path, and a Debug build
    ///     against a server that names no renderer — is the bundled page,
    ///     byte for byte.
    public static func html(
        title: String,
        bundleJSON: String,
        offline: Bool = false,
        katex: KatexBundle.Assets = KatexBundle.shared,
        accommodations: [String: String]? = nil,
        speechToText: SpeechToTextAvailability = .off,
        renderer: LoadedRenderer? = nil
    ) -> String {
        let accommodations = accommodations ?? accommodationsIn(bundleJSON)
        return PageShell.document(
            title: title,
            styles: renderer.map { [katex.css, $0.styles] } ?? [katex.css, itemStyles, richTextStyles],
            scripts: [
                // KaTeX first, so the renderer's closing math pass finds it.
                // A pure library; it touches nothing until asked. C-2
                // (2026-09-09): auto-render is NO LONGER inlined — the
                // renderer splits with its own `mathSegments` instead.
                katex.js,
                "const BUNDLE = \(JSONEmbedding.escapeForScriptElement(bundleJSON));",
                "const OFFLINE = \(offline);",
                // TTS slice 1: which blocks carry a Speak control, resolved in
                // Swift from the same map (`TextToSpeechScope`).
                TextToSpeechScope(accommodations: accommodations).pageScript,
                // STT slice 3: the pre-flight's result, decided by the host
                // before lockdown; `.off` for every student not granted it.
                speechToText.pageScript,
                KatexBundle.macrosScript,
                renderer?.script ?? rendererScript,
            ],
            body: """
            <h1>\(HTMLEscape.text(title))</h1>
            <div id="items"></div>
            """,
            accommodations: accommodations
        )
    }

    /// Slice B: the effective accommodations map out of the bundle's own bytes.
    ///
    /// Deliberately lenient and deliberately narrow — it reads ONE object of
    /// strings and returns nothing on any surprise. The bundle has already been
    /// decoded and validated by the time a page is built (that is the whole
    /// contract in the type doc above); this exists so the page can be told how
    /// to paint itself without every caller threading a second argument, and a
    /// failure here must cost the accommodation, never the test.
    static func accommodationsIn(_ bundleJSON: String) -> [String: String] {
        guard let data = bundleJSON.data(using: .utf8),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let raw = root["accommodations"] as? [String: Any]
        else { return [:] }
        return raw.compactMapValues { $0 as? String }
    }

    /// Client UI pass slice A (`docs/client-ui-pass-design.md` §A): every rule
    /// below reads a token from `PageShell.baseStyles`; no literal colour is
    /// left in this stylesheet. The old palette it replaced — `#0b5cd6`
    /// accent, `#f5f7fb` / `#d6dce8` panels, `#3a4a6a` eyebrow ink,
    /// `#2e7d32` / `#b7791f` pips, the assorted `#c7c7cc` / `#555` greys and
    /// the offline notice's `#6b4a00` / `#fff4d6` / `#e6c46a` amber — is
    /// pinned as gone by `PageShellTests`.
    static let itemStyles = """
    .choice { display: block; margin: 8px 0; line-height: 1.4; }
    .choice input { margin-right: 8px; }
    .choice img { max-width: 100%; max-height: 240px; display: block; margin: 6px 0 0 24px; }
    /* Client-fixes batch 1b (#3, 2026-09-03): withdraws a multiple-choice answer. */
    .clear-answer {
      font: inherit; font-size: 0.8125rem; padding: 4px 10px; margin-top: 6px;
      border: 1px solid var(--line-strong); border-radius: 6px; background: var(--paper); color: var(--ink);
    }
    .clear-answer:disabled { opacity: .4; }
    .short-text {
      width: 100%; box-sizing: border-box; padding: 8px 10px; font: inherit;
      border: 1px solid var(--line-strong); border-radius: 6px;
    }
    /* Client-fixes batch 1b (#4, 2026-09-03): the essay box had no rule at all, so
       WebKit's default two-row textarea showed. About ten lines, draggable taller. */
    .essay {
      width: 100%; box-sizing: border-box; min-height: 240px; padding: 8px 10px;
      font: inherit; border: 1px solid var(--line-strong); border-radius: 6px; resize: vertical;
    }
    /* WC-1 (2026-10-13): the counter has carried `word-count over` past the
       maximum since v1.0.0, but no rule ever styled it, so "52 / 50 words"
       read like any other count. --danger is redefined by every contrast set. */
    .word-count.over { color: var(--danger); font-weight: 600; }
    /* WC-5 (2026-10-23): the spoken count lies over the visible one, same box,
       text transparent, so VoiceOver's cursor outlines the counter itself. */
    .word-count-box { position: relative; display: inline-block; }
    .word-count-spoken {
      position: absolute; top: 0; left: 0; width: 100%; height: 100%;
      overflow: hidden; white-space: nowrap; color: transparent;
      pointer-events: none; user-select: none; -webkit-user-select: none;
    }
    /* Multi-source stimulus slice 1 (2026-09-09, docs/multi-source-stimulus-design.md):
       authored newlines were plain whitespace, so a poem or a paragraphed passage
       collapsed into one run of prose. pre-line keeps the breaks and still wraps. */
    .stem { white-space: pre-line; }
    .stem img { max-width: 100%; max-height: 360px; display: block; margin: 8px 0;
      border: 1px solid var(--line); border-radius: 4px; }
    /* Batch 0b slice 1 (2026-09-03): the hotspot had no rules at all since slice 57, so the
       frame was never positioned and the regions rendered as default buttons UNDER the image
       (hand-run finding, docs/roadmap-2026-09.md). The frame hugs the image so the regions'
       percent offsets resolve against the picture; a region is invisible until hovered or
       focused (James, 2026-09-03 — the picture is the question) and fills when selected. */
    .hotspot-frame { position: relative; display: inline-block; max-width: 100%; margin: 8px 0; line-height: 0; }
    .hotspot-frame img { display: block; max-width: 100%; height: auto; border: 1px solid var(--line); border-radius: 4px; }
    .hotspot-region {
      position: absolute; box-sizing: border-box; margin: 0; padding: 0; cursor: pointer;
      background: transparent; border: 2px dashed transparent; border-radius: 4px;
    }
    .hotspot-region:hover {
      background: color-mix(in srgb, var(--accent) 12%, transparent);
      border-color: color-mix(in srgb, var(--accent) 55%, transparent);
    }
    .hotspot-region:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    /* Fix slice S-5 + S-5b (2026-09-08 sitting): the selected region needs to read as
       chosen on a busy picture, but a 45% wash hid the picture under it — 30% accent,
       a 3px accent border and an inset paper hairline; hover stays lighter. */
    .hotspot-region.selected {
      background: color-mix(in srgb, var(--accent) 30%, transparent);
      border: 3px solid var(--accent);
      box-shadow: 0 0 0 2px var(--paper) inset;
    }
    .hotspot-region.selected:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    /* Findings HS-1 / ME-1 (2026-09-23, real session): once Tab reaches every
       control (reachByKeyboard), each one needs a visible ring — a match
       <select> was reached but showed none. Bare element selectors, so every
       class-specific ring above and below still wins. */
    button:focus-visible, select:focus-visible,
    input[type=radio]:focus-visible, input[type=checkbox]:focus-visible {
      outline: 3px solid var(--accent); outline-offset: 2px;
    }
    /* Fix slice S-9 (2026-09-08 sitting): the match item had no rules at all —
       the rows sat flush under the stem at browser-default size, hard to read
       and hard to hit. Sizing is rem throughout so it scales with data-zoom;
       colours are slice A tokens so the eight contrast sets restyle it too. */
    .match { margin-top: 1rem; }
    .match-row {
      display: flex; align-items: center; gap: 0.75rem; min-height: 2.75rem;
      padding: 0.6rem 0.75rem; font-size: 1rem; margin: 0.5rem 0;
    }
    .match-left { flex: 1; line-height: 1.4; }
    .match-select { font: inherit; padding: 0.4rem 0.6rem; min-width: 12rem; }
    /* Slice B: the canvas keeps its intrinsic pixel size (that is the answer's
       resolution and must not move), but it may not be wider than the column —
       at zoom 3X the rem gutters alone are 240 px and an 800 px canvas would
       push the page sideways. The pointer mapping is unaffected: it divides by
       the LIVE getBoundingClientRect width every time a pointer moves, so a
       CSS-scaled canvas still records strokes in canvas coordinates. */
    /* Drawing tools D-6: the canvas presents white paper on screen even when it
       paints none into its own bitmap. A blank canvas is transparent, so under a
       dark contrast set the student drew dark ink on a dark ground and saw
       almost nothing. `--canvas-paper` is the one token no contrast set
       overrides; the saved PNG is unaffected. */
    .drawing-canvas { max-width: 100%; height: auto; background: var(--canvas-paper); }
    /* Drawing tools slice 1 (docs/drawing-tools-design.md): the pen / eraser /
       size / colour strip ABOVE the canvas, so it is in tab order before the
       surface it controls and cannot be pushed off screen by a tall canvas.
       `.drawing-controls` and `.drawing-status` had no rule at all since slice
       68 — Clear and Save drawing rendered as WebKit's default buttons, the same
       class of bug as the essay box — so they are styled here too, with the same
       treatment as `.clear-answer` / `.order-move`. Tokens and rem only, so the
       eight contrast sets and the nine zoom levels reach the strip; `flex-wrap`
       is what turns it into two or three rows at 3X instead of overflowing. The
       swatch's colour is an inline style on the span, the one literal colour on
       the page — it must show the ink it actually draws. */
    .drawing-tools {
      display: flex; flex-wrap: wrap; align-items: center; gap: 0.375rem; margin: 0.5rem 0;
    }
    .drawing-tools button {
      font: inherit; font-size: 0.8125rem; padding: 0.3rem 0.6rem;
      display: inline-flex; align-items: center; gap: 0.35rem;
      border: 1px solid var(--line-strong); border-radius: 6px;
      background: var(--paper); color: var(--ink); cursor: pointer;
    }
    .drawing-tools button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    /* The pressed treatment is the pager strip's: every contrast set inverts
       the pair, so the chosen tool reads as chosen on all eight. */
    .drawing-tools button[aria-pressed="true"] {
      background: var(--accent); color: var(--accent-ink); border-color: var(--accent);
    }
    .drawing-tools button:disabled { opacity: .4; cursor: default; }
    .drawing-swatch {
      display: inline-block; width: 0.75rem; height: 0.75rem;
      border-radius: 50%; border: 1px solid var(--ink);
    }
    .drawing-controls {
      display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 0.5rem;
    }
    .drawing-controls button {
      font: inherit; font-size: 0.8125rem; padding: 0.3rem 0.6rem;
      border: 1px solid var(--line-strong); border-radius: 6px;
      background: var(--paper); color: var(--ink); cursor: pointer;
    }
    .drawing-controls button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    .drawing-status { font-size: 0.8125rem; color: var(--ink-soft); }
    .drawing-status.saved { color: var(--ok); }
    .missing-asset { color: var(--danger); font: 0.75rem ui-monospace, monospace; }
    .unsupported { color: var(--ink-soft); font-style: italic; font-size: 0.875rem; }
    .offline-notice {
      color: var(--warn); background: color-mix(in srgb, var(--warn) 12%, var(--paper));
      border: 1px solid color-mix(in srgb, var(--warn) 45%, var(--paper));
      border-radius: 6px; padding: 8px 12px; font-size: 0.875rem; margin: 0 0 16px;
    }
    /* Time limit slice 2 (docs/time-limit-and-unfinished-attempts-design.md,
       D-3): the countdown strip under the heading. It lives in the PAGE rather
       than in the titlebar so it is inside what the locked-down web view shows
       full screen, inherits the student's contrast set and zoom, and is carried
       into the teacher's peek frame. Tokens only, like every rule here; under a
       minute the strip carries `danger` and turns Clay. */
    .time-limit {
      display: flex; align-items: center; gap: 8px; margin: 0 0 16px;
      padding: 6px 10px; font-size: 0.875rem;
      color: var(--ink); background: var(--panel);
      border: 1px solid var(--panel-line); border-radius: 6px;
    }
    .time-limit-value { font-weight: 600; font-variant-numeric: tabular-nums; }
    .time-limit.danger {
      color: var(--danger);
      background: color-mix(in srgb, var(--danger) 12%, var(--paper));
      border-color: color-mix(in srgb, var(--danger) 45%, var(--paper));
    }
    .time-limit-hide {
      margin-left: auto; font: inherit; font-size: 1rem; line-height: 1;
      padding: 2px 8px; color: inherit; background: var(--paper);
      border: 1px solid var(--line-strong); border-radius: 6px;
    }
    .time-limit-hide:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    /* display: flex outranks the UA [hidden] rule on its own (T-1, 2026-09-14). */
    .time-limit[hidden] { display: none; }
    /* Corrections mode (U-25 slice 3, docs/bulk-pass-back-and-corrections-design.md):
       how a question went last time, as a glyph AND words — never colour
       alone. --danger is redefined by every contrast set. A locked answer
       keeps its own colours (it must stay readable) and takes no pointer. */
    .correction-note {
      display: inline-block; margin: 0 0 8px; padding: 3px 8px;
      font-size: 0.875rem; font-weight: 600;
      color: var(--ink); background: var(--panel);
      border: 1px solid var(--line-strong); border-radius: 6px;
    }
    .correction-note.correction-incorrect {
      color: var(--danger);
      border-color: var(--danger);
    }
    .locked-answer { pointer-events: none; }
    /* Competency assessments (D-16, docs/competency-assessment-design.md): the
       scorer's feedback on a Needs Revision, read-only, beside the answer it
       is about. Tokens and rem only, so every contrast set and zoom level
       reach it with no rule of their own; pre-line keeps the scorer's breaks. */
    .revision-feedback {
      margin: 8px 0 12px; padding: 10px 14px;
      color: var(--ink); background: var(--panel);
      border: 1px solid var(--panel-line); border-left: 4px solid var(--accent);
      border-radius: 6px;
    }
    .revision-feedback-heading {
      margin: 0 0 6px; font-family: var(--font-heading);
      font-size: 0.9375rem; font-weight: 600;
    }
    .revision-feedback-list { margin: 0; padding: 0; list-style: none; }
    .revision-feedback-row { margin: 0 0 8px; }
    .revision-feedback-row:last-child { margin-bottom: 0; }
    .revision-feedback-criterion { margin: 0; font-weight: 600; }
    .revision-feedback-rationale,
    .revision-feedback-note { margin: 2px 0 0; line-height: 1.5; white-space: pre-line; overflow-wrap: anywhere; }
    .revision-feedback-note { margin-top: 8px; }
    /* E5 slice 2: the stimulus block above a set, and its questions indented under it. */
    .stimulus { margin: 24px 0 8px; padding: 12px 14px; background: var(--panel); border: 1px solid var(--panel-line); border-left: 4px solid var(--accent); border-radius: 6px; }
    .stimulus-label { margin: 0 0 6px; font-family: var(--font-heading); font-size: 0.75rem; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-soft); }
    .stimulus-body { margin: 0; line-height: 1.5; white-space: pre-line; }
    /* CBA page flow (P-1): the test-level "Before you begin" text. A stem in
       all but name (the .stem class it carries), on tokens only, so contrast,
       zoom and font reach it with no rule of their own. */
    .instructions { margin: 0 0 16px; }
    .instructions-heading { margin: 0 0 8px; font-family: var(--font-heading); font-size: 1.0625rem; font-weight: 600; }
    .instructions-body { margin: 0; line-height: 1.5; }
    .stimulus-body img { max-width: 100%; max-height: 480px; display: block; margin: 8px 0; border: 1px solid var(--line); border-radius: 4px; }
    /* Multi-source stimulus slice 4: the labelled sources under a set's
       introduction. Tokens only, so the eight contrast sets and the zoom levels
       (batch 4) reach the pane with no rule of their own. */
    .source-pane { margin-top: 12px; }
    .source-tabs { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid var(--panel-line); }
    .source-tab { font: inherit; font-size: 0.875rem; padding: 6px 12px; border: none; border-bottom: 3px solid transparent; background: transparent; color: var(--ink-soft); cursor: pointer; }
    .source-tab-open { border-bottom-color: var(--accent); color: var(--accent-ink); background: var(--accent); border-radius: 4px 4px 0 0; }
    .source-tab:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .source-label { margin: 0 0 6px; font-family: var(--font-heading); font-size: 0.8125rem; font-weight: 600; color: var(--ink-soft); }
    /* A two-page article must not push the answer box off the screen, so the
       panel scrolls inside the pane rather than growing the page. */
    .source-panel { max-height: 60vh; overflow: auto; padding: 8px 2px 0; }
    .source-panel[hidden] { display: none; }
    .source-panel:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .source-body { margin: 0; line-height: 1.5; white-space: pre-line; }
    .answer-source-body p { margin: 0 0 8px; }
    .answer-source-empty { color: var(--ink-soft); font-style: italic; }
    .source-body img { max-width: 100%; max-height: 480px; display: block; margin: 8px 0; border: 1px solid var(--line); border-radius: 4px; }
    /* side_by_side: the sources left, the question(s) right, each column
       scrolling on its own. The columns are chosen at build time (>= 1100 px);
       this query is the safety net for a window dragged smaller afterwards. */
    .side-by-side { display: flex; gap: 24px; align-items: flex-start; }
    .side-by-side > .side-source { flex: 0 0 55%; min-width: 0; max-height: 78vh; overflow: auto; }
    .side-by-side > .side-questions { flex: 1 1 auto; min-width: 0; max-height: 78vh; overflow: auto; }
    @media (max-width: 1099px) {
      .side-by-side { display: block; }
      .side-by-side > .side-source, .side-by-side > .side-questions { max-height: none; overflow: visible; }
    }
    /* C-1 (2026-09-09, docs/multi-source-stimulus-design.md): the student's own
       choice of where the sources sit. `stacked` is deliberately the SAME
       collapse the query above performs — "above the question" is the narrow
       presentation, asked for rather than forced — duplicated instead of joined
       to it because the query's rules must stay conditional on the width and
       these must not. The toggle takes `.drawing-controls button` /
       `.pager-strip button` treatment: tokens and rem only, so the eight
       contrast sets and the nine zoom levels (batch 4) reach it for free. */
    .side-by-side.stacked { display: block; }
    .side-by-side.stacked > .side-source, .side-by-side.stacked > .side-questions { max-height: none; overflow: visible; }
    .layout-toggle { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin: 0 0 0.5rem; }
    .layout-toggle-label { font-size: 0.8125rem; color: var(--ink-soft); }
    .layout-toggle button {
      font: inherit; font-size: 0.8125rem; padding: 0.3rem 0.6rem;
      border: 1px solid var(--line-strong); border-radius: 6px;
      background: var(--paper); color: var(--ink); cursor: pointer;
    }
    .layout-toggle button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
    .layout-toggle button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    /* TTS slice 1 (docs/speech-tools-design.md): the Speak control above a stem,
       a passage or a source, and the page's one speed control. The
       .layout-toggle treatment — tokens and rem only — so the eight contrast
       sets and the nine zoom levels reach both for free. The block being read
       carries an accent outline; the word being spoken is a CSS Custom
       Highlight (text) or the .tts-word class (a formula or a picture), filled
       with the accent pair every contrast set defines at the body ratio. */
    .tts-bar, .tts-rate { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin: 0 0 0.5rem; }
    .tts-rate-label { font-size: 0.8125rem; color: var(--ink-soft); }
    .tts-bar button, .tts-rate button {
      font: inherit; font-size: 0.8125rem; padding: 0.3rem 0.6rem;
      border: 1px solid var(--line-strong); border-radius: 6px;
      background: var(--paper); color: var(--ink); cursor: pointer;
    }
    .tts-bar button[hidden] { display: none; }
    .tts-rate button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
    .tts-bar button:focus-visible, .tts-rate button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    /* Hand-run 2026-10-01: WebKit paints no ::highlight inside user-select:
       none, and PageShell sets none on everything outside inputs — so the
       spoken word never showed. The block being read opts back in for as long
       as it is read (probed in Safari: one range, block set to text, only the
       word paints). Selection is possible in that block while it is read. */
    .tts-reading { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 4px;
      -webkit-user-select: text; user-select: text; }
    ::highlight(tts-word) { background-color: var(--accent); color: var(--accent-ink); }
    .tts-word { outline: 3px solid var(--accent); outline-offset: 2px; border-radius: 2px; }
    /* Answer highlight (follow-up, 2026-10-01): the mirror over a field being
       read aloud. Box, font and wrapping are copied from the field inline;
       here only what makes it an invisible, inert overlay — transparent text
       and border, no background, no pointer, its own scroll hidden. It opts in
       to user-select: text because WebKit paints no ::highlight without it. */
    .tts-mirror {
      position: absolute; margin: 0; overflow: hidden; pointer-events: none;
      color: transparent; background: transparent; border-style: solid; border-color: transparent;
      -webkit-user-select: text; user-select: text; z-index: 1;
    }
    /* STT slice 3: "Speak my answer" under a field. The listening state is the
       pressed fill (the accent pair every contrast set defines) and the field
       carries an accent outline; the volatile "Hearing: …" line is soft ink. */
    .stt-bar { margin: 0 0 0.5rem; }
    /* Passage highlighting slice 2 (docs/passage-highlighting-design.md). With
       the assessment's allow_highlighting on, a stimulus or source body opts
       back in to selection (PageShell turns it off page-wide); nothing else
       does. A mark is one colour per contrast set: --mark-paper behind
       --mark-ink, each pair at 4.5:1 or better (asserted in
       RendererHighlightTests). The tokens live here rather than in
       PageAccommodations so the served renderer carries them; the selectors
       are the contrast sets' own (html[data-contrast]). On the light sets the
       yellow differs from the page mostly by hue, so every mark is also
       underlined: it shows without relying on colour (James, 2026-10-14). */
    :root { --mark-paper: #ffe680; --mark-ink: #25424c; }
    html[data-contrast="Black on Rose"] { --mark-paper: #fff176; --mark-ink: #000000; }
    html[data-contrast="Black on White"] { --mark-paper: #ffff00; --mark-ink: #000000; }
    html[data-contrast="Medium Gray on Light Gray"] { --mark-paper: #fff59d; --mark-ink: #595959; }
    html[data-contrast="Red on White"] { --mark-paper: #ffff80; --mark-ink: #d40000; }
    html[data-contrast="Reverse Contrast"] { --mark-paper: #ffff00; --mark-ink: #000000; }
    html[data-contrast="White on Red"] { --mark-paper: #ffff00; --mark-ink: #000000; }
    html[data-contrast="Yellow on Black"] { --mark-paper: #ffff00; --mark-ink: #000000; }
    html[data-contrast="Yellow on Blue"] { --mark-paper: #ffff00; --mark-ink: #000000; }
    .st-highlightable { -webkit-user-select: text; user-select: text; }
    /* H-4: the underline is an inset shadow, not text-decoration, so it also
       runs under a formula (KaTeX is inline-block, which text-decoration does
       not reach); clone gives every line fragment its own. */
    mark.st-mark { background: var(--mark-paper); color: var(--mark-ink); cursor: pointer; border-radius: 2px; box-shadow: inset 0 -2px 0 var(--mark-ink); -webkit-box-decoration-break: clone; box-decoration-break: clone; }
    .st-highlight-button {
      position: absolute; z-index: 30; font: inherit; font-size: 0.8125rem; padding: 0.3rem 0.6rem;
      border: 1px solid var(--accent); border-radius: 6px;
      background: var(--accent); color: var(--accent-ink); cursor: pointer;
      -webkit-user-select: none; user-select: none;
    }
    .st-highlight-button[hidden] { display: none; }
    .st-highlight-button:focus-visible { outline: 3px solid var(--ink); outline-offset: 2px; }
    /* H-3: one row above the passage holds "Highlight mode" and "Clear
       highlights". Clear is always there; with no marks it is disabled and
       invisible (so neither focusable nor announced), and the row keeps its
       height, so the passage never moves when the first mark comes or the
       last one goes. */
    .st-hl-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin: 0 0 0.5rem; }
    .st-mark-clear {
      display: inline-block; margin: 0; font: inherit; font-size: 0.8125rem; padding: 0.3rem 0.6rem;
      border: 1px solid var(--line-strong); border-radius: 6px;
      background: var(--paper); color: var(--ink); cursor: pointer;
    }
    .st-mark-clear:disabled { visibility: hidden; }
    .st-mark-clear:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    /* Passage highlighting slice 3: the sentence cursor. The toggle sits above
       the passage beside "Clear highlights"; in Highlight mode the passage is
       focused (a dashed edge says which one) and the current sentence carries
       the page's focus ring, drawn as boxes over its line rects. */
    .st-hl-toggle {
      display: inline-block; margin: 0; font: inherit; font-size: 0.8125rem; padding: 0.3rem 0.6rem;
      border: 1px solid var(--line-strong); border-radius: 6px;
      background: var(--paper); color: var(--ink); cursor: pointer;
    }
    .st-hl-toggle[aria-pressed="true"] { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
    .st-hl-toggle:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    .st-hl-mode { position: relative; }
    .st-hl-mode:focus, .st-hl-mode:focus-visible { outline: 1px dashed var(--line-strong); outline-offset: 6px; }
    .st-sentence-ring { position: absolute; left: 0; top: 0; width: 0; height: 0; pointer-events: none; }
    .st-sentence-box { position: absolute; outline: 3px solid var(--accent); outline-offset: 1px; border-radius: 3px; pointer-events: none; }
    .stt-toggle {
      font: inherit; font-size: 0.8125rem; padding: 0.3rem 0.6rem;
      border: 1px solid var(--line-strong); border-radius: 6px;
      background: var(--paper); color: var(--ink); cursor: pointer;
    }
    .stt-toggle.listening { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
    .stt-toggle:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    .stt-hearing { margin: 0.25rem 0 0; font-size: 0.8125rem; color: var(--ink-soft); font-style: italic; }
    .stt-hearing[hidden] { display: none; }
    .stt-listening { outline: 2px solid var(--accent); outline-offset: 2px; }
    .stt-notice { margin: 0 0 1rem; font-size: 0.875rem; color: var(--warn); }
    /* C-4 / D-7 (2026-09-09, docs/multi-source-stimulus-design.md): a picture in
       a stem, a stimulus or a source opens full-window on click, Enter or Space
       — a chart imported from a PDF prints at a size nobody can read. The scrim
       is a literal rgba rather than a token on purpose: it must stay a DARK veil
       under all eight contrast sets, and an --ink-derived one inverts to
       near-white on the dark sets and stops reading as a backdrop. No hex, so
       PageShellTests' no-literal-hex rule still holds. Everything else is tokens
       and rem, so contrast, Atkinson and the nine zoom levels reach it free. */
    .enlargeable { cursor: zoom-in; }
    .enlargeable:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    .image-overlay {
      position: fixed; inset: 0; z-index: 50;
      display: flex; align-items: center; justify-content: center;
      padding: 2rem; background: rgba(0, 0, 0, 0.72);
    }
    /* display: flex would beat the attribute on its own (the math keypad's lesson). */
    .image-overlay[hidden] { display: none; }
    /* The figure is a paper card so caption and Close keep their token contrast
       under the dark sets too — paper-on-scrim text would vanish there. */
    .image-overlay-figure { margin: 0; display: flex; flex-direction: column; align-items: center; gap: 0.75rem; max-width: 95vw; padding: 1rem; border-radius: 8px; background: var(--paper); }
    .image-overlay-figure img { max-width: calc(95vw - 2rem); max-height: 80vh; object-fit: contain; border-radius: 4px; }
    .image-overlay-caption { max-width: 60ch; font-size: 0.875rem; text-align: center; color: var(--ink); }
    .image-overlay-close {
      font: inherit; font-size: 0.8125rem; padding: 0.3rem 0.6rem;
      border: 1px solid var(--line-strong); border-radius: 6px;
      background: var(--paper); color: var(--ink); cursor: pointer;
    }
    .image-overlay-close:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    /* E7(b): a short-text answer typed as a formula previews as rendered math. */
    .formula-hint { margin: 4px 0 0; font-size: 0.75rem; color: var(--ink-soft); }
    .formula-preview { min-height: 1.6em; margin: 4px 0 0; padding: 2px 6px; color: var(--ink); }
    .formula-preview:empty { display: none; }
    /* Fix slice S-4 (2026-09-08 sitting): half-typed math is normal, so a parse failure
       says so in words instead of showing KaTeX's red error markup. */
    .formula-preview-note { display: inline-block; margin-left: 0.25rem; font-size: 0.8125rem; color: var(--ink-soft); }
    /* Roadmap 4b slice 1b (2026-09-08, docs/math-entry-design.md): the math
       keypad under the short-text preview (D-2.1 — field, preview, toggle, pad,
       so the picture is never pushed off the bottom at zoom 3X while the student
       is pressing keys). Tokens and rem ONLY: the eight contrast sets and the
       nine zoom levels reach the pad for free, and PageShellTests' no-literal-hex
       rule holds without exception here — unlike the drawing swatches, no key has
       a colour of its own. The toggle and the keys take the same treatment as
       `.pager-strip button` / `.drawing-controls button`; the active pair is
       `--accent` / `--accent-ink`, which every contrast set inverts, so the
       pressed instant reads on all eight. Keys are `min-height` / `min-width`
       2.75rem (the S-3 lesson: targets too tight to hit), and the three rows
       each take a full line (`flex: 1 0 100%`) so the pad reads as Structure /
       Operators / Greek at 1X and wraps into more lines at 3X rather than
       scrolling sideways. The pad is collapsed with the `hidden` attribute, so
       the rule below is what beats `display: flex`. */
    .math-keys-toggle {
      font: inherit; font-size: 0.8125rem; padding: 0.3rem 0.6rem; margin-top: 0.5rem;
      border: 1px solid var(--line-strong); border-radius: 6px;
      background: var(--paper); color: var(--ink); cursor: pointer;
    }
    .math-keys-toggle:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    .math-keys { display: flex; flex-wrap: wrap; gap: 0.375rem; margin-top: 0.5rem; }
    .math-keys[hidden] { display: none; }
    .math-keys-row { display: flex; flex-wrap: wrap; gap: 0.375rem; flex: 1 0 100%; }
    .math-keys button {
      min-height: 2.75rem; min-width: 2.75rem;
      font: inherit; font-size: 1rem; padding: 0 0.6rem;
      border: 1px solid var(--line-strong); border-radius: 6px;
      background: var(--paper); color: var(--ink); cursor: pointer;
    }
    .math-keys button:active {
      background: var(--accent); border-color: var(--accent); color: var(--accent-ink);
    }
    .math-keys button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    /* E12 slice 3: the outline a student writes in place of a missing earlier answer. */
    .outline-inline { margin-top: 10px; }
    .outline-hint { margin: 0 0 6px; font-size: 0.8125rem; color: var(--ink-soft); }
    .outline-inline textarea { width: 100%; min-height: 140px; font: inherit; padding: 8px 10px; border: 1px solid var(--line-strong); border-radius: 4px; }
    .outline-status { margin: 4px 0 0; font-size: 0.75rem; color: var(--ink-soft); }
    /* Client UI pass slice E (D-D2, 2026-09-07), reworked by fix slice S-1 (2026-09-08):
       the order item is draggable as well as button-operable, and the drag is POINTER
       tracking, not HTML5 drag-and-drop — under a real AAC session the drop never landed
       and the row snapped back. The drop indicator is drawn on the row under the pointer
       rather than as an extra element, in rem so it scales with data-zoom. `touch-action`
       and `user-select` are off on a row so a drag does not scroll or select instead.
       S-3: the rows were too tight to read or to hit; heights, padding and type are up.
       Colours are slice A tokens, so the eight contrast sets (slice B) restyle it too. */
    .order { margin-top: 1rem; margin-bottom: 0.5rem; }
    .order-row {
      display: flex; align-items: center; gap: 0.75rem;
      min-height: 2.75rem; padding: 0.6rem 0.75rem; margin: 0.25rem 0; font-size: 1rem;
      border: 1px solid var(--line); border-radius: 6px; background: var(--paper); cursor: grab;
      touch-action: none; -webkit-user-select: none; user-select: none;
    }
    .order-row:active { cursor: grabbing; }
    .order-position { min-width: 1.6em; font-size: 1rem; color: var(--ink-soft); }
    .order-label { flex: 1; line-height: 1.4; }
    .order-move { font: inherit; padding: 2px 8px; border: 1px solid var(--line-strong); border-radius: 6px; background: var(--paper); color: var(--ink); cursor: pointer; }
    .order-move:disabled { opacity: .4; cursor: default; }
    .order-row.dragging { opacity: .5; position: relative; z-index: 1; cursor: grabbing; }
    .order-row.drop-before { box-shadow: inset 0 0.125rem 0 0 var(--accent); }
    .order-row.drop-after { box-shadow: inset 0 -0.125rem 0 0 var(--accent); }
    .order-hint { margin: 0 0 6px; font-size: 0.8125rem; color: var(--ink-soft); }
    .order-status { margin: 4px 0 0; font-size: 0.75rem; color: var(--ink-soft); }
    .item.in-set { margin-left: 16px; padding-left: 12px; border-left: 3px solid var(--panel-line); }
    .stimulus.stimulus-group { display: none; }
    /* E3 slice 3: the table the student fills in — one text field per body cell. */
    .fill-table-wrap { overflow-x: auto; margin: 8px 0; }
    .fill-table { border-collapse: collapse; font: inherit; }
    .fill-table th, .fill-table td { border: 1px solid var(--line-strong); padding: 4px 6px; text-align: left; vertical-align: middle; }
    .fill-table th { background: var(--panel); font-weight: 600; }
    .fill-table .table-cell { width: 7em; box-sizing: border-box; padding: 6px 8px; font: inherit; border: 1px solid var(--line-strong); border-radius: 4px; }
    /* Rubric matrix (2026-12-06): the visible rubric is a criteria × levels
       table (rubricMatrix), highest level on the right. Until now no rule
       styled the rubric at all. Tokens only, so every contrast set holds; a
       wide rubric scrolls sideways inside its own box. */
    .rubric { margin: 12px 0 0; }
    .rubric-scroll { overflow-x: auto; }
    .rubric-matrix { border-collapse: collapse; font: inherit; min-width: 100%; }
    .rubric-matrix th, .rubric-matrix td { border: 1px solid var(--line-strong); padding: 6px 8px; text-align: left; vertical-align: top; }
    .rubric-matrix thead th { background: var(--panel); font-weight: 600; white-space: nowrap; }
    .rubric-matrix tbody th { font-weight: 600; min-width: 8em; }
    .rubric-matrix td { min-width: 10em; }
    .rubric-level-label { font-weight: 600; }
    .rubric-level-points { color: var(--ink-soft); }
    .rubric-level-descriptor { margin-top: 2px; }
    /* FB slice 5: fill in the blank — the controls sit inside the sentence. */
    .fill-select, .fill-text {
      font: inherit; box-sizing: border-box; padding: 2px 6px; margin: 2px 2px;
      border: 1px solid var(--line-strong); border-radius: 4px; vertical-align: baseline;
    }
    .fill-select { max-width: 100%; }
    /* FB-S2: the dropdown blank is a button + an in-page listbox, so options
       can carry emphasis and math. Colours from the theme tokens (contrast
       sets), sizes in em so data-zoom scales them. */
    .fill-pick { position: relative; display: inline-block; vertical-align: baseline; max-width: 100%; }
    .fill-pick-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    /* WC-2: text only VoiceOver reads (an essay box's name and its spoken count). */
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    button.fill-select { cursor: pointer; background: var(--paper); color: var(--ink); text-align: left; line-height: inherit; }
    button.fill-select::after { content: "\\25BE"; margin-left: 0.4em; color: var(--ink-soft); }
    .fill-select-empty { color: var(--ink-soft); }
    .fill-list {
      position: absolute; left: 0; top: 100%; z-index: 30; min-width: 100%; max-width: 90vw;
      max-height: 50vh; overflow-y: auto; margin-top: 2px; padding: 4px 0;
      background: var(--paper); color: var(--ink); border: 1px solid var(--line-strong);
      border-radius: 6px; box-shadow: 0 4px 12px rgba(0, 0, 0, .25); white-space: nowrap;
      font-weight: normal; font-style: normal;
    }
    .fill-list[hidden] { display: none; }
    .fill-list:focus { outline: 2px solid var(--accent); outline-offset: 2px; }
    .fill-option { display: block; padding: 0.3em 0.8em; cursor: pointer; }
    .fill-option[aria-selected="true"] { font-weight: 600; }
    .fill-option.active { background: var(--accent); color: var(--accent-ink); }
    /* FB-S4: the typed blank takes the contrast set's colours (it was the UA's white box). */
    .fill-text { min-width: 8ch; max-width: 100%; background: var(--paper); color: var(--ink); }
    .fill-unplaced { margin: 6px 0; }
    /* Client paging: one page at a time, a bar fixed to the bottom to move between them. */
    .page[hidden] { display: none; }
    .page-label { margin: 0 0 12px; font-family: var(--font-heading); font-size: 0.8125rem; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-soft); }
    /* Slice A takes the §D item that is cheap here: the heading is focused on
       every page change (tabindex -1), and it used to suppress the ring the
       browser draws for that, so a keyboard student saw nothing move.
       A ring on both :focus and :focus-visible — a programmatic focus() on a
       tabindex -1 element does not always satisfy :focus-visible. */
    .page-label:focus, .page-label:focus-visible {
      outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 3px;
    }
    .page .item { border-bottom: none; }
    .passage-ref { margin: 0 0 16px; }
    /* C-8: "Beside" hides the disclosure rather than leaving an empty one.
       Spelled out because a rule of our own, not the UA sheet, is what the
       T-1 finding taught us to rely on. */
    .passage-ref[hidden] { display: none; }
    .passage-ref summary { cursor: pointer; font-size: 0.875rem; color: var(--accent); }
    .passage-ref .stimulus { margin-top: 8px; }
    .review-list { list-style: none; margin: 0 0 24px; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
    .review-list button, .pager-strip button { font: inherit; font-size: 0.8125rem; padding: 4px 10px; border: 1px solid var(--line-strong); border-radius: 6px; background: var(--paper); color: var(--ink); }
    /* Slice B: the bar and everything in it is sized in `rem` and allowed to
       wrap, so at zoom 3X the row becomes three stacked lines inside a taller
       bar instead of overflowing the window; `min-width: 0` lets the label
       shrink rather than push the buttons off the edge. */
    .pager { position: fixed; left: 0; right: 0; bottom: 0; max-height: 60vh; overflow-y: auto; padding: 0.625rem 2.5rem 0.75rem; background: var(--panel); border-top: 1px solid var(--panel-line);
      /* Answer highlight: above the read-aloud mirror (z-index 1), so a field
         scrolled under the bar never shows its highlighted word through it. */
      z-index: 2; }
    .pager-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; }
    .pager-row button { font: inherit; padding: 0.5rem 1rem; border: 1px solid var(--line-strong); border-radius: 6px; background: var(--paper); color: var(--ink); }
    .pager-row button:disabled { opacity: .4; }
    .pager-current { font-size: 0.875rem; font-weight: 600; color: var(--ink); min-width: 0; }
    .pager-strip { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .pager-strip button[aria-current="page"] { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
    .pager-strip button.answered { border-color: var(--ok); color: var(--ok); }
    .pager-strip button.partial { border-color: var(--warn); color: var(--warn); }
    .pager-strip button.answered[aria-current="page"], .pager-strip button.partial[aria-current="page"] { color: var(--accent-ink); }
    /* Slice A, WCAG 1.4.1: a pip's state is never colour alone. The renderer
       already appends a check mark to a fully-answered pip's TEXT (and every pip
       carries the state in its aria-label); a partly-answered one gets its
       glyph here, in CSS, so the emitted DOM is unchanged. */
    .pager-strip button.partial::after { content: " \\2026"; }
    /* Slice A: the hand-in block had NO rules at all — the same class of bug as
       the essay box (client-fixes #4). The one filled button on the page.
       Its text and the status copy are the hand-in contract and are untouched. */
    .finish { margin: 32px 0 0; padding: 20px 0 0; border-top: 1px solid var(--line); }
    .finish button {
      font: inherit; font-size: 1rem; font-weight: 600; padding: 10px 20px;
      border: 1px solid var(--accent); border-radius: 8px;
      background: var(--accent); color: var(--accent-ink); cursor: pointer;
    }
    .finish button:disabled { opacity: .5; cursor: default; }
    /* Slice B: every contrast set makes --accent the ink and --accent-ink the
       paper (so the filled button carries its label at the body ratio), which
       would have left slice A's plain --ink ring invisible ON an --ink fill.
       A --paper halo hugs the button and the ink ring sits outside it, so the
       ring reads on the fill AND on the page in all eight sets. */
    .finish button:focus-visible {
      outline: 3px solid var(--ink); outline-offset: 3px;
      box-shadow: 0 0 0 2px var(--paper);
    }
    .finish-status { margin: 10px 0 0; font-size: 0.875rem; color: var(--ink-soft); }
    """

    // No `</` sequence appears in this script, so it cannot close its own
    // element. Item content never reaches innerHTML — every piece of authored
    // text becomes a text node — so a stem shaped like markup renders as the
    // characters it is.
    /// The math tokenizer (`mathSegments`, C-2 / M-1), ME-3's annotation
    /// strip, and the closing KaTeX pass (`mathFragment` / `renderMathIn`),
    /// as one block of function declarations. Moved out of `rendererScript`
    /// unchanged (instant feedback slice 3, 2026-10-03) so the post-hand-in
    /// feedback page renders answers by exactly the test's rule rather than
    /// a second copy that could drift. Needs `katex` and `KATEX_MACROS` in
    /// scope only when `mathFragment` is called.
    static let mathPassFunctions = #"""
      // C-2 (2026-09-09) as refined by M-1 (docs/roadmap-2026-09.md,
      // 2026-09-16), the same rule as the design tool's two renderers: a
      // single `$` whose next character is a digit opens math ONLY when a
      // matching single `$` exists AND the run between the delimiters carries
      // a math marker — a LaTeX command (`\` plus a letter), `^`, or `_`.
      // Otherwise the `$` is a dollar sign and stays text, so a pilot
      // stimulus's `$57,600 … $30,000–$120,000` is prose while `$6 \times 7$`
      // and `$3.5 \times 10^{4}$` are math. `$$` openers and `\$` unchanged.
      var MATH_MARKER_RE = /\\[a-zA-Z]|[\^_]/;

      function digitOpenerHasMathMarker(text, openAt, closeAt) {
        return MATH_MARKER_RE.test(text.slice(openAt + 1, closeAt));
      }

      // Math-aware split: [{ math: bool, text }] in order, `\$` kept literal.
      function mathSegments(text) {
        var segs = [], i = 0, start = 0, len = text.length;
        while (i < len) {
          var ch = text.charAt(i);
          if (ch === '\\' && text.charAt(i + 1) === '$') { i += 2; continue; }
          if (ch === '$') {
            var display = text.charAt(i + 1) === '$';
            var nextCh = text.charAt(i + 1);
            // C-2 / M-1 (see digitOpenerHasMathMarker above): a digit opener
            // is a dollar sign unless the run up to its matching `$` carries a
            // LaTeX command, `^` or `_`.
            var digitOpener = !display && nextCh >= '0' && nextCh <= '9';
            var open = display ? 2 : 1;
            var scan = i + open, close = -1;
            while (scan < len) {
              if (text.charAt(scan) === '\\' && text.charAt(scan + 1) === '$') { scan += 2; continue; }
              if (text.charAt(scan) === '$') {
                if (display) {
                  if (text.charAt(scan + 1) === '$') { close = scan; break; }
                  scan += 1; continue;
                }
                close = scan; break;
              }
              scan += 1;
            }
            if (close === -1) { i += 1; continue; }
            if (digitOpener && !digitOpenerHasMathMarker(text, i, close)) { i += 1; continue; }
            if (i > start) segs.push({ math: false, text: text.slice(start, i) });
            segs.push({ math: true, text: text.slice(i, close + open) });
            i = close + open; start = i;
            continue;
          }
          i += 1;
        }
        if (start < len) segs.push({ math: false, text: text.slice(start) });
        return segs;
      }

      // Finding ME-3 (2026-09-23, district Mac, real AAC session, v1.3.4): VoiceOver
      // read a previewed `\frac{1}{2}` as the literal LaTeX. KaTeX's default output
      // hides the visual `.katex-html` from assistive tech and leaves a MathML twin
      // for it — but that twin ends in
      // an `annotation` element (encoding application/x-tex) holding the source, and the
      // annotation is the one place the LaTeX survives as text. Removing it after a
      // render leaves the MathML (what a screen reader should speak) and takes the
      // source out of the text a live region announces. Walks childNodes rather than
      // querySelectorAll so the harness's shim and any DOM without it behave the same.
      function stripTexAnnotations(el) {
        if (!el) return;
        var kids = el.childNodes || el.children || [];
        for (var i = kids.length - 1; i >= 0; i--) {
          var node = kids[i];
          if (!node || node.nodeType !== 1) continue;
          var name = String(node.localName || node.nodeName || '').toLowerCase();
          if (name === 'annotation') {
            el.removeChild(node);
          } else {
            stripTexAnnotations(node);
          }
        }
      }

      var MATH_SKIP_TAGS = {
        textarea: true, input: true, select: true, script: true, style: true, canvas: true
      };

      // A fragment for one merged run of text, or null when it holds neither
      // math nor an escaped dollar (`\$57,600`, as the importer now writes
      // money, must lose its backslash even in prose with no math at all).
      function mathFragment(text) {
        var segs = mathSegments(text);
        var hasMath = segs.some(function (seg) { return seg.math; });
        if (!hasMath && text.indexOf('\\$') === -1) return null;
        var frag = document.createDocumentFragment();
        segs.forEach(function (seg) {
          if (!seg.math) {
            frag.appendChild(document.createTextNode(seg.text.replace(/\\\$/g, '$')));
            return;
          }
          var display = seg.text.slice(0, 2) === '$$';
          var open = display ? 2 : 1;
          var tex = seg.text.slice(open, seg.text.length - open);
          var span = document.createElement('span');
          try {
            katex.render(tex, span, {
              displayMode: display,
              throwOnError: false,
              errorColor: '#cc0000',
              strict: 'ignore',
              trust: false,
              macros: (typeof KATEX_MACROS === 'object' && KATEX_MACROS) ? KATEX_MACROS : {}
            });
            // ME-3 (2026-09-23): the same MathML twin carries the stem's LaTeX
            // source as an annotation; VoiceOver reading a stem or choice would
            // meet it exactly as it did in the answer preview.
            stripTexAnnotations(span);
            // TTS slice 1: what the read-aloud speaks for this formula (D-4).
            // An expando, not an attribute — nothing reaches the accessibility
            // tree, which is what ME-3 removed the annotation to keep clean.
            span.__tex = tex;
            frag.appendChild(span);
          } catch (e) {
            // throwOnError keeps parse errors red rather than thrown, but a
            // TypeError still can escape; the raw source is better than a gap.
            console.log('KaTeX render failed: ' + (e && e.message));
            frag.appendChild(document.createTextNode(seg.text));
          }
        });
        return frag;
      }

      function renderMathIn(el) {
        var kids = el.childNodes;
        for (var i = 0; i < kids.length; i++) {
          var node = kids[i];
          if (node.nodeType === 3) {
            // Adjacent text nodes are merged first, as auto-render did, so an
            // expression split across nodes still parses as one.
            var text = node.textContent || '';
            var next = node.nextSibling, extra = 0;
            while (next && next.nodeType === 3) {
              text += next.textContent || '';
              next = next.nextSibling;
              extra += 1;
            }
            var frag = mathFragment(text);
            if (!frag) { i += extra; continue; }
            for (var d = 0; d < extra; d++) el.removeChild(node.nextSibling);
            i += frag.childNodes.length - 1;
            el.replaceChild(frag, node);
          } else if (node.nodeType === 1) {
            var tag = (node.nodeName || '').toLowerCase();
            if (MATH_SKIP_TAGS[tag] === true) continue;
            // RT slice 3: the formatted essay box is the student's own text,
            // like a textarea — a typed `$x$` must stay what they typed.
            if (typeof node.getAttribute === 'function' && node.getAttribute('contenteditable') === 'true') continue;
            // Never re-enter markup KaTeX itself produced.
            if ((' ' + (node.className || '') + ' ').indexOf(' katex ') !== -1) continue;
            renderMathIn(node);
          }
        }
      }
    """#

    static let rendererScript = #"""
    (function () {
      'use strict';

      var ASSETS = (BUNDLE && BUNDLE.assets) || {};
      // tool_id -> setting value, already resolved for this student.
      var ACCOMMODATIONS = (BUNDLE && BUNDLE.accommodations) || {};
      // Slice 69: absent means locked. A client that has not heard of this flag
      // stays closed rather than open.
      var ALLOW_CLIPBOARD = !!(BUNDLE && BUNDLE.allow_clipboard);
      // Passage highlighting slice 2 (docs/passage-highlighting-design.md):
      // only an explicit true opens it. Absent or false is the page exactly
      // as before — no class, no listener, no button.
      var ALLOW_HIGHLIGHTING = !!(BUNDLE && BUNDLE.allow_highlighting === true);
      // Corrections mode (U-25 slice 3, docs/bulk-pass-back-and-corrections-design.md,
      // D-21 / D-8): on a test passed back for another try, how each question
      // went last time (a word, never points or an answer) and which answers
      // are locked for full credit. Only the three known words and string ids
      // are taken; anything else is ignored, so an absent or odd field is the
      // page exactly as before. The server refuses a write to a locked item
      // too — the page simply never sends one.
      var CORRECTION_MARKS = {};
      var LOCKED = {};
      (function () {
        var c = BUNDLE && BUNDLE.corrections;
        if (!c || typeof c !== 'object') return;
        var marks = c.marks;
        if (marks && typeof marks === 'object') {
          Object.keys(marks).forEach(function (id) {
            var m = marks[id];
            if (m === 'correct' || m === 'partial' || m === 'incorrect') CORRECTION_MARKS[id] = m;
          });
        }
        if (Array.isArray(c.locked)) {
          c.locked.forEach(function (id) { if (typeof id === 'string') LOCKED[id] = true; });
        }
      })();
      // Competency assessments (D-16, docs/competency-assessment-design.md): on
      // an attempt passed back as Needs Revision, the scorer's feedback per
      // item id — criterion names, level labels, rationale and a note, all
      // teacher-typed text, never points or an answer. Only string fields are
      // taken and only for an item on this page; anything else is ignored, so
      // an absent or odd field is the page exactly as before. Read-only: the
      // panel has no control, so nothing in it is ever posted.
      var REVISION_FEEDBACK = {};
      (function () {
        var f = BUNDLE && BUNDLE.revision_feedback;
        if (!f || typeof f !== 'object' || Array.isArray(f)) return;
        var known = {};
        (Array.isArray(BUNDLE.items) ? BUNDLE.items : []).forEach(function (item) {
          if (item && typeof item.id === 'string') known[item.id] = true;
        });
        Object.keys(f).forEach(function (id) {
          var entry = f[id];
          if (known[id] !== true || !entry || typeof entry !== 'object') return;
          var rows = [];
          (Array.isArray(entry.criteria) ? entry.criteria : []).forEach(function (c) {
            if (!c || typeof c.name !== 'string' || typeof c.level_label !== 'string') return;
            if (!c.name || !c.level_label) return;
            rows.push({
              name: c.name,
              level: c.level_label,
              rationale: typeof c.rationale === 'string' && c.rationale ? c.rationale : null
            });
          });
          var note = typeof entry.note === 'string' && entry.note ? entry.note : null;
          if (rows.length > 0 || note) REVISION_FEEDBACK[id] = { rows: rows, note: note };
        });
      })();
      // Finding 8.5: on the offline path the host ignores uploads and
      // hand-ins by design, so the "in flight" labels would never resolve.
      // Anything short of an explicit true is the server path.
      var OFFLINE_MODE = OFFLINE === true;

      // Page-level enforcement, paired with the host disabling its Edit menu.
      // Both are needed: the menu governs the keyboard shortcuts, and these
      // govern the paths that never reach a menu — a trackpad gesture, a
      // scripted clipboard call, or a drag out of a text field.
      if (!ALLOW_CLIPBOARD) {
        var deny = function (event) {
          if (event && event.preventDefault) event.preventDefault();
          return false;
        };
        document.oncopy = deny;
        document.oncut = deny;
        document.onpaste = deny;
      }
      var ITEMS = (BUNDLE && BUNDLE.items) || [];
      // E5 slice 2: stimuli shared by contiguous items. The server guarantees
      // contiguity, so a set opens at its first member and every member is
      // marked; an id that is not in ITEMS is ignored, and a layout the page
      // does not know renders like inline (one scrolling page — own_page has
      // nothing to attach to until per-question paging exists).
      var SETS = (BUNDLE && BUNDLE.item_sets) || [];
      var ASSET_REF_RE = /!\[([^\]]*)\]\(asset:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi;

      // Client paging follow-up (D-4): which questions hold an answer —
      // seeded from the server (this attempt's saved responses, honest after
      // a relaunch) and kept current as the page posts. Read only by the
      // paged bar and review page; scroll mode never consults it.
      var ANSWERED = {};
      ((BUNDLE && BUNDLE.answered_item_ids) || []).forEach(function (id) {
        if (typeof id === 'string') ANSWERED[id] = true;
      });

      // CBA page flow: the student's own answers shown as source tabs.
      // ANSWER_READERS maps an essay / short-text item id to a function that
      // reads its field's CURRENT text (registered by the field builders);
      // ANSWER_PANELS is every answer tab's body. A body is refilled when its
      // tab is selected, when a page is shown, and when its question posts —
      // always from the field itself, never from what was saved.
      var ANSWER_READERS = {};
      var ANSWER_PANELS = [];
      function fillAnswerPanel(entry) {
        var body = entry.body;
        while (body.firstChild) body.removeChild(body.firstChild);
        var read = ANSWER_READERS[entry.itemId];
        var text = typeof read === 'function' ? String(read() || '') : '';
        var lines = text.split('\n').map(function (line) { return line.trim(); })
          .filter(function (line) { return line.length > 0; });
        if (lines.length === 0) {
          var empty = document.createElement('p');
          empty.className = 'answer-source-empty';
          empty.textContent = 'Nothing written yet.';
          body.appendChild(empty);
          return;
        }
        // Text nodes only: what the student typed is never parsed as markup.
        lines.forEach(function (line) {
          var para = document.createElement('p');
          para.textContent = line;
          body.appendChild(para);
        });
      }
      function refreshAnswerSources(itemId) {
        ANSWER_PANELS.forEach(function (entry) {
          if (itemId === undefined || entry.itemId === itemId) fillAnswerPanel(entry);
        });
      }
      // Findings HS-1 / ME-1 (2026-09-23, a district Mac, real session):
      // macOS "Keyboard navigation" is OFF by default on the fleet, and with
      // it off WebKit's Tab reaches only text fields and elements carrying an
      // explicit tabindex — a keyboard-only student could not reach a
      // checkbox, a Move / Previous / Next / Finish button, the page strip, a
      // hotspot region or the Math keys toggle. An explicit tabindex="0" puts
      // them in the Tab order whatever that setting says (one stop per
      // hotspot region, decision 2026-09-23). A control that already carries
      // a tabindex is left alone: the roving groups (math keypad, drawing
      // toolbar, source tabs) own their 0 / -1 stops, and single-choice
      // radios get theirs in choiceList (decision 13.1).
      function reachByKeyboard(node) {
        if (!node || node.nodeType !== 1) return;
        var tag = String(node.tagName || '').toLowerCase();
        var wanted = tag === 'button' || tag === 'select' ||
          (tag === 'input' && node.type === 'checkbox');
        if (wanted && node.getAttribute('tabindex') === null) node.setAttribute('tabindex', '0');
        var kids = node.children || [];
        for (var i = 0; i < kids.length; i++) reachByKeyboard(kids[i]);
      }
      // Everything added after the build — page turns, banners, the
      // time-limit strip, the image overlay, notices. JavaScriptCore (the
      // test harness) has no MutationObserver, hence the guard.
      if (typeof MutationObserver === 'function' && document.body) {
        new MutationObserver(function (records) {
          for (var r = 0; r < records.length; r++) {
            var added = records[r].addedNodes || [];
            for (var a = 0; a < added.length; a++) reachByKeyboard(added[a]);
          }
        }).observe(document.body, { childList: true, subtree: true });
      }

      var onAnswered = null;
      function markAnswered(itemId) {
        ANSWERED[itemId] = true;
        if (typeof onAnswered === 'function') onAnswered();
      }

      // P-1 (docs/resume-prefill-design.md): the ANSWERS behind those marks —
      // this attempt's own saved responses, keyed by item id, and the drawing
      // bytes they name. The 2026-09-03 sitting is why: the marks were right
      // and the fields under them were empty, so a student read a green check
      // over an empty box as a lost answer and typed it again.
      //
      // Restoring is done at BUILD time by each field builder, by setting
      // `.checked` / `.value` / `selected[...]` / the entries order directly.
      // That fires no `onchange`, so nothing is posted and nothing is marked
      // for a restore (D-3): the saved state IS the baseline, and the spool
      // sees nothing until the student changes something.
      var SAVED = (BUNDLE && BUNDLE.saved_responses) || {};
      var SAVED_UPLOADS = (BUNDLE && BUNDLE.saved_uploads) || {};

      // The saved answer for one item, or null. A value is used only when it
      // is an object whose `type` is this item's own type — an item whose
      // type changed under a saved answer (or a value shaped like something
      // else) costs one prefilled field, never a broken field.
      function savedFor(item) {
        if (!item || typeof item.id !== 'string') return null;
        if (!Object.prototype.hasOwnProperty.call(SAVED, item.id)) return null;
        var value = SAVED[item.id];
        if (!value || typeof value !== 'object') return null;
        return value.type === item.type ? value : null;
      }

      // Batch 0b slice 3 (2026-09-03): `mark === false` posts without touching
      // the answered mark — the caller decides (match marks on completeness).
      function post(itemId, response, mark) {
        if (LOCKED[itemId] === true) return;
        try {
          window.webkit.messageHandlers.response.postMessage({
            item_id: itemId,
            response: response
          });
          if (mark !== false) markAnswered(itemId);
        } catch (e) {
          console.log('response post failed: ' + (e && e.message));
        }
        // CBA page flow: a source tab showing this answer follows it.
        refreshAnswerSources(itemId);
      }

      // Client-fixes batch 1b (#3, 2026-09-03): the mirror of markAnswered —
      // an item goes back to unanswered so the paged strip button loses its
      // mark and the review count drops.
      function markUnanswered(itemId) {
        delete ANSWERED[itemId];
        if (typeof onAnswered === 'function') onAnswered();
      }

      function withdraw(itemId) {
        if (LOCKED[itemId] === true) return;
        try {
          window.webkit.messageHandlers.withdraw.postMessage({ item_id: itemId });
        } catch (e) {
          console.log('withdraw post failed: ' + (e && e.message));
        }
        markUnanswered(itemId);
      }

      // Text autosave (docs/client-autosave-and-deferred-spool-design.md,
      // D-1..D-4). Typed text used to reach the server only on `change` —
      // blur, a page turn, Finish — so a student who wrote for forty minutes
      // without clicking anywhere else had NOTHING saved. Every free-text
      // field now also posts while they type: five seconds after the last
      // keystroke, and in any case within thirty of the first unsaved one, so
      // someone who never pauses is still saved twice a minute.
      //
      // The post path is unchanged (D-3): this calls the SAME send() the
      // field's own `change` handler calls, so the enqueue -> flush -> spool
      // path, the answered mark and the offline relabel are untouched. Offline
      // it posts exactly as online does and the host relabels it, as it does
      // the `change` post today.
      var TEXT_AUTOSAVE_IDLE_MS = 5000;
      var TEXT_AUTOSAVE_CEILING_MS = 30000;

      // The flush hook of every text field on the page, so the host's
      // pre-teardown flush can save a field that is dirty but NOT focused (a
      // Cmd-Tab away mid-timer). A focused one is covered by the blur that
      // fires its `change`. Each hook is a no-op unless that field is dirty.
      var TEXT_FLUSHES = [];
      function flushAllText() {
        for (var t = 0; t < TEXT_FLUSHES.length; t++) {
          try {
            TEXT_FLUSHES[t]();
          } catch (e) {
            console.log('text flush failed: ' + (e && e.message));
          }
        }
      }

      // `el` is the input or textarea; `send` posts its current value exactly
      // as that field's `change` handler does. `read` (RT slice 3) replaces
      // `el.value` as "what this field holds" — the formatted essay box has no
      // value, and a bold-only change must still count as a change, so it
      // reads its canonical html. Call it AFTER the field's own
      // oninput / onchange are assigned (both are chained, not replaced) and
      // AFTER any P-1 restore: the restored text is the baseline, so a field
      // nobody touched never posts. Guarded on the timer API, as the drawing
      // auto-save is — a runtime without timers simply keeps today's
      // post-on-change behaviour.
      function textAutosave(el, send, read) {
        var idleTimer = null;
        var ceilingTimer = null;
        var dirty = false;

        function current() {
          if (typeof read === 'function') return read();
          return (el.value === undefined || el.value === null) ? '' : String(el.value);
        }

        // D-3: an autosave whose text equals the last posted text is skipped —
        // a no-op save would move the student's "last activity" without a
        // change behind it.
        var lastPosted = current();

        function cancelTimers() {
          if (typeof clearTimeout === 'function') {
            if (idleTimer !== null) window.clearTimeout(idleTimer);
            if (ceilingTimer !== null) window.clearTimeout(ceilingTimer);
          }
          idleTimer = null;
          ceilingTimer = null;
        }

        function flushNow() {
          cancelTimers();
          if (!dirty) return;
          dirty = false;
          if (current() === lastPosted) return;
          lastPosted = current();
          send();
        }

        var priorInput = el.oninput;
        el.oninput = function (event) {
          if (typeof priorInput === 'function') priorInput.call(el, event);
          // RT slice 3 (D-6): every keystroke is recorded in the field's own
          // undo history (coalesced there); an undo's own replay is not.
          if (el.__undo) el.__undo.record(undoBoundary(event));
          dirty = true;
          if (typeof setTimeout !== 'function') return;
          // The idle timer restarts from zero on every keystroke; the ceiling
          // does not — it runs from the first unsaved one, and is restarted
          // only after a flush.
          if (idleTimer !== null && typeof clearTimeout === 'function') {
            window.clearTimeout(idleTimer);
          }
          idleTimer = window.setTimeout(function () {
            idleTimer = null;
            flushNow();
          }, TEXT_AUTOSAVE_IDLE_MS);
          if (ceilingTimer === null) {
            ceilingTimer = window.setTimeout(function () {
              ceilingTimer = null;
              flushNow();
            }, TEXT_AUTOSAVE_CEILING_MS);
          }
        };

        // `change` still posts at once — blur beats the timer — and takes the
        // pending timers with it, since the value it posts is the one they
        // would have sent.
        //
        // D-4 (docs/client-v1-3-5-design.md, AS-1): an autosave may already
        // have posted this exact text moments before the field lost focus —
        // the idle timer fires independently of blur — and `change` used to
        // post again regardless, one duplicate POST per focus with no data
        // effect. Same rule as the autosave itself: skip the underlying post
        // when nothing has changed since the last one, but still take the
        // current text as the new baseline either way.
        var priorChange = el.onchange;
        el.onchange = function (event) {
          cancelTimers();
          dirty = false;
          var alreadyPosted = current() === lastPosted;
          lastPosted = current();
          if (alreadyPosted) return;
          if (typeof priorChange === 'function') priorChange.call(el, event);
        };

        TEXT_FLUSHES.push(flushNow);
        el.__flushText = flushNow;
        // Something else posted the field's current value (the math keypad
        // writes `value` and posts directly, firing neither `input` nor
        // `change`): take it as the baseline so no redundant autosave follows.
        el.__notePosted = function () {
          cancelTimers();
          dirty = false;
          lastPosted = current();
        };
        // RT slice 3 (D-6): plain fields get the page's own undo — Cmd-Z /
        // Shift-Cmd-Z, no buttons. The formatted box builds its own history
        // (html, not value) before calling here, and handles its own chords.
        if (!el.__undo) plainUndo(el);
      }

      // D-6 (docs/rich-text-essay-design.md): undo / redo in every field a
      // student types into — short text, plain essay, table cells, typed
      // blanks, the E12 outline. There is no Edit -> Undo menu item (ME-2,
      // AppDelegate, by design), so WebKit's own undo is unreachable and the
      // chord used to beep; this is the page's own stack, like the canvas's.
      // An undo is a change like any other: it runs the field's own `oninput`
      // (word count, formula preview, read-aloud / dictation stop) and then
      // saves AT ONCE through the field's flush — a programmatic value change
      // fires no `change` on blur (the keypad's D-3.2 trap), so waiting for
      // one would lose it. The drawing canvas's Cmd-Z is scoped to its own
      // item's wrap and never sees a text field's keydown.
      function plainUndo(el) {
        el.__undo = undoHistory(function () {
          var value = (el.value === undefined || el.value === null) ? '' : String(el.value);
          var sel = typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number'
            ? [el.selectionStart, el.selectionEnd] : null;
          return { key: value, sel: sel };
        }, function (state) {
          el.value = state.key;
          var at = state.sel ? state.sel : [state.key.length, state.key.length];
          if (typeof el.setSelectionRange === 'function') el.setSelectionRange(at[0], at[1]);
          if (typeof el.oninput === 'function') el.oninput({ type: 'input', inputType: 'historyUndo' });
          if (typeof el.__flushText === 'function') el.__flushText();
        });
        var priorKeydown = el.onkeydown;
        el.onkeydown = function (event) {
          var chord = undoChord(event);
          if (chord) {
            if (typeof event.preventDefault === 'function') event.preventDefault();
            if (chord === 'undo') el.__undo.undo(); else el.__undo.redo();
            return;
          }
          if (typeof priorKeydown === 'function') return priorKeydown.call(el, event);
        };
      }

      // E6 (decision James 2026-09-02): `**bold**` and `_italic_` in authored
      // text, by the same rules as the design tool's renderItemContent —
      // never inside `$…$` / `$$…$$` (a `$x_1$` subscript stays math), an
      // italic run opens at a word boundary and closes before one, a run is
      // never empty, never starts or ends with whitespace, never crosses a
      // newline, a blank line of underscores is not a run, bold is parsed
      // first with italic inside it. Still DOM only: the markers become
      // strong / em ELEMENTS with text-node children; nothing authored is
      // parsed as markup. Math segments are left as plain text nodes for
      // the closing math pass to find afterwards.
      var BOLD_RE = /\*\*([^*\s](?:[^*\n]*?[^*\s])?)\*\*/g;
      var ITALIC_RE = /(^|[\s(\[{"'\u201c\u2018])_([^_\s](?:[^_\n]*?[^_\s])?)_(?=$|[\s.,;:!?)\]}"'\u201d\u2019])/g;

      // Instant feedback slice 3 (2026-10-03): the math tokenizer and the
      // closing math pass live in `mathPassFunctions`, shared verbatim with the
      // post-hand-in feedback page (`InstantFeedbackPage`) so both render a
      // `$…$` run by one rule. Spliced here unchanged.
    \#(mathPassFunctions)
    \#(richTextFunctions)
    \#(calculatorFunctions)
    \#(graphingScript)

      function italicNodes(text, into) {
        var last = 0, m;
        ITALIC_RE.lastIndex = 0;
        while ((m = ITALIC_RE.exec(text)) !== null) {
          var before = text.slice(last, m.index) + m[1];
          if (before) into.appendChild(document.createTextNode(before));
          var em = document.createElement('em');
          em.appendChild(document.createTextNode(m[2]));
          into.appendChild(em);
          last = m.index + m[0].length;
        }
        if (last < text.length) into.appendChild(document.createTextNode(text.slice(last)));
      }

      function emphasisNodes(text) {
        var frag = document.createDocumentFragment();
        if (typeof text !== 'string' || text.length === 0) return frag;
        mathSegments(text).forEach(function (seg) {
          if (seg.math) { frag.appendChild(document.createTextNode(seg.text)); return; }
          var last = 0, m;
          BOLD_RE.lastIndex = 0;
          while ((m = BOLD_RE.exec(seg.text)) !== null) {
            italicNodes(seg.text.slice(last, m.index), frag);
            var strong = document.createElement('strong');
            italicNodes(m[1], strong);
            frag.appendChild(strong);
            last = m.index + m[0].length;
          }
          italicNodes(seg.text.slice(last), frag);
        });
        return frag;
      }

      // For places that can only hold plain text (a select's options): the
      // markers go, the words stay.
      function stripEmphasis(text) {
        if (typeof text !== 'string') return '';
        return mathSegments(text).map(function (seg) {
          if (seg.math) return seg.text;
          return seg.text.replace(BOLD_RE, '$1').replace(ITALIC_RE, '$1$2');
        }).join('');
      }

      // C-4 / D-7: click-to-enlarge. One overlay for the whole page, built the
      // first time a picture is opened and re-used after that — opening a
      // second picture swaps the image rather than stacking dialogs.
      var overlayEl = null;
      var overlayImg = null;
      var overlayCaption = null;
      var overlayClose = null;
      // The element the student came from, so Esc / Close / a backdrop click
      // put the keyboard back where it was.
      var overlayOpener = null;

      function overlayIsOpen() {
        return overlayEl !== null && overlayEl.getAttribute('hidden') === null;
      }

      function closeImageOverlay() {
        if (!overlayIsOpen()) return;
        overlayEl.setAttribute('hidden', '');
        var opener = overlayOpener;
        overlayOpener = null;
        if (opener && typeof opener.focus === 'function') opener.focus();
      }

      function buildImageOverlay() {
        var overlay = document.createElement('div');
        overlay.className = 'image-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('hidden', '');
        // A click ANYWHERE on the overlay dismisses — the backdrop, the
        // caption, and the picture itself, which is where a student who
        // enlarged it by clicking will click again.
        overlay.onclick = function () { closeImageOverlay(); };

        var figure = document.createElement('figure');
        figure.className = 'image-overlay-figure';
        overlayImg = document.createElement('img');
        figure.appendChild(overlayImg);
        overlayCaption = document.createElement('figcaption');
        overlayCaption.className = 'image-overlay-caption';
        figure.appendChild(overlayCaption);
        overlayClose = document.createElement('button');
        overlayClose.type = 'button';
        overlayClose.className = 'image-overlay-close';
        overlayClose.textContent = 'Close';
        overlayClose.onclick = function () { closeImageOverlay(); };
        figure.appendChild(overlayClose);

        overlay.appendChild(figure);
        document.body.appendChild(overlay);
        overlayEl = overlay;
        return overlay;
      }

      /// `caption` is what the picture belongs to (a source's label) and may be
      /// empty; the alt text is the description the teacher wrote.
      function openImageOverlay(source, caption) {
        var overlay = overlayEl || buildImageOverlay();
        var alt = source.alt || '';
        var line = caption ? (alt ? caption + ' — ' + alt : caption) : alt;
        overlayImg.src = source.src;
        overlayImg.alt = alt;
        overlayCaption.textContent = line;
        overlay.setAttribute('aria-label', line || 'Enlarged image');
        overlay.removeAttribute('hidden');
        overlayOpener = source;
        if (typeof overlayClose.focus === 'function') overlayClose.focus();
      }

      // A picture is a button as well as a picture: pointer, Enter and Space,
      // and a tab stop so a keyboard-only student can reach it at all.
      function makeEnlargeable(img, caption) {
        img.className = img.className ? img.className + ' enlargeable' : 'enlargeable';
        img.setAttribute('tabindex', '0');
        img.setAttribute('role', 'button');
        img.setAttribute('aria-label', img.alt ? 'Enlarge image: ' + img.alt : 'Enlarge image');
        img.onclick = function () { openImageOverlay(img, caption); };
        img.onkeydown = function (event) {
          if (!event) return;
          if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
          if (typeof event.preventDefault === 'function') event.preventDefault();
          openImageOverlay(img, caption);
        };
      }

      // Escape closes it. Read on the document — the focus is on the Close
      // button, but a student may have clicked the picture and moved focus
      // nowhere in particular — and the previous handler is CHAINED, so the
      // order item's own mid-drag Escape (which installs itself the same way,
      // later, and therefore wraps this one) keeps working. The swallow is
      // conditional on the overlay actually being open, so nothing else loses
      // its Escape while it is shut.
      var previousDocumentKeydown = document.onkeydown;
      document.onkeydown = function (event) {
        if (event && event.key === 'Escape' && overlayIsOpen()) {
          if (typeof event.preventDefault === 'function') event.preventDefault();
          closeImageOverlay();
          return;
        }
        if (typeof previousDocumentKeydown === 'function') return previousDocumentKeydown(event);
      };

      // Splits `![alt](asset:uuid)` refs out of authored text, emitting text
      // nodes (with E6 emphasis) for the prose and img elements for the refs.
      // Built as DOM rather than markup so nothing authored can become an
      // element.
      //
      // C-4 / D-7 (2026-09-09, docs/multi-source-stimulus-design.md): `context`
      // marks the picture as CONTENT — a stem, a stimulus body or a source
      // body — which is what may be clicked open. It is optional so that a
      // future caller rendering furniture gets plain images by default; the
      // hotspot picture and the drawing prompt build their own `img` and are
      // outside this function entirely. `context.caption` is what the picture
      // belongs to (a source's label), shown beside its alt text in the overlay.
      function textWithAssets(text, context) {
        var frag = document.createDocumentFragment();
        if (typeof text !== 'string' || text.length === 0) return frag;
        var last = 0, m;
        ASSET_REF_RE.lastIndex = 0;
        while ((m = ASSET_REF_RE.exec(text)) !== null) {
          if (m.index > last) {
            frag.appendChild(emphasisNodes(text.slice(last, m.index)));
          }
          var alt = m[1] || '';
          var id = m[2].toLowerCase();
          var asset = ASSETS[id];
          if (asset && asset.base64 && asset.content_type) {
            var img = document.createElement('img');
            img.src = 'data:' + asset.content_type + ';base64,' + asset.base64;
            img.alt = alt;
            if (context) makeEnlargeable(img, (context && context.caption) || '');
            frag.appendChild(img);
          } else {
            var span = document.createElement('span');
            span.className = 'missing-asset';
            span.textContent = '[image not found: ' + (alt || id) + ']';
            frag.appendChild(span);
          }
          last = m.index + m[0].length;
        }
        if (last < text.length) {
          frag.appendChild(emphasisNodes(text.slice(last)));
        }
        return frag;
      }

      // Text-to-speech slice 1 (docs/speech-tools-design.md, D-1 / D-4 / D-5).
      // A Speak control on each block the student's `tts_test_content` /
      // `tts_for_ela_reading` value covers — question stems for Items, stimulus
      // introductions and sources for Stimuli — resolved in Swift
      // (`TextToSpeechScope`) and handed in as TTS_SCOPE. The page disables
      // text selection outside inputs by design, so there is no select-to-speak:
      // the control belongs to the block.
      //
      // The voice is the host's (AVSpeechSynthesizer); the page sends the
      // block's SPOKEN form over the `tts` channel — each text node verbatim and
      // each rendered formula as its TeX, never markup — and the host calls
      // back through `window.__secureTestSpeech` with the segment and offset of
      // every word, which the page highlights. One utterance at a time: a second
      // Speak stops the first.
      var TTS = (typeof TTS_SCOPE === 'object' && TTS_SCOPE) ? TTS_SCOPE : { items: false, stimuli: false };
      var TTS_ON = TTS.items === true || TTS.stimuli === true || TTS.responses === true;
      var TTS_RATE = 'normal';
      var TTS_SEQ = 0;
      // { id, target, segments, paused } while something is being read.
      var ttsActive = null;
      // The formula or picture carrying the word class, so it can be cleared.
      var ttsMarked = null;
      var TTS_SKIP_TAGS = {
        textarea: true, input: true, select: true, script: true, style: true, canvas: true, button: true
      };

      function ttsClass(el, cls, on) {
        var list = String(el.className || '').split(' ').filter(function (c) { return c && c !== cls; });
        if (on) list.push(cls);
        el.className = list.join(' ');
      }

      function ttsPost(body) {
        try {
          window.webkit.messageHandlers.tts.postMessage(body);
          return true;
        } catch (e) {
          console.log('tts post failed: ' + (e && e.message));
          return false;
        }
      }

      // `\$` is spoken as `$`; a word's offset in the spoken text is mapped back
      // to the text node's own characters. After the math pass no `\$` is left
      // in the page, so this only matters where that pass did not run.
      function ttsRawOffset(raw, cleanPos) {
        var clean = 0;
        for (var i = 0; i < raw.length; i++) {
          if (clean === cleanPos) return i;
          if (raw.charAt(i) === '\\' && raw.charAt(i + 1) === '$') continue;
          clean += 1;
        }
        return raw.length;
      }

      // The block as segments, in reading order. A rendered formula is read
      // from the TeX the math pass kept on its span (`__tex` — ME-3 removed the
      // annotation that used to carry it, and must stay removed for
      // VoiceOver); a formula the pass did NOT render is still `$…$` in a text
      // node and is split out with the page's one tokenizer, so a prose dollar
      // (`$57,600`, C-2 / M-1) stays prose. A picture reads its alt text. The
      // Speak control, buttons and fields inside the block are skipped.
      function ttsSegments(el) {
        var segs = [];
        (function walk(node) {
          var kids = node.childNodes || [];
          // The test harness's DOM keeps `textContent =` text off the child
          // list (a real DOM makes it a text node, read below); said, but
          // without a node to highlight.
          if (kids.length === 0 && node.nodeType === 1 && node.textContent) {
            segs.push({ kind: 'text', text: String(node.textContent) });
            return;
          }
          for (var i = 0; i < kids.length; i++) {
            var n = kids[i];
            if (n.nodeType === 3) {
              var raw = n.textContent || '';
              var at = 0;
              mathSegments(raw).forEach(function (seg) {
                if (seg.math) {
                  var open = seg.text.slice(0, 2) === '$$' ? 2 : 1;
                  segs.push({
                    kind: 'math', tex: seg.text.slice(open, seg.text.length - open),
                    node: n, start: at, end: at + seg.text.length
                  });
                } else {
                  segs.push({ kind: 'text', text: seg.text.replace(/\\\$/g, '$'), raw: seg.text, node: n, start: at });
                }
                at += seg.text.length;
              });
            } else if (n.nodeType === 1) {
              if (typeof n.__tex === 'string') {
                segs.push({ kind: 'math', tex: n.__tex, el: n });
                continue;
              }
              // FB slice 5: a blank in a fill-in-the-blank sentence is read
              // as "blank n" — the gap, never what fills it.
              if (typeof n.__ttsBlank === 'string') {
                segs.push(ttsSay(' ' + n.__ttsBlank + ' '));
                continue;
              }
              var tag = String(n.nodeName || '').toLowerCase();
              if (TTS_SKIP_TAGS[tag] === true) continue;
              // RT slice 3: the formatted box is an answer field, read only
              // by "Read my answer" — never as part of the question.
              if (typeof n.getAttribute === 'function' && n.getAttribute('contenteditable') === 'true') continue;
              if ((' ' + (n.className || '') + ' ').indexOf(' tts-bar ') !== -1) continue;
              if (tag === 'img') {
                if (n.alt) segs.push({ kind: 'text', text: ' Picture: ' + n.alt + '. ', el: n });
                continue;
              }
              walk(n);
            }
          }
        })(el);
        return segs;
      }

      // Every descendant of `node` carrying class `cls`, in document order.
      function ttsFind(node, cls, out) {
        out = out || [];
        var kids = (node && node.childNodes) || [];
        for (var i = 0; i < kids.length; i++) {
          var n = kids[i];
          if (n.nodeType !== 1) continue;
          if ((' ' + (n.className || '') + ' ').indexOf(' ' + cls + ' ') !== -1) out.push(n);
          ttsFind(n, cls, out);
        }
        return out;
      }

      // Words the page adds between the parts it reads ("Choice 2,"). No
      // node, so nothing is highlighted while they are spoken.
      function ttsSay(text) { return { kind: 'text', text: text }; }

      // Plain text that is not on the page as a node (a match option lives
      // inside a <select>): still split for math, never highlighted.
      function ttsLoose(text) {
        return mathSegments(String(text || '')).map(function (seg) {
          if (!seg.math) return ttsSay(seg.text.replace(/\\\$/g, '$'));
          var open = seg.text.slice(0, 2) === '$$' ? 2 : 1;
          return { kind: 'math', tex: seg.text.slice(open, seg.text.length - open) };
        });
      }

      // James (2026-10-01): with Items read-aloud the question's ONE Speak
      // reads the stem and then the options as the page shows them — the
      // option TEXT only, never what the student picked, typed or arranged as
      // an answer state (reading the student's own response is
      // `tts_student_responses`, slice 2). Built from the answer block's DOM at
      // the moment Speak is pressed, so an order item reads its current
      // on-screen order and the highlight follows into each option. Short
      // text, essay, drawing and hotspot (its regions have no visible text)
      // add nothing.
      function ttsOptionSegments(item, answer) {
        var out = [];
        if (!answer || !item) return out;
        var type = item.type;
        if (type === 'multiple_choice_single' || type === 'multiple_choice_multi') {
          // The page shows no letters, so the choices are numbered.
          ttsFind(answer, 'choice').forEach(function (label, i) {
            out.push(ttsSay(' Choice ' + (i + 1) + ', '));
            out = out.concat(ttsSegments(label));
            out.push(ttsSay('. '));
          });
        } else if (type === 'order') {
          var labels = ttsFind(answer, 'order-label');
          if (labels.length) out.push(ttsSay(' Items to put in order: '));
          labels.forEach(function (label) {
            out = out.concat(ttsSegments(label));
            out.push(ttsSay('. '));
          });
        } else if (type === 'match') {
          var lefts = ttsFind(answer, 'match-left');
          if (lefts.length) out.push(ttsSay(' Match: '));
          lefts.forEach(function (left) {
            out = out.concat(ttsSegments(left));
            out.push(ttsSay(', '));
          });
          // Every row's <select> offers the same options; read them once,
          // without the "Choose…" placeholder.
          var select = null;
          (function findSelect(node) {
            var kids = (node && node.childNodes) || [];
            for (var i = 0; i < kids.length && !select; i++) {
              if (String(kids[i].nodeName || '').toLowerCase() === 'select') select = kids[i];
              else if (kids[i].nodeType === 1) findSelect(kids[i]);
            }
          })(answer);
          var options = select
            ? Array.prototype.filter.call(select.childNodes || [], function (o) { return o.value !== ''; })
            : [];
          if (options.length) out.push(ttsSay(' Options: '));
          options.forEach(function (option) {
            out = out.concat(ttsLoose(option.textContent));
            out.push(ttsSay(', '));
          });
        } else if (type === 'fill_blank') {
          // FB slice 5: each dropdown's options once, after the sentence, as a
          // match's are — option text only, never the student's pick.
          (answer.__fillControls || []).forEach(function (c) {
            if (c.kind !== 'dropdown') return;
            var opts = (c.el.__options || []).filter(function (o) { return o.id !== ''; });
            if (!opts.length) return;
            out.push(ttsSay(' Blank ' + c.n + ' options: '));
            opts.forEach(function (o) {
              out = out.concat(ttsLoose(stripEmphasis(o.text)));
              out.push(ttsSay(', '));
            });
          });
        } else if (type === 'table') {
          // Header cells only — column headers, then each row's label; the
          // input cells are the answer and are never read.
          var heads = [];
          (function findHeads(node) {
            var kids = (node && node.childNodes) || [];
            for (var i = 0; i < kids.length; i++) {
              if (kids[i].nodeType !== 1) continue;
              if (String(kids[i].nodeName || '').toLowerCase() === 'th') heads.push(kids[i]);
              else findHeads(kids[i]);
            }
          })(answer);
          var spoken = heads.filter(function (th) { return String(th.textContent || '').trim(); });
          if (spoken.length) out.push(ttsSay(' Table: '));
          spoken.forEach(function (th) {
            out = out.concat(ttsSegments(th));
            out.push(ttsSay(', '));
          });
        }
        return out;
      }

      function ttsClearHighlight() {
        if (ttsMarked) {
          ttsClass(ttsMarked, 'tts-word', false);
          ttsMarked = null;
        }
        try {
          if (typeof CSS !== 'undefined' && CSS && CSS.highlights) CSS.highlights.delete('tts-word');
        } catch (e) {}
      }

      // The word being spoken. Text is marked with a CSS Custom Highlight — a
      // Range over the text node, so nothing in the DOM changes (the peek frame,
      // the math pass and the restore all see the same tree). A formula or a
      // picture is marked whole, with a class.
      function ttsHighlight(seg, offset, length) {
        ttsClearHighlight();
        if (!seg) return;
        if (seg.el) {
          ttsClass(seg.el, 'tts-word', true);
          ttsMarked = seg.el;
          return;
        }
        // A student's answer (`seg.field`, slice 2): the range goes into the
        // mirror over that field — offsets are into the field's value, which
        // is the mirror's one text node.
        var node = seg.node;
        if (seg.field) {
          var mirror = ttsMirrorFor(seg.field);
          node = mirror ? mirror.text : null;
        }
        var start, end;
        if (seg.box) {
          // RT slice 4: a word of a formatted answer is a range on the box's
          // own text node (richSpeechRange); a list marker or a line break has
          // none, so nothing is marked while it is said.
          var r = richSpeechRange(seg, offset, length);
          if (!r) return;
          node = r.node;
          start = r.start;
          end = r.end;
        } else {
          if (!node) return;
          start = seg.kind === 'math' ? seg.start : seg.start + ttsRawOffset(seg.raw, offset);
          end = seg.kind === 'math' ? seg.end : seg.start + ttsRawOffset(seg.raw, offset + length);
        }
        try {
          if (typeof Highlight !== 'function' || typeof CSS === 'undefined' || !CSS || !CSS.highlights) return;
          var range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, end);
          CSS.highlights.set('tts-word', new Highlight(range));
          if (seg.field) ttsMirrorReveal(range);
          if (seg.box) ttsBoxReveal(seg.box, range);
        } catch (e) {}
      }

      // Hand-run 2026-10-01: WebKit left the previous word painted after the
      // highlight moved on (the stem's last words, each choice in turn) — a
      // repaint it never invalidated. Reproduced in Safari against this page
      // and cleared by forcing the block being read to repaint: toggling a
      // no-op filter after every word does that.
      function ttsRepaint(el) {
        if (!el || !el.style) return;
        el.style.filter = el.style.filter ? '' : 'opacity(1)';
      }

      // Answer highlight (follow-up, James 2026-10-01): a CSS Custom Highlight
      // cannot reach inside an <input> / <textarea> — their text is not in the
      // DOM — so "Read my answer" lays a MIRROR over the field being read: a
      // div with the field's box, font and wrapping, holding the value as one
      // text node, its own text transparent so only the highlighted word
      // paints (the ::highlight rule gives that word the accent pair, drawn
      // over the field's own copy of it). aria-hidden, pointer-events: none,
      // never focusable, never posted, never written back: the field is
      // untouched. One mirror at a time; a table moves it from cell to cell.
      var ttsMirror = null;   // { field, el, text, onScroll }

      var TTS_MIRROR_STYLE = [
        'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'fontStretch',
        'lineHeight', 'letterSpacing', 'wordSpacing', 'textAlign', 'textIndent', 'textTransform',
        'tabSize', 'boxSizing',
        'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
        'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'
      ];

      // Puts the mirror over the field again and copies its scroll — on every
      // word, so a page scroll, a resize or the student scrolling the essay is
      // followed at the next word without a listener of its own.
      function ttsMirrorPlace() {
        var m = ttsMirror;
        if (!m) return;
        var field = m.field, style = m.el.style;
        if (typeof field.getBoundingClientRect === 'function') {
          var rect = field.getBoundingClientRect();
          var sx = typeof window.scrollX === 'number' ? window.scrollX : 0;
          var sy = typeof window.scrollY === 'number' ? window.scrollY : 0;
          style.left = (rect.left + sx) + 'px';
          style.top = (rect.top + sy) + 'px';
          style.width = rect.width + 'px';
          style.height = rect.height + 'px';
        }
        // A classic (always-shown) scrollbar narrows the textarea's text
        // column; widen the mirror's right padding by the same amount so its
        // lines wrap where the field's do. Zero with macOS overlay scrollbars.
        if (typeof field.offsetWidth === 'number' && typeof field.clientWidth === 'number' && m.padRight) {
          var borders = (parseFloat(m.borderLeft) || 0) + (parseFloat(m.borderRight) || 0);
          var bar = Math.max(0, field.offsetWidth - field.clientWidth - borders);
          style.paddingRight = 'calc(' + m.padRight + ' + ' + bar + 'px)';
        }
        if (typeof field.scrollTop === 'number') m.el.scrollTop = field.scrollTop;
        if (typeof field.scrollLeft === 'number') m.el.scrollLeft = field.scrollLeft;
      }

      function ttsMirrorFor(field) {
        if (ttsMirror && ttsMirror.field === field) {
          ttsMirrorPlace();
          return ttsMirror;
        }
        ttsMirrorRemove();
        if (!document.body) return null;
        var el = document.createElement('div');
        el.className = 'tts-mirror';
        el.setAttribute('aria-hidden', 'true');
        var computed = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(field) : null;
        if (computed) {
          TTS_MIRROR_STYLE.forEach(function (name) { el.style[name] = computed[name]; });
        }
        // A textarea wraps; an input is one line that scrolls sideways.
        var multiLine = String(field.tagName || '').toLowerCase() === 'textarea';
        el.style.whiteSpace = multiLine ? 'pre-wrap' : 'pre';
        el.style.overflowWrap = multiLine ? 'break-word' : 'normal';
        var text = document.createTextNode(String(field.value === undefined || field.value === null ? '' : field.value));
        el.appendChild(text);
        document.body.appendChild(el);
        ttsMirror = {
          field: field, el: el, text: text, onScroll: null,
          padRight: computed ? computed.paddingRight : null,
          borderLeft: computed ? computed.borderLeftWidth : null,
          borderRight: computed ? computed.borderRightWidth : null
        };
        // The student scrolling the field mid-read moves the mirror with it.
        if (typeof field.addEventListener === 'function') {
          ttsMirror.onScroll = function () { ttsMirrorPlace(); };
          field.addEventListener('scroll', ttsMirror.onScroll);
        }
        ttsMirrorPlace();
        return ttsMirror;
      }

      function ttsMirrorRemove() {
        var m = ttsMirror;
        if (!m) return;
        ttsMirror = null;
        if (m.onScroll && typeof m.field.removeEventListener === 'function') {
          m.field.removeEventListener('scroll', m.onScroll);
        }
        if (m.el.parentNode) m.el.parentNode.removeChild(m.el);
      }

      // A long essay: the spoken word below (or above) the visible part of the
      // box scrolls the box so it shows, and the mirror follows. Textareas
      // only — a single-line input is not scrolled for the reader.
      function ttsMirrorReveal(range) {
        var m = ttsMirror;
        if (!m || String(m.field.tagName || '').toLowerCase() !== 'textarea') return;
        if (!range || typeof range.getBoundingClientRect !== 'function') return;
        if (typeof m.el.getBoundingClientRect !== 'function') return;
        var word = range.getBoundingClientRect();
        var box = m.el.getBoundingClientRect();
        var delta = 0;
        if (word.bottom > box.bottom) delta = word.bottom - box.bottom + (word.bottom - word.top);
        else if (word.top < box.top) delta = word.top - box.top - (word.bottom - word.top);
        if (delta === 0) return;
        m.field.scrollTop = Math.max(0, m.field.scrollTop + delta);
        m.el.scrollTop = m.field.scrollTop;
      }

      // RT slice 4: the formatted box scrolls itself (overflow-y: auto), so a
      // spoken word below or above its visible part scrolls the box — the
      // mirror's rule (ttsMirrorReveal) without a mirror.
      function ttsBoxReveal(box, range) {
        if (!range || typeof range.getBoundingClientRect !== 'function') return;
        if (typeof box.getBoundingClientRect !== 'function' || typeof box.scrollTop !== 'number') return;
        var word = range.getBoundingClientRect();
        var view = box.getBoundingClientRect();
        var delta = 0;
        if (word.bottom > view.bottom) delta = word.bottom - view.bottom + (word.bottom - word.top);
        else if (word.top < view.top) delta = word.top - view.top - (word.bottom - word.top);
        if (delta !== 0) box.scrollTop = Math.max(0, box.scrollTop + delta);
      }

      function ttsPaint(target) {
        if (!target) return;
        var mine = ttsActive && ttsActive.target === target;
        var paused = mine && ttsActive.paused;
        target.play.textContent = mine ? (paused ? 'Resume' : 'Pause') : target.idle;
        target.play.setAttribute('aria-label', mine
          ? (paused ? 'Resume reading ' : 'Pause reading ') + target.label
          : (target.idle === 'Speak' ? 'Speak ' + target.label : target.idle));
        if (mine) target.stop.removeAttribute('hidden');
        else target.stop.setAttribute('hidden', '');
        ttsClass(target.el, 'tts-reading', !!mine);
        if (!mine && target.el.style) target.el.style.filter = '';
      }

      // Stops whatever is being read, page side and host side. Called on a
      // page turn, a source-tab change and Finish; the host also stops on its
      // own on every session end, so a page that never gets the chance (the
      // view torn down) still goes quiet.
      function ttsStop() {
        if (!ttsActive) return;
        var target = ttsActive.target;
        ttsActive = null;
        ttsPost({ action: 'stop' });
        ttsClearHighlight();
        ttsMirrorRemove();
        ttsPaint(target);
      }

      function ttsSpeak(target) {
        ttsStop();
        // STT slice 3: never speaking and listening at once.
        sttStop();
        var segs = target.collect();
        var wire = segs.map(function (seg) {
          return seg.kind === 'math' ? { kind: 'math', tex: seg.tex } : { kind: 'text', text: seg.text };
        });
        TTS_SEQ += 1;
        var id = target.id + ':' + TTS_SEQ;
        if (!ttsPost({ action: 'speak', id: id, rate: TTS_RATE, segments: wire })) return;
        ttsActive = { id: id, target: target, segments: segs, paused: false };
        // Answer highlight: the mirror goes up with the reading for a single
        // field (a table's moves to each cell as its words arrive).
        if (target.field) ttsMirrorFor(target.field);
        ttsPaint(target);
      }

      // `el` is the block that is read; `label` finishes "Speak …" for the
      // accessible name ("the question", "source B"). Returns the control,
      // which the caller places just above the block. `collect`, when given,
      // replaces "the block's own segments" (a question reads its options too)
      // and `outline` is what carries the reading outline (default `el`).
      // `field` (slice 2) makes it a "Read my answer" control for that input
      // or textarea — see ttsAnswerBar.
      function ttsBar(el, label, collect, outline, field) {
        var bar = document.createElement('div');
        bar.className = 'tts-bar';
        bar.setAttribute('role', 'group');
        bar.setAttribute('aria-label', 'Read aloud');
        var play = document.createElement('button');
        play.type = 'button';
        play.className = 'tts-play';
        var stop = document.createElement('button');
        stop.type = 'button';
        stop.className = 'tts-stop';
        stop.textContent = 'Stop';
        stop.setAttribute('aria-label', 'Stop reading ' + label);
        TTS_SEQ += 1;
        var target = {
          id: 'tts-' + TTS_SEQ, el: outline || el, play: play, stop: stop, label: label,
          idle: field ? 'Read my answer' : 'Speak',
          // Answer highlight: the one input / textarea a mirror goes over (a
          // table's bar names the table, and gets its mirror per cell).
          field: field && /^(input|textarea)$/i.test(String(field.tagName || '')) ? field : null,
          collect: typeof collect === 'function' ? collect : function () { return ttsSegments(el); }
        };
        if (field) {
          // A pointer press must not take focus out of the field: a blur would
          // fire its `change` (a post) and lose the caret — the keypad's rule
          // (D-3.1). Keyboard activation has already left the field, as any
          // Tab does.
          var keepFocus = function (e) {
            if (e && typeof e.preventDefault === 'function') e.preventDefault();
          };
          play.onpointerdown = keepFocus;
          stop.onpointerdown = keepFocus;
        }
        play.onclick = function () {
          if (ttsActive && ttsActive.target === target) {
            ttsActive.paused = !ttsActive.paused;
            ttsPost({ action: ttsActive.paused ? 'pause' : 'resume' });
            ttsPaint(target);
            return;
          }
          ttsSpeak(target);
        };
        stop.onclick = function (event) {
          ttsStop();
          // The Stop button hides itself; the keyboard goes back to Speak. A
          // pointer press beside a field leaves focus where it was (above).
          if (field && event && event.detail > 0) return;
          if (typeof play.focus === 'function') play.focus();
        };
        bar.appendChild(play);
        bar.appendChild(stop);
        ttsPaint(target);
        return bar;
      }

      // Slice 2 (`tts_student_responses`): the spoken form of what the student
      // TYPED. A value carrying `$…$` is split by the page's one tokenizer (so
      // `$5` stays money, C-2 / M-1); one carrying the keypad's LaTeX — a
      // command, `^` or `_` (MATH_MARKER_RE) — is read whole through the math
      // mapper; anything else is plain text, which covers the keypad's Unicode
      // symbols (× ≤ ° π …) — the voice says those itself.
      //
      // Answer highlight: `field` (when given) and each segment's `start` /
      // `raw` say where in the field's value the segment sits, so a word maps
      // into the mirror; a value read whole as one formula is highlighted
      // whole, as formulas are elsewhere.
      function ttsTypedSegments(text, field) {
        var value = String(text === undefined || text === null ? '' : text);
        var segs = mathSegments(value);
        if (segs.some(function (seg) { return seg.math; })) {
          var out = [];
          var at = 0;
          segs.forEach(function (seg) {
            if (seg.math) {
              var open = seg.text.slice(0, 2) === '$$' ? 2 : 1;
              out.push({
                kind: 'math', tex: seg.text.slice(open, seg.text.length - open),
                field: field, start: at, end: at + seg.text.length
              });
            } else {
              out.push({ kind: 'text', text: seg.text.replace(/\\\$/g, '$'), raw: seg.text, field: field, start: at });
            }
            at += seg.text.length;
          });
          return out;
        }
        if (MATH_MARKER_RE.test(value)) {
          return [{ kind: 'math', tex: value, field: field, start: 0, end: value.length }];
        }
        return [{ kind: 'text', text: value, raw: value, field: field, start: 0 }];
      }

      function ttsBlank(text) {
        return String(text === undefined || text === null ? '' : text).trim().length === 0;
      }

      // "Read my answer" beside one field. Reads the field's value AT THE PRESS
      // — never a copy taken earlier — and touches nothing: no value, no
      // autosave baseline, no dirty flag (it never calls oninput / onchange).
      // While it reads, the FIELD is outlined and the spoken word is
      // highlighted in a mirror laid over it (ttsMirrorFor — a CSS Custom
      // Highlight range cannot reach inside an <input> / <textarea>, their
      // text is not in the DOM). Typing in the field being
      // read stops the reading: its `oninput` is chained here, AFTER
      // textAutosave, so the autosave still runs on every keystroke.
      function ttsAnswerBar(field, collect) {
        var bar = ttsBar(field, 'your answer', collect || function () {
          var value = field.value;
          return ttsBlank(value) ? [ttsSay('No answer yet.')] : ttsTypedSegments(value, field);
        }, field, field);
        ttsStopWhenTyping(field);
        return bar;
      }

      function ttsStopWhenTyping(field) {
        var prior = field.oninput;
        field.oninput = function (event) {
          if (ttsActive && ttsActive.target.el === field) ttsStop();
          if (typeof prior === 'function') return prior.call(field, event);
        };
      }

      // Speech-to-text slice 3 (docs/speech-tools-design.md, D-2 = B, D-3).
      // "Speak my answer" under each short text, essay and E12 outline — only
      // when the host says the pre-flight it ran BEFORE lockdown came back
      // ready (STT_STATE, from `SpeechToTextAvailability`): microphone and
      // recognition already allowed, the transcriber's assets on this Mac.
      // 'unavailable' draws no control and one notice; 'off' (not granted, or
      // a page without the constant) draws nothing at all. Tables are not in
      // v1.
      //
      // The host owns the microphone and the recognizer and decides the
      // spacing of each phrase (`DictationTranscript`, Core); the page sends
      // where the caret is, shows the volatile "Hearing: …" line, and puts each
      // final phrase into the field at the caret — then runs the field's own
      // `oninput`, so the preview, the word count and the autosave behave
      // exactly as if the phrase had been typed. One field listens at a time,
      // and never while read-aloud is speaking.
      var STT = typeof STT_STATE === 'string' ? STT_STATE : 'off';
      var STT_SEQ = 0;
      // { id, ctl, at, end } while a field listens — `at` / `end` are the
      // insertion point, kept here rather than read back from the caret, so the
      // host's spacing (decided against the text it was told was before it)
      // stays true.
      var sttActive = null;
      // The last field to stop, still taking the phrases the recognizer
      // finalizes after Stop until the host says `stopped`.
      var sttFinishing = null;
      // Set while the page itself runs a field's oninput after an insertion,
      // so that insertion is not mistaken for the student typing.
      var sttInserting = false;

      function sttPost(body) {
        try {
          window.webkit.messageHandlers.stt.postMessage(body);
          return true;
        } catch (e) {
          console.log('stt post failed: ' + (e && e.message));
          return false;
        }
      }

      function sttPaint(ctl) {
        var on = !!(sttActive && sttActive.ctl === ctl);
        ctl.button.textContent = on ? 'Stop listening' : 'Speak my answer';
        ctl.button.setAttribute('aria-pressed', on ? 'true' : 'false');
        ttsClass(ctl.button, 'listening', on);
        ttsClass(ctl.field, 'stt-listening', on);
        if (!on) ctl.hearing.textContent = '';
        if (on) ctl.hearing.removeAttribute('hidden');
        else ctl.hearing.setAttribute('hidden', '');
      }

      // Stops listening, page side and host side. The phrase the recognizer
      // is still finalizing may arrive after this and is still inserted
      // (sttFinishing). Called on a page turn, Finish, read-aloud starting,
      // typing in the field, and the button; the host also stops on its own
      // on every session end. Saves the field: an inserted phrase is not a
      // keystroke, so no `change` will follow it on blur.
      function sttStop() {
        if (!sttActive) return;
        var active = sttActive;
        sttActive = null;
        sttFinishing = active;
        sttPost({ action: 'stop' });
        sttPaint(active.ctl);
        flushAllText();
      }

      function sttStart(ctl) {
        sttStop();
        ttsStop();
        var field = ctl.field;
        // RT slice 3: the formatted box has no value or selection offsets;
        // each phrase goes in at its caret (`__richInsert`). Slice 4
        // (docs/rich-text-essay-design.md): the spacing context is read at
        // that caret (`__richContext` → richCaretContext) — the text before
        // it and the character after — so a phrase dictated mid-paragraph is
        // spaced for where it lands, not for the end of the answer.
        if (typeof field.__richInsert === 'function') {
          var context = field.__richContext();
          STT_SEQ += 1;
          var richId = 'stt-' + STT_SEQ;
          if (!sttPost({
            action: 'listen', id: richId,
            before: context.before,
            after: context.after,
            single_line: false
          })) return;
          sttActive = { id: richId, ctl: ctl, at: 0, end: 0 };
          sttFinishing = null;
          sttPaint(ctl);
          return;
        }
        var value = String(field.value === undefined || field.value === null ? '' : field.value);
        var at = typeof field.selectionStart === 'number' ? field.selectionStart : value.length;
        var end = typeof field.selectionEnd === 'number' ? field.selectionEnd : at;
        if (at > end) { var swap = at; at = end; end = swap; }
        STT_SEQ += 1;
        var id = 'stt-' + STT_SEQ;
        var sent = sttPost({
          action: 'listen', id: id,
          before: value.slice(Math.max(0, at - 16), at),
          after: value.slice(end, end + 1),
          single_line: String(field.tagName || '').toLowerCase() === 'input'
        });
        if (!sent) return;
        sttActive = { id: id, ctl: ctl, at: at, end: end };
        sttFinishing = null;
        sttPaint(ctl);
      }

      function sttFor(id) {
        if (sttActive && sttActive.id === id) return sttActive;
        if (sttFinishing && sttFinishing.id === id) return sttFinishing;
        return null;
      }

      // One final phrase into the field: the selection the student had (the
      // first time) or the end of the last phrase, replaced by `text` exactly
      // as the host spaced it; then the field's own input path.
      function sttInsert(state, text) {
        var field = state.ctl.field;
        if (typeof field.__richInsert === 'function') {
          field.__richInsert(text);
          return;
        }
        var value = String(field.value === undefined || field.value === null ? '' : field.value);
        var at = Math.min(state.at, value.length);
        var end = Math.min(Math.max(state.end, at), value.length);
        field.value = value.slice(0, at) + text + value.slice(end);
        state.at = at + text.length;
        state.end = state.at;
        if (typeof field.setSelectionRange === 'function') field.setSelectionRange(state.at, state.at);
        sttInserting = true;
        try {
          if (typeof field.oninput === 'function') field.oninput({ type: 'input' });
        } finally {
          sttInserting = false;
        }
      }

      window.__secureTestDictation = {
        started: function () {},
        hearing: function (id, text) {
          if (!sttActive || sttActive.id !== id) return;
          sttActive.ctl.hearing.textContent = text ? 'Hearing: ' + text : '';
        },
        insert: function (id, text) {
          var state = sttFor(id);
          if (state && typeof text === 'string' && text) sttInsert(state, text);
        },
        // The host stopped (Stop, 60 s, silence, an error) and has delivered
        // every final phrase.
        stopped: function (id) {
          if (sttActive && sttActive.id === id) {
            var active = sttActive;
            sttActive = null;
            sttPaint(active.ctl);
          }
          if (sttFinishing && sttFinishing.id === id) sttFinishing = null;
          flushAllText();
        }
      };

      // The control for one field: the toggle and its "Hearing: …" line.
      function sttControl(field) {
        var wrap = document.createElement('div');
        wrap.className = 'stt-bar';
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'stt-toggle';
        var hearing = document.createElement('p');
        hearing.className = 'stt-hearing';
        // Rewritten many times a second while a phrase firms up; announcing
        // each rewrite would talk over the student.
        hearing.setAttribute('aria-live', 'off');
        var ctl = { field: field, button: button, hearing: hearing };
        // Slice 2's rule: a pointer press keeps focus (and the caret) in the
        // field — a blur would fire `change` and move the insertion point.
        button.onpointerdown = function (e) {
          if (e && typeof e.preventDefault === 'function') e.preventDefault();
        };
        button.onclick = function () {
          if (sttActive && sttActive.ctl === ctl) sttStop();
          else sttStart(ctl);
        };
        // Typing in the listening field stops listening — the student has
        // taken over. Chained after textAutosave, which still runs.
        var prior = field.oninput;
        field.oninput = function (event) {
          if (!sttInserting && sttActive && sttActive.ctl === ctl) sttStop();
          if (typeof prior === 'function') return prior.call(field, event);
        };
        wrap.appendChild(button);
        wrap.appendChild(hearing);
        sttPaint(ctl);
        return wrap;
      }

      // Puts `node` straight after `field` in the field's parent.
      function afterField(field, node) {
        field.parentNode.insertBefore(node, field.nextSibling);
      }

      // The page-wide speed, three steps. Applies from the next Speak — a rate
      // change cannot reach an utterance already handed to the synthesizer.
      function ttsRateControl() {
        var group = document.createElement('div');
        group.className = 'tts-rate';
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', 'Reading speed');
        var label = document.createElement('span');
        label.className = 'tts-rate-label';
        label.textContent = 'Reading speed:';
        group.appendChild(label);
        var buttons = [];
        var paint = function () {
          buttons.forEach(function (b) {
            b.button.setAttribute('aria-pressed', b.rate === TTS_RATE ? 'true' : 'false');
          });
        };
        [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']].forEach(function (pair) {
          var button = document.createElement('button');
          button.type = 'button';
          button.textContent = pair[1];
          button.onclick = function () { TTS_RATE = pair[0]; paint(); };
          buttons.push({ rate: pair[0], button: button });
          group.appendChild(button);
        });
        paint();
        return group;
      }

      // Host → page. `id` is the utterance id the page sent with `speak`, so a
      // late callback for an utterance already replaced is ignored.
      function ttsCurrent(id) { return ttsActive && ttsActive.id === id ? ttsActive : null; }
      function ttsEnded(id) {
        var active = ttsCurrent(id);
        if (!active) return;
        ttsActive = null;
        ttsClearHighlight();
        ttsMirrorRemove();
        ttsPaint(active.target);
      }
      window.__secureTestSpeech = {
        started: function () {},
        paused: function (id) {
          var active = ttsCurrent(id);
          if (active) { active.paused = true; ttsPaint(active.target); }
        },
        resumed: function (id) {
          var active = ttsCurrent(id);
          if (active) { active.paused = false; ttsPaint(active.target); }
        },
        word: function (id, segment, offset, length) {
          var active = ttsCurrent(id);
          if (!active) return;
          ttsHighlight(active.segments[segment], offset, length);
          ttsRepaint(active.target.el);
          // The same stale-paint fix, on the mirror carrying an answer's word.
          if (ttsMirror) ttsRepaint(ttsMirror.el);
        },
        finished: ttsEnded,
        cancelled: ttsEnded
      };

      function choiceList(item, multi) {
        var wrap = document.createElement('div');
        var inputs = [];
        // Client-fixes batch 1b (#3): enabled only while a choice is
        // checked. Recomputed rather than tracked with a flag, because a
        // later slice (P-1) sets `checked` at build time from a restored
        // answer and this must reflect that too.
        var clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'clear-answer';
        clearBtn.textContent = 'Clear answer';
        function refreshClear() {
          clearBtn.disabled = !inputs.some(function (i) { return i.checked; });
        }
        // Decision 13.1 (2026-09-23): ONE Tab stop per single-choice
        // question, arrows between its choices — the radio-group pattern,
        // done here because WebKit leaves radios out of the Tab order
        // entirely while macOS Keyboard navigation is off (finding HS-1's
        // sitting). The stop is the checked radio, else the first.
        function refreshRadioStop() {
          if (multi) return;
          var stop = 0;
          for (var i = 0; i < inputs.length; i++) {
            if (inputs[i].checked) { stop = i; break; }
          }
          for (var j = 0; j < inputs.length; j++) {
            inputs[j].setAttribute('tabindex', j === stop ? '0' : '-1');
          }
        }
        (item.choices || []).forEach(function (choice) {
          var label = document.createElement('label');
          label.className = 'choice';
          var input = document.createElement('input');
          input.type = multi ? 'checkbox' : 'radio';
          input.name = 'item-' + item.id;
          input.value = choice.id;
          inputs.push(input);
          input.onchange = function () {
            refreshClear();
            refreshRadioStop();
            if (multi) {
              var picked = inputs.filter(function (i) { return i.checked; })
                                 .map(function (i) { return i.value; });
              // The wire schema requires at least one id, and an unanswered
              // item is represented by the ABSENCE of a response rather than an
              // empty one. Clearing every box therefore withdraws the saved
              // response instead of posting an empty one.
              if (picked.length === 0) { withdraw(item.id); return; }
              post(item.id, { type: 'multiple_choice_multi', choice_ids: picked });
            } else {
              post(item.id, { type: 'multiple_choice_single', choice_id: choice.id });
            }
          };
          if (!multi) {
            // Handled here, not left to WebKit's native radio arrows, so the
            // move is one path: check the next choice (wrapping) and run its
            // onchange — the same single post a click makes. Setting
            // `checked` fires no change event, so nothing posts twice.
            input.onkeydown = function (event) {
              if (!event || event.metaKey || event.ctrlKey || event.altKey) return;
              var step = (event.key === 'ArrowDown' || event.key === 'ArrowRight') ? 1
                : (event.key === 'ArrowUp' || event.key === 'ArrowLeft') ? -1 : 0;
              if (step === 0) return;
              if (typeof event.preventDefault === 'function') event.preventDefault();
              var at = inputs.indexOf(input);
              var next = inputs[(at + step + inputs.length) % inputs.length];
              var already = next.checked;
              inputs.forEach(function (i) { i.checked = i === next; });
              next.focus();
              // A one-choice question wraps onto itself: nothing changed.
              if (!already) next.onchange();
            };
          }
          label.appendChild(input);
          // CP-1 (2026-10-28): a choice may hold a picture (`![alt](asset:…)`)
          // — the editor's Image… puts it there and the bundle carries it.
          // No context: the picture is part of the label, so a click on it
          // selects the choice rather than opening the overlay.
          label.appendChild(textWithAssets(choice.text || ''));
          wrap.appendChild(label);
        });
        clearBtn.onclick = function () {
          // A radio cannot be unchecked by clicking it again, so this button
          // is the only way to clear a single-choice item; for multi it is
          // a shortcut for unchecking every box by hand.
          inputs.forEach(function (i) { i.checked = false; });
          refreshClear();
          refreshRadioStop();
          withdraw(item.id);
        };
        // P-1: a saved answer comes back checked. Before refreshClear(), so a
        // restored item starts with an enabled Clear button — the student can
        // withdraw an answer they gave last session without re-picking it.
        var savedChoice = savedFor(item);
        if (savedChoice) {
          var wanted = {};
          if (multi) {
            (savedChoice.choice_ids || []).forEach(function (id) { wanted[id] = true; });
          } else if (typeof savedChoice.choice_id === 'string') {
            wanted[savedChoice.choice_id] = true;
          }
          inputs.forEach(function (i) {
            if (Object.prototype.hasOwnProperty.call(wanted, i.value)) i.checked = true;
          });
        }
        refreshClear();
        refreshRadioStop();
        wrap.appendChild(clearBtn);
        return wrap;
      }

      // E7(b) (2026-09-02): a short-text answer previews as rendered math under
      // the field, so a student sees the subscript they meant (H_2O, x^2,
      // 10^{-4}, or pasted `$…$`). Batch 0b slice 2 (James, 2026-09-03): EVERY
      // non-empty answer previews, not only one carrying `_ ^ $ \` — a plain
      // word shows upright as it will be read, and a space survives as `\ `
      // (math mode would swallow it). The response is the raw typed text —
      // the design tool's scorer folds formula markup on both sides
      // (lib/scoring/auto.ts). The preview is `\mathrm{…}` of the typed text
      // with TeX specials escaped; when the KaTeX library is absent (the test
      // harness, a stripped build) the preview stays empty and only the
      // data-tex attribute records what would render.
      function formulaTex(text) {
        var inner = String(text).replace(/\$/g, '').replace(/([%#&~])/g, '\\$1').trim().replace(/\s+/g, '\\ ');
        return inner ? '\\mathrm{' + inner + '}' : '';
      }
      // Fix slice S-4 (2026-09-08 sitting): a student halfway through typing `\frac{`
      // has not made a mistake, and KaTeX's own error markup — red source text with a
      // parse message — reads as one. So the render is asked to THROW
      // (throwOnError: true) and the failure is caught here: the last good render stays
      // on screen, and a plain note in --ink-soft says the input is not readable as math
      // yet. `data-last-good` carries the last tex that parsed, so the note can be added
      // without losing the picture the student already had. aria-live stays polite, so
      // the note is announced without interrupting.
      function katexOptions(throwOnError) {
        return {
          throwOnError: throwOnError,
          strict: 'ignore',
          trust: false,
          macros: (typeof KATEX_MACROS === 'object' && KATEX_MACROS) ? KATEX_MACROS : {}
        };
      }
      function formulaPreviewNote(preview) {
        var note = document.createElement('span');
        note.className = 'formula-preview-note';
        note.textContent = "Can't read that as math yet — keep typing.";
        preview.appendChild(note);
      }
      function renderFormulaPreview(preview, text) {
        var tex = formulaTex(text);
        if (!tex) {
          preview.textContent = '';
          preview.removeAttribute('data-tex');
          preview.removeAttribute('data-last-good');
          return;
        }
        preview.setAttribute('data-tex', tex);
        if (typeof katex === 'object' && katex && typeof katex.render === 'function') {
          try {
            katex.render(tex, preview, katexOptions(true));
            stripTexAnnotations(preview);
            preview.setAttribute('data-last-good', tex);
          } catch (e) {
            var lastGood = preview.getAttribute('data-last-good');
            preview.textContent = '';
            if (lastGood) {
              // Repainting the last good tex rather than keeping the node untouched,
              // because katex.render may have emptied it before it threw.
              try {
                katex.render(lastGood, preview, katexOptions(false));
                stripTexAnnotations(preview);
              } catch (e2) {
                preview.textContent = '';
              }
            }
            formulaPreviewNote(preview);
          }
        }
      }

      // Roadmap 4b slice 1b (2026-09-08, docs/math-entry-design.md): the math
      // keypad. D-1.1: a key inserts the UNICODE character wherever one exists
      // (× ÷ ± ≤ ≥ ≠ ° and the Greek letters) and LaTeX only for the four
      // structures that have no single character (\frac, ^{}, _{}, \sqrt{}) —
      // so the field reads as math to a human, the results page and the CSV
      // read as math to a teacher, and the response contract is unchanged raw
      // text. D-2.3: these 22 keys, in these three rows; no digit pad (D-2.4)
      // and none of the optional keys (D-2.5).
      // `key` is a stable name on `data-key` so a test (and a hand-run) can name
      // a button without depending on its glyph; `label` is the aria-label, the
      // words VoiceOver says; `tex` is the KaTeX-rendered face of a structure
      // key (the key shows the shape it makes) and `text` its fallback when the
      // library is absent — the harness, or a stripped build.
      var MATH_KEY_ROWS = [
        [
          { key: 'fraction', label: 'Fraction', tex: '\\frac{a}{b}', text: 'a/b', before: '\\frac{', after: '}{}', wrappedBack: 1 },
          { key: 'exponent', label: 'Exponent', tex: 'x^{2}', text: 'x²', before: '^{', after: '}' },
          { key: 'subscript', label: 'Subscript', tex: 'x_{2}', text: 'x₂', before: '_{', after: '}' },
          { key: 'sqrt', label: 'Square root', tex: '\\sqrt{a}', text: '√a', before: '\\sqrt{', after: '}' },
          { key: 'open-paren', label: 'Open parenthesis', text: '(', before: '(' },
          { key: 'close-paren', label: 'Close parenthesis', text: ')', before: ')' }
        ],
        [
          { key: 'times', label: 'Times', text: '×', before: '×' },
          { key: 'divide', label: 'Divided by', text: '÷', before: '÷' },
          { key: 'pm', label: 'Plus or minus', text: '±', before: '±' },
          { key: 'le', label: 'Less than or equal to', text: '≤', before: '≤' },
          { key: 'ge', label: 'Greater than or equal to', text: '≥', before: '≥' },
          { key: 'ne', label: 'Not equal to', text: '≠', before: '≠' },
          { key: 'degree', label: 'Degrees', text: '°', before: '°' }
        ],
        [
          { key: 'pi', label: 'Pi', text: 'π', before: 'π' },
          { key: 'theta', label: 'Theta', text: 'θ', before: 'θ' },
          { key: 'alpha', label: 'Alpha', text: 'α', before: 'α' },
          { key: 'beta', label: 'Beta', text: 'β', before: 'β' },
          { key: 'delta', label: 'Delta', text: 'Δ', before: 'Δ' },
          { key: 'lambda', label: 'Lambda', text: 'λ', before: 'λ' },
          { key: 'mu', label: 'Mu', text: 'μ', before: 'μ' },
          { key: 'sigma', label: 'Sigma', text: 'Σ', before: 'Σ' },
          { key: 'omega', label: 'Omega', text: 'Ω', before: 'Ω' }
        ]
      ];

      // Row DC finding FF-2 (James, 2026-10-24): on a test whose calculator is
      // four-function the full pad offered roots, Greek and exponents the
      // question has no use for. There the pad is one row of six keys and
      // starts closed.
      var FOUR_FUNCTION_KEY_ROWS = [
        [
          MATH_KEY_ROWS[0][0],
          { key: 'percent', label: 'Percent', text: '%', before: '%' },
          { key: 'minus', label: 'Minus', text: '−', before: '−' },
          MATH_KEY_ROWS[1][0],
          MATH_KEY_ROWS[1][1],
          { key: 'decimal', label: 'Decimal point', text: '.', before: '.' }
        ]
      ];
      function fourFunctionTest() {
        return !!(BUNDLE && BUNDLE.calculator && BUNDLE.calculator.mode === 'four_function');
      }

      // D-1.4: the caret contract. With nothing selected the insertion is the
      // empty structure and the caret lands in its FIRST slot, so the preview
      // shows an empty fraction bar the moment the key is pressed and fills in
      // as the student types. With a selection, the selection becomes the first
      // slot and the caret lands where the student writes next — inside the
      // denominator for a fraction (`wrappedBack` 1, one character back from
      // the end), after the closing brace for ^ / _ / root, and after the
      // character for a symbol key.
      function insertMath(input, before, after, wrappedBack) {
        after = after || '';
        var value = (input.value === null || input.value === undefined) ? '' : String(input.value);
        var start = typeof input.selectionStart === 'number' ? input.selectionStart : value.length;
        var end = typeof input.selectionEnd === 'number' ? input.selectionEnd : start;
        if (start > end) { var swap = start; start = end; end = swap; }
        if (start < 0) start = 0;
        if (end > value.length) end = value.length;
        var selected = value.slice(start, end);
        var text = before + selected + after;
        var caret = selected
          ? start + text.length - (wrappedBack || 0)
          : start + before.length;
        // setRangeText is standard WebKit; the splice is the fallback for a
        // host without it. The host's Edit menu has no Undo (AppDelegate, by
        // design, finding ME-2); since RT slice 3 (D-6) the field's own page
        // undo takes the insertion back (the key records it as one step).
        if (typeof input.setRangeText === 'function') {
          input.setRangeText(text, start, end, 'end');
        } else {
          input.value = value.slice(0, start) + text + value.slice(end);
        }
        if (typeof input.setSelectionRange === 'function') {
          input.setSelectionRange(caret, caret);
        }
      }

      // The keypad for one short-text field. Per item, not per page: an
      // insertion has exactly one target input, and an inline item set puts
      // several short-text fields on one page.
      function mathKeypad(item, input, preview) {
        var padId = 'math-keys-' + item.id;
        var toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'math-keys-toggle';
        toggle.textContent = 'Math keys';
        toggle.setAttribute('aria-controls', padId);

        var pad = document.createElement('div');
        pad.className = 'math-keys';
        pad.setAttribute('id', padId);
        pad.setAttribute('role', 'toolbar');
        pad.setAttribute('aria-label', 'Math keys');

        // D-2.2: every short-text field gets the toggle — the client cannot tell
        // a history answer from a chemistry one — but it OPENS by default only
        // where the stem carries `$`, the page's one existing signal that a
        // question is math-shaped (the same signal the hint uses). State is per
        // item, in this closure, and is not persisted: a paging turn rebuilds
        // the page and re-opening is one click.
        var limited = fourFunctionTest();
        var keyRows = limited ? FOUR_FUNCTION_KEY_ROWS : MATH_KEY_ROWS;
        var open = !limited && /\$/.test(item.stem || '');
        function applyOpen() {
          toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
          if (open) pad.removeAttribute('hidden');
          else pad.setAttribute('hidden', '');
        }
        toggle.onclick = function () {
          open = !open;
          applyOpen();
        };

        var keyButtons = [];
        var rovingIndex = 0;
        // D-3.1, the WAI-ARIA toolbar pattern: ONE Tab stop for the whole pad.
        // Twenty-two Tab stops between the field and the next question would be
        // a real cost for a keyboard-only student.
        function setRoving(index) {
          rovingIndex = index;
          for (var i = 0; i < keyButtons.length; i++) {
            keyButtons[i].setAttribute('tabindex', i === index ? '0' : '-1');
          }
        }

        function keyButton(spec) {
          var button = document.createElement('button');
          button.type = 'button';
          button.setAttribute('data-key', spec.key);
          // No aria-pressed: these are momentary, not toggles — the drawing
          // toolbar's pressed model does not apply.
          button.setAttribute('aria-label', spec.label);
          var glyph = document.createElement('span');
          glyph.setAttribute('aria-hidden', 'true');
          var rendered = false;
          if (spec.tex && typeof katex === 'object' && katex && typeof katex.render === 'function') {
            try {
              var options = katexOptions(false);
              options.displayMode = false;
              katex.render(spec.tex, glyph, options);
              rendered = true;
            } catch (e) {
              rendered = false;
            }
          }
          if (!rendered) glyph.textContent = spec.text;
          button.appendChild(glyph);
          // D-3.1: a pointer click must never take focus off the field, or the
          // student's caret and selection are gone before the insertion runs.
          button.onpointerdown = function (e) {
            if (e && typeof e.preventDefault === 'function') e.preventDefault();
          };
          button.onclick = function (event) {
            // RT slice 3 (D-6): what was typed before the key is its own undo
            // step, and the insertion is one step after it.
            if (input.__undo) input.__undo.close();
            insertMath(input, spec.before, spec.after, spec.wrappedBack);
            if (input.__undo) input.__undo.record(true);
            renderFormulaPreview(preview, input.value);
            // D-3.2, the `change` trap: a programmatic value change fires
            // neither `input` nor `change`, so without this post a student who
            // typed, pressed a key by keyboard (focus leaves the field ->
            // `change` posts the OLD value) and pressed Next would hand in the
            // pre-keypad text.
            post(item.id, { type: 'short_text', text: input.value });
            if (typeof input.__notePosted === 'function') input.__notePosted();
            // Refocus only after a POINTER activation. A student who Tabbed to
            // the pad and pressed Space wants to press the next key, not be
            // yanked back to the field; they return with Shift-Tab.
            if (event && event.detail > 0 && typeof input.focus === 'function') {
              input.focus();
            }
          };
          return button;
        }

        for (var r = 0; r < keyRows.length; r++) {
          var row = document.createElement('div');
          row.className = 'math-keys-row';
          for (var k = 0; k < keyRows[r].length; k++) {
            var button = keyButton(keyRows[r][k]);
            keyButtons.push(button);
            row.appendChild(button);
          }
          pad.appendChild(row);
        }
        setRoving(0);

        // Left / Right move between keys and wrap; Home / End go to the ends.
        // Read on the pad, so it covers every key without 22 handlers.
        pad.onkeydown = function (event) {
          if (!event || !keyButtons.length) return;
          var next = -1;
          if (event.key === 'ArrowRight') next = (rovingIndex + 1) % keyButtons.length;
          else if (event.key === 'ArrowLeft') next = (rovingIndex + keyButtons.length - 1) % keyButtons.length;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = keyButtons.length - 1;
          else return;
          if (typeof event.preventDefault === 'function') event.preventDefault();
          setRoving(next);
          if (typeof keyButtons[next].focus === 'function') keyButtons[next].focus();
        };

        applyOpen();
        return { toggle: toggle, pad: pad };
      }

      function shortTextField(item) {
        var wrap = document.createElement('div');
        wrap.className = 'short-text-wrap';
        var input = document.createElement('input');
        input.type = 'text';
        input.className = 'short-text';
        input.autocomplete = 'off';
        input.autocapitalize = 'off';
        // AAC-2b follow-up 3.3 (James, 2026-08-28): the spell-check grant
        // covers every field the student writes prose into, not just the
        // essay — same per-student gate as essayField below.
        input.spellcheck = !!ACCOMMODATIONS.spell_check;
        function sendShortText() {
          post(item.id, { type: 'short_text', text: input.value });
        }
        input.onchange = sendShortText;
        // CBA page flow: what a source tab showing this answer reads.
        ANSWER_READERS[item.id] = function () { return input.value; };
        wrap.appendChild(input);
        // The hint only where the question itself carries math or a formula.
        if (/\$/.test(item.stem || '')) {
          var hint = document.createElement('p');
          hint.className = 'formula-hint';
          // Roadmap 4b slice 1b (D-4.2): the hint now names the keypad first —
          // typing the notation is the fallback, not the instruction.
          hint.textContent = 'Use the math keys below, or type _ for a subscript and ^ for an exponent. Your answer shows below as it will be read.';
          wrap.appendChild(hint);
        }
        var preview = document.createElement('div');
        preview.className = 'formula-preview';
        preview.setAttribute('aria-live', 'polite');
        wrap.appendChild(preview);
        input.oninput = function () { renderFormulaPreview(preview, input.value); };
        // Roadmap 4b slice 1b (D-2.1): field -> preview -> toggle -> pad, so the
        // rendered answer stays directly under the text it renders and the pad
        // is below both.
        var keypad = mathKeypad(item, input, preview);
        wrap.appendChild(keypad.toggle);
        wrap.appendChild(keypad.pad);
        // P-1: the typed text comes back, and its formula preview with it —
        // otherwise a restored `H_2O` would show without the subscript the
        // student was shown when they typed it.
        var savedShort = savedFor(item);
        if (savedShort && typeof savedShort.text === 'string') {
          input.value = savedShort.text;
          renderFormulaPreview(preview, input.value);
        }
        // After the restore, so the saved text is the baseline (D-3).
        textAutosave(input, sendShortText);
        // STT slice 3 then TTS slice 2, each straight after the field — so
        // the order is field, Read my answer, Speak my answer, then the hint
        // and preview.
        if (STT === 'ready') afterField(input, sttControl(input));
        // TTS slice 2: under the field, above its hint and preview.
        if (TTS.responses === true) wrap.insertBefore(ttsAnswerBar(input), input.nextSibling);
        return wrap;
      }

      // The design-tool preview is no-script (ADR 0009) and cannot demonstrate
      // a live word cap, so this is the first place max_word_count means
      // anything. Counting matches the obvious reading — whitespace-separated
      // tokens — rather than anything cleverer, because a student comparing the
      // counter to their own count must not be surprised by it.
      function countWords(text) {
        var trimmed = (text || '').trim();
        if (trimmed.length === 0) return 0;
        return trimmed.split(/\s+/).length;
      }

      // U-22 (beta teachers, 2026-10-13): a maximum always shows its count
      // ("n / max words"); without one, the teacher's show_word_count shows
      // a plain running count ("n words") that is never "over".
      function hasWordCount(item) {
        return typeof item.max_word_count === 'number' || item.show_word_count === true;
      }
      function wordCountText(n, item) {
        if (typeof item.max_word_count === 'number') return n + ' / ' + item.max_word_count + ' words';
        return n + (n === 1 ? ' word' : ' words');
      }
      function wordCountClass(n, item) {
        return typeof item.max_word_count === 'number' && n > item.max_word_count
          ? 'word-count over' : 'word-count';
      }

      // WC-2 (2026-10-14): the count as a description (aria-describedby) was
      // never heard in a real session, and the plain essay's textarea had no
      // name at all. WC-3 (James, 2026-10-14, option b): the count in the
      // box's NAME was heard, but read in the intro every time the student
      // arrived. So both essay boxes are named just "Your answer", and the
      // count is heard on request — moving on from the box reaches it, worded
      // for listening ("12 of 50 words, over the limit", since red alone is
      // no cue, WCAG 1.4.1) in a hidden span after the visible
      // "12 / 50 words", which VoiceOver skips (no "slash").
      // Crossing the maximum is still announced once each way, never word by
      // word, so going over is never silent.
      function wordCountSpoken(n, item) {
        if (typeof item.max_word_count === 'number') {
          var s = n + ' of ' + item.max_word_count + ' words';
          return n > item.max_word_count ? s + ', over the limit' : s;
        }
        return n + (n === 1 ? ' word' : ' words');
      }
      function hiddenText(id) {
        var span = document.createElement('span');
        span.className = 'sr-only';
        span.id = id;
        span.setAttribute('id', id);
        return span;
      }
      // Names `field` and returns { nodes, update }: the caller appends
      // `nodes` to the field's wrap and calls update(n) from its refresh.
      // `counter` is the visible count, or null when the essay shows none.
      function essayFieldA11y(field, counter, item) {
        var label = hiddenText('essay-label-' + item.id);
        label.textContent = 'Your answer';
        // Read only as the box's name, never on its own when VoiceOver moves
        // past it (the same pattern as the dropdown blanks' label).
        label.setAttribute('aria-hidden', 'true');
        var nodes = [label];
        field.removeAttribute('aria-label');
        field.removeAttribute('aria-describedby');
        if (!counter) {
          field.setAttribute('aria-labelledby', label.id);
          return { nodes: nodes, update: function () {} };
        }
        field.setAttribute('aria-labelledby', label.id);
        // WC-5 (2026-10-23): the counter carries both forms itself, the
        // visible "12 / 50 words" hidden from VoiceOver (no "slash") and the
        // spoken form laid over it in the same box (transparent text), so
        // VO-moving on from the box reaches the count and VoiceOver's cursor
        // outlines the visible counter, not a 1 px twin beside it.
        var countBox = document.createElement('span');
        countBox.className = 'word-count-box';
        var visible = document.createElement('span');
        visible.className = 'word-count-visible';
        visible.setAttribute('aria-hidden', 'true');
        var spoken = document.createElement('span');
        spoken.className = 'word-count-spoken';
        spoken.id = 'essay-count-spoken-' + item.id;
        countBox.appendChild(visible);
        countBox.appendChild(spoken);
        counter.textContent = '';
        counter.appendChild(countBox);
        var live = hiddenText('essay-count-live-' + item.id);
        live.setAttribute('aria-live', 'assertive');
        nodes.unshift(live);
        var max = item.max_word_count;
        var wasOver = null;
        var announced = null;
        var pending = null;
        var clearing = null;
        // WC-4 (2026-10-23): a polite crossing was never heard while typing
        // (VoiceOver's typing echo talks over it). So it is assertive, and it
        // waits until typing pauses for a second; a crossing undone within
        // that second says nothing. The text is emptied again after a few
        // seconds, so VO-moving past it later never hears a stale message.
        function announce() {
          pending = null;
          if (wasOver === announced) return;
          announced = wasOver;
          if (clearing) clearTimeout(clearing);
          live.textContent = wasOver ? 'Over the ' + max + '-word limit' : 'Back within the limit';
          clearing = setTimeout(function () { clearing = null; live.textContent = ''; }, 5000);
        }
        return {
          nodes: nodes,
          // Sets the visible count, its spoken form and the over class.
          update: function (n) {
            visible.textContent = wordCountText(n, item);
            spoken.textContent = wordCountSpoken(n, item);
            counter.className = wordCountClass(n, item);
            if (typeof max !== 'number') return;
            var over = n > max;
            // The first call (building, or a restored answer) sets the state
            // without announcing it: only a crossing while typing is news.
            if (wasOver === null) announced = over;
            wasOver = over;
            if (pending) clearTimeout(pending);
            pending = wasOver !== announced ? setTimeout(announce, 1000) : null;
          }
        };
      }

      // Rubric matrix (2026-12-06): a rubric is a table — criteria down the
      // side, levels across the top, the highest level on the right. This is
      // a port of design-tool/lib/rubric/matrix.ts (the teacher's preview
      // draws the same grid); keep the two in step:
      //   - each criterion's levels sorted by points, lowest first, ties in
      //     authored order (sort with the index as tie-break: stable on every
      //     engine);
      //   - a criterion with fewer levels is padded on the LEFT, so every top
      //     level lines up in the last column;
      //   - a column whose labels all agree (trimmed) takes that label as its
      //     header; otherwise the header is blank and each cell names itself;
      //   - single_point is Concerns | Target | Advanced, the level in Target.
      function rubricMatrix(rubric) {
        var criteria = rubric.criteria || [];
        if (rubric.style === 'single_point') {
          return {
            headers: ['Concerns', 'Target', 'Advanced'],
            rows: criteria.map(function (c) {
              var target = (c.levels || [])[0] || null;
              return { name: c.name || '', cells: [null, target, null] };
            })
          };
        }
        var sorted = criteria.map(function (c) {
          return (c.levels || [])
            .map(function (level, i) { return { level: level, i: i }; })
            .sort(function (a, b) { return (a.level.points - b.level.points) || (a.i - b.i); })
            .map(function (e) { return e.level; });
        });
        var width = 0;
        sorted.forEach(function (levels) { if (levels.length > width) width = levels.length; });
        var rows = criteria.map(function (c, i) {
          var cells = [];
          for (var k = sorted[i].length; k < width; k++) cells.push(null);
          return { name: c.name || '', cells: cells.concat(sorted[i]) };
        });
        var headers = [];
        for (var col = 0; col < width; col++) {
          var first = null;
          var shared = true;
          rows.forEach(function (row) {
            var cell = row.cells[col];
            if (!cell) return;
            var label = String(cell.label || '').trim();
            if (first === null) first = label;
            else if (label !== first) shared = false;
          });
          headers.push(shared && first !== null ? first : null);
        }
        return { headers: headers, rows: rows };
      }

      function rubricNode(rubric) {
        var box = document.createElement('div');
        box.className = 'rubric';
        var heading = document.createElement('h2');
        heading.textContent = 'How this will be scored';
        box.appendChild(heading);
        var matrix = rubricMatrix(rubric);
        var scroll = document.createElement('div');
        scroll.className = 'rubric-scroll';
        var table = document.createElement('table');
        table.className = 'rubric-matrix';
        var thead = document.createElement('thead');
        var headRow = document.createElement('tr');
        var corner = document.createElement('th');
        corner.setAttribute('scope', 'col');
        corner.textContent = 'Criterion';
        headRow.appendChild(corner);
        matrix.headers.forEach(function (header) {
          var th = document.createElement('th');
          th.setAttribute('scope', 'col');
          th.textContent = header === null ? '' : header;
          headRow.appendChild(th);
        });
        thead.appendChild(headRow);
        table.appendChild(thead);
        var tbody = document.createElement('tbody');
        matrix.rows.forEach(function (row) {
          var tr = document.createElement('tr');
          var name = document.createElement('th');
          name.setAttribute('scope', 'row');
          name.className = 'rubric-criterion-name';
          name.textContent = row.name;
          tr.appendChild(name);
          row.cells.forEach(function (level, col) {
            var td = document.createElement('td');
            if (!level) {
              td.className = 'rubric-empty';
              tr.appendChild(td);
              return;
            }
            td.className = 'rubric-level';
            if (matrix.headers[col] === null) {
              var label = document.createElement('span');
              label.className = 'rubric-level-label';
              label.textContent = (level.label || '') + ' ';
              td.appendChild(label);
            }
            var points = document.createElement('span');
            points.className = 'rubric-level-points';
            points.textContent = '(' + level.points + (level.points === 1 ? ' pt)' : ' pts)');
            td.appendChild(points);
            if (level.descriptor) {
              var desc = document.createElement('div');
              desc.className = 'rubric-level-descriptor';
              desc.textContent = level.descriptor;
              td.appendChild(desc);
            }
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        scroll.appendChild(table);
        box.appendChild(scroll);
        return box;
      }

      // RT slice 3 (docs/rich-text-essay-design.md): the formatted essay —
      // only where the teacher ticked "Let students format their answer"
      // (D-1). A `contenteditable` box under a toolbar: Bold, Italic,
      // Underline, Bulleted list, Numbered list (D-9, one level), Indent first
      // line (D-4, a toggle on the paragraph or paragraphs under the
      // selection), Undo, Redo (D-6). Shortcuts Cmd-B / Cmd-I / Cmd-U,
      // Shift-Cmd-8 / Shift-Cmd-7, Cmd-] / Cmd-[, Cmd-Z / Shift-Cmd-Z. Tab is
      // never taken (D-5): it moves focus, as everywhere else on the page.
      //
      // Bold / italic / underline / lists are WebKit's own editing commands
      // (`execCommand`); the indent is the page's (one attribute on a <p>).
      // The box is READ through the server's own rules (richBlocksFromDom, a
      // port of the sanitiser) on every change, so what is posted is the
      // canonical subset and `text` is derived exactly as the server derives
      // it (D-7); the server re-cleans and re-derives anyway (slice 1). The
      // box is WRITTEN only from canonical blocks, built as DOM — a restore,
      // an undo / redo, and the one-level list repair — never from markup.
      var RICH_TOOLS = [
        { key: 'bold', label: 'Bold', text: 'B', shortcut: 'Meta+B', toggle: true },
        { key: 'italic', label: 'Italic', text: 'I', shortcut: 'Meta+I', toggle: true },
        { key: 'underline', label: 'Underline', text: 'U', shortcut: 'Meta+U', toggle: true },
        { key: 'ul', label: 'Bulleted list', text: '\u2022 List', shortcut: 'Meta+Shift+8', toggle: true },
        { key: 'ol', label: 'Numbered list', text: '1. List', shortcut: 'Meta+Shift+7', toggle: true },
        { key: 'indent', label: 'Indent first line', text: 'Indent', shortcut: 'Meta+]', toggle: true },
        { key: 'undo', label: 'Undo', text: 'Undo', shortcut: 'Meta+Z', gap: true },
        { key: 'redo', label: 'Redo', text: 'Redo', shortcut: 'Meta+Shift+Z' }
      ];

      function richExec(name, value) {
        if (typeof document.execCommand !== 'function') return false;
        try {
          return document.execCommand(name, false, value === undefined ? null : value);
        } catch (e) {
          return false;
        }
      }

      function richEssayField(item) {
        var wrap = document.createElement('div');
        wrap.className = 'essay-rich-wrap';
        var toolbar = document.createElement('div');
        toolbar.className = 'essay-toolbar';
        toolbar.setAttribute('role', 'toolbar');
        toolbar.setAttribute('aria-label', 'Formatting');
        var box = document.createElement('div');
        box.className = 'essay essay-rich';
        box.setAttribute('contenteditable', 'true');
        box.setAttribute('role', 'textbox');
        box.setAttribute('aria-multiline', 'true');
        // Named "Your answer" (+ its word count) by essayFieldA11y below (WC-2).
        // RT slice 4: the strip names the box it formats.
        box.id = 'essay-box-' + item.id;
        toolbar.setAttribute('aria-controls', box.id);
        if (item.placeholder) {
          box.setAttribute('data-placeholder', item.placeholder);
          box.setAttribute('aria-placeholder', item.placeholder);
        }
        box.setAttribute('autocapitalize', 'off');
        box.setAttribute('autocorrect', 'off');
        // The same per-student spell-check gate as the textarea (slice 62):
        // on a contenteditable it is the ATTRIBUTE WebKit reads.
        box.spellcheck = !!ACCOMMODATIONS.spell_check;
        box.setAttribute('spellcheck', ACCOMMODATIONS.spell_check ? 'true' : 'false');
        // WebKit's editing defaults for the page: Enter makes a <p> (the
        // server's paragraph is one line of text, D-7), and B / I / U make
        // b / i / u elements rather than styled spans.
        richExec('defaultParagraphSeparator', 'p');
        richExec('styleWithCSS', false);

        // P-1: the saved answer comes back formatted when it carries html; a
        // plain one (saved before the teacher turned formatting on, or by an
        // older client) fills one paragraph per line.
        var savedEssay = savedFor(item);
        if (savedEssay && typeof savedEssay.html === 'string' && savedEssay.html) {
          richBuildDom(richBlocksFromHtml(savedEssay.html), box);
        } else if (savedEssay && typeof savedEssay.text === 'string') {
          richBuildDom(richBlocksFromText(savedEssay.text), box);
        } else {
          richBuildDom([], box);
        }

        function blocks() { return richBlocksFromDom(box); }
        function html() { return richSerialize(blocks()); }

        // ---- the selection, where the page has one (the harness has none) ----
        function selectionRange() {
          if (typeof window.getSelection !== 'function') return null;
          var sel = window.getSelection();
          if (!sel || !sel.rangeCount) return null;
          var range = sel.getRangeAt(0);
          if (!range || !box.contains(range.startContainer)) return null;
          return range;
        }
        function caret() {
          var range = selectionRange();
          if (!range) return null;
          var a = richPositionOf(box, range.startContainer, range.startOffset);
          var b = richPositionOf(box, range.endContainer, range.endOffset);
          return (a === null || b === null) ? null : [a, b];
        }
        function setCaret(at) {
          if (!at || typeof window.getSelection !== 'function' || typeof document.createRange !== 'function') return;
          try {
            var start = richPointAt(box, at[0]);
            var end = richPointAt(box, at[1]);
            var range = document.createRange();
            range.setStart(start.node, start.offset);
            range.setEnd(end.node, end.offset);
            var sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
          } catch (e) {}
        }
        // Rebuilds the box from canonical blocks and keeps the caret where it
        // was, by position.
        function rebuild(fromBlocks, at) {
          richBuildDom(fromBlocks, box);
          setCaret(at);
        }

        // ---- word count (D-7: the derived text; list markers never count) ----
        var counter = null;
        if (hasWordCount(item)) {
          counter = document.createElement('p');
          counter.className = 'word-count';
          counter.id = 'essay-count-' + item.id;
        }
        // WC-2 / WC-3: the box is named "Your answer"; the counter speaks the count.
        var a11y = essayFieldA11y(box, counter, item);
        function refresh() {
          var b = blocks();
          var empty = richText(b) === '';
          box.setAttribute('data-empty', empty ? 'true' : 'false');
          if (!counter) return;
          a11y.update(countWords(richText(b, true)));
        }

        function sendEssay() {
          var b = blocks();
          var markup = richSerialize(b);
          // An emptied box posts what an emptied textarea posts — `text: ""`
          // — and no html: there is no formatting to keep.
          if (markup === '') post(item.id, { type: 'essay', text: '' });
          else post(item.id, { type: 'essay', text: richText(b), html: markup });
        }

        box.oninput = function () {
          // D-9 whatever made the nesting (WebKit's own list handling, a
          // key we do not take): the box goes back to one level at once.
          if (hasNestedList()) rebuild(blocks(), caret());
          refresh();
          refreshState();
        };
        box.onchange = sendEssay;
        // A contenteditable fires no `change`; leaving the box is that moment.
        box.onblur = function (event) {
          if (typeof box.onchange === 'function') box.onchange(event);
        };

        // D-6: the box's own history, of canonical html + caret. Built before
        // textAutosave, which records into it on every input.
        box.__undo = undoHistory(function () {
          return { key: html(), sel: caret() };
        }, function (state) {
          rebuild(richBlocksFromHtml(state.key), state.sel);
          if (typeof box.oninput === 'function') box.oninput({ type: 'input', inputType: 'historyUndo' });
          if (typeof box.__flushText === 'function') box.__flushText();
        });
        refresh();
        // After the restore, so the saved answer is the baseline (D-3); the
        // autosave compares canonical html, so a bold-only change saves.
        textAutosave(box, sendEssay, html);

        // ---- the commands ----
        function focusBox() {
          if (!selectionRange() && typeof box.focus === 'function') box.focus();
        }
        // The top-level paragraphs the selection touches (D-4). A loose line
        // straight in the box (WebKit can leave one after select-all-delete)
        // is wrapped in a <p> first so it can carry the attribute — only when
        // `wrap` is asked for (a command), never for the pressed state, which
        // runs on every selection change and must not edit the box.
        function selectedParagraphs(wrap) {
          var range = selectionRange();
          if (!range) return [];
          function top(node) {
            var at = node;
            while (at && at.parentNode !== box) at = at.parentNode;
            return at;
          }
          var first = top(range.startContainer === box
            ? (box.childNodes[range.startOffset] || box.lastChild) : range.startContainer);
          var last = top(range.endContainer === box
            ? (box.childNodes[Math.max(0, range.endOffset - 1)] || box.lastChild) : range.endContainer);
          function isBlock(n) { return !!n && n.nodeType === 1 && /^(p|div|ul|ol)$/.test(richNodeName(n)); }
          if (first && !isBlock(first)) {
            if (!wrap) return [];
            richExec('formatBlock', 'p');
            range = selectionRange();
            if (!range) return [];
            first = top(range.startContainer);
            last = top(range.endContainer);
          }
          var out = [];
          var kids = box.childNodes || [];
          var inside = false;
          for (var i = 0; i < kids.length; i++) {
            if (kids[i] === first) inside = true;
            // RT-4: a paragraph that only wraps a list (WebKit's list inside a
            // paragraph, which keeps the indent it had) is not a paragraph the
            // indent applies to — its list would show the indent and Indent
            // would read as pressed.
            if (inside && kids[i].nodeType === 1 && /^(p|div)$/.test(richNodeName(kids[i])) &&
                !richListWrapper(kids[i])) out.push(kids[i]);
            if (kids[i] === last) break;
          }
          return out;
        }
        function indentState() {
          var paras = selectedParagraphs();
          return paras.length > 0 && paras.every(function (p) {
            return p.getAttribute('data-indent') === 'first';
          });
        }
        // 'on' (Cmd-]), 'off' (Cmd-[) or 'toggle' (the button).
        function setIndent(mode) {
          // RT-S2: a line typed after a list can sit inside WebKit's list
          // wrapper, where the indent cannot see it; normalise first.
          if (hasListWrapper()) rebuild(blocks(), caret());
          var paras = selectedParagraphs(true);
          if (!paras.length) return;
          var on = mode === 'on' ? true : mode === 'off' ? false : !paras.every(function (p) {
            return p.getAttribute('data-indent') === 'first';
          });
          paras.forEach(function (p) {
            if (on) p.setAttribute('data-indent', 'first');
            else p.removeAttribute('data-indent');
          });
        }
        // RT-S2 (2026-10-07 Release smoke): WebKit puts a list started in a
        // paragraph INSIDE that paragraph, and the line typed after leaving
        // the list lands inside the same wrapper (a p holding the ol AND a
        // second p with the new line). selectedParagraphs skips a
        // paragraph that wraps a list (RT-4), so Indent and the pressed state
        // missed that line until a later Enter escaped the wrapper. When an
        // indent command runs and a top-level paragraph wraps a list, the box
        // is rebuilt into canonical sibling blocks (caret kept) first. Only
        // then, never on input: a rebuild right after a list command, while
        // its new item is still empty, mapped the caret back into the
        // paragraph above and the list was lost (seen in the Debug client).
        function hasListWrapper() {
          var kids = box.childNodes || [];
          for (var i = 0; i < kids.length; i++) {
            if (kids[i].nodeType === 1 && richListWrapper(kids[i])) return true;
          }
          return false;
        }
        // D-9, one level: WebKit can nest a list (a list command inside a
        // list item of the other kind, or its own `indent`). A nested list is
        // flattened the way the server flattens it, caret kept.
        function hasNestedList() {
          var nested = false;
          (function walk(node, inList) {
            var kids = node.childNodes || [];
            for (var i = 0; i < kids.length && !nested; i++) {
              var k = kids[i];
              if (k.nodeType !== 1) continue;
              var name = richNodeName(k);
              var isList = name === 'ul' || name === 'ol';
              if (isList && inList) { nested = true; return; }
              walk(k, inList || isList);
            }
          })(box, false);
          return nested;
        }

        function run(key, mode) {
          focusBox();
          box.__undo.close();
          if (key === 'bold' || key === 'italic' || key === 'underline') {
            richExec(key);
          } else if (key === 'ul' || key === 'ol') {
            // The one-level repair runs in oninput below.
            richExec(key === 'ul' ? 'insertUnorderedList' : 'insertOrderedList');
          } else if (key === 'indent') {
            setIndent(mode || 'toggle');
          }
          // A command is one undo step of its own (D-6), and a change like
          // any keystroke: word count, autosave, the pressed states.
          if (typeof box.oninput === 'function') box.oninput({ type: 'input', inputType: 'format' });
          box.__undo.record(true);
          refreshState();
        }

        // ---- the toolbar ----
        var buttons = {};
        var order = [];
        var roving = 0;
        // The WAI-ARIA toolbar pattern the math keypad and the drawing strip
        // use (D-3.1 / 4b-f): ONE Tab stop for the strip, Left / Right / Home
        // / End inside it, so Tab goes from the strip straight to the box.
        function setRoving(index) {
          roving = index;
          order.forEach(function (b, i) { b.setAttribute('tabindex', i === index ? '0' : '-1'); });
        }
        RICH_TOOLS.forEach(function (tool) {
          if (tool.gap) {
            var gap = document.createElement('span');
            gap.className = 'essay-toolbar-gap';
            gap.setAttribute('aria-hidden', 'true');
            toolbar.appendChild(gap);
          }
          var button = document.createElement('button');
          button.type = 'button';
          button.className = 'essay-tool-' + tool.key;
          button.setAttribute('data-tool', tool.key);
          button.setAttribute('aria-label', tool.label);
          button.setAttribute('aria-keyshortcuts', tool.shortcut);
          button.setAttribute('title', tool.label);
          button.textContent = tool.text;
          if (tool.toggle) button.setAttribute('aria-pressed', 'false');
          // The keypad's rule (D-3.1): a pointer press must not take focus out
          // of the box, or the selection the command is for is gone first.
          button.onpointerdown = function (e) {
            if (e && typeof e.preventDefault === 'function') e.preventDefault();
          };
          button.onmousedown = function (e) {
            if (e && typeof e.preventDefault === 'function') e.preventDefault();
          };
          button.onclick = function () {
            if (tool.key === 'undo' || tool.key === 'redo') {
              focusBox();
              if (tool.key === 'undo') box.__undo.undo(); else box.__undo.redo();
              refreshState();
              return;
            }
            run(tool.key);
          };
          buttons[tool.key] = button;
          order.push(button);
          toolbar.appendChild(button);
        });
        setRoving(0);
        toolbar.onkeydown = function (event) {
          if (!event) return;
          var next = -1;
          if (event.key === 'ArrowRight') next = (roving + 1) % order.length;
          else if (event.key === 'ArrowLeft') next = (roving + order.length - 1) % order.length;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = order.length - 1;
          else return;
          if (typeof event.preventDefault === 'function') event.preventDefault();
          setRoving(next);
          if (typeof order[next].focus === 'function') order[next].focus();
        };

        // What the caret is in, for aria-pressed. WebKit answers for B / I /
        // U / lists (including a typing style toggled at a collapsed caret);
        // where it cannot (the harness), the caret's ancestors do.
        function ancestorIs(names) {
          var range = selectionRange();
          var at = range ? range.startContainer : null;
          while (at && at !== box) {
            if (names[richNodeName(at)] === true) return true;
            at = at.parentNode;
          }
          return false;
        }
        function commandState(command, names) {
          if (!selectionRange()) return false;
          if (typeof document.queryCommandState === 'function') {
            try { return !!document.queryCommandState(command); } catch (e) {}
          }
          return ancestorIs(names);
        }
        function pressed(key, on) {
          buttons[key].setAttribute('aria-pressed', on ? 'true' : 'false');
        }
        function refreshState() {
          pressed('bold', commandState('bold', { b: true, strong: true }));
          pressed('italic', commandState('italic', { i: true, em: true }));
          pressed('underline', commandState('underline', { u: true }));
          pressed('ul', commandState('insertUnorderedList', { ul: true }));
          pressed('ol', commandState('insertOrderedList', { ol: true }));
          pressed('indent', !!selectionRange() && indentState());
          buttons.undo.setAttribute('aria-disabled', box.__undo.canUndo() ? 'false' : 'true');
          buttons.redo.setAttribute('aria-disabled', box.__undo.canRedo() ? 'false' : 'true');
        }
        // RT-2 (slice 4): a caret move inside the box is told to the undo
        // history (`moved`), so an undo puts the caret back where the undone
        // change was made.
        box.__selectionMoved = function () {
          if (!selectionRange()) return;
          box.__undo.moved();
          refreshState();
        };
        if (typeof document.addEventListener === 'function') {
          document.addEventListener('selectionchange', function () { box.__selectionMoved(); });
        }
        box.onfocus = function () { refreshState(); };

        // ---- shortcuts (D-5: Tab is never handled here) ----
        box.onkeydown = function (event) {
          if (!event) return;
          var chord = undoChord(event);
          if (chord) {
            if (typeof event.preventDefault === 'function') event.preventDefault();
            if (chord === 'undo') box.__undo.undo(); else box.__undo.redo();
            refreshState();
            return;
          }
          if (!event.metaKey || event.ctrlKey || event.altKey) return;
          var key = String(event.key || '').toLowerCase();
          var code = String(event.code || '');
          var command = null;
          var mode;
          if (!event.shiftKey && (key === 'b' || code === 'KeyB')) command = 'bold';
          else if (!event.shiftKey && (key === 'i' || code === 'KeyI')) command = 'italic';
          else if (!event.shiftKey && (key === 'u' || code === 'KeyU')) command = 'underline';
          else if (event.shiftKey && (key === '8' || key === '*' || code === 'Digit8')) command = 'ul';
          else if (event.shiftKey && (key === '7' || key === '&' || code === 'Digit7')) command = 'ol';
          else if (!event.shiftKey && (key === ']' || code === 'BracketRight')) { command = 'indent'; mode = 'on'; }
          else if (!event.shiftKey && (key === '[' || code === 'BracketLeft')) { command = 'indent'; mode = 'off'; }
          if (!command) return;
          if (typeof event.preventDefault === 'function') event.preventDefault();
          run(command, mode);
        };
        box.onkeyup = function () { refreshState(); };
        box.onmouseup = function () { refreshState(); };

        // ---- paste and drop: plain text only ("Paste is cleaned") ----
        // Inserted as WebKit typing (insertText / insertParagraph), so it
        // takes the formatting at the caret and nothing from the source.
        function insertPlain(lines) {
          box.__undo.close();
          for (var i = 0; i < lines.length; i++) {
            if (i > 0) richExec('insertParagraph');
            if (lines[i]) richExec('insertText', lines[i]);
          }
          if (typeof box.oninput === 'function') box.oninput({ type: 'input', inputType: 'insertFromPaste' });
          box.__undo.record(true);
        }
        box.onpaste = function (event) {
          if (event && typeof event.preventDefault === 'function') event.preventDefault();
          // Slice 69: with the clipboard locked the document's own handler
          // refuses the paste; this box must not let it in by the back door.
          if (!ALLOW_CLIPBOARD) return false;
          insertPlain(richPlainLines(event && event.clipboardData));
          return false;
        };
        // Drop is refused outright, and formatted text never leaves the box by
        // drag (a drag-move would carry markup). Listeners rather than `on…`
        // properties, and nothing reads the drag's payload: the order item's
        // rule that no HTML5 drag path exists on the page (S-1) still holds —
        // this only ever cancels one.
        if (typeof box.addEventListener === 'function') {
          var refuse = function (event) {
            if (event && typeof event.preventDefault === 'function') event.preventDefault();
          };
          box.addEventListener('dragstart', refuse);
          box.addEventListener('drop', refuse);
        }

        // STT slice 3 over the box: a phrase goes in at the caret as typing.
        box.__richText = function () { return richText(blocks()); };
        // CBA page flow: a source tab showing this answer reads it as text,
        // one line per paragraph or list item.
        ANSWER_READERS[item.id] = box.__richText;
        // Slice 4: the spacing context at the caret (richCaretContext); with
        // no caret in the box, the end of the answer — where __richInsert
        // then puts the phrase.
        box.__richContext = function () {
          var range = selectionRange();
          return range
            ? richCaretContext(box, range.startContainer, range.startOffset, range.endContainer, range.endOffset)
            : richCaretContext(box, null);
        };
        box.__richInsert = function (text) {
          if (!selectionRange()) {
            // Never focused: WebKit would put the caret at the START; the
            // context sent to the host said the end.
            if (typeof box.focus === 'function') box.focus();
            var last = richLinearText(box).length;
            setCaret([last, last]);
          }
          sttInserting = true;
          try {
            richExec('insertText', text);
            if (typeof box.oninput === 'function') box.oninput({ type: 'input', inputType: 'insertText', data: text });
          } finally {
            sttInserting = false;
          }
        };

        wrap.appendChild(toolbar);
        wrap.appendChild(box);
        if (counter) wrap.appendChild(counter);
        a11y.nodes.forEach(function (node) { wrap.appendChild(node); });
        refreshState();
        if (STT === 'ready') afterField(box, sttControl(box));
        // TTS slice 2 over the box, with the word highlight (RT slice 4): the
        // box is read as segments of its own text nodes (richSpeechSegments —
        // the D-7 lines, "• " / "1. " said but never marked), so each spoken
        // word is a range on the box itself; no mirror. Typing stops the
        // reading (ttsStopWhenTyping, inside ttsAnswerBar), the highlight
        // clears when it ends.
        if (TTS.responses === true) {
          wrap.insertBefore(ttsAnswerBar(box, function () {
            if (ttsBlank(box.__richText())) return [ttsSay('No answer yet.')];
            return richSpeechSegments(box, mathSegments).map(function (seg) {
              seg.box = box;
              return seg;
            });
          }), box.nextSibling);
        }
        if (item.rubric) wrap.appendChild(rubricNode(item.rubric));
        return wrap;
      }

      function essayField(item) {
        if (item.rich_text === true) return richEssayField(item);
        var wrap = document.createElement('div');
        var area = document.createElement('textarea');
        area.className = 'essay';
        area.autocomplete = 'off';
        area.autocapitalize = 'off';
        // Spell-check stays off unless THIS STUDENT has it. macOS AAC does NOT
        // restrict spell-check or autocorrect the way iPadOS does, so the
        // WebKit-level attribute is the only control there is. Slice 62: the
        // bundle now carries the effective per-student set, so a child entitled
        // to spell-check gets it and a classmate who is not does not — from the
        // same assessment.
        area.spellcheck = !!ACCOMMODATIONS.spell_check;
        if (item.placeholder) area.placeholder = item.placeholder;
        wrap.appendChild(area);

        var counter = null;
        if (hasWordCount(item)) {
          counter = document.createElement('p');
          counter.className = 'word-count';
          wrap.appendChild(counter);
        }
        // WC-2: the textarea was named by nothing but its placeholder.
        var a11y = essayFieldA11y(area, counter, item);
        a11y.nodes.forEach(function (node) { wrap.appendChild(node); });

        function refresh() {
          if (!counter) return;
          // Over-limit is SHOWN, never truncated. Silently deleting a student's
          // words is a worse failure than an over-length response, and the
          // submit-time gate belongs with submission (slice 64) where there is
          // something to gate.
          a11y.update(countWords(area.value));
        }

        area.oninput = refresh;
        function sendEssay() {
          post(item.id, { type: 'essay', text: area.value });
        }
        area.onchange = sendEssay;
        // CBA page flow: what a source tab showing this answer reads.
        ANSWER_READERS[item.id] = function () { return area.value; };
        // P-1: before the counter runs, so a restored response shows its own
        // word count rather than 0 / 400.
        var savedEssay = savedFor(item);
        if (savedEssay && typeof savedEssay.text === 'string') area.value = savedEssay.text;
        refresh();
        // After the restore, so the saved text is the baseline (D-3). The
        // word counter's own `oninput` is chained, not replaced.
        textAutosave(area, sendEssay);
        // STT slice 3: under the box (after Read my answer), above its count.
        if (STT === 'ready') afterField(area, sttControl(area));
        // TTS slice 2: under the box, above its word count.
        if (TTS.responses === true) wrap.insertBefore(ttsAnswerBar(area), area.nextSibling);

        if (item.rubric) wrap.appendChild(rubricNode(item.rubric));
        return wrap;
      }

      // Each left gets a dropdown of every right. A dropdown rather than
      // drag-and-drop because it is keyboard-operable and works with assistive
      // technology out of the box — in an assessment client that has to serve
      // students with accommodations, a drag-only interaction would exclude
      // some of them from answering at all.
      //
      // The client cannot tell a correct pairing from an incorrect one: the
      // delivery bundle carries lefts and rights as independent arrays and
      // nothing that associates them (slice 51). It records what the student
      // chose; scoring happens server-side against the key.
      function matchField(item) {
        var wrap = document.createElement('div');
        wrap.className = 'match';
        var rows = [];

        // Batch 0b slice 3 (James, 2026-09-03): a match is ANSWERED when every
        // left has a right — the 2026-09-03 sitting showed the strip going
        // green on the first pair. Partial pairings still post (the server
        // keeps what the student has so far); only the mark waits.
        function complete() {
          return rows.length > 0 && rows.every(function (row) { return !!row.select.value; });
        }

        function emit() {
          var matches = {};
          var any = false;
          rows.forEach(function (row) {
            if (row.select.value) {
              matches[row.leftId] = row.select.value;
              any = true;
            }
          });
          if (complete()) markAnswered(item.id); else markUnanswered(item.id);
          // Same rule as multi-select: an unanswered item is the ABSENCE of a
          // response, so a fully-cleared item has nothing valid to send.
          if (!any) return;
          post(item.id, { type: 'match', matches: matches }, false);
        }

        // P-1: the saved pairing. Its ids are the SAME per-attempt sealed ids
        // the bundle's own rights carry, but each row is still checked against
        // the options actually built for it — a value that names nothing on
        // screen leaves that row on "Choose…" rather than selecting nothing.
        var savedMatch = savedFor(item);
        var savedPairs = (savedMatch && savedMatch.matches && typeof savedMatch.matches === 'object')
          ? savedMatch.matches
          : null;

        (item.lefts || []).forEach(function (left) {
          var row = document.createElement('div');
          row.className = 'match-row';

          var label = document.createElement('span');
          label.className = 'match-left';
          label.appendChild(emphasisNodes(left.text || ''));
          row.appendChild(label);

          var select = document.createElement('select');
          select.className = 'match-select';
          var blank = document.createElement('option');
          blank.value = '';
          blank.textContent = 'Choose…';
          select.appendChild(blank);
          var optionValues = [];
          (item.rights || []).forEach(function (right) {
            var option = document.createElement('option');
            option.value = right.id;
            option.textContent = stripEmphasis(right.text || '');
            select.appendChild(option);
            optionValues.push(right.id);
          });
          select.onchange = emit;

          if (savedPairs && Object.prototype.hasOwnProperty.call(savedPairs, left.id)) {
            var chosen = savedPairs[left.id];
            if (optionValues.indexOf(chosen) !== -1) select.value = chosen;
          }

          rows.push({ leftId: left.id, select: select });
          row.appendChild(select);
          wrap.appendChild(row);
        });
        // The server marks ANY saved response as answered; for match the mark
        // means "every pair set", so a restored partial pairing starts
        // unmarked (the strip reads ANSWERED after the whole page is built).
        if (ANSWERED[item.id] === true && !complete()) delete ANSWERED[item.id];
        return wrap;
      }

      // Moves the entry at `from` to index `to`, splice semantics, without
      // touching the list it is given. Both the Move buttons and a pointer drop
      // go through it, so the two paths cannot drift: for an adjacent move a
      // splice is exactly the swap the buttons always did, and for a drag across
      // several places it is what the drop indicator promised.
      function reorderIDs(list, from, to) {
        var out = list.slice();
        if (from === to) return out;
        if (from < 0 || from >= out.length) return out;
        if (to < 0 || to >= out.length) return out;
        out.splice(to, 0, out.splice(from, 1)[0]);
        return out;
      }

      // Move up / Move down buttons AND drag-and-drop (client UI pass slice E,
      // D-D2). The buttons are not an implementation detail that dragging
      // replaces: dragging is not keyboard-operable and does not work with
      // assistive technology, which in an assessment client would mean some
      // students could not answer the item at all. So the buttons stay, remain
      // the VoiceOver path, and both paths call the same move().
      //
      // Rows stay put and their CONTENTS move, rather than the list being
      // rebuilt. That keeps focus where the student left it — a rebuilt list
      // drops focus after every press, which turns a four-item reorder into a
      // navigation puzzle for anyone working by keyboard.
      function orderField(item) {
        var entries = (item.entries || []).slice();
        // P-1: the arrangement the student left, restored BEFORE the rows are
        // built — the rows then render it the way they render the server's
        // shuffle, and nothing is posted (a post here would claim the student
        // moved something this session). Ids the saved list names come first,
        // in its order; an entry it does not name keeps its relative shuffled
        // position after them, so every entry still appears exactly once even
        // if the sequence gained one since the answer was saved.
        var savedOrder = savedFor(item);
        if (savedOrder && savedOrder.ordered_ids && savedOrder.ordered_ids.length) {
          var byId = {};
          entries.forEach(function (entry) { byId[entry.id] = entry; });
          var placed = {};
          var named = [];
          savedOrder.ordered_ids.forEach(function (id) {
            if (typeof id !== 'string') return;
            if (!Object.prototype.hasOwnProperty.call(byId, id)) return;
            if (Object.prototype.hasOwnProperty.call(placed, id)) return;
            placed[id] = true;
            named.push(byId[id]);
          });
          if (named.length > 0) {
            entries = named.concat(entries.filter(function (entry) {
              return !Object.prototype.hasOwnProperty.call(placed, entry.id);
            }));
          }
        }
        var rows = [];

        var wrap = document.createElement('div');
        wrap.className = 'order-field';

        var hintID = 'order-hint-' + item.id;
        var hint = document.createElement('p');
        hint.className = 'order-hint';
        hint.id = hintID;
        hint.setAttribute('id', hintID);
        hint.textContent = 'Drag to reorder, or use the Move buttons.';
        wrap.appendChild(hint);

        var list = document.createElement('div');
        list.className = 'order';
        list.setAttribute('aria-describedby', hintID);
        wrap.appendChild(list);

        // Both paths announce here, so a drop and a button press sound alike.
        var status = document.createElement('p');
        status.className = 'order-status';
        status.setAttribute('aria-live', 'polite');
        wrap.appendChild(status);

        function refresh() {
          rows.forEach(function (row, index) {
            row.position.textContent = (index + 1) + '.';
            row.label.textContent = entries[index].label || '';
            row.up.disabled = index === 0;
            row.down.disabled = index === entries.length - 1;
          });
        }

        function move(from, to) {
          if (to < 0 || to >= entries.length) return;
          if (from < 0 || from >= entries.length) return;
          if (from === to) return;
          entries = reorderIDs(entries, from, to);
          refresh();
          status.textContent = (entries[to].label || 'Item')
            + ' moved to position ' + (to + 1) + ' of ' + entries.length + '.';
          // Posted only after a move: the arrangement the student was handed is
          // the server's shuffle, not an answer they gave. One post per move —
          // a drag posts on its drop, never on the dragover stream.
          post(item.id, {
            type: 'order',
            ordered_ids: entries.map(function (entry) { return entry.id; })
          });
        }

        // -- drag state (fix slice S-1, 2026-09-08) --------------------------
        // POINTER tracking, not HTML5 drag-and-drop. The 2026-09-08 sitting found
        // the HTML5 drop never landing inside a real AAC session: LockedDownWebView
        // unregisters its dragged types and refuses the drag destination, which is
        // aimed at drags in from other apps but also swallows an in-page drop, so
        // the row lifted and snapped back with nothing moved. That view is not
        // touched (hard rule); the interaction is rebuilt on pointer events, which
        // never become an NSDraggingSession. A touchpad is a pointer, so nothing
        // extra is needed for it. There is deliberately no second HTML5 path — two
        // paths would be two chances to reorder differently.
        //
        // dragFrom is the index the drag started from; -1 means no drag is in
        // flight, which is also what Escape and pointercancel leave behind.
        var dragFrom = -1;
        var dragPointerID = null;
        var dragStartY = 0;
        // Row geometry is snapshotted at pointerdown: the dragged row is moved with
        // a transform, and a live getBoundingClientRect would then report the moved
        // box and hit-test against itself.
        var dragBoxes = [];

        function paintIndicators(over, before) {
          rows.forEach(function (other, otherIndex) {
            other.node.className = otherIndex === dragFrom
              ? 'order-row dragging'
              : 'order-row';
          });
          if (over >= 0 && over !== dragFrom) {
            rows[over].node.className = 'order-row ' + (before ? 'drop-before' : 'drop-after');
          }
        }

        function endDrag() {
          if (dragFrom >= 0 && dragPointerID !== null) {
            var node = rows[dragFrom].node;
            if (typeof node.releasePointerCapture === 'function') {
              try { node.releasePointerCapture(dragPointerID); } catch (e) { /* already gone */ }
            }
          }
          dragFrom = -1;
          dragPointerID = null;
          dragBoxes = [];
          rows.forEach(function (row) {
            row.node.className = 'order-row';
            if (row.node.style) row.node.style.transform = '';
          });
        }

        function boxOf(index) {
          var node = rows[index].node;
          if (typeof node.getBoundingClientRect !== 'function') return null;
          var box = node.getBoundingClientRect();
          if (!box || typeof box.top !== 'number' || typeof box.height !== 'number') return null;
          return box;
        }

        // Which row is under the pointer, and whether the pointer is in its top
        // half ("land above it") or its bottom half ("below"). Above the first row
        // and below the last are clamped to the ends rather than dropped, so a
        // student who overshoots the list still lands the move they aimed at.
        function hitTest(y) {
          if (typeof y !== 'number' || dragBoxes.length === 0) return null;
          for (var i = 0; i < dragBoxes.length; i++) {
            var box = dragBoxes[i];
            if (!box) continue;
            if (y < box.top) {
              return { over: i, before: true };
            }
            if (y < box.top + box.height) {
              return { over: i, before: y < box.top + (box.height / 2) };
            }
          }
          return { over: dragBoxes.length - 1, before: false };
        }

        function targetIndex(over, before) {
          return before
            ? (dragFrom > over ? over : over - 1)
            : (dragFrom < over ? over : over + 1);
        }

        function beginDrag(at, event) {
          dragFrom = at;
          dragStartY = (event && typeof event.clientY === 'number') ? event.clientY : 0;
          dragBoxes = rows.map(function (row, index) { return boxOf(index); });
          dragPointerID = (event && typeof event.pointerId !== 'undefined') ? event.pointerId : null;
          var node = rows[at].node;
          if (dragPointerID !== null && typeof node.setPointerCapture === 'function') {
            // Capture keeps pointermove / pointerup on this row even when the
            // pointer leaves it, which is the whole reason the rows can stay put.
            try { node.setPointerCapture(dragPointerID); } catch (e) { dragPointerID = null; }
          }
          paintIndicators(-1, true);
        }

        function dragTo(event) {
          if (dragFrom < 0) return null;
          var y = (event && typeof event.clientY === 'number') ? event.clientY : dragStartY;
          var node = rows[dragFrom].node;
          if (node.style) node.style.transform = 'translateY(' + (y - dragStartY) + 'px)';
          var hit = hitTest(y);
          paintIndicators(hit ? hit.over : -1, hit ? hit.before : true);
          return hit;
        }

        // Escape cancels mid-drag. It is read on the document because the drag is
        // driven by the pointer and no row holds keyboard focus during one; the
        // previous handler is chained so a second order item on the page keeps its
        // own Escape.
        var previousKeydown = document.onkeydown;
        document.onkeydown = function (event) {
          if (dragFrom >= 0 && event && event.key === 'Escape') {
            endDrag();
            return;
          }
          if (typeof previousKeydown === 'function') return previousKeydown(event);
        };

        entries.forEach(function (entry, index) {
          var row = document.createElement('div');
          row.className = 'order-row';

          var position = document.createElement('span');
          position.className = 'order-position';
          row.appendChild(position);

          var label = document.createElement('span');
          label.className = 'order-label';
          row.appendChild(label);

          var up = document.createElement('button');
          up.className = 'order-move';
          up.type = 'button';
          up.textContent = '▲';
          up.setAttribute('aria-label', 'Move up');
          up.onclick = (function (at) {
            return function () { move(at, at - 1); };
          })(index);
          row.appendChild(up);

          var down = document.createElement('button');
          down.className = 'order-move';
          down.type = 'button';
          down.textContent = '▼';
          down.setAttribute('aria-label', 'Move down');
          down.onclick = (function (at) {
            return function () { move(at, at + 1); };
          })(index);
          row.appendChild(down);

          // A press that starts on a Move button is a button press, not a drag —
          // otherwise the keyboard path would be unusable with a mouse.
          function onAMoveButton(event) {
            var node = event && event.target;
            while (node) {
              if ((' ' + (node.className || '') + ' ').indexOf(' order-move ') !== -1) return true;
              node = node.parentNode;
            }
            return false;
          }

          row.onpointerdown = (function (at) {
            return function (event) {
              if (dragFrom >= 0) return;
              if (event && typeof event.button === 'number' && event.button !== 0) return;
              if (onAMoveButton(event)) return;
              beginDrag(at, event);
            };
          })(index);

          row.onpointermove = function (event) {
            if (dragFrom < 0) return;
            dragTo(event);
          };

          row.onpointerup = function (event) {
            if (dragFrom < 0) return;
            var hit = dragTo(event);
            var from = dragFrom;
            var to = hit ? targetIndex(hit.over, hit.before) : from;
            endDrag();
            if (!hit || hit.over === from) return;
            if (to < 0) to = 0;
            if (to > entries.length - 1) to = entries.length - 1;
            move(from, to);
          };

          // A cancelled pointer (Escape handled above, a system gesture, the pointer
          // being taken away) restores the row and posts nothing.
          row.onpointercancel = function () { endDrag(); };

          rows.push({
            node: row,
            position: position,
            label: label,
            up: up,
            down: down
          });
          list.appendChild(row);
        });

        refresh();
        return wrap;
      }

      // Regions are absolutely-positioned buttons over the image, sized from
      // the item's normalised 0-1 coordinates as percentages, so they track the
      // image at whatever size it renders.
      //
      // Buttons rather than click handlers on the image, so a region is
      // focusable and activatable from the keyboard, and announces itself with
      // an aria-label and aria-pressed state. A bare click-the-picture
      // interaction would be unanswerable without a mouse.
      // 0.55 * 100 is 55.00000000000001 in binary floating point. CSS accepts
      // that, but emitting it is sloppy and the noise compounds when regions are
      // authored by dragging. Rounded to four decimals, which is far finer than
      // any region a teacher can draw.
      function pct(value) {
        return (Math.round(value * 1000000) / 10000) + '%';
      }

      function hotspotField(item) {
        var wrap = document.createElement('div');
        wrap.className = 'hotspot';

        var ref = item.image_asset_id ? String(item.image_asset_id).toLowerCase() : null;
        var asset = ref ? ASSETS[ref] : null;
        var regions = item.regions || [];

        // A hotspot may legitimately be a draft — the teacher creates the item,
        // then draws regions afterwards — and an image ref can also fail to
        // bundle. Either way the item cannot be answered, and saying so beats
        // presenting a stem with an invisible answer surface.
        if (!asset || !asset.base64 || !asset.content_type || regions.length === 0) {
          var notice = document.createElement('p');
          notice.className = 'hotspot-unavailable';
          notice.textContent = 'This item is missing its image and cannot be answered.';
          wrap.appendChild(notice);
          return wrap;
        }

        var frame = document.createElement('div');
        frame.className = 'hotspot-frame';

        var img = document.createElement('img');
        img.src = 'data:' + asset.content_type + ';base64,' + asset.base64;
        // Empty alt: the image IS the question, and any description of it would
        // be describing the answer. The stem carries the prompt.
        img.alt = '';
        frame.appendChild(img);

        var selected = {};

        // P-1: the regions the student marked. Only ids that are still regions
        // on this item count, and the buttons below are built already carrying
        // the class and aria-pressed state — a restore never runs the click
        // handler, so nothing is posted.
        var savedHotspot = savedFor(item);
        if (savedHotspot && savedHotspot.region_ids) {
          savedHotspot.region_ids.forEach(function (id) {
            regions.forEach(function (region) {
              if (region.id === id) selected[id] = true;
            });
          });
        }

        function emit() {
          var ids = regions
            .filter(function (region) { return selected[region.id]; })
            .map(function (region) { return region.id; });
          // Same rule as the other multi-value types: an unanswered item is the
          // ABSENCE of a response, and the wire schema requires at least one id.
          if (ids.length === 0) return;
          post(item.id, { type: 'hotspot', region_ids: ids });
        }

        regions.forEach(function (region, index) {
          var button = document.createElement('button');
          button.type = 'button';
          var wasSelected = selected[region.id] === true;
          button.className = wasSelected ? 'hotspot-region selected' : 'hotspot-region';
          button.style.left = pct(region.x);
          button.style.top = pct(region.y);
          button.style.width = pct(region.w);
          button.style.height = pct(region.h);
          button.setAttribute('aria-label', 'Region ' + (index + 1));
          button.setAttribute('aria-pressed', wasSelected ? 'true' : 'false');
          button.onclick = function () {
            var on = !selected[region.id];
            selected[region.id] = on;
            button.className = on ? 'hotspot-region selected' : 'hotspot-region';
            button.setAttribute('aria-pressed', on ? 'true' : 'false');
            emit();
          };
          frame.appendChild(button);
        });

        wrap.appendChild(frame);
        return wrap;
      }

      // Drawing answers cannot be posted like the others: the page's CSP
      // forbids it from making any network request at all, so the bytes go to
      // the host over a second named channel and the host does the upload. The
      // student's own machine is the only thing that ever holds the image
      // before it reaches storage.
      function postDrawing(itemId, dataURL) {
        if (LOCKED[itemId] === true) return;
        try {
          window.webkit.messageHandlers.upload.postMessage({
            item_id: itemId,
            data_url: dataURL
          });
        } catch (e) {
          console.log('drawing post failed: ' + (e && e.message));
        }
      }

      // Drawing auto-save (docs/drawing-tools-design.md §Auto-save, D-8, slice
      // 2). Every save is a full upload — toDataURL, a new slot, a new S3
      // object — so it is idle-debounced rather than per stroke: five seconds
      // after the student stops, and at once at the points where the work is
      // about to leave the screen.
      var AUTO_SAVE_IDLE_MS = 5000;

      // The flush hook of every drawing item on the page, so a page turn and
      // Finish can save them all without knowing where they are. Each hook is a
      // no-op unless that item is dirty, so the flush points never post a
      // redundant upload.
      var DRAWING_FLUSHES = [];
      function flushAllDrawings() {
        for (var f = 0; f < DRAWING_FLUSHES.length; f++) {
          try {
            DRAWING_FLUSHES[f]();
          } catch (e) {
            console.log('drawing flush failed: ' + (e && e.message));
          }
        }
      }

      // Drawing background (docs/drawing-background-design.md, D-1..D-3): the
      // graph paper is painted INTO the canvas, before any stroke and before
      // the P-1 restore, so `toDataURL` carries the paper with the work and
      // nothing downstream — the upload, the teacher's view, the restore —
      // has to know a grid exists. Geometry from the design page: 40 canvas-px
      // cells, lines on the half pixel so a 1 px stroke lands on one pixel row.
      //
      // `kind` is whatever the bundle said. Only 'grid' and 'axes' paint;
      // anything else (absent, or a value from a newer design tool) paints
      // NOTHING AT ALL, which is a blank transparent canvas exactly as before
      // this slice — the safe degradation the design page relies on.
      var GRID_CELL = 40;
      var GRID_PAPER = '#ffffff';
      var GRID_MINOR = '#dfe3ea';
      var GRID_MAJOR = '#b8c0cc';
      var GRID_AXIS = '#1c1c1e';
      var GRID_ARROW = 8;
      // A tick reaches this far either side of its axis.
      var GRID_TICK = 4;
      var PEN_COLOR = '#1c1c1e';
      var PEN_WIDTH = 2.5;

      // Drawing tools slice 1 (docs/drawing-tools-design.md, D-1 / D-2). Three
      // sizes, Medium being today's pen; the eraser is 4x the pen at each size,
      // so the same three buttons serve both tools. The four inks are canvas
      // paint, not tokens — they are baked into the PNG the teacher reads on
      // white, so they stay identical under every contrast set (like the paper).
      var PEN_SIZES = { pen: [1.5, 2.5, 5], eraser: [6, 10, 20] };
      var PEN_SIZE_LABELS = ['Thin', 'Medium', 'Thick'];
      var PEN_SIZE_DEFAULT = 1;
      var PEN_INKS = [
        ['Black', PEN_COLOR],
        ['Red', '#c8102e'],
        ['Blue', '#1f4fd8'],
        ['Green', '#1e7d3a']
      ];

      // Grid-line offsets across `span` canvas pixels: 0.5, 40.5, ... while
      // still inside the canvas. A canvas that is not a whole number of cells
      // (1000 x 700 is 25 x 17.5) simply ends mid-cell, as the design page
      // accepts.
      function gridLines(span) {
        var out = [];
        for (var at = 0.5; at < span; at += GRID_CELL) out.push(at);
        return out;
      }

      // Drawing tools slice 1 (docs/drawing-tools-design.md, D-3): `under` paints
      // the SAME paper UNDER what is already on the canvas, with
      // `destination-over`, which is how the eraser works — it cuts to
      // transparent (`destination-out`) and the paper is then put back in the
      // hole it made. Under `destination-over` the FIRST thing painted wins, so
      // the whole paint runs in reverse: the axes, then the lines, then the
      // opaque paper last. A blank canvas paints nothing either way and so gets
      // nothing put back under it — its blank state IS transparent.
      //
      // Returns whether it painted, so a caller can tell whether the
      // compositing mode and the pen were handed back here or are still its own
      // to restore.
      function paintBackground(context, canvas, kind, under) {
        if (!context) return false;
        if (kind !== 'grid' && kind !== 'axes') return false;

        var width = canvas.width;
        var height = canvas.height;
        var columns = gridLines(width);
        var rows = gridLines(height);
        var i;

        function paper() {
          context.fillStyle = GRID_PAPER;
          context.fillRect(0, 0, width, height);
        }

        // One pass per colour rather than a colour change per line: every fifth
        // line is darker so the student can count cells, and grouping by colour
        // keeps the op stream short without changing what is drawn. Reversing
        // the two passes under `destination-over` keeps the same line on top at
        // every crossing.
        function linePass(major) {
          context.strokeStyle = major ? GRID_MAJOR : GRID_MINOR;
          context.beginPath();
          for (i = 0; i < columns.length; i++) {
            if ((i % 5 === 0) !== major) continue;
            context.moveTo(columns[i], 0);
            context.lineTo(columns[i], height);
          }
          for (i = 0; i < rows.length; i++) {
            if ((i % 5 === 0) !== major) continue;
            context.moveTo(0, rows[i]);
            context.lineTo(width, rows[i]);
          }
          context.stroke();
        }

        function lines() {
          context.lineWidth = 1;
          if (under) {
            linePass(true);
            linePass(false);
          } else {
            linePass(false);
            linePass(true);
          }
        }

        function axes() {
          if (kind !== 'axes') return;
          // Through the centre, on the half pixel like the grid. Unlabelled and
          // unscaled — numbers, origin placement and plotted points are the
          // post-MVP graphing suite.
          var cx = Math.floor(width / 2) + 0.5;
          var cy = Math.floor(height / 2) + 0.5;
          context.strokeStyle = GRID_AXIS;
          context.lineWidth = 1.5;
          context.beginPath();
          context.moveTo(0, cy);
          context.lineTo(width, cy);
          context.moveTo(cx, 0);
          context.lineTo(cx, height);
          // Arrowheads at the positive ends only: +x is the right edge, +y is
          // the TOP edge (canvas y grows downward).
          context.moveTo(width - GRID_ARROW, cy - GRID_TICK);
          context.lineTo(width, cy);
          context.lineTo(width - GRID_ARROW, cy + GRID_TICK);
          context.moveTo(cx - GRID_TICK, GRID_ARROW);
          context.lineTo(cx, 0);
          context.lineTo(cx + GRID_TICK, GRID_ARROW);
          // Ticks at every cell, on the grid lines rather than measured from
          // the centre, so a tick always sits on paper the student can count.
          for (i = 0; i < columns.length; i++) {
            context.moveTo(columns[i], cy - GRID_TICK);
            context.lineTo(columns[i], cy + GRID_TICK);
          }
          for (i = 0; i < rows.length; i++) {
            context.moveTo(cx - GRID_TICK, rows[i]);
            context.lineTo(cx + GRID_TICK, rows[i]);
          }
          context.stroke();
        }

        if (under) {
          context.globalCompositeOperation = 'destination-over';
          axes();
          lines();
          paper();
        } else {
          paper();
          lines();
          axes();
        }

        // Hand the pen back. Explicit re-assignment rather than save/restore:
        // one fewer thing for a stripped runtime (and the test shim) to have.
        // Cap and join were never changed, so they are not re-set. With the
        // tools the "pen" is whatever tool is selected on THIS canvas — the
        // eraser's width, say — which the field records on the element rather
        // than passing down, so an item's tools cannot reach another item's.
        var pen = canvas.__pen || { width: PEN_WIDTH, color: PEN_COLOR };
        context.lineWidth = pen.width;
        context.strokeStyle = pen.color;
        if (under) context.globalCompositeOperation = 'source-over';
        return true;
      }

      function drawingField(item) {
        var wrap = document.createElement('div');
        wrap.className = 'drawing';

        var promptRef = item.prompt_asset_id
          ? String(item.prompt_asset_id).toLowerCase()
          : null;
        var promptAsset = promptRef ? ASSETS[promptRef] : null;
        if (promptAsset && promptAsset.base64 && promptAsset.content_type) {
          var promptImage = document.createElement('img');
          promptImage.className = 'drawing-prompt';
          promptImage.src =
            'data:' + promptAsset.content_type + ';base64,' + promptAsset.base64;
          promptImage.alt = '';
          wrap.appendChild(promptImage);
        }

        // The authored canvas size is honoured when given. A student handed a
        // box of a different shape than the teacher drew for would be answering
        // a different question.
        var width = (item.canvas && item.canvas.width) || 800;
        var height = (item.canvas && item.canvas.height) || 600;

        // Blank unless the teacher asked for paper. An unknown value is blank
        // too — the page decides what a background means, the model only
        // carries the string.
        var background = (item.canvas && item.canvas.background) || null;

        var canvas = document.createElement('canvas');
        canvas.className = 'drawing-canvas';
        canvas.width = width;
        canvas.height = height;
        // Drawing tools: the canvas can hold focus, so Cmd-Z works with the
        // hand still on the drawing surface, and VoiceOver has a name for it.
        canvas.setAttribute('tabindex', '0');
        canvas.setAttribute('aria-label', 'Drawing area');
        if (background === 'grid' || background === 'axes') {
          // So the DOM says what was asked, assertable without pixels.
          canvas.setAttribute('data-background', background);
        }

        // --- tool state -----------------------------------------------------
        // The bitmap used to be the only state. The tools need a second one: a
        // list of strokes, so undo can replay what is left and the eraser can
        // put the paper back. Drawing stays incremental (a pointermove is still
        // one lineTo + stroke); the list is only read by undo and by rebuild.
        var drawing = false;
        var strokes = [];
        var current = null;
        // A restored picture is a flat bitmap, not strokes: undo stops at it,
        // and `savedPresent` is true even when the bytes did not ride the
        // bundle (P-1, D-5) because the answer still exists on the server.
        var baseline = null;
        var savedPresent = false;
        var tool = 'pen';
        var size = PEN_SIZE_DEFAULT;
        var color = PEN_INKS[0][1];

        function widthNow() { return PEN_SIZES[tool][size]; }

        // --- auto-save state (D-8) -----------------------------------------
        // `dirty` is "the picture has changed since the last save we started";
        // `inFlight` is "one upload is already out". One at a time: the host
        // starts a Task per upload, and two racing for the same item would make
        // the "Saved." label a guess.
        var dirty = false;
        var inFlight = false;
        var idleTimer = null;

        // What `paintBackground` hands the pen back to. Kept on the element so
        // one item's tools can never reach another item's canvas.
        function recordPen() {
          canvas.__pen = { width: widthNow(), color: color };
        }
        recordPen();

        // --- the toolbar ----------------------------------------------------
        var tools = document.createElement('div');
        tools.className = 'drawing-tools';
        tools.setAttribute('role', 'toolbar');
        tools.setAttribute('aria-label', 'Drawing tools');

        var toolButtons = [];
        var sizeButtons = [];
        var colorButtons = [];

        function pressGroup(buttons, index) {
          for (var b = 0; b < buttons.length; b++) {
            buttons[b].setAttribute('aria-pressed', b === index ? 'true' : 'false');
          }
        }

        function toolbarButton(label, pressed) {
          var button = document.createElement('button');
          button.type = 'button';
          button.textContent = label;
          button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
          tools.appendChild(button);
          return button;
        }

        var TOOL_NAMES = ['pen', 'eraser'];
        var TOOL_LABELS = ['Pen', 'Eraser'];
        for (var t = 0; t < TOOL_NAMES.length; t++) {
          (function (index) {
            var button = toolbarButton(TOOL_LABELS[index], index === 0);
            button.onclick = function () {
              tool = TOOL_NAMES[index];
              pressGroup(toolButtons, index);
              // A colour cannot mean anything while the eraser is on, and a
              // disabled button says so where a silently ignored one would not.
              for (var c = 0; c < colorButtons.length; c++) {
                colorButtons[c].disabled = tool === 'eraser';
              }
              recordPen();
            };
            toolButtons.push(button);
          })(t);
        }

        for (var s = 0; s < PEN_SIZE_LABELS.length; s++) {
          (function (index) {
            var button = toolbarButton(PEN_SIZE_LABELS[index], index === size);
            button.onclick = function () {
              size = index;
              pressGroup(sizeButtons, index);
              recordPen();
            };
            sizeButtons.push(button);
          })(s);
        }

        for (var k = 0; k < PEN_INKS.length; k++) {
          (function (index) {
            var button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('aria-pressed', index === 0 ? 'true' : 'false');
            var swatch = document.createElement('span');
            swatch.className = 'drawing-swatch';
            // The one literal colour on the page, inline rather than in the
            // stylesheet: the dot has to show the ink it actually draws. Colour
            // alone is never the state (WCAG 1.4.1) — the name is beside it.
            swatch.style.background = PEN_INKS[index][1];
            button.appendChild(swatch);
            button.appendChild(document.createTextNode(PEN_INKS[index][0]));
            button.onclick = function () {
              color = PEN_INKS[index][1];
              pressGroup(colorButtons, index);
              recordPen();
            };
            colorButtons.push(button);
            tools.appendChild(button);
          })(k);
        }

        // D-7: at the end of the strip, and disabled until there is a stroke to
        // take back. A restored picture is not a stroke.
        var undoButton = document.createElement('button');
        undoButton.type = 'button';
        undoButton.textContent = 'Undo';
        undoButton.disabled = true;
        undoButton.onclick = function () { undo(); };
        tools.appendChild(undoButton);

        // Roadmap 4b-f: the strip on the same roving tabindex as the math
        // keypad (D-3.1) — ONE Tab stop for the toolbar, Left / Right / Home /
        // End move between the enabled buttons and wrap. A disabled button
        // (the colours under the eraser, Undo before a stroke) is skipped, and
        // the roving stop moves off a button that becomes disabled under it.
        var stripButtons = toolButtons.concat(sizeButtons, colorButtons, [undoButton]);
        var stripIndex = 0;
        function setStripRoving(index) {
          stripIndex = index;
          for (var i = 0; i < stripButtons.length; i++) {
            stripButtons[i].setAttribute('tabindex', i === index ? '0' : '-1');
          }
        }
        function stripStep(from, direction) {
          var n = stripButtons.length;
          for (var k = 1; k <= n; k++) {
            var candidate = (from + direction * k + n) % n;
            if (!stripButtons[candidate].disabled) return candidate;
          }
          return from;
        }
        setStripRoving(0);
        tools.onkeydown = function (event) {
          if (!event || !stripButtons.length) return;
          var next = -1;
          if (event.key === 'ArrowRight') next = stripStep(stripIndex, 1);
          else if (event.key === 'ArrowLeft') next = stripStep(stripIndex, -1);
          else if (event.key === 'Home') next = stripStep(stripButtons.length - 1, 1);
          else if (event.key === 'End') next = stripStep(0, -1);
          else return;
          if (typeof event.preventDefault === 'function') event.preventDefault();
          setStripRoving(next);
          if (typeof stripButtons[next].focus === 'function') stripButtons[next].focus();
        };
        // A pointer click on any button makes it the stop, so Tab leaves from
        // where the student is.
        for (var sb = 0; sb < stripButtons.length; sb++) {
          (function (index) {
            var prior = stripButtons[index].onclick;
            stripButtons[index].onclick = function (event) {
              if (typeof prior === 'function') prior.call(stripButtons[index], event);
              if (!stripButtons[index].disabled) setStripRoving(index);
              else if (stripIndex === index) setStripRoving(stripStep(index, 1));
            };
          })(sb);
        }

        wrap.appendChild(tools);
        wrap.appendChild(canvas);

        var context = canvas.getContext ? canvas.getContext('2d') : null;
        if (context) {
          context.lineWidth = PEN_WIDTH;
          context.lineCap = 'round';
          context.lineJoin = 'round';
          context.strokeStyle = PEN_COLOR;
          // Before any stroke and before the P-1 restore below.
          paintBackground(context, canvas, background);
        }

        // Porter-Duff `over` is associative, so replaying the list lands on the
        // same pixels the incremental drawing did.
        function rebuild() {
          if (!context) return;
          context.clearRect(0, 0, canvas.width, canvas.height);
          paintBackground(context, canvas, background);
          if (baseline) {
            context.drawImage(baseline, 0, 0, canvas.width, canvas.height);
          }
          for (var i = 0; i < strokes.length; i++) {
            var stroke = strokes[i];
            context.lineWidth = stroke.width;
            context.strokeStyle = stroke.color;
            context.globalCompositeOperation =
              stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
            context.beginPath();
            context.moveTo(stroke.points[0][0], stroke.points[0][1]);
            for (var p = 1; p < stroke.points.length; p++) {
              context.lineTo(stroke.points[p][0], stroke.points[p][1]);
            }
            context.stroke();
          }
          // The paper goes back under whatever the replayed erasers cut out. A
          // blank canvas paints nothing, so the mode is restored here instead.
          if (!paintBackground(context, canvas, background, true)) {
            context.globalCompositeOperation = 'source-over';
          }
        }

        function undo() {
          if (!strokes.length) return;
          strokes.pop();
          rebuild();
          undoButton.disabled = strokes.length === 0;
          touched();
        }

        // The "Draw something first." guard. Eraser-only work on a blank canvas
        // is not an answer, and undoing everything makes the guard true again.
        function isMarked() {
          if (savedPresent) return true;
          for (var i = 0; i < strokes.length; i++) {
            if (strokes[i].tool === 'pen') return true;
          }
          return false;
        }

        // --- auto-save (D-8) ------------------------------------------------
        // Guarded: a runtime without timers (a stripped build) simply never
        // auto-saves, and the Save drawing button is still the whole path.
        function cancelIdle() {
          if (idleTimer !== null && typeof clearTimeout === 'function') {
            window.clearTimeout(idleTimer);
          }
          idleTimer = null;
        }

        // Every change the student makes to the picture: the end of a pen or
        // eraser stroke, an undo, a Clear. The timer restarts from zero, so a
        // student mid-drawing is never interrupted by an upload.
        function touched() {
          cancelIdle();
          if (!isMarked()) {
            // Nothing to upload, and that is not the same as nothing happening:
            // the student may have just undone or cleared everything they had.
            // A blank PNG is not an answer, and the server keeps the last
            // picture that WAS saved — so no timer is scheduled and the dirty
            // flag goes with it. Clearing an answer for real is the teacher's
            // path, not a blank upload.
            dirty = false;
            return;
          }
          dirty = true;
          if (typeof setTimeout !== 'function') return;
          idleTimer = window.setTimeout(function () {
            idleTimer = null;
            flushNow();
          }, AUTO_SAVE_IDLE_MS);
        }

        // The idle timer's callback, and the flush points' one entry point.
        function flushNow() {
          cancelIdle();
          // Offline every save is ignored by the host and relabelled, so
          // auto-save is off there; the manual button still posts, because the
          // host's "drawing ignored" line is the hand-run evidence.
          if (OFFLINE_MODE) return;
          if (!dirty || !isMarked()) return;
          // The result callback sends what is dirty when it arrives.
          if (inFlight) return;
          inFlight = true;
          dirty = false;
          status.className = 'drawing-status';
          status.textContent = 'Saving…';
          postDrawing(item.id, canvas.toDataURL('image/png'));
        }
        DRAWING_FLUSHES.push(flushNow);
        // The per-block hook the pager and Finish reach for; also what a test
        // presses.
        wrap.__flushDrawing = flushNow;

        // Focus leaving the item — Tab into the next question, a page turn's
        // focus move — is a save point: the work is about to leave the screen.
        // Focus moving between the toolbar and the canvas is not.
        wrap.onfocusout = function (event) {
          var to = event ? event.relatedTarget : null;
          if (to && typeof wrap.contains === 'function' && wrap.contains(to)) return;
          flushNow();
        };

        // D-5: Cmd-Z undoes while focus is inside THIS drawing item — read on
        // the wrap, not the document, so two drawing items cannot undo each
        // other and a Cmd-Z in the essay's textarea is untouched. There is no
        // Edit -> Undo menu item to route through (AppDelegate), so WebKit hands
        // the key to the page; the button is the path that must work regardless.
        // No Redo — a second stack for something nobody asked for.
        wrap.onkeydown = function (event) {
          if (!event || !event.metaKey || event.shiftKey) return;
          if (event.key !== 'z' && event.key !== 'Z') return;
          if (typeof event.preventDefault === 'function') event.preventDefault();
          undo();
        };

        function positionOf(event) {
          var box = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
          if (!box || !box.width) return { x: event.offsetX || 0, y: event.offsetY || 0 };
          // The element is scaled to fit, so pointer coordinates are mapped back
          // into the canvas's own pixel space — otherwise a stroke lands away
          // from the cursor on any display that scales it.
          return {
            x: (event.clientX - box.left) * (canvas.width / box.width),
            y: (event.clientY - box.top) * (canvas.height / box.height)
          };
        }

        canvas.onpointerdown = function (event) {
          if (!context) return;
          drawing = true;
          var at = positionOf(event);
          current = {
            tool: tool,
            width: widthNow(),
            color: color,
            points: [[at.x, at.y]]
          };
          strokes.push(current);
          undoButton.disabled = false;
          context.lineWidth = current.width;
          context.strokeStyle = current.color;
          // D-3: the eraser cuts to transparent rather than painting the paper
          // colour — a white blob would lose the grid lines under it, and on a
          // blank canvas it would turn a transparent PNG into a blotched one.
          context.globalCompositeOperation =
            current.tool === 'eraser' ? 'destination-out' : 'source-over';
          context.beginPath();
          context.moveTo(at.x, at.y);
        };
        canvas.onpointermove = function (event) {
          if (!drawing || !context) return;
          var at = positionOf(event);
          current.points.push([at.x, at.y]);
          context.lineTo(at.x, at.y);
          context.stroke();
          if (current.tool === 'eraser'
              && paintBackground(context, canvas, background, true)) {
            // Under-painting on every move, not once at the end: otherwise a
            // student on a dark contrast set sees the page ground through the
            // hole mid-stroke. The paint strokes paths of its own, so the
            // eraser's is restarted where it had reached.
            context.globalCompositeOperation = 'destination-out';
            context.beginPath();
            context.moveTo(at.x, at.y);
          }
        };
        function endStroke() {
          // Only a stroke that actually happened restarts the auto-save timer:
          // pointerleave fires on a pointer that was never down too.
          var drew = current !== null;
          drawing = false;
          if (context && current && current.tool === 'eraser') {
            // The under-paint hands the normal mode back itself when it paints;
            // a blank canvas paints nothing, so it is restored here.
            if (!paintBackground(context, canvas, background, true)) {
              context.globalCompositeOperation = 'source-over';
            }
          }
          current = null;
          if (drew) touched();
        }
        canvas.onpointerup = endStroke;
        canvas.onpointerleave = endStroke;

        var controls = document.createElement('div');
        controls.className = 'drawing-controls';

        var status = document.createElement('span');
        status.className = 'drawing-status';

        var clear = document.createElement('button');
        clear.type = 'button';
        clear.textContent = 'Clear';
        clear.onclick = function () {
          if (context) {
            context.clearRect(0, 0, canvas.width, canvas.height);
            // Clear takes the work away, not the paper (D-3 of the background
            // page).
            paintBackground(context, canvas, background);
          }
          // D-4: Clear is not undoable. It empties the stroke list and drops the
          // restored picture too — "Clear then Undo brings it all back" is a
          // second mental model for a button whose copy says what it does.
          strokes = [];
          current = null;
          baseline = null;
          savedPresent = false;
          undoButton.disabled = true;
          status.className = 'drawing-status';
          status.textContent = '';
          // Cancels a pending auto-save of work that is now gone; schedules
          // nothing, because a cleared canvas is not an answer to upload.
          touched();
        };
        controls.appendChild(clear);

        var save = document.createElement('button');
        save.type = 'button';
        save.textContent = 'Save drawing';
        save.onclick = function () {
          if (!isMarked()) {
            // Handing in a blank canvas looks identical to not answering, and
            // would cost the student an upload slot to say nothing.
            status.className = 'drawing-status';
            status.textContent = 'Draw something first.';
            return;
          }
          status.className = 'drawing-status';
          // Offline, no __secureTestDrawingResult will ever arrive, so the
          // label states the outcome now. The post still goes: the host's
          // "drawing ignored" log line is the hand-run evidence.
          status.textContent = OFFLINE_MODE
            ? 'Offline mode: not saved to a server.'
            : 'Saving…';
          // Offline the button is exactly what it was before auto-save: post,
          // label, no state to keep (no callback will ever arrive to clear it).
          if (OFFLINE_MODE) {
            postDrawing(item.id, canvas.toDataURL('image/png'));
            return;
          }
          // Otherwise it is the same single-flight path the timer uses: a
          // student forcing a save now must not start a second upload beside
          // the one already out. The result callback sends this one.
          cancelIdle();
          if (inFlight) {
            dirty = true;
            return;
          }
          inFlight = true;
          dirty = false;
          postDrawing(item.id, canvas.toDataURL('image/png'));
        };
        controls.appendChild(save);
        controls.appendChild(status);
        wrap.appendChild(controls);

        // P-1 (D-1, James: restore the picture, not just a badge): the bytes
        // ride the bundle in `saved_uploads` — the `assets` precedent — rather
        // than a second fetch, because the page cannot reach the network at
        // all. Guarded for a runtime without an image decoder (the test shim,
        // a stripped build): the status still tells the truth there.
        //
        // The background paint happens at build time, above, and so before
        // this drawImage — painting it here would cover the student's restored
        // work. The saved PNG already carries its own paper, so the two agree.
        var savedDrawing = savedFor(item);
        if (savedDrawing) {
          var uploadId = savedDrawing.upload_id;
          var blob = (typeof uploadId === 'string'
            && Object.prototype.hasOwnProperty.call(SAVED_UPLOADS, uploadId))
            ? SAVED_UPLOADS[uploadId]
            : null;
          if (blob && blob.base64 && blob.content_type
              && context && typeof context.drawImage === 'function'
              && typeof Image === 'function') {
            var restored = new Image();
            // onload before src: a data URL can decode immediately, and a
            // handler attached afterwards would miss the event.
            restored.onload = function () {
              // Kept as the baseline so a rebuild after an undo can redraw it
              // under the remaining strokes. Assigned in `onload`, so `rebuild`
              // never draws an image that has not decoded.
              baseline = restored;
              context.drawImage(restored, 0, 0, canvas.width, canvas.height);
            };
            restored.src = 'data:' + blob.content_type + ';base64,' + blob.base64;
          }
          // Marked and labelled whether or not the bytes came: the answer IS
          // saved on the server, and a student pressing Save on work they did
          // last session must not be told to draw something first.
          savedPresent = true;
          status.className = 'drawing-status saved';
          status.textContent = 'Saved.';
        }

        // The host calls this back once the bytes are actually stored, so the
        // student is told their work is saved only when it is.
        wrap.__drawingSaved = function (ok) {
          inFlight = false;
          status.className = ok ? 'drawing-status saved' : 'drawing-status';
          status.textContent = ok ? 'Saved.' : 'Could not save. Tell your teacher.';
          // Drew more while the upload was out: send that now, so the label is
          // true of the picture on screen. On a failure nothing is retried on
          // its own — a loop against a broken network would post forever; the
          // next change starts the idle timer again.
          if (ok && dirty) flushNow();
        };
        canvas.__markedForTest = function () { return isMarked(); };

        return wrap;
      }

      // E3 slice 3: a grid of text fields, one per body cell. Headings and row
      // labels go through emphasisNodes (KaTeX + E6) like a match side; the
      // label column shows only when some row has a label (D-5). Every change
      // posts the cells that hold text; an all-blank grid posts nothing — the
      // same rule as match and multi-select: an unanswered item is the
      // absence of a response. The client cannot tell a right cell from a
      // wrong one: the bundle carries no expected text (cell_keys is dropped
      // server-side); scoring happens there against the key.
      function tableField(item) {
        var wrap = document.createElement('div');
        wrap.className = 'fill-table-wrap';
        var table = document.createElement('table');
        table.className = 'fill-table';
        table.setAttribute('aria-label', 'Table to fill in');
        var columns = item.columns || [];
        var rows = item.rows || [];
        var showLabels = rows.some(function (r) {
          return String(r.label || '').trim().length > 0;
        });

        var thead = document.createElement('thead');
        var head = document.createElement('tr');
        if (showLabels) {
          var corner = document.createElement('th');
          corner.setAttribute('scope', 'col');
          corner.className = 'table-corner';
          corner.appendChild(emphasisNodes(item.corner || ''));
          head.appendChild(corner);
        }
        columns.forEach(function (c) {
          var th = document.createElement('th');
          th.setAttribute('scope', 'col');
          th.appendChild(emphasisNodes(c.label || ''));
          head.appendChild(th);
        });
        thead.appendChild(head);
        table.appendChild(thead);

        var inputs = [];
        function emit() {
          var cells = {};
          var any = false;
          inputs.forEach(function (entry) {
            var value = entry.input.value;
            if (value === undefined || value === null || value === '') return;
            if (!cells[entry.rowId]) cells[entry.rowId] = {};
            cells[entry.rowId][entry.colId] = String(value);
            any = true;
          });
          if (!any) return;
          post(item.id, { type: 'table', cells: cells });
        }

        // P-1: the cells the student filled, row id → column id → text. A
        // saved cell whose row or column is gone is simply not restored.
        var savedTable = savedFor(item);
        var savedCells = (savedTable && savedTable.cells && typeof savedTable.cells === 'object')
          ? savedTable.cells
          : null;

        var tbody = document.createElement('tbody');
        rows.forEach(function (r, ri) {
          var tr = document.createElement('tr');
          if (showLabels) {
            var th = document.createElement('th');
            th.setAttribute('scope', 'row');
            th.appendChild(emphasisNodes(r.label || ''));
            tr.appendChild(th);
          }
          columns.forEach(function (c, ci) {
            var td = document.createElement('td');
            var input = document.createElement('input');
            input.type = 'text';
            input.className = 'table-cell';
            var savedRow = (savedCells
              && Object.prototype.hasOwnProperty.call(savedCells, r.id))
              ? savedCells[r.id]
              : null;
            var savedCell = (savedRow && typeof savedRow === 'object'
              && Object.prototype.hasOwnProperty.call(savedRow, c.id))
              ? savedRow[c.id]
              : null;
            input.value = typeof savedCell === 'string' ? savedCell : '';
            input.autocomplete = 'off';
            input.autocapitalize = 'off';
            // Same per-student gate as every field the student types into.
            input.spellcheck = !!ACCOMMODATIONS.spell_check;
            var rowName = stripEmphasis(r.label || '').trim() || ('Row ' + (ri + 1));
            var colName = stripEmphasis(c.label || '').trim() || ('Column ' + (ci + 1));
            input.setAttribute('aria-label', rowName + ', ' + colName);
            // TTS slice 2: "Row <row header>, <column header>" — a label-less
            // row is already "Row n".
            input.__ttsName = (/^Row \d+$/.test(rowName) ? rowName : 'Row ' + rowName) + ', ' + colName;
            input.onchange = emit;
            // Autosave per cell; the send is the whole grid, as `change` is.
            // The cell's value was restored above, so it is the baseline.
            textAutosave(input, emit);
            inputs.push({ rowId: r.id, colId: c.id, input: input });
            td.appendChild(input);
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        // TTS slice 2: ONE control for the table, reading the filled cells in
        // reading order and skipping the empty ones. No single field to
        // outline, so the table carries it; typing in any cell stops it.
        if (TTS.responses === true) {
          var tableBar = ttsBar(table, 'your answer', function () {
            var out = [];
            inputs.forEach(function (entry) {
              if (ttsBlank(entry.input.value)) return;
              out.push(ttsSay(entry.input.__ttsName + ': '));
              out = out.concat(ttsTypedSegments(entry.input.value, entry.input));
              out.push(ttsSay('. '));
            });
            return out.length ? out : [ttsSay('No answer yet.')];
          }, table, table);
          inputs.forEach(function (entry) {
            var prior = entry.input.oninput;
            entry.input.oninput = function (event) {
              if (ttsActive && ttsActive.target.el === table) ttsStop();
              if (typeof prior === 'function') return prior.call(entry.input, event);
            };
          });
          wrap.appendChild(tableBar);
        }
        return wrap;
      }

      // FB slice 5 (docs/fill-in-blank-design.md): the sentence with its
      // blanks INLINE. The stem is split at its `[[id]]` markers (the schema
      // package's FILL_BLANK_MARKER_RE, copied); each text segment goes through
      // textWithAssets — emphasis, pictures, and the closing math pass, which
      // skips <select> / <input> (MATH_SKIP_TAGS) — and each marker becomes its
      // blank's control, numbered in stem order. The design-tool preview's
      // rule for odd stems: a marker naming no blank, and a repeated marker's
      // second occurrence, stay literal text; a blank no marker places (the
      // write boundary refuses one, an import might carry one) is still scored,
      // so it is rendered after the sentence, numbered last.
      //
      // A dropdown is a native <select> ("Choose…", then the options in the
      // teacher's order, D-6) — an <option> holds text only, so option math
      // shows as its source (v1, recorded in §Progress). A typed blank is an
      // inline text field on the same per-student spell-check gate as every
      // field the student types into; no math keypad (short text only, v1).
      //
      // Posting: the whole map of the blanks that hold an answer — a select on
      // change, a typed blank on change and through textAutosave (D-3 of the
      // autosave note). Nothing answered is the ABSENCE of a response (the
      // match rule); a student clearing every blank after something was saved
      // withdraws it (the multi-select rule). The ANSWERED mark waits for every
      // blank (the match rule, batch 0b slice 3). The client judges nothing:
      // the bundle carries no key.
      var FILL_BLANK_MARKER_RE = /\[\[([A-Za-z0-9_-]{1,40})\]\]/g;

      function fillBlankField(item, stem) {
        var wrap = document.createElement('div');
        wrap.className = 'fill-blank';
        var blanks = item.blanks || [];
        var byId = {};
        blanks.forEach(function (b) {
          if (b && typeof b.id === 'string') byId[b.id] = b;
        });
        function blankFor(id) {
          return Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : null;
        }

        // P-1: blank id → the saved option id or typed text. A saved option
        // that names nothing on screen leaves its select on "Choose…".
        var saved = savedFor(item);
        var savedAnswers = (saved && saved.answers && typeof saved.answers === 'object')
          ? saved.answers
          : null;
        function savedAnswer(id) {
          if (!savedAnswers || !Object.prototype.hasOwnProperty.call(savedAnswers, id)) return null;
          return typeof savedAnswers[id] === 'string' ? savedAnswers[id] : null;
        }

        // { id, kind, el, n } in number order.
        var controls = [];
        var hasPosted = !!savedAnswers;

        function valueOf(c) {
          var v = c.el.value;
          return (v === undefined || v === null) ? '' : String(v);
        }
        function filled(c) {
          return c.kind === 'dropdown' ? valueOf(c) !== '' : valueOf(c).trim() !== '';
        }
        function complete() {
          return controls.length > 0 && controls.every(filled);
        }

        function emit() {
          var answers = {};
          var any = false;
          controls.forEach(function (c) {
            if (!filled(c)) return;
            answers[c.id] = valueOf(c);
            any = true;
          });
          if (complete()) markAnswered(item.id); else markUnanswered(item.id);
          if (!any) {
            if (hasPosted) {
              hasPosted = false;
              withdraw(item.id);
            }
            return;
          }
          hasPosted = true;
          post(item.id, { type: 'fill_blank', answers: answers }, false);
        }

        // A typed blank grows with its text, within bounds, so a short answer
        // reads as a gap in the sentence and a long one is not clipped.
        function fit(input) {
          var len = String(input.value === undefined || input.value === null ? '' : input.value).length;
          input.style.width = Math.min(30, Math.max(8, len + 2)) + 'ch';
        }

        // FB-S2 (James, 2026-10-07 sitting): a dropdown blank is the page's
        // own pick-one control, not a native <select> — an <option> holds
        // plain text only, and teachers write emphasis and math in options. A
        // button in the sentence shows the pick (or "Choose…") rendered like
        // the stem; it opens a listbox of the options, also rendered, with
        // "Choose…" first so a pick can be taken back. The list is page
        // content, never a native popup. `button.value` is the picked option
        // id ('' for none) and `button.onchange()` posts — the interface the
        // select had, so posting, the mark, resume and read-aloud are the
        // same code. Keyboard: Down / Up on the button opens, Up / Down /
        // Home / End move, Enter / Space pick, Escape closes, Tab closes and
        // moves on, a letter jumps to the next option starting with it.
        function optionContent(text) {
          var span = document.createElement('span');
          span.appendChild(emphasisNodes(text || ''));
          renderMathIn(span);
          return span;
        }
        function clear(node) {
          while (node.firstChild) node.removeChild(node.firstChild);
        }

        function pickControl(blank, n, prior) {
          var uid = 'fb-' + item.id + '-' + blank.id;
          var host = document.createElement('span');
          host.className = 'fill-pick';
          // Named for VoiceOver through aria-labelledby; never shown or read
          // twice (the question's Speak skips the whole host).
          var label = document.createElement('span');
          label.className = 'fill-pick-label';
          label.id = uid + '-label';
          label.setAttribute('aria-hidden', 'true');
          label.appendChild(document.createTextNode('Blank ' + n));
          var button = document.createElement('button');
          button.type = 'button';
          button.className = 'fill-select';
          button.setAttribute('aria-haspopup', 'listbox');
          button.setAttribute('aria-expanded', 'false');
          var shown = document.createElement('span');
          shown.id = uid + '-value';
          button.appendChild(shown);
          button.setAttribute('aria-labelledby', label.id + ' ' + shown.id);
          var list = document.createElement('span');
          list.className = 'fill-list';
          list.id = uid + '-list';
          list.setAttribute('role', 'listbox');
          list.setAttribute('aria-labelledby', label.id);
          list.setAttribute('tabindex', '-1');
          list.hidden = true;
          button.setAttribute('aria-controls', list.id);

          var options = [{ id: '', text: 'Choose…' }].concat((blank.options || []).map(function (o) {
            return { id: o.id, text: o.text || '' };
          }));
          options.forEach(function (o, i) {
            var opt = document.createElement('span');
            opt.className = 'fill-option';
            opt.id = uid + '-o' + i;
            opt.setAttribute('role', 'option');
            opt.setAttribute('aria-selected', 'false');
            if (o.id === '') opt.appendChild(document.createTextNode(o.text));
            else opt.appendChild(optionContent(o.text));
            // Keep focus on the list while the pointer picks, so its blur is
            // a real "focus went elsewhere".
            opt.onmousedown = function (e) { if (e && e.preventDefault) e.preventDefault(); };
            opt.onclick = function () { choose(i); };
            list.appendChild(opt);
            o.el = opt;
          });
          // For read-aloud: the options as authored, "Choose…" included (id '').
          button.__options = options;

          function indexOf(id) {
            for (var i = 0; i < options.length; i++) if (options[i].id === id) return i;
            return -1;
          }
          var active = -1;
          function setActive(i) {
            active = Math.max(0, Math.min(options.length - 1, i));
            options.forEach(function (o, k) {
              o.el.className = k === active ? 'fill-option active' : 'fill-option';
            });
            list.setAttribute('aria-activedescendant', options[active].el.id);
            if (typeof options[active].el.scrollIntoView === 'function') {
              options[active].el.scrollIntoView({ block: 'nearest' });
            }
          }
          function render() {
            clear(shown);
            var at = indexOf(button.value);
            if (at <= 0) {
              shown.className = 'fill-select-value fill-select-empty';
              shown.appendChild(document.createTextNode('Choose…'));
            } else {
              shown.className = 'fill-select-value';
              shown.appendChild(optionContent(options[at].text));
            }
            options.forEach(function (o, k) {
              o.el.setAttribute('aria-selected', k === at && at > 0 ? 'true' : 'false');
            });
          }
          function isOpen() { return !list.hidden; }
          function open() {
            if (isOpen()) return;
            list.hidden = false;
            button.setAttribute('aria-expanded', 'true');
            list.style.left = '';
            list.style.right = '';
            // At 3X zoom a blank near the right edge would push the list past
            // the window (sideways scroll); open it leftwards instead.
            if (typeof list.getBoundingClientRect === 'function' && typeof window.innerWidth === 'number') {
              var r = list.getBoundingClientRect();
              if (r.right > window.innerWidth) { list.style.left = 'auto'; list.style.right = '0'; }
            }
            var at = indexOf(button.value);
            setActive(at === -1 ? 0 : at);
            list.focus();
          }
          function close(refocus) {
            if (!isOpen()) return;
            list.hidden = true;
            button.setAttribute('aria-expanded', 'false');
            list.removeAttribute('aria-activedescendant');
            if (refocus) button.focus();
          }
          function choose(i) {
            var next = options[i] ? options[i].id : button.value;
            var changed = next !== button.value;
            button.value = next;
            close(true);
            if (changed) button.onchange(); else render();
          }

          // A mousedown on the button while the list is open blurs the list
          // (closing it) before the click lands; remember that so the click
          // means "close", not "open again".
          var wasOpen = false;
          button.onmousedown = function () { wasOpen = isOpen(); };
          button.onclick = function () {
            if (wasOpen) { wasOpen = false; button.focus(); return; }
            if (isOpen()) close(true); else open();
          };
          button.onkeydown = function (e) {
            var k = e && e.key;
            if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Down' || k === 'Up') {
              if (e.preventDefault) e.preventDefault();
              open();
            }
          };
          list.onkeydown = function (e) {
            var k = e && e.key;
            var handled = true;
            if (k === 'ArrowDown' || k === 'Down') setActive(active + 1);
            else if (k === 'ArrowUp' || k === 'Up') setActive(active - 1);
            else if (k === 'Home') setActive(0);
            else if (k === 'End') setActive(options.length - 1);
            else if (k === 'Enter' || k === ' ' || k === 'Spacebar') choose(active);
            else if (k === 'Escape' || k === 'Esc') close(true);
            else if (k === 'Tab') { close(false); handled = false; }
            else if (typeof k === 'string' && k.length === 1 && /\S/.test(k)) {
              var want = k.toLowerCase();
              for (var step = 1; step <= options.length; step++) {
                var at = (active + step) % options.length;
                if (at === 0) continue;
                var plain = stripEmphasis(options[at].text).replace(/^[\s$\\{(]+/, '').toLowerCase();
                if (plain.charAt(0) === want) { setActive(at); break; }
              }
            } else handled = false;
            if (handled && e && e.preventDefault) {
              e.preventDefault();
              if (e.stopPropagation) e.stopPropagation();
            }
          };
          list.onblur = function () { close(false); };

          button.value = (prior !== null && indexOf(prior) > 0) ? prior : '';
          button.onchange = function () { render(); emit(); };
          render();

          host.appendChild(label);
          host.appendChild(button);
          host.appendChild(list);
          return { host: host, el: button };
        }

        function control(blank, n) {
          var el;
          var placedEl;
          var prior = savedAnswer(blank.id);
          if (blank.kind === 'dropdown') {
            var pick = pickControl(blank, n, prior);
            el = pick.el;
            placedEl = pick.host;
          } else {
            el = document.createElement('input');
            el.type = 'text';
            el.className = 'fill-text';
            el.autocomplete = 'off';
            el.autocapitalize = 'off';
            // The server refuses an answer over 500 characters (slice 1).
            el.maxLength = 500;
            el.spellcheck = !!ACCOMMODATIONS.spell_check;
            if (prior !== null) el.value = prior;
            fit(el);
            el.oninput = function () { fit(el); };
            el.onchange = emit;
            // After the restore, so the saved text is the baseline (D-3).
            textAutosave(el, emit);
            el.setAttribute('aria-label', 'Blank ' + n);
            placedEl = el;
          }
          // Read-aloud of the question says the gap, never what fills it —
          // the student's own answer is `tts_student_responses` (below).
          placedEl.__ttsBlank = 'blank ' + n;
          controls.push({ id: blank.id, kind: blank.kind === 'dropdown' ? 'dropdown' : 'text', el: el, n: n });
          return placedEl;
        }

        // FB-S1 (2026-10-07 sitting): the sentence is rendered WHOLE, with
        // each placed marker swapped for a private-use sentinel, and the
        // sentinels are then replaced by the controls. Splitting the stem at
        // the markers first (slice 5) cut emphasis that spans a blank in two —
        // `**[[b1]]**` or `_the [[b1]] side_` printed literal `**` / `_`. Now
        // a control inside bold or italic text sits inside that <strong> /
        // <em>. A sentinel that lands inside a formula (a marker written
        // inside `$…$`) never surfaces as a text node; that blank is rendered
        // after the sentence like an unplaced one, so it is still answerable.
        var SENTINEL = '';
        var text = (typeof item.stem === 'string' ? item.stem : '').split(SENTINEL).join('');
        var placed = {};
        var order = [];
        var marked = text.replace(FILL_BLANK_MARKER_RE, function (whole, id) {
          var blank = blankFor(id);
          // Literal: a marker naming no blank, or a repeat, stays as written.
          if (!blank || placed[blank.id] === true) return whole;
          placed[blank.id] = true;
          order.push(blank);
          return SENTINEL;
        });
        var sentence = textWithAssets(marked, { caption: '' });
        var n = 0;
        var inSentence = {};
        (function substitute(node) {
          var kids = node.childNodes || [];
          for (var i = 0; i < kids.length; i++) {
            var kid = kids[i];
            if (kid.nodeType === 3) {
              var raw = kid.textContent || '';
              if (raw.indexOf(SENTINEL) === -1) continue;
              var frag = document.createDocumentFragment();
              var parts = raw.split(SENTINEL);
              for (var p = 0; p < parts.length; p++) {
                if (parts[p]) frag.appendChild(document.createTextNode(parts[p]));
                if (p < parts.length - 1 && n < order.length) {
                  var b = order[n];
                  n += 1;
                  inSentence[b.id] = true;
                  frag.appendChild(control(b, n));
                }
              }
              var added = frag.childNodes.length;
              node.replaceChild(frag, kid);
              i += added - 1;
            } else if (kid.nodeType === 1) {
              if ((' ' + (kid.className || '') + ' ').indexOf(' katex ') !== -1) continue;
              substitute(kid);
            }
          }
        })(sentence);
        stem.appendChild(sentence);
        order.forEach(function (b) {
          if (inSentence[b.id] !== true) placed[b.id] = false;
        });

        blanks.forEach(function (b) {
          if (!b || typeof b.id !== 'string' || placed[b.id] === true) return;
          placed[b.id] = true;
          n += 1;
          var line = document.createElement('p');
          line.className = 'fill-unplaced';
          line.appendChild(document.createTextNode('Blank ' + n + ': '));
          line.appendChild(control(b, n));
          wrap.appendChild(line);
        });

        // The server marks ANY saved response answered; here the mark means
        // "every blank", so a restored partial answer starts unmarked.
        if (ANSWERED[item.id] === true && !complete()) delete ANSWERED[item.id];

        // TTS slice 2: ONE "Read my answer" for the item, reading each
        // answered blank in number order — a pick as its option text, a typed
        // blank as typed (highlighted in the mirror over that field). Typing
        // in any blank stops it, as a table cell does.
        if (TTS.responses === true) {
          var bar = ttsBar(stem, 'your answer', function () {
            var out = [];
            controls.forEach(function (c) {
              if (!filled(c)) return;
              out.push(ttsSay('Blank ' + c.n + ': '));
              if (c.kind === 'dropdown') {
                var picked = null;
                (c.el.__options || []).forEach(function (o) {
                  if (o.id !== '' && o.id === c.el.value) picked = o;
                });
                out = out.concat(ttsLoose(picked ? stripEmphasis(picked.text) : ''));
              } else {
                out = out.concat(ttsTypedSegments(c.el.value, c.el));
              }
              out.push(ttsSay('. '));
            });
            return out.length ? out : [ttsSay('No answer yet.')];
          }, stem, stem);
          controls.forEach(function (c) {
            if (c.kind !== 'text') return;
            var priorInput = c.el.oninput;
            c.el.oninput = function (event) {
              if (ttsActive && ttsActive.target.el === stem) ttsStop();
              if (typeof priorInput === 'function') return priorInput.call(c.el, event);
            };
          });
          wrap.appendChild(bar);
        }
        // For the question's Speak (ttsOptionSegments).
        wrap.__fillControls = controls;
        return wrap;
      }

      function unsupported(kind) {
        var p = document.createElement('p');
        p.className = 'unsupported';
        p.textContent = 'This item type (' + kind + ') is not available yet.';
        return p;
      }

      function answerFor(item) {
        switch (item.type) {
          case 'multiple_choice_single': return choiceList(item, false);
          case 'multiple_choice_multi': return choiceList(item, true);
          case 'short_text': return shortTextField(item);
          case 'essay': return essayField(item);
          case 'match': return matchField(item);
          case 'order': return orderField(item);
          case 'hotspot': return hotspotField(item);
          case 'drawing_upload': return drawingField(item);
          case 'table': return tableField(item);
          // Row DC (D-9): drawn by the graphing bundle once the page is built.
          case 'graph': return graphField(item);
          default: return unsupported(item.type);
        }
      }

      // The host resolves an item id back to its rendered block so it can
      // report an upload result to the right one.
      var BLOCKS = {};
      // Security slice 1 (2026-09-15): the host is about to take the page
      // down after a session end that is not a hand-in. An essay or short
      // text posts only on `change`, which fires on blur — so blur whatever
      // has focus, and flush every dirty drawing, before the view goes away.
      window.__secureTestFlushInput = function () {
        var a = document.activeElement;
        if (a && typeof a.blur === 'function') a.blur();
        // Autosave (D-3): the blur above posts the FOCUSED field through its
        // `change`; this saves a field that is dirty with focus elsewhere.
        flushAllText();
        flushAllDrawings();
        return true;
      };
      window.__secureTestDrawingResult = function (itemId, ok) {
        var block = BLOCKS[itemId];
        if (block && block.__drawingSaved) block.__drawingSaved(ok);
        // A drawing counts as answered once the host says the bytes are stored.
        if (ok) markAnswered(itemId);
      };

      // Slice 73: handing the test in. Its own channel, like drawings, because
      // the page cannot reach the network and the host has to make the call and
      // then clear the local queue.
      function buildFinish() {
        var wrap = document.createElement('div');
        wrap.className = 'finish';

        var button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Finish and hand in';

        var status = document.createElement('p');
        status.className = 'finish-status';

        button.onclick = function () {
          button.disabled = true;
          // TTS slice 1: handing in ends the reading (the host stops too).
          ttsStop();
          // STT slice 3: and the listening, saving what it inserted.
          sttStop();
          // Auto-save flush point (D-8), BEFORE the submit goes: a drawing
          // changed in the last five seconds would otherwise be handed in
          // unsaved. The host's upload gate is the other half — it holds the
          // submit until the bytes these posts start have landed.
          flushAllDrawings();
          // Offline, no __secureTestSubmitResult will ever arrive: the
          // hand-in completes here, so the label says so and the button stays
          // disabled as it would after a confirmed hand-in. The post still
          // goes, for the host's "submit ignored" log line.
          status.textContent = OFFLINE_MODE
            ? 'Finished. Offline mode: nothing was sent to a server.'
            : 'Handing in…';
          try {
            window.webkit.messageHandlers.submit.postMessage({ confirm: true });
          } catch (e) {
            button.disabled = false;
            status.textContent = 'Could not hand in. Tell your teacher.';
          }
        };

        wrap.appendChild(button);
        wrap.appendChild(status);

        window.__secureTestSubmitResult = function (ok) {
          if (ok) {
            // Left disabled on success: handing in is not something to undo by
            // pressing the button again.
            // Ending-session race (2026-10-24): no way home from HERE. The
            // secure session is still ending; a student who left now could
            // join another test under it, and its DID END threw them out of
            // that one. The host replaces this page at DID END with the
            // results page or the handed-in page (RD-1), whose button goes
            // home with the session down.
            status.textContent = 'Handed in. Finishing your secure session…';
          } else {
            button.disabled = false;
            status.textContent = 'Could not hand in. Tell your teacher.';
          }
        };
        return wrap;
      }

      // Client paging (docs/client-paging-design.md, D-1): only an explicit
      // "paged" pages. Anything else — absent, or a value this build has not
      // heard of — is the one scrolling page, and that path builds the same
      // tree it did before the flag existed.
      var PAGED = !!(BUNDLE && BUNDLE.layout === 'paged');

      // CBA page flow (P-1): the test-level "Before you begin" text. Absent
      // or blank — every bundle before the field — is no instructions at all,
      // and both builds below are then exactly what they were.
      var INSTRUCTIONS = BUNDLE && typeof BUNDLE.instructions === 'string' && BUNDLE.instructions.trim()
        ? BUNDLE.instructions
        : '';

      // Multi-source stimulus slice 4: `side_by_side` is two columns only when
      // there is room for them. Read ONCE, at build time — re-paging on a
      // resize would rebuild the tree and take unsaved typing and unsaved
      // strokes with it, and the client is fullscreen by default (batch 4,
      // S-8). Narrower than the threshold the set behaves exactly like
      // own_page; the two-column body itself collapses in CSS if the window is
      // dragged smaller after the build. `__forceWide` is the test harness's
      // hook — JavaScriptCore has no window metrics at all.
      var LAYOUT_MIN_WIDE_PX = 1100;
      var WIDE = typeof window.__forceWide === 'boolean'
        ? window.__forceWide
        : (typeof window.innerWidth === 'number' ? window.innerWidth >= LAYOUT_MIN_WIDE_PX : true);

      var root = document.getElementById('items');

      // Time limit (docs/time-limit-and-unfinished-attempts-design.md, D-3):
      // the countdown strip, first thing under the heading, above everything
      // the page builds afterwards — so it stays put through every page turn.
      //
      // The PAGE decides whether there is a strip at all (the bundle carries
      // the deadline); the HOST owns the clock and pushes the text in through
      // `window.__timeLimit.update` once a second, the same shape as
      // `__secureTestSubmitResult`. Nothing here reads a clock: a page that
      // counted for itself would be a second, disagreeing timer, and the one
      // that matters is the host's, which is offset from the server's.
      var timeStrip = null;
      var timeValue = null;
      var timeHidden = false;

      function buildTimeLimit() {
        var strip = document.createElement('div');
        strip.className = 'time-limit';
        // role=status without a live region: the host rewrites this every
        // second, and announcing each rewrite would talk over the question.
        strip.setAttribute('role', 'status');
        strip.setAttribute('aria-live', 'off');
        var label = document.createElement('span');
        label.className = 'time-limit-label';
        label.textContent = 'Time left';
        var value = document.createElement('span');
        value.className = 'time-limit-value';
        value.textContent = '—';
        var hide = document.createElement('button');
        hide.type = 'button';
        hide.className = 'time-limit-hide';
        hide.textContent = '×';
        hide.setAttribute('aria-label', 'Hide the timer');
        hide.onclick = function () {
          // D-3: hidden for the rest of the attempt. The host is told so it can
          // stop pushing text — it keeps counting, and the notices and the end
          // of the session at zero are not the student's to switch off.
          timeHidden = true;
          strip.setAttribute('hidden', '');
          try {
            window.webkit.messageHandlers.timer.postMessage({ dismiss: true });
          } catch (e) {}
        };
        strip.appendChild(label);
        strip.appendChild(value);
        strip.appendChild(hide);
        timeStrip = strip;
        timeValue = value;
        return strip;
      }

      window.__timeLimit = {
        update: function (text, danger) {
          if (timeHidden) return;
          // EX-1 (2026-09-23): an UNTIMED attempt can gain a deadline mid-test
          // (a teacher's Extend time, reported by the peek poll). The page
          // built no strip for it, so the first push builds one, in the same
          // place the build would have put it.
          if (!timeValue) root.insertBefore(buildTimeLimit(), root.firstChild);
          timeValue.textContent = String(text);
          timeStrip.className = danger ? 'time-limit danger' : 'time-limit';
        },
        // No time limit (2026-09-24): the teacher removed this attempt's
        // limit mid-test (reported by the peek poll). The strip leaves the
        // page, and both references reset so a later `update` — the teacher
        // setting a deadline again — builds a fresh one in the same place.
        // `timeHidden` is left as it is: the student's "hide the timer" choice
        // carries over, as it does across an EX-1 deadline change.
        remove: function () {
          if (timeStrip && timeStrip.parentNode) timeStrip.parentNode.removeChild(timeStrip);
          timeStrip = null;
          timeValue = null;
        }
      };

      if (BUNDLE && BUNDLE.time_limit_ends_at) root.appendChild(buildTimeLimit());

      // Offline path (James, 2026-08-28, follow-up to finding 8.5): a standing
      // notice under the heading, because MC / short-text / essay answers
      // carry no status label of their own and would otherwise show no
      // offline signal at all.
      if (OFFLINE_MODE) {
        var offlineNotice = document.createElement('p');
        offlineNotice.className = 'offline-notice';
        offlineNotice.textContent = 'Offline mode: answers are not saved to a server.';
        root.appendChild(offlineNotice);
      }
      // TTS slice 1: one speed control for the page, under the heading with
      // the time strip, so it stays put through every page turn.
      if (TTS_ON) root.appendChild(ttsRateControl());
      // STT slice 3: the pre-flight before lockdown did not come back ready
      // for a student who is granted speech-to-text.
      if (STT === 'unavailable') {
        var sttNotice = document.createElement('p');
        sttNotice.className = 'stt-notice';
        sttNotice.setAttribute('role', 'status');
        sttNotice.textContent = 'Speech-to-text isn\u2019t available on this Mac \u2014 tell your teacher.';
        root.appendChild(sttNotice);
      }
      var setAtFirst = {};   // item id → set that opens there
      var setOfItem = {};    // item id → set it belongs to
      var indexOf = {};
      ITEMS.forEach(function (item, i) { indexOf[item.id] = i; });
      SETS.forEach(function (set) {
        var members = (set.item_ids || []).filter(function (id) {
          return Object.prototype.hasOwnProperty.call(indexOf, id);
        });
        if (members.length === 0) return;
        members.sort(function (a, b) { return indexOf[a] - indexOf[b]; });
        set.__first = indexOf[members[0]];
        set.__last = indexOf[members[members.length - 1]];
        setAtFirst[members[0]] = set;
        members.forEach(function (id) { setOfItem[id] = set; });
      });

      // Passage highlighting slice 2 (docs/passage-highlighting-design.md,
      // decisions 5.2–5.6; mouse only — the sentence cursor is slice 3).
      //
      // With ALLOW_HIGHLIGHTING, every stimulus body and source body opts in
      // to text selection (`.st-highlightable`) and nothing else does. A
      // non-empty selection that starts and ends inside ONE such passage
      // shows one floating "Highlight" button under it; pressing it wraps the
      // selected text in `mark.st-mark` elements. Clicking a mark removes that
      // mark; "Clear highlights" on the passage removes them all. Page memory
      // only (5.2): nothing is posted, stored or sent to the host. Copy stays
      // governed by ALLOW_CLIPBOARD's handlers above.
      //
      // The spike's three build details (2026-10-14):
      // - boundary POINTS decide what is marked, not their containers — a
      //   selection may start or end on an element (offset = a child index),
      //   and only the text between the two points is wrapped (hlLocate);
      // - a passage is `white-space: pre-line`, so one text node can hold
      //   several paragraphs: a mark never crosses a blank line (hlWrapText);
      // - rendered math is one unit, wrapped whole when any of it is
      //   selected, never split inside KaTeX (hlIsMath).
      //
      // The wrapping functions take explicit (node, offset) points rather
      // than a live Selection, so the JSC harness can drive them; each
      // passage body carries `__hlMark(startNode, startOffset, endNode,
      // endOffset)` for that.
      var hlButton = null;    // the one floating "Highlight" button
      var hlPending = null;   // { body, sn, so, en, eo } — what it would mark
      var hlWired = false;
      var HL_SKIP_TAGS = {
        textarea: true, input: true, select: true, script: true, style: true,
        canvas: true, button: true
      };

      function hlHasClass(node, cls) {
        return !!node && node.nodeType === 1 &&
          (' ' + (node.className || '') + ' ').indexOf(' ' + cls + ' ') !== -1;
      }

      function hlTag(node) { return String((node && node.nodeName) || '').toLowerCase(); }

      // Rendered math: the math pass's wrapper (it carries `__tex`) or any
      // KaTeX element.
      function hlIsMath(node) {
        return !!node && node.nodeType === 1 &&
          (typeof node.__tex === 'string' || hlHasClass(node, 'katex') || hlHasClass(node, 'katex-display'));
      }

      function hlIsMark(node) {
        return !!node && node.nodeType === 1 && hlTag(node) === 'mark' && hlHasClass(node, 'st-mark');
      }

      // The opted-in passage body a node sits in (itself included), or null.
      function hlPassageOf(node) {
        for (var at = node; at; at = at.parentNode) {
          if (at.__hlPassage === true) return at;
        }
        return null;
      }

      // The nearest ancestor (itself included) below `body` that passes
      // `test`, or the OUTERMOST one when `outermost` is set.
      function hlAncestor(node, body, test, outermost) {
        var found = null;
        for (var at = node; at && at !== body; at = at.parentNode) {
          if (test(at)) {
            found = at;
            if (!outermost) return found;
          }
        }
        return found;
      }

      // The passage as units in document order — each text node, and each
      // rendered formula as ONE unit of length 1 — with the two boundary
      // points placed on that order as { u: unit index, k: offset in it }.
      // An element point (node, n) sits before its n-th child, i.e. before
      // every unit inside or after that child; a point inside a formula
      // covers the formula (its start before it, its end after it). A point
      // the walk never meets keeps u undefined and marks nothing.
      function hlLocate(body, points) {
        var units = [];
        function placeAt(node, index) {
          points.forEach(function (p) {
            if (p.u === undefined && p.node === node && p.offset === index) {
              p.u = units.length;
              p.k = 0;
            }
          });
        }
        (function walk(node) {
          var kids = node.childNodes || [];
          for (var i = 0; i < kids.length; i++) {
            placeAt(node, i);
            var n = kids[i];
            if (n.nodeType === 3) {
              points.forEach(function (p) {
                if (p.u === undefined && p.node === n) { p.u = units.length; p.k = p.offset; }
              });
              units.push({ node: n, math: false, length: String(n.textContent || '').length });
            } else if (n.nodeType === 1) {
              if (hlIsMath(n)) {
                points.forEach(function (p) {
                  if (p.u === undefined && typeof n.contains === 'function' && n.contains(p.node)) {
                    p.u = units.length;
                    p.k = p.end ? 1 : 0;
                  }
                });
                units.push({ node: n, math: true, length: 1 });
                continue;
              }
              if (HL_SKIP_TAGS[hlTag(n)] === true) continue;
              walk(n);
            }
          }
          placeAt(node, kids.length);
        })(body);
        units.forEach(function (unit) {
          unit.inMark = !!hlAncestor(unit.node, body, hlIsMark, false);
        });
        return units;
      }

      function hlNewMark() {
        var mark = document.createElement('mark');
        mark.className = 'st-mark';
        return mark;
      }

      // Wraps [a, b) of one text node: one mark per paragraph — a blank line
      // (two line breaks, spaces between allowed) is left unmarked between
      // them, and whitespace at either end of a piece stays outside its mark.
      // Returns how many marks were made.
      function hlWrapText(textNode, a, b) {
        var text = String(textNode.textContent || '');
        a = Math.max(0, Math.min(a, text.length));
        b = Math.max(a, Math.min(b, text.length));
        var pieces = [];
        var push = function (from, to) {
          while (from < to && /\s/.test(text.charAt(from))) from += 1;
          while (to > from && /\s/.test(text.charAt(to - 1))) to -= 1;
          if (to > from) pieces.push([from, to]);
        };
        var breakRe = /\n[ \t]*\n/g;
        var slice = text.slice(a, b);
        var at = 0, m;
        while ((m = breakRe.exec(slice)) !== null) {
          push(a + at, a + m.index);
          at = m.index + m[0].length;
        }
        push(a + at, b);
        if (!pieces.length || !textNode.parentNode) return 0;
        var frag = document.createDocumentFragment();
        var cursor = 0;
        pieces.forEach(function (piece) {
          if (piece[0] > cursor) frag.appendChild(document.createTextNode(text.slice(cursor, piece[0])));
          var mark = hlNewMark();
          mark.appendChild(document.createTextNode(text.slice(piece[0], piece[1])));
          frag.appendChild(mark);
          cursor = piece[1];
        });
        if (cursor < text.length) frag.appendChild(document.createTextNode(text.slice(cursor)));
        textNode.parentNode.replaceChild(frag, textNode);
        return pieces.length;
      }

      // A formula is marked whole: one mark around the math pass's wrapper.
      function hlWrapWhole(el) {
        var parent = el.parentNode;
        if (!parent) return 0;
        var mark = hlNewMark();
        parent.insertBefore(mark, el);
        mark.appendChild(el);
        return 1;
      }

      // Marks the text between two boundary points of one passage. Text that
      // is already marked is left as it is (no mark inside a mark).
      function hlWrap(body, sn, so, en, eo) {
        if (!body || !sn || !en) return 0;
        var s = { node: sn, offset: so, end: false };
        var e = { node: en, offset: eo, end: true };
        var units = hlLocate(body, [s, e]);
        if (s.u === undefined || e.u === undefined) return 0;
        var made = 0;
        for (var i = s.u; i <= e.u && i < units.length; i++) {
          var unit = units[i];
          if (unit.inMark) continue;
          var a = i === s.u ? s.k : 0;
          var b = i === e.u ? e.k : unit.length;
          if (a >= b) continue;
          made += unit.math ? hlWrapWhole(unit.node) : hlWrapText(unit.node, a, b);
        }
        hlRefreshClear(body);
        return made;
      }

      // Adjacent text nodes among `parent`'s children become one, and empty
      // ones go — Node.normalize() on the one level an unwrap touched, done
      // by hand so the harness's DOM and WebKit's behave alike.
      function hlNormalize(parent) {
        var kids = parent.childNodes || [];
        var i = 0;
        while (i < kids.length) {
          var n = kids[i];
          if (n.nodeType === 3) {
            var next = n.nextSibling;
            if (next && next.nodeType === 3) {
              n.textContent = String(n.textContent || '') + String(next.textContent || '');
              parent.removeChild(next);
              continue;
            }
            if (String(n.textContent || '') === '') {
              parent.removeChild(n);
              continue;
            }
          }
          i += 1;
        }
      }

      function hlUnwrap(mark) {
        var parent = mark && mark.parentNode;
        if (!parent) return;
        while ((mark.childNodes || []).length) parent.insertBefore(mark.childNodes[0], mark);
        parent.removeChild(mark);
        hlNormalize(parent);
      }

      function hlMarksIn(body) {
        var out = [];
        (function walk(node) {
          var kids = node.childNodes || [];
          for (var i = 0; i < kids.length; i++) {
            if (kids[i].nodeType !== 1) continue;
            if (hlIsMark(kids[i])) out.push(kids[i]);
            else walk(kids[i]);
          }
        })(body);
        return out;
      }

      // H-3: "Clear highlights" lives in the passage's control row beside
      // "Highlight mode" (hlPlaceToggle) and is always there. With no marks it
      // is disabled — so neither focusable nor pressable — aria-hidden, and
      // invisible by CSS; the row keeps its height, so the passage text never
      // moves when the first mark comes or the last one goes. Only that
      // passage's marks are cleared.
      function hlRefreshClear(body) {
        if (!body.__hlClear) hlPlaceToggle(body);
        var clear = body.__hlClear;
        if (!clear) return;
        var any = hlMarksIn(body).length > 0;
        clear.disabled = !any;
        if (any) {
          clear.removeAttribute('disabled');
          clear.removeAttribute('aria-hidden');
        } else {
          // A Clear that just emptied the passage hands focus to its
          // neighbour rather than to nowhere.
          if (document.activeElement === clear && body.__hlToggle &&
              typeof body.__hlToggle.focus === 'function') body.__hlToggle.focus();
          clear.setAttribute('disabled', '');
          clear.setAttribute('aria-hidden', 'true');
        }
      }

      function hlClearAll(body) {
        hlMarksIn(body).forEach(hlUnwrap);
        hlRefreshClear(body);
      }

      function hlSelection() {
        if (typeof window.getSelection !== 'function') return null;
        var sel = window.getSelection();
        if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
        return sel;
      }

      // A click on a mark removes that mark — unless the click ended a drag
      // that made a selection, which is the student selecting, not removing.
      function hlMarkClicked(body, event) {
        if (hlSelection()) return;
        var mark = hlAncestor(event && event.target, body, hlIsMark, false);
        if (!mark) return;
        hlUnwrap(mark);
        hlRefreshClear(body);
      }

      function hlHide() {
        hlPending = null;
        if (hlButton) hlButton.setAttribute('hidden', '');
      }

      function hlApply() {
        var p = hlPending;
        hlHide();
        if (!p || typeof p.body.contains !== 'function' ||
            !p.body.contains(p.sn) || !p.body.contains(p.en)) return;
        hlWrap(p.body, p.sn, p.so, p.en, p.eo);
        if (typeof window.getSelection === 'function') {
          var sel = window.getSelection();
          if (sel && typeof sel.removeAllRanges === 'function') sel.removeAllRanges();
        }
      }

      function hlButtonEl() {
        if (hlButton) return hlButton;
        hlButton = document.createElement('button');
        hlButton.type = 'button';
        hlButton.className = 'st-highlight-button';
        hlButton.textContent = 'Highlight';
        hlButton.setAttribute('hidden', '');
        // Pressing the button must not collapse the selection it acts on.
        hlButton.onmousedown = function (event) {
          if (event && typeof event.preventDefault === 'function') event.preventDefault();
        };
        hlButton.onclick = hlApply;
        if (document.body) document.body.appendChild(hlButton);
        return hlButton;
      }

      // After a mouse-up: the selection, if it lies inside one passage, gets
      // the button under it; anything else hides it.
      function hlFromSelection() {
        var sel = hlSelection();
        if (!sel) { hlHide(); return; }
        var range = sel.getRangeAt(0);
        var body = range ? hlPassageOf(range.startContainer) : null;
        if (!body || hlPassageOf(range.endContainer) !== body) { hlHide(); return; }
        if (typeof sel.toString === 'function' && !String(sel.toString()).trim()) { hlHide(); return; }
        hlPending = {
          body: body,
          sn: range.startContainer, so: range.startOffset,
          en: range.endContainer, eo: range.endOffset
        };
        var button = hlButtonEl();
        // Shown first, so it has a size to place by.
        button.removeAttribute('hidden');
        if (typeof range.getBoundingClientRect === 'function') {
          var rect = range.getBoundingClientRect();
          var sx = typeof window.scrollX === 'number' ? window.scrollX : 0;
          var sy = typeof window.scrollY === 'number' ? window.scrollY : 0;
          var spot = hlButtonSpot(rect,
            { width: typeof window.innerWidth === 'number' ? window.innerWidth : 0 },
            { width: button.offsetWidth > 0 ? button.offsetWidth : 120,
              height: button.offsetHeight > 0 ? button.offsetHeight : 30 });
          button.style.left = (spot.left + sx) + 'px';
          button.style.top = (spot.top + sy) + 'px';
        }
      }

      // H-5: where the Highlight button goes, in viewport coordinates. Above
      // the selection's first line, its bottom edge 6px over the selection's
      // top, so it never covers the next line (at 3X zoom it did); when that
      // would leave the top of the viewport, under the last line instead.
      // Horizontally at the selection's left, kept inside the viewport.
      function hlButtonSpot(rect, viewport, size) {
        var top = rect.top - 6 - size.height;
        var above = top >= 0;
        if (!above) top = rect.bottom + 6;
        var left = rect.left;
        if (viewport.width > 0) left = Math.min(left, viewport.width - size.width - 4);
        return { left: Math.max(0, left), top: top, above: above };
      }

      function hlWire() {
        if (hlWired) return;
        hlWired = true;
        if (typeof document.addEventListener !== 'function') return;
        document.addEventListener('mouseup', function () { setTimeout(hlFromSelection, 0); });
        document.addEventListener('selectionchange', function () { if (!hlSelection()) hlHide(); });
        // The button is placed in page coordinates; a scrolled panel or
        // column would leave it beside the wrong words.
        document.addEventListener('scroll', function () { hlHide(); }, true);
      }

      function hlOptIn(body) {
        body.className += ' st-highlightable';
        body.__hlPassage = true;
        body.__hlMark = function (sn, so, en, eo) { return hlWrap(body, sn, so, en, eo); };
        body.onclick = function (event) { hlMarkClicked(body, event); };
        body.onkeydown = function (event) { return hlModeKey(body, event); };
        body.onblur = function () { hlLeaveMode(body, false); };
        body.__hlSentences = function () {
          var units = hlLocate(body, []);
          return hlSplitSentences(hlLinearText(units)).map(function (s) {
            return hlRangeText(units, s[0], s[1], false);
          });
        };
        // The two pure layout rules (H-2, H-5), reachable by the JSC harness.
        body.__hlLineBoxes = hlLineBoxes;
        body.__hlButtonSpot = hlButtonSpot;
        body.__hlCurrent = function () {
          if (!body.__hlMode) return null;
          var units = hlLocate(body, []);
          var s = hlSplitSentences(hlLinearText(units))[body.__hlIndex];
          return s ? hlRangeText(units, s[0], s[1], false) : null;
        };
        hlWire();
      }

      // Passage highlighting slice 3 (docs/passage-highlighting-design.md,
      // keyboard model (b), James 2026-10-14): the sentence cursor.
      //
      // Each highlightable passage with text gets a "Highlight mode" toggle
      // just above it (aria-pressed). Pressing it focuses the passage itself
      // (tabindex -1 while the mode lasts) on its FIRST sentence: Down / Right
      // and Up / Left move by sentence, Home / End go to the ends, Space or
      // Enter marks the current sentence — or, when every letter of it is
      // already marked, removes the marks over it — and Escape leaves the
      // mode with focus back on the toggle. Tab, a click elsewhere or a page
      // turn moves focus out of the passage, and the blur leaves the mode.
      // The keys the mode uses stop at the passage (preventDefault +
      // stopPropagation); every other key, and every key outside the mode,
      // passes untouched. The marks are slice 2's: hlWrap with explicit
      // boundary points, so they split at blank lines and take a formula
      // whole. Nothing is posted or stored (5.2).
      //
      // VoiceOver hears the mode through one polite live region: the
      // instruction and the first sentence on entering, each sentence (led by
      // "Highlighted: " / "Partly highlighted: ") on every move, and
      // "Highlighted" / "Highlight removed" on Space. The current sentence is
      // drawn as focus-ring boxes over its line rectangles (a Range's client
      // rects), inside the passage so they scroll with it.
      //
      // Sentences (hlSplitSentences) are found in the passage's linear text —
      // its text nodes in order, each formula one placeholder character, so a
      // formula always sits inside a sentence. A sentence ends after . ! or ?
      // (with any further . ! ? and closing quotes / brackets) when whitespace
      // or the end of the text follows, and at a blank line. Limits, kept on
      // purpose: a decimal (3.5) never splits, nor do a few abbreviations
      // (Mr. Mrs. Ms. Dr. Prof. St. Jr. Sr. vs. e.g. i.e.); an initial
      // ("J. K."), an ellipsis followed by a space or any other abbreviation
      // DOES split, and a single line break (a heading line, a poem's lines)
      // does not.
      var hlActive = null;   // the passage in Highlight mode, or null
      var hlLive = null;     // the one polite live region
      var HL_PLACEHOLDER = '￼';
      var HL_ABBREVIATIONS = {
        mr: true, mrs: true, ms: true, dr: true, prof: true, st: true,
        jr: true, sr: true, vs: true, 'e.g': true, 'i.e': true
      };
      var HL_INSTRUCTION = 'Highlight mode. Arrow keys move by sentence, Space highlights, Escape leaves.';

      // [start, end) pairs over `text`, each trimmed of edge whitespace.
      function hlSplitSentences(text) {
        var out = [];
        var n = text.length;
        var start = 0;
        var push = function (a, b) {
          while (a < b && /\s/.test(text.charAt(a))) a += 1;
          while (b > a && /\s/.test(text.charAt(b - 1))) b -= 1;
          if (b > a) out.push([a, b]);
        };
        var i = 0;
        while (i < n) {
          var c = text.charAt(i);
          if (c === '\n') {
            var blank = /^\n[ \t]*\n/.exec(text.slice(i, i + 64));
            if (blank) {
              push(start, i);
              i += blank[0].length;
              start = i;
              continue;
            }
          }
          if (c === '.' || c === '!' || c === '?') {
            var j = i + 1;
            while (j < n && /[.!?]/.test(text.charAt(j))) j += 1;
            var single = j === i + 1;
            while (j < n && /["'”’)\]]/.test(text.charAt(j))) j += 1;
            if (j >= n || /\s/.test(text.charAt(j))) {
              var word = /([A-Za-z.]+)$/.exec(text.slice(start, i));
              var abbreviation = c === '.' && single && word &&
                HL_ABBREVIATIONS[word[1].toLowerCase()] === true;
              if (!abbreviation) {
                push(start, j);
                start = j;
              }
            }
            i = j;
            continue;
          }
          i += 1;
        }
        push(start, n);
        return out;
      }

      // The passage's units as one string, a formula as one placeholder.
      function hlLinearText(units) {
        return units.map(function (unit) {
          return unit.math ? HL_PLACEHOLDER : String(unit.node.textContent || '');
        }).join('');
      }

      // What a formula reads as: KaTeX's MathML half (the HTML half repeats
      // it), else its whole text.
      function hlMathText(node) {
        var found = null;
        (function walk(n) {
          var kids = n.childNodes || [];
          for (var i = 0; i < kids.length && !found; i++) {
            if (hlHasClass(kids[i], 'katex-mathml')) found = kids[i];
            else if (kids[i].nodeType === 1) walk(kids[i]);
          }
        })(node);
        return String((found || node).textContent || '');
      }

      // The text of [s, e) of the linear text; `spoken` collapses whitespace.
      function hlRangeText(units, s, e, spoken) {
        var out = '';
        var at = 0;
        units.forEach(function (unit) {
          var from = at, to = at + unit.length;
          at = to;
          if (to <= s || from >= e) return;
          if (unit.math) { out += hlMathText(unit.node); return; }
          out += String(unit.node.textContent || '').slice(Math.max(s, from) - from, Math.min(e, to) - from);
        });
        return spoken ? out.replace(/\s+/g, ' ').trim() : out;
      }

      // The (node, offset) a linear offset falls on, as hlWrap takes it — a
      // formula is passed as itself (hlLocate covers it whole).
      function hlPointAt(units, offset, isEnd) {
        var at = 0;
        for (var i = 0; i < units.length; i++) {
          var unit = units[i];
          var from = at, to = at + unit.length;
          at = to;
          if (unit.length === 0) continue;
          var inside = isEnd ? (offset > from && offset <= to) : (offset >= from && offset < to);
          if (!inside) continue;
          return unit.math ? { node: unit.node, offset: 0 } : { node: unit.node, offset: offset - from };
        }
        return null;
      }

      function hlWrapLinear(body, s, e) {
        if (e <= s) return 0;
        var units = hlLocate(body, []);
        var a = hlPointAt(units, s, false), b = hlPointAt(units, e, true);
        if (!a || !b) return 0;
        return hlWrap(body, a.node, a.offset, b.node, b.offset);
      }

      // 'all' when every non-space character of [s, e) is marked, 'some',
      // or 'none'.
      function hlMarkState(units, s, e) {
        var marked = 0, plain = 0, at = 0;
        units.forEach(function (unit) {
          var from = at, to = at + unit.length;
          at = to;
          if (to <= s || from >= e) return;
          var text = unit.math ? HL_PLACEHOLDER
            : String(unit.node.textContent || '').slice(Math.max(s, from) - from, Math.min(e, to) - from);
          if (!/\S/.test(text)) return;
          if (unit.inMark) marked += 1; else plain += 1;
        });
        if (marked && !plain) return 'all';
        return marked ? 'some' : 'none';
      }

      // Removes the marks over [s, e). A mark that reaches past the sentence
      // is unwrapped and its outside part marked again, so only this
      // sentence loses its highlight.
      function hlUnmarkLinear(body, s, e) {
        var units = hlLocate(body, []);
        var spans = [];
        var at = 0;
        units.forEach(function (unit) {
          var from = at, to = at + unit.length;
          at = to;
          if (!unit.inMark) return;
          var mark = hlAncestor(unit.node, body, hlIsMark, false);
          var last = spans.length ? spans[spans.length - 1] : null;
          if (last && last.mark === mark) last.to = to;
          else spans.push({ mark: mark, from: from, to: to });
        });
        var hit = spans.filter(function (span) { return span.to > s && span.from < e; });
        hit.forEach(function (span) { hlUnwrap(span.mark); });
        hit.forEach(function (span) {
          if (span.from < s) hlWrapLinear(body, span.from, s);
          if (span.to > e) hlWrapLinear(body, e, span.to);
        });
        hlRefreshClear(body);
      }

      function hlLiveEl() {
        if (hlLive) return hlLive;
        hlLive = document.createElement('div');
        hlLive.className = 'sr-only st-hl-live';
        hlLive.setAttribute('aria-live', 'polite');
        if (document.body) document.body.appendChild(hlLive);
        return hlLive;
      }

      function hlAnnounce(text) { hlLiveEl().textContent = text; }

      // "<sentence>" or "Highlighted: <sentence>" — the state first, so a
      // student who arrows on after a few words still hears it; the sentence
      // cut to about 300 characters in the announcement only.
      function hlSentenceAnnouncement(body) {
        var units = hlLocate(body, []);
        var s = hlSplitSentences(hlLinearText(units))[body.__hlIndex];
        if (!s) return '';
        var text = hlRangeText(units, s[0], s[1], true);
        if (text.length > 300) text = text.slice(0, 299).trim() + '…';
        var state = hlMarkState(units, s[0], s[1]);
        if (state === 'all') return 'Highlighted: ' + text;
        if (state === 'some') return 'Partly highlighted: ' + text;
        return text;
      }

      // The focus-ring boxes over the current sentence, one per line. Needs a
      // real Range (WebKit); without one nothing is drawn.
      function hlRemoveRing(body) {
        if (body.__hlRing && body.__hlRing.parentNode) body.__hlRing.parentNode.removeChild(body.__hlRing);
        body.__hlRing = null;
      }

      // H-2: a sentence's client rects as one box per line. Rects join a line
      // by vertical OVERLAP (at least half the shorter one's height), not by
      // equal tops: a formula's inline-block rect is taller than the text
      // beside it and used to make a box of its own that cut through the
      // glyphs. Each line's box is the union of every rect on it.
      function hlLineBoxes(list) {
        var lines = [];
        for (var i = 0; list && i < list.length; i++) {
          var r = list[i];
          if (!r || !(r.right - r.left > 0) || !(r.bottom - r.top > 0)) continue;
          var line = null;
          for (var k = 0; k < lines.length && !line; k++) {
            var l = lines[k];
            var overlap = Math.min(l.bottom, r.bottom) - Math.max(l.top, r.top);
            var least = Math.min(l.bottom - l.top, r.bottom - r.top) / 2;
            if (overlap > 0 && overlap >= least) line = l;
          }
          if (line) {
            line.left = Math.min(line.left, r.left);
            line.right = Math.max(line.right, r.right);
            line.top = Math.min(line.top, r.top);
            line.bottom = Math.max(line.bottom, r.bottom);
          } else {
            lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
          }
        }
        return lines;
      }

      function hlDrawRing(body) {
        hlRemoveRing(body);
        if (!body.__hlMode || typeof document.createRange !== 'function' ||
            typeof body.getBoundingClientRect !== 'function') return;
        var units = hlLocate(body, []);
        var s = hlSplitSentences(hlLinearText(units))[body.__hlIndex];
        if (!s) return;
        var a = hlPointAt(units, s[0], false), b = hlPointAt(units, s[1], true);
        if (!a || !b) return;
        var rects = [];
        try {
          var range = document.createRange();
          if (hlIsMath(a.node)) range.setStartBefore(a.node); else range.setStart(a.node, a.offset);
          if (hlIsMath(b.node)) range.setEndAfter(b.node); else range.setEnd(b.node, b.offset);
          rects = hlLineBoxes(range.getClientRects());
        } catch (error) {
          return;
        }
        if (!rects.length) return;
        var origin = body.getBoundingClientRect();
        var ring = document.createElement('span');
        ring.className = 'st-sentence-ring';
        ring.setAttribute('aria-hidden', 'true');
        rects.forEach(function (r) {
          var box = document.createElement('span');
          box.className = 'st-sentence-box';
          box.style.left = (r.left - origin.left) + 'px';
          box.style.top = (r.top - origin.top) + 'px';
          box.style.width = (r.right - r.left) + 'px';
          box.style.height = (r.bottom - r.top) + 'px';
          ring.appendChild(box);
        });
        body.appendChild(ring);
        body.__hlRing = ring;
        var first = ring.childNodes[0];
        if (first && typeof first.scrollIntoView === 'function') first.scrollIntoView({ block: 'nearest' });
      }

      function hlEnterMode(body) {
        var units = hlLocate(body, []);
        if (!hlSplitSentences(hlLinearText(units)).length) return;
        if (hlActive && hlActive !== body) hlLeaveMode(hlActive, false);
        hlActive = body;
        body.__hlMode = true;
        body.__hlIndex = 0;
        body.className += ' st-hl-mode';
        body.setAttribute('tabindex', '-1');
        // The page answers the arrow keys here, so VoiceOver passes them on
        // and does not read the whole passage out when it takes focus.
        body.setAttribute('role', 'application');
        body.setAttribute('aria-label', 'Passage, highlight mode');
        if (body.__hlToggle) body.__hlToggle.setAttribute('aria-pressed', 'true');
        if (typeof body.focus === 'function') body.focus();
        hlDrawRing(body);
        hlAnnounce(HL_INSTRUCTION + ' ' + hlSentenceAnnouncement(body));
      }

      function hlLeaveMode(body, refocus) {
        if (!body.__hlMode) return;
        body.__hlMode = false;
        if (hlActive === body) hlActive = null;
        body.className = String(body.className || '').replace(/ st-hl-mode/g, '');
        body.removeAttribute('tabindex');
        body.removeAttribute('role');
        body.removeAttribute('aria-label');
        hlRemoveRing(body);
        if (hlLive) hlLive.textContent = '';
        var toggle = body.__hlToggle;
        if (toggle) {
          toggle.setAttribute('aria-pressed', 'false');
          if (refocus && typeof toggle.focus === 'function') toggle.focus();
        }
      }

      function hlModeKey(body, event) {
        if (!body.__hlMode || !event || event.metaKey || event.ctrlKey || event.altKey) return;
        var key = event.key;
        var count = hlSplitSentences(hlLinearText(hlLocate(body, []))).length;
        var index = body.__hlIndex;
        var action = null;
        if (key === 'ArrowDown' || key === 'ArrowRight') action = 'move', index = Math.min(index + 1, count - 1);
        else if (key === 'ArrowUp' || key === 'ArrowLeft') action = 'move', index = Math.max(index - 1, 0);
        else if (key === 'Home') action = 'move', index = 0;
        else if (key === 'End') action = 'move', index = count - 1;
        else if (key === ' ' || key === 'Spacebar' || key === 'Enter') action = 'toggle';
        else if (key === 'Escape') action = 'leave';
        if (!action) return;
        if (typeof event.preventDefault === 'function') event.preventDefault();
        if (typeof event.stopPropagation === 'function') event.stopPropagation();
        if (action === 'leave') { hlLeaveMode(body, true); return false; }
        if (count === 0) return false;
        if (action === 'move') {
          body.__hlIndex = Math.max(0, index);
          hlDrawRing(body);
          hlAnnounce(hlSentenceAnnouncement(body));
          return false;
        }
        var units = hlLocate(body, []);
        var s = hlSplitSentences(hlLinearText(units))[body.__hlIndex];
        if (!s) return false;
        if (hlMarkState(units, s[0], s[1]) === 'all') {
          hlUnmarkLinear(body, s[0], s[1]);
          hlAnnounce('Highlight removed');
        } else {
          hlWrapLinear(body, s[0], s[1]);
          hlAnnounce('Highlighted');
        }
        hlDrawRing(body);
        return false;
      }

      // Called once the passage is in its block with its text: a passage with
      // no text gets no control row. H-3: the row holds the toggle and "Clear
      // highlights" (hlRefreshClear), so it exists before any mark.
      function hlPlaceToggle(body) {
        if (!body.parentNode || body.__hlRow) return;
        if (!hlSplitSentences(hlLinearText(hlLocate(body, []))).length) return;
        var toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'st-hl-toggle';
        toggle.textContent = 'Highlight mode';
        toggle.setAttribute('tabindex', '0');
        toggle.setAttribute('aria-pressed', 'false');
        // A mouse press must not blur the passage first (which would leave
        // the mode and let this click enter it again).
        toggle.onmousedown = function (event) {
          if (body.__hlMode && event && typeof event.preventDefault === 'function') event.preventDefault();
        };
        toggle.onclick = function () {
          if (body.__hlMode) hlLeaveMode(body, true);
          else hlEnterMode(body);
        };
        var clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'st-mark-clear';
        clear.textContent = 'Clear highlights';
        clear.onclick = function () { hlClearAll(body); };
        var row = document.createElement('div');
        row.className = 'st-hl-row';
        row.appendChild(toggle);
        row.appendChild(clear);
        body.parentNode.insertBefore(row, body);
        body.__hlRow = row;
        body.__hlToggle = toggle;
        body.__hlClear = clear;
        hlRefreshClear(body);
      }

      // Multi-source stimulus slice 4: which source a set has open, kept in
      // memory only (nothing posts) so a page turn inside the set comes back
      // to the source the student was reading.
      var OPEN_SOURCE = {};

      // The labelled sources under a set's introduction. Several sources are
      // tabs — the WAI-ARIA tab pattern, with the roving-tabindex model the
      // math keypad already uses (D-3.1), so the strip is ONE Tab stop. One
      // source is a labelled panel: a strip of one tab is furniture.
      // CBA page flow: the set's answer sources a tab can show — each names
      // an essay or short-text question of THIS bundle (the server keeps only
      // those; checked again so a stray entry costs a tab, never the page).
      function answerSourcesOf(set) {
        return (set.answer_sources || []).filter(function (a) {
          if (!a || typeof a.item_id !== 'string' || typeof a.label !== 'string' || !a.label.trim()) return false;
          return ITEMS.some(function (item) {
            return item.id === a.item_id && (item.type === 'essay' || item.type === 'short_text');
          });
        });
      }

      function sourcePane(set) {
        var sources = (set.sources || []).filter(function (source) {
          return source && typeof source.label === 'string' && typeof source.text === 'string';
        });
        // CBA page flow: one more tab per answer source, after the content
        // sources, in the same strip and the same keyboard model.
        answerSourcesOf(set).forEach(function (a) {
          sources.push({ label: a.label, answerOf: a.item_id });
        });
        if (sources.length === 0) return null;
        var pane = document.createElement('div');
        pane.className = 'source-pane';
        var panels = [];
        var answerAt = {};   // tab index → its ANSWER_PANELS entry
        var single = sources.length === 1;
        sources.forEach(function (source, i) {
          var panel = document.createElement('div');
          panel.className = 'source-panel';
          panel.setAttribute('id', 'source-' + set.id + '-' + i);
          // The panel scrolls (CSS), so it is focusable — a keyboard student
          // must be able to scroll a long source without a pointer.
          panel.setAttribute('tabindex', '0');
          panel.setAttribute('aria-labelledby', 'source-tab-' + set.id + '-' + i);
          if (single) {
            panel.setAttribute('role', 'group');
            var heading = document.createElement('h3');
            heading.className = 'source-label';
            heading.setAttribute('id', 'source-tab-' + set.id + '-' + i);
            heading.textContent = source.label;
            panel.appendChild(heading);
          } else {
            panel.setAttribute('role', 'tabpanel');
          }
          var body = document.createElement('div');
          if (typeof source.answerOf === 'string') {
            // CBA page flow: the student's own answer, read-only, filled from
            // its field whenever it is shown. No highlighting and no read-aloud
            // of its own: it is the student's writing, which the question's
            // own field already reads.
            body.className = 'source-body answer-source-body';
            var entry = { itemId: source.answerOf, body: body };
            ANSWER_PANELS.push(entry);
            answerAt[i] = entry;
            fillAnswerPanel(entry);
            panel.appendChild(body);
            panels.push(panel);
            return;
          }
          body.className = 'source-body';
          if (ALLOW_HIGHLIGHTING) hlOptIn(body);
          // C-4: a picture inside a source carries its source's label into the
          // enlarged view — "Source B — <alt>" — because that is what tells the
          // student which document the chart came out of.
          body.appendChild(textWithAssets(source.text, { caption: source.label }));
          // TTS slice 1: each source is read on its own, its control inside the
          // panel so it hides with it.
          if (TTS.stimuli === true) panel.appendChild(ttsBar(body, 'source ' + source.label));
          panel.appendChild(body);
          if (ALLOW_HIGHLIGHTING) hlPlaceToggle(body);
          panels.push(panel);
        });
        if (single) {
          pane.appendChild(panels[0]);
          return pane;
        }
        var strip = document.createElement('div');
        strip.className = 'source-tabs';
        strip.setAttribute('role', 'tablist');
        strip.setAttribute('aria-label', 'Sources');
        var tabs = [];
        var open = OPEN_SOURCE[set.id];
        if (typeof open !== 'number' || open < 0 || open >= sources.length) open = 0;
        var select = function (index) {
          open = index;
          OPEN_SOURCE[set.id] = index;
          for (var i = 0; i < tabs.length; i++) {
            tabs[i].setAttribute('aria-selected', i === index ? 'true' : 'false');
            tabs[i].setAttribute('tabindex', i === index ? '0' : '-1');
            tabs[i].className = i === index ? 'source-tab source-tab-open' : 'source-tab';
            if (i === index) panels[i].removeAttribute('hidden');
            else panels[i].setAttribute('hidden', '');
          }
          // CBA page flow: an answer tab shows the answer as it is now.
          if (answerAt[index]) fillAnswerPanel(answerAt[index]);
        };
        sources.forEach(function (source, i) {
          var tab = document.createElement('button');
          tab.type = 'button';
          tab.className = 'source-tab';
          tab.setAttribute('role', 'tab');
          tab.setAttribute('id', 'source-tab-' + set.id + '-' + i);
          tab.setAttribute('aria-controls', 'source-' + set.id + '-' + i);
          tab.textContent = source.label;
          tab.onclick = function () {
            // TTS slice 1: the source being read is about to be hidden.
            if (i !== open) ttsStop();
            select(i);
          };
          tabs.push(tab);
          strip.appendChild(tab);
        });
        // Left / Right move between the tabs and wrap; Home / End go to the
        // ends. Read on the strip, so it covers every tab with one handler.
        strip.onkeydown = function (event) {
          if (!event || !tabs.length) return;
          var next = -1;
          if (event.key === 'ArrowRight') next = (open + 1) % tabs.length;
          else if (event.key === 'ArrowLeft') next = (open + tabs.length - 1) % tabs.length;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = tabs.length - 1;
          else return;
          if (typeof event.preventDefault === 'function') event.preventDefault();
          if (next !== open) ttsStop();
          select(next);
          if (typeof tabs[next].focus === 'function') tabs[next].focus();
        };
        pane.appendChild(strip);
        panels.forEach(function (panel) { pane.appendChild(panel); });
        select(open);
        return pane;
      }

      // Page groups (2026-10-28, James): a set with no stimulus text, no
      // sources and no outline area is questions the teacher keeps on one
      // page. It renders as an inline set whose block is present (callers
      // place it) but empty and hidden, and its members are not marked as a
      // stimulus's — there is nothing for them to hang under.
      function isPageGroup(set) {
        return !(typeof set.stimulus === 'string' && set.stimulus.trim()) &&
          (set.sources || []).length === 0 &&
          // CBA page flow: a set whose only sources are answers has a pane.
          answerSourcesOf(set).length === 0 &&
          !(typeof set.inline_item_id === 'string' && set.inline_item_id);
      }

      function stimulusBlock(set) {
        var block = document.createElement('section');
        if (isPageGroup(set)) {
          block.className = 'stimulus stimulus-group';
          block.hidden = true;
          return block;
        }
        block.className = 'stimulus stimulus-' + (set.layout === 'own_page' ? 'own_page' : 'inline');
        var label = document.createElement('p');
        label.className = 'stimulus-label';
        label.textContent = set.__first === set.__last
          ? 'Question ' + (set.__first + 1)
          : 'Questions ' + (set.__first + 1) + '\u2013' + (set.__last + 1);
        block.appendChild(label);
        var body = document.createElement('div');
        body.className = 'stimulus-body';
        if (ALLOW_HIGHLIGHTING) hlOptIn(body);
        // C-4: content, so it enlarges. No caption of its own — the alt text
        // the teacher wrote is all there is to say about it.
        body.appendChild(textWithAssets(set.stimulus, { caption: '' }));
        // TTS slice 1: the introduction is read on its own; a set that is
        // only sources has no introduction to read.
        if (TTS.stimuli === true && typeof set.stimulus === 'string' && set.stimulus.trim()) {
          block.appendChild(ttsBar(body, 'the passage'));
        }
        block.appendChild(body);
        if (ALLOW_HIGHLIGHTING) hlPlaceToggle(body);
        // Slice 4: the introduction on top, the sources beneath it — under
        // every layout, since side_by_side only changes where the block goes.
        var pane = sourcePane(set);
        if (pane) block.appendChild(pane);
        // E12 slice 3 (decision D-4): when the stimulus should be the
        // student's own earlier answer and it did not come from the source
        // assessment, the block carries a writing area — empty when nothing
        // exists yet (source_missing), prefilled and still editable when
        // they wrote it here before. The text posts on the ordinary response
        // channel under inline_item_id; the host PUTs it like any answer.
        if (typeof set.inline_item_id === 'string' && set.inline_item_id) {
          var area = document.createElement('div');
          area.className = 'outline-inline';
          var hint = document.createElement('p');
          hint.className = 'outline-hint';
          hint.textContent = set.source_missing === true
            ? 'You have not written your outline yet. Write it here first — the questions below build on it.'
            : 'Your outline. You can still change it here.';
          area.appendChild(hint);
          var ta = document.createElement('textarea');
          ta.className = 'outline-text';
          ta.autocomplete = 'off';
          ta.spellcheck = !!ACCOMMODATIONS.spell_check;
          ta.value = typeof set.inline_text === 'string' ? set.inline_text : '';
          var status = document.createElement('p');
          status.className = 'outline-status';
          function sendOutline() {
            post(set.inline_item_id, { type: 'essay', text: ta.value });
            status.textContent = OFFLINE_MODE ? 'Kept on this Mac (offline mode).' : 'Saved.';
          }
          ta.onchange = sendOutline;
          // After the prefill above, so the saved outline is the baseline.
          textAutosave(ta, sendOutline);
          area.appendChild(ta);
          // TTS slice 2: the outline is the student's own writing too.
          if (TTS.responses === true) area.appendChild(ttsAnswerBar(ta));
          // STT slice 3: and can be dictated.
          if (STT === 'ready') area.appendChild(sttControl(ta));
          area.appendChild(status);
          block.appendChild(area);
        }
        return block;
      }

      // CBA page flow (P-1): the instructions, through the stem path — the
      // same `.stem` element and textWithAssets (bold, italics, line breaks,
      // pictures), the math pass over the whole tree, and the question's
      // read-aloud control when the student has read-aloud for items. Paged
      // mode's page label already says "Before you begin"; scroll mode's
      // section carries its own heading.
      function instructionsBlock(withHeading) {
        var block = document.createElement('section');
        block.className = 'instructions';
        if (withHeading) {
          var heading = document.createElement('h2');
          heading.className = 'instructions-heading';
          heading.id = 'instructions-heading';
          heading.textContent = 'Before you begin';
          block.setAttribute('aria-labelledby', heading.id);
          block.appendChild(heading);
        } else {
          block.setAttribute('aria-label', 'Before you begin');
        }
        var body = document.createElement('p');
        body.className = 'stem instructions-body';
        body.appendChild(textWithAssets(INSTRUCTIONS, { caption: '' }));
        if (TTS.items === true) block.appendChild(ttsBar(body, 'the instructions'));
        block.appendChild(body);
        return block;
      }

      function itemBlock(item) {
        var wrap = document.createElement('div');
        var inSet = setOfItem[item.id];
        wrap.className = inSet ? (isPageGroup(inSet) ? 'item in-group' : 'item in-set') : 'item';
        var stem = document.createElement('p');
        stem.className = 'stem';
        // FB slice 5: a fill-in-the-blank stem IS the answer — its blanks sit
        // inside the sentence, so fillBlankField fills the stem itself.
        var fillBlank = item.type === 'fill_blank';
        // C-4: a stem's picture enlarges too, under its own alt text.
        if (!fillBlank) stem.appendChild(textWithAssets(item.stem, { caption: '' }));
        // TTS slice 1: the control sits above the stem, outside what is read.
        // One Speak reads the stem and then the options (`answer` is read when
        // Speak is pressed, by which time it exists); the whole question
        // carries the reading outline.
        if (TTS.items === true) {
          wrap.appendChild(ttsBar(stem, 'the question', function () {
            return ttsSegments(stem).concat(ttsOptionSegments(item, answer));
          }, wrap));
        }
        wrap.appendChild(stem);
        // Row DC (D-8): the teacher's graph, under the stem.
        var graph = graphStimulusFor(item);
        if (graph) wrap.appendChild(graph);
        var answer = fillBlank ? fillBlankField(item, stem) : answerFor(item);
        if (answer.__drawingSaved) BLOCKS[item.id] = answer;
        // D-16: the scorer's feedback sits between the question and the
        // answer being revised, so it is read before the answer.
        var feedback = revisionFeedbackPanel(item.id);
        if (feedback) wrap.appendChild(feedback);
        wrap.appendChild(answer);
        // Corrections mode: the note sits above the stem; a locked answer
        // (a fill-in-the-blank's lives in its stem) is made read-only.
        var note = correctionNote(item.id);
        if (note) wrap.insertBefore(note, stem);
        if (LOCKED[item.id] === true) lockAnswer(wrap, fillBlank ? stem : answer);
        return wrap;
      }

      // Corrections mode: the words for one question, glyph first and the
      // same words for VoiceOver without the glyph. A locked answer says so
      // whether or not marks were asked for, so a student is never left
      // wondering why a field will not change.
      function correctionWords(mark, locked) {
        if (locked) return 'Correct \u2014 locked';
        if (mark === 'correct') return 'Correct last time';
        if (mark === 'partial') return 'Partly correct last time';
        return 'Not correct last time';
      }

      function correctionNote(itemId) {
        var mark = CORRECTION_MARKS[itemId];
        var locked = LOCKED[itemId] === true;
        if (!mark && !locked) return null;
        var glyph = locked || mark === 'correct' ? '\u2713' : mark === 'partial' ? '\u25D0' : '\u2717';
        var words = correctionWords(mark, locked);
        var note = document.createElement('p');
        note.className = 'correction-note ' + (locked ? 'correction-locked' : 'correction-' + mark);
        note.setAttribute('role', 'note');
        note.setAttribute('aria-label', words);
        note.textContent = glyph + ' ' + words;
        return note;
      }

      // D-16: the scorer's feedback for one question, as a labelled region —
      // "Scorer feedback", then a list with a row per criterion (name and
      // level, then the rationale) and the note last. Every value is the
      // scorer's own text, so it goes in as text (textContent), never HTML.
      function revisionFeedbackPanel(itemId) {
        var fb = REVISION_FEEDBACK[itemId];
        if (!fb) return null;
        var panel = document.createElement('section');
        panel.className = 'revision-feedback';
        var headingId = 'revision-feedback-' + itemId;
        panel.setAttribute('role', 'region');
        panel.setAttribute('aria-labelledby', headingId);
        var heading = document.createElement('h2');
        heading.className = 'revision-feedback-heading';
        heading.id = headingId;
        heading.textContent = 'Scorer feedback';
        panel.appendChild(heading);
        if (fb.rows.length > 0) {
          var list = document.createElement('ul');
          list.className = 'revision-feedback-list';
          // WebKit drops list semantics from a list-style: none list unless
          // the role is explicit; VoiceOver should still say "list, N items".
          list.setAttribute('role', 'list');
          fb.rows.forEach(function (row) {
            var li = document.createElement('li');
            li.className = 'revision-feedback-row';
            var criterion = document.createElement('p');
            criterion.className = 'revision-feedback-criterion';
            criterion.textContent = row.name + ': ' + row.level;
            li.appendChild(criterion);
            if (row.rationale) {
              var rationale = document.createElement('p');
              rationale.className = 'revision-feedback-rationale';
              rationale.textContent = row.rationale;
              li.appendChild(rationale);
            }
            list.appendChild(li);
          });
          panel.appendChild(list);
        }
        if (fb.note) {
          var note = document.createElement('p');
          note.className = 'revision-feedback-note';
          note.textContent = 'Note: ' + fb.note;
          panel.appendChild(note);
        }
        return panel;
      }

      // Read-only, but still readable: controls are disabled (out of the Tab
      // order, not clickable), anything given its own tab stop leaves the
      // order, editable text stops being editable, and the pointer is off.
      // Not `inert` — that would hide the student's own answer from VoiceOver.
      // A control built later (a graph board) is still covered: the pointer
      // is off and `post` refuses the item.
      function lockAnswer(wrap, area) {
        wrap.className += ' locked';
        area.className = (area.className ? area.className + ' ' : '') + 'locked-answer';
        area.setAttribute('aria-disabled', 'true');
        (function walk(n) {
          var tag = String(n.tagName || '').toLowerCase();
          if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button') {
            n.disabled = true;
          } else if (n.getAttribute && n.getAttribute('tabindex') !== null) {
            n.setAttribute('tabindex', '-1');
          }
          if (n.getAttribute && n.getAttribute('contenteditable') === 'true') {
            n.setAttribute('contenteditable', 'false');
          }
          if (n.contentEditable === 'true') n.contentEditable = 'false';
          Array.prototype.forEach.call(n.children || [], walk);
        })(area);
      }

      // One page at a time (D-2, D-3). A question with no set is a page; an
      // inline set is ONE page — its stimulus on top, its questions beneath;
      // an own_page set is a passage page and then a page per question with
      // the passage collapsed above it. The passage is ONE element moved
      // between the passage page and the open question's disclosure (never
      // duplicated), so an E12 writing area inside it stays a single
      // textarea with a single post path. A last page reviews and hands in.
      // CBA page flow: an inline / side_by_side set may span several shared
      // pages (`page_break_before` on a later member); its block then travels
      // between them the same way (sharedPage below).
      function buildPaged() {
        var total = ITEMS.length;
        var pages = [];
        var setPages = {};   // set id → the page an inline set's members share
        // C-1 (2026-09-09): set id → the student put this set's sources ABOVE
        // the question. In memory only, and never read at build time: the page
        // DOM persists across page turns, so the choice survives without
        // anything being rebuilt, and a relaunch reasonably starts over.
        var stackedSets = {};
        // C-8 (2026-09-15): set id → every paint function built for that set.
        // A side_by_side set has exactly one (its members share one page); an
        // own_page set has one per question page, and all of them have to agree
        // when the student presses a button on any one of them.
        var setToggles = {};

        function newPage(kind, label, short) {
          var el = document.createElement('section');
          el.className = 'page';
          el.setAttribute('data-kind', kind);
          var heading = document.createElement('p');
          heading.className = 'page-label';
          heading.setAttribute('tabindex', '-1');
          heading.textContent = label;
          el.appendChild(heading);
          // `body` is where a member item lands: the page itself, or the
          // right-hand column of a side_by_side page (slice 4).
          var page = { el: el, label: label, short: short, heading: heading, holder: null, set: null, items: [], body: el };
          pages.push(page);
          return page;
        }

        // Multi-source stimulus slice 4: what this build actually does with a
        // set's layout. `side_by_side` is two columns on a wide viewport and
        // own_page below the threshold — one place, so the passage page, the
        // disclosure and the member routing all agree.
        function layoutOf(set) {
          // A page group is one page whatever layout it was saved with.
          if (isPageGroup(set)) return 'inline';
          if (set.layout === 'side_by_side') return WIDE ? 'side_by_side' : 'own_page';
          return set.layout === 'own_page' ? 'own_page' : 'inline';
        }

        // C-1 (2026-09-09): the two-button group that moves one set's sources
        // between the left column and above the question. A group rather than a
        // single toggle so both destinations are named on screen (James); the
        // pressed one carries aria-pressed="true", which is also what the CSS
        // fills. Nothing is rebuilt — the class on the split is the whole
        // change, so no answer, no stroke and no caret is disturbed.
        //
        // C-8 (2026-09-15): `apply` is what the caller does with the choice,
        // so the same group serves a side_by_side page (swap the split's
        // class) and an own_page question page (swap the class AND choose
        // between the disclosure and the left column as the block's holder).
        // A press repaints every group the set owns and re-places the block.
        function repaintSet(setId) {
          (setToggles[setId] || []).forEach(function (fn) { fn(); });
          // The travelling block belongs wherever the page the student is
          // looking at now wants it. `show` does the same thing on a turn.
          var page = pages[at];
          if (page && page.holder && page.set && page.set.__block) {
            page.holder.appendChild(page.set.__block);
          }
        }

        function layoutToggle(setId, apply) {
          var group = document.createElement('div');
          group.className = 'layout-toggle';
          group.setAttribute('role', 'group');
          group.setAttribute('aria-label', 'Where the sources appear');
          var label = document.createElement('span');
          label.className = 'layout-toggle-label';
          label.textContent = 'Sources:';
          group.appendChild(label);
          var beside = document.createElement('button');
          var above = document.createElement('button');
          var paint = function () {
            var stacked = !!stackedSets[setId];
            apply(stacked);
            beside.setAttribute('aria-pressed', stacked ? 'false' : 'true');
            above.setAttribute('aria-pressed', stacked ? 'true' : 'false');
          };
          beside.type = 'button';
          beside.textContent = 'Beside the question';
          beside.onclick = function () { stackedSets[setId] = false; repaintSet(setId); };
          above.type = 'button';
          above.textContent = 'Above the question';
          above.onclick = function () { stackedSets[setId] = true; repaintSet(setId); };
          group.appendChild(beside);
          group.appendChild(above);
          if (!setToggles[setId]) setToggles[setId] = [];
          setToggles[setId].push(paint);
          paint();
          return group;
        }

        function rangeOf(set) {
          return set.__first === set.__last
            ? 'question ' + (set.__first + 1)
            : 'questions ' + (set.__first + 1) + '\u2013' + (set.__last + 1);
        }

        // CBA page flow: a member after a set's first that carries
        // `page_break_before` starts a new shared page. The flag on the first
        // member, or on a question in no set, changes nothing; own_page sets
        // (and side_by_side on a narrow screen) already give each question
        // its own page; scroll mode never reads it.
        function breaksAt(set, index) {
          return index > set.__first && index <= set.__last &&
            !!ITEMS[index] && ITEMS[index].page_break_before === true;
        }
        function isBroken(set) {
          for (var i = set.__first + 1; i <= set.__last; i++) if (breaksAt(set, i)) return true;
          return false;
        }
        // The last question on the shared page that starts at `first`.
        function pageEnd(set, first) {
          for (var i = first + 1; i <= set.__last; i++) if (breaksAt(set, i)) return i - 1;
          return set.__last;
        }

        // One shared page of an inline / side_by_side set, over questions
        // first..last (indices in ITEMS). An unbroken set has exactly one and
        // owns its block outright, as before. A broken set's block is ONE
        // element (`__block`, like an own_page set's passage) that travels to
        // whichever of its pages is shown, so every page shows the same
        // stimulus and sources and the open source tab is kept.
        function sharedPage(set, mode, first, last, block, travelling) {
          var shared = newPage(
            'questions',
            (first === last ? 'Question ' + (first + 1) : 'Questions ' + (first + 1) + '\u2013' + (last + 1)) +
              ' of ' + total,
            String(first + 1) + (first === last ? '' : '\u2013' + (last + 1))
          );
          var holder;
          if (mode === 'side_by_side') {
            // The sources left, the member(s) right, each column scrolling
            // on its own; the members of this page share it.
            var split = document.createElement('div');
            split.className = 'side-by-side';
            var left = document.createElement('div');
            left.className = 'side-source';
            var right = document.createElement('div');
            right.className = 'side-questions';
            split.appendChild(left);
            split.appendChild(right);
            // C-1: the student's own "beside / above" choice, above the
            // split it governs. Only a real two-column page gets one — the
            // narrow fallback is already the stacked presentation. Every
            // page of a broken set gets one; setToggles keeps them agreeing.
            shared.el.appendChild(layoutToggle(set.id, function (stacked) {
              split.className = stacked ? 'side-by-side stacked' : 'side-by-side';
            }));
            shared.el.appendChild(split);
            shared.body = right;
            holder = left;
          } else {
            holder = shared.el;
            if (travelling) {
              holder = document.createElement('div');
              holder.className = 'passage-holder';
              shared.el.appendChild(holder);
            }
          }
          if (travelling) {
            shared.holder = holder;
            shared.set = set;
          }
          if (block) holder.appendChild(block);
          return shared;
        }

        // CBA page flow (P-1): the instructions are the first page — no
        // questions on it, so no answered mark; Next goes to question 1.
        if (INSTRUCTIONS) {
          var intro = newPage('intro', 'Before you begin', 'Start');
          intro.el.appendChild(instructionsBlock(false));
        }

        ITEMS.forEach(function (item, index) {
          var opener = setAtFirst[item.id];
          var set = setOfItem[item.id];
          if (opener) {
            var block = stimulusBlock(opener);
            var mode = layoutOf(opener);
            if (mode === 'own_page') {
              opener.__block = block;
              var passage = newPage('passage', 'Passage for ' + rangeOf(opener), 'P');
              passage.holder = document.createElement('div');
              passage.holder.className = 'passage-holder';
              passage.set = opener;
              passage.el.appendChild(passage.holder);
              // Starts on its own page; travels into a member's disclosure
              // when that member is open, and back here when this page is.
              passage.holder.appendChild(block);
            } else {
              var broken = isBroken(opener);
              if (broken) opener.__block = block;
              setPages[opener.id] = sharedPage(
                opener, mode, opener.__first, broken ? pageEnd(opener, opener.__first) : opener.__last, block, broken
              );
            }
          } else if (set && layoutOf(set) !== 'own_page' && setPages[set.id] && breaksAt(set, index)) {
            // CBA page flow: this member starts the set's next shared page;
            // the block reaches it when it is shown.
            setPages[set.id] = sharedPage(set, layoutOf(set), index, pageEnd(set, index), null, true);
          }
          if (set && layoutOf(set) !== 'own_page' && setPages[set.id]) {
            setPages[set.id].body.appendChild(itemBlock(item));
            setPages[set.id].items.push(item.id);
            return;
          }
          var page = newPage('question', 'Question ' + (index + 1) + ' of ' + total, String(index + 1));
          page.items.push(item.id);
          if (set && layoutOf(set) === 'own_page') {
            var ref = document.createElement('details');
            ref.className = 'passage-ref';
            var summary = document.createElement('summary');
            // Slice 4: a set that carries sources calls them sources.
            summary.textContent = (set.sources || []).length > 0
              ? 'Show the sources'
              : 'Show the passage';
            ref.appendChild(summary);
            var ownHolder = document.createElement('div');
            ownHolder.className = 'passage-holder';
            ref.appendChild(ownHolder);
            page.holder = ownHolder;
            page.set = set;
            // C-8 (2026-09-15, James): the Beside / Above choice belongs to
            // the student on an own_page set too — but only where two columns
            // fit, the same >= 1100 px rule C-1 uses. "Above" is the default
            // and is exactly what this page built before the toggle existed:
            // the collapsed disclosure over the question. "Beside" hides the
            // disclosure and the travelling block lands in the left column of
            // a `.side-by-side` split instead, the question in the right one.
            // The passage page stays in the pager either way, and the item
            // block is the same node in both — nothing is rebuilt.
            if (WIDE) {
              if (stackedSets[set.id] === undefined) stackedSets[set.id] = true;
              var ownSplit = document.createElement('div');
              var ownLeft = document.createElement('div');
              ownLeft.className = 'side-source';
              var ownRight = document.createElement('div');
              ownRight.className = 'side-questions';
              ownSplit.appendChild(ownLeft);
              ownSplit.appendChild(ownRight);
              page.el.appendChild(layoutToggle(set.id, function (stacked) {
                ownSplit.className = stacked ? 'side-by-side stacked' : 'side-by-side';
                if (stacked) ref.removeAttribute('hidden');
                else ref.setAttribute('hidden', '');
                page.holder = stacked ? ownHolder : ownLeft;
              }));
              page.el.appendChild(ref);
              page.el.appendChild(ownSplit);
              ownRight.appendChild(itemBlock(item));
              return;
            }
            page.el.appendChild(ref);
          }
          page.el.appendChild(itemBlock(item));
        });

        var review = newPage('review', 'Review and hand in', 'Review');
        var count = document.createElement('p');
        count.className = 'review-count';
        review.el.appendChild(count);
        var list = document.createElement('ul');
        list.className = 'review-list';
        review.el.appendChild(list);
        review.el.appendChild(buildFinish());

        // The bar: Previous, the current page, Next; a strip of every page.
        var pager = document.createElement('nav');
        pager.className = 'pager';
        pager.setAttribute('aria-label', 'Move through the test');
        var row = document.createElement('div');
        row.className = 'pager-row';
        var prev = document.createElement('button');
        prev.type = 'button';
        prev.className = 'pager-prev';
        prev.textContent = 'Previous';
        var current = document.createElement('span');
        current.className = 'pager-current';
        current.setAttribute('aria-live', 'polite');
        var next = document.createElement('button');
        next.type = 'button';
        next.className = 'pager-next';
        next.textContent = 'Next';
        row.appendChild(prev);
        row.appendChild(current);
        row.appendChild(next);
        pager.appendChild(row);
        var strip = document.createElement('div');
        strip.className = 'pager-strip';
        pager.appendChild(strip);

        var at = 0;
        var stripButtons = [];
        var reviewButtons = [];

        // Answered marks (D-4 follow-up): a question page is answered when
        // its question is; an inline set's page says "n of m"; a passage has
        // nothing to answer. Recomputed from ANSWERED whenever it changes.
        function answeredOf(page) {
          var done = page.items.filter(function (id) { return ANSWERED[id] === true; }).length;
          return { done: done, of: page.items.length };
        }
        function refreshMarks() {
          var answeredTotal = 0;
          ITEMS.forEach(function (item) { if (ANSWERED[item.id] === true) answeredTotal += 1; });
          count.textContent = answeredTotal + ' of ' + total + ' answered. Go back to any question, or hand in.';
          pages.forEach(function (page, i) {
            var a = answeredOf(page);
            var state = a.of === 0 ? '' : a.done === a.of ? 'answered' : a.done > 0 ? 'partly answered' : 'not answered';
            var detail = a.of > 1 && a.done > 0 && a.done < a.of ? a.done + ' of ' + a.of + ' answered' : state;
            var button = stripButtons[i];
            if (button) {
              button.className = a.of === 0 ? '' : a.done === a.of ? 'answered' : a.done > 0 ? 'partial' : 'unanswered';
              button.textContent = page.short + (a.of > 0 && a.done === a.of ? ' \u2713' : '');
              button.setAttribute('aria-label', page.label + (detail ? ', ' + detail : ''));
            }
            var jump = reviewButtons[i];
            if (jump) {
              jump.textContent = page.label.replace(/ of \d+$/, '') + (detail ? ' \u00b7 ' + detail : '');
            }
          });
        }
        onAnswered = refreshMarks;

        function show(n) {
          if (n < 0 || n >= pages.length) return;
          // Auto-save flush point (D-8): a drawing about to be hidden by a page
          // turn saves at once rather than waiting out its idle timer. Every
          // block, not only this page's — a hook with nothing dirty is a no-op,
          // and the pager does not know which page a drawing sits on.
          flushAllDrawings();
          // TTS slice 1: what was being read leaves the screen with its page.
          ttsStop();
          // STT slice 3: so does the field that was listening.
          sttStop();
          at = n;
          pages.forEach(function (page, i) {
            if (i === n) page.el.removeAttribute('hidden');
            else page.el.setAttribute('hidden', '');
            if (stripButtons[i]) {
              if (i === n) stripButtons[i].setAttribute('aria-current', 'page');
              else stripButtons[i].removeAttribute('aria-current');
            }
          });
          var page = pages[n];
          // Row DC (D-7): a page holding a "no calculator" question closes
          // and disables the calculator; any other page offers it again.
          if (CALCULATOR) calculatorForPage(page.items);
          // The passage travels to whichever page is open (one element).
          if (page.holder && page.set && page.set.__block) page.holder.appendChild(page.set.__block);
          // CBA page flow: an answer tab on this page shows the answer as it
          // is now — it may have been written on another page.
          refreshAnswerSources();
          current.textContent = page.label;
          prev.disabled = n === 0;
          next.disabled = n === pages.length - 1;
          if (window.scrollTo) window.scrollTo(0, 0);
          if (typeof page.heading.focus === 'function') page.heading.focus();
        }
        prev.onclick = function () { show(at - 1); };
        next.onclick = function () { show(at + 1); };
        pages.forEach(function (page, i) {
          var button = document.createElement('button');
          button.type = 'button';
          button.textContent = page.short;
          button.setAttribute('aria-label', page.label);
          button.onclick = function () { show(i); };
          stripButtons.push(button);
          strip.appendChild(button);
          // The review page lists questions to go back to: not itself, and
          // not the instructions page (still in the strip).
          var kind = page.el.getAttribute('data-kind');
          if (kind !== 'review' && kind !== 'intro') {
            var li = document.createElement('li');
            var jump = document.createElement('button');
            jump.type = 'button';
            jump.textContent = page.label.replace(/ of \d+$/, '');
            jump.onclick = function () { show(i); };
            li.appendChild(jump);
            list.appendChild(li);
            reviewButtons[i] = jump;
          }
        });

        pages.forEach(function (page) { root.appendChild(page.el); });
        root.appendChild(pager);
        refreshMarks();
        show(0);
      }

      if (PAGED) {
        buildPaged();
      } else {
        // CBA page flow (P-1): the instructions above the first question.
        if (INSTRUCTIONS) root.appendChild(instructionsBlock(true));
        ITEMS.forEach(function (item) {
          var opener = setAtFirst[item.id];
          if (opener) root.appendChild(stimulusBlock(opener));
          root.appendChild(itemBlock(item));
        });
        root.appendChild(buildFinish());
        // CBA page flow: the answer tabs were built before the fields they
        // read; fill them now that every field (and its restored answer) is.
        refreshAnswerSources();
      }

      // Row DC (D-8 / D-9): draw the stimulus graphs and the graph answers
      // now the tree is built.
      mountStimulusGraphs();
      mountGraphAnswers();

      // Row DC: the calculator button, when the bundle names a calculator.
      // The panel and the calculator itself are built on first open.
      if (CALCULATOR) {
        var calcAt = document.body && document.body.contains(root) ? document.body : root;
        calcAt.appendChild(buildCalculatorButton(calcAt));
      }

      // HS-1 / ME-1: the whole built page once. The body when it holds the
      // item tree (the page); the tree itself when it does not (the harness,
      // whose body is a separate node).
      reachByKeyboard(document.body && document.body.contains(root) ? document.body : root);

      // KaTeX (ADR 0009): render $…$ and $$…$$ in everything authored — stems,
      // choices, match sides, sequence labels, stimuli — now that the tree is
      // built (James, 2026-09-01: all of them, not stems only). The library
      // and the macro constant are inlined ahead of this script; when they are
      // absent (the JavaScriptCore test harness, a stripped build) the source
      // text stays visible rather than the page failing. Same options as the
      // design tool's server-side renderer: errors render red, never throw;
      // strict off; trust off, so no \href / \url / \html* commands.
      //
      // C-2 (2026-09-09, docs/multi-source-stimulus-design.md): the walk below
      // is our own, not KaTeX's auto-render. Auto-render splits with a plain
      // delimiter search — no hook for the digit-opener rule (C-2 as refined
      // by M-1: a `$` before a digit opens math only when the run carries a
      // LaTeX command, `^` or `_`), and it opens math on a
      // backslash-escaped `\$` too — so it is no
      // longer inlined. This pass uses `mathSegments`, the one tokenizer the
      // client already shares with the design tool's renderers, and unescapes
      // `\$` to `$` in text exactly as `renderLatex`'s pushText does.

      if (typeof katex === 'object' && katex && typeof katex.render === 'function') {
        try {
          renderMathIn(root);
        } catch (e) {
          console.log('KaTeX math pass failed: ' + (e && e.message));
        }
      }
    })();
    """#
}
