// What happened during these attempts? A teacher's "the student left the test
// window several times" question needs the attempt's event history next to
// whether the secure session was really up. This reads `attempt_events` for
// the attempts named (or every attempt on the named sittings) and prints the
// same lines the teacher's timeline shows (lib/reporting/timeline.ts), each
// with its exact UTC instant, plus a tally per attempt.
//
// Never a name, student number, answer or client-error message: attempts are
// printed by id only, and event detail is printed by known key and checked
// value (DETAIL_KEYS). The one-off task's stdout lands in CloudWatch.
import { asc, eq, inArray, or, sql } from "drizzle-orm";
import type { getDb } from "@/db/client";
import {
  attempt_events,
  attempts,
  items,
  response_revisions,
  responses,
  test_sessions,
} from "@/db/schema";
import { answerLength, HISTORY_ITEM_TYPES } from "@/lib/api/answerHistory";
import { buildTimeline, durationLabel, focusReturns, type TimelineEvent } from "@/lib/reporting/timeline";

type Db = ReturnType<typeof getDb>;

export const ATTEMPT_EVENTS_STATEMENT_TIMEOUT = "30s";
/** Stands in for a detail value that is not in the shape expected of it. */
export const UNPRINTED = "(not printed)";

type DetailCheck = (value: unknown) => string | number | boolean;

const matching =
  (shape: RegExp): DetailCheck =>
  (v) =>
    typeof v === "string" && shape.test(v) ? v : UNPRINTED;

const oneOf =
  (...allowed: string[]): DetailCheck =>
  (v) =>
    typeof v === "string" && allowed.includes(v) ? v : UNPRINTED;

/**
 * The client's lockdown reason is a sentence (`RealLockdownSession.describe`)
 * holding the error's `[domain=… code=…]`; those two are all that is kept,
 * for the system's own error domains and a short code.
 */
const errorDomainAndCode: DetailCheck = (v) => {
  const m =
    typeof v === "string"
      ? /\[domain=(AEAssessmentErrorDomain|NSCocoaErrorDomain|NSPOSIXErrorDomain|NSOSStatusErrorDomain) code=(-?\d{1,4})\]/.exec(v)
      : null;
  return m ? `${m[1]} ${m[2]}` : UNPRINTED;
};

const via = oneOf("button", "watchdog", "terminate", "peek", "write");

/**
 * What may be printed of an event's `detail`: these keys of these kinds, each
 * value checked. The events route caps a client's detail by size only, so any
 * key could hold any text; nothing is printed on the client's word.
 */
const DETAIL_KEYS: Record<string, Record<string, DetailCheck>> = {
  lockdown_failed: {
    reason: errorDomainAndCode,
    os_version: matching(/^\d{1,3}(\.\d{1,3}){0,2}$/),
    model: matching(/^(Mac|MacBook|MacBookAir|MacBookPro|MacPro|Macmini|iMac|VirtualMac)\d{1,2},\d{1,2}$/),
  },
  lockdown_interrupted: { reason: errorDomainAndCode },
  clock_gap: {
    seconds: (v) => (typeof v === "number" ? v : UNPRINTED),
    counted: (v) => (typeof v === "boolean" ? v : UNPRINTED),
  },
  focus_regained: {
    away_seconds: (v) => (typeof v === "number" ? v : UNPRINTED),
    cause: oneOf("sleep", "lock"),
  },
  quit: { via },
  emergency_exit: { via },
  sitting_closed: { via },
};

/**
 * The `client_error` kinds the app sends (`logError(kind:)`, `ClientErrorLog`,
 * `CrashReporter`). A closed list, because any one-word shape also fits a
 * name; a kind added to the client prints as UNPRINTED until it is added here.
 */
