import { createHash } from "node:crypto";
import { SESSION_COOKIE_NAME, verifySessionJWT } from "@/lib/auth/session";
import { LOG_TEXT_MAX, log, routeOf, truncate } from "@/lib/log";
import { type ServerErrorEventInsert } from "@/db/schema";

/**
 * Batch 3 slice 2: the body of `onRequestError`, lifted out of
 * `instrumentation.ts` so it can be tested without a Next server.
 *
 * Every unhandled route / server-component error produces exactly two things:
 * one `level: "error"` JSON log line (what the CloudWatch metric filter and
 * the alarm see) and one `server_error_events` row (the record a report reads
 * back). They carry the same fields, joined by `request_id` — the value
 * `proxy.ts` minted and echoed as the `x-request-id` response header, which is
 * also the "ref" the error boundaries put on screen.
 *
 * Neither carries a body, a query string, a header value, or a token: see the
 * redaction contract in `lib/log.ts`.
 */

/** Next 16's `onRequestError` first two parameters, narrowed to what we read. */
export interface ServerErrorRequest {
  path: string;
  method: string;
  headers: { [key: string]: string | string[] | undefined };
}

export interface ServerErrorContext {
  routePath?: string;
  routeType?: string;
  routerKind?: string;
}

/** The single write. Injectable so a test can assert the row without a DB. */
export type ServerErrorWriter = (row: ServerErrorEventInsert) => Promise<unknown>;

export interface RecordServerErrorDeps {
  writeRow?: ServerErrorWriter;
  /** Resolves the signed-in principal from the request headers. */
  resolveSub?: (req: ServerErrorRequest) => Promise<string | null>;
  /** The F29 throttle; the module's own instance unless a test passes one. */
  throttle?: ServerErrorThrottle;
}

/**
 * Security scan 2026-12-01, F29: an unauthenticated request could produce a
 * 500 at will (a multipart POST to a page path), and every one wrote a
 * `level: "error"` line — which pages the ServerErrors alarm — and a
 * `server_error_events` row, with no limit. A flood kept the alarm firing
 * (hiding any real outage behind it) and grew the table without bound.
 *
 * So, per fixed one-minute window: the first PER_KEY_LIMIT errors with the
 * same stack (or message, when there is no stack) are recorded in full, and
 * at most TOTAL_LIMIT rows are written across all stacks. The rest are
 * counted, not recorded; the first one suppressed for a key in a window
 * writes one `warn` line (warn does not page), and the next recorded error
 * for that key carries `suppressed_before` with the count. In-process state
 * is enough: the service runs as one task, and a restart only resets the
 * counts. The proxy's 400 (proxy.ts, `refuseUnactionablePost`) removes the
 * known trigger; this bounds any other.
 */
export const SERVER_ERROR_WINDOW_MS = 60_000;
export const SERVER_ERROR_PER_KEY_LIMIT = 5;
export const SERVER_ERROR_TOTAL_LIMIT = 30;

export interface ServerErrorThrottle {
  /**
   * Whether to record this occurrence. `suppressedBefore` is how many of the
   * key's occurrences were dropped since it was last recorded; `firstSuppressed`
   * is true for the first drop of the key in a window.
   */
  admit(key: string, now?: number): {
    record: boolean;
    suppressedBefore: number;
    firstSuppressed: boolean;
  };
}

export function createServerErrorThrottle(
  perKeyLimit = SERVER_ERROR_PER_KEY_LIMIT,
  totalLimit = SERVER_ERROR_TOTAL_LIMIT,
  windowMs = SERVER_ERROR_WINDOW_MS,
): ServerErrorThrottle & { reset(): void } {
  let windowStart = 0;
  let total = 0;
  const perKey = new Map<string, number>();
  const warned = new Set<string>();
  // Carried across windows so the count reaches a recorded line eventually;
  // bounded by the number of distinct stacks this process has seen drop.
  const suppressed = new Map<string, number>();
  return {
    admit(key, now = Date.now()) {
      if (now - windowStart >= windowMs) {
        windowStart = now;
        total = 0;
        perKey.clear();
        warned.clear();
      }
      const seen = perKey.get(key) ?? 0;
      perKey.set(key, seen + 1);
      if (seen < perKeyLimit && total < totalLimit) {
        total += 1;
        const suppressedBefore = suppressed.get(key) ?? 0;
        suppressed.delete(key);
        return { record: true, suppressedBefore, firstSuppressed: false };
      }
      const dropped = (suppressed.get(key) ?? 0) + 1;
      if (suppressed.size < 1000 || suppressed.has(key)) suppressed.set(key, dropped);
      const firstSuppressed = !warned.has(key);
      warned.add(key);
      return { record: false, suppressedBefore: 0, firstSuppressed };
    },
    reset() {
      windowStart = 0;
      total = 0;
      perKey.clear();
      warned.clear();
      suppressed.clear();
    },
  };
}

