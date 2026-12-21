---
type: Architecture Reference
title: Request size ceilings, list bounds and stored payload sizes
description: How the design tool bounds what a request can make the server buffer and validate - the per-route JSON body tiers read by readJsonBody, the multipart and TIDE workbook ceilings, the .max() and boundedRecord rules in packages/schema limits.ts, the attempt-event caps, and the payload-size measurement that justifies the numbers. Read before adding a route, a request schema or a body limit.
tags: [security, input-validation, body-limits, zod, dos]
openwiki:
  roles: [architecture, operations, testing]
  change_kinds: [security, validation, public-api]
  source_paths:
    - design-tool/lib/api/jsonBody.ts
    - packages/schema/src/limits.ts
    - packages/schema/src/items.ts
    - packages/schema/src/responses.ts
    - design-tool/lib/observability/payloadSizes.ts
    - design-tool/scripts/payload-sizes.ts
    - design-tool/lib/api/importTide.ts
  symbols: [JSON_BODY_LIMITS, readJsonBody, readBodyWithin, readFormDataWithin, MAX_ITEM_LIST, MAX_ASSESSMENT_LIST, boundedRecord, PAYLOAD_CATEGORIES, measurePayloadSizes, DEFAULT_TIDE_LIMITS]
  test_paths:
    - design-tool/test/json-body-cap.test.ts
    - design-tool/test/list-bounds.test.ts
    - design-tool/test/payload-sizes.test.ts
    - design-tool/test/bridge-limits.test.ts
    - design-tool/test/tide-import.test.ts
  invariants:
    - Every API route reads its request body through readJsonBody with a named JSON_BODY_LIMITS tier, or through readFormDataWithin or readBodyWithin for multipart and canvas bodies; no route calls req.json() directly.
    - A body over its tier is refused with 413 before the server buffers past the limit, whether or not Content-Length was declared.
    - Every list or record a request can reach carries a bound; boundedRecord checks the key count before validating any value.
    - delivery.ts is exempt from the list rule because the server builds that bundle itself and it is never parsed from request data.
  validation_commands:
    - "cd design-tool && bun test test/json-body-cap.test.ts"
    - "cd packages/schema && bun run build && bun test"
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-8887a23e6bc84794bd594623
    resource: repo://design-tool/app/api/accommodations/import/route.ts
  - id: openwiki-source-e2d001df0a7e85e125332914
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/rubrics/extract/route.ts
  - id: openwiki-source-63c871b44bd1459932ce3845
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/events/route.ts
  - id: openwiki-source-6c945776e3cc2d2fe2d8200e
    resource: repo://design-tool/app/api/uploads/image/route.ts
  - id: openwiki-source-6ab5026a60702ab5e53c61ea
    resource: repo://design-tool/lib/api/importTide.ts
  - id: openwiki-source-04428ac1842f15ccb2087724
    resource: repo://design-tool/lib/api/jsonBody.ts
  - id: openwiki-source-950e2fb214a00a5b50ed62cf
    resource: repo://design-tool/lib/observability/payloadSizes.ts
  - id: openwiki-source-4dcc8c5be9d169ffbd11c056
    resource: repo://design-tool/scripts/payload-sizes.ts
  - id: openwiki-source-25ba596ee94eac7fe2ae2134
    resource: repo://design-tool/test/json-body-cap.test.ts
  - id: openwiki-source-87683ce14148977e94572975
    resource: repo://design-tool/test/list-bounds.test.ts
  - id: openwiki-source-2b7e0da1a6cf3001fe2535a2
    resource: repo://packages/schema/src/delivery.ts
  - id: openwiki-source-5ae56aca726867530f882ed3
    resource: repo://packages/schema/src/items.ts
  - id: openwiki-source-fe0033275dcfc4fb09608c50
    resource: repo://packages/schema/src/limits.ts
  - id: openwiki-source-ae7aff0c3fe240db06c412ff
    resource: repo://packages/schema/src/responses.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# Request size ceilings and list bounds

The design tool parses request data with Zod. Two properties made an oversized request expensive: a route's `req.json()` buffered whatever the caller sent, and Zod keeps one issue object per failing element of a list that has no size constraint. The 2026-10-25 hardening (a stopgap for Zod advisory GHSA-mrhx-c7xc-m3w5, recorded in `docs/ledger.md` at the repository root) put a ceiling in front of both. This page is the canonical home of those rules. Consult it before adding a route, a request schema, or any field that holds a list or a free-form object.

## Body ceilings: `readJsonBody`

`design-tool/lib/api/jsonBody.ts` exports `JSON_BODY_LIMITS` and `readJsonBody(req, maxBytes)`. The tiers are named, not bare numbers:

| Tier | Limit | Used for (from the file's own comments and the route table in the test) |
|---|---|---|
| `small` | 16 KiB | Events, feedback, user preferences, and the pre-auth token exchange (`auth/exchange`), the one route an unauthenticated caller reaches |
| `default` | 256 KiB | Everything else (about 18x the largest stored answer, 13.9 KiB) |
| `longText` | 1 MiB | Essay answers, item sets, client error batches, rubric and resource text, batch AI generation |
| `peekImage` | 3 MiB | Peek screenshot upload (2,000,000 base64 characters) |
| `csvImport` | 5 MiB | Items CSV import (`assessments/[id]/items/import`) |

```mermaid
flowchart TD
    A["Request arrives"] --> B{"Content-Length declared and over the tier?"}
    B -- yes --> R["413 body_too_large, body not read"]
    B -- no --> C["Read chunks, count bytes"]
    C --> D{"Total over the tier?"}
    D -- yes --> E["Cancel reader, 413 body_too_large"]
    D -- no --> F["parse() = JSON.parse; malformed text throws"]
    F --> G["Route keeps its own 400 for a bad body"]
```

Two behaviours matter for callers. The check runs on the declared length first and again on the counted bytes, because a length can be absent or false. A malformed body does not come back as 413: `parse()` throws exactly as `req.json()` did, so each route keeps its own 400.

The 413 body is `{ ok: false, error: "body_too_large", limit }`, where `limit` is the tier in bytes.

**Route coverage is a test, not a convention.** `test/json-body-cap.test.ts` fails if any file under `app/api` calls `req.json()`, `req.text()`, `req.arrayBuffer()` or `req.formData()` directly (with `request` as well as `req`). It also pins the tier of every route that reads JSON: the `NON_DEFAULT` table names each route that is not on `default`, and the test asserts that 57 routes read through `readJsonBody` with exactly one named tier each. Adding a route means picking a tier and, if it is not `default`, adding it to that table on purpose.

### Multipart and canvas bodies

Not every body is JSON, and the same ceiling rule is applied with different helpers:

- `readFormDataWithin(req, maxBytes)` is the multipart equivalent. It refuses a declared length over the cap before a byte is read, counts bytes while reading, and only then parses the form; it returns `null` for "too large" and lets a malformed form throw, so the route keeps its own 400. Routes such as the image upload, PDF item import, rubric extraction and batch item generation pass a file cap plus `FORM_OVERHEAD_BYTES` (64 KiB, for boundaries and part headers).
- `readBodyWithin(req, max)` is the lower-level byte reader underneath both. The TIDE accommodation import and the canvas save read through it directly.

Calling `req.formData()` or `req.json()` first and checking `file.size` afterwards is the pattern these helpers replace: the whole body is already in memory by then.

## List and record bounds

`packages/schema/src/limits.ts` defines the bounds:

- `MAX_ITEM_LIST` (100): lists inside one item or one answer, such as choices, pairs, blanks, table rows, rubric levels and criteria, sequence entries, and selected ids. It also caps the per-answer record keys (for example the `matches` map and the table `answers` record).
- `MAX_ASSESSMENT_LIST` (1000): assessment-wide lists, such as a bundle's items and item sets, item id lists, the accommodation id lists, and the bundle `assets` record.
- `boundedRecord(key, value, max)`: a `z.record` that counts keys before it validates a single value. A `.refine()` on the count would run only after every value had been checked, which is the cost being avoided. A non-object passes the count check so the record reports its own type error.

`items.ts` and `responses.ts` import these, so the authoring and student-answer schemas carry them. `delivery.ts` is deliberately left unbounded (it is the bundle the server builds for a single assessment, and a bound there could only refuse a large assessment's own delivery).

`test/list-bounds.test.ts` scans `app/api`, `lib/api` and `packages/schema/src` for every `z.array` and every raw `z.record(`, and fails on an unbounded list or on a record whose values can fail (records of `z.unknown()` values cannot amplify and stay raw). It also checks that a bound really turns a huge bad list into one issue, and that a list of 1,000 bad values without a bound costs one issue per element, which is the control case.

When you add a list to a request schema, give it `.max(MAX_ITEM_LIST)` or `.max(MAX_ASSESSMENT_LIST)`, or use `boundedRecord` for an object. Pick the constant by scope, not by the size of the current data.

## Other caps on the same path

- **TIDE workbook import.** `POST /api/accommodations/import` (`app/api/accommodations/import/route.ts`) refuses a declared `Content-Length` over the 25 MiB file cap plus the 64 KiB form overhead before reading, counts the body while reading it, and refuses a file part over 25 MiB; each refusal is `413 file_too_large`. The workbook itself is then checked in `lib/api/importTide.ts`, before ExcelJS loads it: `inflatedSizeWithin` inflates each zip entry under a byte budget and refuses (`xlsx_too_large`) an archive that unpacks past `DEFAULT_TIDE_LIMITS.maxInflatedBytes` (16 MiB), and refuses (`xlsx_parse_failed`) an archive it cannot walk. The same pre-check counts XML tags across the parts and refuses (`xlsx_too_large`) more than `maxTags` (1,500,000), and refuses (`too_many_rows`) a sheet whose `<row>` count exceeds `maxRows` (50,000) plus 1,000 spare rows. After the load, the row walk counts populated data rows and throws `too_many_rows` past `maxRows` (50,000). The declared sizes in the zip are not trusted, which is why inflation is counted rather than read from the headers. The limits were lowered from 64 MiB and 200,000 rows because the old values let ExcelJS take more memory than the task has; a 15,000-row TIDE export unpacks to about 3 MB. See [accommodations and roster](../design-tool/accommodations-and-roster.md).
- **Attempt events.** `POST /api/attempts/[attemptId]/events` (`app/api/attempts/[attemptId]/events/route.ts`) has three ceilings, all applied to the same `attempt_events` table:
  - A `detail` bag over 4 KiB (`MAX_EVENT_DETAIL_BYTES`) is replaced by `{ dropped: "detail_too_large" }` rather than stored; `client_error` and `speech_preflight` keep only their own closed fields.
  - An attempt holds at most 1,000 rows (`MAX_EVENTS_PER_ATTEMPT`). Past that, `429 too_many_events` is returned, except that the end-of-test kinds `sitting_closed`, `lockdown_end` and `time_expired` may still land up to ten times each (`MAX_END_EVENTS_PER_KIND`). The count and insert run in one transaction behind a per-attempt advisory lock, so a concurrent burst cannot beat the ceiling.
  - Events are taken for `EVENT_GRACE_SECONDS` (15 minutes) after hand-in or after the sitting ends. Later posts get `409` (`attempt_closed` or `sitting_closed`).

  See [sittings and attempts](../design-tool/sittings-and-attempts.md#events-and-the-monitor).
- **Drawing and peek bytes.** Upload and saved-drawing limits are separate constants and are listed in [storage and assets](../design-tool/storage-and-assets.md). Change them deliberately, together.

## Measuring what the numbers should be

`lib/observability/payloadSizes.ts` reads the stored JSON size of each route's rows (`PAYLOAD_CATEGORIES`: item, rubric, assessment, and item-set writes as whole rows, student answers as the one `response` column, event `detail`, and the peek image column) and prints count, p50, p99 and max per category. It reads sizes only, with no ids and no content. The measurement runs in one read-only transaction with a 60-second statement timeout (`PAYLOAD_STATEMENT_TIMEOUT`), so it cannot write to the live database and fails rather than loading it.

Run it with `DATABASE_URL=… bun scripts/payload-sizes.ts` from `design-tool/`. The script header also names an operator wrapper, `infra/scripts/oneoff-aurora.sh payload-sizes`, which is not present in this checkout; see [deployment and observability](../operations/deployment-and-observability.md) for the operator path. `test/payload-sizes.test.ts` pins the aggregates. The tier comments cite the 2026-10-25 measurement (largest stored item 8.7 KiB, largest answer 13.9 KiB, largest item set 13.8 KiB), so update them when you re-measure.

## Change checks

- New route with a JSON body: use `readJsonBody(req, JSON_BODY_LIMITS.<tier>)`, then run `cd design-tool && bun test test/json-body-cap.test.ts`. A route that is not on `default` must also appear in the test's table, and the test's route count changes with it.
- New multipart route: use `readFormDataWithin` with a file cap plus `FORM_OVERHEAD_BYTES`, not `req.formData()`.
- New list or record in a request schema: bound it, then run `cd design-tool && bun test test/list-bounds.test.ts`. The test imports `@secure-test/schema`, so build the package first: `cd packages/schema && bun run build`.
- Changing a client-visible limit (for example a text length): the Swift mirror is `BridgeLimits`. `design-tool/test/bridge-limits.test.ts` reads the constants out of the Swift source and fails on drift; see [lockdown and security](../client/lockdown-and-security.md#sealed-page) and [wire formats](wire-formats.md).

Scope boundary: these ceilings protect memory on the request path. They do not change what a valid request means, so a limit change alone does not change the wire format or the database.

Related: [wire formats](wire-formats.md) (the schemas these bounds apply to), [system architecture](overview.md) (trust boundaries), [design-tool integrations](../design-tool/integrations.md), [testing](../testing/testing-and-validation.md).
