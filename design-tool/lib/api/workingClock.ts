/**
 * Working-time clock (docs/working-time-clock-design.md): the tick that counts
 * time spent in a test.
 *
 * Three kinds of request tick it:
 *   - `join` — the delivery request. It only moves `last_tick_at` to now: the
 *     time since the last tick was spent outside the test (between sessions,
 *     or a quit and relaunch) and is never counted. A join never revives an
 *     attempt whose time is used up (security scan F3/F53): the row is left
 *     as it is, so the deadline stays "certainly past".
 *   - `poll` — the 5 s peek poll. It adds the time since the last tick when
 *     that gap is within `CLOCK_GAP_CAP_SECONDS` (2 min). A longer gap is
 *     neither counted nor reset here: the app starts polling when the attempt
 *     screen comes up, BEFORE its delivery join, so a long gap at a poll may
 *     be the time between two sessions, which the join then discards. Left
 *     unmoved, the gap is settled by whatever comes next — a join discards
 *     it, a write counts it (security scan F15/F53, James 2026-12-01, 4.1(b)).
 *   - `write` — an answer write, a drawing upload, or the student's own
 *     submit (`tickForWrite`). Writes come only after an admitted join, so
 *     the whole gap since the last tick is test time and is counted, however
 *     long. A client that never polls therefore still uses up its time
 *     (security scan F20/F53). A gap over the cap is logged as `clock_gap`
 *     with `counted: true`, so the teacher can see it and add minutes back.
 *
 * While a rejoin waits for the teacher (`rejoin_requested_at` set, D2), the
 * poll still runs — the app polls whenever the attempt screen is up, which
 * includes the waiting notice and the give-up notice — but the student is not
 * in the test, so the poll moves `last_tick_at` and counts nothing; and a
 * write is refused (`tickForWrite`), so a second device or a client that kept
 * the test open cannot pair the paused clock with more work (security scan
 * F15/F17). The wait ends at the admitted join, or at "Let back in", which
 * clears the request.
 *
 * Only an in-progress attempt on a working-time limit is written; every other
 * attempt (untimed, wall clock, limit removed, handed in) returns untouched,
 * so the poll stays read-only for them. The row is locked for the read-modify-
 * write, so two overlapping ticks cannot count the same seconds twice.
 */

