---
type: Item Type Reference
title: Ordering items (order type)
description: How the order item type works across authoring, sealed delivery ids, exact all-or-nothing scoring, the publish and integrity checks, and the macOS client drag and Move-button page, with the tests and commands to validate each part.
tags: [items, order, scoring, delivery, client]
openwiki:
  roles: [domain, architecture, testing]
  change_kinds: [item-type, scoring, public-api]
  source_paths:
    - design-tool/lib/scoring/auto.ts
    - design-tool/lib/api/studentAttempt.ts
    - design-tool/lib/api/buildDeliveryBundle.ts
    - design-tool/lib/api/deliveryItem.ts
    - design-tool/lib/api/opaqueIds.ts
    - design-tool/lib/api/itemIntegrity.ts
    - design-tool/lib/api/items.ts
    - design-tool/lib/api/savedResponses.ts
    - design-tool/app/dashboard/[id]/SequenceEditor.tsx
    - design-tool/app/dashboard/[id]/readiness.ts
    - packages/schema/src/items.ts
    - packages/schema/src/delivery.ts
    - packages/schema/src/responses.ts
    - client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  symbols: [scoreResponse, unsealResponseIds, sealResponseIds, opaqueId, buildDeliveryBundle, deliveredItem, mapItemForDelivery, IncompleteItemError, assertItemsAreBundleable, orderField, SequenceEditor, questionGaps]
  test_paths:
    - design-tool/test/scoring-auto.test.ts
    - design-tool/test/delivery-api.test.ts
    - design-tool/test/items-api.test.ts
    - design-tool/test/attempt-ingest-api.test.ts
    - design-tool/test/attempts-responses.test.ts
    - design-tool/test/ai-generate.test.ts
    - design-tool/test/item-readiness.test.ts
    - design-tool/test/item-integrity.test.ts
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererOrderTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererOrderDragTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererPrefillTests.swift
  invariants:
    - An order item needs at least two entries on every write and at bundle time.
    - Scoring is exact and all-or-nothing against the authored sequence, worth one natural point before the item's points weight is applied.
    - The student bundle never carries the authored order; entry ids are per-attempt sealed ids.
    - A submitted response naming any id that does not resolve is refused, not partly stored.
    - Order items are not AI-generable.
  validation_commands:
    - cd design-tool && bun test test/scoring-auto.test.ts (needs DATABASE_URL pointing at the design-tool test database)
    - cd client/SecureTestCore && swift test --filter RendererOrderDragTests
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-4c14fd6209229dc9b38dd51a
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  - id: openwiki-source-a913ea7844eb3c182b168d59
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/RendererOrderDragTests.swift
  - id: openwiki-source-5003f892ec0590ee248066cd
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/RendererPrefillTests.swift
  - id: openwiki-source-761aa9e1f4b405e4ede18172
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/RendererTextToSpeechTests.swift
  - id: openwiki-source-d130a102db0bb4494668e98d
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/responses/%5BitemId%5D/route.ts
  - id: openwiki-source-416f609e910ff3cb9873a10d
    resource: repo://design-tool/app/dashboard/%5Bid%5D/readiness.ts
  - id: openwiki-source-11f8d9d6863452621f086b2f
    resource: repo://design-tool/app/dashboard/%5Bid%5D/SequenceEditor.tsx
  - id: openwiki-source-a66e140714d7bb300233728b
    resource: repo://design-tool/lib/api/buildDeliveryBundle.ts
  - id: openwiki-source-6ce77eeafff3d3f3315e3351
    resource: repo://design-tool/lib/api/deliveryItem.ts
  - id: openwiki-source-d64abb3ed56d2789ff50f50e
    resource: repo://design-tool/lib/api/exportBundle.ts
  - id: openwiki-source-3dea985e7887e0a6df4f57f8
    resource: repo://design-tool/lib/api/itemIntegrity.ts
  - id: openwiki-source-b6b6142610786a17278802a1
    resource: repo://design-tool/lib/api/items.ts
  - id: openwiki-source-d5d9563eaef7e181cf07a8bf
    resource: repo://design-tool/lib/api/opaqueIds.ts
  - id: openwiki-source-3b59d3f6871559f9f1d398c6
    resource: repo://design-tool/lib/api/savedResponses.ts
  - id: openwiki-source-906e92e31c56d04ba906bff5
    resource: repo://design-tool/lib/api/studentAttempt.ts
  - id: openwiki-source-50f162b6a27b8e5830b1b146
    resource: repo://design-tool/lib/items/clientSupport.ts
  - id: openwiki-source-8d9451ce8fde1239349f08ad
    resource: repo://design-tool/lib/scoring/auto.ts
  - id: openwiki-source-fdd9707ced6213099ec56052
    resource: repo://design-tool/lib/scoring/weight.ts
  - id: openwiki-source-4f47893cb3f2fdd9ee0ffb67
    resource: repo://design-tool/test/ai-generate.test.ts
  - id: openwiki-source-d5308c76d7042fa7f85e1893
    resource: repo://design-tool/test/attempt-ingest-api.test.ts
  - id: openwiki-source-3d43605c70a7718d8a193116
    resource: repo://design-tool/test/delivery-api.test.ts
  - id: openwiki-source-5c15300450090183b84c647e
    resource: repo://design-tool/test/item-readiness.test.ts
  - id: openwiki-source-b7fac0d88b979078ce9258ad
    resource: repo://design-tool/test/items-api.test.ts
  - id: openwiki-source-5d11a8499f9d322b2e31ab8c
    resource: repo://design-tool/test/scoring-auto.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Ordering items

