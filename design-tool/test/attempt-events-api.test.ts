// Slice 91: client-reported attempt events — the route, and how they fold
// into the attendance payload the Sittings tab and monitor poll.
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from "bun:test";
import { desc, eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "../db/client";
import {
  CLIENT_ATTEMPT_EVENT_KINDS,
  STAFF_ONLY_ATTEMPT_EVENT_KINDS,
  assessments,
  attempt_events,
  attempts,
  students,
  test_sessions,
} from "../db/schema";
import { SESSION_COOKIE_NAME } from "../lib/auth/session";
import { departureCount } from "../lib/api/sittingAttendance";
import * as headersMod from "next/headers";
import * as sessionMod from "../lib/auth/session";
import {
  OTHER_STUDENT,
  STUDENT,
  TEACHER_EMAIL,
  clearRoster,
  seedRoster,
  staffPrincipal,
  studentPrincipal,
} from "./helpers/roster";

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(`attempt-events tests require the test DB; got: ${url}`);
  }
};

const TEACHER = "events-teacher";

type Principal = { sub: string; role: string; email?: string } | null;
let principal: Principal = null;

mock.module("next/headers", () => ({
  ...headersMod,
  headers: async () => new Headers({ "x-securetest-version": "2.0.4" }),
  cookies: async () => ({
    get: (name: string) =>
      principal && name === SESSION_COOKIE_NAME ? { value: "x" } : undefined,
  }),
}));

mock.module("../lib/auth/session", () => ({
  ...sessionMod,
  readSessionFromCookies: async () => principal,
}));

beforeAll(async () => {
  expectTestDb();
  await seedRoster();
});

afterEach(async () => {
  principal = null;
  const db = getDb();
  await db.execute(sql`truncate table assessments restart identity cascade`);
  await db.execute(sql`truncate table students restart identity cascade`);
});

afterAll(async () => {
  await clearRoster();
  await closeDb();
});

async function seedAssessment(owner = TEACHER) {
  const [row] = await getDb()
    .insert(assessments)
    .values({ owner_sub: owner, name: "Events", status: "published" })
    .returning();
  if (!row) throw new Error("seed failed");
  return row;
}

async function createSitting(assessmentId: string) {
  principal = staffPrincipal(TEACHER, TEACHER_EMAIL);
  const { POST } = await import("../app/api/test-sessions/route");
  const res = await POST(
    new Request("http://localhost/api/test-sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ assessment_id: assessmentId, duration_minutes: 60 }),
    }),
  );
  expect(res.status).toBe(201);
  principal = null;
  return ((await res.json()) as { test_session: { id: string } }).test_session;
}

/** Overlay row bound to the roster student, plus an attempt. */
async function seedAttempt(
  assessmentId: string,
  rosterPsId: string,
  opts: { sessionId?: string; status?: "in_progress" | "submitted"; owner?: string } = {},
) {
  const db = getDb();
  const owner = opts.owner ?? TEACHER;
  const status = opts.status ?? "in_progress";
  const [st] = await db
    .insert(students)
    .values({ owner_sub: owner, roster_ps_id: rosterPsId, name: `overlay ${rosterPsId}` })
    .returning();
  const [attempt] = await db
    .insert(attempts)
    .values({
      assessment_id: assessmentId,
      student_id: st!.id,
      test_session_id: opts.sessionId ?? null,
      status,
      submitted_at: status === "submitted" ? new Date() : null,
    })
    .returning();
  return attempt!;
}

async function postEvent(attemptId: string, body: unknown) {
  const { POST } = await import("../app/api/attempts/[attemptId]/events/route");
  return POST(
    new Request(`http://localhost/api/attempts/${attemptId}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ attemptId }) },
  );
}

async function getEvents(attemptId: string) {
  const { GET } = await import("../app/api/attempts/[attemptId]/events/route");
  return GET(new Request(`http://localhost/api/attempts/${attemptId}/events`), {
    params: Promise.resolve({ attemptId }),
  });
}

