import { NextResponse } from "next/server";
import { and, asc, count, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import {
  CLIENT_ATTEMPT_EVENT_KINDS,
  OBSERVABILITY_TEXT_MAX,
  SPEECH_PREFLIGHT_OUTCOMES,
  SPEECH_PREFLIGHT_STEPS,
  attempt_events
} from "@/db/schema";
import { truncate } from "@/lib/log";
import { requireStaff, requireStudentOrPractice } from "@/lib/api/requireSession";
import { loadOwnAttempt } from "@/lib/api/studentAttempt";
import { attemptSittingIsOver } from "@/lib/api/sittingOver";
import { authorizeAttempt } from "@/lib/api/access";
import { UUID_RE } from "@/lib/uuid";
import { JSON_BODY_LIMITS, readJsonBody } from "@/lib/api/jsonBody";
import { containsNul, stripNul } from "@/lib/api/nulChars";

/**
 * SEC-09 (security audit 2026-10-24): the three ceilings on what one student
 * session can put in this table. Before them, every kind but `client_error`
 * and `speech_preflight` stored `detail` verbatim and unbounded, a submitted
 * attempt accepted events for as long as the student stayed on the roster,
 * and nothing capped rows per attempt — while the Monitor poll for the whole
 * room and the per-student page load every row of every attempt.
 */
/** A `detail` bag over this many JSON bytes is replaced, not stored. */
export const MAX_EVENT_DETAIL_BYTES = 4096;
/** Rows one attempt may hold; the client sends a few dozen in a sitting. */
export const MAX_EVENTS_PER_ATTEMPT = 1000;
/**
 * The kinds that tell the Monitor a test is over. Past the row ceiling each
 * may still land up to `MAX_END_EVENTS_PER_KIND` times, so an attempt that hit
 * the cap does not freeze on a stale `last_event` (PR #96 review). Not an
 * outright exemption: any kind with no bound is the one a looping client
 * would post. `focus_loss` stays under the ceiling for the same reason —
 * an attempt that reached it has already shown the teacher hundreds.
 */
export const END_OF_TEST_KINDS: ReadonlySet<string> = new Set([
  "sitting_closed",
  "lockdown_end",
  "time_expired",
]);
export const MAX_END_EVENTS_PER_KIND = 10;
/**
 * How long after hand-in, or after the sitting ends, the client's teardown
 * events are still taken. Teardown races the submit by seconds; a quarter
 * hour covers a slow Mac without leaving the door open for days.
 */
export const EVENT_GRACE_SECONDS = 15 * 60;
/**
 * Security scan 2026-12-01, F10: the namespace (first key) of the per-attempt
 * advisory lock that makes the ceiling's count and the insert one step. Any
 * constant works; it only has to differ from any other advisory lock's.
 */
export const EVENT_CEILING_LOCK_CLASS = 9101;

interface RouteContext {
  params: Promise<{ attemptId: string }>;
}

const Body = z.object({
  kind: z.enum(CLIENT_ATTEMPT_EVENT_KINDS),
  detail: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Batch 3 slice 2 (D-4): `client_error` carries `{ kind, message }` and
 * nothing else. The message is truncated to the observability ceiling and the
 * rest of the bag is dropped — `detail` is displayed to a teacher in the
 * monitor, so this is the boundary where a client cannot put a stem, an
 * answer, or a token in front of one.
 */
function normaliseDetail(
  kind: string,
  detail: Record<string, unknown> | undefined,
): Record<string, unknown> | null {
  if (kind === "speech_preflight") return speechPreflightDetail(detail);
  if (kind === "focus_regained") return focusReturnDetail(detail);
  if (kind !== "client_error") return capDetail(detail);
  // F29 (2026-12-01): Postgres refuses a NUL in jsonb; stripped, not refused.
  const errorKind =
    typeof detail?.kind === "string" ? stripNul(detail.kind).slice(0, 120) : "unknown";
  const message =
    typeof detail?.message === "string"
      ? truncate(stripNul(detail.message), OBSERVABILITY_TEXT_MAX)
      : "";
  return { kind: errorKind, message };
}

/**
 * SEC-09: the other kinds keep their bag, but not one of any size. Replaced
 * rather than truncated — half a JSON object is worse than none, and the
 * Monitor only ever reads known keys off it.
 */
function capDetail(
  detail: Record<string, unknown> | undefined,
): Record<string, unknown> | null {
  if (!detail) return null;
  // F29 (2026-12-01): Postgres refuses a NUL anywhere in jsonb, so the insert
  // threw — a 500 and a paged alarm. Dropped like an oversized bag: the
  // Monitor only reads known keys, none of which carries one legitimately.
  if (containsNul(detail)) return { dropped: "detail_invalid" };
  let encoded: string;
  try {
    encoded = JSON.stringify(detail);
  } catch {
    return null;
  }
  if (Buffer.byteLength(encoded, "utf8") > MAX_EVENT_DETAIL_BYTES) {
    return { dropped: "detail_too_large" };
  }
  return detail;
}

/**
 * Hardening (2026-12-15): a return says how long the student was away and,
 * when the Mac slept or locked, which. Shown on the teacher's timeline, so
 * only those two keys survive, each checked; anything else is dropped. Null
 * when neither is readable (an older client sends no detail).
 */
export const FOCUS_RETURN_CAUSES = ["sleep", "lock"] as const;
const MAX_AWAY_SECONDS = 24 * 60 * 60;

function focusReturnDetail(
  detail: Record<string, unknown> | undefined,
): Record<string, unknown> | null {
  const raw = detail?.away_seconds;
  const seconds = typeof raw === "string" && /^\d{1,6}$/.test(raw) ? Number(raw) : typeof raw === "number" ? raw : NaN;
  const out: Record<string, unknown> = {};
  if (Number.isInteger(seconds) && seconds >= 0 && seconds <= MAX_AWAY_SECONDS) out.away_seconds = seconds;
  if ((FOCUS_RETURN_CAUSES as readonly unknown[]).includes(detail?.cause)) out.cause = detail!.cause;
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Speech-to-text failure visibility (docs/speech-tools-design.md §Progress,
 * 2026-10-01): `speech_preflight` keeps `{ outcome, step? }` and nothing else,
 * each from its closed list. An outcome off the list is stored as
 * `unavailable` (the safe reading — the Monitor then shows the note) and an
 * unknown step is dropped; the rest of the bag never reaches a teacher.
 */
function speechPreflightDetail(
  detail: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const outcome = (SPEECH_PREFLIGHT_OUTCOMES as readonly unknown[]).includes(detail?.outcome)
    ? (detail!.outcome as string)
    : "unavailable";
  const step = (SPEECH_PREFLIGHT_STEPS as readonly unknown[]).includes(detail?.step)
    ? (detail!.step as string)
    : null;
  return step && outcome !== "ready" ? { outcome, step } : { outcome };
}

/**
 * Slice 91: the client's event report — quit, emergency exit, focus changes,
 * lockdown lifecycle. Telemetry for the teacher monitor, not answers, which
 * sets it apart from the response routes in two ways:
 *
 *   - a `submitted` attempt still accepts events — for EVENT_GRACE_SECONDS
 *     after the hand-in (SEC-09). The client sends quit-shaped events during
 *     teardown, and teardown races the submit; refusing at once would lose
 *     exactly the events sent while handing in. After the grace, and after
 *     the sitting is over by the same margin, the answer is 409: there is no
 *     test left to report on.
 *   - `at` is server-stamped. The alert logic orders focus_loss against
 *     focus_regained, and a client clock is not trusted with that ordering.
 *
 * The kind enum is strict (unknown → 400): the set is shared with the schema's
 * check constraint, and a drifting client should hear about it rather than
 * have its events quietly land as rows nothing displays. It is the CLIENT
 * subset — `teacher_hand_in` is a record of a staff action and is written by
 * the hand-in route alone.
 */
export async function POST(req: Request, ctx: RouteContext) {
  const auth = await requireStudentOrPractice();
  if (!auth.ok) return auth.response;

  const { attemptId } = await ctx.params;
  if (!UUID_RE.test(attemptId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }

  let body;
  const bodyRead = await readJsonBody(req, JSON_BODY_LIMITS.small);
  if (!bodyRead.ok) return bodyRead.response;
  try {
    body = Body.parse(bodyRead.parse());
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 });
  }

  const db = getDb();
  const access = await loadOwnAttempt(db, attemptId, auth.session);
  if (!access.ok) return access.response;

  // SEC-09: no test left to report on.
  const now = new Date();
  const graceMs = EVENT_GRACE_SECONDS * 1000;
  if (
    access.attempt.status !== "in_progress" &&
    access.attempt.submitted_at &&
    now.getTime() >= access.attempt.submitted_at.getTime() + graceMs
  ) {
    return NextResponse.json({ ok: false, error: "attempt_closed" }, { status: 409 });
  }
  if (await attemptSittingIsOver(db, access.attempt, now, EVENT_GRACE_SECONDS)) {
    return NextResponse.json({ ok: false, error: "sitting_closed" }, { status: 409 });
  }

  // SEC-09: a ceiling per attempt. 429 rather than a silent drop so a client
  // in a loop hears it; the reporter retries a bounded number of times and
  // then stops.
  //
  // F10 (security scan 2026-12-01): the count and the insert used to be two
  // autocommit statements, so every request of a concurrent burst counted
  // before any of the others had inserted and all of them passed — the
  // ceiling was beaten by however many requests were in flight. Now both run
  // in one transaction behind a per-attempt advisory lock, so a request
  // counts only after the one before it has committed. The lock is the
  // attempt's alone (other attempts never wait on it) and is released at
  // commit.
  const detail = normaliseDetail(body.kind, body.detail);
  const event = await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${EVENT_CEILING_LOCK_CLASS}, hashtext(${access.attempt.id}))`,
    );
    const [tally] = await tx
      .select({ n: count() })
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, access.attempt.id));
    if ((tally?.n ?? 0) >= MAX_EVENTS_PER_ATTEMPT) {
      let allowed = false;
      if (END_OF_TEST_KINDS.has(body.kind)) {
        const [ofKind] = await tx
          .select({ n: count() })
          .from(attempt_events)
          .where(
            and(
              eq(attempt_events.attempt_id, access.attempt.id),
              eq(attempt_events.kind, body.kind),
            ),
          );
        allowed = (ofKind?.n ?? 0) < MAX_END_EVENTS_PER_KIND;
      }
      if (!allowed) return null;
    }
    const [row] = await tx
      .insert(attempt_events)
      .values({ attempt_id: access.attempt.id, kind: body.kind, detail })
      .returning();
    return row!;
  });
  if (!event) {
    return NextResponse.json({ ok: false, error: "too_many_events" }, { status: 429 });
  }

  return NextResponse.json(
    { ok: true, event: { id: event.id, kind: event.kind, at: event.at } },
    { status: 201 },
  );
}

/**
 * R1 (docs/reporting-design.md): the teacher's read side of the same rows —
 * the integrity timeline on `/dashboard/[id]/results/[attemptId]`. There was
 * no read route at all before this; the monitor folds the newest event per
 * attempt into the attendance payload and never lists them.
 *
 * D-R5: owner-only. Ownership walks attempt -> assessment, and every failure
 * after the role check — no such attempt, another teacher's attempt — answers
 * 404, the posture the response-upload route (R0.2) settled on: a teacher
 * probing ids must not be able to tell "not yours" from "doesn't exist". A
 * STUDENT session gets 403 from requireStaff, like every other teacher route.
 *
 * FERPA: `private, no-store`. These rows say when a named child left the test
 * window; they belong in no shared cache and on no disk.
 */
export async function GET(_req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;

  const { attemptId } = await ctx.params;
  const notFound = () =>
    NextResponse.json(
      { ok: false, error: "not_found" },
      { status: 404, headers: { "cache-control": "private, no-store" } },
    );
  if (!UUID_RE.test(attemptId)) return notFound();

  const db = getDb();
  // The 404-on-everything posture this route already had is the helper's own
  // rule now (access slice 1, D-3); the only thing kept locally is the
  // no-store header on the refusal, which the helper's plain 404 would drop.
  const access = await authorizeAttempt(db, auth.session, attemptId, "view", "read");
  if (!access.ok) return notFound();
  const attempt = access.attempt;

  const rows = await db
    .select()
    .from(attempt_events)
    .where(eq(attempt_events.attempt_id, attempt.id))
    .orderBy(asc(attempt_events.at));

  return NextResponse.json(
    {
      events: rows.map((r) => ({
        at: r.at.toISOString(),
        kind: r.kind,
        detail: r.detail ?? null,
      })),
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
