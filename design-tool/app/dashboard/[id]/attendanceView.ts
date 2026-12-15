// Slices 86–87: what the Sittings tab and the monitor page share — the
// attendance payload's shape as the browser sees it, the two cadence
// constants, and the pure time helpers. No React here.
import { formatWhen } from "@/lib/ui/format";
import { DISPLAY_TIME_ZONE } from "@/lib/timeZone";

/** Attendance re-fetch cadence while a sitting is open and on screen. */
export const LIVE_INTERVAL_MS = 5_000;
/** An in-progress student with no activity for this long is flagged idle. */
export const IDLE_AFTER_MS = 10 * 60_000;

/** Slice 91: a client-reported event as the browser sees it. */
export interface AttendanceEvent {
  kind: string;
  at: string;
}

export interface AttendanceRow {
  ps_id: string;
  name: string;
  section_label: string | null;
  /** H-1 (2026-09-17): `submitted_earlier` = no attempt on THIS sitting, but
   * this assessment was already handed in through an earlier one, so the
   * student cannot join today. `attempt_id` / `submitted_at` / `started_at` /
   * `answered` then describe that earlier attempt. */
  status: "not_joined" | "in_progress" | "submitted" | "submitted_earlier";
  started_at: string | null;
  /** T-2: the attempt's own deadline (+ grace) has passed — the hand-in
   * route's relaxation of `session_open`, so the monitor's Hand in button can
   * enable on exactly what the route accepts. */
  deadline_passed: boolean;
  /** The attempt's EFFECTIVE deadline as an ISO instant — the teacher's
   * `deadline_override_at` when one was granted, else `started_at +
   * time_limit_seconds`. Null when there is no limit and no extension (the
   * overwhelming majority), and null on a row with no attempt of its own. */
  deadline_at: string | null;
  submitted_at: string | null;
  answered: number;
  total_items: number;
  last_activity_at: string | null;
  in_scope: boolean;
  last_event: AttendanceEvent | null;
  /** UX pass 2 slice 4 (P2-7): newest lockdown_begin, for the current-alert rule. */
  last_lockdown_begin_at: string | null;
  alert: AttendanceEvent | null;
  /** Peek P3: what the monitor's Peek button posts against; null until joined. */
  attempt_id: string | null;
  /** Pass back (docs/pass-back-design.md): whether this row's attempt needs a
   * new deadline before it can be passed back. False on `not_joined`. */
  timed: boolean;
  /** PB-4: a `not_joined` row whose passed-back attempt waits for a rejoin. */
  passed_back_waiting: boolean;
  /** Remove time limit (2026-09-24): this row's in-progress attempt has "No
   * time limit". False on every other row, submitted ones included. */
  time_limit_removed: boolean;
  /** Working-time clock (D5): see lib/api/sittingAttendance.ts. */
  working_time: { used_seconds: number; left_seconds: number } | null;
  /** Rejoin approval (D2): see lib/api/sittingAttendance.ts. */
  rejoin: "asked" | "approved" | null;
  /** Safeguarding alerts slice 2: open alerts on this row's attempt. Only the
   * Monitor's attendance route sends it; absent = 0. */
  safeguarding_open?: number;
  /** Speech-to-text failure visibility (2026-10-01): the attempt's newest
   * speech-to-text pre-flight did not come back ready. Absent = false. */
  speech_to_text_unavailable?: boolean;
  /** Departure count (2026-12-15): see lib/api/sittingAttendance.ts. Absent = 0. */
  departures?: number;
}

export interface AttendancePayload {
  test_session: {
    id: string;
    code: string;
    status: string;
    expires_at: string;
    section_ps_id: string | null;
    student_ps_ids: string[] | null;
  };
  rows: AttendanceRow[];
  counts: {
    expected: number;
    joined: number;
    submitted: number;
    submitted_earlier: number;
  };
  updated_at: string | null;
  total_items: number;
}

export function when(iso: string | null): string {
  // Same format as before, but in the district's zone, not the device's.
  return iso ? new Date(iso).toLocaleString("en-US", { timeZone: DISPLAY_TIME_ZONE }) : "—";
}