async function attendance(sessionId: string) {
  principal = staffPrincipal(TEACHER, TEACHER_EMAIL);
  const { GET } = await import("../app/api/test-sessions/[sessionId]/attendance/route");
  const res = await GET(new Request("http://localhost/x"), {
    params: Promise.resolve({ sessionId }),
  });
  expect(res.status).toBe(200);
  principal = null;
  return (await res.json()) as {
    rows: {
      ps_id: string;
      last_activity_at: string | null;
      last_event: { kind: string; at: string } | null;
      speech_to_text_unavailable: boolean;
      departures: number;
      alert: { kind: string; at: string } | null;
    }[];
  };
}

describe("POST /api/attempts/:attemptId/events", () => {
  test("records an event with a server-stamped time", async () => {
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);
    principal = studentPrincipal(STUDENT.email);

    const before = Date.now();
    const res = await postEvent(attempt.id, { kind: "quit", detail: { via: "cmd-q" } });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { ok: boolean; event: { id: string; kind: string; at: string } };
    expect(body.event.kind).toBe("quit");
    expect(new Date(body.event.at).getTime()).toBeGreaterThanOrEqual(before - 1000);

    const rows = await getDb()
      .select()
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, attempt.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe("quit");
    expect(rows[0]!.detail).toEqual({ via: "cmd-q" });
  });

  test("refuses an unknown kind and stores nothing", async () => {
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);
    principal = studentPrincipal(STUDENT.email);

    const res = await postEvent(attempt.id, { kind: "coffee_break" });
    expect(res.status).toBe(400);
    const rows = await getDb()
      .select()
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, attempt.id));
    expect(rows).toHaveLength(0);
  });

  // The staff-only kinds: a student client that could post one could plant a
  // timeline line claiming a teacher did something they did not — and, for
  // `deadline_extended`, one claiming a later deadline than the column holds.
  test("refuses the staff-only kinds and stores nothing", async () => {
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);
    principal = studentPrincipal(STUDENT.email);

    for (const kind of STAFF_ONLY_ATTEMPT_EVENT_KINDS) {
      expect((await postEvent(attempt.id, { kind })).status).toBe(400);
    }
    // The Zod enum is generated from the list, so the list is what proves it.
    expect(CLIENT_ATTEMPT_EVENT_KINDS).not.toContain("deadline_extended");
    expect(CLIENT_ATTEMPT_EVENT_KINDS).not.toContain("teacher_hand_in");
    // Pass back (docs/pass-back-design.md): a client that could post one could
    // claim a teacher reopened a test that was never reopened.
    expect(CLIENT_ATTEMPT_EVENT_KINDS).not.toContain("passed_back");
    // Change a final score (docs/change-score-design.md): same reasoning.
    expect(CLIENT_ATTEMPT_EVENT_KINDS).not.toContain("score_changed");
    // Feedback release (docs/feedback-release-design.md, D-12): a client that
    // could post one could claim a teacher wrote feedback they never wrote.
    expect(CLIENT_ATTEMPT_EVENT_KINDS).not.toContain("feedback_edited");
    // …and it still carries the kinds the client genuinely sends.
    expect(CLIENT_ATTEMPT_EVENT_KINDS).toContain("lockdown_begin");

    const rows = await getDb()
      .select()
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, attempt.id));
    expect(rows).toHaveLength(0);
  });

  test("another student's attempt answers 404", async () => {
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);
    principal = studentPrincipal(OTHER_STUDENT.email);

    const res = await postEvent(attempt.id, { kind: "quit" });
    expect(res.status).toBe(404);
  });

  // Practice sittings (docs/practice-sitting-design.md, D-3) changed this
  // from 403: staff passes the role gate now, and a STUDENT's attempt is
  // simply not theirs — the same 404 as any other attempt that is not the
  // caller's.
  test("a staff session cannot post to a student's attempt (404)", async () => {
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);
    principal = staffPrincipal(TEACHER, TEACHER_EMAIL);

    const res = await postEvent(attempt.id, { kind: "quit" });
    expect(res.status).toBe(404);
  });

  test("a submitted attempt still accepts events (teardown races submit)", async () => {
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id, { status: "submitted" });
    principal = studentPrincipal(STUDENT.email);

    const res = await postEvent(attempt.id, { kind: "lockdown_end" });
    expect(res.status).toBe(201);
  });
});

