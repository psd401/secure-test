---
type: Subsystem Reference
title: Stimulus, item sets and multi-source readings
description: How item sets share one stimulus across consecutive questions, how labelled multi-source readings, answer source tabs, E12 source-backed sets and page groups are authored, checked before publish, delivered per student and rendered in the student client.
tags: [stimulus, item-sets, multi-source, e12, page-groups, authoring, delivery]
openwiki:
  roles: [domain, workflow]
  change_kinds: [public-api, persistence, lifecycle]
  source_paths:
    - design-tool/lib/api/itemSets.ts
    - design-tool/lib/api/itemSetsBundle.ts
    - design-tool/lib/api/setSources.ts
    - design-tool/lib/api/buildDeliveryBundle.ts
    - design-tool/lib/api/importBundle.ts
    - design-tool/lib/authoring/pageGroup.ts
    - design-tool/lib/itemSetLayout.ts
    - design-tool/lib/pdfImport/setLayout.ts
    - design-tool/lib/pdfImport/groupEdit.ts
    - design-tool/app/dashboard/[id]/readiness.ts
    - design-tool/app/api/assessments/[id]/item-sets/route.ts
    - design-tool/app/api/assessments/[id]/item-sets/[setId]/route.ts
    - design-tool/app/api/assessments/[id]/item-sets/[setId]/items/route.ts
    - design-tool/app/api/assessments/[id]/item-sets/[setId]/items/[itemId]/route.ts
    - design-tool/app/api/assessments/[id]/item-sets/[setId]/split/route.ts
    - design-tool/app/api/assessments/[id]/items/reorder/route.ts
    - packages/schema/src/items.ts
    - client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
    - client/SecureTestCore/Sources/SecureTestCore/DeliveryBundle.swift
  symbols: [CreateItemSetBody, UpdateItemSetBody, StimulusSources, AnswerSources, checkSourceItem, checkAnswerSources, isContiguousRun, splitSetInOrder, loadItemSetsInOrder, resolveSourceText, composeStimulus, applySourcesToSets, exportItemSets, isPageGroup, defaultLayoutAfterAddingSource, proposedSetLayout, isProposedPageGroup, stimulusGaps, ItemSetSchema, StimulusSourceSchema, AnswerSourceSchema, ItemSetLayoutSchema]
  test_paths:
    - design-tool/test/item-sets-api.test.ts
    - design-tool/test/itemSetLayout.test.ts
    - design-tool/test/page-group.test.ts
    - design-tool/test/pdf-import-group-edit.test.ts
    - design-tool/test/cba-page-flow-api.test.ts
    - design-tool/test/delivery-api.test.ts
    - design-tool/test/import-api.test.ts
    - design-tool/test/item-readiness.test.ts
    - design-tool/test/preview-render.test.ts
    - design-tool/test/preview-interactive.test.ts
    - design-tool/test/duplicate-assessment.test.ts
    - design-tool/test/pdf-extract.test.ts
    - design-tool/test/work-packet-page.test.tsx
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererSourcePaneTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererStimulusTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererLayoutToggleTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererOutlineTests.swift
  invariants:
    - Items of one item set are contiguous in position order, and a set sits where its first item sits.
    - Labelled sources are replaced whole on write, at most 12, with a label of 1 to 80 characters and text of at most 20,000 characters.
    - Answer sources are replaced whole on write, at most 4, and each must name an essay or short-text question of the same assessment.
    - Set writes (stimulus, sources, answer sources, layout, source link, membership, split, delete) are refused with 409 once the assessment is published.
    - A student never receives the teacher-only E12 source link; the student bundle carries only resolved stimulus text, sources, answer sources and the outline fields.
    - Per-student E12 resolution never stores anything per student for the set.
    - The server stores the layout it is sent; the only automatic layout change is the editor's first-source default from inline to side_by_side.
    - A page group is inferred from content (two or more questions, no text, no sources, no answer sources, no source link) and is never stored as a flag.
  validation_commands:
    - cd design-tool && bun test test/item-sets-api.test.ts test/itemSetLayout.test.ts
    - cd design-tool && bun test test/page-group.test.ts test/pdf-import-group-edit.test.ts
    - cd design-tool && bun test test/item-readiness.test.ts
    - cd client/SecureTestCore && swift test --filter RendererSourcePaneTests
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-4c14fd6209229dc9b38dd51a
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  - id: openwiki-source-bb3f84400943aa3dea77a9c6
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/item-sets/%5BsetId%5D/items/%5BitemId%5D/route.ts
  - id: openwiki-source-da280b0d6e5b805f3282dc3d
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/item-sets/%5BsetId%5D/items/route.ts
  - id: openwiki-source-32ebd47d7f98eb03694c931e
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/item-sets/%5BsetId%5D/route.ts
  - id: openwiki-source-9c606b48d267a94ab4100668
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/item-sets/%5BsetId%5D/split/route.ts
  - id: openwiki-source-faaf8a34a254c9f1a4710bef
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/item-sets/route.ts
  - id: openwiki-source-8acf301d4f8ae37831dc0fb9
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/items/reorder/route.ts
  - id: openwiki-source-78ece4962e26202457dd1efa
    resource: repo://design-tool/app/dashboard/%5Bid%5D/AssessmentEditor.tsx
  - id: openwiki-source-416f609e910ff3cb9873a10d
    resource: repo://design-tool/app/dashboard/%5Bid%5D/readiness.ts
  - id: openwiki-source-8f31aca9dd6f315657e14763
    resource: repo://design-tool/db/schema.ts
  - id: openwiki-source-a66e140714d7bb300233728b
    resource: repo://design-tool/lib/api/buildDeliveryBundle.ts
  - id: openwiki-source-d64abb3ed56d2789ff50f50e
    resource: repo://design-tool/lib/api/exportBundle.ts
  - id: openwiki-source-a5b89bee1e24a2df2335e30d
    resource: repo://design-tool/lib/api/importBundle.ts
  - id: openwiki-source-6a5e9d30f7810cda837e052a
    resource: repo://design-tool/lib/api/itemSets.ts
  - id: openwiki-source-c9cb334dfa09361b1eaadb3e
    resource: repo://design-tool/lib/api/itemSetsBundle.ts
  - id: openwiki-source-af99a3708adfe5c197ca26d9
    resource: repo://design-tool/lib/api/requireDraft.ts
  - id: openwiki-source-efc15846e0e745f88e60d8b6
    resource: repo://design-tool/lib/api/setSources.ts
  - id: openwiki-source-1062c64ac42635e4b25a766a
    resource: repo://design-tool/lib/authoring/pageGroup.ts
  - id: openwiki-source-5e4cadec689c47e5469a1140
    resource: repo://design-tool/lib/itemSetLayout.ts
  - id: openwiki-source-ca86a78676d7fe5f4ba39054
    resource: repo://design-tool/lib/pdfImport/setLayout.ts
  - id: openwiki-source-cfc4582cb8f0416376ccaf4b
    resource: repo://design-tool/lib/preview/renderHtml.ts
  - id: openwiki-source-d354caa3178ac673597a0820
    resource: repo://design-tool/test/cba-page-flow-api.test.ts
  - id: openwiki-source-5a600b3fa42f28496191531e
    resource: repo://design-tool/test/item-sets-api.test.ts
  - id: openwiki-source-8edc8f733a77ae37708b2018
    resource: repo://design-tool/test/page-group.test.ts
  - id: openwiki-source-5ae56aca726867530f882ed3
    resource: repo://packages/schema/src/items.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# Stimulus, item sets and multi-source readings

