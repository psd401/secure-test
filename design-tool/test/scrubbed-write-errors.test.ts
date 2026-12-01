// D-14 (lib/teacherFeedback/write.ts): a failed write whose params carry
// student-record text is rethrown bare, because Drizzle's `DrizzleQueryError`
// message lists the query's params and lib/observability/serverError.ts logs
// and stores an unhandled error's message and stack. These cover the
// restore-answer and rescore writes; no database is needed — the fake db's
// transaction throws the way a failed query would.
import { describe, expect, test } from "bun:test";
import { DrizzleQueryError } from "drizzle-orm";
import { restoreAnswerVersion } from "../lib/api/restoreAnswer";
import { dbErrorCode } from "../lib/db/errorCode";
import { applyRescore } from "../lib/scoring/rescore";

const SENTINEL = "placeholder-student-text-d14";

function failingDb(): unknown {
  return {
    transaction: async () => {
      throw new DrizzleQueryError(
        'insert into "responses" ("response") values ($1)',
        [JSON.stringify({ type: "essay", text: SENTINEL })],
        Object.assign(new Error(`Failing row contains (${SENTINEL}).`), { code: "08006" }),
      );
    },
  };
}

async function thrownBy(run: () => Promise<unknown>): Promise<Error> {
  try {
    await run();
  } catch (err) {
    return err as Error;
  }
  throw new Error("expected the write to throw");
}

function expectScrubbed(err: Error, message: string) {
  expect(err).toBeInstanceOf(Error);
  expect(err.message).toBe(message);
  expect(err.cause).toBeUndefined();
  expect(String(err.stack)).not.toContain(SENTINEL);
  expect(String(err.stack)).not.toContain("Failed query");
}

describe("dbErrorCode", () => {
  test("reads the code off the cause chain, never the message", () => {
    const err = new DrizzleQueryError(
      "insert …",
      [SENTINEL],
      Object.assign(new Error(SENTINEL), { code: "22P05" }),
    );
    expect(dbErrorCode(err)).toBe("22P05");
    expect(dbErrorCode(Object.assign(new Error("x"), { code: "CONNECTION_CLOSED" }))).toBe(
      "CONNECTION_CLOSED",
    );
  });

  test("anything that is not an identifier-shaped code is unknown", () => {
    expect(dbErrorCode(new Error(SENTINEL))).toBe("unknown");
    expect(dbErrorCode(Object.assign(new Error("x"), { code: `a ${SENTINEL}` }))).toBe("unknown");
    expect(dbErrorCode("a thrown string")).toBe("unknown");
    expect(dbErrorCode(null)).toBe("unknown");
    const loop: { cause?: unknown } = {};
    loop.cause = loop;
    expect(dbErrorCode(loop)).toBe("unknown");
  });
});

describe("failed writes carry none of the student's text", () => {
  test("restoreAnswerVersion", async () => {
    const err = await thrownBy(() =>
      restoreAnswerVersion(
        failingDb() as Parameters<typeof restoreAnswerVersion>[0],
        { id: "11111111-1111-4111-8111-111111111111" } as Parameters<typeof restoreAnswerVersion>[1],
        { item_id: "22222222-2222-4222-8222-222222222222" } as Parameters<typeof restoreAnswerVersion>[2],
      ),
    );
    expectScrubbed(err, "answer restore write failed");
  });

  test("applyRescore", async () => {
    const err = await thrownBy(() =>
      applyRescore(
        failingDb() as Parameters<typeof applyRescore>[0],
        "33333333-3333-4333-8333-333333333333",
        "placeholder-teacher",
      ),
    );
    expectScrubbed(err, "rescore write failed");
  });
});