const defaultThrottle = createServerErrorThrottle();

/** Tests only: forget the module throttle's counts. */
export function resetServerErrorThrottle(): void {
  defaultThrottle.reset();
}

function headerValue(
  headers: ServerErrorRequest["headers"],
  name: string,
): string | null {
  const raw = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] ?? null;
  return typeof raw === "string" && raw.length > 0 ? raw : null;
}

/**
 * The correlation handle. `proxy.ts` mints `x-request-id` on the way in and
 * echoes it on the way out; behind the ALB the trace header is already there
 * and is preferred so a row lines up with an ALB access-log line.
 */
export function requestIdFrom(headers: ServerErrorRequest["headers"]): string | null {
  return (
    headerValue(headers, "x-request-id") ??
    headerValue(headers, "x-amzn-trace-id") ??
    null
  );
}

/**
 * Groups errors that are "the same error" without anyone reading a stack: the
 * first eight frames with absolute paths, line and column numbers and hex
 * addresses flattened, hashed. Two occurrences of one bug hash alike; two
 * different bugs in one file do not.
 */
export function hashStack(stack: string | null | undefined): string | null {
  if (!stack) return null;
  const normalised = stack
    .split("\n")
    .slice(0, 8)
    .map((line) =>
      line
        .trim()
        // Order matters: line:column goes first so the path rewrite below sees
        // a bare file path and reduces it to its basename.
        .replace(/:\d+:\d+/g, "")
        .replace(/(?:file:\/\/)?\/(?:[^\s)/]+\/)+([^\s)/]+)/g, "$1")
        .replace(/0x[0-9a-f]+/gi, "0x"),
    )
    .join("\n");
  return createHash("sha256").update(normalised).digest("hex").slice(0, 16);
}

/**
 * 2026-09-15 (ServerErrors alarm, twice in one afternoon): Next reports a
 * page stream the BROWSER closed — a teacher navigating away while a
 * dashboard page was still rendering — as a 500 with "The destination stream
 * closed early". Nothing failed on the server, so it is a warning line and no
 * row; otherwise every quick click-through trips the alarm and pages
 * whoever is on call.
 *
 * Body read cut off (2026-12-15): when a client hangs up while its request
 * body is still being read — the student app quitting mid-way through
 * posting an attempt event — Node raises an Error with the message "aborted"
 * and `code` "ECONNRESET" (checked on Node by a cut-off POST). Matched by BOTH,
 * exactly: an "aborted" from anywhere else, or one thrown as a string, is
 * still an error.
 */
const CLIENT_ABORT_RE =
  /destination stream closed early|request aborted|ECONNRESET|socket hang up|premature close/i;

function isBodyReadAbort(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message === "aborted" &&
    (error as { code?: unknown }).code === "ECONNRESET"
  );
}

export function isClientAbort(error: unknown): boolean {
  return isBodyReadAbort(error) || CLIENT_ABORT_RE.test(messageOf(error));
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === "string") return error;
  // Never JSON.stringify an unknown throw: it can be a request-shaped object
  // and that is how a body ends up in a log line.
  return `non-error thrown: ${Object.prototype.toString.call(error)}`;
}

function digestOf(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "digest" in error) {
    const d = (error as { digest?: unknown }).digest;
    if (typeof d === "string" && d.length > 0) return d;
  }
  return null;
}

function stackOf(error: unknown): string | null {
  return error instanceof Error && typeof error.stack === "string"
    ? error.stack
    : null;
}

/**
 * Reads the principal from the cookie or bearer session. Never throws.
 *
 * Two fields, not one: on an act-as session (access slice 5, D-8) `sub` is the
 * TARGET teacher — which is what every feature table records and therefore
 * what a log line must agree with — and `actor_sub` is the admin who is really
 * at the keyboard. This is the one request-scoped place the server logs a
 * `sub`, so it is the one place the distinction has to be drawn.
 */
