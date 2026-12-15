// Batch 3 slice 2: `onRequestError`'s body — one log line and one row per
// unhandled server error, joined by the request id, and never a body, a query
// string or a header value in either.
//
// No database here: the writer is injected, which is the whole reason
// `recordServerError` lives apart from `instrumentation.ts`.
import { afterEach, describe, expect, test } from "bun:test";
import { setLogSink } from "../lib/log";
import {
  SERVER_ERROR_PER_KEY_LIMIT,
  SERVER_ERROR_TOTAL_LIMIT,
  SERVER_ERROR_WINDOW_MS,
  createServerErrorThrottle,
  hashStack,
  isClientAbort,
  recordServerError,
  requestIdFrom,
  resetServerErrorThrottle,
  type ServerErrorRequest,
} from "../lib/observability/serverError";
import { REQUEST_ID_HEADER } from "../lib/observability/requestId";
import type { ServerErrorEventInsert } from "../db/schema";

let lines: Record<string, unknown>[] = [];
const restore = setLogSink((line) => lines.push(JSON.parse(line)));
process.on("exit", () => setLogSink(restore));

let rows: ServerErrorEventInsert[] = [];
const writeRow = async (row: ServerErrorEventInsert) => {
  rows.push(row);
};
// The session lookup is a JWT verify against an env secret in real life; here
// it is the injected seam, so the tests say who is signed in directly.
const noSub = async () => null;

afterEach(() => {
  lines = [];
  rows = [];
  resetServerErrorThrottle();
});

function request(over: Partial<ServerErrorRequest> = {}): ServerErrorRequest {
  return {
    path: "/dashboard/abc",
    method: "GET",
    headers: { [REQUEST_ID_HEADER]: "req-1" },
    ...over,
  };
}

