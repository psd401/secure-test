---
type: Domain Concept
title: Graph items and stimulus graphs - board, key, student objects and scoring
description: The "graph it" item type (a snapped board the student places points, lines, circles and parabolas on), its shape-based auto-scoring with all and per_object modes, the stimulus graph attached to any item, and how each flows through authoring, export, delivery, scoring, review and preview.
tags: [graph-item, stimulus-graph, scoring, graphing]
openwiki:
  roles: [domain, integration]
  change_kinds: [item-type, scoring, wire-format, keyboard-input]
  source_paths: [packages/schema/src/graph.ts, packages/schema/src/items.ts, packages/graphing/src/engine/graphAnswer.ts, packages/graphing/src/ui/graphAnswer.ts, packages/graphing/src/page.ts, "design-tool/app/dashboard/[id]/GraphItemEditor.tsx", design-tool/lib/api/items.ts, design-tool/lib/api/deliveryItem.ts, design-tool/lib/api/buildDeliveryBundle.ts, design-tool/lib/api/studentAttempt.ts, design-tool/lib/api/requireDraft.ts, design-tool/lib/api/itemIntegrity.ts, design-tool/lib/scoring/auto.ts, design-tool/lib/scoring/maxPoints.ts, "design-tool/app/api/assessments/[id]/review-queue/route.ts", design-tool/lib/api/importBundle.ts, client/SecureTestCore/Sources/SecureTestCore/AssessmentPageCalculator.swift, client/SecureTestCore/Sources/SecureTestCore/ItemResponse.swift]
  symbols: [GraphBoardSchema, GraphKeySchema, GraphResponseSchema, StimulusGraphSchema, scoreGraph, canonical, parseSnap, graphIssues, graphMaxPoints, graphPoints, graphAnswerLines, mountGraphAnswer, typedEntry, moveCursor, boardKeyAction, bigStep, mountGraphAnswers, ItemResponse]
  test_paths: [design-tool/test/graph-item.test.ts, design-tool/test/calculator-api.test.ts, design-tool/test/import-api.test.ts, design-tool/test/review-queue.test.ts, design-tool/test/preview-graph.test.ts, design-tool/test/rescore-dialog.test.ts, design-tool/test/delivery-api.test.ts, packages/graphing/test/graphAnswer.test.ts, client/SecureTestCore/Tests/SecureTestCoreTests/GraphAnswerShellTests.swift, client/SecureTestCore/Tests/SecureTestCoreTests/GenericAnswerChannelTests.swift, client/SecureTestCore/Tests/SecureTestCoreTests/GraphingScriptTests.swift]
  invariants:
    - A graph item needs a board; a key is optional, and a graph item without a key is hand-scored (scoring_method human), while one with a key is auto-scored.
    - The student's objects may not exceed board.max_objects, and every tool must be one the board offers; anything else is rejected at write time.
    - A response is matched by canonical shape on snapped coordinates, so two lines through different point pairs on the same line are the same answer.
    - graph_key is an answer key, so it may change on a published test; graph_board is locked.
    - The delivery bundle carries board for a graph item and never the key.
    - A student's board never shows the typed-coordinate form; only the teacher's key board turns on the typedEntry option.
  validation_commands: ["cd packages/graphing && bun test test/graphAnswer.test.ts", "cd design-tool && $TESTDB bun test test/graph-item.test.ts"]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-2c11309b9531ccebf827f9aa
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPageCalculator.swift
  - id: openwiki-source-64643926b4ca8ff43ed79702
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/review-queue/route.ts
  - id: openwiki-source-643285acf4b749f63b81b6e7
    resource: repo://design-tool/app/dashboard/%5Bid%5D/GraphItemEditor.tsx
  - id: openwiki-source-6ce77eeafff3d3f3315e3351
    resource: repo://design-tool/lib/api/deliveryItem.ts
  - id: openwiki-source-d64abb3ed56d2789ff50f50e
    resource: repo://design-tool/lib/api/exportBundle.ts
  - id: openwiki-source-a5b89bee1e24a2df2335e30d
    resource: repo://design-tool/lib/api/importBundle.ts
  - id: openwiki-source-3dea985e7887e0a6df4f57f8
    resource: repo://design-tool/lib/api/itemIntegrity.ts
  - id: openwiki-source-b6b6142610786a17278802a1
    resource: repo://design-tool/lib/api/items.ts
  - id: openwiki-source-af99a3708adfe5c197ca26d9
    resource: repo://design-tool/lib/api/requireDraft.ts
  - id: openwiki-source-906e92e31c56d04ba906bff5
    resource: repo://design-tool/lib/api/studentAttempt.ts
  - id: openwiki-source-cfc4582cb8f0416376ccaf4b
    resource: repo://design-tool/lib/preview/renderHtml.ts
  - id: openwiki-source-6475aeae0addc705ac63219e
    resource: repo://design-tool/lib/reporting/answerView.ts
  - id: openwiki-source-8d9451ce8fde1239349f08ad
    resource: repo://design-tool/lib/scoring/auto.ts
  - id: openwiki-source-73baefd7ed3961a882e3db29
    resource: repo://design-tool/lib/scoring/maxPoints.ts
  - id: openwiki-source-c09173cfbc0e1f677bc14575
    resource: repo://packages/graphing/src/engine/graphAnswer.ts
  - id: openwiki-source-2cdb2d07f9745c5de76d6be7
    resource: repo://packages/graphing/src/ui/graphAnswer.ts
  - id: openwiki-source-5ae56aca726867530f882ed3
    resource: repo://packages/schema/src/items.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# Graph items and stimulus graphs

