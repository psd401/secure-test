import {
  ItemResponseSchema,
  type Rubric,
  type ScoringMethod,
} from "@secure-test/schema";
import { and, eq, isNull, lt, ne, or, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { applyWeight } from "@/lib/scoring/weight";
import { log, truncate } from "@/lib/log";
import {
  responses,
  scores,
  type ItemRow,
  type ItemType,
  type ResponseRow,
} from "@/db/schema";
import { getEssayScorerProvider } from "@/lib/ai/essayScorer/provider";
import {
  HYBRID_AUTO_FINALIZE_CONFIDENCE,
  isScorableRubricStyle,
  RubricMismatchError,
  scoringView,
  validateAgainstRubric,
} from "@/lib/ai/essayScorer/scoreCore";
import type {
  EssayScorerProvider,
  ScoreEssayResult,
} from "@/lib/ai/essayScorer/types";
import { effectiveScoringMethod } from "@/lib/api/items";
import { AI_SCORED_TYPES } from "@/lib/scoring/aiBatch";
import { runGuarded } from "@/lib/safeguarding/guard";
import { hasInjectionAlert } from "@/lib/safeguarding/alerts";
import { screenedForScoring } from "@/lib/safeguarding/screening/screen";
import {
  withheldFilterLabels,
  withholdFeedback,
  type WithheldFeedback,
} from "@/lib/scoring/withheldFeedback";
import { dbErrorCode } from "@/lib/db/errorCode";

// Slice 39 refactor: the score-one-response core shared by the attempt-wide
// score-ai route (slice 38) and the per-response re-run action (slice 39).
// Policy that differs between callers stays in the routes: the attempt-wide
// run skips responses that already have any score row; the explicit re-run
// deliberately adds another proposed row (but never past an existing final —
// its route 409s first).
//
// Semantics (confirmed 2026-07-09): ai → status=proposed always; hybrid →
// final at confidence >= HYBRID_AUTO_FINALIZE_CONFIDENCE, else proposed —
// and, since Hybrid transparency slice 3, proposed whenever the answer
// carries a prompt-injection alert; and, since SEC-05 (security audit
// 2026-10-24), proposed whenever the answer has not actually been screened
// while a screener is configured (a failed screen is not a clean one).

export type AiScoreOutcome =
  | { kind: "scored"; status: "proposed" | "final" }
  | { kind: "not_ai" }
  | { kind: "unscorable"; reason: UnscorableReason }
  | { kind: "blocked" }
  | { kind: "provider_error" }
  // Review fix (2026-08-14): a hybrid auto-finalize that loses the race to
  // a concurrent final is its own outcome — previously the unique-index
  // violation landed in the catch and was miscounted as provider_error.
  | { kind: "already_final" }
  // docs/ai-score-concurrency-design.md: another request holds this
  // response's scoring claim — it is being scored right now.
  | { kind: "in_progress" }
  // `skipIfScored` only: a non-research score row appeared after the
  // caller's own snapshot (a concurrent request finished first).
  | { kind: "already_scored" }
  // 2026-12-09: the AI's score did not fit the rubric after its retries —
  // most often points no level of a criterion offers (partial credit on an
  // all-or-nothing criterion). A retry cannot help, so it is told apart
  // from provider_error; `criterion` is that criterion's name when known.
  | { kind: "rubric_mismatch"; criterion: string | null };

// Slice 2 of docs/scoring-corpus-design.md: the "run the provider and
// validate its output" half, extracted so the corpus runner uses the SAME
// guarded path as the live route (guardrail surface `essay-score`,
// `ownerSub` = the assessment owner so the `ai_usage` line attributes spend
// as today) and only the persistence differs. aiScoreResponse maps a bounds
// failure onto `rubric_mismatch` (2026-12-09; `provider_error` before).

/** Why an essay could not be sent to the scorer (2026-09-14, corpus slice 3
 * reading): the runner's operator needs the word, not a query. */
export type UnscorableReason = "no_rubric" | "empty_response";

export type EssayScoreAttempt =
  | {
      kind: "ok";
      result: ScoreEssayResult;
      /** The rubric as authored — what a research row snapshots. */
      rubric: Rubric;
      /** D-5's scoring view: what the model saw and what bounds ran against. */
      view: Rubric;
      provider: EssayScorerProvider;
      method: ScoringMethod;
      /** Set when the output check stopped the feedback and the caller asked
       * for `withholdBlockedFeedback`: `result` then carries blank feedback. */
      feedbackWithheld?: WithheldFeedback;
    }
  | { kind: "not_ai"; method: ScoringMethod }
  | { kind: "unscorable"; reason: UnscorableReason }
  | { kind: "blocked" }
  | { kind: "provider_error" }
  | { kind: "bounds"; reason: string; criterion_id: string | null; points_mismatch: boolean };

export async function runEssayScorer(opts: {
  item: ItemRow;
  response: ResponseRow;
  ownerSub: string;
  /**
   * Which effective scoring methods this caller accepts. The live path takes
   * ai/hybrid only; the corpus runner also re-scores `human` essays, which is
   * the whole point of a run against teacher finals.
   */
  allowedMethods?: readonly ScoringMethod[];
  /** Explicit provider (the runner's `--provider`/`--model`); env default otherwise. */
  provider?: EssayScorerProvider;
  /**
   * 2026-11-06: when the OUTPUT check blocks the feedback, return the score
   * with the feedback blanked (`feedbackWithheld`) instead of `blocked`. The
   * live path sets it; the corpus runner leaves it off and still counts a block.
   */
  withholdBlockedFeedback?: boolean;
}): Promise<EssayScoreAttempt> {
  const { item, response, ownerSub } = opts;
  const allowed = opts.allowedMethods ?? (["ai", "hybrid"] as const);
  const method = effectiveScoringMethod(item.type as ItemType, item.config);
  if (!AI_SCORED_TYPES.has(item.type) || !allowed.includes(method)) {
    return { kind: "not_ai", method };
  }
  const rubric = item.config.rubric;
  if (!rubric || !isScorableRubricStyle(rubric)) {
    // The write boundary requires a rubric for ai/hybrid. Every style is
    // scorable since slice 4 (single_point through the derived ladder), so
    // in practice only a missing rubric lands here — the style question is
    // still asked through scoreCore rather than assumed here.
    return { kind: "unscorable", reason: "no_rubric" };
  }
  // D-5: the gate, the prompt and the bounds check all run against the
  // scoring view; the stored criterion_scores therefore carry the derived
  // `<target>.meets` ids for a single-point rubric.
  const view = scoringView(rubric);
  const parsed = ItemResponseSchema.safeParse(response.response);
  if (
    !parsed.success ||
    (parsed.data.type !== "essay" && parsed.data.type !== "short_text") ||
    parsed.data.type !== item.type ||
    !parsed.data.text.trim()
  ) {
    return { kind: "unscorable", reason: "empty_response" };
  }
  const responseText = parsed.data.text;
  const provider = opts.provider ?? getEssayScorerProvider();

  try {
    // Kept so a feedback-only block can still propose the score (2026-11-06).
    let raw: ScoreEssayResult | undefined;
    const outcome = await runGuarded({
      surface: "essay-score",
      ownerSub,
      inputText: responseText,
      // 2026-09-25 pilot report: the input is the student's own essay, which
      // the teacher reads anyway — record a content hit ("flag") instead of
      // refusing to score. Only the output check can block here now.
      inputMode: "record",
      run: async () =>
        (raw = await provider.scoreEssay(
          {
            stem: item.stem,
            response_text: responseText,
            rubric,
            kind: item.type === "short_text" ? "short_answer" : "essay",
          },
          ownerSub,
        )),
      outputText: (r) =>
        [r.overall_rationale, ...r.criterion_scores.map((c) => c.rationale)].join(
          "\n",
        ),
    });
    let result: ScoreEssayResult;
    let feedbackWithheld: WithheldFeedback | undefined;
    if (outcome.ok) {
      result = outcome.result;
    } else if (outcome.stage === "output" && raw && opts.withholdBlockedFeedback) {
      // Beta report 2026-11-06: the guardrail stopped the AI's written
      // feedback (a history answer; the PROFANITY list blocks "Nazi"). The
      // points and levels never reach a student unreviewed (scoreClaimed
      // keeps this a proposal), so they are kept; the blocked text is not.
      result = withholdFeedback(raw);
      feedbackWithheld = { filters: withheldFilterLabels(outcome.findings) };
    } else {
      return { kind: "blocked" };
    }
    const bounds = validateAgainstRubric(result, view);
    if (!bounds.valid) {
      return {
        kind: "bounds",
        reason: bounds.reason,
        criterion_id: bounds.criterion_id ?? null,
        points_mismatch: bounds.points_mismatch === true,
      };
    }
    return {
      kind: "ok",
      result,
      rubric,
      view,
      provider,
      method,
      ...(feedbackWithheld ? { feedbackWithheld } : {}),
    };
  } catch (err) {
    // 2026-09-15 (R-5): a structured error line, so the ServerErrors metric
    // filter ($.level = "error") sees a provider failure — the plain
    // console.error it replaced left the teacher's 502 invisible to the alarm.
    log.error("essay_score_failed", {
      response_id: response.id,
      message: truncate(err instanceof Error ? err.message : String(err)),
    });
    // The provider's own retries could not make its output fit the rubric:
    // a bounds failure, told apart so the teacher hears why (2026-12-09).
    if (err instanceof RubricMismatchError) {
      return { kind: "bounds", reason: err.message, criterion_id: err.criterionId, points_mismatch: true };
    }
    return { kind: "provider_error" };
  }
}

// docs/ai-score-concurrency-design.md: a claim older than this is treated
// as abandoned (the task holding it died mid-call) and can be taken over.
export const AI_SCORING_CLAIM_TTL_MINUTES = 5;

export async function aiScoreResponse(opts: {
  item: ItemRow;
  response: ResponseRow;
  ownerSub: string;
  /**
   * The attempt-wide run's policy: after taking the claim, re-check for a
   * non-research score row and skip the essay if one exists. Its own
   * start-of-request snapshot cannot see a row a concurrent request wrote
   * since. The explicit re-run leaves this off — it adds a proposal on purpose.
   */
  skipIfScored?: boolean;
}): Promise<AiScoreOutcome> {
  const db = getDb();
  // One atomic statement takes the claim, so two concurrent requests never
  // both call the scorer. The claim is not held in a transaction: a pool
  // connection must not wait on a 5–30 s Bedrock call (pool max is 5).
  const claimed = await db
    .update(responses)
    .set({ ai_scoring_claimed_at: sql`now()` })
    .where(
      and(
        eq(responses.id, opts.response.id),
        or(
          isNull(responses.ai_scoring_claimed_at),
          lt(
            responses.ai_scoring_claimed_at,
            sql`now() - make_interval(mins => ${AI_SCORING_CLAIM_TTL_MINUTES})`,
          ),
        ),
      ),
    )
    // Text, not a Date: a JS Date drops the microseconds, and the release
    // must match this exact claim to leave a takeover's claim alone.
    .returning({ token: sql<string>`${responses.ai_scoring_claimed_at}::text` });
  const token = claimed[0]?.token;
  if (token === undefined) return { kind: "in_progress" };
  try {
    if (opts.skipIfScored) {
      const existing = await db
        .select({ id: scores.id })
        .from(scores)
        .where(
          and(eq(scores.response_id, opts.response.id), ne(scores.status, "research")),
        )
        .limit(1);
      if (existing.length > 0) return { kind: "already_scored" };
    }
    return await scoreClaimed(opts);
  } finally {
    try {
      await db
        .update(responses)
        .set({ ai_scoring_claimed_at: null })
        .where(
          and(
            eq(responses.id, opts.response.id),
            sql`${responses.ai_scoring_claimed_at}::text = ${token}`,
          ),
        );
    } catch (err) {
      // A claim left behind expires on its own after the TTL.
      log.warn("essay_score_claim_release_failed", {
        response_id: opts.response.id,
        message: truncate(err instanceof Error ? err.message : String(err)),
      });
    }
  }
}

async function scoreClaimed(opts: {
  item: ItemRow;
  response: ResponseRow;
  ownerSub: string;
}): Promise<AiScoreOutcome> {
  const { response } = opts;
  const attempt = await runEssayScorer({ ...opts, withholdBlockedFeedback: true });
  if (attempt.kind !== "ok") {
    if (attempt.kind === "bounds") {
      // Any other bounds failure (a criterion left out, a wrong total) is a
      // slip a retry can fix: the generic provider_error, as before.
      if (!attempt.points_mismatch) return { kind: "provider_error" };
      // 2026-12-09: named, so the teacher is told which criterion the AI's
      // score did not fit instead of a generic failure to retry.
      const rubric = opts.item.config.rubric;
      const name = rubric
        ? scoringView(rubric).criteria.find((c) => c.id === attempt.criterion_id)?.name ?? null
        : null;
      return { kind: "rubric_mismatch", criterion: name };
    }
    return attempt;
  }
  const { result, provider, method, feedbackWithheld } = attempt;
  const db = getDb();
  // Hybrid transparency slice 3 (D-4, 6.1): an answer with a prompt-injection
  // alert — forced or not — always gets a proposal, never a final: the
  // answer most likely to have inflated its own confidence is the one a
  // teacher must review. Asked only when Hybrid would otherwise finalize.
  const finalize =
    // Withheld feedback (2026-11-06) is always a proposal a teacher reads.
    !feedbackWithheld &&
    method === "hybrid" &&
    result.confidence >= HYBRID_AUTO_FINALIZE_CONFIDENCE &&
    !(await hasInjectionAlert(db, response.id)) &&
    // SEC-05: a screening that failed leaves no alert; an unscreened answer
    // gets a proposal a teacher reads, never a final.
    (await screenedForScoring(db, response.id));
  const status = finalize ? ("final" as const) : ("proposed" as const);
  // The insert stays inside a catch, as it was before the slice-2 extraction:
  // a failed write is this caller's provider_error, not a thrown route 500.
  try {
    const inserted = await db
      .insert(scores)
      .values({
        response_id: response.id,
        method: "ai",
        // B1 (D1): the rubric total on the item's weight; criterion scores
        // and the scorer's own bounds check stay in rubric points.
        ...applyWeight(result.points, result.max_points, opts.item.points),
        rationale: {
          criterion_scores: result.criterion_scores,
          overall_rationale: result.overall_rationale,
          confidence: result.confidence,
          ...(feedbackWithheld ? { feedback_withheld: feedbackWithheld } : {}),
        },
        scorer: provider.id,
        status,
        // Slice 1 of docs/scoring-corpus-design.md: live proposals carry
        // the prompt's version too (no run, no rubric snapshot), so they
        // are comparable to a later corpus run without a join on dates.
        prompt_version: provider.promptVersion,
      })
      .onConflictDoNothing()
      .returning({ id: scores.id });
    if (inserted.length === 0) {
      // Only a status='final' insert can conflict (the unique index is
      // partial on finals) — a concurrent request finalized first.
      return { kind: "already_final" };
    }
    return { kind: "scored", status };
  } catch (err) {
    // The code only, never the message: a DrizzleQueryError's message lists
    // the insert's params, and `rationale` is the AI's feedback on the
    // student's essay (it can quote the essay).
    log.error("essay_score_insert_failed", {
      response_id: response.id,
      code: dbErrorCode(err),
    });
    return { kind: "provider_error" };
  }
}