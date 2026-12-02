// Time limit (docs/time-limit-and-unfinished-attempts-design.md, D-4): the
// server refuses answers and student submits once the attempt's deadline plus
// its 30-second grace has passed, so the limit holds without trusting the
// client's clock. Assessments with no limit must be entirely untouched — half
// this file exists to prove that.
//
// Same harness as attempt-ingest-api.test.ts (a real student principal against
// the test DB); the routes are driven in process.
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "../db/client";
import {
  assessments,
  attempts,
  items,
  response_uploads,
  responses,
  students,
} from "../db/schema";
import { SESSION_COOKIE_NAME } from "../lib/auth/session";
import * as headersMod from "next/headers";
import * as sessionMod from "../lib/auth/session";
import {
  DEADLINE_GRACE_SECONDS,
  deadlineFor,
  isPastDeadline,
} from "../lib/api/attemptDeadline";
import { STUDENT, clearRoster, seedRoster, studentPrincipal } from "./helpers/roster";

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(`deadline tests require the test DB DATABASE_URL; got: ${url}`);
  }
};

const OWNER = "deadline-teacher";
type Principal = { sub: string; role: string; email?: string } | null;
let principal: Principal = studentPrincipal();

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

let originalSecret: string | undefined;
let originalStorageRoot: string | undefined;

beforeAll(async () => {
  expectTestDb();
  await seedRoster();
  originalSecret = process.env.DESIGN_TOOL_SESSION_SECRET;
  process.env.DESIGN_TOOL_SESSION_SECRET ||= "deadline-test-secret-do-not-use";
  originalStorageRoot = process.env.STORAGE_LOCAL_ROOT;
  process.env.STORAGE_LOCAL_ROOT = "./storage-test";
});

afterEach(async () => {
  principal = studentPrincipal();
  const db = getDb();
  await db.execute(sql`truncate table assessments restart identity cascade`);
  await db.execute(sql`truncate table students restart identity cascade`);
});

afterAll(async () => {
  await clearRoster();
  await closeDb();
  if (originalSecret === undefined) delete process.env.DESIGN_TOOL_SESSION_SECRET;
  else process.env.DESIGN_TOOL_SESSION_SECRET = originalSecret;
  if (originalStorageRoot === undefined) delete process.env.STORAGE_LOCAL_ROOT;
  else process.env.STORAGE_LOCAL_ROOT = originalStorageRoot;
});

/**
 * @param elapsedSeconds how long ago the attempt started. With a 600-second
 *   limit: 60 is comfortably inside, 610 is inside the 30-second grace, 700
 *   is past it.
 */
async function scenario(opts: {
  timeLimitSeconds: number | null;
  elapsedSeconds: number;
}) {
  const db = getDb();
  const [assessment] = await db
    .insert(assessments)
    .values({
      owner_sub: OWNER,
      name: "Timed",
      time_limit_seconds: opts.timeLimitSeconds,
      time_limit_mode: "wall",
    })
    .returning();
  const [mc] = await db
    .insert(items)
    .values({
      assessment_id: assessment!.id,
      position: 0,
      type: "multiple_choice_single",
      stem: "Pick one",
      choices: [
        { id: "c1", text: "one" },
        { id: "c2", text: "two" },
      ],
      correct_choice_ids: ["c1"],
    })
    .returning();
  const [drawing] = await db
    .insert(items)
    .values({
      assessment_id: assessment!.id,
      position: 1,
      type: "drawing_upload",
      stem: "Sketch it",
    })
    .returning();
  const [student] = await db
    .insert(students)
    .values({
      owner_sub: OWNER,
      ssid: STUDENT.ssid,
      roster_ps_id: STUDENT.ps_id,
      name: STUDENT.name,
    })
    .returning();
  const [attempt] = await db
    .insert(attempts)
    .values({
      assessment_id: assessment!.id,
      student_id: student!.id,
      status: "in_progress",
      started_at: new Date(Date.now() - opts.elapsedSeconds * 1000),
    })
    .returning();
  return { assessment: assessment!, mc: mc!, drawing: drawing!, attempt: attempt! };
}