describe("recordServerError", () => {
  test("writes one error line and one row carrying the same fields", async () => {
    const err = Object.assign(new Error("boom"), { digest: "1234567890" });
    await recordServerError(err, request(), { routePath: "/dashboard/[id]", routeType: "render" }, {
      writeRow,
      resolveSub: async () => "google-sub-1",
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: "error",
      event: "request_error",
      route: "/dashboard/abc",
      method: "GET",
      status: 500,
      digest: "1234567890",
      message: "boom",
      request_id: "req-1",
      sub: "google-sub-1",
      route_path: "/dashboard/[id]",
      route_type: "render",
    });
    expect(typeof lines[0]!.stack_hash).toBe("string");

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      request_id: "req-1",
      route: "/dashboard/abc",
      method: "GET",
      status: 500,
      digest: "1234567890",
      message: "boom",
      sub: "google-sub-1",
    });
    expect(rows[0]!.stack_hash).toBe(lines[0]!.stack_hash as string);
    expect(rows[0]!.stack).toContain("Error: boom");
  });

  test("the query string never reaches the line or the row", async () => {
    await recordServerError(
      new Error("boom"),
      request({ path: "/dashboard?student=Ada&token=abc" }),
      {},
      { writeRow, resolveSub: noSub },
    );
    expect(lines[0]!.route).toBe("/dashboard");
    expect(rows[0]!.route).toBe("/dashboard");
    expect(JSON.stringify(lines[0])).not.toContain("Ada");
    expect(JSON.stringify(rows[0])).not.toContain("token=abc");
  });

  test("a browser-closed stream is a warning and no row (2026-09-15)", async () => {
    const captured: string[] = [];
    const previous = setLogSink((l) => captured.push(l));
    const rows: unknown[] = [];
    try {
      await recordServerError(
        new Error("The destination stream closed early."),
        { path: "/dashboard/x", method: "GET", headers: {} },
        {},
        { writeRow: async (row) => rows.push(row), resolveSub: async () => null },
      );
    } finally {
      setLogSink(previous);
    }
    expect(rows).toHaveLength(0);
    expect(captured).toHaveLength(1);
    const line = JSON.parse(captured[0]!);
    expect(line.level).toBe("warn");
    expect(line.event).toBe("request_aborted");
  });

  test("a request body the client stopped sending is a warning and no row (2026-12-15)", async () => {
    const captured: string[] = [];
    const previous = setLogSink((l) => captured.push(l));
    const rows: unknown[] = [];
    try {
      await recordServerError(
        Object.assign(new Error("aborted"), { code: "ECONNRESET" }),
        { path: "/api/attempts/x/events", method: "POST", headers: {} },
        {},
        { writeRow: async (row) => rows.push(row), resolveSub: async () => null },
      );
    } finally {
      setLogSink(previous);
    }
    expect(rows).toHaveLength(0);
    expect(JSON.parse(captured[0]!).event).toBe("request_aborted");
  });

  test("only Node's body-read abort counts: the message AND the ECONNRESET code", () => {
    const reset = (message: string) => Object.assign(new Error(message), { code: "ECONNRESET" });
    expect(isClientAbort(reset("aborted"))).toBe(true);
    expect(isClientAbort(new Error("aborted"))).toBe(false);
    expect(isClientAbort("aborted")).toBe(false);
    expect(isClientAbort(Object.assign(new Error("Aborted"), { code: "ECONNRESET" }))).toBe(false);
    expect(isClientAbort(new Error("import aborted: bad row"))).toBe(false);
  });

  test("an aborted error without the code still records a row", async () => {
    const rows: unknown[] = [];
    const previous = setLogSink(() => {});
    try {
      await recordServerError(
        new Error("aborted"),
        { path: "/api/attempts/x/events", method: "POST", headers: {} },
        {},
        { writeRow: async (row) => rows.push(row), resolveSub: async () => null },
      );
    } finally {
      setLogSink(previous);
    }
    expect(rows).toHaveLength(1);
  });

  test("a non-Error throw is described, never serialised", async () => {
    await recordServerError({ body: { answer: "42" } }, request(), {}, {
      writeRow,
      resolveSub: noSub,
    });
    expect(rows[0]!.message).toBe("non-error thrown: [object Object]");
    expect(JSON.stringify(rows[0])).not.toContain("42");
    expect(rows[0]!.stack).toBeNull();
    expect(rows[0]!.digest).toBeNull();
  });

  test("a message and a stack longer than the ceiling are truncated", async () => {
    const err = new Error("m".repeat(5000));
    err.stack = "s".repeat(9000);
    await recordServerError(err, request(), {}, { writeRow, resolveSub: noSub });
    expect(rows[0]!.message!.length).toBe(2000);
    expect(rows[0]!.stack!.length).toBe(2000);
  });

  test("a failing row write is swallowed and logged, never rethrown", async () => {
    await expect(
      recordServerError(new Error("boom"), request(), {}, {
        writeRow: async () => {
          throw new Error("connection refused");
        },
        resolveSub: noSub,
      }),
    ).resolves.toBeUndefined();

    expect(lines.map((l) => l.event)).toEqual(["request_error", "request_error_not_recorded"]);
    expect(lines[1]).toMatchObject({ request_id: "req-1", reason: "connection refused" });
  });

  test("a session lookup that throws still produces the line and the row", async () => {
    await recordServerError(new Error("boom"), request(), {}, {
      writeRow,
      resolveSub: async () => {
        throw new Error("no secret");
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.sub).toBeNull();
  });
});

describe("requestIdFrom", () => {
  test("prefers x-request-id, falls back to the ALB trace header, else null", () => {
    expect(requestIdFrom({ "x-request-id": "a", "x-amzn-trace-id": "b" })).toBe("a");
    expect(requestIdFrom({ "x-amzn-trace-id": "Root=1-abc" })).toBe("Root=1-abc");
    expect(requestIdFrom({})).toBeNull();
    expect(requestIdFrom({ "x-request-id": ["a", "b"] })).toBe("a");
  });
});

describe("hashStack", () => {
  test("two throws from the same line hash alike; a different one does not", () => {
    const a = hashStack("Error: x\n    at f (/app/lib/a.ts:10:5)\n    at g (/app/lib/b.ts:2:1)");
    const b = hashStack("Error: x\n    at f (/other/root/lib/a.ts:10:9)\n    at g (/other/root/lib/b.ts:2:4)");
    const c = hashStack("Error: x\n    at h (/app/lib/c.ts:10:5)");
    expect(a).toBe(b!);
    expect(a).not.toBe(c!);
    expect(a).toHaveLength(16);
    expect(hashStack(null)).toBeNull();
  });
});

