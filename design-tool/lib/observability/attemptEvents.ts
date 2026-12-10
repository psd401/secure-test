// What happened during these attempts? A teacher's "the student left the test
// window several times" question needs the attempt's event history next to
// whether the secure session was really up. This reads `attempt_events` for
// the attempts named (or every attempt on the named sittings) and prints the
// same lines the teacher's timeline shows (lib/reporting/timeline.ts), each
// with its exact UTC instant, plus a tally per attempt.
//
// Never a name, student number, answer or client-error message: attempts are
// printed by id only, and a `client_error` line carries its short kind alone
// (the timeline's rule). The one-off task's stdout lands in CloudWatch.
import { asc, inArray, or, sql } from "drizzle-orm";
import type { getDb } from "@/db/client";
import { attempt_events, attempts, test_sessions } from "@/db/schema";
import { buildTimeline, durationLabel, type TimelineEvent } from "@/lib/reporting/timeline";

type Db = ReturnType<typeof getDb>;

export const ATTEMPT_EVENTS_STATEMENT_TIMEOUT = "30s";
/** Kinds whose `detail` is printed (cut short): closed-list reasons, no text. */
export const DETAIL_KINDS = new Set([
  "lockdown_failed",
  "lockdown_interrupted",
  "lockdown_end",
  "clock_gap",
  "quit",
  "emergency_exit",
  "sitting_closed",
]);
export const DETAIL_CHARS = 120;

const SESSION_CODE = /^[A-Z0-9]{4,12}$/;

/** Session codes are typed in upper case; accept them either way. */
export function normalizeSessionCode(s: string): string | null {
  const code = s.trim().toUpperCase();
  return SESSION_CODE.test(code) ? code : null;
}

export interface AttemptEventsAttempt {
  attempt_id: string;
  session_code: string | null;
  status: string;
  started_at: string;
  submitted_at: string | null;
  events: TimelineEvent[];
}

export interface AttemptEventsReport {
  /** Requested attempt ids and session codes that matched nothing. */
  missing: string[];
  attempts: AttemptEventsAttempt[];
}

/**
 * Read-only: one READ ONLY transaction with a statement timeout; ids and
 * codes bound as parameters.
 */
export async function loadAttemptEvents(
  db: Db,
  opts: { attemptIds: string[]; sessionCodes: string[] },
): Promise<AttemptEventsReport> {
  const attemptIds = [...new Set(opts.attemptIds)];
  const codes = [...new Set(opts.sessionCodes)];
  const { attemptRows, eventRows } = await db.transaction(async (tx) => {
    await tx.execute(sql`set transaction read only`);
    await tx.execute(sql.raw(`set local statement_timeout = '${ATTEMPT_EVENTS_STATEMENT_TIMEOUT}'`));
    const filters = [];
    if (attemptIds.length > 0) filters.push(inArray(attempts.id, attemptIds));
    if (codes.length > 0) filters.push(inArray(test_sessions.code, codes));
    if (filters.length === 0) return { attemptRows: [], eventRows: [] };
    const attemptRows = await tx
      .select({
        attempt_id: attempts.id,
        session_code: test_sessions.code,
        status: attempts.status,
        started_at: attempts.started_at,
        submitted_at: attempts.submitted_at,
      })
      .from(attempts)
      .leftJoin(test_sessions, sql`${test_sessions.id} = ${attempts.test_session_id}`)
      .where(or(...filters))
      .orderBy(asc(attempts.started_at));
    const ids = attemptRows.map((r) => r.attempt_id);
    const eventRows =
      ids.length === 0
        ? []
        : await tx
            .select({
              attempt_id: attempt_events.attempt_id,
              kind: attempt_events.kind,
              at: attempt_events.at,
              detail: attempt_events.detail,
            })
            .from(attempt_events)
            .where(inArray(attempt_events.attempt_id, ids))
            .orderBy(asc(attempt_events.at));
    return { attemptRows, eventRows };
  });

  const byAttempt = new Map<string, AttemptEventsAttempt>();
  for (const r of attemptRows) {
    byAttempt.set(r.attempt_id, {
      attempt_id: r.attempt_id,
      session_code: r.session_code,
      status: r.status,
      started_at: r.started_at.toISOString(),
      submitted_at: r.submitted_at?.toISOString() ?? null,
      events: [],
    });
  }
  for (const e of eventRows) {
    byAttempt.get(e.attempt_id)?.events.push({ at: e.at.toISOString(), kind: e.kind, detail: e.detail });
  }
  const foundIds = new Set(attemptRows.map((r) => r.attempt_id));
  const foundCodes = new Set(attemptRows.map((r) => r.session_code));
  return {
    missing: [...attemptIds.filter((id) => !foundIds.has(id)), ...codes.filter((c) => !foundCodes.has(c))],
    attempts: [...byAttempt.values()],
  };
}

/** A kind's detail as short JSON, or "" for kinds whose detail is not printed. */
export function detailSuffix(event: TimelineEvent): string {
  if (!DETAIL_KINDS.has(event.kind) || !event.detail) return "";
  const json = JSON.stringify(event.detail);
  return `  ${json.length > DETAIL_CHARS ? `${json.slice(0, DETAIL_CHARS)}…` : json}`;
}

/** Counts per kind, the focus gaps' total and longest, and whether lockdown began. */
export function attemptSummary(events: TimelineEvent[]): string {
  const counts = new Map<string, number>();
  for (const e of events) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  const gaps: number[] = [];
  const sorted = [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  let lossAt: number | null = null;
  for (const e of sorted) {
    if (e.kind === "focus_loss" && lossAt === null) lossAt = Date.parse(e.at);
    if (e.kind === "focus_regained" && lossAt !== null) {
      gaps.push(Date.parse(e.at) - lossAt);
      lossAt = null;
    }
  }
  const kinds = [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, n]) => `${k}=${n}`)
    .join(" ");
  const gapText =
    gaps.length === 0
      ? "no closed focus gaps"
      : `${gaps.length} focus gaps, total ${durationLabel(gaps.reduce((s, g) => s + g, 0))}, longest ${durationLabel(Math.max(...gaps))}`;
  const lockdown = counts.has("lockdown_begin") ? "secure session began" : "NO lockdown_begin";
  return `${lockdown}; ${gapText}; ${kinds || "no events"}`;
}

export function formatAttemptEvents(report: AttemptEventsReport): string {
  const out: string[] = [`attempts: ${report.attempts.length}`];
  if (report.missing.length > 0) out.push(`not found: ${report.missing.join(", ")}`);
  for (const a of report.attempts) {
    out.push(
      "",
      `attempt ${a.attempt_id} · session ${a.session_code ?? "(none)"} · ${a.status}` +
        ` · started ${a.started_at}${a.submitted_at ? ` · submitted ${a.submitted_at}` : ""}`,
      `  summary: ${attemptSummary(a.events)}`,
    );
    const byInstant = new Map(a.events.map((e) => [`${e.at}|${e.kind}`, e]));
    for (const line of buildTimeline(a.events)) {
      const event = byInstant.get(`${line.at}|${line.kind}`);
      out.push(`  ${line.at}  ${line.text}${event ? detailSuffix(event) : ""}`);
    }
  }
  return out.join("\n");
}
