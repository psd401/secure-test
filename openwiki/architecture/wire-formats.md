---
type: Package Reference
title: "Wire formats (packages/schema)"
description: The shared Zod schemas for items, the teacher and student bundles, student responses and limits, why there are two bundle types, how delivery-time fields and version gates work, and which mirrors (Swift, KaTeX macros) must stay in step.
tags: [schema, zod, wire-format, security, delivery-bundle, version-gating]
openwiki:
  roles: [architecture, domain]
  change_kinds: [public-api, schema, new-item-type]
  source_paths:
    - packages/schema/package.json
    - packages/schema/src/index.ts
    - packages/schema/src/items.ts
    - packages/schema/src/delivery.ts
    - packages/schema/src/responses.ts
    - packages/schema/src/graph.ts
    - packages/schema/src/limits.ts
    - packages/schema/src/macros.ts
    - design-tool/lib/api/buildDeliveryBundle.ts
    - design-tool/lib/api/deliveryItem.ts
    - design-tool/lib/api/exportBundle.ts
    - design-tool/lib/items/clientSupport.ts
    - design-tool/app/api/assessments/[id]/delivery/route.ts
    - client/SecureTestCore/Sources/SecureTestCore/DeliveryItem.swift
  symbols: [ItemBundleSchema, ItemSchema, DeliveryBundleSchema, DeliveryItemSchema, ItemResponseSchema, itemSetIssues, boundedRecord, K12_MACROS, MIN_CLIENT_VERSION_FOR_TYPE, MIN_CLIENT_VERSION_FOR_FEATURE, requiredClientUpgrade]
  test_paths: [packages/schema/test/delivery.test.ts, packages/schema/test/items.test.ts, packages/schema/test/responses.test.ts, packages/schema/test/macros.test.ts, design-tool/test/delivery-api.test.ts, design-tool/test/client-support.test.ts, design-tool/test/list-bounds.test.ts]
  invariants:
    - DeliveryBundleSchema has no field that can hold a correct_* key, cell_keys, keys, exact_form or scoring_method.
    - Absent optional delivery fields mean the restrictive/default behaviour (allow_clipboard absent = locked, layout absent = scroll).
  validation_commands: ["cd packages/schema && bun run build && bun test"]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-3158f27726ddb6ef794da512
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/delivery/route.ts
  - id: openwiki-source-a66e140714d7bb300233728b
    resource: repo://design-tool/lib/api/buildDeliveryBundle.ts
  - id: openwiki-source-6ce77eeafff3d3f3315e3351
    resource: repo://design-tool/lib/api/deliveryItem.ts
  - id: openwiki-source-d64abb3ed56d2789ff50f50e
    resource: repo://design-tool/lib/api/exportBundle.ts
  - id: openwiki-source-d5d9563eaef7e181cf07a8bf
    resource: repo://design-tool/lib/api/opaqueIds.ts
  - id: openwiki-source-906e92e31c56d04ba906bff5
    resource: repo://design-tool/lib/api/studentAttempt.ts
  - id: openwiki-source-50f162b6a27b8e5830b1b146
    resource: repo://design-tool/lib/items/clientSupport.ts
  - id: openwiki-source-99bf6c42b75559b17219342f
    resource: repo://packages/schema/package.json
  - id: openwiki-source-2b7e0da1a6cf3001fe2535a2
    resource: repo://packages/schema/src/delivery.ts
  - id: openwiki-source-21984faa7f0ddb512f67d459
    resource: repo://packages/schema/src/index.ts
  - id: openwiki-source-5ae56aca726867530f882ed3
    resource: repo://packages/schema/src/items.ts
  - id: openwiki-source-fe0033275dcfc4fb09608c50
    resource: repo://packages/schema/src/limits.ts
  - id: openwiki-source-f60dc04806d652c64b99c7bc
    resource: repo://packages/schema/src/macros.ts
  - id: openwiki-source-ae7aff0c3fe240db06c412ff
    resource: repo://packages/schema/src/responses.ts
  - id: openwiki-source-e7c6ad4a9e1d238b5359b6aa
    resource: repo://packages/schema/test/delivery.test.ts
  - id: openwiki-source-f3a46249a4a5317b5ffb922d
    resource: repo://packages/schema/test/macros.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# `@secure-test/schema`

`packages/schema` is a private workspace package (`main: ./dist/index.js`, `types: ./dist/index.d.ts`, so **consumers read the built `dist/`**; run `bun run build` after editing `src/`). Its `src/index.ts` re-exports six modules: `delivery.ts`, `items.ts`, `macros.ts`, `responses.ts`, `graph.ts` and `limits.ts`.

