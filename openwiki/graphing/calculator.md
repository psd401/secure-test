---
type: Feature Setting
title: Test calculator
description: How a test's calculator_mode and calculator_preset settings, the per-question no_calculator mark, the delivery bundle's calculator object, the 2.0.0 refusal and the publish lock make one calculator available in the macOS SecureTest page, and why the calculator's state never reaches a response or a score.
tags: [calculator, graphing, assessment-settings, delivery, scoring]
openwiki:
  roles: [domain, delivery]
  change_kinds: [feature-setting, public-api, client-gate]
  source_paths: [design-tool/db/schema.ts, design-tool/lib/api/buildDeliveryBundle.ts, design-tool/lib/api/assessments.ts, packages/graphing/src/ui/presets.ts, client/SecureTestCore/Sources/SecureTestCore/AssessmentPageCalculator.swift, client/SecureTestCore/Sources/SecureTestCore/GeneratedGraphing.swift]
  symbols: [calculator_mode, calculator_preset, no_calculator, calculatorFunctions, calculatorForPage, PRESETS, presetFor, requiredClientUpgrade]
  test_paths: [design-tool/test/calculator-api.test.ts, design-tool/test/delivery-api.test.ts, design-tool/test/calculator-help-page.test.ts, client/SecureTestCore/Tests/SecureTestCoreTests/GraphingScriptTests.swift]
  invariants:
    - calculator_mode is one of none, four_function, scientific or graphing, and calculator_preset is full or state_wa; the database CHECK constraints refuse anything else.
    - A calculator is emitted in the delivery bundle only when calculator_mode is not none, and only to clients 2.0.0 or later; older clients get 409 update required.
    - Changing calculator_mode or calculator_preset on a Published assessment returns 409, because the calculator changes what is measured. Highlighting is the exception.
    - "Each item's no_calculator mark is a per-question switch; on a page holding such an item the calculator is closed and disabled."
  validation_commands: ["cd design-tool && $TESTDB bun test test/calculator-api.test.ts"]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-4c14fd6209229dc9b38dd51a
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift
  - id: openwiki-source-2c11309b9531ccebf827f9aa
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentPageCalculator.swift
  - id: openwiki-source-b8c283b309b43698120df767
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/GraphingScriptTests.swift
  - id: openwiki-source-3158f27726ddb6ef794da512
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/delivery/route.ts
  - id: openwiki-source-b5bb520bf9d57597a4bb8a6a
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/route.ts
  - id: openwiki-source-8a133430f5c22411f4c74041
    resource: repo://design-tool/app/dashboard/%5Bid%5D/SettingsTab.tsx
  - id: openwiki-source-f59f851893e1ce70df1b26c8
    resource: repo://design-tool/db/migrations/0063_calculator_setting.sql
  - id: openwiki-source-8f31aca9dd6f315657e14763
    resource: repo://design-tool/db/schema.ts
  - id: openwiki-source-bace63c3102f35c2e4b74494
    resource: repo://design-tool/lib/api/assessments.ts
  - id: openwiki-source-a66e140714d7bb300233728b
    resource: repo://design-tool/lib/api/buildDeliveryBundle.ts
  - id: openwiki-source-6ce77eeafff3d3f3315e3351
    resource: repo://design-tool/lib/api/deliveryItem.ts
  - id: openwiki-source-d64abb3ed56d2789ff50f50e
    resource: repo://design-tool/lib/api/exportBundle.ts
  - id: openwiki-source-a5b89bee1e24a2df2335e30d
    resource: repo://design-tool/lib/api/importBundle.ts
  - id: openwiki-source-b6b6142610786a17278802a1
    resource: repo://design-tool/lib/api/items.ts
  - id: openwiki-source-af99a3708adfe5c197ca26d9
    resource: repo://design-tool/lib/api/requireDraft.ts
  - id: openwiki-source-57ece5d50d458a6d7181322b
    resource: repo://design-tool/lib/api/requireSession.ts
  - id: openwiki-source-50f162b6a27b8e5830b1b146
    resource: repo://design-tool/lib/items/clientSupport.ts
  - id: openwiki-source-8d9451ce8fde1239349f08ad
    resource: repo://design-tool/lib/scoring/auto.ts
  - id: openwiki-source-73baefd7ed3961a882e3db29
    resource: repo://design-tool/lib/scoring/maxPoints.ts
  - id: openwiki-source-b23ed7946708e21480baf456
    resource: repo://design-tool/test/calculator-api.test.ts
  - id: openwiki-source-0805a26e8e9b2441f75518a2
    resource: repo://design-tool/test/calculator-help-page.test.ts
  - id: openwiki-source-3d43605c70a7718d8a193116
    resource: repo://design-tool/test/delivery-api.test.ts
  - id: openwiki-source-1ad660de3340f3494a01416b
    resource: repo://packages/graphing/scripts/build-page.ts
  - id: openwiki-source-10ea388a336655660bcf1dc8
    resource: repo://packages/graphing/src/page.ts
  - id: openwiki-source-fc1dc04487368f5ea89ccd37
    resource: repo://packages/graphing/src/server.ts
  - id: openwiki-source-f5e259de06b55dd4a3243b07
    resource: repo://packages/graphing/src/ui/calculator.ts
  - id: openwiki-source-0a573a5932a3c5a0c0c626b1
    resource: repo://packages/graphing/src/ui/help.ts
  - id: openwiki-source-5525a202c1e81b060dec7ef5
    resource: repo://packages/graphing/src/ui/presets.ts
  - id: openwiki-source-a0357cb61e93d4caa33a1c10
    resource: repo://packages/graphing/src/ui/state.ts
  - id: openwiki-source-5ae56aca726867530f882ed3
    resource: repo://packages/schema/src/items.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# Test calculator

