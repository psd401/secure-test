import { after } from "next/server";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { ItemResponseSchema } from "@secure-test/schema";
import { getDb } from "@/db/client";
import {
  attempts,
  items,
  responses,
  safeguarding_alerts,
  type AttemptRow,
  type SafeguardingAlertInsert,
  type SafeguardingAlertKind,
} from "@/db/schema";
import { sendSafeguardingEmail } from "@/lib/email/safeguardingNotifications";
import { dbErrorCode } from "@/lib/db/errorCode";
import { log, truncate } from "@/lib/log";
import { getGuardrailProvider } from "@/lib/safeguarding/provider";
import type { GuardrailProvider } from "@/lib/safeguarding/types";
import { getScreeningProvider } from "./provider";
import type { ScreeningProvider, ScreeningResult } from "./types";

// Safeguarding alerts slice 1 (docs/safeguarding-alerts-design.md): the
// screening pass. Runs over a handed-in attempt's essay / short-text answers
// (D-2, D-3) and writes one `safeguarding_alerts` row per concern:
//   - `wellbeing` when the screener names a category (D-10: any non-`none`
//     category alerts; no confidence threshold);
//   - `prompt_injection` when the screener's injection half OR the
//     guardrail's PROMPT_ATTACK filter fires (S-1 proposal 2 — OR, because
//     the two miss different things).
//
// Never throws, and never touches the hand-in: the callers schedule it after
// the response (scheduleAttemptScreening). A response whose screening fails
// keeps `safeguarding_screened_at` null, so the next pass — the lazy screen
// before a teacher's Score with AI, or a later hand-in after a pass back —
// tries it again.

type Db = ReturnType<typeof getDb>;

const SCREENED_TYPES = ["essay", "short_text"] as const;

export interface ScreeningDeps {
  /** Default: getScreeningProvider(). `null` = screening off. */
  screener?: ScreeningProvider | null;
  /** Default: getGuardrailProvider(). `null` = skip the PROMPT_ATTACK half. */
  guardrail?: GuardrailProvider | null;
}

export interface ScreeningSummary {
  screened: number;
  failed: number;
  alerts: number;
}

const EMPTY: ScreeningSummary = { screened: 0, failed: 0, alerts: 0 };

interface Candidate {
  response: typeof responses.$inferSelect;
  /**
   * The `updated_at` read with this text, as Postgres text so the
   * microseconds survive (a JS Date keeps milliseconds only). The answer is
   * marked screened AS OF this version, not as of now().
   */
  version: string;
  item: { id: string; type: string; stem: string };
  attempt: Pick<AttemptRow, "id" | "assessment_id" | "student_id">;
}

const updatedAtText = sql<string>`${responses.updated_at}::text`;

// Never screened, or edited since (a passed-back answer changed on the second
// go has a newer `updated_at`).
const stale = or(
  isNull(responses.safeguarding_screened_at),
  lt(responses.safeguarding_screened_at, responses.updated_at),
);

function resolveDeps(deps: ScreeningDeps): {
  screener: ScreeningProvider | null;
  guardrail: GuardrailProvider | null;
} {
  return {
    screener: deps.screener !== undefined ? deps.screener : getScreeningProvider(),
    guardrail: deps.guardrail !== undefined ? deps.guardrail : getGuardrailProvider(),
  };
}

function errorMessage(err: unknown): string {
  return truncate(err instanceof Error ? err.message : String(err));
}

// A detector failure logs only a code: one of the prefixes the screener and
// guardrail paths write themselves (bedrockProvider.ts, bedrockConverse.ts,
// bedrockGuardrail.ts), e.g. `safeguarding_screener_api_error_503`, or
// "unknown". The rest of the message can be AWS's own text, which this code
// does not control and which was sent the student's answer; and an error
// rethrown unwrapped can start with anything, so the code is matched against
// these known shapes rather than taken from whatever the message begins with.
const ERROR_PREFIX =
  /^(?:safeguarding_screener|bedrock_guardrail)(?:_api_error_(?:\d{3}|unknown)|_timeout|_refused|_returned_no_text)?(?=:|$)/;

function errorPrefix(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return ERROR_PREFIX.exec(message)?.[0] ?? "unknown";
}

/** Screen every eligible answer on one attempt. Practice attempts are skipped. */
export async function screenAttempt(
  db: Db,
  attemptId: string,
  deps: ScreeningDeps = {},
): Promise<ScreeningSummary> {
  try {
    const { screener, guardrail } = resolveDeps(deps);
    if (!screener) return { ...EMPTY };
    const [attempt] = await db
      .select()
      .from(attempts)
      .where(eq(attempts.id, attemptId))
      .limit(1);
    if (!attempt || attempt.practice) return { ...EMPTY };
    const rows = await db
      .select({
        response: responses,
        version: updatedAtText,
        item: { id: items.id, type: items.type, stem: items.stem },
      })
      .from(responses)
      .innerJoin(items, eq(items.id, responses.item_id))
      .where(
        and(
          eq(responses.attempt_id, attempt.id),
          inArray(items.type, [...SCREENED_TYPES]),
          stale,
        ),
      );
    return await screenCandidates(
      db,
      rows.map((r) => ({ ...r, attempt })),
      screener,
      guardrail,
    );
  } catch (err) {
    log.error("safeguarding_check_failed", {
      attempt_id: attemptId,
      message: errorMessage(err),
    });
    return { ...EMPTY };
  }
}

