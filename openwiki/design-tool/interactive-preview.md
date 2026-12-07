---
type: Feature Reference
title: Interactive preview
description: The teacher's interactive student preview in the item editor (editor redesign Phase 5, ADR 0019). It runs the student's signed renderer inside an opaque-origin, hash-pinned sandbox frame, builds the frame's bundle from unsaved drafts through the student's delivery projection, keeps answer keys out of the frame, and scores "Finish and hand in" in the editor page without writing anything.
tags: [authoring, preview, sandbox, renderer, security]
openwiki:
  roles: [architecture, domain, integration]
  change_kinds: [preview, security-boundary, protocol, bundle-projection]
  source_paths:
    - design-tool/app/preview/shell/route.ts
    - design-tool/app/dashboard/[id]/InteractivePreview.tsx
    - design-tool/lib/preview/interactive/bundle.ts
    - design-tool/lib/preview/interactive/protocol.ts
    - design-tool/lib/preview/interactive/shell.ts
    - design-tool/lib/preview/interactive/shellParts.ts
    - design-tool/lib/preview/interactive/bootstrap.ts
    - design-tool/lib/preview/interactive/score.ts
    - design-tool/lib/preview/interactive/speech.ts
    - design-tool/lib/api/deliveryItem.ts
  symbols: [InteractivePreview, buildPreviewBundle, createPreviewSealer, acceptReady, parseFrameMessage, buildPreviewShell, previewCsp, loadPreviewRenderer, scorePreview, deliveredItem, DeliveryBundleSchema]
  test_paths:
    - design-tool/test/preview-interactive.test.ts
    - design-tool/test/preview-shell.test.ts
  invariants:
    - No answer key, correct choice or correct answer value is ever posted into the frame; the bundle is parsed by DeliveryBundleSchema before posting.
    - The frame runs with sandbox="allow-scripts" only (opaque origin); the editor accepts its ready message only from the iframe's own contentWindow.
    - The shell route requires a staff session, and answers 404 to staff whose R-12 flag is off.
    - Scoring happens in the editor page against the editor's own key; the preview creates no attempt, response or score rows.
  validation_commands:
    - cd design-tool && bun test test/preview-interactive.test.ts test/preview-shell.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-68b8d79f60a6647e21202686
    resource: repo://design-tool/app/dashboard/%5Bid%5D/InteractivePreview.tsx
  - id: openwiki-source-7d746b6da4c4d256d6c8f25d
    resource: repo://design-tool/app/preview/%5Bid%5D/route.ts
  - id: openwiki-source-fa3580034340ae4c2584f627
    resource: repo://design-tool/app/preview/shell/route.ts
  - id: openwiki-source-a66e140714d7bb300233728b
    resource: repo://design-tool/lib/api/buildDeliveryBundle.ts
  - id: openwiki-source-6ce77eeafff3d3f3315e3351
    resource: repo://design-tool/lib/api/deliveryItem.ts
  - id: openwiki-source-7fd282b8cfceaddd3a881554
    resource: repo://design-tool/lib/authoring/flag.ts
  - id: openwiki-source-03d60f26621f4e5014c35add
    resource: repo://design-tool/lib/preview/interactive/bootstrap.ts
  - id: openwiki-source-02597f92fa9dbca1b6f6192d
    resource: repo://design-tool/lib/preview/interactive/bundle.ts
  - id: openwiki-source-7a2604e6dfe911df9576c8f6
    resource: repo://design-tool/lib/preview/interactive/protocol.ts
  - id: openwiki-source-1fc2bf303eb5807fdf679067
    resource: repo://design-tool/lib/preview/interactive/score.ts
  - id: openwiki-source-c764f96a222bcfa686bf26ac
    resource: repo://design-tool/lib/preview/interactive/shell.ts
  - id: openwiki-source-459005201a715a56e5326115
    resource: repo://design-tool/lib/preview/interactive/shellParts.ts
  - id: openwiki-source-9ecb8f96e9986b0a459dc64a
    resource: repo://design-tool/lib/preview/interactive/speech.ts
  - id: openwiki-source-cfc4582cb8f0416376ccaf4b
    resource: repo://design-tool/lib/preview/renderHtml.ts
  - id: openwiki-source-8ccc1b7865a2cf9b61975498
    resource: repo://design-tool/test/preview-interactive.test.ts
  - id: openwiki-source-87af1701b8f9b5955c4bb8c6
    resource: repo://design-tool/test/preview-shell.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Interactive preview