A teacher chooses one calculator for a whole test, and every student gets that same calculator in the macOS SecureTest page. The calculator is a tool, not an answer: nothing the student types into it is stored, posted or scored. This page covers the settings, the delivery gate, the per-question mark, the client panel and its lifecycle, and the scoring-neutral boundary. The package and its gating are described in [graphing overview](overview.md); the panel's internal modules are in [calculator and graph UI modules](calculator-ui.md). Graph answers and stimulus graphs are separate features in [graph items](graph-items.md).

## Settings

Two columns on `assessments`, declared in `design-tool/db/schema.ts` and added by migration `0063_calculator_setting.sql`:

- `calculator_mode`: `none` (default), `four_function`, `scientific` or `graphing`.
- `calculator_preset`: `full` (default) or `state_wa`. The preset is the Washington (WCAP) state-test configuration.

The database CHECK constraints refuse any other value. The API takes both in `design-tool/lib/api/assessments.ts`: a create body that omits them gets `none` and `full`, and an unknown value in a PATCH is a 400 (`calculator-api.test.ts`, "unknown values are a 400").

`packages/graphing/src/ui/presets.ts` (`PRESETS`, read through `presetFor`) defines what each preset takes away:

- `graphing` and `scientific` with `state_wa` start in degrees and disable reciprocal and hyperbolic trig, advanced statistics and geometry.
- `scientific` with `state_wa` also turns off function definitions.
- `four_function` with `full` disables every function group (its keypad is the arithmetic keys with √ shown).
- `four_function` with `state_wa` also disables the miscellaneous group (square root, absolute value, sign), so the keypad shows a fraction key in place of √.

The file records that the state-test configuration must be re-checked each school year.

### Publish lock

Both fields count as measurement settings. In `design-tool/app/api/assessments/[id]/route.ts`, a PATCH to a Published assessment is accepted only if it is an unlock or a feedback-settings change, and `isFeedbackSettingsOnlyPatch` in `design-tool/lib/api/requireDraft.ts` admits only `student_feedback`, `answers_release` and `allow_highlighting`. Any calculator field that differs from the stored value therefore returns 409 `assessment_published_editing_locked`. A PATCH that repeats the unchanged calculator values alongside an allowed field such as `allow_highlighting` still succeeds. The general lock rules are in [assessment lifecycle](../design-tool/assessment-lifecycle.md).

