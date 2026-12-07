---
type: Feature Reference
title: Passage highlighting - teacher setting, delivery gate and client status
description: The per-assessment "Let students highlight passages" setting (allow_highlighting), how it passes the publish lock, how the delivery bundle carries it only to SecureTest clients 2.0.0 or later, how the student-plane 2.0.0 floor sits above that gate, how export, import and Duplicate carry it, and how the macOS client draws page-memory highlights and a keyboard sentence cursor.
tags: [assessments, passage-highlighting, delivery, client-version, publish-lock, rollout]
openwiki:
  roles: [domain, workflow]
  change_kinds: [feature-flag, public-api]
  source_paths:
    - design-tool/lib/items/clientSupport.ts
    - design-tool/lib/api/assessments.ts
    - design-tool/lib/api/requireDraft.ts
    - design-tool/lib/api/requireSession.ts
    - design-tool/lib/api/buildDeliveryBundle.ts
    - design-tool/lib/api/exportBundle.ts
    - design-tool/lib/api/importBundle.ts
    - design-tool/lib/api/duplicateAssessment.ts
    - design-tool/app/api/assessments/[id]/delivery/route.ts
    - design-tool/app/dashboard/[id]/AssessmentEditor.tsx
    - packages/schema/src/delivery.ts
    - packages/schema/src/items.ts
    - client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  symbols: [MIN_CLIENT_VERSION_FOR_HIGHLIGHTING, MIN_STUDENT_PLANE_CLIENT_VERSION, clientSupportsHighlighting, requireStudentOrPractice, isFeedbackSettingsOnlyPatch, buildDeliveryBundle, requiredClientUpgrade, buildExportBundle, importBundleForOwner, ALLOW_HIGHLIGHTING, hlWrap, hlSplitSentences, hlEnterMode]
  test_paths:
    - design-tool/test/passage-highlighting-api.test.ts
    - design-tool/test/delivery-api.test.ts
    - design-tool/test/working-time-lockdown.test.ts
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererHighlightTests.swift
  invariants:
    - "allow_highlighting is false by default and is never a publish-lock bypass on its own. On a published assessment, a PATCH is accepted only if every other key equals its stored value and at least one feedback key (student_feedback, answers_release, allow_highlighting) actually changes; anything else is refused with 409 assessment_published_editing_locked."
    - "The delivery bundle carries allow_highlighting true only when the assessment flag is on AND the X-SecureTest-Version header parses as 2.0.0 or later in buildDeliveryBundle. A missing or unreadable version reads as too old, and the field is then absent."
    - "The highlighting field itself never causes a refusal: buildDeliveryBundle omits the key rather than returning an error, and the delivery route's 409 client_update_required check uses item-type and feature floors only, not the highlighting floor. Below 2.0.0, however, requireStudentOrPractice refuses every student-plane route, delivery included, with 409 client_update_required (min_version 2.0.0), so no such client reaches the builder."
    - "Highlights are page memory only on the client: no response, bridge message or server storage carries them."
  validation_commands:
    - cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/passage-highlighting-api.test.ts
    - cd client/SecureTestCore && swift test --filter RendererHighlightTests
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-7f060f77b66866e8cc232663
    resource: repo://client/SecureTest.xcodeproj/project.pbxproj
  - id: openwiki-source-4c14fd6209229dc9b38dd51a
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  - id: openwiki-source-257536da1642d4df398e1841
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/RendererHighlightTests.swift
  - id: openwiki-source-3158f27726ddb6ef794da512
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/delivery/route.ts
  - id: openwiki-source-b5bb520bf9d57597a4bb8a6a
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/route.ts
  - id: openwiki-source-78ece4962e26202457dd1efa
    resource: repo://design-tool/app/dashboard/%5Bid%5D/AssessmentEditor.tsx
  - id: openwiki-source-a3a556e91ee171aa0f3f979f
    resource: repo://design-tool/db/migrations/0060_allow_highlighting.sql
  - id: openwiki-source-8f31aca9dd6f315657e14763
    resource: repo://design-tool/db/schema.ts
  - id: openwiki-source-bace63c3102f35c2e4b74494
    resource: repo://design-tool/lib/api/assessments.ts
  - id: openwiki-source-a66e140714d7bb300233728b
    resource: repo://design-tool/lib/api/buildDeliveryBundle.ts
  - id: openwiki-source-86a6a7b43ebdec04e52c4541
    resource: repo://design-tool/lib/api/duplicateAssessment.ts
  - id: openwiki-source-d64abb3ed56d2789ff50f50e
    resource: repo://design-tool/lib/api/exportBundle.ts
  - id: openwiki-source-a5b89bee1e24a2df2335e30d
    resource: repo://design-tool/lib/api/importBundle.ts
  - id: openwiki-source-af99a3708adfe5c197ca26d9
    resource: repo://design-tool/lib/api/requireDraft.ts
  - id: openwiki-source-57ece5d50d458a6d7181322b
    resource: repo://design-tool/lib/api/requireSession.ts
  - id: openwiki-source-50f162b6a27b8e5830b1b146
    resource: repo://design-tool/lib/items/clientSupport.ts
  - id: openwiki-source-02597f92fa9dbca1b6f6192d
    resource: repo://design-tool/lib/preview/interactive/bundle.ts
  - id: openwiki-source-eab265e6833250356dbe60e2
    resource: repo://design-tool/test/working-time-lockdown.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Passage highlighting

