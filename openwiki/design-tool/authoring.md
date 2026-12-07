---
type: Subsystem Reference
title: Authoring
description: How teachers create assessments and the eleven item types, item sets (shared stimulus), the editor flow in the previous and new editors, item write routes, reordering, in-place type change, the draft/published lock, the publish readiness checklist, and bundle import/export, PDF and CSV import, and the server-rendered preview.
tags: [authoring, items, editor, reordering, publish-lock, readiness, import-export, pdf-import, preview, katex]
openwiki:
  roles: [domain, workflow]
  change_kinds: [public-api, persistence, extension-seam]
  source_paths:
    - design-tool/lib/api/items.ts
    - design-tool/lib/api/itemSets.ts
    - design-tool/lib/api/requireDraft.ts
    - design-tool/lib/api/exportBundle.ts
    - design-tool/lib/api/importBundle.ts
    - design-tool/lib/api/duplicateAssessment.ts
    - design-tool/lib/api/shares.ts
    - design-tool/lib/api/itemIntegrity.ts
    - design-tool/lib/pdfImport/extractCore.ts
    - design-tool/lib/items/renderItemContent.ts
    - design-tool/lib/preview/renderHtml.ts
    - design-tool/lib/richText/essayHtml.ts
    - design-tool/lib/richText/renderEssayAnswer.ts
    - design-tool/lib/authoring/flag.ts
    - design-tool/lib/authoring/typeChange.ts
    - design-tool/lib/authoring/pageGroup.ts
    - design-tool/app/api/assessments/[id]/items/route.ts
    - design-tool/app/api/assessments/[id]/items/[itemId]/route.ts
    - design-tool/app/api/assessments/[id]/items/reorder/route.ts
    - design-tool/app/api/assessments/[id]/items/import-pdf/route.ts
    - design-tool/app/api/assessments/[id]/items/import/route.ts
    - design-tool/app/dashboard/[id]/AssessmentEditor.tsx
    - design-tool/app/dashboard/[id]/InsertQuestionMenu.tsx
    - design-tool/app/dashboard/[id]/ItemTypeFields.tsx
    - design-tool/app/dashboard/[id]/readiness.ts
    - design-tool/lib/api/importItemsCsv.ts
  symbols: [CreateItemBody, UpdateItemBody, ReorderBody, parseItemBody, itemConfigForWrite, effectiveScoringMethod, requireDraft, isAnswerKeyOnlyPatch, isUnlockOnlyPatch, isFeedbackSettingsOnlyPatch, splitSetInOrder, changeItemType, typeChangeTargets, questionGaps, stimulusGaps, readinessChecks, beforePublishing, isPageGroup, isNewAuthoringEnabled, buildExportBundle, importBundleForOwner, assertItemsAreBundleable, PDF_EXTRACT_SYSTEM_PROMPT, validatePdfCandidates, sanitizeEssayHtml, essayResponseForStorage, renderEssayAnswerHtml]
  test_paths:
    - design-tool/test/items-api.test.ts
    - design-tool/test/answer-key-only-patch.test.ts
    - design-tool/test/item-sets-api.test.ts
    - design-tool/test/item-readiness.test.ts
    - design-tool/test/authoring-type-change.test.ts
    - design-tool/test/authoring-editor.test.ts
    - design-tool/test/import-api.test.ts
    - design-tool/test/preview-render.test.ts
    - design-tool/test/pdf-extract.test.ts
    - design-tool/test/pdf-import-route.test.ts
    - design-tool/test/import-items-csv.test.ts
    - design-tool/test/csv-parse.test.ts
    - design-tool/test/duplicate-assessment.test.ts
    - design-tool/test/rich-text-essay-html.test.ts
    - design-tool/test/rich-text-essay-render.test.ts
  invariants:
    - A published assessment rejects item and metadata edits with 409 assessment_published_editing_locked, except status back to draft, answer-key-only or standards-only item PATCHes, and feedback-settings or highlighting-only assessment PATCHes.
    - Export carries answer keys (teacher to teacher); the student path never uses it.
    - Items of one item set must be contiguous in position order.
  validation_commands:
    - cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/items-api.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-820108d931cf55ae3d2b0fd7
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/items/%5BitemId%5D/route.ts
  - id: openwiki-source-8acf301d4f8ae37831dc0fb9
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/items/reorder/route.ts
  - id: openwiki-source-f27a823571c957341076ec09
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/items/route.ts
  - id: openwiki-source-b5bb520bf9d57597a4bb8a6a
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/route.ts
  - id: openwiki-source-78ece4962e26202457dd1efa
    resource: repo://design-tool/app/dashboard/%5Bid%5D/AssessmentEditor.tsx
  - id: openwiki-source-af4125b039ec97988cf4425c
    resource: repo://design-tool/app/dashboard/%5Bid%5D/ItemTypeFields.tsx
  - id: openwiki-source-416f609e910ff3cb9873a10d
    resource: repo://design-tool/app/dashboard/%5Bid%5D/readiness.ts
  - id: openwiki-source-f444030ec77e3650f6556bed
    resource: repo://design-tool/components/app/PublishDialog.tsx
  - id: openwiki-source-8f31aca9dd6f315657e14763
    resource: repo://design-tool/db/schema.ts
  - id: openwiki-source-b6b6142610786a17278802a1
    resource: repo://design-tool/lib/api/items.ts
  - id: openwiki-source-6a5e9d30f7810cda837e052a
    resource: repo://design-tool/lib/api/itemSets.ts
  - id: openwiki-source-af99a3708adfe5c197ca26d9
    resource: repo://design-tool/lib/api/requireDraft.ts
  - id: openwiki-source-7fd282b8cfceaddd3a881554
    resource: repo://design-tool/lib/authoring/flag.ts
  - id: openwiki-source-1062c64ac42635e4b25a766a
    resource: repo://design-tool/lib/authoring/pageGroup.ts
  - id: openwiki-source-e4aaccf43a00fa5548c065f8
    resource: repo://design-tool/lib/authoring/typeChange.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Authoring

