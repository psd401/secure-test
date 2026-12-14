---
type: Testing Guide
title: Testing and validation across the monorepo
description: How tests are organised across the design tool (bun test, with Postgres-backed API, scoring, rubric and attempt-event suites), the shared TypeScript packages (schema, markup, graphing, renderer), and the Swift SecureTestCore package, with the narrowest validation command per area, which suites need DATABASE_URL, and the cross-language drift tests that keep the server and the client in agreement.
tags: [testing, bun, swift, postgres, validation, drift-tests, ci, scoring, rubric, docker]
openwiki:
  roles: [testing]
  change_kinds: [testing, validation]
  source_paths:
    - .github/workflows/ci.yml
    - design-tool/bunfig.toml
    - design-tool/package.json
    - design-tool/Dockerfile
    - design-tool/scripts/docker-entrypoint.mjs
    - design-tool/lib/rubric/allOrNothing.ts
    - design-tool/lib/observability/rubricShape.ts
    - design-tool/lib/observability/attemptEvents.ts
    - design-tool/lib/ai/essayScorer/scoreCore.ts
    - design-tool/components/app/ScoreEssaysWithAiControl.tsx
    - packages/schema/package.json
    - packages/renderer/package.json
    - design-tool/test/bridge-limits.test.ts
    - design-tool/scripts/generate-delivery-fixture.ts
    - client/SecureTestCore/Package.swift
  test_paths:
    - design-tool/test/items-api.test.ts
    - design-tool/test/bridge-limits.test.ts
    - design-tool/test/roster-fixture-synthetic-ids.test.ts
    - design-tool/test/access-enforcement.test.ts
    - design-tool/test/markup-golden.test.ts
    - design-tool/test/all-or-nothing-warning.test.ts
    - design-tool/test/attempt-events.test.ts
    - design-tool/test/docker-entrypoint.test.ts
    - design-tool/test/essay-scorer.test.ts
    - design-tool/test/rubric-shape.test.ts
    - design-tool/test/score-essays-with-ai-control.test.tsx
    - client/SecureTestCore/Tests/SecureTestCoreTests/BridgeChecksTests.swift
  invariants:
    - Design-tool route suites refuse to run unless DATABASE_URL contains secure_test_design_tool_test, because they truncate tables between tests.
    - packages/schema is consumed through dist, so rebuild it after editing src before running consumer checks.
    - bridge-limits.test.ts reads the Swift BridgeLimits source and fails when it drifts from the TypeScript constants.
    - CI runs only on pull requests and does not run the Swift test suites or the app build.
  validation_commands:
    - cd design-tool && bun test test/bridge-limits.test.ts
    - cd client/SecureTestCore && swift test --filter BridgeChecksTests
verified:
  - by: openwiki/0.9.0
    at: 2026-12-14T08:03:58.388Z