Two shapes of graph reach a student. A **graph item** is a question whose answer is a set of objects placed on a board. A **stimulus graph** is a teacher-authored picture attached to any item as context. The wire shapes are defined in `packages/schema/src/graph.ts` and `packages/schema/src/items.ts`, and the shape engine and scorer are in `packages/graphing`. The package and its client gate are in [graphing overview](overview.md).

## Graph item

A graph item's config holds `graph_board` (required) and optionally `graph_key`. The wire schemas are `GraphBoardSchema` (`x`, `y`, `grid`, `snap`, `tools`, `max_objects`, and optional `fixed` objects that are shown but never scored), `GraphKeySchema` (`objects` plus `scoring`) and `GraphResponseSchema` (`objects`, at most ten). `GraphItemSchema` in `items.ts` adds the `board` and optional `key` to the common item fields. The item editor, `design-tool/app/dashboard/[id]/GraphItemEditor.tsx`, edits the grid, the tools, `max_objects` and the key on the same board the student will use.

- **Snap.** Every point is a whole multiple of the board's snap, parsed by `parseSnap` (`"1"`, `"1/2"`, `"0.5"`). Coordinates become integers in snap units, so comparisons are exact. The schema also caps the snap so that every key product stays a safe integer.
- **Canonical shape.** `canonical(object, board)` turns a placed object into a key string, for example `Q x,y,num/den` for a parabola, or `L A,B,C` for a line. Two different click sequences that give the same line produce the same key. An object that is off the grid, out of bounds, degenerate (the same point twice) or a flat parabola yields an `invalid` reason instead.
- **Scoring modes.** `scoreGraph` in `packages/graphing/src/engine/graphAnswer.ts` implements both modes:
  - `all`: full credit only when every key shape is present and the response has no extra shape.
  - `per_object`: the share of key shapes present. The score is zero when the response has more distinct shapes than the key, so drawing everything earns nothing. Repeats count once, and an object whose tool the board does not offer does not count.
- **Points.** `graphMaxPoints` is 1 for `all`, and otherwise one point per distinct key shape (at least 1). `graphPoints` rounds the fraction times that maximum to whole points.
- **Scoring method.** `effectiveScoringMethod` in `design-tool/lib/api/items.ts` makes a graph item `auto` when it has a key and `human` otherwise, unless the teacher stored an explicit method. The explicit choices allowed for `graph` are `auto` and `human`. `design-tool/lib/scoring/auto.ts` calls `graphPoints` and `graphMaxPoints`, and `design-tool/lib/scoring/maxPoints.ts` uses `graphMaxPoints` for the item's maximum. A keyless graph is worth 1 point and has no per-shape parts.

### Flow

```mermaid
sequenceDiagram
  participant T as Teacher (item editor)
  participant A as items API
  participant D as delivery item builder
  participant C as client page
  participant R as studentAttempt / auto score
  T->>A: board + optional key (graphIssues checks both)
  A->>D: deliveryItem emits board only
  D->>C: graph item (no key)
  C->>R: GraphResponse objects
  R->>R: max_objects, tools, canonical check
  R->>R: scoreGraph(board, key, response)
```

### Write-time checks

`graphIssues(board, key)` in `design-tool/lib/api/items.ts` is the shared check. It runs as a `superRefine` on `CreateItemBody`, so create and PATCH share it, and the bundle importer (`design-tool/lib/api/importBundle.ts`, "F19") calls it directly. It reports every key or fixed object that is not a shape on this board, every key object whose tool the board does not offer (fixed objects are checked for shape only, not tool), and a key with more objects than `max_objects`. On import, a failure is reported as `schema_invalid:items.N.key...` with the question number. `itemIntegrity.ts` also refuses a stored graph item that has no `graph_board`. The `GraphBoardSchema` refinements reject a board whose minimum is not below its maximum, a board with more than 100 grid lines across, a repeated tool, and a snap too fine for the board.

`studentAttempt.ts` rejects a graph response that is over `max_objects`, uses a tool the board does not offer, or contains an object that is not a valid shape. A response that fails these checks is refused at write time, because the page only posts complete, snapped objects and anything else is treated as a forged or stale write.

### Authoring, keys and locking

- The editor's key board is mounted with `typedEntry: true`, so a teacher can type an exact key point. The editor reads each key object back in words (for example "y = 2x + 1") and flags key objects that no longer fit after a grid, snap, tool or `max_objects` change.
- Changing the grid or tools is locked once the test is published, but the key stays editable. `isAnswerKeyOnlyPatch` in `design-tool/lib/api/requireDraft.ts` strips `graph_key` the same way it strips other answer keys, so a key change passes the published-test lock while a change to `graph_board` does not.
- Auto-scoring picks up a key on its next run for responses that are still unscored. The rescore dialog counts a graph key edit as an answer-key change (`rescore-dialog.test.ts`).

