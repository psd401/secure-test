---
type: Subsystem Reference
title: Standards alignment, catalog and tag suggestions
description: How the design tool tags items with state standards (WA 2026 and CCSS 2010 crosswalk, NGSS), how the generated catalog is built and searched, the scheme:code tag format and its limits, the staff picker route and editor picker, the AI suggestion flow, and why tags never reach students.
tags: [standards, alignment, catalog, tags, authoring, ai]
openwiki:
  roles: [domain, workflow]
  change_kinds: [public-api, persistence, generated-artifact]
  source_paths:
    - design-tool/lib/standards/catalog.ts
    - design-tool/lib/standards/search.ts
    - design-tool/lib/standards/tags.ts
    - design-tool/lib/standards/types.ts
    - design-tool/lib/standards/build.ts
    - design-tool/lib/standards/ngss.ts
    - design-tool/scripts/build-standards.ts
    - design-tool/app/api/standards/route.ts
    - design-tool/app/api/standards/lookup/route.ts
    - design-tool/app/api/ai/suggest-standards/route.ts
    - design-tool/lib/ai/standardsSuggestCore.ts
    - design-tool/lib/ai/suggestForm.ts
    - design-tool/lib/ai/itemBatchCore.ts
    - design-tool/components/app/StandardsTagInput.tsx
    - design-tool/components/app/SuggestStandardsDialog.tsx
    - design-tool/components/app/StandardSuggestionChips.tsx
    - design-tool/lib/api/items.ts
    - design-tool/lib/api/requireDraft.ts
    - design-tool/lib/api/exportBundle.ts
    - design-tool/lib/insights/evidencePack.ts
    - design-tool/db/schema.ts
  symbols: [StandardsField, normalizeStandards, tagScheme, addTag, chipLabel, tagFor, parseTag, lookup, search, searchStandards, resolveBareCode, lookupTags, counterparts, resolveForReporting, loadCandidates, validateSuggestions, isAnswerKeyOnlyPatch, buildStandards, StandardsTagInput]
  test_paths:
    - design-tool/test/standards-catalog.test.ts
    - design-tool/test/standards-api.test.ts
    - design-tool/test/standards-ngss.test.ts
    - design-tool/test/standards-suggest-core.test.ts
    - design-tool/test/ai-suggest-standards.test.ts
    - design-tool/test/suggest-form.test.tsx
    - design-tool/test/item-standards.test.ts
    - design-tool/test/standards-tag-input.test.tsx
  invariants:
    - A stored tag is either scheme:code for a catalog pick (wa2026, ccss2010 or ngss) or a teacher's own free text; a bare code typed as text becomes a catalog tag only when the picker's `exact` answer names exactly one scheme.
    - An item carries at most 10 tags of at most 80 characters each.
    - Standards tags are authoring metadata and never appear in the student delivery bundle.
    - The AI suggestion route writes nothing; a suggestion becomes a tag only through an ordinary item save.
    - Suggested codes outside the candidate slice that was sent to the model are dropped.
    - Standards-only edits pass the publish lock, but the catalog JSON is never read at request time by client code.
  validation_commands:
    - cd design-tool && bun test test/standards-catalog.test.ts test/standards-suggest-core.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-618d5a8f1ba66ce1d82cf470
    resource: repo://design-tool/app/api/ai/suggest-standards/route.ts
  - id: openwiki-source-1b7ddbfe8f6e1f45011524bc
    resource: repo://design-tool/app/api/standards/lookup/route.ts
  - id: openwiki-source-07376afece1e76d85924278e
    resource: repo://design-tool/app/api/standards/route.ts
  - id: openwiki-source-7775a3d5be3f104823994e96
    resource: repo://design-tool/app/dashboard/%5Bid%5D/QuestionsToolbar.tsx
  - id: openwiki-source-bfea7250ac9ee79c87ad06b4
    resource: repo://design-tool/components/app/StandardsTagInput.tsx
  - id: openwiki-source-c4fe002220a38993a3b5a34d
    resource: repo://design-tool/db/migrations/0050_item_standards.sql
  - id: openwiki-source-295229fe34ba5ac8368e8334
    resource: repo://design-tool/lib/ai/itemBatchCore.ts
  - id: openwiki-source-b255d8b8a8829703fe136cf4
    resource: repo://design-tool/lib/ai/standardsSuggestCore.ts
  - id: openwiki-source-ade18c9b791ee647410602a5
    resource: repo://design-tool/lib/ai/types.ts
  - id: openwiki-source-a66e140714d7bb300233728b
    resource: repo://design-tool/lib/api/buildDeliveryBundle.ts
  - id: openwiki-source-86a6a7b43ebdec04e52c4541
    resource: repo://design-tool/lib/api/duplicateAssessment.ts
  - id: openwiki-source-d64abb3ed56d2789ff50f50e
    resource: repo://design-tool/lib/api/exportBundle.ts
  - id: openwiki-source-a5b89bee1e24a2df2335e30d
    resource: repo://design-tool/lib/api/importBundle.ts
  - id: openwiki-source-b6b6142610786a17278802a1
    resource: repo://design-tool/lib/api/items.ts
  - id: openwiki-source-af99a3708adfe5c197ca26d9
    resource: repo://design-tool/lib/api/requireDraft.ts
  - id: openwiki-source-877e1e9f7870a417479dfbb6
    resource: repo://design-tool/lib/insights/evidencePack.ts
  - id: openwiki-source-3c76e4a15b2de13c8c291111
    resource: repo://design-tool/lib/insights/reportView.ts
  - id: openwiki-source-443f42f4f2e5a0ea6a3974ec
    resource: repo://design-tool/lib/standards/build.ts
  - id: openwiki-source-3510f90bf95a93a148e8f6a2
    resource: repo://design-tool/lib/standards/catalog.ts
  - id: openwiki-source-0491086a8f53118e710275c1
    resource: repo://design-tool/lib/standards/search.ts
  - id: openwiki-source-9d8e5a243fdd3a86d4c57d01
    resource: repo://design-tool/lib/standards/tags.ts
  - id: openwiki-source-6e2f910935d9cea4ba3f69a6
    resource: repo://design-tool/package.json
  - id: openwiki-source-1919d664c1c8698e293f5bf5
    resource: repo://design-tool/scripts/build-standards.ts
  - id: openwiki-source-0d82908676bf3d5613e443dc
    resource: repo://design-tool/test/ai-suggest-standards.test.ts
  - id: openwiki-source-1a5d34ba532a75f6708a69f9
    resource: repo://design-tool/test/item-standards.test.ts
  - id: openwiki-source-6e36531b95094248b40e6ee6
    resource: repo://design-tool/test/standards-api.test.ts
  - id: openwiki-source-eaaa37c0dfbda63a9861bacc
    resource: repo://design-tool/test/standards-catalog.test.ts
  - id: openwiki-source-ed56abb884187dc09ec05cb4
    resource: repo://design-tool/test/standards-ngss.test.ts
  - id: openwiki-source-0f7f8a3fa661e6366a60ac99
    resource: repo://design-tool/test/standards-suggest-core.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Standards alignment

