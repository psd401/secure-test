---
type: Subsystem Reference
title: Scoring, results and score corrections
description: How responses become scores in the design tool, covering auto, AI and human scoring, the teacher review queue and approval, the proposed/final/superseded/research score statuses, the results matrix, rescore, change score, pass back, instant feedback and reporting views.
tags: [scoring, results, rubrics, reporting]
openwiki:
  roles: [domain, workflow]
  change_kinds: [lifecycle, persistence]
  source_paths:
    - design-tool/lib/scoring/auto.ts
    - design-tool/lib/scoring/runAutoScoring.ts
    - design-tool/lib/scoring/aiScoreResponse.ts
    - design-tool/lib/scoring/withheldFeedback.ts
    - design-tool/lib/scoring/results.ts
    - design-tool/lib/scoring/rescore.ts
    - design-tool/lib/scoring/maxPoints.ts
    - design-tool/lib/scoring/weight.ts
    - design-tool/lib/api/reviewActions.ts
    - design-tool/app/api/assessments/[id]/rescore/route.ts
    - design-tool/app/api/assessments/[id]/review-queue/route.ts
    - design-tool/lib/api/changeScore.ts
    - design-tool/lib/api/passBackAttempt.ts
    - design-tool/lib/feedback/attemptFeedback.ts
    - design-tool/lib/scoring/methodLabel.ts
    - design-tool/lib/safeguarding/alerts.ts
    - design-tool/app/api/scores/[scoreId]/approve/route.ts
    - design-tool/lib/scoring/aiBatch.ts
    - design-tool/app/api/attempts/[attemptId]/score-ai/route.ts
    - design-tool/components/app/ScoreEssaysWithAiControl.tsx
    - design-tool/app/api/responses/[responseId]/rescore-ai/route.ts
    - design-tool/lib/scoring/rubricMismatch.ts
    - design-tool/lib/rubric/allOrNothing.ts
    - design-tool/app/dashboard/[id]/AllOrNothingNote.tsx
    - design-tool/lib/ai/essayScorer/scoreCore.ts
    - design-tool/lib/ai/essayScorer/bedrockProvider.ts
  symbols: [scoreResponse, runAutoScoringPass, buildResults, planRescore, applyRescore, effectiveScoringMethod, shortTextMatches, aiScoreResponse, runEssayScorer, scoreClaimed, AI_SCORING_CLAIM_TTL_MINUTES, aiBatchCounts, HYBRID_AUTO_FINALIZE_CONFIDENCE, hasInjectionAlert, isAiUnreviewed, finalMethodWord, scoreEssaysSummary, rubricMismatchDetail, rubricMismatchSummary, RubricMismatchError, allOrNothingWarning]
  test_paths:
    - design-tool/test/scoring-auto.test.ts
    - design-tool/test/ai-batch-counts.test.ts
    - design-tool/test/score-essays-with-ai-control.test.tsx
    - design-tool/test/results.test.ts
    - design-tool/test/rescore.test.ts
    - design-tool/test/change-score.test.ts
    - design-tool/test/superseded-scores.test.ts
    - design-tool/test/essay-scorer.test.ts
    - design-tool/test/hybrid-labels.test.ts
    - design-tool/test/review-queue.test.ts
    - design-tool/test/safeguarding-screening.test.ts
  invariants:
    - At most one score per response has status final (partial unique index).
    - Proposed AI scores never count toward totals until a human or the hybrid confidence gate finalises them.
    - Pass back and rescore supersede finals rather than deleting them.
    - A final AI score with null reviewed_by_sub is labelled "AI, not reviewed"; approving it sets reviewed_by_sub in place and writes no new row.
    - Under Hybrid, an answer with any prompt-injection alert always gets a proposal, never a final.
  validation_commands:
    - cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/scoring-auto.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-14T08:03:58.388Z
