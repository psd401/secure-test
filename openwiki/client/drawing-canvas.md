---
type: Client Feature Reference
title: Drawing canvas in the macOS student client
description: How the student drawing-upload canvas works in the SecureTest renderer, covering pen and eraser tools, undo, the graph-paper background, the idle auto-save lifecycle and its flush points, the host bridge and upload gate, and the focused Swift tests for each behaviour.
tags: [client, drawing, auto-save, uploads, accessibility]
openwiki:
  roles: [domain, operations]
  change_kinds: [lifecycle, public-api]
  source_paths:
    - client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
    - client/SecureTestCore/Sources/SecureTestCore/PageShell.swift
    - client/SecureTestCore/Sources/SecureTestCore/BridgeChecks.swift
    - client/SecureTestCore/Sources/SecureTestCore/UploadGate.swift
    - client/SecureTestCore/Sources/SecureTestCore/DeliveryItem.swift
    - client/SecureTest/AssessmentViewController.swift
    - design-tool/lib/api/responseUploads.ts
    - design-tool/lib/api/savedResponses.ts
  symbols: [drawingField, flushNow, touched, undo, rebuild, paintBackground, flushAllDrawings, AUTO_SAVE_IDLE_MS, PEN_SIZES, UploadGate, BridgeLimits, DrawingPayload, DrawingUploadItem]
  test_paths:
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererDrawingToolsTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererDrawingAutoSaveTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererDrawingBackgroundTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererDrawingTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererPrefillTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/BridgeChecksTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/UploadGateTests.swift
  invariants:
    - A blank or eraser-only canvas is not an answer; it never uploads, schedules no save, and clears the dirty flag.
    - Auto-save is idle-debounced at five seconds, has at most one upload in flight, and is flushed at page turns, focus leaving the item, and Finish.
    - Auto-save is off in offline bundles, while the manual Save drawing button still posts.
    - The graph paper is painted into the canvas bitmap, so the saved PNG carries it.
    - Undo and Cmd-Z act only on the focused drawing item; Clear is not undoable.
    - The host refuses a drawing that is not a base64 PNG or exceeds the drawing limit before decoding, and a hand-in waits for in-flight drawing uploads.
  validation_commands:
    - cd client/SecureTestCore && swift test --filter RendererDrawingAutoSaveTests
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-c7316b98bce6a62cb555c9d3
    resource: repo://client/SecureTest/AssessmentViewController.swift
  - id: openwiki-source-4c14fd6209229dc9b38dd51a
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  - id: openwiki-source-20f68e802498e1ee08b29372
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/BridgeChecks.swift
  - id: openwiki-source-a67f8ed3baa55e28f5eb63ba
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/PageShell.swift
  - id: openwiki-source-6f3bc4c1105c7b01a61119d5
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/UploadGate.swift
  - id: openwiki-source-f62b676f227ae5d742f604a4
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/responses/%5BitemId%5D/upload-url/route.ts
  - id: openwiki-source-3b59d3f6871559f9f1d398c6
    resource: repo://design-tool/lib/api/savedResponses.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# Drawing canvas in the macOS client