sources:
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-8f069d60cb6d184d723fd572
    resource: repo://client/SecureTestCore/Package.swift
  - id: openwiki-source-d57f018c2dacf55640e3075b
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AttemptEventReporter.swift
  - id: openwiki-source-20f68e802498e1ee08b29372
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/BridgeChecks.swift
  - id: openwiki-source-4069259317320bdb6554e357
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/AssessmentLockdownTests.swift
  - id: openwiki-source-e133dcc072aee55999f22bd0
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/BridgeChecksTests.swift
  - id: openwiki-source-befd7e6d03b6c4e4b8119ac8
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/RendererHarness.swift
  - id: openwiki-source-ca408786e0585aa452fd3ae9
    resource: repo://client/SecureTestCore/Tests/SecureTestCoreTests/SimulatedLockdownSlowTests.swift
  - id: openwiki-source-820108d931cf55ae3d2b0fd7
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/items/%5BitemId%5D/route.ts
  - id: openwiki-source-63c871b44bd1459932ce3845
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/events/route.ts
  - id: openwiki-source-5f8f3bb51cf7c0083f83b11f
    resource: repo://design-tool/bunfig.toml
  - id: openwiki-source-aa0fac120ab39e9616fd30fe
    resource: repo://design-tool/components/app/ScoreEssaysWithAiControl.tsx
  - id: openwiki-source-8f31aca9dd6f315657e14763
    resource: repo://design-tool/db/schema.ts
  - id: openwiki-source-95a0a89dab6ceba7795f3a0e
    resource: repo://design-tool/Dockerfile
  - id: openwiki-source-7edcc68d24e9d8f5814351c2
    resource: repo://design-tool/lib/ai/essayScorer/scoreCore.ts
  - id: openwiki-source-4eb30e9b8c88295d6a27f513
    resource: repo://design-tool/lib/observability/attemptEvents.ts
  - id: openwiki-source-a2b6b944162a0d4717c1982e
    resource: repo://design-tool/lib/observability/rubricShape.ts
  - id: openwiki-source-489fd7743160b79d1730a802
    resource: repo://design-tool/lib/rubric/allOrNothing.ts
  - id: openwiki-source-5f2e5029e5fadcba1aafcca6
    resource: repo://design-tool/lib/scoring/aiScoreResponse.ts
  - id: openwiki-source-bf7d64c7db42584b2a8a251b
    resource: repo://design-tool/scripts/docker-entrypoint.mjs
  - id: openwiki-source-db964be9c7e4b98b8d3eab52
    resource: repo://design-tool/scripts/generate-delivery-fixture.ts
  - id: openwiki-source-259cc77b410dbfb3a629914d
    resource: repo://design-tool/test/access-enforcement.test.ts
  - id: openwiki-source-874786b80f665bdc5a06e8df
    resource: repo://design-tool/test/all-or-nothing-warning.test.ts
  - id: openwiki-source-02d8d044068884961efa6c45
    resource: repo://design-tool/test/attempt-events-api.test.ts
  - id: openwiki-source-c34234d845ce668053ed96b6
    resource: repo://design-tool/test/attempt-events.test.ts
  - id: openwiki-source-21c576fb9287e009fcf89f5b
    resource: repo://design-tool/test/bridge-limits.test.ts
  - id: openwiki-source-a09704cfcbe87303ef53a398
    resource: repo://design-tool/test/client-support.test.ts
  - id: openwiki-source-053d7fbcef26c636b2577c85
    resource: repo://design-tool/test/docker-entrypoint.test.ts
  - id: openwiki-source-2bf84582a827862bee72ee9f
    resource: repo://design-tool/test/essay-scorer.test.ts
  - id: openwiki-source-3964a233ef5b953f94209027
    resource: repo://design-tool/test/graph-item.test.ts
  - id: openwiki-source-b7fac0d88b979078ce9258ad
    resource: repo://design-tool/test/items-api.test.ts
  - id: openwiki-source-5d0c6a3914851e1627815449
    resource: repo://design-tool/test/markup-golden.test.ts
  - id: openwiki-source-ec56f1f14f99b3a995012730
    resource: repo://design-tool/test/roster-fixture-synthetic-ids.test.ts
  - id: openwiki-source-f1ced6b7680b098a29138fe4
    resource: repo://design-tool/test/rubric-shape.test.ts
  - id: openwiki-source-09da76125c6fc506638ada88
    resource: repo://design-tool/test/score-essays-with-ai-control.test.tsx
  - id: openwiki-source-c3ab934fdc80f91abd7401a4
    resource: repo://design-tool/test/seed-essays.test.ts
  - id: openwiki-source-7a71861be508786e70e1cc31
    resource: repo://design-tool/test/setup/timeout.ts
  - id: openwiki-source-a9f86aba965687a811e9c2ec
    resource: repo://design-tool/test/start-screen.test.ts
  - id: openwiki-source-aee7cc73d58724fe0315d889
    resource: repo://design-tool/test/time-zone.test.ts
  - id: openwiki-source-653bf14b78474b7476bcac94
    resource: repo://packages/graphing/package.json
  - id: openwiki-source-626ad9e7745d8bf8c62b58ac
    resource: repo://packages/markup/package.json
  - id: openwiki-source-44092662951261f98f206b13
    resource: repo://packages/renderer/package.json
  - id: openwiki-source-bc56f63b7673258136a9b4c5
    resource: repo://packages/renderer/scripts/extract-swift.ts
  - id: openwiki-source-1cf5ade413733fbc3bf06ed4
    resource: repo://packages/renderer/test/extract.test.ts
  - id: openwiki-source-99bf6c42b75559b17219342f
    resource: repo://packages/schema/package.json
generated: { by: "openwiki/0.9.0", at: "2026-12-14T08:03:58.388Z" }
---

# Testing and validation

The monorepo has three test stacks: the design tool's `bun test` suites, which include real Postgres-backed API suites; the shared TypeScript packages, each with its own `bun test` suite; and the Swift `SecureTestCore` package, run with `swift test`. Run only the stack that owns your change. The root `package.json` defines no test script, so there is no aggregate command.