### Delivery, export and review

- `design-tool/lib/api/deliveryItem.ts` builds the graph item for the student bundle from `graph_board` only. `graph_key` is never read there (ADR 0016).
- The teacher export (`design-tool/lib/api/exportBundle.ts`) writes `board`, and `key` only when one exists. The importer stores what it reads.
- `graphAnswerLines` in `packages/graphing` turns a response into lines a teacher reads, marking each line right or wrong against the key when there is one. Consumers are the review-queue route (`design-tool/app/api/assessments/[id]/review-queue/route.ts`, `graph_lines`, pinned by `review-queue.test.ts` "graph answers in the queue"), the reporting answer view (`design-tool/lib/reporting/answerView.ts`) and the Google Docs whole-test export.

## Student answer on the client

The student's board is `mountGraphAnswer` in `packages/graphing/src/ui/graphAnswer.ts`. `packages/graphing/src/page.ts` exposes it on the page's `__gcOut` surface, next to the calculator and stimulus mounts. On the macOS client, `graphField` in `client/SecureTestCore/Sources/SecureTestCore/AssessmentPageCalculator.swift` reserves a holder for each graph item, and `mountGraphAnswers` draws the boards once the graphing script has loaded. A saved answer comes back as `initial`, so a resumed attempt reopens with its objects in place.

The same board serves three purposes: the student's answer, the teacher's key drawing and a read-only review against the key (the `key` and `readOnly` options). A student places objects three ways that produce identical objects: a click snaps to the grid, arrow keys move a cursor one snap step and Enter places it, and typed coordinates are offered only on the teacher's key board (fractions accepted). Every object is listed in words with a Remove button, and each change is announced to screen readers.

Each change posts `{type: 'graph', objects}` through the generic answer channel. Clearing the last object withdraws the saved answer instead of posting an empty list, because the server would store an empty answer and count the question as answered. `GraphAnswerShellTests` pins this on the page glue's source, since the board cannot run in JavaScriptCore.

The generic channel is what lets a graph item ship without a new client shell. `ItemResponse.generic(type:fields:)` in `ItemResponse.swift` carries any response type the Swift model does not name, and `BridgeChecks` checks such a response against the generic caps (depth 8, 256 KB) rather than a per-type check. `GraphAnswerShellTests` also confirms that ten two-point objects, the largest answer `GraphResponseSchema` accepts, fit inside those caps. The client floor for graph items is 2.0.0 ([graphing overview](overview.md#gating-client-200)).

Validation: the engine's `packages/graphing/test/graphAnswer.test.ts` covers the shapes, and `cd client/SecureTestCore && swift test --filter GraphAnswerShellTests` covers the decode, caps and page-glue rules. The generic channel itself is tested by `GenericAnswerChannelTests`. Changing the generated graphing literal needs `GraphingScriptTests` as well (see [graphing overview](overview.md)).

## Stimulus graphs

`StimulusGraphSchema` attaches an optional `graph` to any item. It holds one to twenty rows of LaTeX (each with an optional colour and hidden flag), a `view` window and required `alt` text, and it is a content field rather than a key. The schema refuses a view whose `xmin` is not below `xmax`, or whose `ymin` is not below `ymax` (`calculator-api.test.ts`, "stimulus graphs"). Because it is content, it reaches the student in the delivery bundle, and `delivery-api.test.ts` ("a stimulus graph rides to 2.0 and refuses an older client") pins that. The design tool renders the picture with `renderGraphSvg` in the no-script preview and print path (`design-tool/lib/preview/renderHtml.ts`, tested by `preview-graph.test.ts`). On the client, the stimulus is drawn into a holder under the stem, and its `graph_stimulus` floor is 2.0.0 ([graphing overview](overview.md#gating-client-200)). Stimulus text and passages are a separate concept, described in [stimulus and item sets](../design-tool/stimulus-and-item-sets.md).

## Change guidance

- Any change to canonical shapes or tolerance changes scores for existing responses. Check `packages/graphing/test/graphAnswer.test.ts` and the scoring cases in `design-tool/test/graph-item.test.ts` before changing them.
- Adding a tool touches `GRAPH_TOOLS`, `canonical`, `describeObject`, the schema shapes, the editor's tool list and the client UI. Also update the `importBundle` tests in `import-api.test.ts` ("import: graph items (D-9)").
- Keep the key out of anything student-facing. `deliveryItem.ts` reads only `graph_board`; a regression would show in `delivery-api.test.ts` ("graphing calculator on the wire").
- Scope: the graphing engine's `analyze`, `poi`, and `implicit` modules serve the calculator and stimulus rendering, not graph-item scoring. Do not expect a graph-item change to need them.

Validation: start with `cd packages/graphing && bun test test/graphAnswer.test.ts`. Use `cd design-tool && $TESTDB bun test test/graph-item.test.ts` for the server half. Run `import-api.test.ts` and `review-queue.test.ts` only when the import or queue shape changes.
