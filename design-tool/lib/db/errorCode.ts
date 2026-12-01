/**
 * The code behind a failed query, for a log line or a reason string: the
 * Postgres SQLSTATE (`23503`, `22P05`) or the driver's connection code
 * (`CONNECTION_CLOSED`, `ECONNRESET`), and nothing else from the error.
 *
 * Never log a failed query's message instead. Drizzle wraps the driver error
 * in `DrizzleQueryError`, whose message lists the query's params — student
 * answers, roster rows, AI feedback — and which carries no code of its own;
 * the code sits on `.cause` (see `isUniqueViolation.ts`, D-14 in
 * `lib/teacherFeedback/write.ts`, and the redaction rule in `lib/log.ts`).
 *
 * Walks a bounded number of `.cause` levels and returns only an
 * identifier-shaped code, so free text in a `code` field cannot get through.
 * "unknown" when there is none.
 */
const CODE = /^[A-Z0-9_]{1,40}$/;

export function dbErrorCode(err: unknown): string {
  for (let cur: unknown = err, depth = 0; cur && depth < 5; depth++) {
    if (typeof cur !== "object") break;
    const code = (cur as { code?: unknown }).code;
    if (typeof code === "string" && CODE.test(code)) return code;
    cur = (cur as { cause?: unknown }).cause;
  }
  return "unknown";
}