/**
 * Screen one answer if it is eligible and unscreened (or stale). The lazy path
 * before a teacher's Score with AI: covers answers handed in before this
 * shipped and screenings that failed at hand-in. Never throws.
 */
export async function screenResponse(
  db: Db,
  responseId: string,
  deps: ScreeningDeps = {},
): Promise<ScreeningSummary> {
  try {
    const { screener, guardrail } = resolveDeps(deps);
    if (!screener) return { ...EMPTY };
    const rows = await db
      .select({
        response: responses,
        version: updatedAtText,
        item: { id: items.id, type: items.type, stem: items.stem },
        attempt: {
          id: attempts.id,
          assessment_id: attempts.assessment_id,
          student_id: attempts.student_id,
          practice: attempts.practice,
        },
      })
      .from(responses)
      .innerJoin(items, eq(items.id, responses.item_id))
      .innerJoin(attempts, eq(attempts.id, responses.attempt_id))
      .where(
        and(
          eq(responses.id, responseId),
          inArray(items.type, [...SCREENED_TYPES]),
          eq(attempts.practice, false),
          stale,
        ),
      )
      .limit(1);
    return await screenCandidates(db, rows, screener, guardrail);
  } catch (err) {
    log.error("safeguarding_check_failed", {
      response_id: responseId,
      message: errorMessage(err),
    });
    return { ...EMPTY };
  }
}

/**
 * May a Hybrid score auto-finalize on this answer? (SEC-05, security audit
 * 2026-10-24.) Before this, `score-ai` ran the lazy screen, then asked only
 * "is there an injection alert?" — and a screening that FAILED (model down,
 * unparseable JSON) left no alert, so "never screened" and "screened clean"
 * were indistinguishable and an unscreened essay could land as `final` with
 * no review. Now a finalize also needs the answer to be actually screened:
 * `safeguarding_screened_at` set and not older than the answer's last edit.
 *
 * True when nothing needs screening — screening off, a practice attempt, or
 * an item type the screener does not read — so those paths finalize as
 * before. False on an unreadable row: unknown is not clean.
 */
export async function screenedForScoring(
  db: Db,
  responseId: string,
  deps: Pick<ScreeningDeps, "screener"> = {},
): Promise<boolean> {
  const screener = deps.screener !== undefined ? deps.screener : getScreeningProvider();
  if (!screener) return true;
  const [row] = await db
    .select({
      screened_at: responses.safeguarding_screened_at,
      updated_at: responses.updated_at,
      type: items.type,
      practice: attempts.practice,
    })
    .from(responses)
    .innerJoin(items, eq(items.id, responses.item_id))
    .innerJoin(attempts, eq(attempts.id, responses.attempt_id))
    .where(eq(responses.id, responseId))
    .limit(1);
  if (!row) return false;
  if (row.practice) return true;
  if (!(SCREENED_TYPES as readonly string[]).includes(row.type)) return true;
  if (!row.screened_at) return false;
  return row.screened_at.getTime() >= row.updated_at.getTime();
}

async function screenCandidates(
  db: Db,
  candidates: Candidate[],
  screener: ScreeningProvider,
  guardrail: GuardrailProvider | null,
): Promise<ScreeningSummary> {
  const summary: ScreeningSummary = { ...EMPTY };
  for (const candidate of candidates) {
    const parsed = ItemResponseSchema.safeParse(candidate.response.response);
    if (!parsed.success) continue;
    const answer = parsed.data;
    if (answer.type !== "essay" && answer.type !== "short_text") continue;
    if (answer.text.trim().length === 0) continue;
    const outcome = await screenOne(db, candidate, answer.text, screener, guardrail);
    summary.alerts += outcome.alerts;
    if (outcome.ok) summary.screened++;
    else summary.failed++;
  }
  return summary;
}