async function put(attemptId: string, itemId: string, response: unknown) {
  const { PUT } = await import("../app/api/attempts/[attemptId]/responses/[itemId]/route");
  return PUT(
    new Request("http://localhost/x", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ response }),
    }),
    { params: Promise.resolve({ attemptId, itemId }) },
  );
}

async function del(attemptId: string, itemId: string) {
  const { DELETE } = await import("../app/api/attempts/[attemptId]/responses/[itemId]/route");
  return DELETE(new Request("http://localhost/x", { method: "DELETE" }), {
    params: Promise.resolve({ attemptId, itemId }),
  });
}

async function submit(attemptId: string) {
  const { POST } = await import("../app/api/attempts/[attemptId]/submit/route");
  return POST(new Request("http://localhost/x", { method: "POST" }), {
    params: Promise.resolve({ attemptId }),
  });
}

/** The local-fs slot completion (the drawing path this app serves itself). */
async function uploadBytes(attemptId: string, itemId: string, uploadId: string) {
  const { PUT } = await import(
    "../app/api/attempts/[attemptId]/responses/[itemId]/upload/route"
  );
  return PUT(
    new Request(`http://localhost/x?upload_id=${uploadId}`, {
      method: "PUT",
      body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
    }),
    { params: Promise.resolve({ attemptId, itemId }) },
  );
}

async function registerSlot(attemptId: string, itemId: string) {
  const [upload] = await getDb()
    .insert(response_uploads)
    .values({
      attempt_id: attemptId,
      item_id: itemId,
      storage_provider: "local-fs",
      storage_key: `responses/${attemptId}/${itemId}/${crypto.randomUUID()}`,
      content_type: "image/png",
      status: "pending",
    })
    .returning();
  return upload!;
}

const PICK = { type: "multiple_choice_single", choice_id: "c1" };
// These tests pin the WALL-clock rule; the working-time clock has its own file
// (test/working-time-clock.test.ts).
const NO_CLOCK = { working_seconds: 0, last_tick_at: null, extension_seconds: 0 };

describe("deadlineFor / isPastDeadline", () => {
  const started = new Date("2026-09-11T17:00:00.000Z");

  test("no limit means no deadline, and nothing is ever past it", () => {
    expect(deadlineFor({ started_at: started, deadline_override_at: null, time_limit_removed: false, ...NO_CLOCK }, { time_limit_seconds: null, time_limit_mode: "wall" })).toBeNull();
    expect(isPastDeadline(new Date("2099-01-01T00:00:00Z"), null)).toBe(false);
  });

  test("a zero or negative limit is treated as no limit, not as already over", () => {
    expect(deadlineFor({ started_at: started, deadline_override_at: null, time_limit_removed: false, ...NO_CLOCK }, { time_limit_seconds: 0, time_limit_mode: "wall" })).toBeNull();
    expect(deadlineFor({ started_at: started, deadline_override_at: null, time_limit_removed: false, ...NO_CLOCK }, { time_limit_seconds: -5, time_limit_mode: "wall" })).toBeNull();
  });

  test("the deadline is started_at + the limit", () => {
    const deadline = deadlineFor({ started_at: started, deadline_override_at: null, time_limit_removed: false, ...NO_CLOCK }, { time_limit_seconds: 1800, time_limit_mode: "wall" });
    expect(deadline!.toISOString()).toBe("2026-09-11T17:30:00.000Z");
  });

  test("the grace covers an autosave in flight at the buzzer", () => {
    const deadline = new Date("2026-09-11T17:30:00.000Z");
    const at = (s: number) => new Date(deadline.getTime() + s * 1000);
    expect(isPastDeadline(at(-1), deadline)).toBe(false);
    expect(isPastDeadline(at(0), deadline)).toBe(false);
    expect(isPastDeadline(at(DEADLINE_GRACE_SECONDS), deadline)).toBe(false);
    expect(isPastDeadline(at(DEADLINE_GRACE_SECONDS + 1), deadline)).toBe(true);
  });
});