export function ago(iso: string | null, now: number): string {
  if (!iso) return "—";
  const secs = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} min ago`;
  return `${Math.round(mins / 60)} h ago`;
}

/** Milliseconds idle when the row should be flagged, else null. */
export function idleFor(r: AttendanceRow, now: number): number | null {
  if (r.status !== "in_progress" || !r.last_activity_at) return null;
  const gap = now - new Date(r.last_activity_at).getTime();
  return gap >= IDLE_AFTER_MS ? gap : null;
}

export function sittingIsOpen(
  s: { status: string; expires_at: string },
  now = Date.now(),
): boolean {
  return s.status === "open" && new Date(s.expires_at).getTime() > now;
}

export function statusLabel(status: AttendanceRow["status"]): string {
  if (status === "submitted") return "Submitted";
  if (status === "in_progress") return "In progress";
  // H-1: the whole point of the row — say why they are not in today's room.
  if (status === "submitted_earlier") return "Handed in (earlier session)";
  return "Not joined";
}

/** H-1: the monitor's detail line under the badge, or null when there is
 * nothing extra to say. Pure so it can be tested without a DOM. PB-4: a
 * passed-back attempt waiting for its student to rejoin gets a line too. */
export function earlierSessionNote(
  r: Pick<AttendanceRow, "status" | "submitted_at"> &
    Partial<Pick<AttendanceRow, "passed_back_waiting">>,
): string | null {
  if (r.status === "not_joined" && r.passed_back_waiting)
    return "Passed back · waiting to rejoin";
  if (r.status !== "submitted_earlier") return null;
  return r.submitted_at
    ? `Handed in ${when(r.submitted_at)} in an earlier session`
    : "Handed in in an earlier session";
}

/** The Monitor row's speech-to-text note (2026-10-01), or null. Pure so it
 * can be tested without a DOM. Shown on joined rows of THIS sitting only. */
export const SPEECH_TO_TEXT_UNAVAILABLE_NOTE = "Speech-to-text unavailable on this Mac";
export function speechToTextNote(
  r: Pick<AttendanceRow, "status"> &
    Partial<Pick<AttendanceRow, "speech_to_text_unavailable">>,
): string | null {
  if (r.status === "not_joined" || r.status === "submitted_earlier") return null;
  return r.speech_to_text_unavailable ? SPEECH_TO_TEXT_UNAVAILABLE_NOTE : null;
}

/**
 * The Monitor row's departure count (2026-12-15), or null: "Left the test
 * window 3 times". It stays after the student returns — the red alert does
 * not — so a teacher who looked away still sees it. Joined rows of THIS
 * sitting only.
 */
export function departuresNote(
  r: Pick<AttendanceRow, "status"> & Partial<Pick<AttendanceRow, "departures">>,
): string | null {
  if (r.status === "not_joined" || r.status === "submitted_earlier") return null;
  const n = r.departures ?? 0;
  if (n <= 0) return null;
  return `Left the test window ${n} ${n === 1 ? "time" : "times"}`;
}

/** Slice 91: teacher-facing words for a client event kind. Unknown kinds
 * (a newer server than this bundle) fall back to the raw kind. */
export function eventLabel(kind: string): string {
  switch (kind) {
    case "quit":
      return "Quit the app";
    case "emergency_exit":
      return "Emergency exit";
    case "focus_loss":
      return "Left the test window";
    case "focus_regained":
      return "Back in the test";
    case "lockdown_begin":
      return "Lockdown started";
    case "lockdown_end":
      return "Lockdown ended";
    case "lockdown_failed":
      return "Lockdown failed";
    case "lockdown_interrupted":
      return "Lockdown interrupted";
    // Batch 3 slice 2 (D-4): the app hit an error mid-test. Teacher-facing
    // wording, not the client's error code — the code and message are on the
    // row's detail for anyone reading the table behind it.
    case "client_error":
      return "The app hit a problem";
    // Time limit (docs/time-limit-and-unfinished-attempts-design.md): the
    // countdown reached zero and the client ended the secure session. NOT a
    // hand-in — the attempt is still in progress and still the teacher's call.
    case "time_expired":
      return "Time ran out";
    // Close session (docs/close-session-ends-attempts-design.md, D-1): the
    // sitting closed under a working student and the client sent them home.
    // Not a hand-in — the attempt is still in progress and resumable.
    case "sitting_closed":
      return "Session closed by the teacher — returned to Your tests";
    // Speech-to-text (docs/speech-tools-design.md): the client's pre-flight
    // outcome. The outcome is on the row's detail; the timeline says it in
    // full (`speechPreflightText` in lib/reporting/timeline.ts).
    case "speech_preflight":
      return "Speech-to-text checked";
    case "teacher_hand_in":
      return "Handed in by the teacher";
    // Teacher-granted extra time: the deadline was replaced with a later one.
    // The new instant is on the row's detail (`ends_at`) — the timeline says
    // it, the monitor's one-line label does not have room.
    case "deadline_extended":
      return "Time adjusted by teacher";
    // Pass back (docs/pass-back-design.md): the teacher put a handed-in attempt
    // back to in progress. The new deadline, when the assessment is timed, is on
    // the row's detail (`ends_at`) and shown by the timeline.
    case "passed_back":
      return "Passed back by teacher";
    // Gradebook push (docs/gradebook-push-design.md): the attempt's points
    // were written to PowerSchool / Schoology. Target and points are on the
    // row's detail; slice 4 decides how the per-student timeline shows them.
    case "gradebook_sent":
      return "Score sent to the gradebook";
    // Change a final score (docs/change-score-design.md): a teacher replaced a
    // response's final. The old and new points are on the row's detail and
    // shown by the timeline.
    case "score_changed":
      return "Score changed by teacher";
    // Instant feedback (docs/instant-feedback-design.md, D-5): the student saw
    // feedback on their own hand-in. What they saw is on the row's detail and
    // spelled out by the timeline.
    case "feedback_shown":
      return "Saw instant feedback";
    // Answer history slice 2 (docs/answer-history-design.md): a teacher made
    // an earlier version of a text answer the current one.
    case "answer_restored":
      return "Answer restored by teacher";
    // Working-time clock (docs/working-time-clock-design.md, Q4): a gap of
    // more than 2 minutes inside a session. Counted as test time since
    // 2026-12-01 (4.1(b)); the timeline's own words say which.
    case "clock_gap":
      return "Offline during the test";
    // Rejoin approval (D2): a refused rejoin, and the teacher's approval.
    case "rejoin_requested":
      return "Asked to continue";
    case "rejoin_approved":
      return "Let back in by teacher";
    // Feedback release (docs/feedback-release-design.md, D-4 / D-12): a teacher
    // saved or cleared their written feedback. Which question, and whether it
    // was saved or cleared, is on the row's detail and spelled out by the
    // timeline; the text itself is never on the row (D-14).
    case "feedback_edited":
      return "Feedback edited by teacher";
    default:
      return kind;
  }
}

/**
 * Close session (docs/close-session-ends-attempts-design.md, D-6): what the
 * confirm dialog says, given how many students are still working.
 *
 * A pure function of the count so the wording is testable — the repo has no
 * DOM harness, so the click itself stays a hand-run row. The count comes from
 * the attendance rows the caller already holds, read BEFORE confirming: after
 * the close it is too late to tell the teacher what they are about to do.
 *
 * The zero case also serves the Test sessions tab when it has no attendance
 * rows in hand, so it must stay TRUE for a sitting with students inside: the
 * pre-row-CS "students already in can finish and hand in" no longer is.
 */
export function closeDialogCopy(inProgress: number): string {
  if (inProgress <= 0) {
    return (
      "Nobody new can join or resume. Anyone still working is returned to " +
      "Your tests with their answers saved. It can't be reopened — start a " +
      "new session instead."
    );
  }
  const who = inProgress === 1 ? "1 student is" : `${inProgress} students are`;
  return (
    `${who} still working — they will be returned to Your tests with their ` +
    "answers saved. Hand in their work from the Monitor when you are ready, " +
    "or open another session for them to continue."
  );
}

/** How many of these attendance rows are attempts still in progress. */
export function countInProgress(
  rows: ReadonlyArray<Pick<AttendanceRow, "status">>,
): number {
  return rows.filter((r) => r.status === "in_progress").length;
}

/**
 * "Hand in everyone now" (James, 2026-09-16): when the button may be pressed,
 * stated exactly as POST /api/test-sessions/[sessionId]/hand-in-all decides
 * it — so the teacher never clicks something the route will refuse.
 *
 * The route hands in every in-progress attempt once the sitting is over, and
 * while the sitting is still open only those whose OWN deadline has passed
 * (409 `session_open` when nothing qualifies). `deadline_passed` on the row is
 * the same relaxation the per-attempt Hand in control uses.
 *
 * With no rows in hand (the Test sessions tab with Attendance collapsed) the
 * answer rests on the sitting alone: over → enabled, open → disabled. That is
 * the safe direction — an open sitting with a lapsed deadline reads as
 * disabled until the teacher expands Attendance, rather than as an enabled
 * button that 409s.
 */
export function canHandInAll(
  sittingOver: boolean,
  rows: ReadonlyArray<Pick<AttendanceRow, "status" | "deadline_passed">>,
): boolean {
  if (sittingOver) return true;
  return rows.some((r) => r.status === "in_progress" && r.deadline_passed);
}

/**
 * "Pass back everyone" on a sitting (docs/bulk-pass-back-and-corrections-design.md,
 * slice 1): the attempts the per-row Pass back is offered on — handed in here,
 * or handed in during an earlier session (H-1; the route works on the attempt
 * whichever sitting it is bound to) — and whether any of them needs a new
 * deadline. Pure so the Monitor and the Test sessions list share one rule.
 */
export function passBackAllTargets(
  rows: ReadonlyArray<Pick<AttendanceRow, "status" | "attempt_id" | "timed">>,
): { attemptIds: string[]; timed: boolean } {
  const targets = rows.filter(
    (r) => (r.status === "submitted" || r.status === "submitted_earlier") && r.attempt_id !== null,
  );
  return {
    attemptIds: targets.map((r) => r.attempt_id!),
    timed: targets.some((r) => r.timed),
  };
}

/**
 * "Extend time": whether an in-progress attempt/sitting may have its
 * deadline extended. Deliberately NOT gated on the sitting being open or
 * closed — the whole point (like "Hand in everyone now") is a class that
 * needs longer after today's period ended — only on there being someone
 * still working to give the extra time to.
 */
export function canExtend(status: AttendanceRow["status"]): boolean {
  return status === "in_progress";
}

/**
 * Monitor checkboxes (2026-09-24): the attempt ids a teacher may select for
 * "Adjust time for selected" — the rows the per-row Adjust time is offered on
 * (`canExtend`, and an attempt id to post). Pure so selection, select-all and
 * the prune after a reload are testable without a DOM.
 */
export function selectableAttemptIds(
  rows: ReadonlyArray<Pick<AttendanceRow, "status" | "attempt_id">>,
): string[] {
  return rows
    .filter((r) => canExtend(r.status) && r.attempt_id !== null)
    .map((r) => r.attempt_id!);
}

/**
 * The selection with every id that is no longer selectable dropped — a
 * student who handed in (or was deleted) since the last poll. Returns the SAME
 * set when nothing changed, so a state setter can skip a re-render.
 */
export function pruneSelection(
  selected: ReadonlySet<string>,
  rows: ReadonlyArray<Pick<AttendanceRow, "status" | "attempt_id">>,
): ReadonlySet<string> {
  const eligible = new Set(selectableAttemptIds(rows));
  const kept = [...selected].filter((id) => eligible.has(id));
  return kept.length === selected.size ? selected : new Set(kept);
}

/** The select-all checkbox: checked, indeterminate ("some"), or empty. */
export function selectAllState(
  selectedCount: number,
  eligibleCount: number,
): "none" | "some" | "all" {
  if (selectedCount === 0 || eligibleCount === 0) return "none";
  return selectedCount >= eligibleCount ? "all" : "some";
}

/**
 * The effective deadline as a short teacher-facing line: "Until 3:00 PM" /
 * "Until Sep 18, 11:59 PM" (today's date omitted, `formatWhen`) once
 * `deadline_passed` flips to `TIME_RAN_OUT_NOTE` — the same two facts the
 * hand-in route's own relaxation reads. The passed line names the fix
 * (2026-10-05, a student re-tried Resume eleven times against a leftover
 * deadline while the row said only "Time expired"). Null when there is nothing to say: no limit,
 * no extension, or a submitted row (`deadline_at` is always null there).
 *
 * `time_limit_removed` (2026-09-24): the teacher chose "No time limit", so the
 * line says so rather than going silent — silence would read as "untimed
 * test", and the teacher needs to see the removal took. Callers pass it only
 * for an in-progress attempt, as they do `deadline_at`.
 */
export const TIME_RAN_OUT_NOTE = "Time ran out — use Adjust time to let them continue";

/** Rejoin approval (D2): the Monitor row's line, or null. */
export function rejoinNote(rejoin: "asked" | "approved" | null): string | null {
  if (rejoin === "asked") return "Asks to continue";
  if (rejoin === "approved") return "Let back in — they can rejoin for 10 min";
  return null;
}

/**
 * Working-time clock (D5): "12 of 60 min used · 48 left". Used rounds down and
 * left rounds up, so a student with 30 s left still reads "1 left", not 0.
 */
export function workingTimeNote(w: { used_seconds: number; left_seconds: number }): string {
  const used = Math.floor(w.used_seconds / 60);
  const left = Math.ceil(w.left_seconds / 60);
  return `${used} of ${used + left} min used · ${left} left`;
}

export function deadlineNote(
  deadline_at: string | null,
  deadline_passed: boolean,
  now: Date = new Date(),
  time_limit_removed = false,
  working_time: { used_seconds: number; left_seconds: number } | null = null,
): string | null {
  if (time_limit_removed) return "No time limit";
  if (deadline_passed) return TIME_RAN_OUT_NOTE;
  // Working-time clock (D5): the deadline moves between sessions, so the
  // clock's own numbers say more than an instant would.
  if (working_time) return workingTimeNote(working_time);
  if (!deadline_at) return null;
  return `Until ${formatWhen(deadline_at, now)}`;
}

/**
 * UX pass 1, slices 6–7 (SM-11): the one student vocabulary for the
 * attendance table and the monitor. The server's alert stays sticky (decided
 * 2026-08-27); this is presentation only — an alert is CURRENT until the
 * student is back at work, i.e. a later lockdown_begin or answer activity
 * postdates it. After that it is history ("Earlier: …"), not a red row.
 */
export type StudentState =
  "not_joined" | "in_progress" | "idle" | "handed_in" | "needs_attention";

export function alertIsCurrent(
  r: Pick<
    AttendanceRow,
    "alert" | "last_lockdown_begin_at" | "last_activity_at"
  >,
): boolean {
  if (!r.alert) return false;
  const at = new Date(r.alert.at).getTime();
  // UX pass 2 slice 4 (P2-7): ANY later lockdown_begin demotes the alert —
  // the comment's rule. The old check looked only at the single newest event,
  // so a rejoin whose focus flickered (lockdown_begin -> focus_loss ->
  // focus_regained) stayed red until answer activity.
  if (
    r.last_lockdown_begin_at &&
    new Date(r.last_lockdown_begin_at).getTime() > at
  ) {
    return false;
  }
  if (r.last_activity_at && new Date(r.last_activity_at).getTime() > at)
    return false;
  return true;
}

export function studentState(r: AttendanceRow, now: number): StudentState {
  // H-1 (James, 2026-09-17): an earlier sitting's hand-in counts under the
  // Handed in tile, not under Not joined — the work is in, it just did not
  // happen in this room. `countInProgress` / `canHandInAll` are unaffected:
  // the attempt is not in progress and is not this sitting's to act on.
  if (r.status === "submitted" || r.status === "submitted_earlier")
    return "handed_in";
  if (alertIsCurrent(r)) return "needs_attention";
  // Rejoin approval (D2): a student waiting on "Let back in" needs the teacher.
  if (r.rejoin === "asked") return "needs_attention";
  if (idleFor(r, now) !== null) return "idle";
  if (r.status === "in_progress") return "in_progress";
  return "not_joined";
}

/**
 * Practice sittings (docs/practice-sitting-design.md, D-5): the Test sessions
 * tab has no Attendance expander for a practice row, so this is the whole
 * status line — "Not started yet" / "In progress · 3 of 10 answered" /
 * "Handed in 9:41 AM · 7 / 10", exactly the note's wording. `undefined` means
 * the attendance snapshot has not loaded yet (the panel fetches it once the
 * practice row appears). Pure so it is testable without a DOM.
 */
export function practiceStatusLine(
  row: AttendanceRow | undefined,
  now: Date = new Date(),
): string {
  if (!row || row.status === "not_joined") return "Not started yet";
  if (row.status === "in_progress") {
    return `In progress · ${row.answered} of ${row.total_items} answered`;
  }
  // "submitted" and the (practically unreachable, for a one-row practice
  // sitting) "submitted_earlier" both mean the teacher's own attempt is in.
  const when = row.submitted_at ? formatWhen(row.submitted_at, now) : "—";
  return `Handed in ${when} · ${row.answered} / ${row.total_items}`;
}

/**
 * Practice sittings: "See my answers" and "Practice again" both need an
 * attempt to act on — before the teacher joins from the client there is
 * nothing to read back or delete. Pure so it is testable without a DOM.
 */
export function practiceHasAttempt(
  row: Pick<AttendanceRow, "status" | "attempt_id"> | undefined,
): boolean {
  return !!row && row.status !== "not_joined" && row.attempt_id !== null;
}

/**
 * Row ES (docs/ended-session-rejoin-design.md, D-2): "Continue in a new
 * session" is offered on every class sitting that is no longer joinable —
 * closed, or open past its `expires_at` (nothing flips the status at expiry;
 * redemption checks the clock, and so does this). Never on a practice
 * sitting: "Practice again" is its own way back.
 */
export function canContinueInNewSession(
  sitting: { status: string; expires_at: string; kind?: "class" | "practice" },
  now: number,
): boolean {
  if (sitting.kind === "practice") return false;
  return sitting.status === "closed" || Date.parse(sitting.expires_at) <= now;
}

/**
 * Row ES (D-1 (a), D-5): the POST /api/test-sessions body for a new sitting
 * with the ended one's scope — one section, the same student list, or (both
 * null) all the teacher's sections. The route re-checks the scope against
 * today's roster, and sweeps the teacher's expired sittings before it
 * allocates a code.
 */
export function continueSessionBody(
  assessmentId: string,
  sitting: { section_ps_id: string | null; student_ps_ids: string[] | null },
  durationMinutes: number,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    assessment_id: assessmentId,
    duration_minutes: durationMinutes,
  };
  if (sitting.section_ps_id !== null) body.section_ps_id = sitting.section_ps_id;
  else if (sitting.student_ps_ids !== null && sitting.student_ps_ids.length > 0) {
    body.student_ps_ids = sitting.student_ps_ids;
  }
  return body;
}

/** The create route's range for `duration_minutes` (Start session's field). */
export const MIN_SESSION_MINUTES = 1;
export const MAX_SESSION_MINUTES = 720;

/** Minutes from `now` until 4:00 PM Pacific today, clamped to the API's range.
 * Start session's "Rest of day" preset; shared with Continue in a new session. */
export function restOfDayMinutes(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: DISPLAY_TIME_ZONE,
    hour: "numeric",
    minute: "numeric",
    hour12: false,
  }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const left = 16 * 60 - (h * 60 + m);
  return Math.max(MIN_SESSION_MINUTES, Math.min(MAX_SESSION_MINUTES, left > 0 ? left : 60));
}

/**
 * Row ES (D-3): the banner on an ended Monitor while students are still mid-
 * test; null when no one is. The 2026-10-19 report was a teacher pressing
 * Adjust time eleven times on an ended sitting — this says why that can't work.
 */
export function endedSessionBanner(inProgress: number): string | null {
  if (inProgress <= 0) return null;
  const who = inProgress === 1 ? "1 student hasn't" : `${inProgress} students haven't`;
  return (
    `This session has ended. ${who} handed in — they can finish in a new ` +
    "session. Adjust time alone doesn't let anyone back in."
  );
}
