---
type: Component Reference
title: Calculator and graph UI modules (packages/graphing/src/ui)
description: How the browser-side graphing UI is assembled - the calculator panel composed in mountGraphing, the expression list, keypad, sliders, shortcut and escape rules, the exponent hint, pure viewport and state modules, sound tones, the read-only stimulus graph, and the answer board, plus the boundary with the DOM-free server and engine SVG surfaces - with the tests that cover each module.
tags: [graphing, calculator, ui, keypad, accessibility]
openwiki:
  roles: [architecture, delivery]
  change_kinds: [ui-component, keypad, expression-list, shortcuts, client-page]
  source_paths: [packages/graphing/src/server.ts, packages/graphing/src/engine/implicit.ts, packages/graphing/src/engine/svg.ts, packages/graphing/src/ui/index.ts, packages/graphing/src/ui/calculator.ts, packages/graphing/src/ui/list.ts, packages/graphing/src/ui/keypad.ts, packages/graphing/src/ui/state.ts, packages/graphing/src/ui/shortcuts.ts, packages/graphing/src/ui/help.ts, packages/graphing/src/ui/viewport.ts, packages/graphing/src/ui/graph.ts, packages/graphing/src/ui/audio.ts, packages/graphing/src/ui/stimulus.ts, packages/graphing/src/ui/implicit.ts, packages/graphing/src/ui/presets.ts, packages/graphing/src/page.ts, client/SecureTestCore/Sources/SecureTestCore/AssessmentPageCalculator.swift]
  symbols: [mountGraphing, CalculatorOptions, CalculatorHandle, ExpressionList, Keypad, MAIN_PAGE, fourPage, press, INLINE_SHORTCUTS, withoutEscape, helpSections, structureOf, caretStructure, makeViewport, zoomAt, gridStep, GraphView, Tones, mountStimulus, traceFor]
  test_paths: [packages/graphing/test/implicit.test.ts, packages/graphing/test/stimulus.test.ts, packages/graphing/test/ui-pure.test.ts, packages/graphing/test/help.test.ts, packages/graphing/test/modes.test.ts, packages/graphing/test/summary.test.ts, packages/graphing/test/graphAnswer.test.ts, design-tool/test/calculator-help-page.test.ts]
  invariants:
    - The UI modules never fetch from the network; MathLive fonts and sounds are disabled in configureMathLive, and sounds are never constructed.
    - Web Audio is not touched at load; the AudioContext is created on the first sound a student requests and a failure leaves the graph silent.
    - Escape reaches the calculator panel because every MathLive Escape binding is removed by withoutEscape.
    - Pure modules (state, viewport, help, presets) have no DOM dependency and are tested without a browser.
  validation_commands: ["cd packages/graphing && bun test test/ui-pure.test.ts", "cd packages/graphing && bun run typecheck"]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-28T08:03:23.201Z