describe("attendance folding", () => {
  test("last_event and alert; focus_loss cleared by a later focus_regained", async () => {
    const assessment = await seedAssessment();
    const sitting = await createSitting(assessment.id);
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id, { sessionId: sitting.id });

    principal = studentPrincipal(STUDENT.email);
    expect((await postEvent(attempt.id, { kind: "lockdown_begin" })).status).toBe(201);
    expect((await postEvent(attempt.id, { kind: "focus_loss" })).status).toBe(201);

    let ada = (await attendance(sitting.id)).rows.find((r) => r.ps_id === STUDENT.ps_id)!;
    expect(ada.last_event?.kind).toBe("focus_loss");
    expect(ada.alert?.kind).toBe("focus_loss");

    principal = studentPrincipal(STUDENT.email);
    expect((await postEvent(attempt.id, { kind: "focus_regained" })).status).toBe(201);

    ada = (await attendance(sitting.id)).rows.find((r) => r.ps_id === STUDENT.ps_id)!;
    expect(ada.last_event?.kind).toBe("focus_regained");
    expect(ada.alert).toBeNull();
  });

  test("sticky alerts survive a later focus_regained; events never move last_activity_at", async () => {
    const assessment = await seedAssessment();
    const sitting = await createSitting(assessment.id);
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id, { sessionId: sitting.id });

    principal = studentPrincipal(STUDENT.email);
    expect((await postEvent(attempt.id, { kind: "emergency_exit" })).status).toBe(201);
    expect((await postEvent(attempt.id, { kind: "focus_regained" })).status).toBe(201);

    const ada = (await attendance(sitting.id)).rows.find((r) => r.ps_id === STUDENT.ps_id)!;
    expect(ada.alert?.kind).toBe("emergency_exit");
    expect(ada.last_event?.kind).toBe("focus_regained");
    // Idle detection stays about test progress: no responses were saved, so
    // last_activity_at is the attempt's start, not either event's time.
    expect(new Date(ada.last_activity_at!).getTime()).toBeLessThan(
      new Date(ada.last_event!.at).getTime(),
    );
  });

  test("a student with no events has null last_event and alert", async () => {
    const assessment = await seedAssessment();
    const sitting = await createSitting(assessment.id);
    await seedAttempt(assessment.id, STUDENT.ps_id, { sessionId: sitting.id });

    const ada = (await attendance(sitting.id)).rows.find((r) => r.ps_id === STUDENT.ps_id)!;
    expect(ada.last_event).toBeNull();
    expect(ada.alert).toBeNull();
  });
});