Passage highlighting is a teacher-controlled aid: when the assessment allows it, a student may mark text in a stimulus passage or a multi-source panel. The design note `docs/passage-highlighting-design.md` describes the whole feature. This page records what the source ships today, which covers the design tool half and the client page half.

**Status.** The design tool half is implemented: the setting, its publish-lock exception, the delivery field, and export, import and Duplicate. The macOS client page also implements the feature: mouse marking (slice 2) and a keyboard sentence cursor (slice 3, keyboard model (b)), both in `AssessmentPage.swift`. The client gates on `allow_highlighting` and keeps every mark in page memory; it has no version check of its own. The client project's `MARKETING_VERSION` in `client/SecureTest.xcodeproj/project.pbxproj` is 2.0.4, so a build of this tree is above the 2.0.0 floor. The rollout decision the design note left open (refuse older clients or not) was settled as "do not refuse" for the highlighting field; the student plane has since gained a stricter 2.0.0 floor that applies to all student routes, described below.

## The setting

`assessments.allow_highlighting` is a boolean that defaults to `false` (column added by migration `0060_allow_highlighting.sql`). The create body in `design-tool/lib/api/assessments.ts` accepts it, and the PATCH body accepts it optionally. The Settings tab in `AssessmentEditor.tsx` renders the checkbox "Let students highlight passages". That control saves itself through its own PATCH, separate from the editor's main save.