## Per-question mark

`no_calculator` is a per-item switch stored in the item's config. The item PATCH route in `design-tool/lib/api/items.ts` sets it from the request body and keeps it when the field is omitted. The delivery layer emits it only when the test has a calculator to hide (`hasCalculator` in `design-tool/lib/api/deliveryItem.ts`), so a test with `none` never carries the mark.

The client honours the mark only in the paged layout. The pager in `client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift` calls `calculatorForPage(page.items)` every time a page is shown. That function sets `calcBlocked`, closes the panel if it is open, and disables the button with the label "No calculator on this question". Turning to an unmarked page enables the button again. In the scrolling layout nothing calls `calculatorForPage`, so the mark has no effect; the settings tab shows a note in that case ("That only takes effect when students see one question at a time").

## Export, import and Duplicate

The setting and the marks travel with a test. `design-tool/lib/api/exportBundle.ts` writes `calculator: { mode, preset }` only when the mode is not `none`, and writes `no_calculator` on each marked item. `design-tool/lib/api/importBundle.ts` reads an absent `calculator` as `none` and `full`. `calculator-api.test.ts` checks that export, import and Duplicate keep both the setting and the mark.

## Delivery

`buildDeliveryBundle` (`design-tool/lib/api/buildDeliveryBundle.ts`) adds `calculator: { mode, preset }` only when the mode is not `none`. Two checks keep a calculator away from an old client, and the first one decides in practice. `requireStudentOrPractice` in `design-tool/lib/api/requireSession.ts` runs before the delivery route does anything else, and refuses every request whose `X-SecureTest-Version` is missing, unreadable or below `MIN_STUDENT_PLANE_CLIENT_VERSION` (`2.0.0`) with 409 `client_update_required` and `min_version: "2.0.0"`. A client below 2.0.0 therefore never reaches the bundle, for a calculator test or any other. The route also passes the bundle's calculator to `requiredClientUpgrade` as a feature; `MIN_CLIENT_VERSION_FOR_FEATURE` in `design-tool/lib/items/clientSupport.ts` gives `calculator` the minimum `2.0.0`, so the same 409 would apply to a calculator test if that floor were ever set lower than the student-plane floor. Unlike highlighting, which an old client simply does not receive, a calculator is never silently dropped, because it is part of what the test measures.

