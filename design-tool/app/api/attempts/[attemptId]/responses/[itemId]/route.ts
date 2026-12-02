import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { ItemResponseSchema } from "@secure-test/schema";
import { getDb } from "@/db/client";
import { responses } from "@/db/schema";
import { requireStudentOrPractice } from "@/lib/api/requireSession";
import {
  alreadySubmitted,
  attemptAcceptsWrites,
  loadItemForAttempt,
  loadOwnAttempt,
  notFound,
  sealResponseIds,
  unsealResponseIds,
} from "@/lib/api/studentAttempt";
import { refuseIfPastDeadline } from "@/lib/api/attemptDeadline";
import { tickForWrite } from "@/lib/api/workingClock";
import { refuseIfLocked } from "@/lib/api/correctionLocks";
import { refuseIfSittingOver } from "@/lib/api/sittingOver";
import {
  loadUploadForItem,
  pruneSupersededUploads,
  settlePendingUpload,
} from "@/lib/api/responseUploads";
import { captureBeforeWrite } from "@/lib/api/answerHistory";
import { essayResponseForStorage } from "@/lib/richText/essayHtml";
import { UUID_RE } from "@/lib/uuid";
import { JSON_BODY_LIMITS, readJsonBody } from "@/lib/api/jsonBody";

interface RouteContext {
  params: Promise<{ attemptId: string; itemId: string }>;
}

const WriteBody = z.object({ response: ItemResponseSchema });

/**
 * Slice 61: the student response ingest.
 *
 * Until now `attempts`/`responses` were populated only by lib/dev/seedAttempts,
 * whose header says it is "the stand-in for the missing student app". These
 * routes are that app's half, and they carry the seeder's invariants across
 * rather than reinventing them:
 *
 *   - the payload is ItemResponseSchema.parse'd before insert, so a drifting
 *     client cannot plant a row the scoring code will later choke on;
 *   - `response.type` must EQUAL the answered item's type. The column is jsonb
 *     and enforces nothing, and a mismatch is silently unscoreable — an essay
 *     response on a multiple-choice item scores zero forever with no error
 *     anywhere.
 *
 * PUT rather than POST: answering the same item twice is the normal case, not a
 * conflict. The (attempt_id, item_id) unique constraint makes the upsert the
 * natural idempotency key, which is what `docs/plan.md` asks of the offline
 * retry path.
 */
export async function PUT(req: Request, ctx: RouteContext) {
  const auth = await requireStudentOrPractice();
  if (!auth.ok) return auth.response;

  const { attemptId, itemId } = await ctx.params;
  if (!UUID_RE.test(attemptId) || !UUID_RE.test(itemId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }

  let body;
  const bodyRead = await readJsonBody(req, JSON_BODY_LIMITS.longText);
  if (!bodyRead.ok) return bodyRead.response;
  try {
    body = WriteBody.parse(bodyRead.parse());
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 });
  }

  const db = getDb();
  const access = await loadOwnAttempt(db, attemptId, auth.session);
  if (!access.ok) return access.response;
  if (!attemptAcceptsWrites(access.attempt)) return alreadySubmitted();
  // D-1..D-3 (docs/close-session-ends-attempts-design.md): the teacher closed
  // the sitting, or the period ran out. No grace — this is the refusal the
  // client turns into "Your teacher ended the test session". Checked before
  // the deadline so a closed sitting says so even when time also ran out.
  const closed = await refuseIfSittingOver(db, access.attempt);
  if (closed) return closed;
  // D-4: once the attempt's time limit has run out (plus the grace that
  // covers an autosave already in flight at the buzzer) the server stops
  // taking answers, whatever the client believes. Assessments with no limit
  // never reach the 409.
  // Working-time clock: a write counts the time since the last tick, so a
  // client that never polls still uses up its time (security scan F20/F53),
  // and is refused while a rejoin waits for the teacher (F15/F17).
  const clocked = await tickForWrite(db, access.attempt);
  if (!clocked.ok) return clocked.response;
  const expired = await refuseIfPastDeadline(db, clocked.judge);
  if (expired) return expired;
  // U-25 slice 3 (D-8): a full-credit answer the reopened test locked.
  const locked = refuseIfLocked(access.attempt, itemId);
  if (locked) return locked;

  const item = await loadItemForAttempt(db, access.attempt, itemId);
  if (!item) return notFound();

  if (item.type !== body.response.type) {
    return NextResponse.json(
      { ok: false, error: "response_type_mismatch", item_type: item.type },
      { status: 400 },
    );
  }

  // Slice 65: a drawing response names an upload SLOT, and the slot must be one
  // the server minted for this exact (attempt, item) and actually received
  // bytes for. Without the scoped lookup a student could reference another
  // student's file; without the status check they could hand in an id for an
  // upload that never happened and have it look like an answer.
  if (body.response.type === "drawing_upload") {
    const registered = await loadUploadForItem(
      db,
      access.attempt,
      item,
      body.response.upload_id,
    );
    if (!registered) return notFound();
    // Finding 10.10: a direct (presigned) upload lands without telling this
    // app; ask the backend before calling the slot incomplete.
    const upload = await settlePendingUpload(db, registered);
    if (upload.status !== "complete") {
      return NextResponse.json(
        { ok: false, error: "upload_incomplete" },
        { status: 409 },
      );
    }
  }

  // Slice 64: match and order arrive carrying per-attempt opaque ids. Translate
  // before storing, so what lands in the column is the authoring ids the scoring
  // code compares against — the sealing is a delivery concern and must not leak
  // into the data model.
  const unsealed = unsealResponseIds(access.attempt.id, item, body.response);
  if (unsealed === null) {
    return NextResponse.json(
      { ok: false, error: "unknown_option_id" },
      { status: 400 },
    );
  }
  // RT slice 1 (docs/rich-text-essay-design.md, D-7): a formatted essay's
  // html is re-cleaned and its text derived from it here, before history or
  // the upsert see it; a plain essay drops any html the client sent.
  const stored = essayResponseForStorage(item, unsealed);
  // The caps above were checked on what the client sent, but a formatted
  // essay's stored html is the re-cleaned one (escaping and canonical tags can
  // grow it) and its text is derived from that html, not the text that was
  // checked. Check the schema again on what is about to be stored: a row that
  // fails it is dropped by every reader that parses it — safeguarding
  // screening included, which would skip the answer unscreened.
  if (!ItemResponseSchema.safeParse(stored).success) {
    return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 });
  }

  // Slice 73: a student who redraws leaves the previous file referenced by
  // nothing. Pruned here rather than by a sweep, because this is the only moment
  // anything knows which upload just stopped being the answer.
  if (stored.type === "drawing_upload") {
    await pruneSupersededUploads(db, access.attempt.id, item.id, stored.upload_id);
  }

  // Answer history (docs/answer-history-design.md, D-2): the value this write
  // replaces is kept first when the rule says so — same transaction, so a
  // failed upsert keeps no phantom version.
  let row;
  try {
    row = await db.transaction(async (tx) => {
      await captureBeforeWrite(tx, access.attempt.id, item, stored);
      const [written] = await tx
        .insert(responses)
        .values({ attempt_id: access.attempt.id, item_id: item.id, response: stored })
        .onConflictDoUpdate({
          target: [responses.attempt_id, responses.item_id],
          // Never backwards (F77): a save whose timestamp was taken earlier
          // but commits later (an offline retry waiting on the row lock)
          // would otherwise land at or under the screened-version marker
          // and never be screened.
          set: {
            response: stored,
            updated_at: sql`greatest(${new Date().toISOString()}::timestamptz, ${responses.updated_at} + interval '1 microsecond')`,
          },
        })
        .returning();
      return written;
    });
  } catch {
    // A failure is rethrown bare (the D-14 precedent in
    // lib/teacherFeedback/write.ts): Drizzle's `DrizzleQueryError` message
    // lists the query's params — the student's answer — and
    // lib/observability/serverError.ts logs and stores an unhandled error's
    // message and stack.
    throw new Error("student answer write failed");
  }

  // The stored row holds authoring ids; echoed as is, it would tell the
  // student which real id each sealed one they sent stands for — for match the
  // left and right sharing one are a correct pair, for order the ids number
  // the authored sequence. Re-seal before it leaves, as the bundle's
  // saved_responses does.
  return NextResponse.json({
    response: row && {
      ...row,
      response: sealResponseIds(access.attempt.id, item, row.response),
    },
  });
}

