---
type: Component Overview
title: Graphing overview (packages/graphing)
description: Overview of the private @secure-test/graphing package - its four export surfaces (engine, server, UI, MathLive), how the calculator, stimulus graphs and graph-answer items relate to the design tool and the macOS client, and the client-version gate that serves them.
tags: [graphing, calculator, package, module-boundaries, client-version]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-83432bb99e97efe8c20f1129
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/GeneratedGraphing.swift
  - id: openwiki-source-3158f27726ddb6ef794da512
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/delivery/route.ts
  - id: openwiki-source-64643926b4ca8ff43ed79702
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/review-queue/route.ts
  - id: openwiki-source-643285acf4b749f63b81b6e7
    resource: repo://design-tool/app/dashboard/%5Bid%5D/GraphItemEditor.tsx
  - id: openwiki-source-edfe8a6667e32056047b2d01
    resource: repo://design-tool/app/dashboard/%5Bid%5D/GraphStimulusEditor.tsx
  - id: openwiki-source-6ce77eeafff3d3f3315e3351
    resource: repo://design-tool/lib/api/deliveryItem.ts
  - id: openwiki-source-906e92e31c56d04ba906bff5
    resource: repo://design-tool/lib/api/studentAttempt.ts
  - id: openwiki-source-6ef300aacd2b5b181e0d665b
    resource: repo://design-tool/lib/feedback/buildFeedback.ts
  - id: openwiki-source-50f162b6a27b8e5830b1b146
    resource: repo://design-tool/lib/items/clientSupport.ts
  - id: openwiki-source-8d9451ce8fde1239349f08ad
    resource: repo://design-tool/lib/scoring/auto.ts
  - id: openwiki-source-653bf14b78474b7476bcac94
    resource: repo://packages/graphing/package.json
  - id: openwiki-source-1ad660de3340f3494a01416b
    resource: repo://packages/graphing/scripts/build-page.ts
  - id: openwiki-source-c09173cfbc0e1f677bc14575
    resource: repo://packages/graphing/src/engine/graphAnswer.ts
  - id: openwiki-source-954ff25e1fe4b0f35a57d815
    resource: repo://packages/graphing/src/engine/index.ts
  - id: openwiki-source-d028df8c098ad5efdd562405
    resource: repo://packages/graphing/src/engine/svg.ts
  - id: openwiki-source-bc0306790ccfd8e7eedccdec
    resource: repo://packages/graphing/src/index.ts
  - id: openwiki-source-2a1b2941efd50aa4917a7453
    resource: repo://packages/graphing/src/mathlive.ts
  - id: openwiki-source-10ea388a336655660bcf1dc8
    resource: repo://packages/graphing/src/page.ts
  - id: openwiki-source-fc1dc04487368f5ea89ccd37
    resource: repo://packages/graphing/src/server.ts
  - id: openwiki-source-f5e259de06b55dd4a3243b07
    resource: repo://packages/graphing/src/ui/calculator.ts
  - id: openwiki-source-51d4829908ba80380c4aa8ce
    resource: repo://packages/graphing/src/ui/graph.ts
  - id: openwiki-source-2cdb2d07f9745c5de76d6be7
    resource: repo://packages/graphing/src/ui/graphAnswer.ts
  - id: openwiki-source-0a573a5932a3c5a0c0c626b1
    resource: repo://packages/graphing/src/ui/help.ts
  - id: openwiki-source-c645821a185ba0bc731a3af6
    resource: repo://packages/graphing/src/ui/index.ts
  - id: openwiki-source-c6c101b090d1cd0e94c03e65
    resource: repo://packages/graphing/src/ui/viewport.ts
  - id: openwiki-source-22353f5acb6fe15460714ab8
    resource: repo://packages/schema/src/graph.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# Graphing overview (packages/graphing)

`packages/graphing` (`@secure-test/graphing`, MIT, private workspace package) is the one codebase behind three student-facing features: the test calculator, stimulus graphs, and graph-answer items. The product decision is recorded in `docs/graphing-calculator-design.md`: a Desmos embedding needed a paid contract, so the team built its own engine with its own look and no copied Desmos code or name. The design doc's `D-n` decision tags are cited in code comments and tests.