| Module | Contents |
| --- | --- |
| `items.ts` | Authoring and teacher shapes: eleven item schemas, `ItemSchema` (a discriminated union on `type`), `RubricSchema`, item sets (`ItemSetSchema`, `TeacherItemSetSchema`, `itemSetIssues`), enums (`StudentLayoutSchema`, `StudentFeedbackSchema`, `AnswersReleaseSchema`, `ScoringMethodSchema`), the calculator setting, and **`ItemBundleSchema`**. |
| `delivery.ts` | Student shapes: one `Delivery*ItemSchema` per type, `DeliveryItemSchema`, `DeliveryItemSetSchema`, `RendererRefSchema`, and **`DeliveryBundleSchema`**. |
| `responses.ts` | What a student may send: `ItemResponseSchema` (a discriminated union of eleven response types), and the length caps (`ESSAY_TEXT_MAX_LENGTH`, `SHORT_TEXT_MAX_LENGTH`, `RESPONSE_CELL_MAX_LENGTH`, `ESSAY_HTML_MAX_LENGTH`, and the generic-answer caps). |
| `graph.ts` | Graph board, key and response shapes, used by the graph item and by `ItemResponseSchema`. |
| `limits.ts` | `MAX_ITEM_LIST` (100), `MAX_ASSESSMENT_LIST` (1000) and `boundedRecord`, the size bounds every request-reachable list or record carries. |
| `macros.ts` | `K12_MACROS`, the KaTeX macro set. |

Wire keys are **snake_case** everywhere (ADR 0002); there is no camelCase transform on either side. The byte ceilings on request bodies are in [request size ceilings](input-limits.md).

## Item types

The eleven item types are `multiple_choice_single`, `multiple_choice_multi`, `short_text`, `essay`, `match`, `order`, `hotspot`, `drawing_upload`, `table`, `fill_blank` and `graph`. The DB mirror is `ITEM_TYPES` in `design-tool/db/schema.ts`; type-specific extras live in `items.config` (jsonb, see [data model](../design-tool/data-model.md)). Type-specific behaviour is described in [fill-in-the-blank items](../design-tool/fill-in-the-blank.md), [order items](../design-tool/order-items.md), [table items](../design-tool/table-items.md), [hotspot items](../design-tool/hotspot-items.md) and [graph items](../graphing/graph-items.md).

## Two bundles (ADR 0016)

The package defines two bundle types on purpose. [ADR 0016](../../docs/adr/0016-two-wire-formats-teacher-export-and-student-delivery.md) records the decision, and the schema comments state the reason: a single schema cannot be safe for a student file and also lossless for teacher round-trips.

```mermaid
flowchart LR
  A[Authored items in design tool] --> E[ItemBundleSchema: teacher export, share, backup]
  A --> B[buildDeliveryBundle]
  B --> D[DeliveryBundleSchema: student delivery]
  E --> I[import, which keeps answer keys]
  D --> C[Client decodes JSON, no key fields exist]
  D --> R[Student response: ItemResponseSchema]
```

- **`ItemBundleSchema` (teacher).** Used for export, teacher-to-teacher share, backup and duplicate. It carries every answer key: `correct_choice_id(s)`, `correct_answer`, `correct_region_ids`, `pairs`, `sequence`, `cell_keys`, fill-blank `keys` and `correct_option_id`, and the graph `key`. It also carries rubrics, `scoring_method`, `standards`, `points`, `item_sets` with an optional E12 `source` link, base64 `assets`, `allowed_accommodations`, `construct_altering`, `student_layout`, `student_feedback`, `answers_release`, `allow_highlighting`, `calculator` and `instructions`. Optional fields are emitted only when they are non-default, so older bundles stay byte-stable. The E12 `source` link is a teacher-only field; the import side keeps it only when the same owner owns the source assessment, as described by its schema comment.
- **`DeliveryBundleSchema` (student).** A separate schema, not a filtered view of the teacher one. It has no field that can hold an answer key, so a caller that leaks one has it stripped by Zod's default unknown-key behaviour (asserted in `packages/schema/test/delivery.test.ts`). The shape differences that matter are:
  - **Per-type omissions.** Choice items keep `choices` but lose the correct id(s); short text loses `correct_answer` and its AI `rubric`; hotspots keep `regions` but lose `correct_region_ids`; tables keep columns, rows and corner but lose `cell_keys`; fill-blank blanks keep their id, kind and dropdown options but lose `correct_option_id`, `keys` and `exact_form`. No delivery item carries `scoring_method`.
  - **Essay rubric.** The delivery essay schema has an optional `rubric`, but the schema itself does not enforce visibility. The builder includes it only when `student_visibility.during_test` is set (`design-tool/lib/api/deliveryItem.ts`).
  - **Match and order.** Match is `lefts` and `rights` as independent arrays, and order is `entries`, so neither carries the authored pairing or sequence. Their ids are per-attempt opaque ids (see below).
  - **Item sets.** `DeliveryItemSetSchema` extends the shared set with `source_missing`, `inline_item_id` and `inline_text` for per-student stimuli. The student bundle never names the source assessment.
  - **Accommodations.** `accommodations` is the effective per-student map (tool id to setting value) plus `construct_altering`. The authoring `allowed_accommodations` list is never sent.
  - **Flags that are absent by default.** `allow_clipboard` is emitted only when true, so its absence means locked. `layout` is emitted only as `paged`, so its absence means scroll. Passage highlighting (`allow_highlighting`) and the graphing calculator (`calculator`) are also emitted only when they apply.
  - **Per-attempt state.** `answered_item_ids`, `saved_responses` (typed as `ItemResponseSchema`, so it cannot become a key channel), `saved_uploads` (base64 drawing images) and `corrections` (see below).