sources:
  - id: openwiki-source-2c11309b9531ccebf827f9aa
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPageCalculator.swift
  - id: openwiki-source-643285acf4b749f63b81b6e7
    resource: repo://design-tool/app/dashboard/%5Bid%5D/GraphItemEditor.tsx
  - id: openwiki-source-edfe8a6667e32056047b2d01
    resource: repo://design-tool/app/dashboard/%5Bid%5D/GraphStimulusEditor.tsx
  - id: openwiki-source-cfc4582cb8f0416376ccaf4b
    resource: repo://design-tool/lib/preview/renderHtml.ts
  - id: openwiki-source-653bf14b78474b7476bcac94
    resource: repo://packages/graphing/package.json
  - id: openwiki-source-1ad660de3340f3494a01416b
    resource: repo://packages/graphing/scripts/build-page.ts
  - id: openwiki-source-d5f1bd916c8384fdd604844c
    resource: repo://packages/graphing/src/engine/implicit.ts
  - id: openwiki-source-d028df8c098ad5efdd562405
    resource: repo://packages/graphing/src/engine/svg.ts
  - id: openwiki-source-10ea388a336655660bcf1dc8
    resource: repo://packages/graphing/src/page.ts
  - id: openwiki-source-fc1dc04487368f5ea89ccd37
    resource: repo://packages/graphing/src/server.ts
  - id: openwiki-source-40a04ec1169bce463397332d
    resource: repo://packages/graphing/src/ui/audio.ts
  - id: openwiki-source-f5e259de06b55dd4a3243b07
    resource: repo://packages/graphing/src/ui/calculator.ts
  - id: openwiki-source-51d4829908ba80380c4aa8ce
    resource: repo://packages/graphing/src/ui/graph.ts
  - id: openwiki-source-2cdb2d07f9745c5de76d6be7
    resource: repo://packages/graphing/src/ui/graphAnswer.ts
  - id: openwiki-source-0a573a5932a3c5a0c0c626b1
    resource: repo://packages/graphing/src/ui/help.ts
  - id: openwiki-source-b8d9caef8a211e2a97b5740c
    resource: repo://packages/graphing/src/ui/implicit.ts
  - id: openwiki-source-c645821a185ba0bc731a3af6
    resource: repo://packages/graphing/src/ui/index.ts
  - id: openwiki-source-7140ea46fe92c94c1c971eb4
    resource: repo://packages/graphing/src/ui/keypad.ts
  - id: openwiki-source-9d532fcaec3669c4fc358c5a
    resource: repo://packages/graphing/src/ui/list.ts
  - id: openwiki-source-5525a202c1e81b060dec7ef5
    resource: repo://packages/graphing/src/ui/presets.ts
  - id: openwiki-source-b7da52cb770922968ac9e15c
    resource: repo://packages/graphing/src/ui/shortcuts.ts
  - id: openwiki-source-a0357cb61e93d4caa33a1c10
    resource: repo://packages/graphing/src/ui/state.ts
  - id: openwiki-source-95101a744a6db5b77205cb23
    resource: repo://packages/graphing/src/ui/stimulus.ts
  - id: openwiki-source-c6c101b090d1cd0e94c03e65
    resource: repo://packages/graphing/src/ui/viewport.ts
  - id: openwiki-source-24581db706f11597649e8604
    resource: repo://packages/graphing/test/graphAnswer.test.ts
  - id: openwiki-source-9d25d90d649f0f9e2c11ccd0
    resource: repo://packages/graphing/test/help.test.ts
  - id: openwiki-source-d4e3c7b42d988566d3ff1c8d
    resource: repo://packages/graphing/test/implicit.test.ts
  - id: openwiki-source-6de5591c5d79a5b3679a0912
    resource: repo://packages/graphing/test/stimulus.test.ts
  - id: openwiki-source-fec3d39a0f20121f31ee1ab6
    resource: repo://packages/graphing/test/ui-pure.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-28T08:03:23.201Z" }
---

# Calculator and graph UI modules

The browser half of `@secure-test/graphing` lives in `packages/graphing/src/ui/`. One codebase serves three places: the test calculator panel ([calculator](calculator.md)), read-only stimulus graphs and graph answer boards ([graph items](graph-items.md)), and the macOS client page, which receives the built script through `src/page.ts` ([graphing overview](overview.md)). This page explains how the UI modules fit together so a change can start at the right file.

## Composition

`src/page.ts` is the client entry. It exposes `mountGraphing`, `MathfieldElement`, `presetFor`, `isMode`, `mountStimulus` and `mountGraphAnswer` to the page script, and `scripts/build-page.ts` wraps that into `graphingScript`. The design tool's editors load the same modules through the `./ui` package export (`src/ui/index.ts`), which re-exports the calculator, `GraphView`, state, viewport, stimulus and answer-board functions.

The package exposes three entry points, and the UI sits only on the browser side of them:

- `./ui` (`src/ui/index.ts`) needs a DOM and MathLive. The design tool's editors load it with a dynamic import.
- `./server` (`src/server.ts`) is the DOM-free surface the design tool's server code uses: `renderGraphSvg` and `renderBoardSvg` from the engine, `describeGraph`, `analyze`, the answer-board scoring functions, and `helpSections` from `ui/help.ts`. It never loads MathLive.
- `src/page.ts` is the client bundle entry described under [Client integration](#client-integration).

The boundary is not one-way. `engine/svg.ts` imports `gridStep`, `tickLabel` and `ticks` from `ui/viewport.ts`, so the pure viewport arithmetic is shared by the server-side SVG and the browser canvas. Keep `ui/viewport.ts` free of DOM access, because the server build depends on it.

`mountGraphing(container, opts)` in `calculator.ts` builds the panel and owns the state:

```mermaid
flowchart TD
  M["mountGraphing in calculator.ts"] --> L["left column: toolbar and ExpressionList"]
  M --> R["right column: GraphView"]
  M --> B["bottom: Keypad"]
  L --> S["CalcState: rows, degrees, viewport"]
  S --> P["pure updates in state.ts and viewport.ts"]
  S --> A["analyze from the engine"]
  A --> L
  A --> R
```

- The panel's options (`CalculatorOptions`) choose the mode (`graphing`, `scientific`, `four_function`) and preset through `presetFor` in `presets.ts`. The preset's disabled function groups are removed from the keypad and the engine.
- `CalculatorHandle` is the only surface the page uses: `focus`, `save`, `load`, `closeHelp` and `destroy`. `save` returns a `SavedGraph` (rows, angle mode and view bounds); `load` restores one.
- `installStyles` adds the calculator stylesheet once per document, and `configureMathLive` turns off MathLive's fonts and sounds. The comment in that function ties this to the page's Content Security Policy (`default-src 'none'`), which is why the calculator never loads a resource.

## Client integration

The macOS client does not import the package. `AssessmentPageCalculator.swift` is the page-side glue for the vendored script in `GeneratedGraphing.swift`, which is built from `src/page.ts`. The script defines nothing until `__secureTestGraphing()` is called, and the page calls it on first use: when the student first opens a calculator named by the bundle, or when a question first needs a graph.

- `mountCalculator` calls `mountGraphing` with the page's `MathfieldElement`, the bundle's mode (falling back to `graphing` when `isMode` rejects it), the preset, a degrees value (the bundle's setting, else the preset default from `presetFor`), and an `onHelp` callback that relabels the panel's close button to "Close help" while help is open. If the mount throws, the page shows "The calculator could not start. Ask your teacher." in place of the panel body.
- The panel's × button calls the handle's `closeHelp()` first and closes the panel only when help was not open. The panel's own Escape handler closes the panel, which depends on `withoutEscape` so that MathLive does not take the key first.
- `mountStimulusGraphs` mounts each read-only stimulus with `mountStimulus`, and the graph answer board is mounted with `mountGraphAnswer`. The board's `onChange` posts the objects as the student's graph answer, or withdraws the saved answer when the board is empty, so an empty board is never stored as answered.

## Expression list and keypad

- `ExpressionList` (`list.ts`) renders one row per expression: a colour swatch that doubles as the show/hide toggle, a MathLive field, and the analysis text beneath it (a value, a slider, or an error with "add slider" buttons). Its callbacks (`ListCallbacks`) report edits, inserts, removals, focus moves and slider changes back to `mountGraphing`. Keyboard rules are fixed in the module header: Enter adds a row below, Backspace in an empty row removes it, and the arrow keys at a field's edge move between rows.
- `Keypad` (`keypad.ts`) types into whichever math field last had focus. Its pages are `MAIN_PAGE` (numbers and operators), `ALPHA_PAGE` (letters in alphabetical order, the state-test layout), `FUNCTION_PAGE`, `SCIENTIFIC_PAGE`, and `fourPage(sqrtKey)` for four-function mode. `fourPage` takes a flag that places a square-root key or a fraction key in the same slot, which is how the state preset differs.
- `press(field, key, onEnter)` is the single dispatch point. A key is one of: a command (`executeCommand` for undo, redo, delete, moves and clear), typed characters (`typedText`, which honours MathLive's smart fences), or LaTeX to insert (`insert`, with a `#0` selection placeholder).
- Visibility follows the mode. In `graphing` mode the keypad starts collapsed behind its toggle; scientific and four-function modes show it. Only `graphing` builds a `GraphView`, so the graph and its toggle are absent in the other modes, and the angle buttons are hidden in four-function mode and in read-only panels.

## Shortcuts, escape and the exponent hint

- `shortcuts.ts` holds `INLINE_SHORTCUTS`, the words MathLive turns into symbols as they are typed. The table is deliberately short: only names the calculator's parser reads (`sqrt`, `ln`, `log` as base 10, `>=`, `<=`), so an ordinary product such as `c·h` does not turn into `\cosh`.
- `withoutEscape(bindings)` removes every MathLive binding whose key is Escape. Without this, MathLive's LaTeX mode would take the key before the panel's own Escape closes it (finding E-1 in the file comments). `ui-pure.test.ts` pins this under "withoutEscape (finding E-1)".
- `help.ts` supplies `helpSections(mode, sqrtKey)` for the in-app help and the exponent hint. `structureOf`, `caretStructure` and `structureHint` detect when the caret is inside a power, fraction or root and produce a one-line hint. `mountGraphing` shows that hint in a polite live region, so a screen reader announces it once on entry. `help.test.ts` covers "the exponent hint".

## Graph, viewport and state

- `viewport.ts` is pure: `makeViewport`, `toPx`/`fromPx`, `zoomAt`, `pan`, `resize`, `gridStep` and `ticks`. Zoom and pan are functions of a `Viewport` value, which keeps them testable without a canvas.
- `state.ts` is pure row logic: `insertRow`, `removeRow`, `updateRow`, `emptyRow`, `nextColor` (the `PALETTE`), `addSliders`, and slider helpers (`defaultRange`, `setSliderValue`, `snapSlider`). Row IDs come from `newId`. When `render` analyses a row that is a slider and the row has no range yet, it stores `defaultRange` for it; the range is kept on later edits.
- `graph.ts` holds `GraphView`, the plotting surface used by the calculator and by stimulus graphs, plus colour helpers (`curveColor`, `mix`, `luminance`) that keep curves legible on the paper colour. `modes.test.ts` covers "curve colours on the paper".
- `implicit.ts` draws implicit relations (`drawImplicit`) and chained regions. `traceFor` caches each trace in a `WeakMap` keyed by the `Analysis` object, and re-traces only when the view bounds or pixel size change, so panning redraws from the cache until the view moves. The tracing itself is in the engine: `traceImplicit` and `traceRegion` walk a quadtree with interval arithmetic and draw curves by marching squares at about 2 px leaves. The UI passes a box budget derived from the row's `Analysis.cost` (`boxBudget`), so a costly row draws less rather than taking longer. A result flagged `truncated` is drawn incomplete. The engine rules are tested in `implicit.test.ts` under "tracing equations", "tracing inequalities" and "chainSegments", including a budget case that must report truncation.

## Sound and read-only graphs

- `audio.ts` exports `Tones`, a Web Audio trace of a curve: short notes while the student traces it by keyboard, and the whole curve played left to right. It creates its `AudioContext` on the first request, falls back to `webkitAudioContext`, and goes silent (`available` becomes false) if Web Audio is missing or fails. The test is the `Tones` describe block in `summary.test.ts`.
- `engine/svg.ts` is the non-interactive counterpart of these surfaces. `renderGraphSvg` and `renderBoardSvg` build SVG strings on the server with the same `analyze` and implicit tracer, so the design tool's preview and print views need no script. `stimulus.test.ts` covers `renderGraphSvg`.
- `stimulus.ts` exports `mountStimulus`, the read-only graph shown with a question. The student can pan, zoom, reset and select a curve, but cannot edit it. The teacher's alt text becomes the accessible name, and the expression list is a legend rather than MathLive fields. No package test drives this DOM mount; `stimulus.test.ts` covers the engine-side description and SVG only.
- `graphAnswer.ts` exports `mountGraphAnswer`, the answer board for graph items, with `snapInside`, `parseCoordinate`, the keyboard helpers `moveCursor`, `bigStep` and `boardKeyAction`, and `BOARD_KEY_HELP`. The board's `typedEntry` option turns on its typed-coordinate form, which only the teacher's key editor uses. Its scoring semantics and the keyboard rules for students are described in [graph items](graph-items.md#student-answer-on-the-client) and tested in `graphAnswer.test.ts`.

## Change guidance

- Start with `mountGraphing` for panel layout and state flow, `press` for key behaviour, and `state.ts` for row rules. Keep the pure modules pure so `ui-pure.test.ts` can cover them.
- A key added to a page needs a `Key` entry with `insert`, `type` or `command`. If the key types a word, check `INLINE_SHORTCUTS` first, because a new word can change ordinary input.
- A new MathLive binding that uses Escape would be swallowed by the panel; `withoutEscape` is the filter to extend, not the panel's key handler.
- The page entry `src/page.ts` and anything under `src/ui/` feed the vendored client script. After a change there, rebuild with `cd packages/graphing && bun run build:page` and run the Swift `GraphingScriptTests`, as described in [calculator](calculator.md#client). Do not edit `GeneratedGraphing.swift` by hand.
- Scope boundary: `packages/graphing/playground/` and `scripts/playground.ts` are developer tools and are not part of the calculator's runtime.

Narrow validation: `cd packages/graphing && bun test test/ui-pure.test.ts test/help.test.ts`. Use `bun run typecheck` for type-only changes. The DOM mount (`mountGraphing`, `Keypad`, `ExpressionList`) has no automated test in the package, so changes to it need a hand check in the client's calculator (see [testing](../testing/testing-and-validation.md)).
