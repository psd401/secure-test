---
type: Subsystem Reference
title: Table items
description: How the table item type works end to end - the column and row grid with optional per-cell keys, the authoring editor, one-point-per-keyed-cell scoring with a hand-scored default for keyless tables, the student cell response, client rendering, and the tests that cover each layer.
tags: [items, table, scoring, authoring, client-rendering]
openwiki:
  roles: [domain, workflow]
  change_kinds: [item-type, public-api, scoring]
  source_paths:
    - packages/schema/src/items.ts
    - packages/schema/src/responses.ts
    - design-tool/lib/api/items.ts
    - design-tool/lib/api/itemIntegrity.ts
    - design-tool/lib/api/buildDeliveryBundle.ts
    - design-tool/lib/scoring/auto.ts
    - design-tool/lib/scoring/maxPoints.ts
    - design-tool/lib/api/deliveryItem.ts
    - design-tool/lib/api/requireDraft.ts
    - design-tool/lib/items/clientSupport.ts
    - design-tool/lib/api/reviewActions.ts
    - design-tool/app/dashboard/[id]/TableEditor.tsx
    - client/SecureTestCore/Sources/SecureTestCore/DeliveryItem.swift
    - client/SecureTestCore/Sources/SecureTestCore/ItemResponse.swift
    - client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  symbols: [TableColumnShape, TableRowShape, validateTable, compactCellKeys, effectiveScoringMethod, scoreResponse, tableCellMatches, tableMaxPoints, buildDeliveryBundle, TableItem, ItemResponse, tableField]
  test_paths:
    - design-tool/test/items-api.test.ts
    - design-tool/test/scoring-auto.test.ts
    - design-tool/test/answer-key-only-patch.test.ts
    - design-tool/test/attempt-ingest-api.test.ts
    - design-tool/test/delivery-api.test.ts
    - design-tool/test/item-readiness.test.ts
    - design-tool/test/review-queue.test.ts
    - design-tool/test/preview-render.test.ts
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererTableTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/ItemResponseTableTests.swift
  invariants:
    - A table has one to eight columns and one to thirty rows; column ids and row ids are each unique, and every keyed cell names an existing row and column.
    - A keyed cell scores one point; an unkeyed cell is never counted. A table with no keys is skipped by auto scoring, never scored as zero.
    - An explicit scoring_method always wins. Without one, a table with cell_keys is auto and a keyless table is human.
    - The delivery bundle carries columns, rows and corner, and never cell_keys.
    - Only the answer key may change on a published table (cell_keys), so teachers can fix keys after publish without reopening the grid.
  validation_commands:
    - cd design-tool && bun test test/scoring-auto.test.ts
    - cd client/SecureTestCore && swift test --filter RendererTableTests
verified:
  - by: openwiki/0.9.0
    at: 2026-12-28T08:03:23.201Z
sources:
  - id: openwiki-source-4c14fd6209229dc9b38dd51a
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  - id: openwiki-source-20f68e802498e1ee08b29372
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/BridgeChecks.swift
  - id: openwiki-source-93aa2b5ae1cbca1eff460604
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/RendererSpeechToTextTests.swift
  - id: openwiki-source-64643926b4ca8ff43ed79702
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/review-queue/route.ts
  - id: openwiki-source-416f609e910ff3cb9873a10d
    resource: repo://design-tool/app/dashboard/%5Bid%5D/readiness.ts
  - id: openwiki-source-b87581cb45e9f9521823b9ba
    resource: repo://design-tool/app/dashboard/%5Bid%5D/TableEditor.tsx
  - id: openwiki-source-a66e140714d7bb300233728b
    resource: repo://design-tool/lib/api/buildDeliveryBundle.ts
  - id: openwiki-source-6ce77eeafff3d3f3315e3351
    resource: repo://design-tool/lib/api/deliveryItem.ts
  - id: openwiki-source-3dea985e7887e0a6df4f57f8
    resource: repo://design-tool/lib/api/itemIntegrity.ts
  - id: openwiki-source-b6b6142610786a17278802a1
    resource: repo://design-tool/lib/api/items.ts
  - id: openwiki-source-af99a3708adfe5c197ca26d9
    resource: repo://design-tool/lib/api/requireDraft.ts
  - id: openwiki-source-782516b8b8c33335ad1107d7
    resource: repo://design-tool/lib/api/reviewActions.ts
  - id: openwiki-source-50f162b6a27b8e5830b1b146
    resource: repo://design-tool/lib/items/clientSupport.ts
  - id: openwiki-source-8d9451ce8fde1239349f08ad
    resource: repo://design-tool/lib/scoring/auto.ts
  - id: openwiki-source-73baefd7ed3961a882e3db29
    resource: repo://design-tool/lib/scoring/maxPoints.ts
  - id: openwiki-source-37930d59279e9931b53f1326
    resource: repo://design-tool/test/answer-key-only-patch.test.ts
  - id: openwiki-source-5c15300450090183b84c647e
    resource: repo://design-tool/test/item-readiness.test.ts
  - id: openwiki-source-b7fac0d88b979078ce9258ad
    resource: repo://design-tool/test/items-api.test.ts
  - id: openwiki-source-5d11a8499f9d322b2e31ab8c
    resource: repo://design-tool/test/scoring-auto.test.ts
  - id: openwiki-source-ae7aff0c3fe240db06c412ff
    resource: repo://packages/schema/src/responses.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-28T08:03:23.201Z" }
