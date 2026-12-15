// attempt-events one-off (lib/observability/attemptEvents.ts): which attempts
// a set of ids and sitting codes picks out, the per-attempt summary a teacher's
// "left the test window" question needs, and that nothing identifying — a
// student's name or number, a client-error message — reaches the output.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { closeDb, getDb } from "../db/client";
import {
  assessments,
  attempt_events,
  attempts,
  items,
  response_revisions,
  responses,
  students,
  test_sessions,
} from "../db/schema";
import {
  attemptSummary,
  detailSuffix,
  formatAttemptEvents,
  loadAttemptEvents,
  normalizeSessionCode,
  saveLines,
} from "../lib/observability/attemptEvents";

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(`attempt-events tests require the test DB; got: ${url}`);
  }
};

const OWNER = "attempt-events-owner";
const NAME = "NAME-SENTINEL";
const SSID = "SSID-SENTINEL";
const MESSAGE = "MESSAGE-SENTINEL";

const at = (s: number) => new Date(Date.UTC(2026, 11, 10, 19, 0, s)).toISOString();

describe("normalizeSessionCode", () => {
  test("upper-cases and trims a code; refuses anything else", () => {
    expect(normalizeSessionCode(" byvwg4 ")).toBe("BYVWG4");
    expect(normalizeSessionCode("YNKACH")).toBe("YNKACH");
    expect(normalizeSessionCode("AB-12")).toBeNull();
    expect(normalizeSessionCode("")).toBeNull();
  });
});

describe("attemptSummary", () => {
  test("counts gaps from each loss to the next regain, and says whether lockdown began", () => {
    const s = attemptSummary([
      { at: at(0), kind: "lockdown_begin" },
      { at: at(10), kind: "focus_loss" },
      { at: at(15), kind: "focus_regained" },
      { at: at(20), kind: "focus_loss" },
      { at: at(50), kind: "focus_regained" },
    ]);
    expect(s).toBe(
      "secure session began; 2 focus gaps, total 35 sec, longest 30 sec; " +
        "focus_loss=2 focus_regained=2 lockdown_begin=1",
    );
  });

  test("an attempt with no lockdown_begin says so plainly", () => {
    expect(attemptSummary([{ at: at(0), kind: "focus_loss" }])).toBe(
      "NO lockdown_begin; no closed focus gaps, 1 with no return logged; focus_loss=1",
    );
    expect(attemptSummary([])).toBe("NO lockdown_begin; no closed focus gaps; no events");
  });
});

describe("saveLines", () => {
  const events = [
    { at: at(10), kind: "focus_loss" },
    { at: at(40), kind: "focus_regained" },
  ];
  const save = (s: number, chars: number, final = false) => ({ at: at(s), question: 1, chars, final });

  test("says which saves fall in a departure or after a return, with the change in length", () => {
    expect(saveLines([save(45, 400, true), save(5, 100), save(30, 120)], events)).toEqual([
      `  save ${at(5)}  Q1 100 chars (+100)`,
      `  save ${at(30)}  Q1 120 chars (+20)  ** 20 sec into a departure`,
      `  save ${at(45)}  Q1 400 chars (+280) latest  5 sec after a return`,
    ]);
  });

  test("a departure with no return logged is not treated as lasting until a save", () => {
    const [line] = saveLines([save(50, 10)], [{ at: at(10), kind: "focus_loss" }]);
    expect(line).toContain("40 sec after leaving (no return logged)");
    expect(line).not.toContain("**");
  });

  test("a save long after a return carries no note", () => {
    const [line] = saveLines([save(40 + 121, 10)], events);
    expect(line).toBe(`  save ${at(161)}  Q1 10 chars (+10)`);
  });
});

describe("detailSuffix", () => {
  const suffix = (kind: string, detail: Record<string, unknown>) => detailSuffix({ at: at(0), kind, detail });

  test("a lockdown reason keeps its error domain and code, not its sentence", () => {
    expect(
      suffix("lockdown_interrupted", { reason: `${MESSAGE} [domain=AEAssessmentErrorDomain code=1] (per AEErrors.h)` }),
    ).toBe('  {"reason":"AEAssessmentErrorDomain 1"}');
  });

  test("known keys in the expected shape are printed", () => {
    expect(suffix("quit", { via: "terminate" })).toBe('  {"via":"terminate"}');
    expect(suffix("clock_gap", { seconds: 240, counted: true })).toBe('  {"seconds":240,"counted":true}');
    expect(suffix("lockdown_failed", { os_version: "26.4.1", model: "Mac15,12" })).toBe(
      '  {"os_version":"26.4.1","model":"Mac15,12"}',
    );
  });

  test("free text never prints, under a known key or an unknown one, on any kind", () => {
    const keys = ["reason", "via", "seconds", "counted", "os_version", "model", "note"];
    const detail = Object.fromEntries(keys.map((k) => [k, MESSAGE]));
    const kinds = [
      "lockdown_failed", "lockdown_interrupted", "lockdown_end", "clock_gap", "quit",
      "emergency_exit", "sitting_closed", "time_expired", "focus_loss", "client_error",
    ];
    for (const kind of kinds) expect(suffix(kind, detail)).not.toContain(MESSAGE);
  });
});