| Stack | Runner | Location | Needs |
|---|---|---|---|
| Design tool | `bun test`; `design-tool/bunfig.toml` sets `root = "test"` | `design-tool/test/*.test.ts` and `*.test.tsx` | Postgres for the API, scoring, rubric, attempt-event and other DB-backed suites; pure UI and entrypoint suites need nothing |
| Shared schema | `bun test` (`packages/schema/package.json`) | `packages/schema/test/` (`delivery`, `items`, `macros`, `responses`, `scoring-method`) | `bun run build` first, because consumers import `dist` |
| Markup grammar | `bun test` and `bun run typecheck` | `packages/markup/test/` (`markup.test.ts`, golden fixtures, fuzz helper) | Nothing; the design tool's `test/markup-golden.test.ts` runs the same fixtures against both renderers ([markup grammar](../architecture/markup-grammar.md)) |
| Graphing | `bun run typecheck` and `bun test` | `packages/graphing/test/` (parser, analysis, format, stimulus and UI-pure suites) | Nothing |
| Renderer | `bun run build` and `bun test` | `packages/renderer/test/` (manifest, keys, verify, extract) | Nothing; the build stamps the manifest from `HEAD` |
| macOS client | `swift test` | `client/SecureTestCore/Tests/SecureTestCoreTests/` | macOS toolchain; no Xcode UI or window server |

The `bunfig.toml` root matters. Without it, `bun test` also discovers the CDK image-asset staging copies under `infra/cdk.out`, whose duplicated tests double-run and fail. The same file also preloads `test/setup/timeout.ts` before every test file, which raises the default per-test timeout to 15 seconds because DB-backed suites ran past Bun's 5-second default on CI.

## Design tool suites

