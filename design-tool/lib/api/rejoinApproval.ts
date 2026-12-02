/**
 * Rejoin approval (docs/working-time-clock-design.md, D2, slice 3).
 *
 * On a working-time test the clock pauses while a student is out of the test,
 * so leaving and coming back must not be the student's own call: coming back
 * into the SAME sitting after leaving it (a quit, a crash, a relaunch — Q2)
 * waits for the teacher's "Let back in", as College Board and state test apps
 * do. What does NOT need it (James, 2026-11-25):
 *   - 3.2 the first join to a sitting — a new session is the teacher's
 *     approval, so day 2 of a multi-day test is not 30 clicks. Only once the
 *     sitting last joined is over (closed or expired): moving an attempt to
 *     another sitting that is open at the same time is a rejoin like any
 *     other (security scan F54, 2026-12-01);
 *   - 3.1 the first join after a pass back — the pass back is the approval
 *     (it clears `last_join_session_id`);
 *   - a repeat fetch (within `MID_SESSION_SECONDS` of the last admitted join).
 * 3.3 (a client without `X-SecureTest-Version` was admitted) is gone since
 * 2026-12-01 (security scan F14): the header is the caller's to send, so it
 * cannot decide a gate, and a client older than 2.0.0 is refused at
 * `requireStudentOrPractice` before it gets here.
 * Practice attempts are the teacher's own and never wait.
 *
 * An approval lasts `REJOIN_APPROVAL_SECONDS` (Q3: 10 minutes) and is used
 * up by the join it admits.
 */

import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { attempt_events, attempts, test_sessions, type AttemptRow } from "@/db/schema";
import type { getDb } from "@/db/client";
import type { DeadlineAssessment } from "@/lib/api/attemptDeadline";
import { onWorkingClock } from "@/lib/api/workingClock";
import { sittingIsOver } from "@/lib/api/sittingOver";

type Db = ReturnType<typeof getDb>;

/** Q3: how long a "Let back in" stays usable. */
export const REJOIN_APPROVAL_SECONDS = 600;

/** A join this soon after the last admitted join is a repeat fetch (a reopen
 * after a lost response), not a rejoin. Measured from the join, never from the
 * clock's last tick: the peek poll ticks while the waiting notice is up. */
export const MID_SESSION_SECONDS = 60;

type RejoinFields = Pick<
  AttemptRow,
  | "status"
  | "time_limit_removed"
  | "practice"
  | "test_session_id"
  | "last_join_session_id"
  | "last_join_at"
  | "rejoin_approved_until"
>;

/**
 * A join within `MID_SESSION_SECONDS` of the join that started the current run
 * (to this same sitting): a repeat fetch (a reopen after a lost response), not a rejoin.
 * Measured from the join, not the clock's last tick, because the peek poll
 * ticks the clock while the student is on the waiting notice. The client
 * fetches the bundle only before a secure session begins, so no in-session
 * reload relies on a longer window.
 */
function isRepeatFetch(
  attempt: Pick<AttemptRow, "test_session_id" | "last_join_session_id" | "last_join_at">,
  now: Date,
): boolean {
  return (
    attempt.test_session_id !== null &&
    attempt.last_join_session_id === attempt.test_session_id &&
    attempt.last_join_at !== null &&
    now.getTime() - attempt.last_join_at.getTime() <= MID_SESSION_SECONDS * 1000
  );
}

/**
 * Does joining now need the teacher's approval? Pure for the tests.
 * `previousSittingOpen`: the attempt has moved to another sitting and the one
 * it last joined through is still open (F54) — the caller reads it.
 */
export function needsRejoinApproval(
  attempt: RejoinFields,
  assessment: DeadlineAssessment,
  now: Date = new Date(),
  previousSittingOpen = false,
): boolean {
  if (attempt.practice || !onWorkingClock(attempt, assessment)) return false;
  // 3.1: never joined, or passed back since — free.
  if (attempt.test_session_id === null || attempt.last_join_session_id === null) return false;
  // 3.2: the first join to a new sitting is free once the last one is over.
  if (attempt.last_join_session_id !== attempt.test_session_id && !previousSittingOpen) return false;
  if (isRepeatFetch(attempt, now)) return false;
  return !(attempt.rejoin_approved_until && attempt.rejoin_approved_until > now);
}