const errorKind = oneOf(
  "blocked",
  "bundle_fetch_failed",
  "bundle_rejected",
  "crash",
  "drawing_upload_failed",
  "event_not_delivered",
  "join_failed",
  "lockdown_unrecoverable",
  "peek_upload_failed",
  "renderer_load_failed",
  "responses_dropped",
  "secure_start_refused",
  "signin_exchange_refused",
  "signin_failed",
  "sittings_failed",
  "spool_failed",
  "submit_blocked",
  "submit_failed",
  "uncaught_exception",
);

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
  /** Filled only when asked for (`saves: true`). */
  saves: AttemptSave[];
}

/** One save of a text answer that can still be dated: when, and how long it was. */
export interface AttemptSave {
  at: string;
  /** The item's 1-based place in the assessment. */
  question: number;
  chars: number;
  /** The answer as it stands now, rather than a kept earlier version. */
  final: boolean;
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
  opts: { attemptIds: string[]; sessionCodes: string[]; saves?: boolean },
): Promise<AttemptEventsReport> {
  const attemptIds = [...new Set(opts.attemptIds)];
  const codes = [...new Set(opts.sessionCodes)];
  const { attemptRows, eventRows, saveRows } = await db.transaction(async (tx) => {
    await tx.execute(sql`set transaction read only`);
    await tx.execute(sql.raw(`set local statement_timeout = '${ATTEMPT_EVENTS_STATEMENT_TIMEOUT}'`));
    const filters = [];
    if (attemptIds.length > 0) filters.push(inArray(attempts.id, attemptIds));
    if (codes.length > 0) filters.push(inArray(test_sessions.code, codes));
    if (filters.length === 0) return { attemptRows: [], eventRows: [], saveRows: [] };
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
    if (!opts.saves || ids.length === 0) return { attemptRows, eventRows, saveRows: [] };
    // The answers are read only to measure them; no text leaves this function.
    const kept = await tx
      .select({
        attempt_id: response_revisions.attempt_id,
        at: response_revisions.saved_at,
        response: response_revisions.response,
        position: items.position,
        type: items.type,
      })
      .from(response_revisions)
      .innerJoin(items, eq(items.id, response_revisions.item_id))
      .where(inArray(response_revisions.attempt_id, ids));
    const latest = await tx
      .select({
        attempt_id: responses.attempt_id,
        at: responses.updated_at,
        response: responses.response,
        position: items.position,
        type: items.type,
      })
      .from(responses)
      .innerJoin(items, eq(items.id, responses.item_id))
      .where(inArray(responses.attempt_id, ids));
    const saveRows = [
      ...kept.map((r) => ({ ...r, final: false })),
      ...latest.map((r) => ({ ...r, final: true })),
    ]
      .filter((r) => HISTORY_ITEM_TYPES.has(r.type))
      .map((r) => ({
        attempt_id: r.attempt_id,
        at: r.at.toISOString(),
        question: r.position + 1,
        chars: answerLength(r.response),
        final: r.final,
      }));
    return { attemptRows, eventRows, saveRows };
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
      saves: [],
    });
  }
  for (const e of eventRows) {
    byAttempt.get(e.attempt_id)?.events.push({ at: e.at.toISOString(), kind: e.kind, detail: e.detail });
  }
  for (const { attempt_id, ...save } of saveRows) byAttempt.get(attempt_id)?.saves.push(save);
  const foundIds = new Set(attemptRows.map((r) => r.attempt_id));
  const foundCodes = new Set(attemptRows.map((r) => r.session_code));
  return {
    missing: [...attemptIds.filter((id) => !foundIds.has(id)), ...codes.filter((c) => !foundCodes.has(c))],
    attempts: [...byAttempt.values()],
  };
}

/** The printable part of an event's detail as JSON, or "" when there is none. */
export function detailSuffix(event: TimelineEvent): string {
  const keys = DETAIL_KEYS[event.kind];
  const detail = event.detail;
  if (!keys || !detail) return "";
  const printable = Object.entries(keys)
    .filter(([key]) => Object.hasOwn(detail, key))
    .map(([key, check]) => [key, check(detail[key])]);
  return printable.length === 0 ? "" : `  ${JSON.stringify(Object.fromEntries(printable))}`;
}