An `order` item asks the student to put a list of steps into the right sequence. The teacher writes the steps in the correct order; the server ships them shuffled with sealed ids; the student rearranges them; the server compares the submitted list with the authored order. The type is one of the `ITEM_TYPES` listed in [authoring](authoring.md#concepts), and its stored shape is the `sequence` key of `items.config`, described in [data model](data-model.md).

```mermaid
sequenceDiagram
  participant Page as Client page
  participant Route as Response route
  participant Unseal as unsealResponseIds
  participant Store as responses row
  participant Scorer as scoreResponse
  Page->>Route: PUT ordered_ids of sealed ids
  Route->>Unseal: translate ids for this attempt and item
  Unseal-->>Route: authoring ids, or refusal if any id is unknown
  Route->>Store: upsert response
  Note over Scorer: later, at scoring time, compares with the authored sequence
  Scorer->>Scorer: points 1 when exact, else 0, written as a score
```

Caption: the answer path from the student page to the stored row and the later scoring pass.

## Authoring

- **The sequence is the key.** `CreateItemBody` and `UpdateItemBody` in `lib/api/items.ts` take `sequence` as `{ id, label }` entries with `min(2)`. The order of the array is the correct order, and `itemConfigForWrite` stores it as `items.config.sequence`. The column enforces nothing; the write boundary does.
- **Teacher editor.** `SequenceEditor.tsx` edits the list. Removing an entry is disabled at two entries, with the reason in the tooltip, and new entries get a fresh id of the form `s<n>` from `nextEntryId`, which the teacher never sees. The editor's draggable variant also moves steps by handle or arrows and announces each move.
- **Publish checklist.** `questionGaps` in `app/dashboard/[id]/readiness.ts` reports `needs at least 2 steps`, `has an empty step` and `still has placeholder steps`. See [authoring](authoring.md#publish-readiness-checklist).
- **Export and import.** `exportBundle.ts` writes the sequence in correct order, so an exported bundle carries the answer key by design; it is a teacher-side file, never a student one. `importBundle.ts` copies the bundle's `sequence` into `config.sequence` unchanged. Its source comments still describe the entries as "plain strings v1", but the schema in `packages/schema/src/items.ts` defines each entry as an `{ id, label }` object.
- **Not AI-generable.** The generate-item route rejects `order` with a 400 `invalid_body` (`design-tool/test/ai-generate.test.ts`, the `not AI-generable` cases).

## Delivery and sealed ids

`deliveredItem` and `mapItemForDelivery` in `lib/api/deliveryItem.ts` map an order item to `{ type: "order", id, stem, entries }`. Each entry is `{ id, label }`; the entries are shuffled with the module's Fisher-Yates helper and each entry id is replaced with a sealed id. `buildDeliveryBundle.ts` supplies the seal: for an order entry it calls `opaqueId(attemptId, itemId, realId)` with an empty scope. The authoring ids and the correct order never reach the student, and the bundle schema has no field that could carry `sequence`.

`opaqueId` in `lib/api/opaqueIds.ts` is an HMAC-SHA256 over `attemptId:itemId:scope:realId`, truncated to 24 hex characters. It is derived, not stored: there is no map table, a re-fetched bundle yields the same ids for the same attempt, and two students in the same sitting get different ids for the same entry. Reversal is by recomputation over the item's own candidate ids (`resolveOpaqueId`, compared in constant time), so the truncation does not weaken it. The sealing key is `DESIGN_TOOL_DELIVERY_SECRET`; if that is unset the code falls back to `DESIGN_TOOL_SESSION_SECRET` with a one-time warning, and if neither is set sealing throws. Rotating the shared fallback secret renames the options of every in-progress attempt, which is why the warning recommends a distinct value. The per-attempt scheme is also described in [wire formats](../architecture/wire-formats.md) and [sittings and attempts](sittings-and-attempts.md).

On write, `unsealResponseIds` in `lib/api/studentAttempt.ts` maps each sealed id back to its authoring id before the row is stored. If any submitted id does not resolve, the function returns `null`, and the response route answers 400 `unknown_option_id` without storing anything, so a half-translated answer can never score. The inverse, `sealResponseIds` in the same file, is used by `savedResponses.ts` so a resumed attempt's saved order is sent back with sealed ids ([resume prefill](sittings-and-attempts.md#resume-prefill)). It differs on failure on purpose: a stored id that no longer names an entry (the teacher edited the sequence after the answer) is dropped, and the answer is omitted only if no entry survives, rather than refusing the whole bundle.

`MIN_CLIENT_VERSION_FOR_TYPE` in `lib/items/clientSupport.ts` has no `order` entry, so no client-version floor applies to order items. Only `fill_blank` and `graph` have one ([wire formats](../architecture/wire-formats.md)).

## Scoring

`scoreResponse` in `lib/scoring/auto.ts` handles `response.type === "order"` in its natural-score function:

- A response whose type differs from the item's type is not scored (`null`).
- No key (`sequence` empty): returns `null`, so the item is not auto-scored and is counted as skipped, not as zero.
- Otherwise the response's `ordered_ids` must have the same length as the authored sequence and name each authored id at the same position. Anything missing, extra, duplicated or out of place scores 0. The natural result is `points: 1` or `points: 0` with `max_points: 1`.

Partial credit is not given. Match, hotspot and multi-choice-multi items use the same all-or-nothing rule in the same function. The natural result then passes through `applyWeight` with the item's `points` weight (`lib/scoring/weight.ts`), so a weighted order item is worth its weight on full credit and 0 otherwise.

## Integrity

`assertItemsAreBundleable` in `lib/api/itemIntegrity.ts` throws `IncompleteItemError` when a stored order row has fewer than two entries. This is a backstop for direct database writes or legacy rows. Without it, a teacher pressing Export or a student joining would see a bare 500 with no item named.

## Student page (macOS client)

`AssessmentPage.swift` builds the order item in `orderField`. The rows are `order-row` elements that keep their DOM nodes and swap contents when moved, so keyboard focus stays on the row the student moved. Each row has labelled **Move up** and **Move down** buttons (`order-move`), and the boundary buttons are disabled. A pointer drag is implemented with pointer events, not HTML5 drag and drop, because the HTML5 drop did not land inside the locked-down web view. There is only one drag path. A drop posts once, on pointer-up, and yields the same ordered list as the equivalent run of button presses. Escape or pointer cancel mid-drag restores the row and posts nothing.

On a resumed attempt, `orderField` restores the saved `ordered_ids` before building the rows. Entries the saved list does not name keep their shuffled relative order after the named ones, so every entry appears exactly once. Restoring does not post anything. See [client overview](../client/overview.md#the-page) for the page build and [resume prefill](sittings-and-attempts.md#resume-prefill) for the server side.

Text-to-speech reads the order item in its current on-screen order (`RendererTextToSpeechTests`, `testOrderReadsItsCurrentOnScreenOrder`), so the spoken order matches what the student moved.

## Change navigation

| Change | Start at | Focused tests |
|---|---|---|
| Authoring rules, minimum length, editor | `lib/api/items.ts`, `SequenceEditor.tsx`, `readiness.ts` | `items-api`, `item-readiness`, `item-integrity` |
| Scoring rule | `lib/scoring/auto.ts` (order branch) | `scoring-auto` (order cases, lines covering `ordered_ids`) |
| Shuffle, sealed ids, unseal on write | `deliveryItem.ts`, `opaqueIds.ts`, `studentAttempt.ts` | `delivery-api` (order cases), `attempt-ingest-api`, `attempts-responses` |
| Client rendering, Move buttons, drag | `AssessmentPage.swift` (`orderField`, `order-row`, `order-move`) | `RendererOrderTests`, `RendererOrderDragTests` |
| Client prefill of saved order | `AssessmentPage.swift` (`orderField`) | `RendererPrefillTests` (order entries case) |

Validation: `cd design-tool && bun test test/scoring-auto.test.ts` is the quickest check for a scoring change, but it is not database-free: its `beforeAll` refuses to run unless `DATABASE_URL` names the design-tool test database (see [testing](../testing/testing-and-validation.md)). Route and delivery tests such as `delivery-api` need the same database. Client tests run with `swift test` on macOS.

## Scope boundaries

- Partial credit for order is not implemented. Adding it means changing the scoring branch, the `max_points` value that results and any reporting code that assumes 0 or 1 points.
- Do not hand-edit `packages/schema/dist`, which the design tool consumes through the package's `main` entry. Re-run the schema build after changing `packages/schema/src/items.ts`, `delivery.ts` or `responses.ts`.
- The per-attempt id scheme is shared with match items. Changes to `opaqueId` affect both, so check [wire formats](../architecture/wire-formats.md) before editing it.