sources:
  - id: openwiki-source-70e4796b93bb9076233ae0c9
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/rescore/route.ts
  - id: openwiki-source-64643926b4ca8ff43ed79702
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/review-queue/route.ts
  - id: openwiki-source-3b70ab2513903317f08e0542
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/score-ai/route.ts
  - id: openwiki-source-48f1b2ce03a521429c6a04e0
    resource: repo://design-tool/app/api/responses/%5BresponseId%5D/rescore-ai/route.ts
  - id: openwiki-source-795cce5409b779f23cf1b8f9
    resource: repo://design-tool/app/api/responses/%5BresponseId%5D/score/route.ts
  - id: openwiki-source-12e728c7af810bf1a71373c1
    resource: repo://design-tool/app/api/scores/%5BscoreId%5D/approve/route.ts
  - id: openwiki-source-aa0fac120ab39e9616fd30fe
    resource: repo://design-tool/components/app/ScoreEssaysWithAiControl.tsx
  - id: openwiki-source-8287a2ce24d24ee72385d199
    resource: repo://design-tool/db/migrations/0009_ambitious_famine.sql
  - id: openwiki-source-8f31aca9dd6f315657e14763
    resource: repo://design-tool/db/schema.ts
  - id: openwiki-source-a2454ebdde2d137ec3aead56
    resource: repo://design-tool/lib/ai/essayScorer/bedrockProvider.ts
  - id: openwiki-source-7edcc68d24e9d8f5814351c2
    resource: repo://design-tool/lib/ai/essayScorer/scoreCore.ts
  - id: openwiki-source-cd6e83ac17f506480f3df658
    resource: repo://design-tool/lib/api/changeScore.ts
  - id: openwiki-source-c3b2c2c1c20ed12eaa24fc2d
    resource: repo://design-tool/lib/api/passBackAttempt.ts
  - id: openwiki-source-782516b8b8c33335ad1107d7
    resource: repo://design-tool/lib/api/reviewActions.ts
  - id: openwiki-source-489fd7743160b79d1730a802
    resource: repo://design-tool/lib/rubric/allOrNothing.ts
  - id: openwiki-source-fb9c824c78920165934aaf42
    resource: repo://design-tool/lib/scoring/aiBatch.ts
  - id: openwiki-source-5f2e5029e5fadcba1aafcca6
    resource: repo://design-tool/lib/scoring/aiScoreResponse.ts
  - id: openwiki-source-8d9451ce8fde1239349f08ad
    resource: repo://design-tool/lib/scoring/auto.ts
  - id: openwiki-source-73baefd7ed3961a882e3db29
    resource: repo://design-tool/lib/scoring/maxPoints.ts
  - id: openwiki-source-b80b1cf397c9f6609517dde0
    resource: repo://design-tool/lib/scoring/methodLabel.ts
  - id: openwiki-source-a9957a63e82721f4d46d7d19
    resource: repo://design-tool/lib/scoring/rescore.ts
  - id: openwiki-source-fe14acc6491cfea7e156d698
    resource: repo://design-tool/lib/scoring/results.ts
  - id: openwiki-source-73d5e5857873d45a2ee486c0
    resource: repo://design-tool/lib/scoring/rubricMismatch.ts
  - id: openwiki-source-55a8cfe376f74aff68f48699
    resource: repo://design-tool/lib/scoring/runAutoScoring.ts
  - id: openwiki-source-fdd9707ced6213099ec56052
    resource: repo://design-tool/lib/scoring/weight.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-14T08:03:58.388Z" }
---

# Scoring, results and score corrections

