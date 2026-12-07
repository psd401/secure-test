---
type: Subsystem Reference
title: Hotspot items - image regions, all-or-nothing key, and the client region picker
description: How the "Click the image" hotspot item works end to end - the teacher's image and rectangle regions, the region answer key, write-time integrity, draft-friendly authoring, the key-free delivery bundle, all-or-nothing auto scoring at hand-in, the student's region buttons, and the reporting views.
tags: [items, hotspot, scoring, authoring, client-rendering]
openwiki:
  roles: [domain, workflow]
  change_kinds: [item-type, scoring, public-api]
  source_paths:
    - packages/schema/src/items.ts
    - packages/schema/src/responses.ts
    - packages/schema/src/delivery.ts
    - design-tool/lib/api/items.ts
    - design-tool/lib/api/itemIntegrity.ts
    - design-tool/lib/api/requireDraft.ts
    - design-tool/lib/api/buildDeliveryBundle.ts
    - design-tool/lib/api/exportBundle.ts
    - design-tool/lib/api/importBundle.ts
    - design-tool/lib/scoring/auto.ts
    - design-tool/lib/scoring/runAutoScoring.ts
    - design-tool/lib/reporting/answerView.ts
    - design-tool/app/dashboard/[id]/HotspotEditor.tsx
    - design-tool/app/dashboard/[id]/readiness.ts
    - client/SecureTestCore/Sources/SecureTestCore/DeliveryItem.swift
    - client/SecureTestCore/Sources/SecureTestCore/ItemResponse.swift
    - client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  symbols: [HotspotItemSchema, HotspotRegionSchema, validateHotspot, scoreResponse, buildDeliveryBundle, questionGaps, HotspotEditor, hotspotField, ItemResponse]
  test_paths:
    - design-tool/test/items-api.test.ts
    - design-tool/test/scoring-auto.test.ts
    - design-tool/test/delivery-api.test.ts
    - design-tool/test/item-readiness.test.ts
    - design-tool/test/item-integrity.test.ts
    - design-tool/test/import-api.test.ts
    - design-tool/test/import-items-csv.test.ts
    - design-tool/test/preview-render.test.ts
    - design-tool/test/reporting-views.test.tsx
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererHotspotTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererKeyboardReachTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererPrefillTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererImageOverlayTests.swift
  invariants:
    - Region coordinates are normalized to 0 to 1 of the image, and every region must stay inside it (x + w and y + h at most 1); region ids are unique.
    - A hotspot may be a draft with no image or regions. An unconfigured hotspot is unscorable, not scored as zero.
    - The key is the set of correct region ids. A response scores 1 only when its region set equals the key exactly, with no subset and no extra region.
    - The delivery bundle carries the image reference and regions, and never correct_region_ids.
    - Only the key may change on a published assessment (correct_region_ids is an answer-key-only patch); the image and regions are locked.
    - CSV import refuses hotspot rows; hotspots are authored in the editor.
  validation_commands:
    - cd design-tool && bun test test/scoring-auto.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-4c14fd6209229dc9b38dd51a
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  - id: openwiki-source-33835d6aa4f77b4684a2df77
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/RendererHotspotTests.swift
  - id: openwiki-source-5003f892ec0590ee248066cd
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/RendererPrefillTests.swift
  - id: openwiki-source-820108d931cf55ae3d2b0fd7
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/items/%5BitemId%5D/route.ts
  - id: openwiki-source-d130a102db0bb4494668e98d
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/responses/%5BitemId%5D/route.ts
  - id: openwiki-source-719fc45fce5d541786776b2c
    resource: repo://design-tool/app/dashboard/%5Bid%5D/HotspotEditor.tsx
  - id: openwiki-source-416f609e910ff3cb9873a10d
    resource: repo://design-tool/app/dashboard/%5Bid%5D/readiness.ts
  - id: openwiki-source-a66e140714d7bb300233728b
    resource: repo://design-tool/lib/api/buildDeliveryBundle.ts
  - id: openwiki-source-6ce77eeafff3d3f3315e3351
    resource: repo://design-tool/lib/api/deliveryItem.ts
  - id: openwiki-source-966c55a94898c62e459e1a64
    resource: repo://design-tool/lib/api/handInAttempt.ts
  - id: openwiki-source-d809b1a1f737d20ecdeb2219
    resource: repo://design-tool/lib/api/importItemsCsv.ts
  - id: openwiki-source-3dea985e7887e0a6df4f57f8
    resource: repo://design-tool/lib/api/itemIntegrity.ts
  - id: openwiki-source-b6b6142610786a17278802a1
    resource: repo://design-tool/lib/api/items.ts
  - id: openwiki-source-af99a3708adfe5c197ca26d9
    resource: repo://design-tool/lib/api/requireDraft.ts
  - id: openwiki-source-b4449ee1a7c906303ed5b7cf
    resource: repo://design-tool/lib/pdfImport/extractCore.ts
  - id: openwiki-source-02597f92fa9dbca1b6f6192d
    resource: repo://design-tool/lib/preview/interactive/bundle.ts
  - id: openwiki-source-6475aeae0addc705ac63219e
    resource: repo://design-tool/lib/reporting/answerView.ts
  - id: openwiki-source-8d9451ce8fde1239349f08ad
    resource: repo://design-tool/lib/scoring/auto.ts
  - id: openwiki-source-55a8cfe376f74aff68f48699
    resource: repo://design-tool/lib/scoring/runAutoScoring.ts
  - id: openwiki-source-37930d59279e9931b53f1326
    resource: repo://design-tool/test/answer-key-only-patch.test.ts
  - id: openwiki-source-3d43605c70a7718d8a193116
    resource: repo://design-tool/test/delivery-api.test.ts
  - id: openwiki-source-47f69ea1784e4617a8c0e729
    resource: repo://design-tool/test/import-items-csv.test.ts
  - id: openwiki-source-5abb1b4bd9f83b8e50697672
    resource: repo://design-tool/test/item-integrity.test.ts
  - id: openwiki-source-5c15300450090183b84c647e
    resource: repo://design-tool/test/item-readiness.test.ts
  - id: openwiki-source-b7fac0d88b979078ce9258ad
    resource: repo://design-tool/test/items-api.test.ts
  - id: openwiki-source-ce25e62459d4826742f7364b
    resource: repo://design-tool/test/reporting-views.test.tsx
  - id: openwiki-source-5d11a8499f9d322b2e31ab8c
    resource: repo://design-tool/test/scoring-auto.test.ts
  - id: openwiki-source-5ae56aca726867530f882ed3
    resource: repo://packages/schema/src/items.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Hotspot items