describe("a one-word name in a detail value", () => {
  const WORD = "Jordan";
  const report = (kind: string, detail: Record<string, unknown>) =>
    formatAttemptEvents({
      missing: [],
      attempts: [
        {
          attempt_id: "00000000-0000-4000-8000-000000000000",
          session_code: null,
          status: "in_progress",
          started_at: at(0),
          submitted_at: null,
          events: [{ at: at(0), kind, detail }],
          saves: [],
        },
      ],
    });

  test("is not printed as a client error's kind; a known kind is", () => {
    const line = (kind: string) => report("client_error", { kind }).split("\n").at(-1);
    expect(line(WORD)).toContain("The app hit a problem: (not printed)");
    expect(line(WORD)).not.toContain(WORD);
    expect(line("event_not_delivered")).toContain("The app hit a problem: event_not_delivered");
  });

  test("is not printed under any other printable key", () => {
    for (const [kind, key, value] of [
      ["lockdown_failed", "reason", `[domain=${WORD} code=1]`],
      ["lockdown_interrupted", "reason", `[domain=${WORD} code=1]`],
      ["lockdown_failed", "model", `${WORD}1,2`],
      ["lockdown_failed", "os_version", WORD],
      ["clock_gap", "seconds", WORD],
      ["clock_gap", "counted", WORD],
      ["quit", "via", WORD],
      ["emergency_exit", "via", WORD],
      ["sitting_closed", "via", WORD],
    ] as const) {
      const text = report(kind, { [key]: value });
      expect(text).toContain(`{"${key}":"(not printed)"}`);
      expect(text).not.toContain(WORD);
    }
  });
});

const clear = async () => {
  await getDb().execute(sql`truncate table assessments restart identity cascade`);
  await getDb().execute(sql`delete from students where owner_sub = ${OWNER}`);
};

beforeAll(async () => {
  expectTestDb();
  await clear();
});
afterEach(clear);
afterAll(async () => {
  await closeDb();
});

async function seed() {
  const db = getDb();
  const [a] = await db
    .insert(assessments)
    .values({ owner_sub: OWNER, owner_email: "owner@example.test", name: "Events" })
    .returning();
  const sitting = async (code: string) =>
    (
      await db
        .insert(test_sessions)
        .values({ assessment_id: a!.id, owner_sub: OWNER, code, expires_at: new Date(Date.now() + 3_600_000) })
        .returning()
    )[0]!;
  const s1 = await sitting("EVTAAA");
  const s2 = await sitting("EVTBBB");
  const attempt = async (sessionId: string | null, n: number) => {
    const [stu] = await db
      .insert(students)
      .values({ owner_sub: OWNER, ssid: `${SSID}-${n}`, name: `${NAME} ${n}` })
      .returning();
    return (
      await db
        .insert(attempts)
        .values({ assessment_id: a!.id, student_id: stu!.id, test_session_id: sessionId })
        .returning()
    )[0]!;
  };
  const inS1 = await attempt(s1.id, 1);
  const inS2 = await attempt(s2.id, 2);
  const loose = await attempt(null, 3);
  await db.insert(attempt_events).values([
    { attempt_id: inS1.id, kind: "lockdown_begin", at: new Date(at(0)) },
    { attempt_id: inS1.id, kind: "focus_loss", at: new Date(at(10)) },
    { attempt_id: inS1.id, kind: "client_error", at: new Date(at(12)), detail: { kind: "event_not_delivered", message: MESSAGE } },
    { attempt_id: inS1.id, kind: "focus_regained", at: new Date(at(40)) },
    { attempt_id: inS2.id, kind: "lockdown_failed", at: new Date(at(0)), detail: { reason: `${MESSAGE} [domain=AEAssessmentErrorDomain code=1]` } },
    { attempt_id: inS2.id, kind: "client_error", at: new Date(at(5)), detail: { kind: `typed text ${MESSAGE}`, message: MESSAGE } },
    { attempt_id: inS2.id, kind: "quit", at: new Date(at(6)), detail: { via: "terminate" } },
    { attempt_id: inS2.id, kind: "quit", at: new Date(at(6)), detail: { via: MESSAGE } },
  ]);
  return { inS1, inS2, loose };
}

