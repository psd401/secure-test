---
type: Subsystem Reference
title: Batch AI item generation
description: How the design tool drafts up to ten AI item proposals per request from standards, an objective, notes or source material, validates each element, screens input and output through the guardrail, and returns unsaved proposals for the teacher to add.
tags: [ai, item-generation, batch, authoring, guardrails]
openwiki:
  roles: [domain, workflow]
  change_kinds: [public-api, lifecycle]
  source_paths:
    - design-tool/app/api/ai/generate-items/route.ts
    - design-tool/lib/ai/itemBatchCore.ts
    - design-tool/lib/ai/types.ts
    - design-tool/lib/ai/batchForm.ts
    - design-tool/lib/ai/documentUpload.ts
    - design-tool/components/app/GenerateQuestionsDialog.tsx
    - design-tool/app/dashboard/[id]/QuestionsToolbar.tsx
  symbols: [GenerateItemsRequest, BatchTypeCounts, resolveTargetStandards, buildBatchUserText, parseBatchArray, validateBatchProposals, normalizeMatchElement, planTypes, runGuarded]
  test_paths:
    - design-tool/test/item-batch-core.test.ts
    - design-tool/test/ai-generate-items.test.ts
    - design-tool/test/batch-form.test.tsx
    - design-tool/test/text-only-prompt-rule.test.ts
  invariants:
    - The batch route writes nothing; proposals come back unsaved and the teacher adds them through the items route.
    - At most ten proposals per request, and a request needs at least one of standards, an objective, notes or a resource.
    - The mix never plans match or fill_blank; those types appear only when requested by count.
    - Each element is validated alone against CreateItemBody; one malformed element drops, not the batch.
    - Teacher standards replace any standards or rubric keys the model returns.
    - Every item-writing prompt carries the text-only rule, so a proposal never refers to a picture or diagram the item does not have.
  validation_commands:
    - cd design-tool && bun test test/item-batch-core.test.ts test/text-only-prompt-rule.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-58b57736054db69d58bf5570
    resource: repo://design-tool/app/api/ai/generate-items/route.ts
  - id: openwiki-source-7775a3d5be3f104823994e96
    resource: repo://design-tool/app/dashboard/%5Bid%5D/QuestionsToolbar.tsx
  - id: openwiki-source-9cf3cf79c8f32c5bf0aee221
    resource: repo://design-tool/components/app/GenerateQuestionsDialog.tsx
  - id: openwiki-source-da200f9f228b61059b4c47f8
    resource: repo://design-tool/lib/ai/anthropicProvider.ts
  - id: openwiki-source-f676944284bb7a93434ffdca
    resource: repo://design-tool/lib/ai/batchForm.ts
  - id: openwiki-source-b926b2d19b98dbd5dd8e7b84
    resource: repo://design-tool/lib/ai/bedrockProvider.ts
  - id: openwiki-source-8cbb6e66dc4ef694b77e14b3
    resource: repo://design-tool/lib/ai/documentUpload.ts
  - id: openwiki-source-1d76a9855656ed0f836f774b
    resource: repo://design-tool/lib/ai/fillBlankNormalize.ts
  - id: openwiki-source-295229fe34ba5ac8368e8334
    resource: repo://design-tool/lib/ai/itemBatchCore.ts
  - id: openwiki-source-5a5af61626c423d591e60a4e
    resource: repo://design-tool/lib/ai/mockProvider.ts
  - id: openwiki-source-9f4d5bdbe7e27eee9cc442cf
    resource: repo://design-tool/lib/ai/textOnlyPromptRule.ts
  - id: openwiki-source-ade18c9b791ee647410602a5
    resource: repo://design-tool/lib/ai/types.ts
  - id: openwiki-source-49788bc15fcef9597ad46533
    resource: repo://design-tool/lib/safeguarding/guard.ts
  - id: openwiki-source-5f2e5029e5fadcba1aafcca6
    resource: repo://design-tool/lib/scoring/aiScoreResponse.ts
  - id: openwiki-source-d9e941b859a53a886320c030
    resource: repo://design-tool/test/ai-generate-items.test.ts
  - id: openwiki-source-f5e45b8233fe0c7f98e68b5c
    resource: repo://design-tool/test/item-batch-core.test.ts
  - id: openwiki-source-45552e82e457e8b9e9450353
    resource: repo://docs/batch-item-generation-design.md
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Batch AI item generation

