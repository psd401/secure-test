// Security scan 2026-12-01, group 2: working time, rejoin and the client
// check on the student plane. One regression per finding (F3, F14, F15, F17,
// F20/F53, F54, F32), driven through the routes as the student against the
// test DB (rejoin-approval.test.ts's harness). F22 is in
// auth-exchange-route.test.ts.
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "../db/client";
import { assessments, attempt_events, attempts, items, students, test_sessions } from "../db/schema";
import { SESSION_COOKIE_NAME } from "../lib/auth/session";
import * as headersMod from "next/headers";
import * as sessionMod from "../lib/auth/session";
import { STUDENT, TEACHER_EMAIL, clearRoster, seedRoster, staffPrincipal, studentPrincipal } from "./helpers/roster";

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(`working-time-lockdown tests require the test DB DATABASE_URL; got: ${url}`);
  }
};

const OWNER = "lockdown-teacher";
type Principal = { sub: string; role: string; email?: string } | null;
let principal: Principal = studentPrincipal();
// The `X-SecureTest-Version` the "client" sends; null = left out.
let clientVersion: string | null = "2.0.4";

mock.module("next/headers", () => ({
  ...headersMod,
  headers: async () => new Headers(clientVersion ? { "x-securetest-version": clientVersion } : {}),
  cookies: async () => ({
    get: (name: string) => (principal && name === SESSION_COOKIE_NAME ? { value: "x" } : undefined),
  }),
}));
mock.module("../lib/auth/session", () => ({
  ...sessionMod,
  readSessionFromCookies: async () => principal,
}));

let originalSecret: string | undefined;
beforeAll(async () => {
  expectTestDb();
  await seedRoster();
  originalSecret = process.env.DESIGN_TOOL_SESSION_SECRET;
  process.env.DESIGN_TOOL_SESSION_SECRET ||= "lockdown-test-secret-do-not-use";
});
afterEach(async () => {
  principal = studentPrincipal();
  clientVersion = "2.0.4";
  await getDb().execute(sql`truncate table assessments restart identity cascade`);
  await getDb().execute(sql`truncate table students restart identity cascade`);
});
afterAll(async () => {
  await clearRoster();
  await closeDb();
  if (originalSecret === undefined) delete process.env.DESIGN_TOOL_SESSION_SECRET;
  else process.env.DESIGN_TOOL_SESSION_SECRET = originalSecret;
});

let codeSeq = 0;
async function sitting(assessmentId: string) {
  const [s] = await getDb()
    .insert(test_sessions)
    .values({
      assessment_id: assessmentId,
      owner_sub: OWNER,
      owner_email: TEACHER_EMAIL,
      code: `LK${(codeSeq++).toString().padStart(4, "0")}`,
      status: "open",
      expires_at: new Date(Date.now() + 60 * 60_000),
    })
    .returning();
  return s!;
}

/** A 60-minute working-time test, 10 minutes used, one multiple-choice item. */
async function scenario(opts: { working_seconds?: number } = {}) {
  const db = getDb();
  const [assessment] = await db
    .insert(assessments)
    .values({
      owner_sub: OWNER,
      owner_email: TEACHER_EMAIL,
      name: "Lockdown",
      status: "published",
      time_limit_seconds: 3600,
      time_limit_mode: "working",
    })
    .returning();
  const [item] = await db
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
  const s = await sitting(assessment!.id);
  const [student] = await db
    .insert(students)
    .values({ owner_sub: OWNER, ssid: STUDENT.ssid, roster_ps_id: STUDENT.ps_id, name: STUDENT.name })
    .returning();
  const [attempt] = await db
    .insert(attempts)
    .values({
      assessment_id: assessment!.id,
      student_id: student!.id,
      test_session_id: s.id,
      status: "in_progress",
      started_at: new Date(Date.now() - 3_600_000),
      working_seconds: opts.working_seconds ?? 600,
    })
    .returning();
  return { assessment: assessment!, item: item!, sitting: s, attempt: attempt! };
}