An **item set** is one stimulus (a passage, figure caption, data table, or several labelled sources) shared by consecutive questions. Consult this page when changing how a set is created or edited, how sources and answer sources are written or rendered, how an E12 source-backed set is resolved for a student, how a page group is inferred and split, or the publish checks on stimuli. The shared table and the `items.item_set_id` foreign key are described in [data model](data-model.md); the wire shape both bundles carry is in [wire formats](../architecture/wire-formats.md#two-bundles-adr-0016).

## Data and invariants

- `item_sets` holds `stimulus_text`, `sources` (a jsonb list of `{label, text}`), `answer_sources` (a jsonb list of `{item_id, label}`, added by migration 0078), `layout` (`inline`, `own_page` or `side_by_side`, from `ITEM_SET_LAYOUTS` in `db/schema.ts`) and `source_item_id` (the E12 link). A set has no position of its own. Its place is the position of its first item.
- Membership is on the item: `items.item_set_id`. Deleting a set sets it to null on its items, so the questions survive.
- A set's items must be contiguous in assessment order. `isContiguousRun` checks this on create, attach-adjacency keeps it on attach, and `splitSetInOrder` makes the reorder route refuse any order that would split a set.
- Set writes go through `requireDraftStatus` (or `requireDraft` on create). Once the assessment is published, the stimulus, sources, answer sources, layout and source link are locked, the same as a stem. The test `a source write is locked after publish, like the stimulus text` in `item-sets-api.test.ts` pins this.

```mermaid
erDiagram
  assessments ||--o{ item_sets : owns
  assessments ||--o{ items : owns
  item_sets ||--o{ items : groups
  item_sets }o--o| items : "E12 source"
```

Caption: an item set belongs to one assessment and groups that assessment's items; its optional E12 source link points at a question elsewhere. Deleting a set frees its questions, and deleting the source question clears the link.

## Routes and what they enforce

All routes require staff access (`requireStaff`) and check the assessment through `authorizeAssessment` (or the set loader, which does the same). Writes also require the draft lock.

| Action | Route | Enforced by |
|---|---|---|
| List sets in order | `GET /api/assessments/[id]/item-sets` | `loadItemSetsInOrder` sorts sets by their first item and attaches each E12 source summary (stem, assessment name and status) |
| Create a set from items | `POST /api/assessments/[id]/item-sets` | `CreateItemSetBody`; draft (`requireDraft`); every id must exist (`unknown_item_id`, 400), belong to no set (`item_already_in_set`, 409) and form one contiguous run (`items_not_contiguous`, 400). Returns 201 with the ordered `item_ids`. |
| Edit stimulus, sources, answer sources, layout, source link | `PATCH /api/assessments/[id]/item-sets/[setId]` | `UpdateItemSetBody` (at least one field); `checkSourceItem` for the source link; `checkAnswerSources` for answer sources; draft lock |
| Delete a set | `DELETE /api/assessments/[id]/item-sets/[setId]` | draft lock; refused with 409 `option_assigned` when a live competency assignment uses the set, or `option_in_record` when only withdrawn ones do; otherwise items are freed, not deleted |
| Attach an adjacent item | `POST .../item-sets/[setId]/items` | Only the question just before or after the block may join (`item_not_adjacent`, 409); an item in another set gets `item_already_in_set` (409); an item already in this set returns 200 with `already: true` |
| Detach an item | `DELETE .../item-sets/[setId]/items/[itemId]` | Only an end of the block may leave (`would_split_set`, 409); a non-member is 404 `item_not_in_set`. Detaching the last item deletes the set (`item_set_deleted: true`). |
| Split a page group | `POST .../item-sets/[setId]/split` | `{ item_id }` (strict body); see [page groups](#page-groups). |
| Reorder questions | `POST .../items/reorder` | `splitSetInOrder`; an order that would split a set is refused with `reorder_would_split_set` (400) |

Reordering as a whole is in [authoring](authoring.md); this page owns the set-specific refusal through `splitSetInOrder`.

## Layout

The layout is a teacher choice that the server stores as sent. `side_by_side` is a third value that the schema documents as never inferred from the source count (decision D-2 in `packages/schema/src/items.ts`). A client that predates it renders the set inline.

The editor is the one place that changes layout automatically. Its `addSource` action calls `defaultLayoutAfterAddingSource` (`lib/itemSetLayout.ts`) in the same update that appends the source. The helper flips `inline` to `side_by_side` only when the set has no sources yet. A set already on `own_page` or `side_by_side` is left alone, and a second or later source changes nothing. The editor-side default is the rule in `itemSetLayout.test.ts`; the server does not run it.

On the student client, `side_by_side` shows the sources on the left and the questions on the right on a wide viewport. On a narrow one it falls back to `own_page` (`layoutOf` in `AssessmentPage.swift`, with the gate in `PageLoadGate.swift`).

## Multi-source readings

`sources` is an ordered list of up to 12 items, each with a trimmed label of 1 to 80 characters and text of at most 20,000 characters (`StimulusSources` and `StimulusSourceSchema` share the same bounds). The list is replaced whole on write, because a source has no id to address it by. The introduction (`stimulus_text`) may be empty when sources hold the reading.

- Teacher preview renders the introduction, then one labelled section per source, in order (`preview-render.test.ts`).
- Readiness treats an empty stimulus as a gap only when there are no sources. Each empty source is its own gap, named by its label (`stimulusGaps` in `app/dashboard/[id]/readiness.ts`).
- Both bundles carry sources and layout. Export and import keep them, and duplication copies them (`duplicate-assessment.test.ts`, `import-api.test.ts`).
- PDF and Word import proposals use `proposedSetLayout` (`lib/pdfImport/setLayout.ts`): a proposed set with sources is `side_by_side`, one without is `own_page`. That is the proposal's own rule, separate from the editor default. See [PDF import](pdf-import.md).

## Answer source tabs (CBA page flow)

`answer_sources` lets a set show the student's own answers to up to four essay or short-text questions of the **same** assessment as extra read-only tabs in the source pane, beside the content sources. A typical use is a planning note read beside the task that builds on it.

- `AnswerSources` caps the list at `MAX_ANSWER_SOURCES` (4) and validates each label like a source label. The list is replaced whole on write. `checkAnswerSources` requires every new entry to name an essay or short-text question of this assessment; a question elsewhere reads as `answer_source_not_found`, and a multiple-choice or other type as `answer_source_type_not_allowed`. Both are 400.
- An entry already stored whose question has since been deleted or retyped is dropped quietly, so a stimulus-only save never fails on it. Only a new non-qualifying entry is refused. The column has no foreign key, so stale entries are filtered out when bundles are built rather than removed when the question changes.
- Delivery and export keep an answer source only while its question is in the bundle and still qualifies (`exportItemSets`). The bundle field is omitted when the list is empty, so older bundles are unchanged.
- The student client builds one tab per answer source whose `item_id` names an essay or short-text question in the same bundle (`answerSourcesOf` in `AssessmentPage.swift`). Answer sources do not make a set a page group.

## Page groups

Added 2026-10-28 for the teacher's "page break" request (Route B: no schema change). A **page group** is an item set with no stimulus text, no sources, no answer sources and no source link, over two or more questions (`isPageGroup` in `lib/authoring/pageGroup.ts`). It is inferred, not stored: a stimulus stretched over two questions before its text is written reads as a group until it has text (accepted 2026-10-28), and a set of one with nothing in it is still an empty stimulus.

- **Student renderer.** `isPageGroup` in `AssessmentPage.swift` hides any block with no text, sources, answer sources or outline area, so a student is never shown an empty box. Its members are marked `in-group` rather than `in-set`, and `layoutOf` lays the set out inline whatever its saved layout. The questions share one page. The renderer does not apply the two-question rule; it only checks for emptiness.
- **Teacher-facing surfaces** use the two-question rule. Readiness skips page groups (`readiness.ts`). The static preview and print draw no box for them (`renderHtml.ts`).
- **Editor.** The new editor (for the controls only) shows a group as a "Same page" bar (`StimulusSetCard.tsx`) with **Add stimulus text** and **Separate pages**. Per question it offers **Same page as question above / below**, **Start a new page here** (the split route), **Add to the stimulus above / below** and **Remove from stimulus**. The outline rail captions a group "Same page".
- **Split route.** `POST .../split` runs in one transaction. It locks the set row (`FOR UPDATE`) and reads the members inside the transaction, so two splits of one group cannot plan from the same membership. It refuses a set that is not a page group (`not_a_page_group`, 409), a question at the start of the group (`already_first`, 409), and an item not in the set (404). Questions from `item_id` on leave: two or more form a new empty inline set, and a single one is freed. A head left with one question is freed and the set deleted. Only a page group splits; a stimulus set's questions leave one end at a time through `DELETE .../items/[itemId]`.
- **PDF import review.** The same controls work over proposed sets (`lib/pdfImport/groupEdit.ts`). `isProposedPageGroup` also requires no figure and no pending figure request, since a figure becomes stimulus text on Add. A group posts as `inline` (`PdfImportPanel.tsx`).
- **Focused checks.** `test/page-group.test.ts` pins the inference rule. `test/item-sets-api.test.ts` (describe "item sets — split a page group") covers the split route's refusals, its atomic outcome and two concurrent splits of one group. `test/pdf-import-group-edit.test.ts` covers the proposal-side helpers. Narrow check: `cd design-tool && bun test test/page-group.test.ts test/pdf-import-group-edit.test.ts`.

## E12 source-backed sets

A set can use a student's own earlier answer as its stimulus. The `source_item_id` must name an essay or short-text question in another assessment that the caller can edit and that has the same owner as the set's own assessment (`checkSourceItem` in `lib/api/itemSets.ts` compares the owners, then checks access through `authorizeAssessment`). A foreign, inaccessible or missing question reads as `source_not_found`, so ids cannot be probed. A question in the same assessment is refused as `source_in_this_assessment`, and a question of another type as `source_type_not_allowed`.

At delivery, `resolveSourceText` (`lib/api/setSources.ts`) decides what each student sees, in this order:

```mermaid
flowchart TD
  A[Set has source_item_id] --> B{Student's saved answer to the source question on the source assessment, any attempt status?}
  B -- yes --> S[origin source: composeStimulus with the answer]
  B -- no --> C{Outline written inline on this attempt, keyed by the source item id?}
  C -- yes --> I[origin inline: lead-in plus inline_text, inline_item_id]
  C -- no --> M[origin missing: lead-in plus source_missing, inline_item_id]
```

Caption: the delivery order for an E12 set; the student sees the source answer first, then an outline written in place, then an empty writing area.

Nothing per student is stored for the set. `applySourcesToSets` removes the teacher-only `source` link from the output, so the student bundle never carries it. The teacher export is the one bundle that keeps the link (`exportItemSets` with `withSource`). On import, the link survives only when the importing owner owns the source assessment and the question is still an allowed type; otherwise it is dropped and counted in `sources_dropped` (`importBundle.ts`, `importPreview.ts`). Readiness warns, but does not block, when the source assessment is not yet published. The delivery route that calls it is step 3 (Bundle) of [sittings and attempts](sittings-and-attempts.md).

## Change guidance

- **Start with** `lib/api/itemSets.ts` (validation, contiguity, `checkSourceItem`, `checkAnswerSources`), then the route that owns the write. For delivery, start with `lib/api/setSources.ts` and `lib/api/itemSetsBundle.ts`. For page-group behaviour, start with `lib/authoring/pageGroup.ts` and the split route.
- **Invariants to keep:** contiguity; whole-list source and answer-source writes; the draft lock on every set write; the teacher-only source link never leaving the teacher side; the layout default living only in the editor; and page-group inference staying derived from content.
- **Cross-system change:** the set shape is in `packages/schema/src/items.ts` and mirrored in `DeliveryBundle.swift`. Adding a field means updating the Swift decoder and the fixture described in [testing](../testing/testing-and-validation.md#shared-delivery-bundle-fixture). The renderer's own `isPageGroup` and `answerSourcesOf` in `AssessmentPage.swift` must agree with the server rule.
- **Focused checks:** `cd design-tool && bun test test/item-sets-api.test.ts test/itemSetLayout.test.ts`. For page groups, `test/page-group.test.ts` and `test/pdf-import-group-edit.test.ts`. For readiness, `test/item-readiness.test.ts`. For answer sources, `test/cba-page-flow-api.test.ts`. For the student side, `cd client/SecureTestCore && swift test --filter RendererSourcePaneTests`.
- **Usually unnecessary:** the full design-tool suite. These checks cover the routes and the pure helpers, and the Swift filter covers rendering.
