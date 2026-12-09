import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { aiScoreResponse } from "@/lib/scoring/aiScoreResponse";
import { loadResponseChain } from "@/lib/api/reviewActions";
import { requireStaff } from "@/lib/api/requireSession";
import { UUID_RE } from "@/lib/uuid";
import { JSON_BODY_LIMITS, readJsonBody, type JsonBodyRead } from "@/lib/api/jsonBody";
import { injectionAlertFor, recordAiForced } from "@/lib/safeguarding/alerts";
import { rubricMismatchDetail } from "@/lib/scoring/rubricMismatch";
import { screenResponse } from "@/lib/safeguarding/screening/screen";

interface RouteContext {
  params: Promise<{ responseId: string }>;
}

// Slice 39: explicit per-response "re-run AI" — unlike the attempt-wide
// score-ai route, this deliberately adds another proposed row even when a
// previous proposal exists (the queue shows the latest). Still refuses
// once a final exists: re-scoring settled work is an unsettle-first
// decision, not a button.
//
// Safeguarding alerts (docs/safeguarding-alerts-design.md, D-4): an answer
// with a prompt-injection alert is not sent to the scorer unless the body
// says `{ "force": true }` — the queue's Score with AI anyway — which is
// recorded on the alert. The body is optional (the queue's plain Score with
// AI / Re-run AI posts none).
//
// Concurrency (docs/ai-score-concurrency-design.md): an answer another
// request is scoring right now answers 409 `scoring_in_progress`.
export async function POST(req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { responseId } = await ctx.params;
  if (!UUID_RE.test(responseId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  // Read before anything else so an oversized body is a 413 whether or not
  // the answer is flagged (the body only matters when it is).
  const bodyRead = await readJsonBody(req, JSON_BODY_LIMITS.default);
  if (!bodyRead.ok) return bodyRead.response;
  const force = readForce(bodyRead);

  const chain = await loadResponseChain(responseId, auth.session);
  if (!chain.ok) {
    return NextResponse.json(
      { ok: false, error: chain.error },
      { status: chain.status },
    );
  }
  if (chain.hasFinal) {
    return NextResponse.json(
      { ok: false, error: "final_exists" },
      { status: 409 },
    );
  }

  // Lazy screening: an answer handed in before screening shipped, or whose
  // hand-in screening failed, is screened now so the withhold below sees it.
  // A no-op when screening is off or the answer is already screened.
  const db = getDb();
  await screenResponse(db, chain.response.id);
  const alert = await injectionAlertFor(db, chain.response.id);
  if (alert) {
    if (!force) {
      return NextResponse.json(
        {
          ok: false,
          error: "injection_flagged",
          detail:
            "This answer looks like it tries to instruct the AI scorer, so AI scoring is paused. Read it, then choose Score with AI anyway if you still want an AI proposal.",
        },
        { status: 409 },
      );
    }
    await recordAiForced(db, chain.response.id, auth.session.sub);
  }

  const outcome = await aiScoreResponse({
    item: chain.item,
    response: chain.response,
    ownerSub: auth.session.sub,
  });

  switch (outcome.kind) {
    case "scored":
      return NextResponse.json({ ok: true, status: outcome.status }, { status: 201 });
    case "not_ai":
      return NextResponse.json(
        { ok: false, error: "item_not_ai_scorable" },
        { status: 400 },
      );
    case "unscorable":
      return NextResponse.json(
        { ok: false, error: "response_unscorable" },
        { status: 400 },
      );
    case "blocked":
      return NextResponse.json(
        {
          ok: false,
          error: "blocked_by_guardrail",
          // The queue shows `detail` in place of the code. Only the output
          // check blocks on this surface (inputMode "record"), so it is the
          // AI's own feedback text that was stopped.
          detail:
            "The AI safety filter stopped the feedback written for this answer. Score it by hand with the rubric.",
        },
        { status: 422 },
      );
    case "provider_error":
      return NextResponse.json(
        {
          ok: false,
          error: "provider_error",
          // Beta report 2026-11-20: without a detail the queue showed the raw
          // code. The outcome also covers a rubric-check slip a retry can fix
          // (a criterion left out, a wrong total) and a failed write, so the
          // copy names no cause; points no level offers is rubric_mismatch.
          detail:
            "The AI couldn't produce a usable score for this answer. Try again in a minute, or score it by hand with the rubric.",
        },
        { status: 502 },
      );
    case "rubric_mismatch":
      return NextResponse.json(
        {
          ok: false,
          error: "rubric_mismatch",
          // 2026-12-09: the AI kept choosing points no level offers (partial
          // credit on an all-or-nothing criterion), so a retry cannot help.
          detail: rubricMismatchDetail(outcome.criterion),
        },
        { status: 422 },
      );
    case "in_progress":
    case "already_scored":
      // `already_scored` needs skipIfScored, which this route never sets.
      return NextResponse.json(
        {
          ok: false,
          error: "scoring_in_progress",
          detail:
            "This answer is already being scored. Refresh in a moment to see the proposal.",
        },
        { status: 409 },
      );
    case "already_final":
      // Lost a race to a concurrent final (the route's own 409 pre-check
      // passed before the other request finalized).
      return NextResponse.json(
        { ok: false, error: "final_exists" },
        { status: 409 },
      );
  }
}

// `{ "force": true }` or nothing. An empty or unparseable body is "no force"
// rather than a 400: the queue has always posted this route bodiless.
function readForce(bodyRead: Extract<JsonBodyRead, { ok: true }>): boolean {
  if (bodyRead.empty) return false;
  try {
    const body = bodyRead.parse();
    return (
      typeof body === "object" &&
      body !== null &&
      (body as { force?: unknown }).force === true
    );
  } catch {
    return false;
  }
}