Scores live in the append-only `scores` table (see [data model](data-model.md#tables-by-domain)). Every response can accumulate rows; the history is the audit trail. This page explains who writes which row, and how corrections keep that history intact.

## Who writes a score

| Method | Producer | Status written | Entry point |
|---|---|---|---|
| `auto` | Deterministic key comparison | `final` directly | `scoreResponse` in `lib/scoring/auto.ts`, driven by `runAutoScoringPass` in `lib/scoring/runAutoScoring.ts` |
| `ai` | Essay scorer provider | always `proposed` (a human finalises) | `lib/scoring/aiScoreResponse.ts`, routes `score-ai` (per attempt) and `rescore-ai` (per response) |
| `hybrid` item setting | AI, then confidence gate | `final` when confidence is at least `HYBRID_AUTO_FINALIZE_CONFIDENCE` and no prompt-injection alert exists on the answer, else `proposed` | `aiScoreResponse.ts`; see [Hybrid and unreviewed AI scores](#hybrid-and-unreviewed-ai-scores) |
| `human` | Teacher | `final` | `app/api/responses/[responseId]/score`, `app/api/scores/[scoreId]/approve` |

`effectiveScoringMethod(type, config)` in `lib/api/items.ts` resolves the item's method: an explicit `items.config.scoring_method` wins. Otherwise the per-type default `DEFAULT_SCORING_METHOD` applies (MC, short text, match, order, hotspot, table and fill-in-the-blank are `auto`; essay and drawing upload are `human`), with one override: a table or fill-in-the-blank item with no key (`cell_keys` or a keyed blank) defaults to `human` and flips to `auto` when the first key is saved (the E3-F1 rule; `items-api.test.ts`, "E3-F1: effective scoring method follows cell_keys"). The schema's `ScoringMethodSchema` is `auto | ai | human | hybrid`.

### Auto-scoring rules (`lib/scoring/auto.ts`)

- Multi-select MC is exact-set, all or nothing.
- Short text compares plain normalised text first (trim, collapse whitespace, case-fold). Only if that fails does it try, in order, numeric equivalence (`1/2` equals `0.5`, switched off per item by `exact_form`) and a formula fold (strips `$`, `\mathrm`, braces and subscripts so `H_2O` equals `H2O`, but `^` is kept because exponents change value). Each later step can only add matches. Students type these answers with the client's math keypad and formula preview, described in [math keypad](../client/math-keypad.md); the server never sees the keypad, only the typed text.
- [Table items](table-items.md) score per keyed cell; fill-in-blank per keyed blank (`tableMaxPoints`, `fillBlankMaxPoints`; the blank rules are in [fill-in-the-blank items](fill-in-the-blank.md#scoring-and-reading)). Items with no key return `null`, which callers count as skipped, never as zero.
- `match`, `order` and `hotspot` are all-or-nothing (1 point): a match needs every pair mapped to itself, an order needs the authored sequence exactly, and a hotspot needs the marked regions to equal the key. `table` and `fill_blank` score one point per keyed cell or blank, and `graph` scores per key shape through `graphPoints`. Each returns `null` (skipped) when it has no key.
- `runAutoScoringPass` is idempotent: it skips responses that already have a `final`, and ignores `research` rows when deciding that.

When the pass runs: in the same request as the student's own hand-in (`app/api/attempts/[attemptId]/submit/route.ts`) and on demand from the teacher score route (`app/api/attempts/[attemptId]/score/route.ts`). A scoring failure is logged and never fails the hand-in.

## Score status lifecycle

```mermaid
stateDiagram-v2
    [*] --> proposed: AI scorer
    [*] --> final: auto or human
    proposed --> final: teacher approves
    final --> superseded: pass back, rescore, change score
    [*] --> research: corpus runner
    superseded --> [*]
```

Score statuses on a response row. `research` rows are written only by the scoring-corpus runner and are invisible to teacher surfaces.

- The partial unique index `scores_one_final_per_response_unq` allows one `final` per response. Superseding frees the slot so the next hand-in (or the correction itself) can write a new final.
- **Pass back** (`lib/api/passBackAttempt.ts`, design note `docs/pass-back-design.md`): one transaction flips a submitted attempt to `in_progress`, supersedes every `final`, and records a `passed_back` event. `proposed` rows are left alone. A timed assessment requires a new deadline, written to `deadline_override_at`.
- **Rescore with current key** (`lib/scoring/rescore.ts`, `POST /api/assessments/[id]/rescore`): `planRescore` is pure, and `loadRescorePlan` feeds it the handed-in, non-practice rows. `applyRescore` supersedes only `auto` finals whose answer now scores differently and inserts a new `auto` final with `rationale.changed_from`; an answer that had no final gets a first `auto` final with `rationale.rescored`. Each write is guarded on the old row still being the same `final` with method `auto`, so a score changed in the meantime is skipped, not overwritten. Teacher-set and AI finals that differ from the new key are counted as `kept` and left alone. The route's `dry_run` only counts, and a real run with nothing to change answers 409 `nothing_to_rescore`.
- **Rescale** (B1 slice 3, same module): when an item's points changed, a non-`auto` final on it is not rescored. Its fraction is put on the new maximum (`applyWeight` in `lib/scoring/weight.ts`), keeping its method, scorer, reviewer and rationale and adding `rationale.rescaled_from`. It is written with the same flip-then-insert guard and counted as `rescaled`.
- **Change score** (`lib/api/changeScore.ts`): supersedes a `final` with a new human final and writes a `score_changed` event.
- **Earlier scores** (`lib/scoring/supersededScores.ts`, `listSupersededScores`): the only reader of `superseded` rows. It feeds the per-student "Earlier scores (before pass back)" section. Every row is labelled with a `cause`: `changed` when a later score on the same response names it in `rationale.changed_from.score_id`, otherwise `pass_back`. Every other surface (results, CSV, print, work packet, review queue, auto-scoring pass) reads only `final`, so superseded rows stay out of totals. Tests: `superseded-scores.test.ts`.
- **Answer restore** (`restoreAnswerVersion` in `lib/api/restoreAnswer.ts`): a teacher with edit access makes an earlier saved text version current. A restore on a handed-in attempt supersedes that answer's scores, and the restored answer waits for a new score. The capture, guard and sweep rules are in [answer history](answer-history.md).

Staff-only event kinds (`STAFF_ONLY_ATTEMPT_EVENT_KINDS`) are written by these routes and can never be posted by the client ([sittings and attempts](sittings-and-attempts.md#events-and-the-monitor)).

## Teacher review queue and approval

Human scoring is driven from a per-assessment queue rather than from each attempt.

- `GET /api/assessments/[id]/review-queue` (`view` access) lists responses on the assessment's **submitted, non-practice** attempts whose item's effective method is not `auto` and that have no `final` row. Auto items never appear (they were finalised at hand-in), and neither do practice hand-ins. Each entry is grouped by `proposed`: `null` means "needs a manual score", a non-null proposal means "AI suggestion awaiting approve or override". Stems reach the queue rendered, so teachers score a fraction, not KaTeX source. The response also returns `unreviewed` (the "Finalized by AI — not reviewed" list, see below), `sections`, and `ai_batch` (the count behind the queue's **Score all with AI (n)** control, edit access only; see [batch and per-essay AI scoring](#batch-and-per-essay-ai-scoring)). `?section=` filters the lists using `lib/scoring/sectionFilter.ts`. A short-answer card lists the levels that earn points, with their points and descriptors (`ShortAnswerCredit` in `ScoringQueue.tsx`, which renders nothing for other types), so the teacher can judge the proposal against the key. Each card also has a teacher comment box (`TeacherFeedbackBox`); what a student later reads from it, and from the AI's comments, is set by [feedback release](feedback-release.md).
- **First AI proposal (R-4).** A needs-manual card for an `ai` or `hybrid` item with no proposal offers **Score with AI** (`ScoreWithAiRow` in `app/dashboard/[id]/scoring/ScoringQueue.tsx`), which posts to the same per-response `rescore-ai` route as **Re-run AI**. `offersAiScoring` decides it: a `human` item never offers one, and once a proposal exists the card shows Re-run AI instead.
- **Manual score** (`app/api/responses/[responseId]/score`) and **change score** share `checkManualScore` in `lib/api/reviewActions.ts`. `max_points` must equal the entry maximum `entryMaxPoints` (`lib/scoring/maxPoints.ts`): the rubric's maximum on a rubric item, otherwise the item's weighted maximum (its `points` weight when set, else the natural maximum such as keyed cells, keyed blanks, graph shapes or 1). A rubric total is stored on the item's weight by `scaleEntry`. An unscored (planning or notes) essay answers `409 item_unscored`, and a No Score reason is accepted only on a rubric item of a district assessment. This keeps every student's totals comparable. When `criterion_scores` are sent they are validated against the scoring view, which expands single-point rubrics into the derived `.below/.meets/.exceeds` levels the queue offers.
- **Approve** (`app/api/scores/[scoreId]/approve`) on a `proposed` AI row inserts a new `final` row copying the proposal's numbers and rationale. The method stays `ai` and the scorer stays the model id, while `reviewed_by_sub` records the approving teacher. The proposal row stays as audit trail. Approve on a `final` AI row with no reviewer marks that row reviewed in place (no new row, and a repeat press returns the row as it stands). Approve refuses a `research` row as `not_found`, any other non-proposal as `not_a_proposal`, and a response that already has a final as `409 final_exists`; the insert uses `onConflictDoNothing` to close the race with a concurrent score. If the item's points changed after the proposal was made, the approval is written on the current maximum with the same share and `rationale.rescaled_from`, so an approved score is never on a stale scale.
- Every action in this chain loads the response through `loadResponseChain`, which uses `authorizeAttempt(..., "edit")` and returns `404` for other teachers' rows, and `400 attempt_not_submitted` for unsubmitted attempts.

Invariant: approval and manual scoring never edit a score's points or status. They only append a `final`, and let the partial unique index arbitrate races. The one in-place write is approving an unreviewed final AI score, which sets `reviewed_by_sub` only. An attempt enters the queue only once it is submitted, by student hand-in or teacher hand-in ([sittings and attempts](sittings-and-attempts.md)); `loadResponseChain` ignores `research` rows when it checks for an existing final, and approval never edits the proposal, so an override goes through the manual score or change score path instead. Test focus: `review-queue.test.ts` and `change-score.test.ts`.

## Batch and per-essay AI scoring

The results matrix ([reporting and packets](reporting-and-packets.md)) shows **Score essays with AI (n)** to users with edit access once a section is chosen. The teacher review queue shows the same control, **Score all with AI (n)**, at the top (added 2026-10-28, from beta feedback that asked to batch AI scoring and then review): it reads `ai_batch` from the review-queue response, so the queue and Results show the same count for a section (the route's comment names the same count), and it stays disabled under "All sections" (D-2). The button scores that section's handed-in essays. The browser does the batch: it posts once per student to `POST /api/attempts/[attemptId]/score-ai` and keeps three students in flight (`CONCURRENCY` in `components/app/ScoreEssaysWithAiControl.tsx`), so each request stays well under the load balancer's idle timeout and one failed student does not stop the rest. Pressing again after a closed tab or a failure sends only what is still unscored.

`aiBatchCounts` in `lib/scoring/aiBatch.ts` produces the (n). It counts essays that `isAiBatchItem` accepts (essay, effective method `ai` or `hybrid`, rubric present), whose text has a non-space character, that have no non-research score row, and that have no unforced prompt-injection alert. The route stays the authority: it runs the same skip rules, screens lazily, and withholds flagged answers at press time. The provider and guardrail behind each model call are described in [AI and safeguarding](ai-and-safeguarding.md).

```mermaid
sequenceDiagram
    participant B as Results page browser
    participant R as score-ai route
    participant A as aiScoreResponse
    participant P as Essay scorer provider
    participant DB as responses and scores
    B->>R: POST score-ai for one attempt
    R->>DB: read responses and non-research score rows once
    loop each essay still unscored
        R->>A: aiScoreResponse with skipIfScored
        A->>DB: UPDATE responses claim column if unclaimed or claim older than 5 minutes
        alt claim not granted
            A-->>R: in_progress
        else claim granted
            A->>DB: re-check for a non-research score row
            alt a score appeared meanwhile
                A-->>R: already_scored
            else still unscored
                A->>P: scoreEssay through the guardrail
                A->>DB: insert proposed or final row
                A->>DB: release claim
            end
        end
    end
    R-->>B: counts scored_proposed, scored_final, already_scored, withheld, screening_failed, in_progress, rubric_mismatches
```

Caption: one batch request per student; each essay is claimed before the model call, so two overlapping batches score it once.

- **The claim.** `aiScoreResponse` (`lib/scoring/aiScoreResponse.ts`) takes a claim with one atomic `UPDATE` of `responses.ai_scoring_claimed_at` (migration `0061_ai_scoring_claim.sql`; see [data model](data-model.md)). A claim is only taken when the column is null or older than `AI_SCORING_CLAIM_TTL_MINUTES` (5). The claim is not held in a transaction, because a pool connection must not wait through a 5 to 30 second model call (the pool allows 5 connections). The release in `finally` matches the exact claim value, so it never clears a takeover's claim. A claim left by a task that died expires on its own.
- **Outcomes.** A lost claim returns `in_progress`. With `skipIfScored` (the batch only), a non-research score row that appears after the request's snapshot returns `already_scored`. The other outcomes are `scored` (with status `proposed` or `final`), `not_ai`, `unscorable` (no rubric, or an empty answer), `blocked`, `provider_error`, `already_final` and `rubric_mismatch` (see [rubric mismatch](#rubric-mismatch)). The attempt-wide route's JSON reports `scored_proposed`, `scored_final`, `already_scored`, `skipped_not_ai`, `skipped_unscorable`, `blocked`, `withheld`, `screening_failed`, `in_progress`, `provider_errors`, `rubric_mismatches`, `rubric_mismatch_criteria` (the distinct criterion names) and `total_responses`.
- **Per-essay re-run.** `POST /api/responses/[responseId]/rescore-ai` (the queue's Score with AI and Re-run AI) does not pass `skipIfScored`, so it deliberately adds another proposal. It refuses with `final_exists` (409) once a final exists, `injection_flagged` (409) unless `force` is sent, and `scoring_in_progress` (409) when it loses the claim. A `rubric_mismatch` answers 422 with the criterion named in `detail`, and a `provider_error` answers 502. Unlike the batch route it does not skip an answer whose screening failed; it screens lazily, and `aiScoreResponse` then lands any unscreened hybrid answer as a proposal.
- **Known gap.** Lazy safeguarding screening runs before the claim in both routes, so two overlapping requests can both screen the same unscreened answer. The design note (`docs/ai-score-concurrency-design.md`) records this as unchanged.
- **AI short answers.** A `short_text` item scored `ai` or `hybrid` is sent to the same scorer with `kind: "short_answer"` (`aiScoreResponse.ts` sets it from the item type), which selects `SHORT_ANSWER_SCORE_SYSTEM_PROMPT` in `lib/ai/essayScorer/scoreCore.ts` instead of the essay prompt. That prompt treats brevity as expected and never lowers confidence for it, and it scores against the teacher's holistic key (`items.config.rubric`, see [authoring](authoring.md#concepts)). An essay answer sent to a short-answer item is `unscorable`. The prompt change is versioned with `ESSAY_SCORER_PROMPT_VERSION` (2026-10-27). Live model confidence on short answers was not yet verified against Bedrock when this was recorded (ledger entry 2026-10-27, hand-check rows 835–841), so the hybrid auto-finalize threshold has no measured short-answer basis yet.
- **Invariants.** The (n) and the route must agree: keep `isAiBatchItem` and the route's `isAiEligible` in step when either changes. A rubric-less essay or short answer is counted by the route as `skipped_unscorable`, but `aiBatchCounts` excludes it. Batch scoring writes only proposals and Hybrid finals, through the same `aiScoreResponse` path as the per-essay button, so the rules in [Hybrid and unreviewed AI scores](#hybrid-and-unreviewed-ai-scores) apply.
- **Tests.** `review-queue-ai-batch.test.ts` (the queue's `ai_batch` count per section, absent below edit access). `essay-scorer.test.ts`, describe `score-ai concurrency (claim)` (two concurrent batch runs score each essay once; a per-essay press during a batch answers 409 `scoring_in_progress`, and a later deliberate re-run still adds a proposal; a claim older than 5 minutes is taken over and a fresh one is honoured). `ai-batch-counts.test.ts` (`aiBatchCounts`, `isAiBatchItem`; needs the test database). `score-essays-with-ai-control.test.tsx` (tally, summary and the bounded `runPool`). `essay-scorer.test.ts`, case "a score that didn't fit the rubric is 422 rubric_mismatch naming the criterion (2026-12-09)", and `all-or-nothing-warning.test.ts` (the editor warning).

## What teachers see when some answers cannot be scored

A batch press does not fail as a whole when one answer cannot be scored. Each student is a separate request, and each answer ends in one outcome. The confirm dialog (`scoreEssaysDialogCopy`) says that answers already scored are skipped and asks the teacher to keep the page open. When the run ends, the dialog title becomes "AI scoring finished" and lists one line per non-zero outcome. `scoreEssaysSummary` in `components/app/ScoreEssaysWithAiControl.tsx` builds those lines in this order:

| Tally field | Line the teacher reads | Next step |
|---|---|---|
| `scored_proposed`, `scored_final` | "N written answers scored", split into answers waiting for review and answers finalized by AI under Hybrid | Review in the scoring queue |
| `withheld` | Held back: the answer looks like it tries to instruct the AI | Read it in the queue; Score with AI anyway is the only AI route |
| `screening_failed` | Not scored: the safety check did not answer | Run Score with AI again later |
| `in_progress` | Already being scored from another press | Check the queue in a minute |
| `blocked` | Stopped by the AI safety filter | Score by hand |
| `provider_errors` | Could not be scored: the AI did not return a usable score | Press again, or score by hand |
| `rubric_mismatches` | Could not be scored: the AI's score did not fit the rubric at the named criteria, and retrying will not help | Give those criteria a level for each point value, or score by hand |
| `failed_students` | Some students' answers could not be sent (network, 429 or 5xx) | Press again |
| `refused_students` | Some students' answers could not be scored from this page (other 4xx) | Reload and check edit access |
| `skipped_unscorable` | Essays with no rubric, or empty | None from this page |

If nothing is left to score, the summary reads "Nothing was left to score."

Two consequences matter for teachers. An answer that ends in `rubric_mismatch`, `provider_error`, `blocked` or `screening_failed` writes no score row, so it stays in the review queue without a proposal. `aiBatchCounts` still counts it in the (n), so the next press sends it again. A rubric mismatch repeats the same outcome until the rubric changes, which is why the summary says retrying will not help.

### Rubric mismatch

<!-- openwiki: broken internal link [rubric-fit-and-all-or-nothing.md] file "rubric-fit-and-all-or-nothing.md" does not exist. Fix the href or restore the target, then delete this comment. -->
A rubric mismatch means the AI chose points that no level of a criterion offers. The usual cause is partial credit on an all-or-nothing criterion, such as "4 or 0". The rule and the authoring warning are in [rubric fit and all-or-nothing](rubric-fit-and-all-or-nothing.md); this page covers only the scoring path.

1. The essay scorer's Bedrock provider retries a points mismatch. If its last attempt still fails, it throws `RubricMismatchError` with the criterion id (`lib/ai/essayScorer/bedrockProvider.ts`, `lib/ai/essayScorer/scoreCore.ts`). Other bounds slips, such as a criterion left out or scored twice, or a wrong total, remain plain errors.
2. `runEssayScorer` reports a points-mismatch bounds failure as `bounds`. `scoreClaimed` in `lib/scoring/aiScoreResponse.ts` turns it into `rubric_mismatch` with the criterion's display name. Any other bounds failure becomes `provider_error`. No score row is written.
3. On the per-essay route, `rescore-ai` answers 422 `rubric_mismatch` with the `rubricMismatchDetail` copy: the AI's score did not fit the rubric at the named criterion, retrying will not help, and the teacher should give that criterion a level for each point value or score the answer by hand.
4. On the batch route, `rubric_mismatches` counts the answers and `rubric_mismatch_criteria` lists the distinct criterion names. `rubricMismatchSummary` (`lib/scoring/rubricMismatch.ts`) writes the summary line.

### All-or-nothing warning in the editor

<!-- openwiki: broken internal link [rubric-fit-and-all-or-nothing.md] file "rubric-fit-and-all-or-nothing.md" does not exist. Fix the href or restore the target, then delete this comment. -->
`allOrNothingWarning` (`lib/rubric/allOrNothing.ts`) is shown by `AllOrNothingNote` in the assessment editor. It applies to an `ai` or `hybrid` essay whose rubric has a criterion with exactly two levels, zero and a positive value. The warning is shown before publishing, because a published rubric is locked. It warns and does not block, since a teacher may mean all-or-nothing. Its wording and the scorer behaviour behind it are in [rubric fit and all-or-nothing](rubric-fit-and-all-or-nothing.md).

## Hybrid and unreviewed AI scores

The `hybrid` method lets a confident AI score become `final` without a teacher. The reasoning behind these rules is in `docs/hybrid-scoring-transparency-design.md`. `aiScoreResponse` in `lib/scoring/aiScoreResponse.ts` makes that decision against `HYBRID_AUTO_FINALIZE_CONFIDENCE` (0.85, one global value in `lib/ai/essayScorer/scoreCore.ts`), the injection check, and `screenedForScoring` (`lib/safeguarding/screening/screen.ts`). The last one is the SEC-05 rule from the 2026-10-24 security audit: a screen that failed leaves no alert, so "never screened" must not look like "screened clean". An unscreened answer on a screened item therefore lands as a proposal, and the attempt-wide `score-ai` run skips such an answer for the run and counts it as `screening_failed`, leaving the retry to the next run. Practice attempts and item types the screener does not read are not affected.

```mermaid
flowchart TD
    A["AI scorer returns points and confidence"] --> B{"Item scoring method"}
    B -->|"ai"| P["proposed row"]
    B -->|"hybrid"| C{"confidence at least HYBRID_AUTO_FINALIZE_CONFIDENCE?"}
    C -->|"no"| P
    C -->|"yes"| D{"hasInjectionAlert on the answer?"}
    D -->|"yes"| P
    D -->|"no"| S{"answer screened, screenedForScoring?"}
    S -->|"no"| P
    S -->|"yes"| F["final row, reviewed_by_sub null"]
    P --> I["teacher approves: new final row with reviewer"]
    F --> J["teacher approves: reviewed_by_sub set in place"]
```

Caption: an AI score is final on its own only under Hybrid, and only when the answer carries no prompt-injection alert.

- **The signal is `reviewed_by_sub`.** An `ai` final with a null reviewer was finalized by the scorer. Every teacher approval, manual score and change score sets the reviewer, so the null value cannot be a teacher's decision.
- **Wording.** `isAiUnreviewed` and `finalMethodWord` in `lib/scoring/methodLabel.ts` give the per-student page "AI, not reviewed", "AI, approved by you" (only for the viewer who approved) or "AI, approved". The Change dialog (`lib/scoring/changeScoreDialog.ts`) and the work packet's `packetScoreHeading` (`lib/reporting/workPacket.ts`) have their own strings with the same rule.
- **Results.** A final AI cell with no reviewer shows `•` with the title "AI score, not reviewed (counted)". `unreviewedCountLine` (`methodLabel.ts`) gives the line above the matrix, which links to the queue at edit level. The results CSV's last column is `ai_not_reviewed`, appended after `unscored` so earlier columns keep their positions (`lib/scoring/results.ts`).
- **Queue.** The "Finalized by AI — not reviewed" list (`unreviewed` in the review-queue response, rendered in `app/dashboard/[id]/scoring/ScoringQueue.tsx`) shows read-only cards with Approve, which marks the score reviewed in place, and Change. Those cards show no confidence.
- **Students and gradebook are unchanged.** An auto-finalized score is final for instant feedback, Google Docs and the gradebook send, as before. The labels only tell teachers who reviewed it.
- **Editor copy.** Choosing Hybrid shows `HYBRID_HINT` in `app/dashboard/[id]/AssessmentEditor.tsx`. It says confident scores count at once and the teacher can still change any score. The copy is the only part of the choice that teachers read.

Tests: `test/hybrid-labels.test.ts` (each label string), `test/results.test.ts` (the `ai_not_reviewed` count and CSV column), `test/review-queue.test.ts` (the unreviewed list and approval in place), `test/safeguarding-screening.test.ts` (the injection rule). Narrow check: `cd design-tool && bun test test/hybrid-labels.test.ts`.

## Withheld feedback after an output block

When the guardrail's output check stops the AI's written feedback, the live path still keeps the score. `runEssayScorer` (`lib/scoring/aiScoreResponse.ts`) is called with `withholdBlockedFeedback: true` from `scoreClaimed`, so an output-stage block returns the parsed result through `withholdFeedback` (`lib/scoring/withheldFeedback.ts`): every `overall_rationale` and criterion rationale is set to `""`, while points, levels and confidence are kept. The filter labels come from `withheldFilterLabels` and are stored on the row as `rationale.feedback_withheld.filters`, with category names only and never matched text. The corpus runner does not set the flag and still counts a block.

- **Always a proposal.** A withheld result is never finalized, even under Hybrid, because `scoreClaimed` skips the auto-finalize check when `feedbackWithheld` is set. A teacher reads the score before it counts. The row is written as `proposed`.
- **Labels.** `describeWithheldFilters` turns category names into teacher wording (for example `PROFANITY` becomes "profanity word list"); unknown categories are lower-cased. The queue names the filter for the teacher.
- **Students see no feedback for that answer, and the proposal does not count** until a teacher approves it. A "Feedback unavailable" label and a results-page notice are not built (see the [backlog](../quickstart.md#backlog)).
- **Tests.** `test/essay-scorer.test.ts`, case "output block → proposal with feedback withheld, never final; corpus path still blocked". It asserts the blanked rationale, `feedback_withheld: { filters: ["blockme"] }`, and that the stored JSON never contains the matched word.
- **Change guidance.** Keep the never-final rule in `scoreClaimed` if the finalize logic changes. The filter categories are the only guardrail detail stored on the score; do not add matched text to `rationale`.

## Results and reporting

- `buildResults` (`lib/scoring/results.ts`) builds the teacher matrix of submitted, non-practice attempts by items. Only `final` scores count; unfinished cells report `proposed_pending`, `unscored` or `no_response`. `max` is an assessment-level constant: the sum of `itemMaxPoints` over the items, so it follows each item's weight, and an unscored essay counts 0. `percent` stays blank until every cell is scored. An unscored question reports `no_points`, never holds `percent` back, and is never counted as pending. Students are resolved against the assessment owner, not the viewer: `assessmentOwner` (same file) reads the owner's sub and email from the assessment row, falling back to the newest sitting's `owner_email` for rows that predate migration 0038. A co-teacher's results therefore resolve students and section labels against the owner's roster. Other callers of the helper are `sectionEnrolment` (the section count), safeguarding alerts, the accommodations preview and the section-options route.
- **Attempt 1** (U-25 slice 2, `lib/scoring/attemptOne.ts`): each results row carries `attempt_one`, the score before a pass back for another try, rebuilt from `attempt_events` and score history. A round that ended in a `teacher_hand_in` is an extension and never attempt 1; an answer with no score in the round makes it `not_fully_scored`. Results and the per-student page show Attempt 1 and Change (`attemptOneDisplay`); the CSV adds `attempt_1` and `change` only when a row has one. Tests: `attempt-one.test.ts`, `results-attempt-one.test.ts`.
- Reporting views (matrix, per-student page, print report, and the printable work packet) render at `app/dashboard/[id]/results/*`; their pure logic lives in `lib/reporting/` and is described in [reporting views, printable work packets and run comparison](reporting-and-packets.md).
- **Instant feedback** (`lib/feedback/buildFeedback.ts`, `attemptFeedback.ts`): settings `student_feedback` (`off | score | right_wrong | answers`) and `answers_release` (`at_hand_in | on_release`) on the assessment. The submit route builds feedback from the finals the same request just wrote, only for the student's own hand-in and never after a pass back, and records a `feedback_shown` event. Answer keys reach the student only at the `answers` level and after release (`app/api/assessments/[id]/release-answers`). The student's results and handed-in pages are described in [instant feedback on the client](../client/instant-feedback.md).
- Essay scoring is driven by the rubric stored on the item (`items.config.rubric`, `RubricSchema` in [wire formats](../architecture/wire-formats.md)); the rubric library and rubric extraction are covered in [authoring](authoring.md). AI provider plumbing and the guardrail that wraps scoring calls are in [AI and safeguarding](ai-and-safeguarding.md).
- Every AI score row is stamped with `prompt_version` from its provider (`ESSAY_SCORER_PROMPT_VERSION`, written in `lib/scoring/aiScoreResponse.ts`), so a live proposal can be compared with a later corpus run without joining on dates. The version is a hand-bumped date string; `test/essay-prompt-version.test.ts` hashes the system prompt, the user prompt builder and the scoring view, and fails when the prompt changes without a version bump and a recorded hash update.
- The scoring corpus (`lib/scoring/corpus.ts`, `scripts/score-corpus.ts`) replays essays a teacher already settled to measure a prompt or model against the human final; it writes `research` rows tied to a `scoring_runs` label. `scripts/compare-runs.ts` reports agreement for those runs through `lib/reporting/runComparison.ts` ([reporting and packets](reporting-and-packets.md#run-comparison-scoring-corpus)). The broader model-by-model evaluation that would use this harness is only a design note (`docs/scoring-model-eval-design.md`); its progress section says nothing is built yet.

Downstream consumers of finals are the gradebook push and Google Docs release in [integrations](integrations.md).

## Change navigation

- Start with `lib/scoring/auto.ts` for scoring rules, `lib/scoring/results.ts` for totals, and the specific `lib/api/*` module for a correction flow.
- Anything that reads scores must filter on `status = 'final'`; a reader that does not will double count or show superseded or research rows.
- A new scored item type needs a branch in `scoreResponse`, an `itemMax` entry in `results.ts`, and the type-exhaustive switches described in [wire formats](../architecture/wire-formats.md#add-an-item-type-cross-system-expensive).
- Focused tests: `scoring-auto.test.ts`, `scoring-numeric-equivalence.test.ts`, `scoring-math-fold.test.ts`, `scoring-method.test.ts`, `results.test.ts`, `rescore.test.ts`, `change-score.test.ts`, `superseded-scores.test.ts`, `essay-scorer.test.ts`, `hybrid-labels.test.ts` and `safeguarding-screening.test.ts` (the Hybrid rules above), `essay-prompt-version.test.ts` (prompt drift check; a prompt edit needs a version bump in `lib/ai/essayScorer/scoreCore.ts` and a new recorded hash in the same change), `review-queue.test.ts`, `instant-feedback-*.test.ts`, and for the scoring corpus `scoring-corpus-runner.test.ts` (candidate selection, `createRun`, the rule that corpus rows stay `research`) and `scoring-corpus-schema.test.ts` (migration 0035 and the `research` status) with `corpus-args.test.ts` for its CLI argument parsing.
- Do not run the whole suite for a pure scoring-rule change; the DB-backed files above are enough. All of them need the test database ([testing](../testing/testing-and-validation.md)).
