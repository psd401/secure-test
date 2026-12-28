---
type: Subsystem Reference
title: Fill-in-the-blank items
description: How the fill-in-the-blank item type works end to end - the sentence-with-blanks stem, dropdown and typed blanks, the authoring editor and publish checks, the student answer shape, one-point-per-keyed-blank scoring, teacher reading surfaces, and the client version gate.
tags: [items, fill-in-the-blank, scoring, authoring, client-compatibility]
openwiki:
  roles: [domain, workflow]
  change_kinds: [item-type, public-api, scoring]
  source_paths:
    - packages/schema/src/items.ts
    - packages/schema/src/responses.ts
    - design-tool/lib/items/fillBlankAnswer.ts
    - design-tool/lib/items/fillBlankEditor.ts
    - design-tool/lib/api/items.ts
    - design-tool/lib/api/studentAttempt.ts
    - design-tool/lib/api/buildDeliveryBundle.ts
    - design-tool/lib/api/itemIntegrity.ts
    - design-tool/lib/scoring/auto.ts
    - design-tool/lib/items/clientSupport.ts
    - design-tool/app/dashboard/[id]/readiness.ts
    - design-tool/app/dashboard/[id]/FillBlankEditor.tsx
    - client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  symbols: [FillBlankItemSchema, FillBlankResponseSchema, isKeyedBlank, FILL_BLANK_MARKER_RE, fillBlankMarkerIds, validateFillBlank, effectiveScoringMethod, fillBlankAnswer, fillBlankEditor, fillBlankMaxPoints, fillBlankHandScored, fillBlankTextMatches, scoreResponse, requiredClientUpgrade, MIN_CLIENT_VERSION_FOR_TYPE, fillBlankGaps, fillBlankField, renderAroundBlanks]
  test_paths:
    - design-tool/test/items-api.test.ts
    - design-tool/test/scoring-auto.test.ts
    - design-tool/test/fill-blank-read-side.test.ts
    - design-tool/test/fill-blank-editor.test.tsx
    - design-tool/test/item-readiness.test.ts
    - design-tool/test/item-integrity.test.ts
    - design-tool/test/attempt-ingest-api.test.ts
    - design-tool/test/delivery-api.test.ts
    - design-tool/test/client-support.test.ts
    - design-tool/test/review-queue.test.ts
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererFillBlankTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/ItemResponseFillBlankTests.swift
  invariants:
    - Every [[id]] marker in the stem names exactly one entry of blanks, and every blank has exactly one marker; the write boundary refuses anything else.
    - A keyless blank is allowed and is hand-scored; one point per keyed blank, with max_points equal to the keyed count (or all blanks when the teacher set scoring to human).
    - The delivery bundle carries blank options and never a key field.
    - A bundle with a fill_blank item is refused with 409 client_update_required to a client older than 1.6.0 or one that sends no version.
    - A stored answer must name one of the item's blanks, and a dropdown answer must name one of that blank's options; an empty string clears a dropdown pick.
  validation_commands:
    - cd design-tool && bun test test/fill-blank-read-side.test.ts
    - cd design-tool && bun test test/item-readiness.test.ts
    - cd packages/schema && bun test
verified:
  - by: openwiki/0.9.0
    at: 2026-12-28T08:03:23.201Z
sources:
  - id: openwiki-source-4c14fd6209229dc9b38dd51a
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  - id: openwiki-source-3158f27726ddb6ef794da512
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/delivery/route.ts
  - id: openwiki-source-416f609e910ff3cb9873a10d
    resource: repo://design-tool/app/dashboard/%5Bid%5D/readiness.ts
  - id: openwiki-source-6ce77eeafff3d3f3315e3351
    resource: repo://design-tool/lib/api/deliveryItem.ts
  - id: openwiki-source-b6b6142610786a17278802a1
    resource: repo://design-tool/lib/api/items.ts
  - id: openwiki-source-af99a3708adfe5c197ca26d9
    resource: repo://design-tool/lib/api/requireDraft.ts
  - id: openwiki-source-906e92e31c56d04ba906bff5
    resource: repo://design-tool/lib/api/studentAttempt.ts
  - id: openwiki-source-50f162b6a27b8e5830b1b146
    resource: repo://design-tool/lib/items/clientSupport.ts
  - id: openwiki-source-40e1f5a79b9f9fe14487cd95
    resource: repo://design-tool/lib/items/fillBlankAnswer.ts
  - id: openwiki-source-8d9451ce8fde1239349f08ad
    resource: repo://design-tool/lib/scoring/auto.ts
  - id: openwiki-source-73baefd7ed3961a882e3db29
    resource: repo://design-tool/lib/scoring/maxPoints.ts
  - id: openwiki-source-a09704cfcbe87303ef53a398
    resource: repo://design-tool/test/client-support.test.ts
  - id: openwiki-source-2b7e0da1a6cf3001fe2535a2
    resource: repo://packages/schema/src/delivery.ts
  - id: openwiki-source-5ae56aca726867530f882ed3
    resource: repo://packages/schema/src/items.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-28T08:03:23.201Z" }
