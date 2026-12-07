---
type: Item Type Reference
title: Match items (match type)
description: How the match item type works across authoring, sealed per-attempt delivery ids, exact all-or-nothing scoring, batch and PDF import, and the client dropdown page, with the tests and commands to validate each part.
tags: [items, match, scoring, delivery, client]
openwiki:
  roles: [domain, architecture, testing]
  change_kinds: [item-type, scoring, public-api]
  source_paths:
    - design-tool/lib/api/items.ts
    - design-tool/lib/api/itemIntegrity.ts
    - design-tool/lib/api/buildDeliveryBundle.ts
    - design-tool/lib/api/deliveryItem.ts
    - design-tool/lib/api/studentAttempt.ts
    - design-tool/lib/api/savedResponses.ts
    - design-tool/lib/api/opaqueIds.ts
    - design-tool/lib/scoring/auto.ts
    - design-tool/app/dashboard/[id]/MatchPairsEditor.tsx
    - design-tool/app/dashboard/[id]/readiness.ts
    - design-tool/app/api/attempts/[attemptId]/responses/[itemId]/route.ts
    - packages/schema/src/items.ts
    - packages/schema/src/delivery.ts
    - packages/schema/src/responses.ts
    - client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  symbols: [MatchPairShape, MatchPairSchema, MatchItemSchema, validateUniqueIds, buildDeliveryBundle, mapItemForDelivery, shuffled, DeliveryMatchItemSchema, opaqueId, resolveOpaqueId, unsealResponseIds, sealResponseIds, scoreResponse, MATCH_LEFT, MATCH_RIGHT, MatchResponseSchema, MatchPairsEditor, questionGaps, matchField]
  test_paths:
    - design-tool/test/scoring-auto.test.ts
    - design-tool/test/delivery-api.test.ts
    - design-tool/test/attempt-ingest-api.test.ts
    - design-tool/test/items-api.test.ts
    - design-tool/test/item-integrity.test.ts
    - design-tool/test/item-readiness.test.ts
    - design-tool/test/opaque-ids.test.ts
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererMatchTests.swift
  invariants:
    - A match needs at least two pairs at every write and at bundle time, and pair ids are unique within an item.
    - Scoring is exact and all-or-nothing: the response must map every pair id to itself, with no missing and no extra keys.
    - The student bundle never carries pair identity; lefts and rights are separate arrays with per-attempt sealed ids.
    - A submitted response naming a sealed id that does not resolve is refused as a whole, not partly stored.
    - Match items are not AI-scored (scoring_method auto or human only) and are never proposed by a Mix batch.
  validation_commands:
    - cd design-tool && bun test test/scoring-auto.test.ts
    - cd client/SecureTestCore && swift test --filter RendererMatchTests
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-4c14fd6209229dc9b38dd51a
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  - id: openwiki-source-d130a102db0bb4494668e98d
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/responses/%5BitemId%5D/route.ts
  - id: openwiki-source-e4b15f19221c40e728a13a6a
    resource: repo://design-tool/app/dashboard/%5Bid%5D/MatchPairsEditor.tsx
  - id: openwiki-source-416f609e910ff3cb9873a10d
    resource: repo://design-tool/app/dashboard/%5Bid%5D/readiness.ts
  - id: openwiki-source-295229fe34ba5ac8368e8334
    resource: repo://design-tool/lib/ai/itemBatchCore.ts
  - id: openwiki-source-ade18c9b791ee647410602a5
    resource: repo://design-tool/lib/ai/types.ts
  - id: openwiki-source-a66e140714d7bb300233728b
    resource: repo://design-tool/lib/api/buildDeliveryBundle.ts
  - id: openwiki-source-6ce77eeafff3d3f3315e3351
    resource: repo://design-tool/lib/api/deliveryItem.ts
  - id: openwiki-source-d809b1a1f737d20ecdeb2219
    resource: repo://design-tool/lib/api/importItemsCsv.ts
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
  - id: openwiki-source-cfc4582cb8f0416376ccaf4b
    resource: repo://design-tool/lib/preview/renderHtml.ts
  - id: openwiki-source-8d9451ce8fde1239349f08ad
    resource: repo://design-tool/lib/scoring/auto.ts
  - id: openwiki-source-b7fac0d88b979078ce9258ad
    resource: repo://design-tool/test/items-api.test.ts
  - id: openwiki-source-5d11a8499f9d322b2e31ab8c
    resource: repo://design-tool/test/scoring-auto.test.ts
  - id: openwiki-source-2b7e0da1a6cf3001fe2535a2
    resource: repo://packages/schema/src/delivery.ts
  - id: openwiki-source-5ae56aca726867530f882ed3
    resource: repo://packages/schema/src/items.ts
  - id: openwiki-source-ae7aff0c3fe240db06c412ff
    resource: repo://packages/schema/src/responses.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Match items