Teachers author in `/dashboard/*` (pages under `design-tool/app/dashboard/`), which call the same `/api/assessments/**` routes any other client could. Every route starts with `requireStaff()` and then `authorizeAssessment(db, session, id, level)` ([auth and access](auth-and-access.md)); authoring writes need `edit`, sharing/archiving/deleting need `own`.

## Concepts

- **Assessment** (`assessments` table): name, description, `time_limit_seconds`, `allow_clipboard`, `allow_llm_authoring`, `allow_highlighting` (see [passage highlighting](passage-highlighting.md)), `student_layout` (`scroll`/`paged`, rendered by the student client as described in [paged delivery](../client/paged-delivery.md)), instant-feedback settings, accommodation lists, `status` (`draft` | `published`), `archived_at`. Columns are explained in [data model](data-model.md).
- **Item** (`items`): `type` is one of the eleven `ITEM_TYPES` in `db/schema.ts`: `multiple_choice_single`, `multiple_choice_multi`, `short_text`, `essay`, `match`, `order`, `hotspot`, `drawing_upload`, `table`, `fill_blank` and `graph`. Type-specific fields live in the `items.config` jsonb bag (`ItemConfig` in `db/schema.ts`): rubric, pairs, sequence, regions, cell keys, blanks, `scoring_method`, `exact_form`, `rich_text`, and for a graph item its board (`graph_board`) and answer key (`graph_key`). The write boundary (`lib/api/items.ts`: `CreateItemBody`, `UpdateItemBody`, `itemConfigForWrite`) decides which keys may be persisted; the column itself enforces nothing. The `fill_blank` type (sentence with dropdown or typed blanks) is documented in [fill-in-the-blank items](fill-in-the-blank.md), and the `table` type (column and row grid with optional cell keys) in [table items](table-items.md). The `hotspot` type (regions drawn on a picture) is in [hotspot items](hotspot-items.md). The `order` type (steps the student puts in sequence) is in [ordering items](order-items.md), and the `match` type (pairs, one dropdown per left entry) is in [match items](match-items.md). The `graph` type (objects placed on a snapped grid, auto-scored when it has a key) is the graphing-calculator item; its board and key are written by `itemConfigForWrite`.
- **Item set** (`item_sets`, `lib/api/itemSets.ts`): one stimulus (passage, figure, data table, or several labelled sources) shared by consecutive items. A set has no position of its own; its items must be contiguous and the reorder route refuses an order that splits one. Layout is `inline`, `own_page` or `side_by_side`; the server stores the value it is sent, and the editor switches an `inline` set to `side_by_side` when its first source is added ([layout](stimulus-and-item-sets.md#layout)). A set can be "source-backed" (E12): its stimulus is each student's own earlier answer (`lib/api/setSources.ts`). Labelled multi-source readings and the per-student delivery of these sets are covered in [stimulus, item sets and multi-source readings](stimulus-and-item-sets.md). A set whose last question is deleted is deleted with it.
- **Page group**: an item set with no stimulus text, no sources and no source link, over two or more questions, is a group of questions kept on one student page, not an unfinished stimulus. `isPageGroup` (`lib/authoring/pageGroup.ts`) infers this; the readiness checks skip such a set. A single question with an empty stimulus is still flagged.
- **Essay word count**: an essay may carry `config.max_word_count` (a positive integer, the limit) and `config.show_word_count` (a boolean, a running count with no limit). `show_word_count` is essay-only, stored only when on, refused for a change on a published assessment (409, the publish lock), and carried by export and import (`exportBundle.ts`, `importBundle.ts`). The student page reads both keys from the delivery bundle; see [client rich-text essays](../client/rich-text-essay.md#word-count). Tests: `items-api.test.ts` (describe "essay show_word_count (U-22)") and `delivery-api.test.ts` (test "U-22: an essay carries show_word_count only when on").
- **Scoring method**: `auto | ai | human | hybrid`. Absent means the type default via `effectiveScoringMethod` (MC and short text auto, essay human; a keyless table or fill-in-the-blank item is hand-scored until its first key, and a graph item is hand-scored until it has a key). See [scoring](scoring-and-results.md#who-writes-a-score).
- **AI short answer key** (2026-10-27): a `short_text` item may be scored `ai` or `hybrid`, and then it carries a holistic rubric in `items.config.rubric` (`ShortTextItem` in `lib/api/items.ts`). `validateShortAnswerRubric` refuses a rubric on any other method, a non-holistic style, and a level that earns points without a descriptor. `itemConfigForWrite` keeps the rubric only while the method is `ai` or `hybrid`, and drops the method when a write leaves it AI without a rubric. The key is read only by the AI scorer, and the student delivery bundle does not carry it (the wire shapes are in [wire formats](../architecture/wire-formats.md)). Scoring rules are in [batch and per-essay AI scoring](scoring-and-results.md#batch-and-per-essay-ai-scoring); the editor control is described in [authoring editor](new-authoring-editor.md).
- **Content syntax** (stems, choices, stimuli): KaTeX `$…$` / `$$…$$` plus `![alt](asset:<uuid>)` image refs, rendered server-side by `lib/items/renderItemContent.ts` (`lib/math/renderLatex.ts` for math, K-12 macros from `@secure-test/schema` `K12_MACROS`). The same markup grammar also has a standalone parser and serializer in `@secure-test/markup`, which tests hold to the server renderer; see [markup grammar](../architecture/markup-grammar.md). Unresolved refs render as an inline red placeholder. Every reader that finds these references uses one scanner; see [asset references in content](storage-and-assets.md#asset-references-in-content).
- **Choice ids**: a new multiple-choice option gets the next free single letter (`a`, `b`, … then `aa`, `ab`) from `nextChoiceId` in `lib/items/choiceIds.ts`, which the per-type editor in `app/dashboard/[id]/ItemTypeFields.tsx` calls when it adds a choice. It skips ids already in use, so teacher-edited ids such as `red` do not block it. Test: `test/choice-ids.test.ts`.
- **Authoring editor**: the redesigned editor is the default since the 2026-10-28 cutover, and each staff member's per-staff R-12 flag can switch back to the previous editor. In the redesigned editor, the stems of multiple-choice and short-answer items and each choice's text use a rich-text field that stores the same markup string. The field, its flag, autosave, per-question history, outline rail and in-place type change are in [authoring editor](new-authoring-editor.md). The editor flow for both editors is summarised below.

## Editor flow

`AssessmentEditor.tsx` (`app/dashboard/[id]/`) is one client component for both editors. It loads the questions and item sets from `GET /api/assessments/[id]/items` (which returns `items` and `item_sets` in one call) and keeps them as the authoritative list in state. Each card is compared with its last persisted snapshot, and the page warns before unload while anything is unsaved.

| Action | Previous editor (flag off) | New editor (flag on, the default) |
| --- | --- | --- |
| Add a question | A type picker plus add button, which `POST`s a seeded question to the end | A "+" between blocks or the "/" menu (`InsertQuestionMenu`) inserts an empty question at that slot |
| Save an edit | An explicit **Save question** button per card (`PATCH /items/[id]`) | Each card autosaves through the same `persistItem` PATCH after a short pause; a card waits while it is incomplete (a fill-in blank with no marker, an AI key with an unfinished level) |
| Move | Move up / Move down on a card move the whole block through the reorder route | Drag or Move up / Move down in the outline rail save through the reorder route |
| Change type | Not offered | In-place change on the card (`TypeChangeControl`, `changeItemType`), saved at once with `?restore=1` |
| Delete | Confirm dialog, then `DELETE /items/[id]` | Same route |
| Publish | Publish dialog listing the readiness checks, then a status-only PATCH | Same dialog, plus a "Before publishing" list with one link per gap |

Settings and accommodations are separate: the Settings tab saves its metadata with an explicit PATCH of the assessment, while accommodation toggles autosave with a 600 ms debounce. The Settings tab also offers Delete draft, Archive and Unarchive; the archive control is not disabled by the publish lock.

## Item write routes

- **Create** — `POST /api/assessments/[id]/items` (`app/api/assessments/[id]/items/route.ts`). The body is checked by `parseItemBody`. An empty stem is accepted only when the R-12 flag is on for the caller; otherwise a stem needs a character. The route needs `edit` access and a draft (`requireDraft`). A point weight on a competency assessment is refused twice, once as a fast read and again under the assessment's row lock inside the transaction (`lockAssessmentForPoints`). An essay `rubric_id` must name a rubric the caller owns (`rejectUnownedRubricId`). The new row goes at the next free position after the current maximum, and an unscored essay stores no weight.
- **Update** — `PATCH /api/assessments/[id]/items/[itemId]` (`app/api/assessments/[id]/items/[itemId]/route.ts`). It does not call `requireDraft`; it applies the lock itself. A type change is refused with 400 `type_change_not_supported` when the flag is off, and with 409 `type_change_has_responses` in a draft once students have answered the question. On a published assessment the PATCH must pass `isAnswerKeyOnlyPatch`, otherwise it gets 409 `assessment_published_editing_locked`. The write reads the old row under a row lock and saves a history snapshot of it in the same transaction. A PATCH with `?restore=1` forces that snapshot, so a History restore can itself be undone. A type change starts the config afresh, and an omitted `standards` keeps the stored tags.
- **Delete** — `DELETE /api/assessments/[id]/items/[itemId]`, guarded by `requireDraftStatus`. A question with any response is refused with 409 `has_responses`, because deleting it would cascade to the students' responses and scores. Otherwise the route deletes the item, deletes its item set if that was the last member, and closes the gap in positions.

## Item types and the type-change rules

`typeChangeTargets` (`lib/authoring/typeChange.ts`) lists the types a question could become. Matching, table and fill-in-the-blank are never targets, because each needs content the teacher writes and the write boundary refuses empty. An `order` target needs a multiple-choice question whose choices all have text. `changeItemType` keeps the stem, id, position, stimulus set, standards, calculator switch and stimulus graph, and reports before the change anything that would be lost, above all the answer key (`keyLost`). A type change is a draft-only edit that the publish lock always refuses, since it is never key-only.

## Draft/published lock

The lock has four doors, each checked where its write happens:

- **Requires a draft**: `requireDraft` (`lib/api/requireDraft.ts`) returns 409 `assessment_published_editing_locked` for a published assessment. Item creation and reordering use it.
- **Item PATCH**: `isAnswerKeyOnlyPatch` admits a PATCH whose only changes are the answer key (`correct_choice_ids`, `correct_answer`, hotspot `correct_region_ids`, table `cell_keys`, `graph_key`, a fill-blank's per-blank key) or the standards tags, which are their own column and never reach a student. The stem, choices and every other config field must be identical to what is stored, so `show_word_count`, `unscored` and the scoring method stay locked. Auto scoring picks a fixed key up on its next run for unscored responses, but already-final scores are not re-scored.
- **Assessment PATCH** (`app/api/assessments/[id]/route.ts`): while published, only two shapes pass. `isUnlockOnlyPatch` is the unlock: `status` set to `draft` with every other field unchanged, compared by changed value rather than by presence, so the editor's full metadata save can unlock. `isFeedbackSettingsOnlyPatch` admits a PATCH that changes only `student_feedback`, `answers_release` or `allow_highlighting`, at least one of them, with `status` still `published`.
- **Delete**: `requireDraftStatus` (see above).

The editor reads the persisted `status` rather than its local select, so inputs unlock only after the draft save has landed (C9).

## Reordering questions

`POST /api/assessments/[id]/items/reorder` (`app/api/assessments/[id]/items/reorder/route.ts`) takes a `ReorderBody` (`lib/api/items.ts`), an `ordered_ids` list. It needs `edit` access and a draft (`requireDraft`). The route rejects a list whose length differs from the assessment's item count (`ordered_ids_length_mismatch`) or that names an unknown item (`ordered_ids_contains_unknown`). It also refuses any order that would split an item set (`reorder_would_split_set`, 400), using `splitSetInOrder` in `lib/api/itemSets.ts`, so a shared stimulus always stays one block. Accepted orders are written in two passes: every moved item is first pushed out of the position range, then given its final position, which avoids the unique `(assessment_id, position)` constraint mid-shuffle. The set-side rules are in [stimulus and item sets](stimulus-and-item-sets.md#routes-and-what-they-enforce). Focused tests: `items-api.test.ts` and `item-sets-api.test.ts`, both of which need the test database.

Both editors save order through this route. The previous editor's arrows move a whole item set as one block; the new editor's outline rail does the same for drag and Move up / Move down, and it puts the old order back if the server refuses.

## Publish readiness checklist

`app/dashboard/[id]/readiness.ts` holds the pure checks the editor shows before publishing. The checks are advisory: `PublishDialog` lists them and still offers Publish, and the server accepts a publish with gaps.

- **Per question**: `questionGaps(item)` returns teacher-facing gap strings per question type (for example "needs at least 2 pairs" for match, "needs a correct region" for hotspot, "needs at least one column and one row" for table, "needs a grid" for graph). A question whose text or choices still carry a seeded placeholder such as "New question" is flagged as "still has the placeholder text", so a question nobody wrote cannot reach a student unwritten. The start screen's example question (`EXAMPLE_QUESTION_STEM`, see [authoring editor](new-authoring-editor.md#the-start-screen)) is in the same seed list.
- **Keys**: a multiple-choice or short-text question with no key is a gap ("needs a correct answer"). An AI-scored short answer is judged by its rubric instead. Keyless table cells and fill-in-the-blank blanks are not gaps, because they are hand-scored. Fill-in-the-blank marker problems are listed by `fillBlankGaps`; see [fill-in-the-blank items](fill-in-the-blank.md#authoring-and-publish-checks).
- **Stimulus**: `stimulusGaps` reports a stimulus set that is empty (no text and no sources) or whose source assessment is not published. A page group is exempt.
- **Two presentations**: the previous editor shows `readinessChecks` (capped at five gaps and "…and n more"). The new editor's "Before publishing" list uses `beforePublishing`, which names every gap and links each to its question.

Focused tests: `design-tool/test/item-readiness.test.ts` (no database needed).

## Getting content in and out

| Path | Entry points | Notes |
| --- | --- | --- |
| Export bundle | `GET /api/assessments/[id]/export` → `buildExportBundle` | `ItemBundleSchema` JSON with answer keys; bundles referenced asset bytes inline through `collectBundleAssets` (`lib/api/bundleAssets.ts`, which the student delivery bundle also uses so both resolve `asset:<uuid>` refs the same way) (`x-bundled-asset-count`); hidden rubrics omitted unless asked |
| Import bundle | `POST /api/assessments/import` (JSON or multipart, 50 MB cap) → `importBundleForOwner`, also the `/dashboard/import` page, which posts the file from the browser to this route and not through a server action, because Next caps server-action bodies at 1 MB (`useImportAction` in `app/dashboard/import/useImportAction.ts`, `importFileDestination` in `lib/preview/importFile.ts`); with the R-12 flag on, that page first shows a read-only preview; see [authoring editor](new-authoring-editor.md#import-preview-json-assessment-files)) | validates `ItemBundleSchema`, re-uploads bundled assets (sha256 dedup) and rewrites `asset:` ids, validates accommodation ids leniently and reports dropped counters; E12 set sources kept only when the same owner owns the source assessment |
| Duplicate | `POST /api/assessments/[id]/duplicate` → `duplicateAssessment.ts` | copies section accommodations whole; answers-release stamp never copied |
| Share | `lib/api/shares.ts`, `/api/assessments/[id]/shares`, `/api/shares/[shareId]/accept` | **copy semantics**: the recipient accepts and gets an independent assessment built from the lossless export; share notification email via `lib/email/shareNotifications.ts`; a Co-teach grant (an `access_grants` row, not a share) shows "New" on the grantee's home list until they open it ([auth and access](auth-and-access.md)) |
| Items CSV / items import | `POST /api/assessments/[id]/items/import` → `parseItemsCsv` in `lib/api/importItemsCsv.ts` (header-driven parse via `parseCsvRecords` in `lib/api/csvParse.ts`) | Draft-only (`requireDraft`), `edit` access. One row per question with the columns in `ITEM_CSV_COLUMNS`. Each row is validated through the same `CreateItemBody` as the editor, so errors are reported per row. `commit: false` (the default) is a preview that writes nothing; `commit: true` appends only the valid rows after the current max position and never replaces existing items. The CSV template covers `multiple_choice_single`, `multiple_choice_multi`, `short_text` and `essay` only. `match`, `order`, `hotspot`, `drawing_upload`, `table` and `fill_blank` are refused with a message to author them in the editor. |
| PDF import | `POST …/items/import-pdf` → `lib/pdfImport/*` | text via `unpdf` (`extractText.ts`), figures via `extractFigures.ts`; scanned PDFs go to Bedrock document blocks (ADR 0015); model returns candidate items validated through `CreateItemBody` (`validatePdfCandidates`), capped at `MAX_PDF_CANDIDATES`; typed failures (`PdfExtractError` truncated/invalid_json/not_array) map to 422 with teacher hints. The extractor prompt offers every item type except `order` and `hotspot` (fill-in-the-blank included), and the response carries numbering, forms, figure and proposed-set reports. The full pipeline, reports and tests are in [PDF import](pdf-import.md). `docs/pdf-import-enhancements.md` is the review checklist behind these rules and is partly out of date: it says `match`, `drawing_upload`, `table` and `fill_blank` are never proposed, and the current prompt in `lib/pdfImport/extractCore.ts` proposes them. |
| AI generation | `POST /api/ai/generate-item(s)` | gated by `allow_llm_authoring`; see [AI and safeguarding](ai-and-safeguarding.md). Batch drafts are unsaved until added through the items route: [batch AI item generation](batch-item-generation.md) |
| Rubrics | `/api/rubrics`, `/api/assessments/[id]/rubrics/extract` | library rubrics are *copied* into `items.config.rubric` (fresh ids); no FK, so a library edit never rescores an item |
| Standards tags | `/api/standards*`, `/api/ai/suggest-standards`, `lib/standards/*` | tags are authoring metadata, never delivered (ADR 0016); the catalog and crosswalk JSON are generated by `bun run standards:build`. The catalog, tag format and suggestion flow are in [standards alignment](standards-alignment.md) |

`lib/api/itemIntegrity.ts` (`assertItemsAreBundleable`) runs before any bundle is built so an incomplete item fails loudly instead of shipping malformed to a student.

## Preview and print

`GET /preview/[id]` (`app/preview`, `lib/preview/renderHtml.ts`) renders a static, no-JS HTML view with CSP `default-src 'none'`, embedded in the editor as a sandboxed iframe (ADR 0006). It shows the Tier-1 accommodation toolbar chips as visual demo only. `?print=1` renders the paper variant for browser print / Save-as-PDF (ADR 0013, no server-side PDF). KaTeX CSS is inlined from `lib/preview/katexCss.ts`. With the R-12 flag on (the default), the editor shows the answerable [interactive preview](interactive-preview.md) instead, which runs the student renderer; this static view remains in the previous editor, which is the one with the flag off.

## Rich-text essays

An essay item with `config.rich_text` on lets students format their answer (bold, italic, underline, one-level lists, first-line indent). The client sends `{type: "essay", text, html}`, but the server never stores the client's html as sent:

- **Ingest.** The answer-write route (`app/api/attempts/[attemptId]/responses/[itemId]/route.ts`) calls `essayResponseForStorage` (`lib/richText/essayHtml.ts`). It runs `sanitizeEssayHtml`, which rebuilds the html from a fixed tag subset and re-escapes all text, then overwrites `text` with `essayTextFromHtml` of the cleaned html. Word count, AI scoring, safeguarding, insights and answer history therefore read the same words the teacher sees formatted. With `rich_text` off, any `html` is dropped and the answer is stored as plain text.
- **Render.** Teacher screens (scoring queue, per-student page, earlier versions, work packet) call `renderEssayAnswerHtml` (`lib/richText/renderEssayAnswer.ts`), which re-cleans stored html before output; a plain answer renders as escaped `text`. Reporting views are described in [reporting and packets](reporting-and-packets.md).
- **Release.** Google Docs release maps the same cleaned html to Docs markup ([integrations](integrations.md)).

The student's editor is a port of these rules on the page: the [formatted essay editor](../client/rich-text-essay.md) builds the html it posts and mirrors the same sanitiser and text table, but the server never trusts that copy.

Invariant: `text` is always derived from the sanitised html on the server, never from client-supplied `text`, when `rich_text` is on. Focused tests: `rich-text-essay-html.test.ts` (sanitiser, idempotence, `essayResponseForStorage`), `rich-text-essay-render.test.ts`. Run `cd design-tool && bun test test/rich-text-essay-html.test.ts` for a narrow check; neither file needs the database.

## Rubric library and extraction

A rubric is the `RubricSchema` object from `@secure-test/schema` (criteria and descriptors). It is stored on an essay item at `items.config.rubric`, and a teacher can also keep it in a personal library.

- **Library.** `lib/api/rubrics.ts` is the write boundary for the `rubrics` table. `CreateRubricBody` and `UpdateRubricBody` reuse the shared `RubricSchema`, and `rubricSummary` gives the picker its title, style, criteria count and max points. Routes: `GET`/`POST /api/rubrics` and `GET`/`PATCH`/`DELETE /api/rubrics/[id]`, all under the caller's own ownership check (`authorizeRubric`). `SavedRubricsDialog.tsx` is the picker, and `RubricEditor.tsx` edits the criteria on the item.
- **Copy, not link.** Choosing a saved rubric copies its descriptors into the item with fresh ids. An item write may name the source with `config.rubric_id`, but that is provenance only. `rejectUnownedRubricId` answers 400 `rubric_not_found` for an id the caller does not own, and the same response covers a missing id, because the failure is about the item body. `resolveRubricId` drops the provenance when the teacher changes the copied rubric.
- **Extraction proposes, never writes.** `POST /api/assessments/[id]/rubrics/extract` (`edit` access, draft required) reads an uploaded file or pasted text and returns a proposal. It writes nothing. `RubricUploadDialog.tsx` shows the proposal, and the teacher applies it with the editor's normal Save, the same propose-then-edit pattern as [PDF import](#getting-content-in-and-out). The model call goes through `getRubricExtractorProvider` (`lib/ai/rubricExtractor/provider.ts`, `mock` or `bedrock`) inside `runGuarded` under surface `rubric-extract`. Pasted text is screened before the model runs. Document uploads skip that pre-screen because no text exists yet. Pure output rules are in `lib/ai/rubricExtractor/extractCore.ts` (`normalizeRubric`, `RubricExtractError`).
- **Failure mapping.** A truncated extraction returns 422 `rubric_extract_truncated`. Unusable model output returns 422 `rubric_extract_invalid_output`. Any other failure returns 502 `rubric_extract_failed`. Each carries a teacher-facing `hint`.

Invariant: a library edit never changes a rubric already copied into an item, and extraction never saves anything without the teacher's Save. Focused tests: `rubric-extract-core.test.ts` (pure normalisation, no database) and `rubrics-api.test.ts` and `rubric-extract-route.test.ts` (both need the test database). The dialogs are covered by `rubric-upload-dialog.test.tsx` and `rubric-library-dialog.test.tsx`. Narrow check: `cd design-tool && bun test test/rubric-extract-core.test.ts`.

## Change recipes

- **Add an item type**: this is a cross-system change — follow [wire formats](../architecture/wire-formats.md#add-an-item-type-cross-system-expensive) first, then here: add the type to `ITEM_TYPES`, extend `CreateItemBody`/`UpdateItemBody` and `ItemConfig`, handle it in `exportBundle`/`importBundle`, `mapItemForDelivery`, `lib/scoring/auto.ts` (`scoreResponse`, max-points helpers), `lib/preview/renderHtml.ts`, the editor components (`ItemTypeFields.tsx`, the readiness gaps in `readiness.ts`, the type list for type change in `typeChange.ts`), and `MIN_CLIENT_VERSION_FOR_TYPE` (`lib/items/clientSupport.ts`) if older clients cannot decode it. `assertNever` switches make the compiler list what you missed.
- **Add a config field**: needs no migration (jsonb) but must be allowed in `itemConfigForWrite`, kept byte-stable in export when default, and — if it is an answer key — added to the key-only-PATCH set and dropped by the delivery mapping.
- **Change the publish lock**: the lock is spread over `requireDraft.ts` (`requireDraft`, `isAnswerKeyOnlyPatch`, `isUnlockOnlyPatch`, `isFeedbackSettingsOnlyPatch`), the item PATCH route, and the assessment PATCH route; tests in `items-api.test.ts` and `answer-key-only-patch.test.ts`.

Scope boundaries: do not hand-edit `lib/preview/katexCss.ts`/`katex.min.css.ts` (vendored by `bun run vendor:katex-css`) or `lib/standards/catalog.json` (generated).