// Batch 3 slice 2 (D-4): an error the client hit DURING an attempt rides the
// existing, retrying events pipe so the teacher sees it live. The
// out-of-attempt errors go to /api/client-errors instead.
describe("the client_error kind", () => {
  test("is accepted and reaches the teacher as a Needs-attention alert", async () => {
    const assessment = await seedAssessment();
    const sitting = await createSitting(assessment.id);
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id, { sessionId: sitting.id });

    principal = studentPrincipal(STUDENT.email);
    const res = await postEvent(attempt.id, {
      kind: "client_error",
      detail: { kind: "drawing_upload_failed", message: "DRAWING UPLOAD FAILED: 500" },
    });
    expect(res.status).toBe(201);

    const stored = await getDb()
      .select()
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, attempt.id));
    expect(stored).toHaveLength(1);
    expect(stored[0]!.detail).toEqual({
      kind: "drawing_upload_failed",
      message: "DRAWING UPLOAD FAILED: 500",
    });

    const ada = (await attendance(sitting.id)).rows.find((r) => r.ps_id === STUDENT.ps_id)!;
    expect(ada.alert?.kind).toBe("client_error");
    expect(ada.last_event?.kind).toBe("client_error");
  });

  test("detail is reduced to { kind, message }, truncated, with nothing else kept", async () => {
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);

    principal = studentPrincipal(STUDENT.email);
    expect(
      (
        await postEvent(attempt.id, {
          kind: "client_error",
          detail: {
            kind: "spool_failed",
            message: "m".repeat(9000),
            // The monitor renders detail: a client must not be able to put an
            // answer or a stem in front of a teacher through this door.
            response_text: "the student's essay",
          },
        })
      ).status,
    ).toBe(201);

    const stored = await getDb()
      .select()
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, attempt.id));
    const detail = stored[0]!.detail as { kind: string; message: string };
    expect(Object.keys(detail).sort()).toEqual(["kind", "message"]);
    expect(detail.kind).toBe("spool_failed");
    expect(detail.message).toHaveLength(2000);
  });

  test("a sticky alert: it survives a later focus_regained", async () => {
    const assessment = await seedAssessment();
    const sitting = await createSitting(assessment.id);
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id, { sessionId: sitting.id });

    principal = studentPrincipal(STUDENT.email);
    expect(
      (await postEvent(attempt.id, { kind: "client_error", detail: { kind: "x", message: "y" } }))
        .status,
    ).toBe(201);
    expect((await postEvent(attempt.id, { kind: "focus_regained" })).status).toBe(201);

    const ada = (await attendance(sitting.id)).rows.find((r) => r.ps_id === STUDENT.ps_id)!;
    expect(ada.alert?.kind).toBe("client_error");
  });
});

// Speech-to-text failure visibility (docs/speech-tools-design.md §Progress,
// 2026-10-01): the client's pre-flight outcome, posted once per join for a
// granted student; the Monitor shows a note when the newest one is not ready.
describe("the speech_preflight kind", () => {
  test("is accepted; detail keeps { outcome, step } from the closed lists only", async () => {
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);

    principal = studentPrincipal(STUDENT.email);
    const res = await postEvent(attempt.id, {
      kind: "speech_preflight",
      detail: { outcome: "denied", step: "microphone", transcript: "never kept" },
    });
    expect(res.status).toBe(201);
    expect(
      (
        await postEvent(attempt.id, {
          kind: "speech_preflight",
          detail: { outcome: "made_up", step: "elsewhere" },
        })
      ).status,
    ).toBe(201);
    expect(
      (await postEvent(attempt.id, { kind: "speech_preflight", detail: { outcome: "ready", step: "assets" } }))
        .status,
    ).toBe(201);

    const stored = await getDb()
      .select()
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, attempt.id))
      .orderBy(attempt_events.at, attempt_events.id);
    expect(stored.map((r) => r.detail)).toEqual([
      { outcome: "denied", step: "microphone" },
      { outcome: "unavailable" },
      { outcome: "ready" },
    ]);
  });

  test("the Monitor flags the row by the NEWEST pre-flight, and it is not an alert", async () => {
    const assessment = await seedAssessment();
    const sitting = await createSitting(assessment.id);
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id, { sessionId: sitting.id });

    const row = async () =>
      (await attendance(sitting.id)).rows.find((r) => r.ps_id === STUDENT.ps_id)!;
    expect((await row()).speech_to_text_unavailable).toBe(false);

    principal = studentPrincipal(STUDENT.email);
    expect(
      (await postEvent(attempt.id, { kind: "speech_preflight", detail: { outcome: "timed_out" } }))
        .status,
    ).toBe(201);
    expect((await postEvent(attempt.id, { kind: "lockdown_begin" })).status).toBe(201);
    let ada = await row();
    expect(ada.speech_to_text_unavailable).toBe(true);
    expect(ada.alert).toBeNull();

    // A rejoin's pre-flight that came back ready clears it.
    principal = studentPrincipal(STUDENT.email);
    expect(
      (await postEvent(attempt.id, { kind: "speech_preflight", detail: { outcome: "ready" } }))
        .status,
    ).toBe(201);
    ada = await row();
    expect(ada.speech_to_text_unavailable).toBe(false);
  });
});