A `drawing_upload` item asks the student to answer on a canvas, typically by sketching, graphing or working on it. The canvas is part of the renderer script that `AssessmentPage` writes into the in-app page (see [client overview](overview.md)). The server side of the same answer, the upload slot and the stored bytes, is described in [sittings and attempts: drawing uploads](../design-tool/sittings-and-attempts.md#drawing-uploads) and [storage and assets](../design-tool/storage-and-assets.md). This page covers the client behaviour: how the picture is drawn, when it is sent, and what the host checks before it leaves the app. The design notes are `docs/drawing-tools-design.md` (tools and auto-save) and `docs/drawing-background-design.md` (paper background).

## Responsibilities and where they live

- **Renderer (`client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift`).** `drawingField(item)` builds the prompt image, the tool strip, the canvas, and the controls row (Clear, Save drawing, status). It owns the stroke list, undo, the paper painter `paintBackground`, the idle timer and the single-flight upload state. The page's CSS styles these through `.drawing-tools`, `.drawing-controls` and `.drawing-status`, and the paper token is declared in `PageShell.swift`.
- **Host (`client/SecureTest/AssessmentViewController.swift`).** `handleDrawing` receives the PNG over the `upload` message channel, checks it, uploads it, and reports the result back to the page. `handleSubmit` waits on the upload gate before a hand-in.
- **Core checks (`client/SecureTestCore/Sources/SecureTestCore/BridgeChecks.swift`, `UploadGate.swift`).** `DrawingPayload.pngBytes` and `BridgeItemTable` decide whether a payload may leave; `UploadGate` counts drawing uploads in flight.
- **Server (`design-tool/`).** The upload-slot route caps the declared size at `UPLOAD_MAX_BYTES`; saved pictures are returned inline to the client only up to `SAVED_UPLOAD_MAX_BYTES` (2 MB).

## Tools and controls

The toolbar sits above the canvas and the Clear / Save drawing row sits below it, so commit and destroy controls stay away from the tools a student reaches for often.

- **Pen and eraser.** Each tool has three sizes (`PEN_SIZES`): the pen is 1.5, 2.5 and 5 canvas pixels, the eraser 6, 10 and 20, so the eraser is four times the pen at each size. The default is the Medium pen in Black.
- **Inks.** Black, Red, Blue and Green (`PEN_INKS`) are canvas paint, not CSS tokens, so they are identical under every contrast set. Choosing the eraser disables the four ink buttons.
- **Eraser mechanism.** During an eraser stroke the canvas uses `destination-out`, which cuts to transparent. The paper is then put back *underneath* the stroke with `destination-over`, on every eraser `pointermove` and again at the end of the stroke. The eraser therefore never paints the paper colour, and grid or axis lines the eraser crosses come back exactly where they were. A blank canvas paints nothing underneath, so an erased blank canvas stays transparent.
- **Undo.** Each stroke is kept as `{ tool, width, color, points }`. Undo pops the last stroke and calls `rebuild()`, which clears the canvas, repaints the paper, redraws any restored picture, replays the remaining strokes, and then paints the paper under the result. There is no redo. The Undo button sits at the end of the strip and is disabled while there is no stroke to take back; a restored picture is not a stroke, so undo stops at it.
- **Cmd-Z.** The key handler is on the item's wrapper element, not the document, and handles only plain Cmd-Z (no Shift). Two drawing items cannot undo each other, and the essay textarea keeps its own undo. The canvas has `tabindex="0"` and the label "Drawing area" so it can hold focus.
- **Clear.** Clear wipes the canvas and repaints only the paper. It empties the stroke list, drops any restored picture, and sets the answer back to unmarked. Clear is not undoable.
- **Toolbar keyboard model.** The strip uses a roving tabindex: one Tab stop for the whole toolbar, with Left, Right, Home and End moving between enabled buttons and wrapping. Disabled buttons are skipped. A pointer click makes the clicked button the Tab stop.

The page's "Draw something first." guard is `isMarked()`. A picture counts as an answer when the stroke list contains a pen stroke, or when a saved answer exists on the server. Eraser-only work on a blank canvas is not an answer, and undoing everything makes the guard true again.

## Paper background

The background is painted into the canvas bitmap, before any stroke and before a restored picture is drawn. Its cell size is `GRID_CELL` (40 canvas pixels), with lines on the half pixel. Only the bundle's `grid` and `axes` values paint. Any other value, or none, paints nothing, which is a blank transparent canvas. Because the paper is in the bitmap, `toDataURL` carries it, and the teacher's view and the resume path need no special handling. `data-background` on the canvas element records what was asked, so the DOM shows it without reading pixels.

The paper colours are canvas paint rather than tokens, so the paper is the same under every contrast set. The on-screen ground for a blank canvas is different: `.drawing-canvas` takes its background from `--canvas-paper: #ffffff`, which is declared on `:root` in `PageShell.swift` and is deliberately not one of the tokens a contrast set overrides. The student therefore sees white behind dark ink on a dark contrast set. The PNG itself stays transparent for a blank canvas; the token is CSS behind the bitmap, not paint in it. See `testTheCanvasPaperTokenIsDeclaredAndNoContrastSetOverridesIt` in `RendererDrawingToolsTests`.

## Auto-save lifecycle

Each save is a full upload (a new upload slot and a new object), so the page does not save per stroke. A change is any ended stroke, an undo, or a Clear. `touched()` runs on each of these. It cancels the pending timer, and then either:

- **the canvas is marked**: it sets `dirty` and restarts an idle timer of `AUTO_SAVE_IDLE_MS` (5000 ms); or
- **the canvas is not marked** (blank, eraser-only, or undone or cleared to nothing): it schedules nothing and clears `dirty`. The server keeps the last picture that was saved, so a blank PNG is never uploaded. Clearing a saved answer is not a student path today.

A pointer leave without a preceding pointer-down does not count as a stroke.

```mermaid
stateDiagram-v2
  [*] --> Clean
  Clean --> Pending: stroke, undo or clear that leaves a marked canvas
  Pending --> Pending: another change restarts the 5 s timer
  Pending --> Clean: canvas unmarked again, timer cancelled, no upload
  Pending --> Uploading: 5 s idle or a flush point
  Uploading --> Uploading: change during upload, dirty set, sent when the result arrives
  Uploading --> Clean: result ok and nothing changed since
  Uploading --> Uploading: result ok and changed since, flush sends the next picture
  Uploading --> Clean: result failed, status says Could not save, no self retry
```

### Single flight and results

`flushNow()` is the auto-save entry point. It does nothing when offline, when the canvas is not dirty or not marked, or when an upload is already in flight. Otherwise it sets the in-flight flag, clears `dirty`, shows "Saving…", and posts the PNG. The host's result callback (`__secureTestDrawingResult`) clears the in-flight flag and sets the status to "Saved." or "Could not save. Tell your teacher.". If a change arrived during the upload, a success immediately flushes again. A failure does not retry on its own; the next change restarts the timer, which is the retry.

The manual Save drawing button shares the same in-flight flag, so it cannot start a second upload beside one already out. If an upload is out, pressing it marks the canvas dirty and the result callback sends the newer picture. Pressing it on an unmarked canvas shows "Draw something first." and posts nothing. The item counts as answered on the page only when the host reports success, which it does after the upload has succeeded and the `drawing_upload` response has been spooled.

### Flush points

Every drawing block registers its `flushNow` in `DRAWING_FLUSHES`, and `flushAllDrawings()` calls them all. Flushes happen:

- when the pager changes page (`show(n)`), before the old page is hidden;
- when focus leaves the drawing item, but not when focus moves between its toolbar and canvas (`wrap.onfocusout`);
- when Finish is pressed, before the hand-in message is posted;
- when the host asks the page to flush before a session ends that is not a hand-in (`__secureTestFlushInput`).

Each hook is a no-op unless its item is dirty, so the flush points never post a redundant upload.

### Offline

Auto-save is switched off when `OFFLINE_MODE` is set. The manual Save drawing button still posts, and the status says "Offline mode: not saved to a server." The host logs `drawing ignored: no server session`; that line is the hand-run evidence for the offline path.

## Restored pictures

On resume, a saved picture is taken from `saved_uploads` in the delivery bundle and drawn with `drawImage` after the paper paint. The page only receives the bytes when the server's saved-upload path returns them, which is limited to 2 MB (`SAVED_UPLOAD_MAX_BYTES` in `design-tool/lib/api/savedResponses.ts`). The picture becomes the canvas's `baseline`, so a rebuild after undo redraws it under the remaining strokes. The baseline is assigned in the image's `load` handler, so it is never drawn before it decodes.

The answer is marked and the status reads "Saved." whether or not the bytes arrived, so a student pressing Save on last session's work is not told to draw something first. `testARestoredDrawingWithBytesIsPaintedOntoTheCanvasAndReadsSaved` and `testARestoredDrawingWithoutBytesStillReadsSavedAndPaintsNothing` in `RendererPrefillTests` cover the two cases. See [resume prefill](../design-tool/sittings-and-attempts.md#resume-prefill).

## Host bridge and server path

The page cannot make network requests, so the picture goes to the host as a `data:image/png;base64,...` string on the `upload` channel. `handleDrawing` in `AssessmentViewController.swift` then:

1. refuses the message if the attempt is already handed in, or there is no server session (logged as "drawing ignored");
2. checks that the item id is a drawing item in the bundle the host fetched (`BridgeItemTable`);
3. calls `DrawingPayload.pngBytes`, which refuses anything without the `data:image/png;base64,` prefix, anything whose base64 length implies more than `BridgeLimits.drawingMaxBytes` (20 MB) before decoding, and any decoded bytes that do not start with the PNG signature;
4. requests an upload slot declaring the exact byte length, uploads the bytes, and spools the resulting `drawing_upload` response; the server checks ownership, type and declared size.

The host then reports `ok` back to the item only after the upload and the spooling of the response both succeed; any other outcome is reported as failure. A refused drawing is logged as blocked, and a closed sitting is reported as such rather than as a failed upload. See [sittings and attempts](../design-tool/sittings-and-attempts.md#drawing-uploads) and the [bridge checks in lockdown and security](lockdown-and-security.md).

### Hand-in waits for drawing uploads

Each drawing upload is bracketed by `UploadGate.begin()` and `end()`. The gate is an actor, so a failed upload still releases it. When the student presses Finish, `handleSubmit` first waits up to 20 seconds for the gate to reach zero. If uploads are still in flight it refuses the hand-in, logs `submit refused: N drawing upload(s) still in flight`, and records a `submit_blocked` error. Only after the gate is idle does it flush the answer spool and submit. This ordering matters because the server stops accepting writes once an attempt is submitted.

## Change navigation

| Intent | Start at | Focused tests |
|---|---|---|
| Tool sizes, inks, eraser, undo, Clear, Cmd-Z, toolbar keys | `AssessmentPage.swift` (`drawingField`, `PEN_SIZES`, `rebuild`, `undo`) | `RendererDrawingToolsTests` |
| When a save fires, single flight, flush points, offline behaviour | `AssessmentPage.swift` (`touched`, `flushNow`, `AUTO_SAVE_IDLE_MS`, `DRAWING_FLUSHES`), `AssessmentViewController.swift` (`handleDrawing`) | `RendererDrawingAutoSaveTests` |
| Paper grid or axes, paper token | `AssessmentPage.swift` (`GRID_CELL`, `paintBackground`), `PageShell.swift` (`--canvas-paper`) | `RendererDrawingBackgroundTests`, `PageShellTests` |
| Restored pictures | `AssessmentPage.swift` (saved drawing block), `design-tool/lib/api/savedResponses.ts` | `RendererPrefillTests` |
| Bridge size or type limits | `BridgeChecks.swift` | `BridgeChecksTests` |
| Upload wait at hand-in | `UploadGate.swift`, `AssessmentViewController.swift` (`handleSubmit`) | `UploadGateTests` |

Invariants to keep: the eraser must not paint paper colour; a blank or eraser-only canvas must not post; the ink and paper colours must stay identical across contrast sets so the saved PNG does not change with the student's display settings; and the host must check the payload before decoding it.

Narrow check: `cd client/SecureTestCore && swift test --filter RendererDrawingAutoSaveTests`. Run the sibling suites (`RendererDrawingToolsTests`, `RendererDrawingBackgroundTests`, `RendererPrefillTests`) when you change the same file. Changes that touch the host app target under `client/SecureTest/` need that target rebuilt with `xcodebuild`, not only the package tests. Hand-run checks for the drawing tools and background are listed in `client/MANUAL-CHECKS.md`; the saved PNG and the real Cmd-Z inside an AAC session cannot be checked headlessly.