const row = async (id: string) => (await getDb().select().from(attempts).where(eq(attempts.id, id)))[0]!;
const events = async (id: string) =>
  getDb().select().from(attempt_events).where(eq(attempt_events.attempt_id, id));
const errorOf = async (res: Response) => ((await res.json()) as { error: string }).error;
/** The student left: the last join and tick are 10 minutes old. */
const leave = (id: string) =>
  getDb()
    .update(attempts)
    .set({ last_tick_at: new Date(Date.now() - 10 * 60_000), last_join_at: new Date(Date.now() - 10 * 60_000) })
    .where(eq(attempts.id, id));
const setTick = (id: string, secondsAgo: number) =>
  getDb()
    .update(attempts)
    .set({ last_tick_at: new Date(Date.now() - secondsAgo * 1000) })
    .where(eq(attempts.id, id));

async function getDelivery(assessmentId: string) {
  const { GET } = await import("../app/api/assessments/[id]/delivery/route");
  return GET(
    new Request(`http://localhost/api/assessments/${assessmentId}/delivery`, {
      headers: clientVersion ? { "x-securetest-version": clientVersion } : {},
    }),
    { params: Promise.resolve({ id: assessmentId }) as Promise<{ id: string }> },
  );
}

async function put(attemptId: string, itemId: string) {
  const { PUT } = await import("../app/api/attempts/[attemptId]/responses/[itemId]/route");
  return PUT(
    new Request("http://localhost/x", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ response: { type: "multiple_choice_single", choice_id: "c1" } }),
    }),
    { params: Promise.resolve({ attemptId, itemId }) },
  );
}