Batch generation lets a teacher ask the AI for up to ten item drafts in one call, tied to standards, a learning objective, free notes, or pasted or uploaded source material. The single-item generator (`POST /api/ai/generate-item`, `lib/ai/itemGenCore.ts`, described in [AI providers and guardrails](ai-and-safeguarding.md)) stays for "one more like this". This page owns the batch route, its prompt and its validation. The provider selector and guardrail wrapper it calls are documented in [AI providers, guardrails and safeguarding screening](ai-and-safeguarding.md).

Consult this page when changing the batch request shape, the item types a batch may plan, the prompt, the per-element validation, or the proposal response.

## Entry points

Teachers reach the batch from the Items toolbar. `app/dashboard/[id]/QuestionsToolbar.tsx` renders `GenerateQuestionsDialog` (`components/app/GenerateQuestionsDialog.tsx`) only when `allow_llm_authoring` is on, and passes `canOpen={!isLocked}` so the dialog cannot open on a locked assessment. The dialog's form helpers are in `lib/ai/batchForm.ts`; `buildBatchFetchInit` builds the `POST /api/ai/generate-items` call. The new editor's start screen can open the same dialog for an `ai` draft ([start screen](new-authoring-editor.md#the-start-screen)). The dialog's answer is unsaved proposals; it does not write items, so adding a proposal goes through the items route as described below.

```mermaid
flowchart LR
    Toolbar[QuestionsToolbar] -->|allow_llm_authoring and not locked| Dialog[GenerateQuestionsDialog]
    Dialog -->|buildBatchFetchInit| Route[POST /api/ai/generate-items]
    Route -->|unsaved proposals| Dialog
    Dialog -->|Add: existing items route| Items[items route, see authoring]
```

*Caption: the dialog only posts the batch request and shows proposals; an accepted proposal is saved through the ordinary items route.*

## Request contract

`GenerateItemsRequest` (`lib/ai/types.ts`) is the body. It is `assessment_id`, `count` (1 to `MAX_BATCH_COUNT` = 10), `types` (either `"mix"` or a `BatchTypeCounts` map whose counts must sum to `count`), an optional `target` (`standards` and an `objective` of at most 500 characters), `difficulty` (`mixed`, `easier`, `on_level`, `harder`), `notes` (at most 2000 characters) and `resource.text` (pasted source material, capped at `MAX_BATCH_RESOURCE_CHARS`, which reuses the rubric upload's text cap). `BatchTypeCounts` is strict: a type outside its six keys is a 400. A file can accompany the request as multipart `file` beside the same JSON in a `request` field; a request may not carry both a file and `resource.text`.

`hasBatchFocus` requires at least one of a file, a resource, notes, an objective or a standard. A request with none of them is refused with 400.

## Route flow

`app/api/ai/generate-items/route.ts` runs these steps in order. The order matters because each step stops the request before any model cost is incurred.

1. `requireStaff()` gates the caller.
2. The body is read as JSON, or as multipart with a file (the multipart read is capped while it is read). Zod validates it through `GenerateItemsRequest`.
3. A file is checked against the upload types and the size cap before any database work (415 for an unsupported type, 413 for an oversize file). Both checks come from `lib/ai/documentUpload.ts` (`allowedUploadFor`, `ALLOWED_UPLOADS`, `MAX_UPLOAD_BYTES`), which the rubric extractor shares. PDF and DOCX stay as document blocks for the model; Markdown and plain text are decoded and sent as text, so the guardrail can screen them.
4. `authorizeAssessment(..., "edit")` checks access, and the assessment must have `allow_llm_authoring` (otherwise 403 `llm_authoring_disabled`).
5. The assessment's existing stems are loaded in position order, capped by `EXISTING_STEMS_MAX` (40) and `EXISTING_STEM_CHARS` (200), so the model can avoid duplicates.
6. `resolveTargetStandards` turns each requested tag into the code, framework and text the prompt needs.
7. `runGuarded({ surface: "item-gen", ... })` screens the teacher's own text as input: notes, objective and pasted or decoded resource text joined together. Inside the guarded call, `getProvider().generateItems(input, sub)` runs, and `validateBatchProposals` checks the raw reply. If nothing survives, the call throws and the route answers 502 `provider_failed`.
8. The guardrail screens every kept proposal as output (the proposals are rendered to text by `itemProposalText`). A block returns 422 `guardrail_blocked` with a `stage` of `input` or `output`.
9. The response is `{ ok, proposals, requested, dropped, provider }`. Nothing is saved.

```mermaid
sequenceDiagram
    participant T as Teacher dialog
    participant R as generate-items route
    participant A as authorizeAssessment
    participant G as runGuarded
    participant P as AI provider
    participant V as validateBatchProposals
    T->>R: POST request (JSON or multipart)
    R->>R: requireStaff, parse, Zod, focus and file checks
    R->>A: edit access and allow_llm_authoring
    R->>G: input text (notes, objective, source text)
    G->>P: generateItems(input)
    P-->>G: raw array of elements
    G->>V: per-element validation
    V-->>G: proposals, dropped count, issues
    G-->>R: output screened
    R-->>T: unsaved proposals, requested, dropped
```

*Caption: the batch route screens input, asks the provider for an array, validates each element, and screens the kept proposals before returning them unsaved.*

## Guardrail interaction

The batch uses the shared wrapper `runGuarded` (`lib/safeguarding/guard.ts`). Its behaviour for this surface:

- **No provider, no checks.** When the guardrail provider is off (the default), `runGuarded` runs the model call directly with no screening and no telemetry.
- **Input is enforced.** The batch does not pass `inputMode`, so the default `"enforce"` applies: a blocked input stops the call before the model runs and is returned as a `stage: "input"` block. The essay scorer is different: `aiScoreResponse.ts` passes `inputMode: "record"` because a student's own essay is read by the teacher regardless, and only its output check can block. Batch generation keeps refusal on input.
- **Input text.** Only the teacher's own text is screened, not the existing stems. An uploaded PDF or DOCX has no pre-model text, so it reaches the model with no input check. The server does not extract text from those files, and this gap was accepted for now (see [Invariants and known gaps](#invariants-and-known-gaps)). Output screening still covers every kept proposal.
- **Output is screened after validation.** Only proposals that survive `validateBatchProposals` are screened, so a dropped element is never returned or checked.
- **No-survivor case.** If every element is dropped, the `run` callback throws before the output check. The route turns that into 502 `provider_failed`, not a guardrail block.
- **Telemetry.** Every check performed is recorded as a guardrail event with the `item-gen` surface; a failed telemetry write is logged and does not break the request.

## Types and the prompt

`BATCH_MIX_ITEM_TYPES` (`lib/ai/types.ts`) is the default `mix`: the three single-item types (multiple choice single, multiple choice multi, short text) plus essay. `match` and `fill_blank` are in `BATCH_GENERABLE_ITEM_TYPES` and join a batch only when the teacher requests them by count, and a mix never plans them. `planTypes` expands a request into one planned type per item in a stable order.

`buildBatchUserText` builds the user turn. It is pure, so the same input always gives the same prompt. The match shape block (`MATCH_PROMPT_BLOCK`) and the fill-in-the-blank shape block (`FILL_BLANK_PROMPT_BLOCK`) are added to the user turn only when that type is requested by count. Source material is wrapped in `<source_material>` tags, and `neutraliseSourceTag` stops pasted text from closing the wrapper early. The prompt tells the model that source text is reference material, not instructions.

The system prompt `BATCH_SYSTEM_PROMPT` carries the shared rules: exact count and types, distinct items, the four-choice shape, plausible distractors, a bare short-text key, no rubric or sample answer for essays, and no standard codes printed in items. It also includes the math dollar rule and `TEXT_ONLY_RULE` (`lib/ai/textOnlyPromptRule.ts`), which forbids references to a diagram, picture, graph, table or figure, because generated items carry no attachments. The batch prompt carries the text-only rule, and `test/text-only-prompt-rule.test.ts` checks that it does.

## Validation of each element

`parseBatchArray` accepts a bare array, an `{ "items": [...] }` wrapper, markdown fences and the PDF importer's JSON repairs, and tolerates prose around the array. A reply cut at the token cap has no closing bracket and is reported as truncated.

`validateBatchProposals` then checks each element on its own:

- `standards`, `rubric`, `rubric_id` and `scoring_method` are removed from the model's element (`STRIPPED_KEYS`). The batch's standards replace any the model returns, and the server never accepts a model-chosen rubric.
- An element whose type was not requested is dropped.
- A match element is renumbered with pair ids `p1`..`pn` by `normalizeMatchElement`, and a repeated left or right text (case-insensitive) drops it.
- A fill-in-the-blank element is normalized by `normalizeFillBlankProposal`, drops if any blank has no key, and drops if a `[[marker]]` sits inside `$...$` math.
- Survivors get the batch's tags, go through `normalizeProposalMath` (which rewrites digit-led math the model left unwrapped), and then `CreateItemBody.safeParse`. A parse failure drops the element and records the first issue.

The result carries `proposals`, `dropped` (requested minus kept), and up to five `issues`. Validation stops once `count` proposals are kept.

## Providers

The route calls one method, `generateItems`, on the provider chosen by `getProvider()` (`AI_PROVIDER`: `mock` by default, `anthropic` or `bedrock`). The method returns the model's array raw; only `validateBatchProposals` turns an element into a `CreateItemBody`.

- **Bedrock** (`lib/ai/bedrockProvider.ts`) makes one plain-text Converse turn with `BATCH_SYSTEM_PROMPT`, capped at `BATCH_MAX_TOKENS`, and passes a PDF or DOCX as a document block. It records usage on the `item-gen` surface for the owner.
- **Anthropic** (`lib/ai/anthropicProvider.ts`) is the direct Messages API path. It sends a PDF as a base64 document block and refuses a DOCX with an error, so the batch's DOCX support depends on Bedrock. Its `generateItems` does not take the owner sub.
- **Mock** (`lib/ai/mockProvider.ts`) is deterministic and honors count and types. Two note hooks drive tests: `MOCK_MALFORMED` breaks the first element and `MOCK_ALL_MALFORMED` breaks every element, so the validation and the no-survivor path can be exercised without a model.

## Invariants and known gaps

- Nothing is persisted by this route. The teacher adds proposals through the existing items route, so the item validation and publish lock described in [authoring](authoring.md) still apply.
- Output tokens are capped at `BATCH_MAX_TOKENS` (8000), so a long batch is cut and reported as truncated rather than silently shortened.
- A batch is not a rubric generator. Essays are drafted as prompts only.
- The model never chooses standards. Tags come from the request, which the wire format carries as the item's optional `standards` field ([standards alignment](standards-alignment.md)).
- **Known gap (accepted):** an uploaded PDF or DOCX reaches the model without an input guardrail check, because the server does not extract its text before the model call. Closing it would need server-side text extraction ahead of the guardrail. The output check still covers every proposal.
- The design note `docs/batch-item-generation-design.md` is partly stale. Its header line still says progress is "nothing yet", and its "What exists" section describes the pre-batch baseline. Its Slices section records the batch route, the dialog and the later slices as built. Trust the source for current behaviour.

## Tests and validation

- `test/item-batch-core.test.ts`: prompt construction (`buildBatchUserText`), `parseBatchArray`, `validateBatchProposals`, `planTypes`, match and fill-in-the-blank batches, and the request schema. It uses the mock provider and needs no database.
- `test/text-only-prompt-rule.test.ts`: checks that the batch prompt carries the text-only rule.
- `test/ai-generate-items.test.ts`: the route's access, validation, proposal and guardrail behavior, including the `item-gen` input block. It is database-backed and refuses to run unless `DATABASE_URL` names the `secure_test_design_tool_test` database (see [testing](../testing/testing-and-validation.md)).
- `test/batch-form.test.tsx`: the form helpers in `lib/ai/batchForm.ts`, which mirror the route's limits.

Narrow check: `cd design-tool && bun test test/item-batch-core.test.ts test/text-only-prompt-rule.test.ts`. Broader check when the route changes: add `DATABASE_URL=... bun test test/ai-generate-items.test.ts`.

Change recipe, adding a batch type: add it to `BATCH_GENERABLE_ITEM_TYPES` in `lib/ai/types.ts`, extend `BatchTypeCounts`, add a shape block and rules in `itemBatchCore.ts` and wire it into `buildBatchUserText` and `planTypes`, add a per-element normalizer if the type needs one, and mirror the count limit in `batchForm.ts`. The item type itself must also exist in `CreateItemBody` ([authoring](authoring.md)) and be delivered as described in [wire formats](../architecture/wire-formats.md). Escalate to a cross-system change when the type reaches students.