describe("focus_regained detail (2026-12-15)", () => {
  /** A name-shaped value a client might send where a code belongs. */
  const PROBE = "PROBE-SENTINEL";
  test("keeps a checked time away and cause, drops everything else", async () => {
    const assessment = await seedAssessment();
    const sitting = await createSitting(assessment.id);
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id, { sessionId: sitting.id });
    const stored = async (detail: Record<string, unknown>) => {
      principal = studentPrincipal(STUDENT.email);
      expect((await postEvent(attempt.id, { kind: "focus_regained", detail })).status).toBe(201);
      const [row] = await getDb()
        .select({ detail: attempt_events.detail })
        .from(attempt_events)
        .where(eq(attempt_events.attempt_id, attempt.id))
        .orderBy(desc(attempt_events.at))
        .limit(1);
      return row!.detail;
    };
    expect(await stored({ away_seconds: "58", cause: "sleep", note: "typed text" })).toEqual({
      away_seconds: 58,
      cause: "sleep",
    });
    expect(await stored({ away_seconds: PROBE, cause: PROBE })).toBeNull();
    expect(await stored({ away_seconds: "999999999" })).toBeNull();
    expect(await stored({ cause: "lock" })).toEqual({ cause: "lock" });
    // The bounds: 0 and 86400 are kept; one past, a negative and a fraction are not.
    expect(await stored({ away_seconds: "0" })).toEqual({ away_seconds: 0 });
    expect(await stored({ away_seconds: 86400 })).toEqual({ away_seconds: 86400 });
    expect(await stored({ away_seconds: 86401 })).toBeNull();
    expect(await stored({ away_seconds: -1 })).toBeNull();
    expect(await stored({ away_seconds: 1.5 })).toBeNull();
    expect(await stored({ away_seconds: "1.5" })).toBeNull();
  });
});

describe("the Monitor's departure count (2026-12-15)", () => {
  test("counts departures after the session began, and keeps them after the student returns", async () => {
    const assessment = await seedAssessment();
    const sitting = await createSitting(assessment.id);
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id, { sessionId: sitting.id });
    const row = async () =>
      (await attendance(sitting.id)).rows.find((r) => r.ps_id === STUDENT.ps_id)!;
    expect((await row()).departures).toBe(0);

    for (const kind of [
      "focus_loss", // the join's flicker, before the session began: not counted
      "focus_regained",
      "lockdown_begin",
      "focus_loss",
      "focus_regained",
      "focus_loss",
      "focus_regained",
    ] as const) {
      principal = studentPrincipal(STUDENT.email);
      expect((await postEvent(attempt.id, { kind })).status).toBe(201);
    }
    const ada = await row();
    expect(ada.departures).toBe(2);
    expect(ada.alert).toBeNull();
  });

  // Hand-check row 1024 (2026-12-15): an attempt resumed in a later sitting
  // read 9 at its join. A hand-written approximation of that attempt's event
  // kinds: six departures inside a running session, three losses that are not.
  // Events 2 s apart, except where a number gives the seconds to wait first.
  const kinds = (...list: (string | number)[]) => {
    const out: Parameters<typeof departureCount>[0] = [];
    let t = 0;
    for (const x of list) {
      if (typeof x === "number") t += x * 1000;
      else out.push({ kind: x as Parameters<typeof departureCount>[0][number]["kind"], at: new Date((t += 2000)) });
    }
    return out;
  };

  test("counts only losses while a secure session is running, across sittings", () => {
    const events = kinds(
      "lockdown_begin", // sitting 1
      "focus_loss", "focus_regained", // departure 1 (a black screen)
      600, "lockdown_begin", // the client re-began after a forced restart, 10 min on
      "focus_loss", "focus_regained", // departure 2
      "emergency_exit", "lockdown_end",
      "focus_loss", // rejoin flicker, before its own lockdown_begin
      "lockdown_begin", "focus_regained",
      "focus_loss", "focus_regained", // departures 3-6
      "focus_loss", "focus_regained",
      "focus_loss", "focus_regained",
      "focus_loss", "focus_regained",
      "quit",
      "focus_loss", // quitting the app, just after the quit
      "focus_loss", // sitting 2's join flicker
      "lockdown_begin",
    );
    expect(departureCount(events)).toBe(6);
  });

  test("a session ended by the system or by staff stops the count; no session, no count", () => {
    expect(departureCount(kinds("lockdown_begin", "lockdown_interrupted", "focus_loss"))).toBe(0);
    expect(departureCount(kinds("lockdown_begin", "teacher_hand_in", "focus_loss"))).toBe(0);
    expect(departureCount(kinds("lockdown_begin", "sitting_closed", "focus_loss"))).toBe(0);
    expect(departureCount(kinds("focus_loss", "focus_regained", "focus_loss"))).toBe(0);
  });

  test("a begin with no end, then the next join's flicker: the flicker is not counted", () => {
    // A crash or forced restart posts no end; the next join flickers before
    // its own lockdown_begin, with or without the return in between.
    expect(departureCount(kinds("lockdown_begin", "focus_loss", "lockdown_begin", "focus_regained"))).toBe(0);
    expect(departureCount(kinds("lockdown_begin", "focus_loss", "focus_regained", "lockdown_begin"))).toBe(0);
    // A real departure before it still counts, and so does one followed by
    // a restart minutes later.
    expect(
      departureCount(kinds("lockdown_begin", "focus_loss", "focus_regained", "focus_loss", "lockdown_begin")),
    ).toBe(1);
    expect(departureCount(kinds("lockdown_begin", "focus_loss", "focus_regained", 300, "lockdown_begin"))).toBe(1);
    // A departure, then a quit and a quick restart: the end stops the
    // lookahead, so the departure counts.
    expect(departureCount(kinds("lockdown_begin", "focus_loss", "focus_regained", "quit", 15, "lockdown_begin"))).toBe(1);
  });
});