Because the setting is student-facing but does not change what a student answers, it shares the feedback door of the publish lock. `isFeedbackSettingsOnlyPatch` in `design-tool/lib/api/requireDraft.ts` treats `allow_highlighting` like `student_feedback` and `answers_release`: on a published assessment, the PATCH is accepted only when those keys are the only ones sent and at least one of them actually changes. The lock mechanics are described in [assessment lifecycle](assessment-lifecycle.md#the-publish-lock), and the feedback-setting side of the same door is in [feedback release](feedback-release.md). The difference from the feedback pair is that this flag does reach the delivery bundle, so a student mid-test gets or loses the tool on their next bundle fetch. The code comment accepts that because highlighting is an aid rather than part of answering.

## Delivery gate

The flag rides the student delivery bundle only in one case, and a second floor sits in front of that case. The delivery route first runs `requireStudentOrPractice` (`design-tool/lib/api/requireSession.ts`), which reads the `X-SecureTest-Version` header and refuses any request whose version is missing, unreadable or below `MIN_STUDENT_PLANE_CLIENT_VERSION` (`"2.0.0"`) with `409 client_update_required` and `min_version: "2.0.0"`. Only requests that pass reach `buildDeliveryBundle` in `design-tool/lib/api/buildDeliveryBundle.ts`, which adds `allow_highlighting: true` when the assessment flag is on and `clientSupportsHighlighting(clientVersion)` is true. The route passes the same header value through.

```mermaid
flowchart TD
    A[GET assessments/id/delivery] --> G{requireStudentOrPractice: version header 2.0.0 or later?}
    G -- missing, unreadable or below 2.0.0 --> R[409 client_update_required, min_version 2.0.0]
    G -- yes --> B{allow_highlighting on?}
    B -- no --> N[bundle has no allow_highlighting key]
    B -- yes --> C{clientSupportsHighlighting on the header value?}
    C -- no --> N
    C -- yes --> Y[bundle carries allow_highlighting true]
    A --> D{requiredClientUpgrade for item types and features}
    D -- too old for an item type or calculator --> E[409 client_update_required]
```

Two rules in `design-tool/lib/items/clientSupport.ts` keep the highlighting field's own floor separate from the item-type gate. `MIN_CLIENT_VERSION_FOR_HIGHLIGHTING` is `"2.0.0"`, and `clientSupportsHighlighting` returns true only when the header parses and is at least that version. `requiredClientUpgrade`, which the delivery route calls, reads `MIN_CLIENT_VERSION_FOR_TYPE` and `MIN_CLIENT_VERSION_FOR_FEATURE` (the graphing calculator and stimulus graphs). It never reads the highlighting floor. The comment in that file records decision H-1 from the design note: the highlighting field does not refuse anyone, because a refusal would block students while the fleet updates.

The two floors interact. Because the student-plane guard already refuses everything below 2.0.0, every request that reaches the builder carries a 2.0.0-or-later version, so the builder's version check always passes for served requests. The check still matters as defence in depth, and it would decide the field if the student-plane floor were ever lowered. The H-1 "never refuse" rule describes the highlighting field and the item-type gate, not the student plane: a client below 2.0.0 receives no bundle at all, and so never sees the tool. Changing the highlighting field to refuse older clients would be a deploy-only change of the kind the design note describes; it is not needed for the current behaviour.

On the wire, `DeliveryBundleSchema` in `packages/schema/src/delivery.ts` declares `allow_highlighting` as optional, and its comment states the same gate. The teacher bundle `ItemBundleSchema` in `packages/schema/src/items.ts` also declares it optional, as described in [wire formats](../architecture/wire-formats.md#two-bundles-adr-0016).

## Teacher bundle, import and Duplicate

- **Export** (`design-tool/lib/api/exportBundle.ts`) writes `allow_highlighting: true` only when the flag is on, so older bundles stay byte-stable.
- **Import** (`design-tool/lib/api/importBundle.ts`) reads `bundle.allow_highlighting ?? false`, so an absent field means off.
- **Duplicate** (`design-tool/lib/api/duplicateAssessment.ts`) copies through the same export and import path, so the copy keeps the flag without any explicit handling. Its follow-up settings update copies description, time limit, clipboard, LLM authoring and period settings, and does not list `allow_highlighting`. See [assessment lifecycle](assessment-lifecycle.md#duplicate).
- The teacher's interactive preview (`design-tool/lib/preview/interactive/bundle.ts`) emits `allow_highlighting: true` whenever the flag is on. It applies no client-version check, because it is a teacher-side preview and not a student delivery.

## Client page (SecureTest)

The page half lives in the script that `AssessmentPage.swift` builds, and it is wired only when the bundle says so. `ALLOW_HIGHLIGHTING` is `BUNDLE.allow_highlighting === true`; when it is absent or false there is no `st-highlightable` class, no listener and no button, which keeps the page exactly as before. The client does not read the version itself; the `X-SecureTest-Version` header it sends on every request (covered by `APIClientTests`, `testRequestsCarryTheClientVersionWhenGiven`) is what the server checks.

- **Mouse marking (slice 2).** A non-empty selection that starts and ends inside one opted-in passage (a stimulus or source body) shows one floating "Highlight" button (`hlButton`, `hlFromSelection`, `.st-highlight-button`). Pressing it calls `hlApply`, which wraps the text in `mark.st-mark` elements through `hlWrap`. Clicking a mark removes it (`hlMarkClicked`), and "Clear highlights" removes that passage's marks (`hlClearAll`). Marks never cross a blank line (`hlWrapText`), and rendered math is wrapped whole, never split inside KaTeX (`hlIsMath`).
- **Sentence cursor (slice 3).** Each highlightable passage with text gets a "Highlight mode" toggle above it (`hlPlaceToggle`). Entering the mode (`hlEnterMode`) focuses the first sentence. Arrow keys, Home and End move by sentence (`hlModeKey`), Space marks the current sentence or removes its marks when fully marked, and Escape leaves the mode (`hlLeaveMode`). Sentence boundaries come from `hlSplitSentences`, and VoiceOver hears each move through one polite live region (`hlAnnounce`). The keys the mode uses stop at the passage, and every other key passes through.
- **Nothing persists.** Marks are DOM state only. No bridge message carries them, nothing is stored, and the copy rule still comes from `ALLOW_CLIPBOARD` ([lockdown and security](../client/lockdown-and-security.md)). The sentence cursor implements keyboard model (b), as the source comments date it (2026-10-14).

The behaviours are pinned in `client/SecureTestCore/Tests/SecureTestCoreTests/RendererHighlightTests.swift`: the flag gate (`testFlagAbsentOrFalseChangesNothing`, `testFlagOnOptsInPassagesAndNothingElse`), mark wrapping across blank lines and formulas (`testASelectionAcrossABlankLineMakesOneMarkPerParagraph`, `testAFormulaTouchedByTheSelectionIsWrappedWhole`), removal and clear (`testClickingAMarkRemovesItAndNormalizesTheText`, `testClearHighlightsRemovesEveryMarkOfThatPassage`), page-turn persistence (`testMarksSurvivePageTurnsOnAnOwnPagePassage`), the sentence cursor (`testSentenceSplitting`, `testSpaceMarksExactlyTheSentenceAndSpaceAgainRemovesIt`, `testEscapeLeavesTheModeAndReturnsToTheToggle`), no posting (`testMarkingRemovingAndClearingPostNothing`, `testKeyboardMarkingPostsNothing`), and AA contrast for every mark pair (`testEveryContrastSetDefinesAMarkPairAtAA`).

## Tests and focused checks

- `design-tool/test/passage-highlighting-api.test.ts` covers the setting on create and PATCH, the publish-lock behaviour (editable while published, with no-op changes still refused), a non-boolean returning 400, the bundle field, the export, import and Duplicate round trip, and the pure `clientSupportsHighlighting` cases (2.0.0, 2.1, 10.0.0 yes; 1.6.3, absent, garbage no). The whole file requires the test database, because its top-level `beforeAll` checks for it.
- `design-tool/test/delivery-api.test.ts`, describe "passage highlighting on the wire", has four cases: on with 2.0.0 returns the flag; on with 1.6.3, on with no header, and off with 2.0.0 each expect a 200 with no field. Those first two lower-version expectations predate the student-plane floor, which now refuses such requests before the builder runs. They should be reconciled with `design-tool/test/working-time-lockdown.test.ts` ("F32: the student plane serves only a 2.0.0+ client"), which asserts the 409 `client_update_required` with `min_version: "2.0.0"` for a missing, `1.6.2` or unknown version.

Narrow check: `cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/passage-highlighting-api.test.ts`. Run `delivery-api.test.ts` and `working-time-lockdown.test.ts` as well when the gate in `buildDeliveryBundle.ts` or `requireSession.ts` changes.

## Change guidance

- Adding a server-side field that mirrors this flag: update the Zod body in `lib/api/assessments.ts`, the publish-lock key set in `requireDraft.ts`, export and import, and the schema. Then update the wire-format and client rows in the wiki.
- Refusing older clients for highlighting instead of omitting the field: add a 409 entry to the server's client-support table in `lib/items/clientSupport.ts`, the same way `MIN_CLIENT_VERSION_FOR_TYPE` works. Note that the student-plane guard already refuses everything below 2.0.0, so a highlighting-specific refusal only matters if that floor is lowered.
- Changing the student-plane floor (`MIN_STUDENT_PLANE_CLIENT_VERSION` in `requireSession.ts`) changes what every student route accepts, not only passage highlighting. Check the highlighting gate and the item-type and feature floors together.
- Changing the client page: keep highlights out of the response and bridge channels, and keep copy governed by the clipboard rule. The locked-page constraints (`user-select` and `ALLOW_CLIPBOARD`) are covered from the client side in [lockdown and security](../client/lockdown-and-security.md). The client page's own structure is in the [client overview](../client/overview.md).
- The design note's other keyboard options (VoiceOver selection, mouse only) are not shipped. The sentence cursor is the shipped keyboard model.
- The 2.0.0 floor is enforced on the server. The client reads the flag from the bundle and has no version check of its own, so the `X-SecureTest-Version` header it sends is what decides whether a build receives a bundle, and then whether it receives the tool.