// Access slice 5 (docs/access-model-design.md, D-8): the request log line is
// the ONE place the server records who a request was, and on an act-as
// session that is two people — `sub` is the target teacher (what every
// feature table records) and `actor_sub` is the admin at the keyboard. This
// uses the REAL cookie resolver rather than the injected seam, because the
// thing being checked is that the claim survives the verify.
describe("the principal on an act-as session", () => {
  test("logs the target as sub and the admin as actor_sub", async () => {
    const previous = process.env.DESIGN_TOOL_SESSION_SECRET;
    process.env.DESIGN_TOOL_SESSION_SECRET = "test-session-secret-do-not-use";
    try {
      const { mintSessionJWT, SESSION_COOKIE_NAME } = await import(
        "../lib/auth/session"
      );
      const token = await mintSessionJWT({
        sub: "target-teacher-sub",
        role: "staff",
        email: "lead@psd401.net",
        actor_sub: "admin-sub",
        actor_email: "sysadmin@psd401.net",
      });
      await recordServerError(
        new Error("boom"),
        request({ headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } }),
        {},
        { writeRow },
      );
      expect(lines[0]).toMatchObject({
        sub: "target-teacher-sub",
        actor_sub: "admin-sub",
      });
      // The row keeps only `sub`: the table has no actor column, and D-8's
      // rule is that the feature tables record the target.
      expect(rows[0]!.sub).toBe("target-teacher-sub");
    } finally {
      if (previous === undefined) delete process.env.DESIGN_TOOL_SESSION_SECRET;
      else process.env.DESIGN_TOOL_SESSION_SECRET = previous;
    }
  });

  test("an ordinary session logs no actor_sub at all", async () => {
    await recordServerError(new Error("boom"), request(), {}, {
      writeRow,
      resolveSub: async () => "google-sub-1",
    });
    expect(lines[0]).toMatchObject({ sub: "google-sub-1" });
    expect("actor_sub" in lines[0]!).toBe(false);
  });
});

// Security scan 2026-12-01, F29: an anonymous caller could produce a 500 at
// will, and each wrote an error line (paging the alarm) and a row.
describe("the F29 throttle", () => {
  test("one flood of the same stack records PER_KEY_LIMIT per window, then one warn", async () => {
    const err = new Error("Failed to parse body as FormData.");
    for (let i = 0; i < 50; i++) {
      await recordServerError(err, request({ path: `/x${i}`, method: "POST" }), {}, { writeRow, resolveSub: noSub });
    }
    expect(rows).toHaveLength(SERVER_ERROR_PER_KEY_LIMIT);
    expect(lines.filter((l) => l.level === "error")).toHaveLength(SERVER_ERROR_PER_KEY_LIMIT);
    const warns = lines.filter((l) => l.event === "request_error_throttled");
    expect(warns).toHaveLength(1);
    expect(warns[0]!.level).toBe("warn");
  });

  test("a different stack is still recorded during a flood", async () => {
    const flood = new Error("flood");
    for (let i = 0; i < 20; i++) {
      await recordServerError(flood, request(), {}, { writeRow, resolveSub: noSub });
    }
    const real = new Error("a real outage");
    real.stack = "Error: a real outage\n    at somewhere/else.ts:1:1";
    await recordServerError(real, request(), {}, { writeRow, resolveSub: noSub });
    expect(rows.map((r) => r.message)).toContain("a real outage");
  });

  test("the window total caps rows across stacks", async () => {
    for (let i = 0; i < SERVER_ERROR_TOTAL_LIMIT + 20; i++) {
      const err = new Error(`distinct ${i}`);
      err.stack = `Error: distinct ${i}\n    at f${i} (x.ts:${i}:1)`;
      await recordServerError(err, request(), {}, { writeRow, resolveSub: noSub });
    }
    expect(rows).toHaveLength(SERVER_ERROR_TOTAL_LIMIT);
  });

  test("a new window records again and carries the count it dropped", () => {
    const t = createServerErrorThrottle(2, 100, SERVER_ERROR_WINDOW_MS);
    const at = 1_000_000;
    expect(t.admit("k", at).record).toBe(true);
    expect(t.admit("k", at).record).toBe(true);
    const dropped = t.admit("k", at);
    expect(dropped).toEqual({ record: false, suppressedBefore: 0, firstSuppressed: true });
    expect(t.admit("k", at).firstSuppressed).toBe(false);
    const next = t.admit("k", at + SERVER_ERROR_WINDOW_MS);
    expect(next).toEqual({ record: true, suppressedBefore: 2, firstSuppressed: false });
  });
});