// R1 (docs/reporting-design.md): the teacher's read side — the rows behind
// the integrity timeline on the per-student results page. D-R5: owner-only.
describe("GET /api/attempts/:attemptId/events", () => {
  test("the owner gets every event, oldest first, with no-store", async () => {
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);
    // Explicit `at` values, inserted out of order: the route must sort, not
    // rely on the order rows happen to come back in.
    await getDb()
      .insert(attempt_events)
      .values([
        { attempt_id: attempt.id, kind: "focus_loss", at: new Date("2026-09-07T21:14:00Z") },
        { attempt_id: attempt.id, kind: "lockdown_begin", at: new Date("2026-09-07T21:00:00Z") },
        {
          attempt_id: attempt.id,
          kind: "client_error",
          at: new Date("2026-09-07T21:20:00Z"),
          detail: { kind: "spool_failed", message: "nope" },
        },
      ]);

    principal = staffPrincipal(TEACHER, TEACHER_EMAIL);
    const res = await getEvents(attempt.id);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = (await res.json()) as {
      events: { at: string; kind: string; detail: Record<string, unknown> | null }[];
    };
    expect(body.events.map((e) => e.kind)).toEqual([
      "lockdown_begin",
      "focus_loss",
      "client_error",
    ]);
    expect(body.events[2]!.detail).toEqual({ kind: "spool_failed", message: "nope" });
    expect(body.events[0]!.detail).toBeNull();
  });

  test("another teacher's attempt answers 404, not 403 — no existence oracle", async () => {
    const assessment = await seedAssessment("someone-else");
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id, { owner: "someone-else" });

    principal = staffPrincipal(TEACHER, TEACHER_EMAIL);
    const res = await getEvents(attempt.id);
    expect(res.status).toBe(404);
  });

  test("an attempt that does not exist answers 404 the same way", async () => {
    principal = staffPrincipal(TEACHER, TEACHER_EMAIL);
    const res = await getEvents("00000000-0000-4000-8000-000000000000");
    expect(res.status).toBe(404);
  });

  test("a student session is refused (403, like every other teacher route)", async () => {
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);

    principal = studentPrincipal(STUDENT.email);
    const res = await getEvents(attempt.id);
    expect(res.status).toBe(403);
  });

  test("no session at all is 401", async () => {
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);

    principal = null;
    const res = await getEvents(attempt.id);
    expect(res.status).toBe(401);
  });
});