/** The timeline prints a client error's kind as sent, so check it first. */
function printableEvent(event: TimelineEvent): TimelineEvent {
  if (event.kind !== "client_error") return event;
  return { ...event, detail: { kind: errorKind(event.detail?.kind) } };
}

interface FocusGap {
  start: number;
  /** Null when no return was logged (`focusReturns`). */
  end: number | null;
}

function focusGaps(events: TimelineEvent[]): FocusGap[] {
  const sorted = [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return [...focusReturns(sorted)].map(([loss, regain]) => ({
    start: Date.parse(sorted[loss]!.at),
    end: regain === null ? null : Date.parse(sorted[regain]!.at),
  }));
}

/** A save this long after a return is no longer described by that return. */
export const AFTER_RETURN_MS = 120_000;

/** Where a save falls against the departures: inside one, just after one, or "". */
function saveNote(at: number, gaps: FocusGap[]): string {
  const within = gaps.find((g) => g.end !== null && at >= g.start && at <= g.end);
  if (within) return `  ** ${durationLabel(at - within.start)} into a departure`;
  const last = gaps.filter((g) => g.start <= at).at(-1);
  if (!last) return "";
  if (last.end === null) return `  ${durationLabel(at - last.start)} after leaving (no return logged)`;
  return at - last.end <= AFTER_RETURN_MS ? `  ${durationLabel(at - last.end)} after a return` : "";
}

/**
 * The kept saves of each answer against the departures. A save can land a few
 * seconds into a departure because autosave runs behind the typing; one well
 * inside it means typing still reached the page. Text that arrives in a block
 * just after a return is the case worth reading.
 */
export function saveLines(saves: AttemptSave[], events: TimelineEvent[]): string[] {
  const gaps = focusGaps(events);
  const lastChars = new Map<number, number>();
  return [...saves]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map((s) => {
      const change = s.chars - (lastChars.get(s.question) ?? 0);
      lastChars.set(s.question, s.chars);
      return (
        `  save ${s.at}  Q${s.question} ${s.chars} chars (${change >= 0 ? "+" : ""}${change})` +
        `${s.final ? " latest" : ""}${saveNote(Date.parse(s.at), gaps)}`
      );
    });
}

/** Counts per kind, the focus gaps' total and longest, and whether lockdown began. */
export function attemptSummary(events: TimelineEvent[]): string {
  const counts = new Map<string, number>();
  for (const e of events) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  const all = focusGaps(events);
  const gaps = all.flatMap((g) => (g.end === null ? [] : [g.end - g.start]));
  const open = all.length - gaps.length;
  const kinds = [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, n]) => `${k}=${n}`)
    .join(" ");
  const gapText =
    gaps.length === 0
      ? "no closed focus gaps"
      : `${gaps.length} focus ${gaps.length === 1 ? "gap" : "gaps"}, total ${durationLabel(gaps.reduce((s, g) => s + g, 0))}, longest ${durationLabel(Math.max(...gaps))}`;
  const openText = open === 0 ? "" : `, ${open} with no return logged`;
  const lockdown = counts.has("lockdown_begin") ? "secure session began" : "NO lockdown_begin";
  return `${lockdown}; ${gapText}${openText}; ${kinds || "no events"}`;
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
    const events = a.events.map(printableEvent);
    // A list per key: two events of one kind can share an instant, and the
    // timeline keeps their order.
    const byInstant = new Map<string, TimelineEvent[]>();
    for (const e of events) {
      const key = `${e.at}|${e.kind}`;
      byInstant.set(key, [...(byInstant.get(key) ?? []), e]);
    }
    for (const line of buildTimeline(events)) {
      const event = byInstant.get(`${line.at}|${line.kind}`)?.shift();
      out.push(`  ${line.at}  ${line.text}${event ? detailSuffix(event) : ""}`);
    }
    out.push(...saveLines(a.saves, a.events));
  }
  return out.join("\n");
}