---

# Fill-in-the-blank items

A fill-in-the-blank item is one sentence (the stem) with numbered gaps. Each gap is either a **dropdown** (the student picks one of the blank's own options) or **typed** (the student writes a short answer), and one item can mix both. The type is one of the `ITEM_TYPES` and is listed with the other types in [assessment authoring](authoring.md#concepts). The design rationale is in `docs/fill-in-blank-design.md`, but parts of that page (for example its "Nothing is built" note) are out of date; the source is authoritative.

## Shape and write boundary

- **Stem and blanks.** The stem holds `[[<id>]]` markers. The `blanks` array holds one entry per marker. `FillBlankItemSchema` in `packages/schema/src/items.ts` (L355-L361) keeps the wire layer permissive: the blank list, dropdown options and typed keys are bounded only by the shared `MAX_ITEM_LIST` (100). The design-tool write boundary in `design-tool/lib/api/items.ts` adds the tighter caps in its own Zod shapes (`FillBlankDropdownShape`, `FillBlankTextShape` and `FillBlankItem`, L282-L313: at most 20 blanks, 12 options per dropdown, 10 keys per typed blank, 500-character option text and keys). `validateFillBlank` in the same file (L654-L715) enforces marker-to-blank pairing, unique blank ids, unique option ids per dropdown, and that a dropdown's `correct_option_id` names one of its options. A marker repeated in the stem is refused.
- **Keys.** A dropdown is keyed by `correct_option_id`. A typed blank is keyed by `keys` (one or more accepted answers, any one matching, D-5) and an optional `exact_form`. `isKeyedBlank` in `packages/schema/src/items.ts` (L380-L384) is the single definition of "keyed", used by the scoring-method default, the scoring path, the teacher reading and the type-change check. The marker reader `FILL_BLANK_MARKER_RE` and `fillBlankMarkerIds` (L386-L389) sit beside it and are used by the write boundary and by readiness. Readiness does not call `isKeyedBlank`: a keyless blank is simply not a publish gap.
- **Stored in jsonb.** Blanks live in `items.config.blanks`, not in a column, so the type needs no migration. `itemConfigForWrite` decides what is persisted.
- **Scoring method.** `effectiveScoringMethod` (`design-tool/lib/api/items.ts` L376-L390) returns the stored `scoring_method` when one is set. When it is unset, the type default is `auto` once at least one blank is keyed and `human` otherwise. A stored `human` makes every blank worth a point, keyed or not. `fill_blank` may be stored as `auto` or `human` only (`ALLOWED_SCORING_METHODS`).

## Authoring and publish checks

`FillBlankEditor.tsx` (`app/dashboard/[id]/`) is a thin component over the pure logic in `design-tool/lib/items/fillBlankEditor.ts`. That module owns id generation (`nextBlankId` never reuses a removed id), keeps `blanks` in stem order so "Blank n" numbers match what students and reports show, and implements `setBlankKind`, which carries an answer across when a blank switches between dropdown and typed.

Publish readiness is computed in `design-tool/app/dashboard/[id]/readiness.ts`. `questionGaps` delegates fill-blank checks to `fillBlankGaps`, which reports orphan or repeated markers, blanks with no marker, dropdowns with fewer than two options and empty options. A blank with no key is not a gap. The item stays publishable and is hand-scored. Key-only edits are allowed after publish through `isAnswerKeyOnlyPatch` (see [assessment authoring](authoring.md#draftpublished-lock)).

## Student answer

The client posts `{ type: "fill_blank", answers: { <blankId>: string } }`. A dropdown answer is the option id, and a typed answer is the text. An empty blank is absent from the record. `fillBlankField` in `client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift` builds the page control: dropdown blanks are a page-built pick control rather than a native `<select>`, and the question is marked answered only when every blank holds an answer. The bundle carries options but no key, so the page never judges an answer.

The server boundary is `design-tool/lib/api/studentAttempt.ts` (the fill-blank branch, L228-L238). For a fill-blank response, every answer must name one of the item's blanks, and a dropdown answer must name one of its options. An empty string clears a dropdown pick. Anything else is refused, because it would be stored as an answer no scorer or teacher view can place.

## Scoring and reading

Caption: one stored answer feeds both scoring and the teacher readings.

```mermaid
flowchart LR
  A[fillBlankField posts answers map] --> B[Answer route checks blank and option ids]
  B --> C[responses row stores answers]
  C --> D[scoreResponse keyed blanks]
  C --> E[fillBlankAnswer teacher reading]
```

- **Scoring.** `scoreResponse` in `design-tool/lib/scoring/auto.ts` awards one point per keyed blank. A dropdown matches by option-id equality. A typed blank matches when any key passes `fillBlankTextMatches`, which uses the short-text rule with the blank's `exact_form` opt-out. Unkeyed blanks are never counted, and an item with no keyed blank returns `null`, so it is skipped rather than scored zero.
- **Max points.** `fillBlankMaxPoints` in `design-tool/lib/scoring/auto.ts` returns every blank when the stored method is `human` (`fillBlankHandScored`). Otherwise it returns the keyed count, or every blank when nothing is keyed. The shared max-points helper `naturalMaxPoints` in `design-tool/lib/scoring/maxPoints.ts` calls it for `fill_blank`, so every student's totals use the same denominator.
- **One reading for every surface.** `fillBlankAnswer` in `design-tool/lib/items/fillBlankAnswer.ts` turns a stem and an answer record into segments and per-blank verdicts. The review queue, per-student page, work packet, instant feedback and insights evidence pack all read through it. Its output is raw text with a `format` hint: a dropdown's option text is `content` (it may contain math or emphasis), and a typed answer is `plain` (escape it). HTML is produced by `design-tool/lib/reporting/fillBlankView.ts`, which applies that rule.
- **Stem HTML keeps emphasis whole.** `renderAroundBlanks` in `design-tool/lib/items/renderAroundBlanks.ts` renders a stem around its blanks. It joins the text between blanks with a private-use sentinel, renders the whole stem once through `renderItemContent`, then substitutes each blank's markup at its sentinel. A blank therefore sits inside a `**…**` or `_…_` span instead of cutting it. If a sentinel does not survive as plain text (a marker inside a formula or an image alt text), or lands inside an HTML tag, the function falls back to rendering each segment separately, which is always well-formed. `fillBlankView.ts` (reporting) and `lib/preview/renderHtml.ts` (teacher preview) both call it. The student page applies the same rule in `fillBlankField`. The standalone blank-mode parser in [markup grammar](../architecture/markup-grammar.md) (`parse(s, { blanks: true })`) follows this server rule, so it matches the server here. The client's page renderer differs from the server when a marker sits inside a formula or alt text (findings ER-F1 to ER-F3 in [markup grammar](../architecture/markup-grammar.md#invariants)). Focused test: the "bold around a blank" case in `design-tool/test/fill-blank-read-side.test.ts`, with the preview's blank markup checked in `design-tool/test/preview-render.test.ts`.

## Client compatibility

The client decodes a bundle as a whole, and an unknown item type fails the whole test. `MIN_CLIENT_VERSION_FOR_TYPE` in `design-tool/lib/items/clientSupport.ts` sets `fill_blank` to `1.6.0`. `requiredClientUpgrade` takes the newest minimum among the bundle's item types (and bundle features such as a calculator) that the client's `X-SecureTest-Version` does not meet, and returns it, or `null` when the client can render everything. The delivery route (`app/api/assessments/[id]/delivery/route.ts`, gate at L194-L206) returns 409 with `error: "client_update_required"` and the `min_version` before any lockdown begins when that minimum is non-null. A client that sends no version, or an unreadable one, is treated as too old. The 1.6.0 floor is a type floor only (`MIN_CLIENT_VERSION_FOR_TYPE` at `design-tool/lib/items/clientSupport.ts` L10-L13): a bundle without `fill_blank` is not refused to an older client for this reason. The design-tool side of this rule is described in [sittings and attempts](sittings-and-attempts.md#join-and-answer-flow), and the wire layering is in [wire formats](../architecture/wire-formats.md).

Related pages: [scoring and results](scoring-and-results.md) owns the general auto-scoring and results rules, [reporting and packets](reporting-and-packets.md) owns the printed and timeline views, and [macOS client overview](../client/overview.md) owns the page pipeline that hosts `fillBlankField`.

## Change guidance

- Changing marker or blank pairing or id rules: edit `validateFillBlank` and `FillBlankItemSchema` together. Changing a cap: edit the design-tool Zod shapes in `lib/api/items.ts`, which hold the caps. Then run `design-tool/test/items-api.test.ts` (needs the test database) and `design-tool/test/item-readiness.test.ts`.
- Changing scoring: edit `scoreResponse` and the max-points helpers in `auto.ts`, then run `design-tool/test/scoring-auto.test.ts` and `design-tool/test/fill-blank-read-side.test.ts`.
- Changing a shape that a client decodes (blank or response fields): this crosses TypeScript and Swift. Follow [wire formats](../architecture/wire-formats.md) and run `client/SecureTestCore` with `swift test --filter FillBlank`, plus `design-tool/test/delivery-api.test.ts`.
- Changing the version floor: edit `MIN_CLIENT_VERSION_FOR_TYPE` only when a client release actually renders the new shape. Check `design-tool/test/client-support.test.ts`.
- Changing stem rendering: edit `renderAroundBlanks` and keep the segmented fallback. Run `cd design-tool && bun test test/fill-blank-read-side.test.ts`, and check `test/preview-render.test.ts` if the preview markup changes.
- Non-goals: the client does not judge answers, and no key ever belongs in the bundle. Do not hand-edit generated Swift or schema `dist` output.
