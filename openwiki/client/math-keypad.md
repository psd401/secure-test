---
type: Client Feature Reference
title: Math keypad and formula preview for short-text answers
description: How the SecureTest student client helps students enter math in short-text answers through a keypad and a live KaTeX preview, how the typed text is stored and read by the design tool's scorer, and how teachers see the same rendered answer.
tags: [client, math, keypad, short-text, scoring, accessibility]
openwiki:
  roles: [domain, integration, testing]
  change_kinds: [public-api, lifecycle]
  source_paths:
    - client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
    - design-tool/lib/scoring/auto.ts
    - design-tool/lib/reporting/shortTextView.ts
    - design-tool/app/api/assessments/[id]/review-queue/route.ts
  symbols: [MATH_KEY_ROWS, FOUR_FUNCTION_KEY_ROWS, insertMath, mathKeypad, formulaTex, renderFormulaPreview, shortTextMatches, numericAnswersEqual, canonicalizeMath, shortTextTex, renderShortTextAnswer]
  test_paths:
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererMathKeysTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererFormulaInputTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererKeyboardReachTests.swift
    - design-tool/test/scoring-numeric-equivalence.test.ts
    - design-tool/test/scoring-math-fold.test.ts
    - design-tool/test/short-text-view.test.ts
  invariants:
    - The stored answer is the raw typed text of the short_text field; no rendered markup or key-pad token is ever posted.
    - A keypad press inserts into the same field, then posts the full field value at once, so a press cannot be lost to the change event.
    - The preview never shows KaTeX error markup; unparseable input keeps the last good render and shows a plain note.
    - The keypad is closed by default unless the stem contains a dollar sign; on a four-function test it is always closed by default and offers only six keys. Every short-text field still has its toggle.
    - The scorer tries the plain comparison first, then numeric equivalence, then the formula fold; each later step can only add a match.
    - exact_form switches off only the numeric step, not the formula fold.
    - Teacher-side rendering uses the same formula transform as the student preview.
  validation_commands:
    - cd client/SecureTestCore && swift test --filter RendererMathKeysTests
    - cd design-tool && bun test test/scoring-numeric-equivalence.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-4c14fd6209229dc9b38dd51a
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  - id: openwiki-source-83432bb99e97efe8c20f1129
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/GeneratedGraphing.swift
  - id: openwiki-source-7c7727867ea845a59ea90c52
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/RendererFormulaInputTests.swift
  - id: openwiki-source-6184537616697221c7dc5f89
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/RendererMathKeysTests.swift
  - id: openwiki-source-2ed3d40479f921d3e46d1f61
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/RendererResponseSpeechTests.swift
  - id: openwiki-source-164b11cd4114faddb801717d
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/RendererRichTextTests.swift
  - id: openwiki-source-64643926b4ca8ff43ed79702
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/review-queue/route.ts
  - id: openwiki-source-36e7fd687a120138727ac782
    resource: repo://design-tool/app/dashboard/%5Bid%5D/results/%5BattemptId%5D/page.tsx
  - id: openwiki-source-8b6a18332fbbcd11a1d49b1c
    resource: repo://design-tool/app/dashboard/%5Bid%5D/results/work/page.tsx
  - id: openwiki-source-6b8bfac135c4237307490cfc
    resource: repo://design-tool/app/dashboard/%5Bid%5D/scoring/ScoringQueue.tsx
  - id: openwiki-source-6ce77eeafff3d3f3315e3351
    resource: repo://design-tool/lib/api/deliveryItem.ts
  - id: openwiki-source-9287025d11d1d94656b4c371
    resource: repo://design-tool/lib/math/macroLimits.ts
  - id: openwiki-source-9e7dcd68c18044615e864286
    resource: repo://design-tool/lib/reporting/shortTextView.ts
  - id: openwiki-source-8d9451ce8fde1239349f08ad
    resource: repo://design-tool/lib/scoring/auto.ts
  - id: openwiki-source-5d11a8499f9d322b2e31ab8c
    resource: repo://design-tool/test/scoring-auto.test.ts
  - id: openwiki-source-ac8295ee6ac6295bff5216ce
    resource: repo://design-tool/test/scoring-math-fold.test.ts
  - id: openwiki-source-68cb2690ed6b6c33d4ee7b57
    resource: repo://design-tool/test/scoring-numeric-equivalence.test.ts
  - id: openwiki-source-7140ea46fe92c94c1c971eb4
    resource: repo://packages/graphing/src/ui/keypad.ts
  - id: openwiki-source-9ad9548e644ee68f25419543
    resource: repo://packages/markup/src/grammar.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# Math keypad and formula preview for short-text answers