The interactive preview is the right-hand panel of the [authoring editor](new-authoring-editor.md). It shows the question list as a student would see it, runs the same `renderer.js` a student's client runs, and lets a teacher answer and see the score without starting a sitting. It is part of the R-12 flag: with the flag off, the editor keeps the static, server-rendered preview at `/preview/[id]` described in [assessment authoring](authoring.md#preview-and-print) (ADR 0006). That static preview is a separate renderer and is not interactive.

The posture is recorded in `docs/adr/0019-scripted-preview-sandbox.md`, which revises ADR 0006 for this preview only. This page describes what the source does. The ADR's residual-risk list is the reference for review.

## Responsibilities and ownership

- **Frame document** (`app/preview/shell/route.ts`, `lib/preview/interactive/shell.ts`): one fixed HTML document, the same bytes for every assessment, holding no item content and no key.
- **Frame bootstrap** (`lib/preview/interactive/bootstrap.ts`): the only script of this project that runs inside the frame. It stubs the renderer's message handlers, announces itself to the editor, and assigns the page globals the renderer reads.
- **Editor side** (`app/dashboard/[id]/InteractivePreview.tsx`): owns the frames, the message port, the in-memory answers, the live refresh and the score panel.
- **Bundle builder** (`lib/preview/interactive/bundle.ts`): turns the editor's unsaved state into a student delivery bundle.
- **Protocol and scoring** (`lib/preview/interactive/protocol.ts`, `score.ts`, `speech.ts`): the editor's checks on what the frame sends, the local score, and read-aloud segment mapping.

## The frame and its CSP

`GET /preview/shell` (`app/preview/shell/route.ts`) serves the frame. It requires a staff session (an unauthenticated request gets the `requireStaff` response, 401). A staff member whose R-12 flag is off gets 404, as if the route did not exist. The flag reads `isNewAuthoringEnabled` and defaults to on for staff with no preference row (`NEW_AUTHORING_DEFAULT`, `lib/authoring/flag.ts`).

The response carries a Content-Security-Policy built by `previewCsp` (`lib/preview/interactive/shell.ts`): `default-src 'none'`, `script-src` naming exactly three hashes (bootstrap, KaTeX and the renderer), `style-src 'unsafe-inline'`, `img-src data:` and `font-src data:` only, `connect-src 'none'`, `form-action 'none'`, `base-uri 'none'`, `frame-ancestors 'self'` and `sandbox allow-scripts`. The header adds the two directives a `<meta>` policy cannot carry (`frame-ancestors` and `sandbox`); the `<meta>` copy carries the rest. The hashes come from `buildPreviewShell` over the exact bytes it inlines, so a renderer change cannot leave a stale pin. A mismatch blocks the script and the preview stays blank.

The response is cached privately for five minutes (`private, max-age=300`), because the editor loads a fresh frame on every live refresh and the document is large (renderer, KaTeX and inlined fonts).

If no renderer is available, the route answers 503 with a static, script-free page under a `default-src 'none'` policy.

The renderer bytes come from `loadPreviewRenderer` (`lib/preview/interactive/shellParts.ts`): the current signed renderer the delivery bundle would name (see [signed renderer delivery](../client/signed-renderer.md)), read from storage and cached by its manifest hash, or the local `packages/renderer/dist` build when none is named. KaTeX and the base page styles are vendored copies. Their generators are `scripts/vendor-katex-js.mjs`, `scripts/vendor-katex-css.mjs` and `scripts/vendor-page-shell.ts`, and the `.ts` outputs are generated, so change the generator rather than the output.

The editor embeds the frame in `InteractivePreview.tsx` with `sandbox="allow-scripts"`, `allow=""` and `referrerPolicy="no-referrer"`. The frame therefore has no origin, no cookies and no storage, and cannot call the design tool's API.

## Handshake and live refresh

The frame cannot read the page's data. Content arrives over a `MessageChannel` after the frame announces itself.