/** F54: has this attempt moved away from a sitting that is still open? */
async function movedFromOpenSitting(
  tx: Pick<Db, "select">,
  attempt: Pick<AttemptRow, "test_session_id" | "last_join_session_id">,
  now: Date,
): Promise<boolean> {
  if (!attempt.last_join_session_id || attempt.last_join_session_id === attempt.test_session_id) {
    return false;
  }
  const [previous] = await tx
    .select({ status: test_sessions.status, expires_at: test_sessions.expires_at })
    .from(test_sessions)
    .where(eq(test_sessions.id, attempt.last_join_session_id))
    .limit(1);
  // A deleted sitting is over.
  return previous !== undefined && !sittingIsOver(previous, now);
}

/**
 * The delivery route's join gate. Refuses with 409 `rejoin_needs_approval`
 * (recording the request once, for the Monitor) when the join needs approval;
 * otherwise admits it: records the sitting and time joined, uses up any
 * approval, clears any request. Every join is judged (F14): there is no
 * exemption a caller can claim. Locked, so two concurrent joins cannot both
 * use one approval.
 */
export async function admitJoin(
  db: Db,
  attempt: AttemptRow,
  assessment: DeadlineAssessment,
  now: Date = new Date(),
): Promise<NextResponse | null> {
  if (attempt.status !== "in_progress") return null;
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(attempts)
      .where(eq(attempts.id, attempt.id))
      .for("update");
    if (!current || current.status !== "in_progress") return null;

    const movedFromOpen = await movedFromOpenSitting(tx, current, now);
    if (needsRejoinApproval(current, assessment, now, movedFromOpen)) {
      if (current.rejoin_requested_at === null) {
        await tx
          .update(attempts)
          .set({ rejoin_requested_at: now })
          .where(eq(attempts.id, current.id));
        await tx.insert(attempt_events).values({
          attempt_id: current.id,
          kind: "rejoin_requested",
          at: now,
          detail: {},
        });
      }
      return NextResponse.json({ ok: false, error: "rejoin_needs_approval" }, { status: 409 });
    }

    // Admitted. A repeat fetch leaves `last_join_at` where it is, so the
    // window stays anchored to the join that started the run: re-stamping it
    // would let a chain of short leaves, each within the window of the last,
    // never reach the gate. Any other join stamps it.
    if (isRepeatFetch(current, now)) {
      if (current.rejoin_approved_until !== null || current.rejoin_requested_at !== null) {
        await tx
          .update(attempts)
          .set({ rejoin_approved_until: null, rejoin_requested_at: null })
          .where(eq(attempts.id, current.id));
      }
      return null;
    }
    await tx
      .update(attempts)
      .set({
        last_join_session_id: current.test_session_id,
        last_join_at: now,
        rejoin_approved_until: null,
        rejoin_requested_at: null,
      })
      .where(eq(attempts.id, current.id));
    return null;
  });
}

/**
 * The teacher's "Let back in": an approval for the next join, for 10 min.
 * It also ends the wait (`rejoin_requested_at`), so a device that kept the
 * test open may save again and its polls count again (security scan F15).
 */
export async function approveRejoin(
  db: Db,
  attempt: AttemptRow,
  staffSub: string,
  now: Date = new Date(),
): Promise<AttemptRow> {
  const until = new Date(now.getTime() + REJOIN_APPROVAL_SECONDS * 1000);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(attempts)
      .set({ rejoin_approved_until: until, rejoin_requested_at: null, updated_at: now })
      .where(eq(attempts.id, attempt.id))
      .returning();
    await tx.insert(attempt_events).values({
      attempt_id: attempt.id,
      kind: "rejoin_approved",
      at: now,
      detail: { by: staffSub, until: until.toISOString() },
    });
    return row!;
  });
}