| Feature | What the student sees | Where it is configured | Canonical page |
| --- | --- | --- | --- |
| Test calculator | A Calculator button opening a movable panel: four-function, scientific or graphing mode | `assessments.calculator_mode` / `calculator_preset` | [calculator](calculator.md) |
| Stimulus graph | A teacher-authored graph shown with the question, with alt text | `items.config.graph` | [graph items](graph-items.md#stimulus-graphs) |
| Graph item | A board to place points, lines, segments, rays, circles and parabolas on | `config.graph_board`, `config.graph_key` | [graph items](graph-items.md) |

## Module boundaries

The package has one pure engine and three consumers that must not be mixed up. `package.json` exports four entry points:

- `./server` (`src/server.ts`): no DOM and no MathLive. The design tool imports it on the server and in the browser-free paths: API routes and item code (`lib/api/items.ts`, `lib/api/studentAttempt.ts`), scoring (`lib/scoring/auto.ts`, `lib/scoring/maxPoints.ts`), feedback and reporting (`lib/feedback/buildFeedback.ts`, `lib/reporting/answerView.ts`), the review queue route (`app/api/assessments/[id]/review-queue/route.ts`), and preview and export (`lib/preview/renderHtml.ts`, `lib/googleDocs/wholeTest.ts`). It exports the SVG renderers, the alt-text describer (`describeGraph`, `latexToText`), `analyze`, the answer engine (`canonical`, `parseSnap`, `scoreGraph`, `graphPoints`, `graphMaxPoints`, `graphAnswerLines`, `describeObject`, `GRAPH_TOOLS`) and the calculator help text (`helpSections`).
- `./ui` (`src/ui/index.ts`): the browser editors and players. `GraphItemEditor.tsx` and `GraphStimulusEditor.tsx` load it with a dynamic import. The UI modules (calculator panel, keypad, expression list, stimulus graph, answer board) are described in [calculator and graph UI modules](calculator-ui.md).
- `./mathlive` (`src/mathlive.ts`): a re-export of the `MathfieldElement` from the pinned MathLive 0.111.1 namespace. `GraphStimulusEditor.tsx` dynamically imports it; `GraphItemEditor.tsx` does not.
- `.` (`src/index.ts`): a one-line barrel over `src/engine/index.ts`.

The engine in `src/engine/` is intended to be DOM-free so the same code runs in the student page, the JSC test harness and the design tool's server. Its modules are `parser.ts` and `compile.ts` (expression parsing and closure compilation), `interval.ts` (the package's own interval arithmetic), `analyze.ts`, `sample.ts`, `implicit.ts` and `poi.ts` (curves, implicit regions and points of interest), `graphAnswer.ts` (graph-answer canonicalisation and scoring), `svg.ts` and `describe.ts`. Two boundary details matter for a safe change:

- `engine/svg.ts` imports `gridStep`, `tickLabel` and `ticks` from `ui/viewport.ts`. That module is pure (no `document` use), so the server-side SVG path depends on a UI module for its axis maths. Keep `ui/viewport.ts` free of DOM access.
- `server.ts` re-exports `helpSections` from `ui/help.ts`. That file only imports a type from `ui/presets.ts`, so it stays server-safe. A DOM import added there would break the design tool's server build.

Only the DOM modules under `src/ui/` (calculator, graph, keypad, list, stimulus, graph answer) create elements on `document`.

`src/page.ts` is a separate build entry for the student test page. Its own comment explains the split: it exposes `mountGraphing`, `MathfieldElement`, `presetFor`, `isMode`, `mountStimulus` and `mountGraphAnswer` through a global, and `scripts/build-page.ts` bundles it (Bun, IIFE format, minified, MathLive included) and wraps the result into one plain-JS function, `__secureTestGraphing()`, preceded by the licence notices. The Swift file exposes that text as the static `AssessmentPage.graphingScript`. The build rewrites every `</` token (by token kind) so the text can sit inside an inline `<script>`, re-parses the result to prove the program is unchanged, and writes it as the Swift raw literal `client/SecureTestCore/Sources/SecureTestCore/GeneratedGraphing.swift`. Do not hand-edit that generated literal. The checked-in `GraphingScriptTests.swift` pins its shape. The bundle is inert until the page calls it, because MathLive's top level needs `navigator` and `HTMLElement`, which the JSC harness lacks.

## Gating: client 2.0.0

All three features are served from the client's v2.0 served renderer. `design-tool/lib/items/clientSupport.ts` encodes the floors:

- `MIN_CLIENT_VERSION_FOR_TYPE` has `graph: "2.0.0"`. A bundle that contains a graph item is refused for an older client.
- `MIN_CLIENT_VERSION_FOR_FEATURE` has `calculator` and `graph_stimulus`, both `"2.0.0"`. The delivery route passes `calculator` when the bundle has one and `graph_stimulus` when any item carries a `graph`, so a test with either is refused for an older client.
- `requiredClientUpgrade(clientVersion, types, features)` returns the newest unmet floor, or `null`. A missing or unparseable `X-SecureTest-Version` counts as too old.

Unlike passage highlighting, the calculator is part of what the test measures, so it is refused rather than silently dropped. Highlighting is the opposite case. The contrast is documented in [passage highlighting](../design-tool/passage-highlighting.md). The refusal (HTTP 409 with `client_update_required`) runs in the delivery route after the bundle is built and before the client calls `begin()`, as described in [sittings and attempts](../design-tool/sittings-and-attempts.md).

## Runtime relationships

```mermaid
flowchart LR
  Author["Teacher editors: GraphItemEditor, GraphStimulusEditor"] -->|"config"| DB[("items.config")]
  DB --> Bundle["buildDeliveryBundle: board only, no key"]
  Bundle -->|"X-SecureTest-Version gate"| Client["macOS client page: graphingScript"]
  Client -->|"graph response objects"| Attempt["studentAttempt: canonical shape check"]
  Attempt --> Score["scoring auto: graphPoints and graphMaxPoints"]
  Score --> Review["review queue: graph_lines"]
```

The key never leaves the server. `buildDeliveryBundle` emits only `board` for a graph item (`lib/api/deliveryItem.ts`), and `graph_key` is read only by scoring, feedback and review. The same rule is in [wire formats](../architecture/wire-formats.md) and [scoring and results](../design-tool/scoring-and-results.md).

On submission, `studentAttempt.ts` accepts a graph response only when it has at most `max_objects` objects and every object uses a tool the board offers and canonicalises to a real shape. Scoring then calls `graphPoints`, which calls `scoreGraph` internally, and `graphMaxPoints`. The review queue shows each object in words through `graphAnswerLines`.

## Scoring semantics

Graph answers are compared by shape, not by click position. Each point is snapped to a multiple of the board's snap, so coordinates become integers in snap units and every comparison is exact integer arithmetic. Two lines through different pairs of points on the same line canonicalise to the same key. Changing the tolerance is therefore a scoring change, not a display change.

`scoreGraph` has two modes. `all` gives full credit only when the response contains exactly the key's shapes with no extra shapes. `per_object` gives the share of key shapes present, but zero when the response has more distinct shapes than the key, so drawing everything is not a strategy. Repeated shapes count once.

## Change guidance

- Start with `src/engine/graphAnswer.ts` for answer semantics. Keep comparisons on snapped integer coordinates; a change to tolerance is a scoring change.
- Adding a graph tool means touching `GRAPH_TOOLS`, `canonical` and `describeObject` in `graphAnswer.ts`, the graph wire shapes in `packages/schema/src/graph.ts`, and the UI in `src/ui/graphAnswer.ts`. Verify with `packages/graphing/test/graphAnswer.test.ts` and the design tool's `graph-item.test.ts`.
- Keep engine modules free of DOM access and keep `engine/svg.ts`'s dependency on `ui/viewport.ts` DOM-free.
- Changing the vendored page script needs `bun run build:page` in `packages/graphing`, then the Swift `GraphingScriptTests`. Do not edit `GeneratedGraphing.swift` directly.
- Any change to a floor in `clientSupport.ts` changes what old clients receive. Check the matching `delivery-api.test.ts` cases before changing it.
- Scope boundary: `packages/graphing/playground/` and `scripts/playground.ts` are developer tools, not product runtime.

## Validation

`cd packages/graphing && bun test` covers the engine and UI-pure modules under `packages/graphing/test/` (for example `graphAnswer.test.ts`, `parser.test.ts`, `ui-pure.test.ts`). The design tool's `graph-item.test.ts`, `calculator-api.test.ts`, `delivery-api.test.ts` ("graphing calculator on the wire") and `preview-graph.test.ts` cover the server half. Expensive client checks (`swift test --filter GraphingScriptTests`) are needed only when `packages/graphing/src/page.ts`, `src/ui/`, or the generated Swift literal changes.