// ── SEC-09 (security audit 2026-10-24): ceilings on what one session stores ──

describe("event ceilings (SEC-09)", () => {
  test("an oversized detail bag is replaced, not stored", async () => {
    const { MAX_EVENT_DETAIL_BYTES } = await import("../app/api/attempts/[attemptId]/events/route");
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);
    principal = studentPrincipal(STUDENT.email);

    const res = await postEvent(attempt.id, {
      kind: "focus_loss",
      // Over the 4 KiB detail cap, under the route's 16 KiB body ceiling
      // (JSON_BODY_LIMITS.small) — a bigger body is refused 413 before this.
      detail: { pad: "p".repeat(MAX_EVENT_DETAIL_BYTES * 2) },
    });
    expect(res.status).toBe(201);
    const [stored] = await getDb()
      .select()
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, attempt.id));
    expect(stored!.detail).toEqual({ dropped: "detail_too_large" });

    // A reasonable bag is kept as before.
    expect((await postEvent(attempt.id, { kind: "focus_loss", detail: { app: "Finder" } })).status).toBe(201);
  });

  test("a submitted attempt accepts teardown events, then closes after the grace", async () => {
    const { EVENT_GRACE_SECONDS } = await import("../app/api/attempts/[attemptId]/events/route");
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id, { status: "submitted" });
    principal = studentPrincipal(STUDENT.email);
    expect((await postEvent(attempt.id, { kind: "lockdown_end" })).status).toBe(201);

    await getDb()
      .update(attempts)
      .set({ submitted_at: new Date(Date.now() - (EVENT_GRACE_SECONDS + 60) * 1000) })
      .where(eq(attempts.id, attempt.id));
    const late = await postEvent(attempt.id, { kind: "focus_loss" });
    expect(late.status).toBe(409);
    expect((await late.json()).error).toBe("attempt_closed");
  });

  test("an attempt whose sitting ended past the grace answers 409 sitting_closed", async () => {
    const { EVENT_GRACE_SECONDS } = await import("../app/api/attempts/[attemptId]/events/route");
    const assessment = await seedAssessment();
    const sitting = await createSitting(assessment.id);
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id, { sessionId: sitting.id });
    const ago = new Date(Date.now() - (EVENT_GRACE_SECONDS + 60) * 1000);
    await getDb()
      .update(test_sessions)
      .set({ status: "closed", expires_at: ago, updated_at: ago })
      .where(eq(test_sessions.id, sitting.id));

    principal = studentPrincipal(STUDENT.email);
    const res = await postEvent(attempt.id, { kind: "focus_loss" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("sitting_closed");
  });

  test("a body past the events route's 16 KiB ceiling is 413 body_too_large and stores nothing", async () => {
    const { JSON_BODY_LIMITS } = await import("../lib/api/jsonBody");
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);
    principal = studentPrincipal(STUDENT.email);
    const res = await postEvent(attempt.id, {
      kind: "focus_loss",
      detail: { pad: "x".repeat(JSON_BODY_LIMITS.small) },
    });
    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe("body_too_large");
    const [tally] = await getDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, attempt.id));
    expect(tally?.n).toBe(0);
  });

  test("the per-attempt row ceiling answers 429 and stores nothing more", async () => {
    const { MAX_EVENTS_PER_ATTEMPT } = await import("../app/api/attempts/[attemptId]/events/route");
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);
    await getDb()
      .insert(attempt_events)
      .values(
        Array.from({ length: MAX_EVENTS_PER_ATTEMPT }, () => ({
          attempt_id: attempt.id,
          kind: "focus_loss",
        })),
      );
    principal = studentPrincipal(STUDENT.email);
    const res = await postEvent(attempt.id, { kind: "focus_regained" });
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe("too_many_events");
    const [tally] = await getDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, attempt.id));
    expect(tally?.n).toBe(MAX_EVENTS_PER_ATTEMPT);
  });

  test("past the ceiling an end-of-test kind still lands, up to its own bound; focus_loss does not (PR #96 review)", async () => {
    const { MAX_EVENTS_PER_ATTEMPT, MAX_END_EVENTS_PER_KIND } = await import(
      "../app/api/attempts/[attemptId]/events/route"
    );
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);
    await getDb()
      .insert(attempt_events)
      .values(
        Array.from({ length: MAX_EVENTS_PER_ATTEMPT }, () => ({
          attempt_id: attempt.id,
          kind: "focus_loss",
        })),
      );
    principal = studentPrincipal(STUDENT.email);

    expect((await postEvent(attempt.id, { kind: "focus_loss" })).status).toBe(429);
    for (let i = 0; i < MAX_END_EVENTS_PER_KIND; i++) {
      expect((await postEvent(attempt.id, { kind: "sitting_closed", detail: { via: "peek" } })).status).toBe(201);
    }
    const over = await postEvent(attempt.id, { kind: "sitting_closed", detail: { via: "peek" } });
    expect(over.status).toBe(429);
    expect((await over.json()).error).toBe("too_many_events");
    // Each end-of-test kind has its own bound.
    expect((await postEvent(attempt.id, { kind: "lockdown_end" })).status).toBe(201);

    const [tally] = await getDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, attempt.id));
    expect(tally?.n).toBe(MAX_EVENTS_PER_ATTEMPT + MAX_END_EVENTS_PER_KIND + 1);
  });
});