```mermaid
sequenceDiagram
  participant Ed as InteractivePreview (editor page)
  participant Fr as Shell frame (bootstrap + renderer)
  Ed->>Fr: iframe loads GET /preview/shell
  Fr->>Ed: ready (one MessagePort)
  Note over Ed: acceptReady: event.source must be the iframe window
  Ed->>Fr: load {bundle, offline, tts_scope, stt_state, katex_macros}
  Fr->>Ed: rendered {linked, items}
  Fr->>Ed: bridge {handler: response, body}
  Note over Ed: answer kept in memory, never saved
  Fr->>Ed: bridge {handler: submit, body: {confirm: true}}
  Note over Ed: scorePreview against the editor's key; result shown outside the frame
```

Caption: the editor-to-frame handshake for one preview document. Each edit to the editor state builds a new frame document after a 600 ms debounce.

- `acceptReady` (`lib/preview/interactive/protocol.ts`) accepts `ready` only when `event.source` is the iframe's `contentWindow`, with the expected protocol type and version, and exactly one port. The origin is not checked, because every opaque-origin frame reports `"null"`.
- The bootstrap posts `ready` to `window.parent` with target origin `*`. That is safe only because `frame-ancestors 'self'` limits who can embed the frame, and the editor's `event.source` check decides what it trusts.
- Every message from the frame is untrusted. `parseFrameMessage` validates its shape, and unknown kinds and handlers are dropped. Nothing from the frame is rendered as HTML by the editor.
- Live refresh builds a standby frame. It loads hidden behind the shown frame and replaces it once it reports `rendered`, so the preview does not blank while the teacher types. A frame that never renders within 20 seconds is reported as failed, and a frame that navigates itself (a second `load`) is dropped and rebuilt.
- Answers given so far ride into the next frame as `saved_responses`, so they survive a refresh. The sealer (`createPreviewSealer`) keeps sealed ids stable for one editor session.

## The bundle and the key boundary

`buildPreviewBundle` (`lib/preview/interactive/bundle.ts`) builds the delivery bundle from the editor's unsaved state. Each item goes through `deliveredItem` in `lib/api/deliveryItem.ts`, the same per-item projection that `buildDeliveryBundle` (`lib/api/buildDeliveryBundle.ts`) uses for the student's delivery. The whole bundle is parsed by `DeliveryBundleSchema` (see [wire formats](../architecture/wire-formats.md)), which has no field that can hold a key. Match and order items get sealed option ids minted for this editor session, and the map back to real ids stays in the editor page (ADR 0016).

Because the bundle is built from drafts, an item or set too incomplete for the delivery schema (for example, one choice and no pairs) is left out and listed as skipped, rather than failing the whole preview. A set the editor has not made contiguous yet is dropped with its stimulus, and the questions still show. Only a bundle the schema refuses even without stimuli is treated as a bug: the editor reports the preview as failed.

Answers from earlier in the session ride into the bundle as `saved_responses` and `answered_item_ids`, but only for a question that still exists with the same type. An answer whose question was retyped or deleted is dropped.

The projection is shared with delivery, so a change to `deliveredItem` changes the student's bundle too.

## Scoring, speech and the stub bridge

The bootstrap defines `window.webkit.messageHandlers` as a stub. Each handler forwards `{kind: "bridge", handler, body}` on the port, with the body re-read as plain JSON and capped in size. The renderer therefore calls the same handler names a native host would, and the editor answers each one locally. Nothing reaches a server or the database.

| Handler | Behaviour in the preview |
|---|---|
| `response`, `withdraw` | Shape-checked by `parseFrameMessage`; the editor then drops it unless it matches the shown item's type. Stored in the editor page's memory for this preview only. |
| `submit` | Accepted only with `{confirm: true}`. `scorePreview` (`lib/preview/interactive/score.ts`) scores the stored answers against the editor's key with `scoreResponse` from `lib/scoring/auto.ts`, the same pure scoring the server uses. The result appears below the frame. |
| `tts` | Read-aloud through the browser's speech synthesis, using on-device English voices only (`localService`). Word boundaries are relayed back for highlighting (`lib/preview/interactive/speech.ts`). Without such a voice the editor shows a note and speaks nothing. |
| `upload`, `timer`, `home`, `stt` | No-op. Drawing bytes are dropped in the bootstrap (`upload` is posted with a `null` body) and never leave the frame. |

`scorePreview` follows the editor's scoring method. Only `auto` items are scored; an essay, a drawing or any other method reads as `by_hand`, and an auto-scored question with no key reads as `no_key`. Answers that name match or order ids this session did not mint count as unanswered. Points use the question's weight, so the preview's total matches the graded final. The result is shown below the frame and never inside it.