describe("loadAttemptEvents", () => {
  test("picks attempts by id or by sitting code, and names what matched nothing", async () => {
    const { inS1, inS2, loose } = await seed();
    const missingId = "00000000-0000-4000-8000-000000000000";
    const report = await loadAttemptEvents(getDb(), {
      attemptIds: [loose.id, missingId],
      sessionCodes: ["EVTAAA", "NOPE99"],
    });
    expect(report.attempts.map((a) => a.attempt_id).sort()).toEqual([inS1.id, loose.id].sort());
    expect(report.attempts.map((a) => a.attempt_id)).not.toContain(inS2.id);
    expect(report.missing).toEqual([missingId, "NOPE99"]);
    const one = report.attempts.find((a) => a.attempt_id === inS1.id)!;
    expect(one.session_code).toBe("EVTAAA");
    expect(one.events.map((e) => e.kind)).toEqual(["lockdown_begin", "focus_loss", "client_error", "focus_regained"]);
  });

  test("the printed report carries the gap and the error kind, never a name, number or message", async () => {
    await seed();
    const text = formatAttemptEvents(
      await loadAttemptEvents(getDb(), { attemptIds: [], sessionCodes: ["EVTAAA", "EVTBBB"] }),
    );
    expect(text).toContain("attempts: 2");
    expect(text).toContain("secure session began; 1 focus gap, total 30 sec, longest 30 sec");
    expect(text).toContain("The app hit a problem: event_not_delivered");
    expect(text).toContain("NO lockdown_begin");
    expect(text).toContain('{"reason":"AEAssessmentErrorDomain 1"}');
    expect(text).toContain("The app hit a problem: (not printed)");
    // Two quits at one instant each keep their own detail.
    expect(text).toContain('{"via":"terminate"}');
    expect(text).toContain('{"via":"(not printed)"}');
    for (const secret of [NAME, SSID, MESSAGE]) expect(text).not.toContain(secret);
  });

  test("saves are read only when asked for, as times and lengths, never text", async () => {
    const { inS1 } = await seed();
    const db = getDb();
    const [item] = await db
      .insert(items)
      .values({ assessment_id: inS1.assessment_id, position: 0, type: "essay", stem: "Stem", config: {} })
      .returning();
    await db.insert(response_revisions).values({
      attempt_id: inS1.id, item_id: item!.id, reason: "interval",
      response: { type: "essay", text: MESSAGE }, saved_at: new Date(at(20)), captured_at: new Date(at(80)),
    });
    await db.insert(responses).values({
      attempt_id: inS1.id, item_id: item!.id,
      response: { type: "essay", text: MESSAGE + MESSAGE }, updated_at: new Date(at(50)),
    });
    const ask = { attemptIds: [inS1.id], sessionCodes: [] };
    expect(formatAttemptEvents(await loadAttemptEvents(db, ask))).not.toContain("save ");
    const text = formatAttemptEvents(await loadAttemptEvents(db, { ...ask, saves: true }));
    expect(text).toContain(`save ${at(20)}  Q1 ${MESSAGE.length} chars (+${MESSAGE.length})  ** 10 sec into a departure`);
    expect(text).toContain(`save ${at(50)}  Q1 ${MESSAGE.length * 2} chars (+${MESSAGE.length}) latest  10 sec after a return`);
    expect(text).not.toContain(MESSAGE);
  });

  test("nothing asked, nothing read", async () => {
    expect(await loadAttemptEvents(getDb(), { attemptIds: [], sessionCodes: [] })).toEqual({
      missing: [],
      attempts: [],
    });
  });

  test("the read runs in a READ ONLY transaction", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const real = getDb();
    const spy = {
      transaction: (fn: (tx: unknown) => Promise<unknown>) =>
        real.transaction(async (tx) => {
          const out = await fn(tx);
          const [mode] = (await tx.execute(sql`show transaction_read_only`)) as unknown as Array<Record<string, unknown>>;
          const [to] = (await tx.execute(sql`show statement_timeout`)) as unknown as Array<Record<string, unknown>>;
          seen.push({ ...mode, ...to });
          return out;
        }),
    } as unknown as typeof real;
    await loadAttemptEvents(spy, { attemptIds: ["00000000-0000-4000-8000-000000000000"], sessionCodes: [] });
    expect(seen).toEqual([{ transaction_read_only: "on", statement_timeout: "30s" }]);
  });
});
