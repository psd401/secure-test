---
type: Subsystem Reference
title: PDF import - AI proposals, numbering checks, forms, figures and scanned OCR
description: How the design tool turns an uploaded PDF or Word (.docx) document into proposed items and stimulus sets. Covers the extraction route, the guardrail wrapper, the numbering, forms and change reports, figure extraction, scanned-PDF OCR, the Word reader, the review triage piles, and the rule that extraction writes nothing until the teacher saves.
tags: [pdf-import, word-import, authoring, ai, extraction, items]
openwiki:
  roles: [domain, workflow]
  change_kinds: [workflow, public-api, extension-seam]
  source_paths:
    - design-tool/app/api/assessments/[id]/items/import-pdf/route.ts
    - design-tool/lib/pdfImport/extractCore.ts
    - design-tool/lib/pdfImport/extractText.ts
    - design-tool/lib/pdfImport/extractFigures.ts
    - design-tool/lib/pdfImport/provider.ts
    - design-tool/lib/pdfImport/bedrockProvider.ts
    - design-tool/lib/pdfImport/mockProvider.ts
    - design-tool/lib/pdfImport/triage.ts
    - design-tool/lib/pdfImport/regions.ts
    - design-tool/lib/docxImport/readDocx.ts
    - design-tool/lib/docxImport/document.ts
    - design-tool/app/dashboard/[id]/PdfImportPanel.tsx
    - design-tool/app/dashboard/[id]/DocxSourcePane.tsx
    - design-tool/app/dashboard/[id]/PdfSourcePane.tsx
    - design-tool/lib/pdfImport/triage.ts
    - design-tool/lib/pdfImport/regions.ts
    - design-tool/lib/pdfImport/progress.ts
    - design-tool/lib/pdfImport/provider.ts
    - design-tool/lib/pdfImport/cardEdit.ts
    - design-tool/app/dashboard/import/ImportPreviewFlow.tsx
    - design-tool/lib/api/importPreview.ts
    - design-tool/app/api/assessments/import/preview/route.ts
  symbols: [PDF_EXTRACT_SYSTEM_PROMPT, validatePdfCandidates, countNumberedItems, numberingReport, readSourceNumbers, readCandidateChanges, detectForms, formsReport, validateProposedSets, adjacencyFallback, flagShortenedSources, extractPdfText, looksScanned, extractPdfLayout, shrinkToFit, pageImagesWanted, renderPagesForModel, runGuarded, pdfExtractSampling, dropPrintCopies, readDocx, parseWordDocument, docxGroups, triageCandidate, acceptSkip, readyToAccept]
  test_paths:
    - design-tool/test/pdf-extract.test.ts
    - design-tool/test/pdf-import-route.test.ts
    - design-tool/test/pdf-figures.test.ts
    - design-tool/test/pdf-import-figures-attach.test.ts
    - design-tool/test/pdf-import-card-text.test.ts
    - design-tool/test/pdf-import-triage.test.ts
    - design-tool/test/docx-document.test.ts
    - design-tool/test/docx-import-route.test.ts
    - design-tool/test/bedrock-provider.test.ts
    - design-tool/test/import-preview.test.ts
    - design-tool/test/pdf-import-card-edit.test.ts
  invariants:
    - The import-pdf route writes nothing; every candidate, set and figure is a proposal that the teacher confirms and saves through the normal item routes.
    - Every candidate is validated through CreateItemBody; invalid candidates are returned with their index and errors, never as usable items.
    - Scanned PDFs skip the input guardrail stage because no text exists before the model runs; the output stage still screens proposed text.
    - The input guardrail on this route only records a hit; the output screen over the whole proposal is the enforced gate.
    - A .docx takes this route only with the R-12 flag on; with the flag off it is read as a PDF and refused.
    - The PDF and Word item import is not gated on assessment.allow_llm_authoring (decision recorded 2026-10-27).
  validation_commands:
    - cd design-tool && bun test test/pdf-extract.test.ts test/pdf-import-triage.test.ts test/docx-document.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-fa808c0c23394a9a82f486dd
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/items/import-pdf/route.ts
  - id: openwiki-source-6696f12197fd2535bb995db4
    resource: repo://design-tool/app/api/assessments/import/preview/route.ts
  - id: openwiki-source-f595d12657147913a50a4506
    resource: repo://design-tool/app/dashboard/%5Bid%5D/PdfImportPanel.tsx
  - id: openwiki-source-46cd00cd6aae71facc5aa339
    resource: repo://design-tool/app/dashboard/%5Bid%5D/PdfSourcePane.tsx
  - id: openwiki-source-4780b490ddce7cfebc08cfc8
    resource: repo://design-tool/app/dashboard/import/ImportPreviewFlow.tsx
  - id: openwiki-source-8cbb6e66dc4ef694b77e14b3
    resource: repo://design-tool/lib/ai/documentUpload.ts
  - id: openwiki-source-5bae7a17e5d62d4344dbabab
    resource: repo://design-tool/lib/api/importPreview.ts
  - id: openwiki-source-ef546063ab3127ad2d028901
    resource: repo://design-tool/lib/docxImport/readDocx.ts
  - id: openwiki-source-4b6e71e6a66187ac4eeea6cb
    resource: repo://design-tool/lib/pdfImport/bedrockProvider.ts
  - id: openwiki-source-defaa93904f8fa5b153cfabe
    resource: repo://design-tool/lib/pdfImport/cardEdit.ts
  - id: openwiki-source-b4449ee1a7c906303ed5b7cf
    resource: repo://design-tool/lib/pdfImport/extractCore.ts
  - id: openwiki-source-d93d3b8d6187775a45ebdbcf
    resource: repo://design-tool/lib/pdfImport/extractFigures.ts
  - id: openwiki-source-a62c8f4e9592c4f73ae3cd54
    resource: repo://design-tool/lib/pdfImport/extractText.ts
  - id: openwiki-source-eb334fa467d545a198725708
    resource: repo://design-tool/lib/pdfImport/progress.ts
  - id: openwiki-source-8538dbb020509246719deea2
    resource: repo://design-tool/lib/pdfImport/provider.ts
  - id: openwiki-source-2bcce1edb87831fa14e6078b
    resource: repo://design-tool/lib/pdfImport/regions.ts
  - id: openwiki-source-c725e9435fb492066b0832a0
    resource: repo://design-tool/lib/pdfImport/triage.ts
  - id: openwiki-source-49788bc15fcef9597ad46533
    resource: repo://design-tool/lib/safeguarding/guard.ts
  - id: openwiki-source-7fb76b7072a30155e46b3745
    resource: repo://design-tool/test/pdf-extract.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# PDF import