The ADR's handler table is the review record. Wiring any other handler is a change to that table and needs the same review.

## Follow my place and click-to-jump

The preview and the editor link their scroll positions (R-11), when the editor supplies `onShowItem` and "Follow my place" is on.

- A click on a question's text (its `.stem` or the block itself) sends `jump` with the item id. A click on a control (a choice, a blank, a picture button, the drawing surface) or one that ends a text selection sends nothing, so answering never moves the editor.
- The editor then scrolls to the matching question card in the editor and suppresses follow-back for 1.5 s, so a click in the preview does not pull the page back.
- In the other direction, the editor observes which question card is in the top half of its window and sends `scroll_to` to the visible frame after 150 ms. The frame scrolls only its own window.
- Linking is reported off when the rendered question blocks do not line up one-to-one with the bundle's items.

## Where the preview is used

`InteractivePreview` is used in the item editor (`app/dashboard/[id]/AssessmentEditor.tsx`) and in the JSON-import preview (`app/dashboard/import/ImportPreviewFlow.tsx`), which has no editor and therefore no click-to-jump. The import flow passes its pictures in as base64 `pictures`; the editor fetches each referenced picture from the assessment's own asset route and passes it to the frame as a base64 `assets` entry.

## Change navigation

- Changing what a student's bundle contains: start in `lib/api/deliveryItem.ts`, then `lib/preview/interactive/bundle.ts`. Run `cd design-tool && bun test test/preview-interactive.test.ts`, then `delivery-api.test.ts` with `DATABASE_URL` set to the test database, because both the student route and the preview depend on the projection.
- Changing the posted payload or the key boundary: the test "the posted bundle (ADR 0019 risk 7: no key reaches the frame)" in `test/preview-interactive.test.ts` holds a keyed fixture of every item type to "no key field or key value in the payload". A change that trips it is the boundary the ADR forbids, not a test to relax.
- Changing the protocol: edit `protocol.ts` and `bootstrap.ts` together. The bootstrap is inside the shell, so the drift and bootstrap tests in `test/preview-shell.test.ts` must still pass.
- Changing the frame's CSP or shell: `shell.ts`, `shellParts.ts` and `app/preview/shell/route.ts`. Regenerate vendored inputs with their generators. Do not hand-edit `pageShell.generated.ts` or the `katex.min.*.ts` files.
- Adding a bridge handler: add it to the bootstrap's handler list, to `parseFrameMessage`, and to the ADR's handler table in the same change.
- Scope boundary: browser behaviour (the sandbox, hash-pinned inline scripts, the `event.source` check, read-aloud voices, the layout) is not covered by any test in this repository. ADR 0019 treats it as hand-checked, and the hand-check rows are tracked outside this wiki. Do not claim a browser behaviour is verified from the Bun tests.

## Focused tests

- `test/preview-interactive.test.ts`: the posted bundle's key boundary (`the posted bundle (ADR 0019 risk 7: no key reaches the frame)`), the sealer (`the sealer`), the protocol's acceptance rules (`the protocol: what the editor page accepts from the frame`), local scoring against the editor's key (`local scoring against the editor's key`), the draft-tolerant bundle rules, and read-aloud ranges (`read-aloud: segments → one utterance → word ranges`). These do not need the database.
- `test/preview-shell.test.ts`: the CSP and hashes (`the frame document and its CSP`), the drift check between the shell's inlined client bytes and the client's (`the client bytes the frame inlines are the client's (drift)`), the bootstrap running the student's renderer (`the bootstrap, running the student's renderer`), and the route's gating and 503 fallback (`GET /preview/shell`). The route block reads the R-12 flag from the database and refuses to run unless `DATABASE_URL` names the test database.
- Related static-preview tests: `test/preview-render.test.ts` covers the ADR 0006 `/preview/[id]` HTML, which is a separate renderer.

## Related pages

- The editor that hosts the panel, the flag and the autosave it shares with the rest of the editor: [authoring editor](new-authoring-editor.md).
- The student renderer and its signed delivery: [signed renderer delivery](../client/signed-renderer.md) and [client overview](../client/overview.md).
- The scoring rules `scorePreview` reuses: [scoring and results](scoring-and-results.md).
- The student's delivery projection and sittings that share `deliveredItem`: [sittings and attempts](sittings-and-attempts.md).