Both bundles run `itemSetIssues` in a `superRefine`. Each set item must exist in the bundle, belong to one set only, and the set's items must form one contiguous block in `items` order. Both bundles also require asset and upload map keys to be UUIDs. The delivery schema additionally checks that `revision_feedback` keys name items in the same bundle.

### Opaque ids and the server unseal step

Match and order ids in the delivery bundle are not the authoring ids. `design-tool/lib/api/opaqueIds.ts` derives them as a truncated HMAC over the attempt, item and real id, with scope `"L"` or `"R"` for the two match sides and `""` for order. The ids are derived rather than stored, so a re-fetch gives the same ids for the same attempt, and two students in one sitting get different ids. The server reverses them on write (`unsealResponseIds` in `design-tool/lib/api/studentAttempt.ts`), so `responses.response` holds authoring ids. This is why the schema comments call the ordering and matching keys obscured rather than sealed.

### Per-attempt delivery fields

- **Time limit.** `time_limit_ends_at` and `server_now` are both emitted, or neither. The deadline is computed per attempt from the attempt's start and the assessment's limit, so a relaunch keeps the same deadline. `server_now` lets the client count down from the server's clock rather than its own. The builder enforces the pairing in `design-tool/lib/api/buildDeliveryBundle.ts`.
- **Saved uploads.** `saved_uploads` holds only a complete PNG or JPEG drawing of at most 2 MB (`SAVED_UPLOAD_MAX_BYTES` in `design-tool/lib/api/savedResponses.ts`). Larger uploads still appear as saved answers without the picture.
- **Renderer reference.** `renderer` is a `RendererRefSchema`: a positive integer `version` and a 64-character lowercase hex `sha256`, in a strict object. The route adds it only when `RENDERER_DELIVERY` is `on` and a current renderer verifies, and never as null. See [signed renderer delivery](../client/signed-renderer.md).
- **Corrections.** On a test passed back for another try, `corrections` carries a single word per item id (`correct`, `partial` or `incorrect`) and a list of locked item ids. It never carries points or answers. It is added only when the client and served renderer clear the corrections gate.
- **Revision feedback.** `revision_feedback` is keyed by item id and holds each rubric criterion's name, level label and rationale, plus an optional note, in strict objects. It carries no points and no answers.
- **Instructions and paging.** `instructions` is emitted only when non-empty. `layout` is described in [paged delivery](../client/paged-delivery.md).

## Answers the student sends

`ItemResponseSchema` is a discriminated union over eleven response types, one per item type that takes an answer. The answer for each item is the same type literal as the item, and the write boundary checks that the two match. An unanswered item has no response row, and there is no empty variant. Responses reuse the item's own vocabulary, so for example a table response mirrors the item's cell structure, and a drawing response carries only an `upload_id`, never the image bytes.

Length caps are part of the contract:

- `ESSAY_TEXT_MAX_LENGTH` is 100,000 UTF-16 code units, and `ESSAY_HTML_MAX_LENGTH` is 200,000 for the optional essay `html`.
- `SHORT_TEXT_MAX_LENGTH` is 2,000 and `RESPONSE_CELL_MAX_LENGTH` is 500 for table cells and fill-in-the-blank answers.
- The generic answer channel for a renderer that does not know an item type is capped at depth 8 and 256 KB, with every string within the essay cap. A new response schema has to fit inside those generic caps. The client mirrors these numbers in `BridgeLimits`, and `design-tool/test/bridge-limits.test.ts` fails if the two sides drift.

## Size bounds

`limits.ts` provides the bounds every request-reachable list or record must carry. A list inside one item or answer uses `MAX_ITEM_LIST` (100). An assessment-wide list uses `MAX_ASSESSMENT_LIST` (1000). Records that take untrusted keys use `boundedRecord`, which checks the key count before it validates values. The schema comments record the measured memory cost that motivated this. `design-tool/test/list-bounds.test.ts` refuses an unbounded list or record in request schemas.

## Version gating

A client decodes a bundle as a whole, so a single item type or feature it cannot draw would fail the entire test. The gates live in `design-tool/lib/items/clientSupport.ts`:

