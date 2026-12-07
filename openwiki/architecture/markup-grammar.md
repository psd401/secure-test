---
type: Package Reference
title: "@secure-test/markup authored-text grammar (parser and serializer)"
description: The shared parser and serializer for the stored item-text markup (math, bold, italic, picture references and fill-in-the-blank markers), its byte-for-byte round-trip guarantee, how it mirrors the server and client renderers, where the design tool consumes it, and the tests that hold them to one behaviour.
tags: [markup, parser, authoring, testing, editor]
openwiki:
  roles: [architecture, domain, testing]
  change_kinds: [markup-grammar, shared-package]
  source_paths:
    - packages/markup/src/grammar.ts
    - packages/markup/src/rendered.ts
    - packages/markup/src/index.ts
    - design-tool/lib/items/renderItemContent.ts
    - design-tool/lib/items/renderAroundBlanks.ts
    - design-tool/lib/preview/renderHtml.ts
    - design-tool/lib/authoring/markupDoc.ts
    - design-tool/app/dashboard/[id]/RichTextField.tsx
  symbols: [parse, serialize, renderedForm, BLANK_MARKER_RE, parseMath, parseEmphasis, parseItalic, parseWithBlanks, freeSentinel, markupToDoc, docToMarkup, renderAroundBlanks]
  test_paths:
    - packages/markup/test/markup.test.ts
    - packages/markup/test/fixtures/golden.json
    - packages/markup/test/fuzz.ts
    - design-tool/test/markup-golden.test.ts
  invariants:
    - serialize(parse(s)) === s for every string, in plain and blank mode.
    - "[[id]] is a blank node only when parse is called with a blanks option; otherwise it is text."
    - Each golden fixture's renderedForm tree is the same tree the server renderer and the client renderer.js produce.
  validation_commands: ["cd packages/markup && bun test", "cd packages/markup && bun run typecheck"]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-af4125b039ec97988cf4425c
    resource: repo://design-tool/app/dashboard/%5Bid%5D/ItemTypeFields.tsx
  - id: openwiki-source-acc8cbb6b0237ecbfd51c750
    resource: repo://design-tool/app/dashboard/%5Bid%5D/RichTextField.tsx
  - id: openwiki-source-7fd282b8cfceaddd3a881554
    resource: repo://design-tool/lib/authoring/flag.ts
  - id: openwiki-source-058604f9ab4c0a24b7c380b1
    resource: repo://design-tool/lib/authoring/markupDoc.ts
  - id: openwiki-source-95ff5bca8f7fbde75de6740d
    resource: repo://design-tool/lib/authoring/richTextTypes.ts
  - id: openwiki-source-f60bf41771f36729472e20ba
    resource: repo://design-tool/lib/items/renderAroundBlanks.ts
  - id: openwiki-source-66f4b269cf7a71cc2a5a671d
    resource: repo://design-tool/lib/items/renderItemContent.ts
  - id: openwiki-source-5d0c6a3914851e1627815449
    resource: repo://design-tool/test/markup-golden.test.ts
  - id: openwiki-source-9ad9548e644ee68f25419543
    resource: repo://packages/markup/src/grammar.ts
  - id: openwiki-source-c4f2b4a6e1fb90ebaecf09fb
    resource: repo://packages/markup/src/index.ts
  - id: openwiki-source-4f5a6c5bd2b3780d9a3069ce
    resource: repo://packages/markup/test/fixtures/golden.json
  - id: openwiki-source-864c331acd4fbefbff572768
    resource: repo://packages/markup/test/markup.test.ts
  - id: openwiki-source-90da9e3d016b64150af08130
    resource: repo://packages/renderer/README.md
  - id: openwiki-source-e0da5176012aeb3b8c04b81d
    resource: repo://packages/renderer/scripts/check-extraction.sh
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# `@secure-test/markup`: the authored-text grammar

`packages/markup` (`@secure-test/markup`, private workspace package, `exports` points at `src/index.ts`, so consumers read the source directly) is a parser and serializer for the markup string that teachers type into stems, choices, stimuli and labels. It was built as Phase 1 of the [editor redesign](../../docs/editor-redesign-design.md) (R-2, progress 2026-10-25). Its job is to let the editor work on a tree of nodes without changing what is stored: the stored format stays the markup string (R-1), so [wire formats](wire-formats.md) and the export/import round trip are unchanged.

Status: the package is tested in CI and is imported by the design tool in two places. The rich-text authoring field (`RichTextField.tsx`) reaches it through `design-tool/lib/authoring/markupDoc.ts`, behind the R-12 flag. The server renderer `design-tool/lib/items/renderItemContent.ts`, the preview, and the client page renderer do not import the package; each keeps its own copy of the rules. Phase 1 changed no rendered output.