// The teacher's extension. The override is an ABSOLUTE instant and REPLACES
// the computed deadline, which is what makes the three cases below different
// from "add N seconds to the limit".
describe("deadlineFor — the teacher's deadline_override_at", () => {
  const started = new Date("2026-09-11T17:00:00.000Z");
  const override = new Date("2026-09-11T18:15:00.000Z");

  test("null override leaves the old behaviour untouched", () => {
    expect(
      deadlineFor(
        { started_at: started, deadline_override_at: null, time_limit_removed: false, ...NO_CLOCK },
        { time_limit_seconds: 1800, time_limit_mode: "wall" },
      )!.toISOString(),
    ).toBe("2026-09-11T17:30:00.000Z");
  });

  test("the override wins over the assessment's limit", () => {
    expect(
      deadlineFor(
        { started_at: started, deadline_override_at: override, time_limit_removed: false, ...NO_CLOCK },
        { time_limit_seconds: 1800, time_limit_mode: "wall" },
      )!.toISOString(),
    ).toBe(override.toISOString());
  });

  test("an override on an UNLIMITED assessment imposes a deadline", () => {
    // Documented behaviour, not an accident: "you have until 6:15" to one
    // student means exactly this, and it is the only shape that works when
    // there is no limit to do arithmetic on.
    expect(
      deadlineFor(
        { started_at: started, deadline_override_at: override, time_limit_removed: false, ...NO_CLOCK },
        { time_limit_seconds: null, time_limit_mode: "wall" },
      )!.toISOString(),
    ).toBe(override.toISOString());
    expect(
      deadlineFor(
        { started_at: started, deadline_override_at: override, time_limit_removed: false, ...NO_CLOCK },
        { time_limit_seconds: 0, time_limit_mode: "wall" },
      )!.toISOString(),
    ).toBe(override.toISOString());
  });

  test("an override EARLIER than the computed deadline also wins", () => {
    // It replaces, it does not take the later of the two. Nothing should reach
    // this through the extend route (which refuses a past instant), but the
    // helper's rule has to be one rule, not "whichever is kinder".
    const earlier = new Date("2026-09-11T17:10:00.000Z");
    expect(
      deadlineFor(
        { started_at: started, deadline_override_at: earlier, time_limit_removed: false, ...NO_CLOCK },
        { time_limit_seconds: 1800, time_limit_mode: "wall" },
      )!.toISOString(),
    ).toBe(earlier.toISOString());
  });

  test("an extended attempt is no longer past its original deadline", () => {
    const now = new Date("2026-09-11T17:45:00.000Z"); // 15 min past 17:30
    const attempt = { started_at: started, deadline_override_at: null, time_limit_removed: false, ...NO_CLOCK };
    expect(isPastDeadline(now, deadlineFor(attempt, { time_limit_seconds: 1800, time_limit_mode: "wall" }))).toBe(true);
    expect(
      isPastDeadline(
        now,
        deadlineFor({ ...attempt, deadline_override_at: override, time_limit_removed: false, ...NO_CLOCK }, { time_limit_seconds: 1800, time_limit_mode: "wall" }),
      ),
    ).toBe(false);
  });
});

// Remove time limit (2026-09-24): the teacher's "No time limit" beats both
// the assessment's limit and an override.
describe("deadlineFor — time_limit_removed", () => {
  const started = new Date("2026-09-11T17:00:00.000Z");
  const override = new Date("2026-09-11T18:15:00.000Z");

  test("a removed limit is no deadline, whatever the assessment says", () => {
    expect(
      deadlineFor(
        { started_at: started, deadline_override_at: null, time_limit_removed: true, ...NO_CLOCK },
        { time_limit_seconds: 1800, time_limit_mode: "wall" },
      ),
    ).toBeNull();
  });

  test("a removed limit beats an override too", () => {
    expect(
      deadlineFor(
        { started_at: started, deadline_override_at: override, time_limit_removed: true, ...NO_CLOCK },
        { time_limit_seconds: 1800, time_limit_mode: "wall" },
      ),
    ).toBeNull();
  });
});