/**
 * Withdraw an answer.
 *
 * The client needs this: for multi-select, matching and hotspot items an
 * unanswered item is the ABSENCE of a response, and the wire schema requires at
 * least one id — so clearing every checkbox has nothing valid to send and the
 * renderer currently stays silent, leaving the previous answer standing. This
 * is the operation that actually clears it.
 *
 * Idempotent: deleting an answer that is not there returns 204, because the
 * caller's intent — no answer for this item — is satisfied either way.
 */
export async function DELETE(_req: Request, ctx: RouteContext) {
  const auth = await requireStudentOrPractice();
  if (!auth.ok) return auth.response;

  const { attemptId, itemId } = await ctx.params;
  if (!UUID_RE.test(attemptId) || !UUID_RE.test(itemId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }

  const db = getDb();
  const access = await loadOwnAttempt(db, attemptId, auth.session);
  if (!access.ok) return access.response;
  if (!attemptAcceptsWrites(access.attempt)) return alreadySubmitted();
  // D-1..D-3: withdrawing an answer is a write like any other — a closed or
  // expired sitting refuses it too.
  const closed = await refuseIfSittingOver(db, access.attempt);
  if (closed) return closed;
  // D-4: once the attempt's time limit has run out (plus the grace that
  // covers an autosave already in flight at the buzzer) the server stops
  // taking answers, whatever the client believes. Assessments with no limit
  // never reach the 409.
  // Working-time clock: a write counts the time since the last tick, so a
  // client that never polls still uses up its time (security scan F20/F53),
  // and is refused while a rejoin waits for the teacher (F15/F17).
  const clocked = await tickForWrite(db, access.attempt);
  if (!clocked.ok) return clocked.response;
  const expired = await refuseIfPastDeadline(db, clocked.judge);
  if (expired) return expired;
  // U-25 slice 3 (D-8): a full-credit answer the reopened test locked.
  const locked = refuseIfLocked(access.attempt, itemId);
  if (locked) return locked;

  const item = await loadItemForAttempt(db, access.attempt, itemId);
  if (!item) return notFound();

  // Answer history (D-2): a withdrawn text answer is always kept first.
  await db.transaction(async (tx) => {
    await captureBeforeWrite(tx, access.attempt.id, item, null);
    await tx
      .delete(responses)
      .where(
        and(eq(responses.attempt_id, access.attempt.id), eq(responses.item_id, item.id)),
      );
  });
  // Withdrawing a drawing takes its file with it. Keeping the bytes for an
  // answer the student explicitly retracted is the version of this nobody would
  // defend if asked.
  if (item.type === "drawing_upload") {
    await pruneSupersededUploads(db, access.attempt.id, item.id, null);
  }
  return new NextResponse(null, { status: 204 });
}