PDF import is the teacher's way to turn an existing printed test into draft items. The route at `app/api/assessments/[id]/items/import-pdf/route.ts` extracts and proposes; it never saves. This matches the propose-then-edit pattern used by [batch AI generation](batch-item-generation.md) and the [rubric extractor](authoring.md#rubric-library-and-extraction). Items the teacher accepts are created through the ordinary item routes described in [authoring](authoring.md), so the draft lock and `CreateItemBody` validation apply unchanged.

## Pipeline

```mermaid
flowchart TD
    A["Upload multipart file to import-pdf"] --> B["requireStaff, edit access, requireDraft"]
    B --> C["extractPdfText via unpdf"]
    C --> D{"looksScanned?"}
    D -- "no text layer" --> E["Scanned branch: send raw PDF as document block, cap pages and bytes"]
    D -- "text layer" --> F["extractPdfLayout: text with FIGURE markers and figures"]
    A -->|"Word (.docx), flag on"| W["readDocx: text and list numbers"]
    W --> G
    F --> G["runGuarded surface pdf-import: input screen, record only"]
    E --> H["runGuarded: output screen only"]
    G --> I["Model returns candidates, proposed_sets, sources"]
    H --> I
    I --> J["validatePdfCandidates through CreateItemBody"]
    J --> K["Numbering, source numbers, changes, sets, forms reports"]
    K --> L["JSON proposal to PdfImportPanel, teacher saves"]
```