async function defaultResolvePrincipal(
  req: ServerErrorRequest,
): Promise<{ sub: string | null; actor_sub: string | null }> {
  try {
    const bearer = headerValue(req.headers, "authorization");
    const bearerMatch = bearer ? /^Bearer\s+(.+)$/i.exec(bearer.trim()) : null;
    const token = bearerMatch?.[1]?.trim() ?? cookieToken(req.headers);
    if (!token) return { sub: null, actor_sub: null };
    const session = await verifySessionJWT(token);
    return {
      sub: typeof session.sub === "string" ? session.sub : null,
      actor_sub:
        typeof session.actor_sub === "string" ? session.actor_sub : null,
    };
  } catch {
    // An expired or malformed session is not worth failing the error path for.
    return { sub: null, actor_sub: null };
  }
}

function cookieToken(headers: ServerErrorRequest["headers"]): string | null {
  const raw = headerValue(headers, "cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== SESSION_COOKIE_NAME) continue;
    return decodeURIComponent(part.slice(eq + 1).trim()) || null;
  }
  return null;
}

async function defaultWriteRow(row: ServerErrorEventInsert): Promise<unknown> {
  // Imported lazily: `instrumentation.ts` is evaluated in the Edge runtime too,
  // where the postgres driver has no business being loaded.
  const [{ getDb }, { server_error_events }] = await Promise.all([
    import("@/db/client"),
    import("@/db/schema"),
  ]);
  return getDb().insert(server_error_events).values(row);
}

/**
 * Writes the line and the row. Resolves even when the database write fails —
 * a 500 whose recording throws would become an unhandled rejection inside
 * Next's error handler, and the log line is the primary record anyway.
 */
export async function recordServerError(
  error: unknown,
  request: ServerErrorRequest,
  context: ServerErrorContext = {},
  deps: RecordServerErrorDeps = {},
): Promise<void> {
  const resolvePrincipal = deps.resolveSub
    ? async (req: ServerErrorRequest) => ({
        sub: await deps.resolveSub!(req),
        actor_sub: null,
      })
    : defaultResolvePrincipal;
  const writeRow = deps.writeRow ?? defaultWriteRow;
  const throttle = deps.throttle ?? defaultThrottle;

  const route = routeOf(request.path || context.routePath || "/");
  const method = (request.method || "GET").toUpperCase();
  // Next does not hand `onRequestError` a status: by the time it fires the
  // response is the framework's 500 (or its streamed equivalent).
  const status = 500;
  const message = truncate(messageOf(error), LOG_TEXT_MAX);
  const digest = digestOf(error);
  const stack = stackOf(error);
  const stackHash = hashStack(stack);
  const requestId = requestIdFrom(request.headers);
  const { sub, actor_sub } = await resolvePrincipal(request).catch(() => ({
    sub: null,
    actor_sub: null,
  }));

  if (isClientAbort(error)) {
    log.warn("request_aborted", {
      route,
      method,
      message,
      request_id: requestId ?? undefined,
      sub: sub ?? undefined,
      actor_sub: actor_sub ?? undefined,
      route_path: context.routePath,
    });
    return;
  }

  // F29: bound how many of these one flood can record.
  const admitted = throttle.admit(stackHash ?? `message:${message}`);
  if (!admitted.record) {
    if (admitted.firstSuppressed) {
      log.warn("request_error_throttled", {
        route,
        method,
        stack_hash: stackHash ?? undefined,
        request_id: requestId ?? undefined,
      });
    }
    return;
  }

  log.error("request_error", {
    route,
    method,
    status,
    suppressed_before: admitted.suppressedBefore || undefined,
    digest: digest ?? undefined,
    message,
    stack_hash: stackHash ?? undefined,
    request_id: requestId ?? undefined,
    sub: sub ?? undefined,
    actor_sub: actor_sub ?? undefined,
    route_path: context.routePath,
    route_type: context.routeType,
  });

  try {
    await writeRow({
      request_id: requestId,
      route,
      method,
      status,
      digest,
      message,
      stack_hash: stackHash,
      stack: stack ? truncate(stack, LOG_TEXT_MAX) : null,
      sub,
    });
  } catch (writeError) {
    log.error("request_error_not_recorded", {
      request_id: requestId ?? undefined,
      reason: truncate(messageOf(writeError), 200),
    });
  }
}