A hotspot item ("Click the image") asks the student to mark one or more regions of a teacher's picture. The answer is a set of region ids, and the key is the set of correct ids. The type is listed with the other item types in [authoring](authoring.md) and the wire shapes are in [wire formats](../architecture/wire-formats.md); this page covers the hotspot's own rules, from the editor to the student's buttons.

## Authoring

`HotspotEditor.tsx` (in the assessment editor) lets the teacher pick an image from the assessment's asset library, drag rectangles onto it, and tick which regions are correct. Regions are stored normalized to 0 to 1 so every consumer can draw them at any width. The editor has no move or resize in v1: a wrong region is deleted and redrawn. The key checkboxes are teacher-only, and the preview never receives the key.

The item is created first and configured after. That is why `HotspotItemSchema` (`packages/schema/src/items.ts`) makes every field optional, and why `design-tool/lib/api/itemIntegrity.ts` leaves a draft hotspot alone. The publish checklist flags it: `questionGaps` in `app/dashboard/[id]/readiness.ts` reports "needs an image" and "needs a correct region" for a hotspot, so the teacher sees both gaps before publishing. A hotspot without a key is not an error in the API; it is simply unscorable until a key exists.

## Write-time integrity

`validateHotspot` in `design-tool/lib/api/items.ts` runs on create and update, because `CreateItemBody` and `UpdateItemBody` (the same schema) apply it as a `superRefine`. It rejects duplicate region ids, any region whose `x + w` or `y + h` exceeds 1, and a `correct_region_ids` entry that names no region; the first unknown key id ends the check. The per-field rules (0 to 1 coordinates, positive width and height, at most 50 regions in `HotspotItem`) sit in the Zod shape itself, so a payload that breaks them fails before the cross-field check runs. Asset references are checked the same way as stem images, through the shared asset-ref scanner described in [storage and assets](storage-and-assets.md#asset-references-in-content).

On a PATCH the hotspot branch of `itemConfigForWrite` writes `regions` and `correct_region_ids` from the body in full, and writes `image_asset_id` only when it is non-null. A hotspot PATCH therefore replaces the whole region set and key, and an omitted image is dropped rather than kept.

Editing a published assessment is restricted by `requireDraft` (`design-tool/lib/api/requireDraft.ts`). `isAnswerKeyOnlyPatch` removes `correct_region_ids` from the config before comparing it with the stored config, so a teacher can fix the key after publishing. Any change to `image_asset_id`, `regions`, the stem or the choices is refused with 409 like any other content edit. The lock is described in [assessment lifecycle](assessment-lifecycle.md).

CSV import refuses hotspot rows with a message to author them in the editor (`design-tool/lib/api/importItemsCsv.ts`, tested in `import-items-csv.test.ts`, "hotspot rows"). AI generation and PDF proposals never produce hotspots; see [batch item generation](batch-item-generation.md) and [PDF import](pdf-import.md).

## Scoring

```mermaid
sequenceDiagram
  participant T as Teacher (HotspotEditor)
  participant A as items API
  participant D as buildDeliveryBundle
  participant C as client page (hotspotField)
  participant R as response route
  participant H as hand-in and runAutoScoringPass
  T->>A: regions + correct_region_ids (validateHotspot)
  A->>D: stored config
  D->>C: image_asset_id + regions, no key
  C->>R: PUT region_ids (one id per marked region)
  R->>H: hand-in
  H->>H: scoreResponse: region set equals key
```

`scoreResponse` in `design-tool/lib/scoring/auto.ts` treats the answer as all-or-nothing. The points are 1 when the marked set equals the key set (order does not matter) and 0 otherwise, so a subset or an extra region scores 0. A hotspot with no key returns `null`, which the scoring pass skips. `effectiveScoringMethod` makes a hotspot `auto` by default, and a teacher may set `human` (`ALLOWED_SCORING_METHODS` in `lib/api/items.ts`). Auto scoring runs once at hand-in through `runAutoScoringPass` (`lib/scoring/runAutoScoring.ts`), not on each response write.

## Delivery and the student's answer

The delivery projection (`mapItemForDelivery` in `lib/api/deliveryItem.ts`, reached through `deliveredItem` from `buildDeliveryBundle`) builds the hotspot object field by field: it emits `id`, `stem`, `image_asset_id` (only when set) and `regions` (defaulting to an empty list), and never reads `correct_region_ids`. The interactive preview bundle (`lib/preview/interactive/bundle.ts`) calls the same `deliveredItem`, so the preview cannot carry a key the student bundle would not. The client's `HotspotItem` (`DeliveryItem.swift`) decodes them, and the page's `hotspotField` (`AssessmentPage.swift`) draws the image with one button per region. Each button has an accessible label "Region N" and an `aria-pressed` state. Keyboard users reach one stop per region (the HS-1 rule tested in `RendererKeyboardReachTests`).

The page posts `{type: 'hotspot', region_ids}` through the answer channel on every toggle. Saved answers are restored without posting, and only ids that still exist as regions count (`RendererPrefillTests`). A hotspot with no image, or with no regions, shows "This item is missing its image and cannot be answered" instead of an empty surface (`RendererHotspotTests`).

A gap to know about: `hotspotField` returns without posting when the student deselects the last region. The fill-in-the-blank field and the multi-select choice list call `withdraw` in that case, but the hotspot does not, so the server keeps the previous non-empty answer. The route comment in `app/api/attempts/[attemptId]/responses/[itemId]/route.ts` describes the same behaviour. The withdraw path itself exists (`APIClient.deleteResponse`), so a fix belongs in `hotspotField`, with a test in `RendererHotspotTests`.

## Review, feedback and reporting

The reporting views render each marked region as a line, `Region <id>`, marked correct or not when a key exists (`design-tool/lib/reporting/answerView.ts`, `hotspot` case). `reporting-views.test.tsx` and `work-packet-page.test.tsx` cover the teacher pages and the printed packet that use these views. Instant feedback has its own hotspot case in `design-tool/lib/feedback/buildFeedback.ts`. Answer history does not keep hotspot answers ([answer history](answer-history.md)).

## Change guidance

- Start with `packages/schema/src/items.ts` (`HotspotItemSchema`, `HotspotRegionSchema`) for the shape, then `validateHotspot` for the rules that the schema cannot express. Changing the normalized coordinate rule changes the editor, the client drawing and the preview, so check all three.
- Keep the key out of anything a student can read. `buildDeliveryBundle` and the preview renderer both omit `correct_region_ids`; `delivery-api.test.ts` ("hotspot keeps regions but drops the key") pins this.
- A new hotspot rule has to be mirrored in the readiness checklist if it changes what counts as complete.
- Narrow checks: `cd design-tool && bun test test/scoring-auto.test.ts` for the scoring rules; `cd client/SecureTestCore && swift test --filter RendererHotspotTests` for the page. The database-backed items and delivery suites (`items-api.test.ts`, `delivery-api.test.ts`) need `DATABASE_URL` as described in [testing](../testing/testing-and-validation.md).

Related: [authoring](authoring.md), [scoring and results](scoring-and-results.md), [client overview](../client/overview.md), [table items](table-items.md) (the other keyed, draft-friendly visual type).