A `match` item shows a list of left entries and asks the student to pair each with one right entry from a pool. The teacher writes the pairs (`items.config.pairs`). The server ships the lefts and a shuffled pool of rights, each with a per-attempt sealed id. The student chooses a right for each left, and the server scores the whole mapping exactly, worth one point. The type is listed in [authoring](authoring.md#concepts) and its stored shape is described in [data model](data-model.md). The closest template for another id-sealed type is [ordering items](order-items.md).

## Authoring and the write boundary

- `MatchPairShape` in `design-tool/lib/api/items.ts` requires a non-empty pair `id` of at most 64 characters and non-empty `left` and `right` strings of at most 2,000 characters each. The wire-level `MatchPairSchema` in `packages/schema/src/items.ts` keeps the same non-empty rule but sets no length caps, so the limits live at the design-tool write boundary.
- The `match` branch of the item body requires `pairs` to hold between two and `MAX_ITEM_LIST` entries. `validateUniqueIds` refuses a body whose pair ids repeat ("pair ids must be unique").
- `design-tool/lib/api/itemIntegrity.ts` (`IncompleteItemError`) refuses a stored match with fewer than two pairs at bundle time, so a bad row cannot reach a student.
- The editor is `design-tool/app/dashboard/[id]/MatchPairsEditor.tsx`. It generates new pair ids as `p1`, `p2`, and so on (`nextPairId`), never shows them to the teacher, and disables Remove when only two pairs remain. `readiness.ts` (`questionGaps`) reports "needs at least 2 pairs" and "has an empty pair" on the publish checklist ([authoring](authoring.md#publish-readiness-checklist)).
- Match items default to `auto` scoring, and `ALLOWED_SCORING_METHODS` admits only `auto` and `human` for them. The `scoring_method` test in `items-api` pins that `ai` is refused.
- Export carries `pairs` (`lib/api/exportBundle.ts`). Bundle import copies them as plain strings with no asset-reference rewrite (`lib/api/importBundle.ts`). The CSV importer refuses `match` rows as structural types the row-per-question template cannot carry (`lib/api/importItemsCsv.ts`), so pairs are authored in the editor, imported from a bundle, or accepted from an AI proposal.
- AI batch generation proposes a match only when the teacher requests one by count; the Mix option never yields one. Malformed lists are dropped (a repeated left or right text, or fewer than two pairs), and pair ids are renumbered `p1..pn` server-side ([batch item generation](batch-item-generation.md)). PDF import carries detected pairs on the candidate and the panel shows the count ([PDF import](pdf-import.md)).

## Delivery: the split and sealed ids

The stored `pairs` array is itself the key, since each object holds a left beside its correct right. The delivery projection breaks that association. `buildDeliveryBundle` (`lib/api/buildDeliveryBundle.ts`) hands each item to `mapItemForDelivery` in `lib/api/deliveryItem.ts`, which is shared with the editor's interactive preview so the preview cannot carry a key the student bundle would not. Its `match` case builds two independent arrays of `{id, text}` choices:

- `lefts` keeps the authored order of the pairs.
- `rights` is shuffled with a Fisher-Yates helper.

Both sides pass through the `seal` callback that `buildDeliveryBundle` supplies. It calls `opaqueId` with the `MATCH_LEFT` or `MATCH_RIGHT` scope from `lib/api/opaqueIds.ts`, so the left and right ids of one pair do not match by reading the identifiers. `DeliveryMatchItemSchema` in `packages/schema/src/delivery.ts` is the wire shape. It requires at least two entries in each of `lefts` and `rights`, and it has no field that can carry a pair id or a pair's correct partner. The bundle is parsed with `DeliveryBundleSchema` before it leaves the builder, so a stray key cannot pass.

Sealing is derived, not stored. `opaqueId` takes an HMAC-SHA256 over `attemptId:itemId:scope:realId` and keeps the first 24 hex characters. The secret is `DESIGN_TOOL_DELIVERY_SECRET`, falling back to `DESIGN_TOOL_SESSION_SECRET` with a one-time warning. If neither is set, sealing throws. Because the ids depend on the attempt, a re-fetched bundle keeps the same ids for the same attempt, and two students see different ids for the same option. The general sealing rule for option ids is described in [sittings and attempts](sittings-and-attempts.md#attempt-lifecycle).

Saved answers for resume prefill are re-sealed by `sealResponseIds` in `lib/api/studentAttempt.ts`. A pair that the teacher has since removed is dropped, and the function returns null when no pair survives, so the item is omitted rather than restored half-filled. `lib/api/savedResponses.ts` calls it and skips the item on null.

```mermaid
sequenceDiagram
  participant Page as Client page
  participant Route as Response route
  participant Unseal as unsealResponseIds
  participant Store as responses row
  participant Scorer as scoreResponse
  Page->>Route: PUT matches keyed by sealed left id
  Route->>Unseal: translate both sides for this attempt and item
  Unseal-->>Route: authoring ids, or refusal if any id is unknown
  Route->>Store: upsert response
  Note over Scorer: at scoring time, compares with the authored pairs
  Scorer->>Scorer: points 1 only when every pair maps to itself
```

Caption: the answer path for a match item. A refused write stores nothing; a partial pairing is stored and scores 0 until every pair is right.

## Answers, scoring and presentation

The client's `matchField` lives in the renderer JavaScript embedded in `client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift`. It renders one dropdown per left, with the rights as its options. Each change posts `{type: "match", matches: {leftId: rightId}}` containing only the rows the student has filled, so a partial pairing is saved. If every row is cleared, nothing is posted. The item is marked answered only when every left has a right. A restored partial pairing therefore starts unmarked. `MatchResponseSchema` in `packages/schema/src/responses.ts` is the wire shape.

On write, the `PUT` handler in `app/api/attempts/[attemptId]/responses/[itemId]/route.ts` calls `unsealResponseIds` in `lib/api/studentAttempt.ts`. It translates each sealed left and right id back to an authoring id for this attempt and item, using a constant-time comparison over the item's own pair ids. If any id does not resolve, the function returns null and the route answers 400 `unknown_option_id`. A half-translated response would look like a real answer and score as one, so nothing is stored. The stored response holds authoring ids, for example `{p1: "p2", p2: "p1"}`.

`scoreResponse` in `lib/scoring/auto.ts` has a match branch. It awards one point only when the response has exactly as many keys as pairs and every pair id maps to itself. A swap, a missing key or an extra key scores 0. An item with no pairs has no key and is unscorable.

Other readers use the same pairs. The preview (`renderAssessmentHtml` in `lib/preview/renderHtml.ts`) lays out a static two-column table with the rights sorted alphabetically, not in authored order. Results and the work packet print the chosen right beside each left ([reporting and packets](reporting-and-packets.md)). Instant feedback can show the key after hand-in ([instant feedback](../client/instant-feedback.md)). Safeguarding screening reads the stem and both sides of every pair ([AI and safeguarding](ai-and-safeguarding.md#hand-in-screening-and-alerts)).

## Change navigation

| Change | Start at | Focused tests |
|---|---|---|
| Pair validation, limits, readiness | `lib/api/items.ts` (`MatchPairShape`, `validateUniqueIds`), `lib/api/itemIntegrity.ts`, `readiness.ts` | `items-api.test.ts` (describe "match items (slice 47)"), `item-integrity.test.ts`, `item-readiness.test.ts` |
| Delivery split or sealed ids | `lib/api/deliveryItem.ts` (match case of `mapItemForDelivery`), `lib/api/buildDeliveryBundle.ts`, `lib/api/opaqueIds.ts` | `delivery-api.test.ts` ("match splits pairs into independent lefts and rights", "a saved match answer is sealed back into the ids this bundle shows"), `opaque-ids.test.ts` |
| Response ingest | `lib/api/studentAttempt.ts` (`unsealResponseIds`), responses route `PUT` | `attempt-ingest-api.test.ts` ("a match answer in sealed ids is stored as authoring ids") |
| Scoring rule | `lib/scoring/auto.ts` (match branch of `scoreResponse`) | `scoring-auto.test.ts` ("match fully correct", "match one swap → all-or-nothing 0", "match missing a mapping → 0", "match extra unknown key → 0", "match without pairs (no key) → unscorable") |
| Client dropdowns | `client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift` (`matchField`) | `RendererMatchTests` (client) |

Extension note: a new pair field would cross the schema (`MatchPairSchema`, `MatchItemSchema`, `DeliveryMatchItemSchema`), the design-tool write boundary, the bundle projection in `deliveryItem.ts`, the export and import, the preview, and the client page. Check each consumer, because a field that reaches only the editor is silently dropped from the student bundle.

Validation: the focused check is `cd design-tool && bun test test/scoring-auto.test.ts`. DB-backed write and bundle tests need `DATABASE_URL` pointed at the `_test` database, as in [testing](../testing/testing-and-validation.md). The client check is `cd client/SecureTestCore && swift test --filter RendererMatchTests`. A wire-shape change also needs `cd packages/schema && bun run build && bun test`, because consumers read `packages/schema/dist`. Do not edit `dist` by hand.