Because the version gate runs first, a request refused for the version records no join, runs no working-clock tick and uses no rejoin approval. A request from a 2.0.0 client runs the join and clock steps before the bundle is built, and the calculator feature check never refuses it. The "graphing calculator on the wire" block in `design-tool/test/delivery-api.test.ts` covers a `graphing` test with client 2.0.0 (bundle delivered, marked item carries `no_calculator`), 1.6.3 (409), a missing header (409), and a `none` test (no `calculator` key, older client still served by the bundle's other rules). The `requiredClientUpgrade` cases in `design-tool/test/calculator-api.test.ts` check the feature floor directly.

```mermaid
sequenceDiagram
  participant S as SecureTest client
  participant D as delivery route
  participant G as requireStudentOrPractice
  participant B as buildDeliveryBundle
  S->>D: GET delivery with version header
  D->>G: check session and X-SecureTest-Version
  alt header missing, unreadable or below 2.0.0
    G-->>S: 409 client_update_required, min_version 2.0.0
  else
    G-->>D: session accepted
    D->>B: build bundle for attempt
    alt calculator_mode is none
      B-->>D: no calculator key
    else calculator_mode set
      B-->>D: calculator with mode and preset
    end
    D-->>S: bundle
    S->>S: AssessmentPageCalculator adds Calculator button
  end
```

Caption: the delivery route's gate for a test with a calculator. The version check runs before the bundle is built, so a client that cannot draw the calculator is never sent the test.

## Client

- `AssessmentPageCalculator.swift` reads `BUNDLE.calculator` once. A missing, malformed or unknown-mode value gives `null`, and then the calculator adds nothing: no Calculator button, no calculator style and no calculator engine call. The stimulus graphs and graph-answer boards draw on their own path. When `CALCULATOR` is present, `AssessmentPage.swift` appends a "Calculator" button to the body after the pages are built (`buildCalculatorButton`).
- The panel is built and the engine is called on the first open, not at page load. `openCalculator` creates the panel and, on first use, `mountCalculator` calls `__secureTestGraphing()` and mounts the graphing UI with the bundle's mode and preset. Degrees default to the preset's setting unless the bundle says otherwise.
- The engine is `graphingScript` in `GeneratedGraphing.swift`. It is generated from `packages/graphing/src/page.ts` by `packages/graphing/scripts/build-page.ts` and must not be edited by hand. `GraphingScriptTests` pins its shape: one dormant function, no `</`, no `eval` or `new Function`, and a fixed count of `innerHTML` assignments in MathLive's markup.
- The calculator's page glue is spliced into `AssessmentPage.rendererScript` as `calculatorFunctions`, so the served renderer carries the same code ([signed renderer delivery](../client/signed-renderer.md)).

## State and lifecycle

The calculator's state lives only in the mounted page: the expression rows, their colours and slider ranges, the angle mode and the graph's viewport (`CalcState` in `packages/graphing/src/ui/state.ts`). `mountGraphing` in `packages/graphing/src/ui/calculator.ts` has an `onChange` hook, but the test page passes none, so `save()` is never sent anywhere and the state is never written to storage.

```mermaid
stateDiagram-v2
  [*] --> Unbuilt
  Unbuilt --> Open: first open builds panel and mounts engine
  Open --> Closed: close button or Escape
  Closed --> Open: Calculator button
  Open --> Disabled: page with no_calculator question
  Closed --> Disabled: page with no_calculator question
  Disabled --> Closed: page without the mark
```

Caption: the panel's lifecycle inside one page load. Closing only hides the panel, so the rows and the view survive page turns and reopening. Reloading the page, relaunching the app or resuming the sitting starts again from an empty calculator, because nothing is stored.

## Scoring neutrality

The calculator is scoring-neutral: it changes what a student may compute with, not how an answer is scored.

- Calculator state never enters a response. The calculator panel posts nothing: its mount passes no change handler. Graph answers, which are drawn on separate boards, post through the generic answer channel as their own item type with their own response shape. The bundle's `calculator` object (`CalculatorSettingSchema` in `packages/schema/src/items.ts`, also used by `delivery.ts`) is delivery content only, and no response schema carries a calculator field.
- Scoring code in `design-tool/lib/scoring` reads no calculator setting or mark. Its only calculator-related lines concern the graph answer type.
- Because the setting is scoring-neutral mechanically but still changes what is measured, it is locked once a test is Published and refused below client 2.0.0. The lock and the gate are the product decisions; scoring code does not need to know about them.

## Change guidance

- A new mode or preset must be added in four places kept identical: the CHECK constraint and a migration (`design-tool/db/schema.ts`, `db:generate`), the API validation in `assessments.ts`, the `PRESETS` table and `Mode` type in `presets.ts`, and the `calculatorFunctions` mode check in the client. The delivery schema (`CalculatorSettingSchema` in `packages/schema`) also has to accept it.
- Help text follows the mode. `helpSections` in `packages/graphing/src/ui/help.ts` (re-exported by `packages/graphing/src/server.ts`) builds the in-calculator help, and `design-tool/test/calculator-help-page.test.ts` checks that every line also appears on `/help.html`. Update the teacher page when a mode's help changes.
- Do not relax the publish lock for these fields. A change to calculator settings alters the measurement.
- Any change under `packages/graphing/src` needs `GeneratedGraphing.swift` regenerated by `build-page.ts`, and `GraphingScriptTests` checks the result.
- Focused checks: `calculator-api.test.ts`, the "graphing calculator on the wire" block in `delivery-api.test.ts`, `calculator-help-page.test.ts` and `GraphingScriptTests`.
- `design-tool/scripts/hand-run-calculator.ts` is a developer tool, not product runtime. It accepts only a local server URL, needs a local database that already holds the demo roster, and creates sittings for hand-testing the client. It is not part of the delivery path above.