---

# Table items

A table item is a grid the student fills in. The teacher sets column headings and row labels, and every body cell becomes a text box. Optionally the teacher gives an expected text for some cells (`cell_keys`), and each keyed cell is worth one point. The type was built in E3 slices (design rationale in `docs/e3-table-item-design.md`; the slice labels below follow the source comments). Because a table's grid, key and response all cross the server, the shared schema and the Swift client, read [wire formats](../architecture/wire-formats.md) before changing its shape.

## Shape and limits

The item's config holds `columns` (one to eight, each with a non-empty label), `rows` (one to thirty, where a row label may be blank so a table of empty trials is valid), an optional `corner` heading, and optional `cell_keys` (row id → column id → expected text, at most 500 characters per key). The shared Zod shape is `TableItem` in `packages/schema/src/items.ts`; the design-tool write-side shapes are `TableColumnShape` and `TableRowShape` in `design-tool/lib/api/items.ts`.

- **Write boundary.** `validateTable` in `lib/api/items.ts` refuses duplicate column or row ids and any keyed cell that names a missing row or column. It is one of the `superRefine` checks on `CreateItemBody`, and `UpdateItemBody` is the same schema, so the rule holds on create and on every PATCH. `compactCellKeys` drops rows with no keys, so "no key" is an absent field rather than an empty object.
- **Direct DB rows.** `lib/api/itemIntegrity.ts` throws `IncompleteItemError` for a table row with no column or no row. A database write skips the API, so the bundle schemas would otherwise reject it anonymously.

## Scoring

Scoring is decided in three places that must agree:

```mermaid
flowchart TD
  A[Table item] --> B{config.scoring_method set?}
  B -->|yes| C[Use that method]
  B -->|no| D{cell_keys present?}
  D -->|yes| E["auto: one point per keyed cell"]
  D -->|no| F["human: teacher scores the grid"]
```

Caption: how `effectiveScoringMethod` resolves a table's method when the teacher has not chosen one.

- **Method.** `effectiveScoringMethod` in `lib/api/items.ts` makes an explicit choice win. Otherwise a table with `cell_keys` is `auto`, and a keyless table is `human` (the E3-F1 rule, tested in `items-api.test.ts`).
- **Auto.** `scoreResponse` in `lib/scoring/auto.ts` gives one point per keyed cell. Each cell is compared by `tableCellMatches`, which delegates to `shortTextMatches`, so `1.50` matches a key of `1.5`. A cell the student left empty scores zero. A table with no keys returns `null` and is skipped.
- **Denominator.** `tableMaxPoints` in `lib/scoring/auto.ts` is the keyed-cell count when any key exists, and otherwise `columns × rows` (0 for a missing config). Score paths do not call it directly: `naturalMaxPoints` and `itemMaxPoints` in `lib/scoring/maxPoints.ts` reach it, `entryMaxPoints` adds the rubric case, and `results.ts`, `checkManualScore` in `reviewActions.ts` and the review-queue route read those. One column therefore carries one maximum for every student.
- **Hand scoring.** A keyless or explicitly human table reaches the review queue with its grid and keys. The manual score route uses the same denominator through `checkManualScore` in `lib/api/reviewActions.ts`; the scoring rules are in [scoring and results](../design-tool/scoring-and-results.md).