async function submit(attemptId: string) {
  const { POST } = await import("../app/api/attempts/[attemptId]/submit/route");
  return POST(new Request("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ attemptId }) });
}

async function pollPeek(attemptId: string) {
  const { GET } = await import("../app/api/attempts/[attemptId]/peek/pending/route");
  return GET(new Request(`http://localhost/api/attempts/${attemptId}/peek/pending`), {
    params: Promise.resolve({ attemptId }),
  });
}

async function mySittings() {
  const { GET } = await import("../app/api/me/sittings/route");
  return GET();
}

async function letBackIn(attemptId: string) {
  const { POST } = await import("../app/api/attempts/[attemptId]/let-back-in/route");
  const saved = principal;
  principal = staffPrincipal(OWNER);
  try {
    return await POST(new Request(`http://localhost/api/attempts/${attemptId}/let-back-in`, { method: "POST" }), {
      params: Promise.resolve({ attemptId }),
    });
  } finally {
    principal = saved;
  }
}

describe("F32: the student plane serves only a 2.0.0+ client", () => {
  test("no version header, or an older client, is refused with client_update_required", async () => {
    const { assessment } = await scenario();
    for (const v of [null, "1.6.2", "unknown"]) {
      clientVersion = v;
      const res = await getDelivery(assessment.id);
      expect(res.status).toBe(409);
      const body = (await res.json()) as { error: string; min_version: string };
      expect(body).toMatchObject({ error: "client_update_required", min_version: "2.0.0" });
      expect((await mySittings()).status).toBe(409);
    }
    clientVersion = "2.0.0";
    expect((await getDelivery(assessment.id)).status).toBe(200);
    expect((await mySittings()).status).toBe(200);
  });

  test("a practice (staff) principal goes through the same check", async () => {
    principal = staffPrincipal(OWNER);
    clientVersion = null;
    expect((await mySittings()).status).toBe(409);
    clientVersion = "2.0.4";
    expect((await mySittings()).status).toBe(200);
  });
});

describe("F3: a used-up working-time attempt is not re-served", () => {
  test("the join is refused time_expired and the clock is not revived", async () => {
    const { assessment, item, attempt } = await scenario({ working_seconds: 3600 });
    await setTick(attempt.id, 600);
    const before = (await row(attempt.id)).last_tick_at!;
    const res = await getDelivery(assessment.id);
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toBe("time_expired");
    expect((await row(attempt.id)).last_tick_at!.getTime()).toBe(before.getTime());
    // And no write window opened behind it.
    const write = await put(attempt.id, item.id);
    expect(write.status).toBe(409);
    expect(await errorOf(write)).toBe("time_expired");
  });
});

describe("F14: rejoin approval cannot be skipped", () => {
  test("a rejoin waits, and nothing a request carries lets it in", async () => {
    const { assessment, attempt } = await scenario();
    expect((await getDelivery(assessment.id)).status).toBe(200);
    await leave(attempt.id);
    expect(await errorOf(await getDelivery(assessment.id))).toBe("rejoin_needs_approval");
    clientVersion = null;
    expect((await getDelivery(assessment.id)).status).toBe(409);
    clientVersion = "2.0.4";
    // The refusals admitted nothing: the stamp is still the old join's.
    expect(Date.now() - (await row(attempt.id)).last_join_at!.getTime()).toBeGreaterThan(5 * 60_000);
    expect(await errorOf(await getDelivery(assessment.id))).toBe("rejoin_needs_approval");
  });
});

describe("F15/F17: no work while a rejoin waits", () => {
  test("writes and submit are refused while waiting; Let back in ends the wait", async () => {
    const { assessment, item, attempt } = await scenario();
    expect((await getDelivery(assessment.id)).status).toBe(200);
    expect((await put(attempt.id, item.id)).status).toBe(200);
    // A second device asks to rejoin after the first join's window.
    await getDb()
      .update(attempts)
      .set({ last_join_at: new Date(Date.now() - 5 * 60_000) })
      .where(eq(attempts.id, attempt.id));
    expect(await errorOf(await getDelivery(assessment.id))).toBe("rejoin_needs_approval");
    expect((await row(attempt.id)).rejoin_requested_at).not.toBeNull();

    // The first device, still on the test, cannot save or hand in.
    const write = await put(attempt.id, item.id);
    expect(write.status).toBe(409);
    expect(await errorOf(write)).toBe("rejoin_needs_approval");
    const handIn = await submit(attempt.id);
    expect(handIn.status).toBe(409);
    expect(await errorOf(handIn)).toBe("rejoin_needs_approval");
    expect((await row(attempt.id)).status).toBe("in_progress");

    // Let back in clears the wait: saving works again and polls count again.
    expect((await letBackIn(attempt.id)).status).toBe(200);
    expect((await row(attempt.id)).rejoin_requested_at).toBeNull();
    expect((await put(attempt.id, item.id)).status).toBe(200);
    const used = (await row(attempt.id)).working_seconds;
    await setTick(attempt.id, 30);
    expect((await pollPeek(attempt.id)).status).toBe(200);
    expect((await row(attempt.id)).working_seconds).toBeGreaterThanOrEqual(used + 30);
  });
});

describe("F20/F53: time counts without the poll", () => {
  test("answer writes count the time since the last tick, however long", async () => {
    const { assessment, item, attempt } = await scenario();
    expect((await getDelivery(assessment.id)).status).toBe(200);
    // Two writes 90 s apart, no poll: the gap is counted.
    await setTick(attempt.id, 90);
    expect((await put(attempt.id, item.id)).status).toBe(200);
    expect((await row(attempt.id)).working_seconds).toBeGreaterThanOrEqual(690);
    // A 30-minute silence before the next write is counted too, and logged.
    await setTick(attempt.id, 1800);
    expect((await put(attempt.id, item.id)).status).toBe(200);
    expect((await row(attempt.id)).working_seconds).toBeGreaterThanOrEqual(2490);
    const gap = (await events(attempt.id)).find((e) => e.kind === "clock_gap");
    expect(gap?.detail).toMatchObject({ counted: true });
  });

  test("a client that never polls runs out of time", async () => {
    const { assessment, item, attempt } = await scenario({ working_seconds: 3000 });
    expect((await getDelivery(assessment.id)).status).toBe(200);
    // 9 minutes later, with 10 left: counted, still in time.
    await setTick(attempt.id, 540);
    expect((await put(attempt.id, item.id)).status).toBe(200);
    // 110 s more (under the 2 min cap, so no gap is logged): used up, and the
    // write is past the deadline + grace (the first gap is past the flush
    // window by then).
    await getDb()
      .update(attempt_events)
      .set({ at: new Date(Date.now() - 120_000) })
      .where(eq(attempt_events.attempt_id, attempt.id));
    await setTick(attempt.id, 110);
    const write = await put(attempt.id, item.id);
    expect(write.status).toBe(409);
    expect(await errorOf(write)).toBe("time_expired");
  });

  // Review of this change: the app queues answers while offline and throws
  // away any the server refuses with time_expired, so the answers sent on
  // reconnect are judged on the time left before the gap. The gap stays
  // charged: the first write after the flush window is refused.
  test("answers queued during an outage that used up the time are kept; later ones are not", async () => {
    const { assessment, item, attempt } = await scenario({ working_seconds: 3000 });
    expect((await getDelivery(assessment.id)).status).toBe(200);
    await setTick(attempt.id, 900);
    expect((await put(attempt.id, item.id)).status).toBe(200);
    expect((await put(attempt.id, item.id)).status).toBe(200);
    expect((await row(attempt.id)).working_seconds).toBeGreaterThanOrEqual(3900);
    // Past the flush window, the full total is judged.
    await getDb()
      .update(attempt_events)
      .set({ at: new Date(Date.now() - 120_000) })
      .where(eq(attempt_events.attempt_id, attempt.id));
    const late = await put(attempt.id, item.id);
    expect(late.status).toBe(409);
    expect(await errorOf(late)).toBe("time_expired");
  });

  test("an outage after the time was already used up gives none back", async () => {
    const { assessment, item, attempt } = await scenario({ working_seconds: 3000 });
    expect((await getDelivery(assessment.id)).status).toBe(200);
    await getDb().update(attempts).set({ working_seconds: 3700 }).where(eq(attempts.id, attempt.id));
    await setTick(attempt.id, 900);
    const write = await put(attempt.id, item.id);
    expect(write.status).toBe(409);
    expect(await errorOf(write)).toBe("time_expired");
  });

  test("a late poll neither counts nor resets the gap, so the next write still counts it", async () => {
    const { assessment, item, attempt } = await scenario();
    expect((await getDelivery(assessment.id)).status).toBe(200);
    await setTick(attempt.id, 600);
    const before = (await row(attempt.id)).last_tick_at!;
    expect((await pollPeek(attempt.id)).status).toBe(200);
    expect((await row(attempt.id)).last_tick_at!.getTime()).toBe(before.getTime());
    expect((await row(attempt.id)).working_seconds).toBe(600);
    expect((await put(attempt.id, item.id)).status).toBe(200);
    expect((await row(attempt.id)).working_seconds).toBeGreaterThanOrEqual(1200);
  });
});

describe("F54: moving to another open sitting is a rejoin", () => {
  test("moved while the first sitting is open: waits; once it is closed: free", async () => {
    const { assessment, sitting: first, attempt } = await scenario();
    expect((await getDelivery(assessment.id)).status).toBe(200);
    await leave(attempt.id);
    const second = await sitting(assessment.id);
    await getDb().update(attempts).set({ test_session_id: second.id }).where(eq(attempts.id, attempt.id));
    expect(await errorOf(await getDelivery(assessment.id))).toBe("rejoin_needs_approval");

    await getDb().update(test_sessions).set({ status: "closed" }).where(eq(test_sessions.id, first.id));
    await getDb().update(attempts).set({ rejoin_requested_at: null }).where(eq(attempts.id, attempt.id));
    expect((await getDelivery(assessment.id)).status).toBe(200);
    expect((await row(attempt.id)).last_join_session_id).toBe(second.id);
  });
});