- **Route tests import handlers directly.** A suite such as `test/items-api.test.ts` calls the exported `GET` and `POST` handlers from `app/api/**/route.ts` with a `Request`. It mocks `next/headers` and `lib/auth/session` with `mock.module` to choose the caller, and it talks to a real Postgres database. Each suite's `beforeAll` throws unless `DATABASE_URL` contains `secure_test_design_tool_test`, and its `afterEach` truncates the tables with `cascade`. Never point these suites at a development database.
- **`mock.module` is process-wide.** It replaces a module for the whole `bun test` run, so a partial mock must spread the real module, as `test/start-screen.test.ts` does with `...navigationMod`. A bare factory breaks the suites that run after it. `items-api.test.ts` and `essay-scorer.test.ts` follow the same pattern, spreading the real `next/headers` and session modules.
- **Setup.** Create and migrate the test database once: `createdb secure_test_design_tool_test`, then run `bun run db:migrate` with `DATABASE_URL` pointing at it (see [data model](../design-tool/data-model.md)).
- **Provider seams.** Provider modules are tested with staged fake clients (for example `bedrock-provider`, `anthropic-provider`, `s3-provider`, `storage-provider`), so no cloud call is made. See [AI and safeguarding](../design-tool/ai-and-safeguarding.md) and [integrations](../design-tool/integrations.md) for the factories under test.
- **Access guards are structural.** `test/access-enforcement.test.ts` enumerates the route files under `app/api` and `app/preview` from disk, requires at least 60 routes, and classifies every teacher route. A route that addresses an owned row must import from `lib/api/access`, or go through a named shared loader (for example `loadResponseChain`), or appear in an exemption map with a stated reason. Student routes must gate through `requireStudentOrPractice`. The test also fails when a route mentions `owner_sub` outside a list-scope or insert allowlist, or builds its own 403 for a row it cannot reach. A new route that skips the helpers fails the day it lands. `test/auth-role-enforcement.test.ts` makes the same check for the role gate. See [auth and access](../design-tool/auth-and-access.md).
- **UI tests** (`*.test.tsx`) render static markup and test pure copy functions. There is no DOM or testing-library harness, so clicks are checked by hand.
- **Synthetic roster guard.** `test/roster-fixture-synthetic-ids.test.ts` fails when roster fixtures or `test/helpers/roster.ts` contain a 7- or 9-digit run that is not a repeated single digit, the shape of a real PowerSchool student number or SSID. Keep test data synthetic ([roster](../design-tool/accommodations-and-roster.md)).
- **Time zone.** `test/time-zone.test.ts` pins `DISPLAY_TIME_ZONE` to `America/Los_Angeles` and asserts typed-in times as absolute instants, so it must pass under any `TZ`. Run it again with `TZ=Asia/Tokyo` after changing `lib/timeZone.ts`.
- **Operations helpers** have unit tests too, including `docker-entrypoint.test.ts` (covered in the next section), `delete-stored-upload.test.ts`, `log.test.ts` and `server-error-record.test.ts`. See [deployment and observability](../operations/deployment-and-observability.md).
- **Measurement scripts are not tests.** `design-tool/scripts/compare-pdf-import.ts` and `design-tool/scripts/hand-run-calculator.ts` are hand-run tools for model output and manual checks. Do not treat them as ordinary validation (see [PDF import](../design-tool/pdf-import.md#change-guidance)).

## Scoring, rubric, entrypoint and attempt-event suites

These suites were added for AI essay scoring, rubric checks, the container entrypoint and the attempt-event report. Each file's own `beforeAll` is a file-level hook, so when a file calls the test-database guard, every test in that file needs `DATABASE_URL`, including its pure tests.

| Suite | What it pins | Needs `DATABASE_URL` |
|---|---|---|
| `test/all-or-nothing-warning.test.ts` | The editor's warning for AI or hybrid essays with an all-or-nothing criterion, and the `AllOrNothingNote` markup | No |
| `test/score-essays-with-ai-control.test.tsx` | The "Score written answers with AI" control: disabled states, the request pool, the outcome tally, summary and rubric-mismatch copy | No |
| `test/docker-entrypoint.test.ts` | The container entrypoint's modes and boot migration, and that the Dockerfile builds and copies every mode's script | No; it spawns `node` and reads `design-tool/Dockerfile` |
| `test/essay-scorer.test.ts` | Score validation and reconciliation, the single-point ladder, the mock scorer and the score-ai route | Yes |
| `test/rubric-shape.test.ts` | Rubric shape flags and all-or-nothing detection, and the read-only rubric-shape report | Yes |
| `test/attempt-events.test.ts` | The attempt-events one-off report: session-code normalisation, gap summaries, redaction and the read-only read | Yes |
| `test/items-api.test.ts` | Items CRUD, reorder, export and the publish lock on item routes | Yes |

<!-- openwiki: broken internal link [../design-tool/rubric-fit-and-all-or-nothing.md] file "../design-tool/rubric-fit-and-all-or-nothing.md" does not exist. Fix the href or restore the target, then delete this comment. -->
- **All-or-nothing warning.** `allOrNothingWarning` returns text only for an essay whose `scoring_method` is `ai` or `hybrid`, that has a rubric, and that has at least one criterion with exactly two levels, zero and a top value of 2 or more. Human or unset methods, short answers, missing rubrics and criteria with a middle level get no warning. The warning is advisory (the code says "warn, not block"), and the test pins its wording. See [rubric fit and all-or-nothing](../design-tool/rubric-fit-and-all-or-nothing.md).
- **Docker entrypoint.** The test copies `design-tool/scripts/docker-entrypoint.mjs` into a temporary directory beside stub targets and runs it with `node`, as the container command does. With no argument, pending migrations run first and the server starts only after they succeed. `SKIP_MIGRATE_ON_START=1` skips the migration, and a failing migration exits non-zero without starting the server. An unknown mode exits 64. Arguments after the mode pass to the script unchanged, and the `DB_*` variables are assembled into a percent-encoded `DATABASE_URL` with `sslmode=require`. A separate test reads the entrypoint's `MODES` table and fails when a target lacks a `bun build` line in `design-tool/Dockerfile` or is not copied into the runner stage. Operator modes are described in [one-off operator tasks](../operations/one-off-operator-tasks.md).
- **Essay score validation and repair.** `validateAgainstRubric` rejects a result with an unknown or duplicated criterion or level, points that no level of the criterion carries, or a total or maximum that does not match the rubric. It reports a wrong level as a retryable slip, not as a points mismatch. `reconcilePointsTotal` corrects a mis-added total and `max_points` from the rubric, and leaves level defects alone. `reconcileLevelIds` repairs a level id only when its points name exactly one level, and it leaves ambiguous ids untouched. `parseScoreResult` takes the JSON object out of surrounding prose or markdown fences.
- **Single-point rubrics.** `scoringView` expands a single-point criterion into below, meets and exceeds levels, so the scorer and the validator use the same ladder. The rubric maximum is unchanged by the expansion, and the view is idempotent. The mock scorer scores a single-point rubric at its meets level. See [sittings and attempts](../design-tool/sittings-and-attempts.md) for where scores land.
- **score-ai route.** The route scores each essay attempt-wide. An `ai` essay is always written as a proposal for teacher review. A `hybrid` essay is finalised only when the model's confidence reaches the 0.85 gate, and only when no safeguarding screener is configured or the answer has been screened. Re-running the route reports `already_scored` and writes nothing new. An input guardrail hit is recorded as a `flag` and the essay is still scored. An output guardrail block yields a proposal with its feedback withheld, and that proposal is never final. Blank essays are skipped, a hybrid short answer is scored against its holistic rubric, and an automatically keyed short answer is never sent to the AI scorer.
- **rubric-shape report.** `rubricFlags` names duplicate criterion or level ids, a number in a label that differs from the points, out-of-order or repeated level points, several numbered parts in a criterion name, and all-or-nothing criteria. Single-point meets/exceeds twins are not flagged. `loadRubricShapes` runs in a read-only transaction and prints ids, points and labels only. The test seeds sentinel stems, essays and descriptors and asserts that none of them appears in the printed text.
- **Attempt-event report.** `normalizeSessionCode` upper-cases and trims a code and refuses other shapes. `attemptSummary` counts focus gaps from each loss to the next regain and states whether `lockdown_begin` occurred. `detailSuffix` prints only known keys in their expected shapes, and it never prints free text, a student's name or number, or a client-error message. `loadAttemptEvents` runs in a `READ ONLY` transaction with a 30-second statement timeout, and it reports ids or session codes that matched nothing as `missing`. The route-level behaviour of the same events is covered by `test/attempt-events-api.test.ts`, and the sitting model is described in [sittings and attempts](../design-tool/sittings-and-attempts.md).
- **Score-essays control.** `ScoreEssaysWithAiControl` is disabled, with a reason, until a section is chosen and while no written answers are waiting. The browser sends one request per student with a concurrency of 3 (`CONCURRENCY`). Statuses 429 and 502 are retried, while 400, 403 and 404 are refused without a retry prompt. Summary lines say that a rubric mismatch will not be fixed by retrying. The test covers the copy and the pool; the click and progress are hand-run checks.
- **Items API.** `test/items-api.test.ts` covers create, patch, delete, reorder and export. Creating, patching, deleting or reordering items under a published assessment returns 409 `assessment_published_editing_locked`, while list and export still work. The delete-collapse regression matters most. The collapse of positions above a removed item moves them out of range first, then pulls them back, so it does not depend on the physical row order. The test rewrites one row's storage position to force out-of-order rows and then deletes the first item. The unique `(assessment_id, position)` constraint is not deferrable, so a single `position - 1` update could collide.

## Shared packages

- **Schema** (`packages/schema/test/`) holds the Zod contract tests that the design tool and the client both depend on. The package's `main` and `exports` point at `dist`, so a consumer that imports `@secure-test/schema` sees stale behaviour until `bun run build` runs. Typecheck the design tool after a schema change, because it resolves the package through `dist`.
- **Markup** (`packages/markup/test/`) covers the parse and serialize round trip, the golden fixtures and a fuzz helper. Renderer agreement is checked in the design tool, not in the package (see [markup grammar](../architecture/markup-grammar.md)).
- **Graphing** (`packages/graphing/test/`) is pure TypeScript. Its suites cover the parser, analysis, formatting, stimulus, implicit curves and UI-pure helpers.
- **Renderer** (`packages/renderer/test/`) covers the manifest format, key handling, signature verification and the extractor that builds the served client renderer from Swift source. The extractor suite is the drift check described below ([signed renderer](../client/signed-renderer.md)).

## Cross-language drift tests

These tests keep a value that exists on both sides of a boundary from drifting apart. When one fails, change both sides in the same commit.

| Contract | Guard | Fix when it fails |
|---|---|---|
| Swift `BridgeLimits` vs the TypeScript limits: `ESSAY_TEXT_MAX_LENGTH`, `SHORT_TEXT_MAX_LENGTH`, `ESSAY_HTML_MAX_LENGTH`, `RESPONSE_CELL_MAX_LENGTH`, `UPLOAD_MAX_BYTES`, `GENERIC_RESPONSE_MAX_DEPTH` and `GENERIC_RESPONSE_MAX_BYTES` | `design-tool/test/bridge-limits.test.ts` regex-reads the `static let` declarations in `client/SecureTestCore/Sources/SecureTestCore/BridgeChecks.swift` | change the Swift constant, keeping the `static let name = <int expr>` shape the regex expects, or the TypeScript limit; never one side alone ([input limits](../architecture/input-limits.md)) |
| Client-postable attempt event kinds | `design-tool/test/attempt-events-api.test.ts` asserts that staff-only kinds are absent from `CLIENT_ATTEMPT_EVENT_KINDS` and that `lockdown_begin` is present; the Swift `AttemptEventKind` enum mirrors the server's closed set | add the kind on both sides; a staff-only kind belongs in `STAFF_ONLY_ATTEMPT_EVENT_KINDS` in `db/schema.ts` |
| Item types the client can render | `design-tool/test/client-support.test.ts` and the item-type tests that call `requiredClientUpgrade` | bump the minimum client version that the delivery route demands |
| Renderer source | `packages/renderer/test/extract.test.ts` checks the TypeScript extractor against values that Swift itself produced; `packages/renderer/scripts/check-extraction.sh` compares the extractor with the Swift compiler on macOS during deploy | keep `extract-swift.ts` and the Swift literals in step ([signed renderer](../client/signed-renderer.md)) |
| Markup renderers | `design-tool/test/markup-golden.test.ts` runs the golden fixtures against the server renderer and the client's bridge-mode `renderer.js`, then a differential pass over random markup | a disagreement means one renderer has left the parser; fix the renderer, not the fixture ([markup grammar](../architecture/markup-grammar.md)) |
| Container modes and images | `design-tool/test/docker-entrypoint.test.ts` checks that every target in the entrypoint's `MODES` table is built and copied by `design-tool/Dockerfile` | add the `bun build` line and the `COPY` for the new mode's script |

Background: [wire formats](../architecture/wire-formats.md), [client overview](../client/overview.md), [lockdown and security](../client/lockdown-and-security.md).

## Swift client tests

- Everything in `SecureTestCore` is unit-tested through `swift test`. The AppKit target (`client/SecureTest/`) is not, so UI behaviour and real lockdown are manual checks.
- **Renderer tests** (`Renderer*Tests.swift`) run the page's JavaScript (`AssessmentPage.rendererScript`) in JavaScriptCore through `RendererHarness`, a minimal DOM shim. They prove the rendered tree, handlers and posted payloads. They do not prove layout or WebKit behaviour.
- **Lockdown tests.** `AssessmentLockdownTests` drives the lockdown state machine with simulated lockdown sessions that cooperate, refuse to begin, hang on end, interrupt after begin, or are slow to begin. `SimulatedLockdownSlowTests` covers the real-time slow-start path. See [lockdown and security](../client/lockdown-and-security.md).
- **Server contract.** `APIClientTests` uses a fake HTTP transport. `DeliveryBundleTests` decodes delivery bundles. `ResponseSpoolTests` includes a hand-written database shape from before the `deferred_at` column, to test migration.
- **Bridge checks.** `BridgeChecksTests` tests the host's checks on page payloads against the same limits that the drift test compares.
- The Swift fixtures under `Tests/**/Fixtures/` are not documented here, except the generated delivery bundle described below.

## Shared delivery-bundle fixture

One Swift test fixture is generated, not hand-written. It is produced by `design-tool/scripts/generate-delivery-fixture.ts` from the real delivery route (`buildDeliveryBundle` with the storage provider), so the Swift decoder is checked against bytes the design tool actually emits. Several client suites read it, including `DeliveryBundleTests`, `OfflineBundleTests`, the shared `RendererHarness`, and the drawing, hotspot, match, order, table and clear-answer renderer suites.

- **Regenerate** when `DeliveryBundleSchema`, the delivery route or `buildDeliveryBundle` changes shape. Run the script from `design-tool` with `DATABASE_URL` pointing at `secure_test_design_tool_test` and `DESIGN_TOOL_DELIVERY_SECRET` set to any value. The script refuses a database whose URL does not contain `secure_test_design_tool_test`, and it truncates `assessments`, `assets` and `students` there before seeding.
- **Keep the secret stable.** The secret seals the per-attempt match and order ids. A different value changes those ids and produces a large diff, so pick one value and keep it.
- **Do not hand-edit** the generated file. Change the schema or the route, then regenerate.
- **Validate** with the Swift suites that read it, for example `cd client/SecureTestCore && swift test --filter DeliveryBundleTests`, and with the design-tool route suite `test/delivery-api.test.ts`.
- Recipe context: [wire formats, add a field to the student bundle](../architecture/wire-formats.md#add-a-field-to-the-student-bundle).

## Pilot seeding helpers

`design-tool/lib/dev/` contains development tooling that writes submitted work into a database without the macOS client, so the scoring path can be exercised. It is dev tooling, not a validation step. `design-tool/test/seed-essays.test.ts` pins its behaviour; its header states that the helper writes to the production database by design, which is why its refusal tests check that a refused run leaves the database untouched. Do not run these helpers against production data unless a person has decided the student list. Narrow check, against the test database: `cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/seed-essays.test.ts`.

## CI

`.github/workflows/ci.yml` runs on `pull_request` events only; it has no push trigger. Its single `test` job uses a `postgres:16` service with database `secure_test_design_tool_test_ci`, sets `DATABASE_URL` to that database, and runs these steps in order:

1. `bun install --frozen-lockfile` at the repository root.
2. Build and test `packages/schema`, then build and test `packages/renderer`.
3. Typecheck and test `packages/markup`, then typecheck and test `packages/graphing`.
4. Typecheck the design tool, then run `next build` (which compiles every route for the browser and the server).
5. Run `bun db/migrate.ts` in the design tool to migrate the test database.
6. Run `bun test` in the design tool.

The workflow does not run the Swift packages, because `swift test` needs a macOS runner, and it does not run anything that needs AWS. A client change is therefore verified only locally, with the Swift commands below. The workflow header records that a served renderer is signed only from a commit whose merged pull request had a green `ci` run, so this workflow is part of the signing gate ([signed renderer](../client/signed-renderer.md)). The automated review and wiki update workflows are not test gates.

## Narrow commands

The schema, design-tool typecheck and design-tool test commands match the [quickstart](../quickstart.md) and the root README.

| Intent | Command | Notes |
|---|---|---|
| One design-tool route suite | `cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/<name>.test.ts` | add `--bail` to stop at the first failure |
| Scoring, rubric and attempt-event suites | `cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/essay-scorer.test.ts test/rubric-shape.test.ts test/attempt-events.test.ts` | DB-backed; the whole file needs the test database |
| Pure UI and entrypoint suites | `cd design-tool && bun test test/all-or-nothing-warning.test.ts test/score-essays-with-ai-control.test.tsx test/docker-entrypoint.test.ts` | no database; the entrypoint suite needs `node` on `PATH` |
| Bridge limits drift | `cd design-tool && bun test test/bridge-limits.test.ts` | no database needed; reads the Swift source |
| Design-tool types | `cd design-tool && bun run typecheck` | resolves `@secure-test/schema` through `dist/` |
| Schema | `cd packages/schema && bun run build && bun test` | rebuild before consumer checks |
| Markup grammar | `cd packages/markup && bun run typecheck && bun test` | renderer agreement: `cd design-tool && bun test test/markup-golden.test.ts` |
| Graphing | `cd packages/graphing && bun run typecheck && bun test` | pure; no database |
| Renderer | `cd packages/renderer && bun run build && bun test` | rebuild before checking extraction |
| Time zone | `cd design-tool && TZ=Asia/Tokyo bun test test/time-zone.test.ts` | run after changes to `lib/timeZone.ts` |
| Swift class | `cd client/SecureTestCore && swift test --filter <TestClass>` | macOS only |
| Regenerate the shared delivery fixture | `cd design-tool` then `DESIGN_TOOL_DELIVERY_SECRET=<value> DATABASE_URL=... bun scripts/generate-delivery-fixture.ts` | conditional: only after a bundle shape change; see [shared delivery-bundle fixture](#shared-delivery-bundle-fixture) |
| App target compile | `cd client && xcodebuild -project SecureTest.xcodeproj -scheme SecureTest -destination 'platform=macOS' build` | conditional: edits under `client/SecureTest/` or the project file |
| Full design-tool suite | `cd design-tool && DATABASE_URL=... bun test` | conditional: shared helpers, auth, schema or migration changes |
| `next build`, CDK synth | see [deployment and observability](../operations/deployment-and-observability.md) | conditional: build, Dockerfile or infra edits |