## Public API

| Export | Purpose |
|---|---|
| `parse(markup, options?)` | Returns `MarkupNode[]`. `options.blanks` (`true` or a list of the item's blank ids) enables `[[id]]` blank markers for a fill-in-the-blank stem. Empty or non-string input returns `[]`. |
| `serialize(nodes)` | Concatenates each node's source spelling. Every node keeps what the author wrote, so the output is the input. |
| `renderedForm(nodes, { resolves })` | Projects the tree to what a student sees: escapes folded into text, adjacent text merged, pictures resolved or reported missing. This is the comparable form the golden fixtures are written in. |
| `BLANK_MARKER_RE` | The `[[id]]` pattern, mirroring the schema package's `FILL_BLANK_MARKER_RE`. |
| Node types | `text`, `escape` (`\$`), `math` (`tex`, `display`), `image` (`alt`, `id`, optional `scheme`), `strong`, `em`, `blank`. |

Source: `packages/markup/src/index.ts` re-exports `grammar.ts` and `rendered.ts`.

## The grammar, in order

The rules are the server renderer's, applied in the same order (`grammar.ts` header comment cites `design-tool/lib/items/renderItemContent.ts` and `renderAroundBlanks.ts`).

```mermaid
flowchart TD
    A["markup string"] --> B["split out picture refs: ![alt](asset:uuid), case-insensitive"]
    B --> C["each remaining run: scan $...$ and $$...$$ math (parseMath)"]
    C --> D["each prose run: **bold** first (BOLD_RE, parseEmphasis)"]
    D --> E["inside and between bolds: _italic_ (ITALIC_RE, parseItalic)"]
    E --> F["split on backslash-dollar into escape nodes (textNodes)"]
    F --> G["MarkupNode tree"]
```

1. **Pictures** `![alt](asset:<uuid>)` are split out first, so a picture inside `$…$` splits the formula.
2. **Math.** `$…$` and `$$…$$` are read. `\$` is a literal dollar everywhere. A single `$` followed by a digit opens math only when its run carries `\`+letter, `^` or `_` (the "money rule", C-2 / M-1). An unmatched `$` is text.
3. **Emphasis.** `**bold**` is matched first, then `_italic_` inside and between bolds, by the word-boundary rules of E6. There is no escape syntax: `5**2 and 3**4` is bold.
4. **Blanks** (only with `blanks`). `[[id]]` markers are swapped for a private-use sentinel, the whole stem is parsed once, and sentinels become `blank` nodes, so a blank may sit inside bold or italic. If a sentinel lands inside a formula or an alt text, the stem is parsed segment by segment, as the server's fallback does (`parseWithBlanks`, `freeSentinel`).

Nodes keep the source they were written with. An image keeps the case of its `asset:` scheme, an italic's boundary character stays in the preceding text node, and an escaped dollar is its own node. That is why `serialize` can be a plain concatenation (`serializeNode`).

## Invariants

- **Round trip.** `serialize(parse(s)) === s` holds for every fixture, every construct's canonical spelling, and 5,000 random strings in both modes (`markup.test.ts`). A further property checks that re-parsing the serialized output gives the same tree.
- **Blank mode.** `[[b1]]` is text in plain mode and a `blank` node only when `blanks` is set. A blank list keeps a marker that names no blank as literal text, and a repeated marker stays text after its first occurrence.
- **Sentinel safety.** A stem that already contains U+E000 still round-trips, because the parser picks a private-use character the stem does not contain. The server instead strips U+E000 from a fill-in-the-blank stem before rendering (`renderAroundBlanks` removes it from the text pieces), so this is a known difference rather than a bug.
- **Known disagreements.** The two renderers agree on every plain stem tried. They disagree only when a blank marker sits inside a formula or a picture's alt text: ER-F1 (alt text), ER-F2 (formula with emphasis after it) and ER-F3 (backslash before the marker). Each is pinned in `design-tool/test/markup-golden.test.ts`. The parser follows the server's general rule. The editor should treat such a marker as unrepresentable rather than copy either renderer.

## Server rendering and the blank split

`renderItemContent` tokenizes math first and applies bold and italic only to text tokens, so math and picture refs are never touched by emphasis. Image alt text is HTML-escaped and never parsed as markup.

For a fill-in-the-blank stem, `renderAroundBlanks` joins the stem's text pieces with a sentinel, renders the whole stem once, and substitutes each blank's markup for the sentinels in the output. If the sentinel count changes, or a sentinel sits inside an HTML tag, it falls back to rendering each text segment separately, which is always well-formed. The preview's `renderFillBlankStem` in `design-tool/lib/preview/renderHtml.ts` builds the text and slot arrays and calls it; the preview receives only blank ids, kinds and dropdown option text, never the answer key.

## Relationship to the renderers

The grammar is a deliberate copy, not an import. `BOLD_RE`, `ITALIC_RE` and the tokenizer carry comments that they match `renderItemContent.ts`. Two things keep the copies honest:

- The golden fixtures in `packages/markup/test/fixtures/golden.json` (name, markup, optional `blanks`, expected `dom` tree) are checked against the server renderer byte for byte. Its `serverHtml` helper writes the expected tree as the HTML `renderItemContent` should emit.
- The same fixtures run against the client's bridge-mode `renderer.js` in the client harness's DOM shim (`design-tool/test/helpers/clientRenderer.ts`, which imports the `RenderedNode` type from this package). The differential pass over random markup holds both renderers to the parser.

The client's page-side renderer is `AssessmentPage.rendererScript` in Swift, which `packages/renderer` extracts byte for byte as `renderer.js` (`scripts/check-extraction.sh`). That script does not use this package; the client copy of the rules is kept in step only by the tests above.

The server side of the rules is described in [authoring](../design-tool/authoring.md) (content syntax) and in [fill-in-the-blank items](../design-tool/fill-in-the-blank.md) (`renderAroundBlanks`). The client's page-side renderer is part of the served renderer described in [signed renderer delivery](../client/signed-renderer.md).

## Consumer: the rich-text authoring field

The only runtime consumer is the R-4 rich-text field. `RichTextField.tsx` is rendered only when the R-12 flag is on and the item type uses it (`usesRichTextField`). It loads the stored string with `markupToDoc` and emits the edited markup with `docToMarkup`; the editor never stores its own JSON.

- `markupToDoc` returns `representable: false` when a blank marker sits inside a formula or alt text (`blank_in_math_or_alt`), or when serializing the loaded document would not return the original string (`not_round_trip`). The field then opens read-only with "Show source" rather than rewriting the item.
- `docToMarkup` first serializes the document as-is, then with every typed dollar escaped as `\$`, and keeps the first candidate whose parse matches what the editor shows. If neither matches (for example a typed `**`), it returns `exact: false` and the field warns.

The editor itself is described in [authoring editor](../design-tool/new-authoring-editor.md). The student and teacher preview is described in [interactive preview](../design-tool/interactive-preview.md); it uses the server renderer above, not this package's parser.

## Change recipe

1. Change the rule in `packages/markup/src/grammar.ts` (and `rendered.ts` if the student-visible form changes).
2. Make the same change in `design-tool/lib/items/renderItemContent.ts` or `renderAroundBlanks.ts`, and in the client page renderer if it changes. That renderer is `AssessmentPage.rendererScript` in Swift, which `packages/renderer` extracts byte for byte as `renderer.js`. Nothing in the package build keeps the copies together; only the golden fixtures and the differential tests do.
3. Add or update a golden fixture. The `dom` field is the `renderedForm` shape, so write the expected tree, not HTML.
4. If the change touches the markup accepted by the rich-text field, check `markupDoc.ts`, since its `representable` and `exact` checks depend on the parser.
5. Run the narrow checks below. A change that makes the parser and a renderer disagree shows up in `markup-golden.test.ts`.

Escalation: a change that alters rendered output for existing stems changes what teachers already wrote. Check the golden fixtures and the schema's marker rule (`FILL_BLANK_MARKER_RE` in `packages/schema/src/items.ts`, which the package's `BLANK_MARKER_RE` mirrors) before deciding it is safe.

## Validation

- Narrow: `cd packages/markup && bun test` (fixtures, canonical forms, round trip, 5,000 random strings).
- Types: `cd packages/markup && bun run typecheck`.
- Consumer, when a renderer or the golden fixtures change: `cd design-tool && bun test test/markup-golden.test.ts`. This compares the server renderer and the client harness output with the parser.
- Conditional: `cd design-tool && MARKUP_FUZZ=<n> bun test test/markup-golden.test.ts` for a longer differential pass (the default is 1,500 stems). Run it only when the random-markup check is the question.
- CI runs the package's typecheck and tests in a step named "Markup — typecheck + test" (`.github/workflows/ci.yml`); see [testing and validation](../testing/testing-and-validation.md).

Scope boundary: the server and client renderers do not yet use `packages/markup`, and the client renderer has not moved onto it. The package is used only by tests and by the rich-text field behind the R-12 flag. Do not describe the renderers as consuming the parser.