describe("409 time_expired on the student plane", () => {
  test("a response saves comfortably inside the limit", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 60 });
    expect((await put(s.attempt.id, s.mc.id, PICK)).status).toBe(200);
  });

  test("a response saves inside the grace", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 610 });
    expect((await put(s.attempt.id, s.mc.id, PICK)).status).toBe(200);
  });

  test("a response after the grace is refused, and nothing is written", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 700 });
    const res = await put(s.attempt.id, s.mc.id, PICK);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ ok: false, error: "time_expired" });
    const rows = await getDb()
      .select()
      .from(responses)
      .where(eq(responses.attempt_id, s.attempt.id));
    expect(rows).toHaveLength(0);
  });

  // The teacher's extension, reaching the guard it exists to move. The route
  // itself is covered in attempt-extend-api.test.ts; what matters here is that
  // the STUDENT PLANE — which knows nothing about extensions — stops refusing,
  // because `deadlineFor` is the single source both halves read.
  test("a write refused as expired is accepted once the teacher extends", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 700 });
    expect((await put(s.attempt.id, s.mc.id, PICK)).status).toBe(409);

    const teacher: Principal = { sub: OWNER, role: "staff" };
    const student = principal;
    principal = teacher;
    const { POST } = await import("../app/api/attempts/[attemptId]/extend/route");
    const extended = await POST(
      new Request("http://localhost/x", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ends_at: new Date(Date.now() + 20 * 60_000).toISOString() }),
      }),
      { params: Promise.resolve({ attemptId: s.attempt.id }) },
    );
    expect(extended.status).toBe(200);
    principal = student;

    expect((await put(s.attempt.id, s.mc.id, PICK)).status).toBe(200);
    const rows = await getDb()
      .select()
      .from(responses)
      .where(eq(responses.attempt_id, s.attempt.id));
    expect(rows).toHaveLength(1);
  });

  // The override REPLACES rather than extends, and that cuts both ways: an
  // override in the past makes an attempt expired even inside a generous limit.
  test("an override in the past expires an attempt that the limit alone would not", async () => {
    const s = await scenario({ timeLimitSeconds: 36_000, elapsedSeconds: 60 });
    expect((await put(s.attempt.id, s.mc.id, PICK)).status).toBe(200);
    await getDb()
      .update(attempts)
      .set({ deadline_override_at: new Date(Date.now() - 10 * 60_000) })
      .where(eq(attempts.id, s.attempt.id));
    const res = await put(s.attempt.id, s.mc.id, PICK);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("time_expired");
  });

  // An unlimited assessment is untouched by everything else in this file —
  // until a teacher gives one student a deadline it never had.
  test("an override imposes a deadline on an assessment with NO limit", async () => {
    const s = await scenario({ timeLimitSeconds: null, elapsedSeconds: 60 });
    expect((await put(s.attempt.id, s.mc.id, PICK)).status).toBe(200);
    await getDb()
      .update(attempts)
      .set({ deadline_override_at: new Date(Date.now() - 10 * 60_000) })
      .where(eq(attempts.id, s.attempt.id));
    expect((await put(s.attempt.id, s.mc.id, PICK)).status).toBe(409);
  });

  test("withdrawing an answer after the grace is refused too", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 60 });
    expect((await put(s.attempt.id, s.mc.id, PICK)).status).toBe(200);
    await getDb()
      .update(attempts)
      .set({ started_at: new Date(Date.now() - 700_000) })
      .where(eq(attempts.id, s.attempt.id));
    expect((await del(s.attempt.id, s.mc.id)).status).toBe(409);
    const rows = await getDb()
      .select()
      .from(responses)
      .where(eq(responses.attempt_id, s.attempt.id));
    expect(rows).toHaveLength(1);
  });

  test("the drawing-slot completion is refused after the grace and accepted before it", async () => {
    const inTime = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 60 });
    const okSlot = await registerSlot(inTime.attempt.id, inTime.drawing.id);
    expect(
      (await uploadBytes(inTime.attempt.id, inTime.drawing.id, okSlot.id)).status,
    ).toBe(200);

    await getDb()
      .update(attempts)
      .set({ started_at: new Date(Date.now() - 700_000) })
      .where(eq(attempts.id, inTime.attempt.id));
    const lateSlot = await registerSlot(inTime.attempt.id, inTime.drawing.id);
    const res = await uploadBytes(inTime.attempt.id, inTime.drawing.id, lateSlot.id);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("time_expired");
    const [row] = await getDb()
      .select()
      .from(response_uploads)
      .where(eq(response_uploads.id, lateSlot.id));
    expect(row!.status).toBe("pending");
  });

  // D-2: handing in after time is the TEACHER's call — the hand-in route is
  // the door that stays open.
  test("the student's own submit is refused after the grace and the attempt stays in progress", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 700 });
    const res = await submit(s.attempt.id);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ ok: false, error: "time_expired" });
    const [row] = await getDb().select().from(attempts).where(eq(attempts.id, s.attempt.id));
    expect(row!.status).toBe("in_progress");
    expect(row!.submitted_at).toBeNull();
  });

  test("the student's own submit inside the grace still works", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 610 });
    expect((await submit(s.attempt.id)).status).toBe(200);
  });
});