Teachers tag each item with the state standards it assesses. Tags let the teacher's reports and class insights group results by standard, and let the AI propose tags for an untagged assessment. The tag vocabulary comes from a **generated catalog** built from OSPI's adoption workbooks and the NGSS performance expectations. The catalog never ships to the browser: staff reach it only through server routes.

Consult this page when changing the catalog build, the tag format, the picker or suggestion routes, or anything that reads `items.standards`. Item save and publish rules live in [authoring](authoring.md#draftpublished-lock); the AI provider pattern and guardrail wrapper are described in [AI and safeguarding](ai-and-safeguarding.md). Batch question generation, which also carries standards, is in [batch item generation](batch-item-generation.md).

## Tags and schemes

Three catalog schemes exist: `wa2026` (the 2026 Washington math and ELA standards), `ccss2010` (the Common Core 2011 edition, linked to 2026 through a crosswalk), and `ngss` (science). A catalog pick is stored as `scheme:code`, for example `wa2026:M.7.R.RP.2`. `tagScheme` in `lib/standards/tags.ts` decides this: a string with a known scheme prefix before the first colon is a catalog-shaped tag, and anything else is a teacher designation that is kept exactly as typed. A `scheme:code` string whose code the catalog does not have is also kept as typed.

- `items.standards` is a `jsonb` array, default `[]` (migration `0050_item_standards.sql`). It is a column of its own, not part of `items.config`, so the answer-key comparison in `isAnswerKeyOnlyPatch` never sees it.
- `StandardsField` in `lib/api/items.ts` is the write boundary. It trims, drops empties and dedupes through `normalizeStandards` (`lib/standards/tags.ts`) first, and only then enforces `MAX_STANDARDS` (10) and `MAX_STANDARD_LENGTH` (80), so a duplicate never counts toward the ten. On PATCH an omitted field preserves the stored tags and an array, even an empty one, replaces them.
- `addTag` in `lib/standards/tags.ts` applies the same limits in the editor, so the page never sends a body the server rejects. This file is safe to import into a client component because it never touches the catalog JSON.

## Catalog build

The catalog is generated, not hand-edited. The committed inputs live in `lib/standards/sources/`, including the NGSS intermediate JSON.

| Step | Command | What it does |
|---|---|---|
| Extract NGSS | `bun run standards:extract-ngss <AllDCI.pdf>` (`scripts/extract-ngss.ts`) | Writes `lib/standards/sources/ngss-performance-expectations.json` from the NGSS PDF |
| Build | `bun run standards:build` (`scripts/build-standards.ts`) | Checks each source file's sha256 against a pinned value, then calls `buildStandards` in `lib/standards/build.ts` and writes `lib/standards/catalog.json` and `crosswalk.json` |

`buildStandards` is a pure transform: the test re-runs it in memory and compares the result with the committed JSON, so a stale or hand-edited artifact fails the test. Regenerate the JSON with the script; do not edit it. A changed OSPI workbook means updating the pinned checksum deliberately, not silently accepting the new file. Only `catalog.ts` imports the JSON files, and only at module load; `search.ts` and the routes work through it.

## Server lookup

`lib/standards/catalog.ts` builds in-memory indexes once: by tag, by bare code and by crosswalk pair. Its exported functions are `lookup`, `findByBareCode`, `search`, `gradeBands`, `courses` and `counterparts`. `counterparts` follows the crosswalk in both directions, so a 2011 tag lists its 2026 links and the reverse.

`lib/standards/search.ts` shapes results for the API. `searchStandards` ranks exact code, then code prefix, then code substring, then text. With `prefer`, a hit in the other scheme brings its linked entries in the preferred scheme forward at the same rank, and the preferred scheme (and NGSS, which has no counterpart) sorts first within a rank. `resolveBareCode` turns a typed code into a tag only when exactly one scheme owns that code; a code in two schemes or none resolves to `null`. `lookupTags` resolves a list of stored tags to chip data, with `null` for anything the catalog does not know.

The staff-only `GET /api/standards/lookup?tags=a,b` route (`app/api/standards/lookup/route.ts`) returns `{ entries }` keyed by tag, each entry `{ code, scheme, text }` or `null` for a custom designation or an unknown code. It accepts at most `LOOKUP_MAX_TAGS` (20) distinct tags and answers `400 too_many_tags` above that.

## Picker route

`GET /api/standards` (`app/api/standards/route.ts`) is the only way a page reads the catalog. It requires `requireStaff()`, validates `subject`, `scheme`, `prefer` and `limit` (answering `400 invalid_query` on a bad value), and returns `{ results, exact, facets }`. `exact` is the tag a bare code resolves to, computed from the raw query regardless of the subject or grade filters, so Enter on typed text can store the catalog tag. `facets` carries the grade bands per subject and the HS math courses, read from the catalog so the filter options never drift. `standards-api.test.ts` checks that no client component imports the catalog.

## Editor picker

`StandardsTagInput` (`components/app/StandardsTagInput.tsx`) is the "Standards" field under each question's stem. It is used by the assessment editor and by the batch generation dialog. The parent owns the value and saves it through the item's ordinary save path; the picker has no save button.

- Typing or browsing a subject opens a list fed by a 250 ms debounced `GET /api/standards` search; results from a superseded request are discarded.
- Tags already used elsewhere on the assessment are offered first when the query is empty.
- Enter adds the highlighted option, or, with nothing highlighted, the typed text. Typed text is first sent as a search with `limit=1` and replaced by the response's `exact` tag when there is one, so a unique code becomes the catalog tag. The list closes after each add.
- Chips show the code and short text for catalog tags. While a lookup is pending a catalog tag shows its code without the scheme prefix, so the chip does not flash `ngss:HS-LS1-5` first. Lookups are batched 20 tags at a time and cached once per page.
- Subject, grade band, HS course and the "2026 codes first / 2011 codes first" preference are remembered in `localStorage` under one key shared by every item card. Storage failures are ignored; the choice then applies only to the current page.

## Suggest standards

`POST /api/ai/suggest-standards` (`app/api/ai/suggest-standards/route.ts`) proposes tags for an assessment's untagged items.

The teacher starts it from the Items toolbar's **Suggest standards** button. `SuggestStandardsDialog.tsx` renders that button and dialog, and `QuestionsToolbar.tsx` shows it only when `allow_llm_authoring` is on; it is not blocked by the publish lock. The dialog's form validation, request body, error copy and answer summary are pure functions in `lib/ai/suggestForm.ts`, which is client-safe and mirrors the server limits (`SUGGEST_ITEM_CAP` of 40 items and `SUGGEST_MAX_UNIT_LIST` of 20,000 characters). The dialog reads and writes the same picker preferences as the editor picker. A successful answer is page state only: `StandardSuggestionChips` shows each suggested tag with its reason on the untagged question's card, and Accept or Dismiss removes that chip. Accept saves the tag through the ordinary item save; a reload discards chips that were not accepted. The same route-level rules apply whichever client calls it, so the form helpers and the route must agree on limits (`test/suggest-form.test.tsx`).

The flow is:

```mermaid
sequenceDiagram
    participant T as Teacher editor
    participant R as suggest-standards route
    participant C as Catalog slice
    participant G as runGuarded
    participant P as AI provider
    T->>R: subject, grade band, course, optional unit list
    R->>R: requireStaff, authorizeAssessment at edit, allow_llm_authoring
    R->>C: loadCandidates for subject, band and course in one scheme
    R->>G: run with surface tag-suggest
    G->>P: suggestStandards with first 40 untagged items
    P-->>G: proposed tags with reasons
    G-->>R: validateSuggestions drops codes outside the candidates
    R-->>T: suggestions, considered count and left_out count
    Note over T,R: Nothing is written; accepting a tag is an ordinary item save
```

Rules that matter when changing this flow:

- The scheme is `ngss` for science and otherwise the preferred scheme, defaulting to `wa2026` (`candidateScheme`). The route accepts only `wa2026` or `ccss2010` as a requested scheme.
- The candidate set is the catalog slice for the subject, grade band and optional HS math course, capped at `SUGGEST_MAX_CANDIDATES` (250). A pasted unit list narrows the slice to the codes it names (a 2011 code in the list also names its linked 2026 standards), and falls back to the whole slice when it names none.
- At most `SUGGEST_MAX_ITEMS` (40) untagged items are sent in one call, in item order. `left_out` counts the rest, and accepted items stop being untagged, so a second run covers them.
- The pasted unit list is the only free text the teacher supplies here, so it is the input screened by the guardrail (surface `tag-suggest`); the questions are not screened. The model's reasons are the output screened. A blocked input or output returns `422 guardrail_blocked`, and a provider failure returns `502 provider_failed`.
- The model is told to choose only from the listed codes. `validateSuggestions` then resolves each returned code against the sent candidates, accepting a scheme-prefixed or differently cased code as the code it means, removes repeats, keeps at most three tags per item, and counts everything else as `dropped`. Model output cannot introduce a tag the catalog slice does not contain.

## Batch generation

The batch question generator (see [batch item generation](batch-item-generation.md)) reuses the same tag strings. `resolveTargetStandards` in `lib/ai/itemBatchCore.ts` gives each requested tag its catalog code and text; a custom designation that exactly matches one catalog code is read as that code. The generator's proposals carry the teacher's own standards tags, and `STRIPPED_KEYS` removes any `standards` the model returns, so generated items cannot introduce tags the teacher did not choose.

## Reporting and insights

Class insights group results by the stored tag string: per-tag totals and per-student tag percentages are keyed by the exact tag in `lib/insights/evidencePack.ts`, so two spellings of the same standard are two groups. For display, the evidence pack passes the item's tags through `lookupTags` (the class-insights route supplies `tag_lookup`) and `chipLabel`, so a catalog tag shows its code and text and an unknown tag shows as stored. `reportView.ts` also uses `chipLabel` for display.

`resolveForReporting` in `catalog.ts` is a separate rule for mapping a 2011 tag to a single linked 2026 standard. At this revision it has no production caller in `lib/`, `app/` or `scripts/`; only the standards tests exercise it. Treat it as an available helper, not as the rule insights follow, and verify before relying on it for grouping.

## Export and import

`exportBundle.ts` emits `standards` only when the tag list is non-empty, and `importBundle.ts` runs them through `normalizeStandards`, so older bundles stay byte-stable. Duplicating an assessment carries the tags over. Changing this touches [wire formats](../architecture/wire-formats.md).

## Change guidance

- **New scheme or subject**: add it to `StandardScheme`/`StandardSubject` in `lib/standards/types.ts`, the build in `lib/standards/build.ts`, and the mirrored `SCHEMES` lists (`catalog.ts`, `search.ts`, `tags.ts`). Then rerun the build and the catalog tests.
- **Tag rule change**: update `StandardsField`, `normalizeStandards` and the client mirror in `tags.ts` together, and keep `MAX_STANDARDS` in sync with the editor.
- **Lock behaviour**: `isAnswerKeyOnlyPatch` in `requireDraft.ts` admits standards-only changes on a published assessment because `standards` is a separate column; a change there must keep stem, choices and config rules intact.
- Do not hand-edit `catalog.json` or `crosswalk.json`. Their source-of-truth is the build script and the committed sources.
- Focused checks: `cd design-tool && bun test test/standards-catalog.test.ts test/standards-suggest-core.test.ts`. Route checks (`standards-api.test.ts`, `ai-suggest-standards.test.ts`) and the item write checks (`item-standards.test.ts`) are the next step when the HTTP contract changes. The picker's first-render checks are in `standards-tag-input.test.tsx`. The build equality check is part of `standards-catalog.test.ts`; run the build script only when the source files change.