- `MIN_CLIENT_VERSION_FOR_TYPE` sets the oldest client for an item type. `fill_blank` is `1.6.0`, and `graph` is `2.0.0` because only the served renderer draws it.
- `MIN_CLIENT_VERSION_FOR_FEATURE` covers bundle features that a client must honour rather than ignore. These are `calculator` and `graph_stimulus`, both `2.0.0`. A calculator is part of what the test measures, so an older client is refused.
- `requiredClientUpgrade` returns the highest minimum that the `X-SecureTest-Version` header fails to meet. A missing or unreadable version counts as too old.

The delivery route calls `requiredClientUpgrade` before the student begins, and it returns `409 client_update_required` with `min_version` when the client is too old. Nothing is locked at that point. Features with no version floor are not refused. Passage highlighting has a 2.0 floor (`MIN_CLIENT_VERSION_FOR_HIGHLIGHTING`), but a client below it is never refused. It simply receives no `allow_highlighting` field. The corrections floor is a renderer build time rather than a client version. Fields such as `instructions`, `rich_text` and `show_word_count` have no floor; an older client ignores the unknown key.

## Change recipes

### Add a field to the student bundle
1. Add it as optional, with an absent value meaning the old behaviour, to `DeliveryBundleSchema` in `delivery.ts`. If it is derived from teacher data, make sure it is not a key.
2. Populate it in `design-tool/lib/api/buildDeliveryBundle.ts`. The final `DeliveryBundleSchema.parse` is the leak backstop. Update the route `app/api/assessments/[id]/delivery/route.ts` if the field depends on request headers or deployment settings.
3. Mirror it in `client/SecureTestCore/Sources/SecureTestCore/DeliveryBundle.swift` and `DeliveryItem.swift`. The page receives the original JSON bytes, so the renderer script must learn it too.
4. Tests: `packages/schema/test/delivery.test.ts` (negative key assertions), `design-tool/test/delivery-api.test.ts`, and the client's decoder and renderer test suites.
5. If the shape the client decodes changed, regenerate the Swift test fixture from the real route with `design-tool/scripts/generate-delivery-fixture.ts`. The regeneration steps are in [testing](../testing/testing-and-validation.md#shared-delivery-bundle-fixture).

### Add an item type (cross-system, expensive)
<!-- openwiki: broken internal link [../design-tool/authoring.md#add-an-item-type] heading anchor "add-an-item-type" does not exist in "../design-tool/authoring.md". Fix the href or restore the target, then delete this comment. -->
Add the type to `ITEM_TYPES` in `db/schema.ts`. Then add the type to `items.ts` (schema and `ItemSchema` union), to `delivery.ts` (schema and `DeliveryItemSchema` union), and a response shape to `responses.ts` and `ItemResponseSchema`. Next come the `lib/api/items.ts` body and config validation, `buildDeliveryBundle.ts`, and `exportBundle.ts` and `importBundle.ts`. `deliveryItem.ts` and `exportBundle.ts` both end their switch with `assertNever`, so a missing branch fails typecheck. Then update scoring in `lib/scoring/auto.ts` and the max-points helpers, set `MIN_CLIENT_VERSION_FOR_TYPE` in `lib/items/clientSupport.ts` if an older client cannot decode the type, and update the Swift `DeliveryItem` enum and renderer. Finally, update the editor and preview (`lib/preview/renderHtml.ts` and `lib/preview/interactive/bundle.ts`). The per-type pages list the specifics, such as [authoring](../design-tool/authoring.md#add-an-item-type).

### Add a KaTeX macro
Edit `K12_MACROS` in `macros.ts` only, then run `cd client && bun scripts/vendor-katex.mjs`, which regenerates `GeneratedKatexMacros.swift`. The macros test compares the generated copy against the schema source. Removing a macro breaks saved stems, so treat macros as append-only.

## Validation

- Narrow check: `cd packages/schema && bun run build && bun test`. A leak regression appears in `delivery.test.ts`, and a macro drift regression appears in `macros.test.ts`.
- Consumer-surface check: `cd design-tool && bun run typecheck`, which resolves `@secure-test/schema` through `dist/`, and `bun test test/delivery-api.test.ts`, which needs the test database (see [testing](../testing/testing-and-validation.md)).
- Conditional: run the Swift suite (`cd client/SecureTestCore && swift test`) only when the bundle shape the client decodes changed, and only after regenerating the shared delivery fixture.
- `dist/` is a build product, so do not hand-edit it.

Related: [sittings and attempts](../design-tool/sittings-and-attempts.md) (who builds and serves the delivery bundle), [authoring](../design-tool/authoring.md) (export and import), [client overview](../client/overview.md) (the Swift mirror), [input limits](input-limits.md) (request body ceilings) and the [architecture overview](overview.md).