describe("an assessment with no time limit is untouched", () => {
  test("responses, withdrawals and submits all work hours in", async () => {
    const s = await scenario({ timeLimitSeconds: null, elapsedSeconds: 60 * 60 * 8 });
    expect((await put(s.attempt.id, s.mc.id, PICK)).status).toBe(200);
    expect((await del(s.attempt.id, s.mc.id)).status).toBe(204);
    const slot = await registerSlot(s.attempt.id, s.drawing.id);
    expect((await uploadBytes(s.attempt.id, s.drawing.id, slot.id)).status).toBe(200);
    expect((await submit(s.attempt.id)).status).toBe(200);
  });
});

async function getDelivery(assessmentId: string, clientVersion: string | null = "1.5.0") {
  const { GET } = await import("../app/api/assessments/[id]/delivery/route");
  const headers: Record<string, string> = clientVersion
    ? { "X-SecureTest-Version": clientVersion }
    : {};
  return GET(new Request("http://localhost/x", { headers }), {
    params: Promise.resolve({ id: assessmentId }),
  });
}

describe("delivery bundle refuses an expired attempt (EX-2)", () => {
  test("past the grace -> 409 time_expired", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 700 });
    const res = await getDelivery(s.assessment.id);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ ok: false, error: "time_expired" });
  });

  // Security scan F3: leaving the header out no longer re-serves a used-up
  // attempt (clients without it are refused before the route, F32).
  test("a request without the version header is refused too", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 700 });
    const res = await getDelivery(s.assessment.id, null);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ ok: false, error: "time_expired" });
  });

  test("inside the grace -> 200", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 610 });
    expect((await getDelivery(s.assessment.id)).status).toBe(200);
  });

  test("future deadline -> 200", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 60 });
    expect((await getDelivery(s.assessment.id)).status).toBe(200);
  });

  test("no time limit -> 200", async () => {
    const s = await scenario({ timeLimitSeconds: null, elapsedSeconds: 60 * 60 * 8 });
    expect((await getDelivery(s.assessment.id)).status).toBe(200);
  });

  test("removed limit with a past override -> 200", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 700 });
    await getDb()
      .update(attempts)
      .set({
        time_limit_removed: true,
        deadline_override_at: new Date(Date.now() - 3600 * 1000),
      })
      .where(eq(attempts.id, s.attempt.id));
    expect((await getDelivery(s.assessment.id)).status).toBe(200);
  });

  // Was "unchanged -> 200" until SEC-01 (security audit 2026-10-24): a
  // submitted attempt is refused on its own account, before the deadline rule
  // is consulted, so the time-expired 409 never applies to it.
  test("a submitted attempt past its deadline is refused as submitted, not as expired", async () => {
    const s = await scenario({ timeLimitSeconds: 600, elapsedSeconds: 700 });
    await getDb()
      .update(attempts)
      .set({ status: "submitted", submitted_at: new Date() })
      .where(eq(attempts.id, s.attempt.id));
    const res = await getDelivery(s.assessment.id);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("attempt_submitted");
  });
});