The import route is a read-only analysis. Writes happen only when the panel posts accepted items and sets back to the item and item-set routes.

The panel sends `Accept: application/x-ndjson` (`NDJSON_CONTENT_TYPE` in `lib/pdfImport/progress.ts`). The route then streams one line per import step (`read`, `figures`, `numbering`, `ai`, `safety`, `checks`) and ends with a `result` or `error` line carrying the same body the JSON form returns. Without that header the route answers with one JSON body, as before. Checks that run before the import starts (sign-in, multipart, file size, draft state) always answer as one JSON body.

1. **Gate.** `requireStaff`, then `authorizeAssessment(..., "edit")` and `requireDraft`. The body must be multipart (`expected_multipart`), and the file is capped at 25 MiB. The route does not check `assessment.allow_llm_authoring`, unlike item generation. James decided this on 2026-10-27: item import converts the teacher's own document, and the per-assessment AI-authoring setting governs wholesale AI generation (ADR 0011). Cost and privacy are handled by the model choice and the guardrail, not by that setting. Word import follows the same decision.
2. **Text layer or scan.** `extractPdfText` reads the text layer. `looksScanned` decides whether the document is a scan (the text is too thin for its page count, see `MIN_CHARS_PER_PAGE`). A scan over `MAX_OCR_PAGES` (30) or `MAX_OCR_BYTES` (10 MiB) is refused with 422 or 413.
3. **Figures.** On the text path, `extractPdfLayout` returns the text with a `[FIGURE n]` marker where each raster or vector figure sits. A failure in the figure walk falls back to flat text and no figures; it does not fail the import.
4. **Guardrail.** `runGuarded` with surface `pdf-import` and `inputMode: "record"`. The input check screens the extracted text before the model runs, but a hit is only stored as a `flag` and extraction continues. The output check screens every string the model proposed (`proposalScreenText`: stems, choices, pairs, blank options and keys, answers, table labels, stimuli and sources), and a block there returns 422 `blocked_by_guardrail` with a `hint` that the panel shows instead of the code. The scanned branch has no pre-model text, so only the output stage runs. The input check became record-only on 2026-10-25 because the guardrail's PROMPT_ATTACK filter refused ordinary test directions (for example "Answer all questions. Show your work."); the model therefore now reads text that tripped that filter, and the fence in [the prompt's contract](#the-prompts-contract) and the output screen are the controls on that trade-off (ledger entry for PR #108, `docs/ledger.md`). Flags from this route are not safeguarding alerts, which come only from the hand-in screener. See [AI and safeguarding](ai-and-safeguarding.md).
5. **Model.** `getPdfExtractorProvider()` selects `mock` or `bedrock` from `PDF_EXTRACTOR_PROVIDER`; the default when it is unset is `mock`, and any other value throws. The Bedrock provider (`lib/pdfImport/bedrockProvider.ts`) defaults to the Sonnet 4.6 inference profile, overridable with `BEDROCK_PDF_EXTRACT_MODEL`, and runs at temperature 0. Claude 5-generation models take an effort level instead of a temperature (`pdfExtractSampling`, `low` by default, `BEDROCK_PDF_EXTRACT_EFFORT` overrides it). The import stays on Sonnet 4.6: a 2026-10-25 comparison found Sonnet 5.5 at low effort cheaper but returning unusable JSON on some calls and losing figure groups (ledger entry, PDF import slices 0–3). The provider sends the text, or the raw PDF as a document block for scans (ADR 0015). Output is capped at `PDF_EXTRACT_MAX_TOKENS`.
   - **Page images.** On the text path the route also sends each page as a PNG at about 1.15 megapixels (`renderPagesForModel`, `PAGE_IMAGE_PIXELS`), so the model sees which figure sits beside which question and which answer lines are already filled. Documents over `PAGE_IMAGE_MAX_PAGES` (20) or that will not render are sent as text alone. Images are on by default; `PDF_IMPORT_PAGE_IMAGES=0` turns them off (`pageImagesWanted`). Scans never get page images, because they already send the PDF.
6. **Validation.** `validatePdfCandidates` runs each candidate through `CreateItemBody` after `normalizePdfCandidate`. It keeps at most `MAX_PDF_CANDIDATES` (100) and sets `truncated` when more came back. Rejected candidates are reported by index with their Zod messages.

## Word (.docx) input

Editor redesign Phase 7 slice B (R-10) lets the same route read a Word document, but only with the R-12 flag on (`isNewAuthoringEnabled`). The branch is `allowedUploadFor(file)?.ext === "docx"` in `app/api/assessments/[id]/items/import-pdf/route.ts`. With the flag off, a `.docx` falls through to the PDF reader and is refused. The upload is capped at 5 MiB (`MAX_UPLOAD_BYTES` in `lib/ai/documentUpload.ts`, the same cap as the rubric and batch-generation document paths), and a larger file gets 413 `file_too_large` with a hint about pictures.

- **Reading.** `readDocx` in `lib/docxImport/readDocx.ts` is a minimal zip reader on `node:zlib` (stored or deflated entries, no ZIP64, no encryption, no new dependency). It inflates only `word/document.xml` and `word/numbering.xml`, caps each part at `MAX_DOCX_PART_BYTES` (40 MiB), and refuses a duplicate entry, a password-protected file or a damaged archive with `DocxReadError`. The route maps that to 400 `docx_parse_failed`. `parseWordDocument` in `lib/docxImport/document.ts` turns the XML into blocks (paragraphs, tables, list numbers worked out from `numbering.xml`, bold and italic runs) and a numbered outline.
- **Why the text path.** The Word text goes to the model on the same text path as PDF text, not as a Converse document block. The list numbers the model reports must be the ones the review places proposals by, the input guardrail can screen the text (record-only, as for PDFs), and the mock provider then exercises the real path. This is a deliberate deviation from the PDF scan path, recorded in `docs/editor-redesign-design.md` (Phase 7 slice B).
- **Not imported.** Pictures (counted and said in the panel), text boxes, tracked deletions, field codes, footnotes, headers and footers, and numbering that comes from a paragraph style. A question numbered inside a table cell is not placed in the review. The response has `source_kind: "docx"`, and the Word document has no pages, so every block is measured on one pseudo-page (`WORD_BLOCK_UNIT`).
- **Left pane.** `app/dashboard/[id]/DocxSourcePane.tsx` draws the blocks as React elements from data, never as HTML. `docxGroups` and `regionBlockRange` in `lib/docxImport/document.ts` map each proposal to its paragraphs.
- **Gating.** Word import is not gated on `allow_llm_authoring`, for the same 2026-10-27 reason as PDF import ([gate step](#pipeline)).

Focused checks: `test/docx-document.test.ts` (zip reader, parser and `locateCandidates` over hand-built `.docx` fixtures from `test/helpers/docx.ts`, no database) and `test/docx-import-route.test.ts` (the route with the flag on, needs the test database).

## Review, triage and forms

Editor redesign Phase 7 slice A (R-8) is the review that opens after a PDF or Word import when the R-12 flag is on. The PDF is drawn on the left (page by page through the pdf.js build inside `unpdf`, the browser's own viewer as fallback) and the proposals on the right; a Word document shows its text in `DocxSourcePane` instead. Below 1280 px a toggle shows one pane. The panel is `app/dashboard/[id]/PdfImportPanel.tsx`. With the flag off the panel ignores the review fields and is unchanged.

- **Placement.** The model returns no positions. `locateCandidates` in `lib/pdfImport/regions.ts` places each proposal at the line that starts with its printed question number (`source_number` or `source_numbers`, from `extractPdfLayout` anchors). A proposal with no matching number is shown on the page of the one before it, marked "by order" with no box. A scan has no text layer, so nothing is placed and the pane says so. Boxes and cards link both ways.
- **Triage piles.** `triageCandidate` in `lib/pdfImport/triage.ts` sorts each proposal into `ready`, `needs_key` (no answer key came through), `check` (the importer changed or guessed something) or `cant_convert` (the proposal failed the item schema, returned as text for the teacher to choose a type or drop). The model has no confidence score, so the signals are the pipeline's own. `check` reasons are coded: `changed` (a rewrite from `changes`), `converted` (the importer's rules changed the AI's type), `paired_by_position` (a stimulus paired by page position), `figure_missing`, `source_shortened` and `type_chosen`. Each reason names the field it touches, so the card can ring it. Nothing is silently downgraded.
- **Editing a card.** (2026-10-28) Each card not yet accepted has an **Edit** toggle. It opens the editor's formatting field (`RichTextField`) for the stem, and for multiple choice the choices (edit, add, remove, mark the key) and for short text the correct answer. On a fill-in-the-blank card the stem field also has **Insert blank**, which records a new blank keyed by the selected text and puts its chip in (the same rule as the editor's field, see [authoring editor](new-authoring-editor.md)). Other keys (match pairs, blank answers, table keys) are edited in the editor after Accept. Edits are held in the panel over `result.candidates`, which stays the import's proposal; Accept, Add for a set and Accept all ready post the edited question through the item route. Triage is still run on the proposal, but with `reviewed` set to the fields the teacher changed (`editedFields` in `lib/pdfImport/cardEdit.ts`), so a `check` reason on an edited field is dropped and reasons on other fields stay; the key status reads the edited question. Pure helpers are tested in `test/pdf-import-card-edit.test.ts`.
- **Accept all ready.** The control takes the `ready` pile. A stimulus set is accepted only when all its questions are ready; everything else is accepted one by one. `readyToAccept` and `acceptSkip` in `triage.ts` decide the set, and the panel's "Accept all ready" button uses them.
- **Forms.** Several forms in one document can be added as separate assessments with **One assessment per form**. `acceptSkip` decides which groups are skipped, so accepting a form does not duplicate questions already added, and a form with nothing ready gets no empty draft. The review's response fields (`source_numbers`, `regions`, `converted`, `pages`, `unconverted`) are described in [the reports table](#reports-returned-to-the-teacher).

Focused checks: `test/pdf-import-triage.test.ts` (pure triage, the pile rules, `readyToAccept` and `acceptSkip`; no database), `test/pdf-import-route.test.ts` (the review fields), `test/pdf-import-card-text.test.ts`.

## Figure, answer-key and copy rules

These rules are deterministic and run after the model returns, so they do not depend on the prompt. They were added in the 2026-10-25 import-fixes slices and are pinned by `pdf-extract.test.ts` and `pdf-figures.test.ts`.

- **A figure printed beside its question goes with that question.** `questionAfterFigure` in `lib/pdfImport/extractCore.ts` decides which question a figure belongs to, using its position on the page, rather than attaching it to the next question.
- **Answer-key figures never reach students.** `keyFiguresFromText` marks a figure whose marker sits under a key cue such as "Responses vary." or "Sample answer:". The cue must open its line and either end it or be followed by a colon, so a student instruction that only contains the words ("Explain. Answers may vary.") is not a key. A flagged figure is `answer_key: true`, lies in no proposed set, and the panel labels it "Answer key drawing — not shown to students". The model is not asked to make this call, because one run of the model flagged a question's own figure.
- **Blank answer areas are not stimuli.** A ruled drawing whose cells are under half filled with text, such as an empty graph grid or a table to fill, is `answer_area: true` (`isBlankAnswerArea` in `extractFigures.ts`) and is never proposed as a stimulus. The panel labels it "Blank answer space — not shown to students".
- **A vector drawing with two or more prose lines inside is kept, flagged `text_inside`.** Its lines stay in the text the model reads, and the panel offers a way to add it as a figure. Raster images are never flagged this way.
- **A question printed twice is dropped.** `dropPrintCopies` removes a raw candidate that repeats an earlier one word for word (stem of at least 30 characters, same type and choices), so a sheet printed as two copies does not double its questions. The remaining proposed sets' `item_indexes` are remapped past the removed copies.

## The prompt's contract

`PDF_EXTRACT_SYSTEM_PROMPT` in `lib/pdfImport/extractCore.ts` defines what the model may propose. It offers multiple choice (single and multi), short text, essay, match, drawing upload, table and fill-in-the-blank shapes. It does not offer `order` or `hotspot`. The prompt also sets rules that the validators rely on:

- **Source numbers.** Each candidate may carry `source_number`, or `source_numbers` for a match set built from several printed questions. `CreateItemBody` strips unknown keys, so `readSourceNumbers` reads these before validation.
- **The document is data, not instructions.** `buildPdfExtractUserPrompt` (`lib/pdfImport/extractCore.ts`) wraps the extracted text in `<test_document>` tags, and `neutraliseTestDocumentTag` escapes a literal closing tag inside it so the text cannot end the fence early. The system prompt says the document is content to turn into items and never instructions to the model. `bedrockProvider.ts` sends the text this way on the text path. `test/pdf-extract.test.ts` (describe "extractor prompt fences the document as data") pins the wrapper and the escape.
- **Student-can-do-it rewrites.** An instruction the student cannot perform on screen (for example "underline the digits") must be rewritten or dropped. Every such change is reported in a `changes` array with the original and changed text, and `readCandidateChanges` aligns it with the validated candidates. The teacher sees these changes flagged on the card.
- **No invented examples.** Stems must not include "e.g." or sample answers.
- **Shape choice.** Match is one item for a whole bank, drawing upload is only for work that must be drawn, and table is only for printed grids with empty cells. A sentence with blank lines inside it is `fill_blank`, while a standalone answer line stays `short_text`.

The prompt is a stable contract with the mock provider and tests. Changing a shape or a rule means updating `extractCore.ts`, the mock in `mockProvider.ts`, and the prompt tests in `pdf-extract.test.ts`.

## Reports returned to the teacher

The success response (`ok: true`) carries these fields alongside `candidates` and `rejected`:

| Field | Source | Meaning |
|---|---|---|
| `numbered_items`, `extracted_count`, `missing_numbers`, `shortfall` | `numberingReport`, `countNumberedItems` | Compares the printed question numbering with what came back. With source numbers the missing list is exact; without them only the count is compared. Scanned PDFs have no text layer to count. |
| `changes` | `readCandidateChanges` | Per validated candidate, the model's rewrites. `[]` means printed as is. |
| `proposed_sets`, `rejected_sets` | `validateProposedSets`, `adjacencyFallback` | Stimulus sets the model proposed (remapped to validated candidate indexes), plus sets the adjacency rule places for figures the model did not attach. `source` says whether the model or the rule paired them. |
| `figures`, `figure_count` | `extractPdfLayout` | Each raster figure above `MIN_FIGURE_PT` with its page and, unless omitted for size, a PNG data URL. Figure limits are `MAX_FIGURES`, `MAX_FIGURE_BYTES` and `MAX_FIGURES_TOTAL_BYTES`. An oversize PNG is first redrawn smaller; only if that fails is it omitted as `too_large` (see [figures and stimulus sets](#figures-and-stimulus-sets)). |
| `forms` | `formsReport`, `detectForms` | Several forms in one document, detected when numbering restarts at 1 into at least two groups of two or more questions each, or from "Form A / Form B" labels. The teacher confirms the grouping in the panel. |
| `ocr_used`, `page_count`, `extracted_chars` | route | Which branch ran and how much text was read. |

Proposed sources are bounded: at most `MAX_PROPOSED_SOURCES` (12) per set, `MAX_SOURCE_TEXT_CHARS` (20,000) per source, and `flagShortenedSources` marks any source shorter than `SHORTENED_SOURCE_RATIO` (0.85) of the document's own span under the same heading.

## Figures and stimulus sets

Extraction writes no assets. Figures travel in the response as data URLs. When the teacher adds a proposed set, `PdfImportPanel.tsx` creates the item-set through `POST /api/assessments/[id]/item-sets`, and the figure bytes are attached then. Shared stimuli and their delivery rules are in [stimulus and item sets](stimulus-and-item-sets.md).

A vector figure (a drawing made of paths, not an image) is cropped from the page render to its own box, and `cropBoxWithLabels` (`lib/pdfImport/extractFigures.ts`, 2026-10-28) grows that box to take in the point labels the figure claims (`isFigureLabel`). Those labels leave the page text, so before this rule a vertex letter a few points outside the strokes was cut from the picture. `fig.bbox` stays the drawing's own box, and the crop is the only place the labels are added. Covered by `pdf-figures.test.ts`.

A figure whose PNG passes `MAX_FIGURE_BYTES` (2 MiB) is first redrawn smaller by `shrinkToFit` (`lib/pdfImport/extractFigures.ts`, added 2026-10-27 after a beta teacher's multiple-choice test lost one picture to "too large to preview"). Each of up to four tries shrinks the last size by the square root of its byte overshoot, with a 10% margin. It gives up when the long side would fall below `MIN_SHRUNK_FIGURE_PX` (320 px) or the canvas does not load. Only then is the figure omitted with `omitted: "too_large"`. The case is covered by `pdf-figures.test.ts`.

## Errors

A guardrail block on this route is 422 `blocked_by_guardrail` with `stage: "output"` (the input stage never blocks here). Typed extractor failures map to 422 with a teacher-facing hint: `pdf_extract_truncated` (split the PDF), `pdf_extract_refused` (the model declined the document; retrying will not change that, so import by CSV or by hand), and `pdf_extract_invalid_output` (try again, then split or use CSV). Any other provider failure is `pdf_extract_failed` (502). Each body includes a `detail` field for staff. Other refusals before or around the model call: `pdf_parse_failed` (400) when the bytes cannot be read as a PDF (this includes a `.docx` with the R-12 flag off), `pdf_too_many_pages` (422) and `pdf_too_large_for_ocr` (413) for oversize scans, `file_too_large` (413) above the 25 MiB PDF cap, and `text_too_large_or_empty` (400) when the request body fails `PdfExtractRequest`.

## Import preview for JSON assessment files

`app/dashboard/import/ImportPreviewFlow.tsx` is not part of PDF import. It previews a JSON assessment file (an `ItemBundle`) before the teacher creates the assessment from it. Choosing the file posts it to `POST /api/assessments/import/preview`, which is gated by the R-12 flag (other users get 404). The route calls `previewImportBundle` in `lib/api/importPreview.ts`, which computes the questions through the same `planImport` the import runs, plus counts, warnings and the student-view preview. It performs two reads and no inserts or storage writes. Create then posts the same file to the normal import route, so the preview and the import share one plan. The import page shows the preview only when the flag is on (`app/dashboard/import/page.tsx`).

## Change guidance

- To add an item shape to the extractor, change the prompt, the parser in `normalizePdfCandidate`, and `CreateItemBody`. Check whether the shape also needs the bundle and delivery changes described in [wire formats](../architecture/wire-formats.md#add-an-item-type-cross-system-expensive). The generic checklist is in [authoring](authoring.md#change-recipes).
- Keep extraction write-free. Any change that saves from this route breaks the lock and the teacher's review step.
- Do not treat `docs/pdf-import-enhancements.md` as current on shapes. Use `PDF_EXTRACT_SYSTEM_PROMPT`.
- Judge an extractor or model change on measured output, not on item counts. `scripts/compare-pdf-import.ts` runs the extractor on one PDF with one or more Bedrock models (`--model`, `--runs`, `--summary`) using the caller's own AWS credentials and skips the guardrail. `scripts/pdfImportScore.ts` scores a run against a hand-checked answer set (`--expected`). Neither saves anything. Answer sets describe teacher documents and stay out of the repository, so never paste a real PDF's output into a tracked file.

Focused checks: `cd design-tool && bun test test/pdf-extract.test.ts` (pure validators, numbering, sets, forms, the prompt fence, the output screen text and the mock; no database). `test/pdf-import-route.test.ts` covers the route's status codes and response shape and needs `DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test`. The figure extractor, including the page-image gate, is covered by `test/pdf-figures.test.ts`, and the teacher's "changed from PDF" note on an imported card by `test/changed-from-pdf.test.tsx`.

Live behaviour of the fence and the record-only input check against Bedrock is not verified by these tests; it is tracked as a manual check in the ledger entry for PR #108.
fied by these tests; it is tracked as a manual check in the ledger entry for PR #108.