A `short_text` item is a single line of text, but many questions are math. The student client therefore gives every short-text field a **math keypad** and a **live preview** of the typed answer rendered as KaTeX. The keypad is a student aid. It does not change what is stored or how the answer is scored. The stored response is the raw text, and the design tool reads that text with the rules in [scoring and results](../design-tool/scoring-and-results.md#auto-scoring-rules-libscoringautots).

The design rationale is in `docs/math-entry-design.md`. Its header predates the build, so trust its Progress section and the source for what shipped. The handwriting idea in that note remains a spike and is not built.

## Student-side behaviour

Everything below lives in the renderer script inside `AssessmentPage.swift`, which the [client overview](overview.md#the-page) describes.

- **Field and preview.** `shortTextField(item)` builds one `input.short-text`. `oninput` calls `renderFormulaPreview`, which turns the value into TeX with `formulaTex` (drop every `$`, escape `%`, `#`, `&` and `~`, trim, turn whitespace runs into `\ `, wrap in `\mathrm{…}`) and renders it with KaTeX in `throwOnError` mode. Keypad presses call the same function, so the preview follows every insertion.
- **Failure handling.** When KaTeX cannot parse a half-typed expression, the last good render stays on screen (`data-last-good`) and a plain note says "Can't read that as math yet — keep typing." KaTeX's red error markup never reaches the page.
- **Hint.** A hint naming the keys appears only where the stem carries `$`. Otherwise the field has no hint. The test is a plain presence check on the stem (see [the markup relationship](#relationship-to-the-markup-and-graphing-packages)).
- **Keypad.** `mathKeypad(item, input, preview)` adds a `Math keys` toggle and a `role=toolbar` pad below the preview. `MATH_KEY_ROWS` defines 22 keys in three rows: six structure keys (fraction, exponent, subscript, square root, parentheses), seven operators and comparisons (times, divide, plus or minus, less than or equal, greater than or equal, not equal, degrees), and nine Greek letters. Structure keys show KaTeX-rendered faces, with a text fallback when KaTeX is absent.
- **Four-function tests.** When the bundle's calculator mode is `four_function`, the pad uses `FOUR_FUNCTION_KEY_ROWS` instead: one row of six keys (fraction, percent, minus, times, divide, decimal point). This reduced pad starts closed even when the stem carries `$`. The question has no use for roots, Greek or exponents on that test.
- **Open by default.** Every short-text field gets the toggle. Outside four-function tests the pad opens by default only when the stem carries `$`, the page's one signal that a question is math-shaped. Open state lives in the item's closure and is not persisted, so a paging turn rebuilds the page and the student re-opens the pad with one click.
- **Insertion.** `insertMath(input, before, after, wrappedBack)` splices the key into the field at the caret, or wraps the selection. A fraction or root with nothing selected inserts an empty structure with the caret in its first slot. A selection becomes the first slot: for a fraction the caret lands inside the denominator, and for `^`, `_` or a root it lands after the closing brace. A symbol key inserts one character. Keys insert Unicode characters where they exist (for example `×`, `≤`, `π`) and LaTeX only for the four structures that have no single character.
- **Posting.** Each key press calls `post(item.id, { type: 'short_text', text: input.value })` after the insertion. The comment ties this to the `change` trap: a programmatic value change fires neither `input` nor `change`, so without the explicit post a student who pressed Next after a keypad edit would hand in the older text.
- **Keyboard and pointer.** The pad is one tab stop with a roving index; arrows, Home and End move within it. Pointer-down is cancelled so the field keeps its caret. A pointer click refocuses the field; a keyboard activation does not, so a student who tabbed to the pad can keep pressing keys.
- **Undo.** The text typed before a key press is one undo step, and the insertion is another (RT slice 3 in the source). See the stacked undo model in [formatted essay editor](rich-text-essay.md).

```mermaid
sequenceDiagram
  participant S as Student
  participant K as Keypad button
  participant F as Short-text field
  participant P as Preview
  participant H as Host bridge
  S->>K: press key by pointer
  K->>F: insertMath at caret or around selection
  K->>P: renderFormulaPreview with new value
  K->>H: post short_text with full value
  Note over K,H: no change event is needed, so the post is explicit
```

Speech also reads the keypad's output. The rendered formula is announced as math through [speech accommodations](speech-accommodations.md) (`testKeypadLatexIsReadAsMath`).

## Relationship to the markup and graphing packages

- **Markup package.** The keypad does not call `packages/markup`. The client's renderer is Swift-hosted script, and its `$` handling is its own. The keypad's hint and its open-by-default gate use a plain test for any `$` in the stem. The authored-text grammar in `packages/markup/src/grammar.ts` is stricter: it opens math on `$…$` and applies a money rule, so a single `$` before a digit opens math only when the run also carries `\`+letter, `^` or `_`. A stem such as a price with one dollar sign therefore opens the keypad even though the grammar would show it as text. The formula preview itself strips every `$` from the answer, which is the reverse direction of the grammar's delimiter handling. See [markup grammar](../architecture/markup-grammar.md) for the stem rules.
- **Graphing package.** The graphing calculator has its own keypad, `packages/graphing/src/ui/keypad.ts`. It is a MathLive-driven component: its `press()` calls `executeCommand` and `insert` on a math field, and it is compiled into the graphing bundle (`GeneratedGraphing.swift`). The short-text keypad shares no code with it. The short-text pad only splices text into a plain `<input>` and never touches MathLive. See [graphing calculator](../graphing/calculator.md).

## What the scorer does with the text

The server does not know about the keypad. It scores the typed text in `design-tool/lib/scoring/auto.ts`:

1. `normalizeShortText` (trim, collapse whitespace, lower-case) and a plain equality check.
2. If that fails and the item has no `exact_form`, `numericAnswersEqual` compares values when both sides parse as numbers (fractions, mixed numbers, scientific notation, thousands separators, a trailing percent). The percent rule is both-sides-or-neither.
3. If that fails and either side carries formula markup (`FORMULA_MARKUP_RE`), `foldFormula` compares both sides after canonicalisation and folding.

`canonicalizeMath` is the shared notation pass. It maps `\times`, `\pi` and similar commands and Unicode super- and subscripts to the characters the keypad inserts, turns `\frac{A}{B}` into `A/B` (with parentheses around a side that is not a single atom) and `\sqrt` into `√`, and leaves `^` in place because an exponent changes the value. A lone `x` between two digit groups becomes `×`. Parentheses are removed only beside a `/` or `√`, so `(2)(3)` is not folded into `23`.

The tests pin the rules. `scoring-numeric-equivalence.test.ts` pins the value rules (`1/2` matches `0.5`, `50%` does not match `0.5`). `scoring-math-fold.test.ts` pins the keypad-shaped notation cases, such as `H_{2}O` against `H2O`. `scoring-auto.test.ts` pins the limit that `10^4` is not `104`. The full match ladder is in [scoring and results](../design-tool/scoring-and-results.md).

`exact_form` is a teacher-authored flag on the answer key, set in the authoring editor. The delivery layer strips it from what students receive (`design-tool/lib/api/deliveryItem.ts`), so only the scorer sees it. It turns off the numeric step and nothing else.

Table cells call `shortTextMatches` through `tableCellMatches` with no options, so a cell always compares by value, and a table has no `exact_form` opt-out of its own. A typed blank in a fill-in-the-blank item passes its own `exact_form` through the same function, so the blank honours the opt-out (see [fill-in-the-blank items](../design-tool/fill-in-the-blank.md#scoring-and-reading)).

## What the teacher sees

Teachers see every short-text answer rendered through the same transform as the student's preview. `design-tool/lib/reporting/shortTextView.ts` exports `renderShortTextAnswer`. It uses `shortTextTex`, which applies the same transform as the student's `formulaTex`, then renders KaTeX in throw mode. When the TeX fails to parse, the answer is shown as escaped plain text. An answer that defines its own macros (`\def`, `\newcommand` and similar, detected by `definesMacro` in `lib/math/macroLimits.ts`) is also shown as escaped plain text, without being passed to KaTeX, because its rendering cost is not bounded by its length. The function never returns unescaped input.

Callers are the review queue route (`app/api/assessments/[id]/review-queue/route.ts`), the per-student results page (`app/dashboard/[id]/results/[attemptId]/page.tsx`), the printable work packet (`app/dashboard/[id]/results/work/page.tsx`) and the scoring queue component (`ScoringQueue.tsx`). The reporting side is covered in [reporting and work packets](../design-tool/reporting-and-packets.md).

## Change navigation

- **Adding or reordering a key.** Edit `MATH_KEY_ROWS` in `AssessmentPage.swift`. `RendererMathKeysTests.testTheTwentyTwoKeysAreInOrder` pins the count and order. `testEveryKeysInsertionParsesInTheRealKatex` checks that every key's insertion parses in the real KaTeX library. Keep the key's `text` fallback meaningful, because it is shown when KaTeX is absent. If the key should also appear on four-function tests, edit `FOUR_FUNCTION_KEY_ROWS` as well; `testAFourFunctionTestGetsSixKeysClosed` pins that reduced pad.
- **Adding a symbol the scorer should recognise.** Add the command to `MATH_COMMANDS` in `auto.ts`. If it is a new trigger character or command, extend `FORMULA_MARKUP_RE`. Then add a case to the table in `scoring-math-fold.test.ts`. A new notation in `formulaTex` (client) must be mirrored in `shortTextTex` (server), so check `short-text-view.test.ts` as well.
- **Changing the preview transform.** `formulaTex` (client) and `shortTextTex` (server) must produce the same TeX. Their tests in `RendererFormulaInputTests` and `short-text-view.test.ts` are the parity guard.
- **Do not** post a different payload shape from a key press. The wire schema for `short_text` is the same field text as typing. See [wire formats](../architecture/wire-formats.md).
- **Non-goals.** No digit pad, no optional keys, and no handwriting (the digit pad is listed as a pilot-feedback item in the roadmap). The client does not score answers. The keypad defines no KaTeX macros of its own and only inserts text, so saved stems do not change.

Ordinary check: `cd client/SecureTestCore && swift test --filter RendererFormulaInputTests` for the preview, and `cd design-tool && bun test test/short-text-view.test.ts` for the teacher render. Run the full client suite only when the change touches the renderer script generally, because `AssessmentPage.swift` is large and shared with the other item renderers.