describe("security scan 2026-12-01", () => {
  test("F10: a concurrent burst cannot write past the per-attempt ceiling", async () => {
    const { MAX_EVENTS_PER_ATTEMPT } = await import("../app/api/attempts/[attemptId]/events/route");
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);
    const room = 5;
    await getDb()
      .insert(attempt_events)
      .values(
        Array.from({ length: MAX_EVENTS_PER_ATTEMPT - room }, () => ({
          attempt_id: attempt.id,
          kind: "focus_loss",
        })),
      );
    principal = studentPrincipal(STUDENT.email);

    // Before the fix every request counted before any had inserted, so all
    // forty landed. Under the per-attempt lock exactly `room` do.
    const statuses = await Promise.all(
      Array.from({ length: 40 }, () =>
        postEvent(attempt.id, { kind: "focus_regained" }).then((r) => r.status),
      ),
    );
    expect(statuses.filter((s) => s === 201).length).toBe(room);
    expect(statuses.filter((s) => s === 429).length).toBe(40 - room);
    const [tally] = await getDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, attempt.id));
    expect(tally?.n).toBe(MAX_EVENTS_PER_ATTEMPT);
  });

  test("F29: a NUL in detail is dropped, not a 500", async () => {
    const assessment = await seedAssessment();
    const attempt = await seedAttempt(assessment.id, STUDENT.ps_id);
    principal = studentPrincipal(STUDENT.email);

    const res = await postEvent(attempt.id, {
      kind: "focus_loss",
      detail: { reason: "a\u0000b", ["k\u0000"]: 1 },
    });
    expect(res.status).toBe(201);
    const nested = await postEvent(attempt.id, {
      kind: "focus_loss",
      detail: { list: [{ deep: "x\u0000" }] },
    });
    expect(nested.status).toBe(201);
    const err = await postEvent(attempt.id, {
      kind: "client_error",
      detail: { kind: "bad\u0000kind", message: "boom\u0000!" },
    });
    expect(err.status).toBe(201);

    const rows = await getDb()
      .select({ kind: attempt_events.kind, detail: attempt_events.detail })
      .from(attempt_events)
      .where(eq(attempt_events.attempt_id, attempt.id));
    const details = rows.map((r) => r.detail);
    expect(details).toContainEqual({ dropped: "detail_invalid" });
    expect(details.filter((d) => JSON.stringify(d) === '{"dropped":"detail_invalid"}').length).toBe(2);
    expect(details).toContainEqual({ kind: "badkind", message: "boom!" });
  });
});