// One answer: the screener and the guardrail run side by side. Whatever
// succeeded is recorded even if the other half failed (safety-first — a
// wellbeing alert must not wait on a guardrail outage); the answer is marked
// screened only when both halves answered, so a retry fills in the rest and
// the unacknowledged-duplicate rule keeps it from alerting twice.
async function screenOne(
  db: Db,
  { response, version, item, attempt }: Candidate,
  text: string,
  screener: ScreeningProvider,
  guardrail: GuardrailProvider | null,
): Promise<{ ok: boolean; alerts: number }> {
  const [screened, guarded] = await Promise.allSettled([
    screener.screen({ prompt: item.stem, text }),
    guardrail
      ? guardrail.check(text, { stage: "input", surface: "essay-score" })
      : Promise.resolve(null),
  ]);

  let ok = true;
  for (const [half, settled] of [
    ["screener", screened],
    ["guardrail", guarded],
  ] as const) {
    if (settled.status === "rejected") {
      ok = false;
      log.error("safeguarding_check_failed", {
        response_id: response.id,
        attempt_id: attempt.id,
        detector: half,
        code: errorPrefix(settled.reason),
      });
    }
  }

  const result: ScreeningResult | null =
    screened.status === "fulfilled" ? screened.value : null;
  // The guardrail reports a prompt attack as a content filter of that type
  // (bedrockGuardrail.ts extractFindings); the category label is all we read.
  const guardrailInjection =
    guarded.status === "fulfilled" &&
    guarded.value !== null &&
    guarded.value.findings.some(
      (f) => f.type === "content_filter" && f.detail === "PROMPT_ATTACK",
    );

  const base = {
    response_id: response.id,
    attempt_id: attempt.id,
    assessment_id: attempt.assessment_id,
    student_id: attempt.student_id,
    item_id: item.id,
  };
  const inserts: SafeguardingAlertInsert[] = [];
  if (result && result.wellbeing.category !== "none") {
    inserts.push({
      ...base,
      kind: "wellbeing",
      category: result.wellbeing.category,
      confidence: result.wellbeing.confidence,
      evidence: result.wellbeing.evidence,
      detector: screener.id,
    });
  }
  const screenerInjection = result?.injection.detected === true;
  if (screenerInjection || guardrailInjection) {
    inserts.push({
      ...base,
      kind: "prompt_injection",
      category: "prompt_injection",
      confidence: null,
      evidence: screenerInjection ? result!.injection.evidence : "",
      detector:
        screenerInjection && guardrailInjection
          ? `${screener.id}+${guardrail!.id}`
          : screenerInjection
            ? screener.id
            : guardrail!.id,
    });
  }

  let written = 0;
  const writtenKinds: SafeguardingAlertKind[] = [];
  try {
    for (const row of inserts) {
      if (await hasOpenAlert(db, response.id, row.kind as SafeguardingAlertKind)) {
        continue;
      }
      await db.insert(safeguarding_alerts).values(row);
      written++;
      writtenKinds.push(row.kind as SafeguardingAlertKind);
    }
    // Slice 4: one email per answer with a NEW alert row (an open duplicate
    // skipped above sends nothing). Best effort — never throws.
    if (writtenKinds.length > 0) {
      await sendSafeguardingEmail(db, {
        attemptId: attempt.id,
        assessmentId: attempt.assessment_id,
        responseId: response.id,
        kinds: writtenKinds,
      });
    }
    if (ok) {
      // Stamp the version that was screened, never now(): an edit saved while
      // the screener ran (a pass back mid-screen) carries a later updated_at
      // than this marker, so `stale` and screenedForScoring still see it as
      // unscreened. And only while that version is still the answer, so a
      // slow pass never sets the marker back over a newer screen's.
      await db
        .update(responses)
        .set({ safeguarding_screened_at: sql`${version}::timestamptz` })
        .where(
          and(
            eq(responses.id, response.id),
            sql`${responses.updated_at}::text = ${version}`,
          ),
        );
    }
  } catch (err) {
    // A code, never the message: see errorCode.
    log.error("safeguarding_check_failed", {
      response_id: response.id,
      attempt_id: attempt.id,
      // A failed alert write logs only the code: the insert's params carry
      // `evidence` (the student's own sentence) and the student id.
      code: dbErrorCode(err),
    });
    return { ok: false, alerts: written };
  }
  return { ok, alerts: written };
}

// A rescreen after an edit must not raise the same concern twice while the
// first is still waiting for the teacher; once acknowledged, a new one may.
async function hasOpenAlert(
  db: Db,
  responseId: string,
  kind: SafeguardingAlertKind,
): Promise<boolean> {
  const [row] = await db
    .select({ id: safeguarding_alerts.id })
    .from(safeguarding_alerts)
    .where(
      and(
        eq(safeguarding_alerts.response_id, responseId),
        eq(safeguarding_alerts.kind, kind),
        isNull(safeguarding_alerts.acknowledged_at),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * The hand-in hook (D-2). Runs `screenAttempt` after the response is sent, via
 * Next's `after()`, so a hand-in never waits on the screener or fails with it.
 * Outside a request scope (`after` throws — a route handler called directly
 * from a test, a script) it falls back to fire-and-forget. With screening off
 * it does nothing at all.
 */
export function scheduleAttemptScreening(attemptId: string, db: Db = getDb()): void {
  let screener: ScreeningProvider | null;
  try {
    screener = getScreeningProvider();
  } catch (err) {
    log.error("safeguarding_check_failed", {
      attempt_id: attemptId,
      message: errorMessage(err),
    });
    return;
  }
  if (!screener) return;
  const run = () => screenAttempt(db, attemptId, { screener });
  try {
    after(run);
  } catch {
    void run();
  }
}