## Publish lock and answer keys

Tables are student-facing, so editing a published table is refused by `requireDraft`, with one exception. `isAnswerKeyOnlyPatch` in `lib/api/requireDraft.ts` admits a change that touches only `cell_keys`. Changing columns, rows or the corner still needs a draft. The rule is tested in `answer-key-only-patch.test.ts` under "isAnswerKeyOnlyPatch: table (E3)".

## Delivery and the student response

- **Bundle.** `buildDeliveryBundle` hands each item to `deliveredItem` in `lib/api/deliveryItem.ts`, whose table case maps to `type`, `id`, `stem`, `columns`, `rows` and `corner`. It never ships `cell_keys`. The delivery test "E3: a table ships its grid — columns, rows, corner — and nothing else" in `delivery-api.test.ts` checks this.
- **Response.** The student's answer is `cells`: row id → column id → text. `packages/schema/src/responses.ts` requires at least one cell. The write route stores the cells as sent, because cells are addressed by authoring ids (`attempt-ingest-api.test.ts`, "PUT a table response (E3)").
- **Client version.** `MIN_CLIENT_VERSION_FOR_TYPE` in `lib/items/clientSupport.ts` has no table entry, so a table never causes a bundle to be refused for client version. Only fill-in-the-blank (1.6.0) and graph (2.0.0) are version-gated for their types (the fill-in-the-blank gate is in [fill-in-the-blank items](fill-in-the-blank.md#client-compatibility)).
- **Client rendering.** `DeliveryItem.swift` decodes `TableItem` (columns, rows, corner). `ItemResponse.swift` encodes `.table(cells:)`. `tableField` in `AssessmentPage.swift` draws the grid as text inputs. Spell-check follows the spell-check accommodation, and autocomplete is off. Each change posts the whole response (every cell that holds text, and nothing when every cell is blank), and cell text is covered by the text autosave described in the [client overview](../client/overview.md). Speech support does not include tables in v1 (`RendererSpeechToTextTests`). Each cell is limited to `BridgeLimits.cellMaxLength` (500) by `BridgeChecks.swift`.

## Authoring

- `TableEditor.tsx` edits the grid. Column headings and row labels are lists, and the key grid sits below them. A blank key means "accept anything" and is never counted. The editor generates ids and does not show them to teachers. Labels accept KaTeX and bold or italic markers.
- `design-tool/app/dashboard/[id]/readiness.ts` (`questionGaps`) requires at least one column and one row before publish. Keys are optional (`item-readiness.test.ts`, "questionGaps: table (E3)").
- Export and import keep `cell_keys` in the teacher bundle (`import-api.test.ts`, "import: table items (E3)"). The items CSV import refuses tables, and PDF import can propose them as table candidates (`pdf-extract.test.ts`, "table candidates (E3 slice 4)"). The teacher preview draws a grid of blank cells and never the key (`preview-render.test.ts`).

## Change recipe

1. Change the shape in `packages/schema/src/items.ts` and `responses.ts`, then run `cd packages/schema && bun run build` so the design tool sees the new `dist`.
2. Update the write boundary in `design-tool/lib/api/items.ts` (`TableColumnShape`, `TableRowShape`, `validateTable`, `compactCellKeys`, and the config builder).
3. Update the table case in `lib/api/deliveryItem.ts`, `scoring/auto.ts`, `TableEditor.tsx`, and the Swift `TableItem`, `ItemResponse` and `tableField` together.
4. If a bundle's shape changes, regenerate the Swift fixture with `design-tool/scripts/generate-delivery-fixture.ts` before running the Swift decode tests (see [testing](../testing/testing-and-validation.md)).

Scope boundaries: do not put `cell_keys` in the delivery bundle, and do not add speech support for tables without updating the v1 exclusion test. A wire-shape change escalates to the [wire formats](../architecture/wire-formats.md) page and needs the Swift decoder tests.

## Focused checks

- Server: `cd design-tool && bun test test/scoring-auto.test.ts` (suites "scoreResponse: table (E3)" and "tableMaxPoints (E3)"), `test/items-api.test.ts` ("items: table (E3)"), and `test/answer-key-only-patch.test.ts`.
- Client: `cd client/SecureTestCore && swift test --filter RendererTableTests` and `--filter ItemResponseTableTests`.
- Each suite is independent, so run only the ones that match the layer you changed.
nged.