import { and, eq, gt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { attempt_events, attempts, type AttemptRow } from "@/db/schema";
import type { getDb } from "@/db/client";
import {
  CLOCK_GAP_CAP_SECONDS,
  loadTimeLimit,
  type DeadlineAssessment,
} from "@/lib/api/attemptDeadline";

type Db = ReturnType<typeof getDb>;

/** Does this attempt run on the working-time clock right now? */
export function onWorkingClock(
  attempt: Pick<AttemptRow, "status" | "time_limit_removed">,
  assessment: DeadlineAssessment,
): boolean {
  return (
    attempt.status === "in_progress" &&
    !attempt.time_limit_removed &&
    (assessment.time_limit_seconds ?? 0) > 0 &&
    assessment.time_limit_mode === "working"
  );
}

type TickKind = "join" | "poll" | "write";

/**
 * The tick itself, under the row lock. `refused` is set only for a write
 * while a rejoin waits; nothing is written then.
 */
async function tick(
  db: Db,
  attempt: AttemptRow,
  assessment: DeadlineAssessment,
  kind: TickKind,
  now: Date,
): Promise<{ row: AttemptRow; refused: boolean }> {
  if (!onWorkingClock(attempt, assessment)) return { row: attempt, refused: false };
  return db.transaction(async (tx) => {
    // The locked row is the only source of the running total: the caller's
    // `attempt` may be a stale copy, and writing it back would lose seconds.
    const [current] = await tx
      .select()
      .from(attempts)
      .where(eq(attempts.id, attempt.id))
      .for("update");
    if (!current || current.status !== "in_progress") return { row: attempt, refused: false };
    const waiting = current.rejoin_requested_at !== null;
    if (kind === "write" && waiting) return { row: current, refused: true };

    const gapMs = current.last_tick_at ? now.getTime() - current.last_tick_at.getTime() : null;
    const capMs = CLOCK_GAP_CAP_SECONDS * 1000;
    let counted = 0;
    if (kind === "join") {
      // F3/F53: a used-up attempt is never made live again by a join.
      const limit = (assessment.time_limit_seconds ?? 0) + current.extension_seconds;
      if (current.working_seconds >= limit) return { row: current, refused: false };
    } else if (kind === "poll") {
      // A long gap at a poll is left for the next join (discard) or write
      // (count) to settle; see the file comment.
      if (!waiting && gapMs !== null && gapMs > capMs) return { row: current, refused: false };
      if (!waiting && gapMs !== null && gapMs >= 0) counted = gapMs / 1000;
    } else if (gapMs !== null && gapMs >= 0) {
      counted = gapMs / 1000;
      if (gapMs > capMs) {
        await tx.insert(attempt_events).values({
          attempt_id: attempt.id,
          kind: "clock_gap",
          at: now,
          detail: { seconds: Math.round(gapMs / 1000), counted: true },
        });
      }
    }
    const [row] = await tx
      .update(attempts)
      .set({ working_seconds: current.working_seconds + counted, last_tick_at: now })
      .where(eq(attempts.id, attempt.id))
      .returning();
    return { row: row!, refused: false };
  });
}

/** The delivery join (`join: true`) or the peek poll (`join: false`). */
export async function tickWorkingClock(
  db: Db,
  attempt: AttemptRow,
  assessment: DeadlineAssessment,
  opts: { join: boolean },
  now: Date = new Date(),
): Promise<AttemptRow> {
  return (await tick(db, attempt, assessment, opts.join ? "join" : "poll", now)).row;
}

/**
 * How long after a counted gap the writes that follow are judged on the time
 * left BEFORE the gap: the answers the app queued while it was offline are
 * sent together when it reconnects, and the app throws away an answer the
 * server refuses with `time_expired`. Charging the gap must not cost the
 * work done before it.
 */
export const GAP_FLUSH_SECONDS = 60;

/**
 * The student-plane write guard for the working-time clock: called by the
 * answer write (PUT / DELETE), the drawing upload and the student's own
 * submit, after the attempt is proven to be the caller's and before
 * `refuseIfPastDeadline`, which must be given the returned `judge` row.
 *
 * Refuses with 409 `rejoin_needs_approval` while a rejoin waits for the
 * teacher (F15/F17). Otherwise counts the time since the last tick (F20/F53)
 * and returns the ticked row as `attempt`. `judge` is the same row, less any
 * gap counted in the last `GAP_FLUSH_SECONDS`, so the answers queued during
 * an outage are judged as if sent before it; the gap stays charged, so the
 * next write after the window is judged on the full total. A gap only helps
 * when time was left before it, so a client cannot buy time this way.
 * Untimed and wall-clock attempts pass through untouched.
 */
export async function tickForWrite(
  db: Db,
  attempt: AttemptRow,
  now: Date = new Date(),
): Promise<
  { ok: true; attempt: AttemptRow; judge: AttemptRow } | { ok: false; response: NextResponse }
> {
  const assessment = await loadTimeLimit(db, attempt);
  if (!assessment) return { ok: true, attempt, judge: attempt };
  const { row, refused } = await tick(db, attempt, assessment, "write", now);
  if (refused) {
    return {
      ok: false,
      response: NextResponse.json({ ok: false, error: "rejoin_needs_approval" }, { status: 409 }),
    };
  }
  if (!onWorkingClock(row, assessment)) return { ok: true, attempt: row, judge: row };
  const recent = await db
    .select({ detail: attempt_events.detail })
    .from(attempt_events)
    .where(
      and(
        eq(attempt_events.attempt_id, row.id),
        eq(attempt_events.kind, "clock_gap"),
        gt(attempt_events.at, new Date(now.getTime() - GAP_FLUSH_SECONDS * 1000)),
      ),
    );
  const forgiven = recent.reduce((sum, e) => {
    const d = e.detail as { seconds?: unknown; counted?: unknown } | null;
    return d?.counted === true && typeof d.seconds === "number" ? sum + d.seconds : sum;
  }, 0);
  // Only time that was left before the gap is honoured: an attempt already
  // used up (the buzzer went, F3) gets no window from a gap after it.
  const before = row.working_seconds - forgiven;
  const limit = (assessment.time_limit_seconds ?? 0) + row.extension_seconds;
  const judge = forgiven > 0 && before < limit ? { ...row, working_seconds: before } : row;
  return { ok: true, attempt: row, judge };
}
