import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { requireStudentOrPractice } from "@/lib/api/requireSession";
import {
  alreadySubmitted,
  attemptAcceptsWrites,
  loadItemForAttempt,
  loadOwnAttempt,
  notFound,
} from "@/lib/api/studentAttempt";
import {
  TooManyUploadSlotsError,
  UPLOAD_MAX_BYTES,
  UploadTooLargeError,
  isAllowedUploadType,
  registerUpload,
} from "@/lib/api/responseUploads";
import { refuseIfPastDeadline } from "@/lib/api/attemptDeadline";
import { tickForWrite } from "@/lib/api/workingClock";
import { refuseIfLocked } from "@/lib/api/correctionLocks";
import { refuseIfSittingOver } from "@/lib/api/sittingOver";
import { UUID_RE } from "@/lib/uuid";
import { JSON_BODY_LIMITS, readJsonBody } from "@/lib/api/jsonBody";

interface RouteContext {
  params: Promise<{ attemptId: string; itemId: string }>;
}

const Body = z.object({
  content_type: z.string().min(1).max(128),
  // Declared up front so the size limit can be applied BEFORE a URL exists. A
  // presigned PUT can bind an exact Content-Length but not a maximum, and once
  // the URL is out the upload never passes through this app again.
  content_length: z.number().int().positive().max(UPLOAD_MAX_BYTES),
});

/**
 * Slice 65: hand the client somewhere to put a drawing.
 *
 * Returns a registry id plus an upload target. The target is a presigned S3 URL
 * where the backend supports one, and an authenticated route back through this
 * app where it does not — the client treats both the same, which is why the
 * response says `direct` rather than making it guess from the URL.
 */
export async function POST(req: Request, ctx: RouteContext) {
  const auth = await requireStudentOrPractice();
  if (!auth.ok) return auth.response;

  const { attemptId, itemId } = await ctx.params;
  if (!UUID_RE.test(attemptId) || !UUID_RE.test(itemId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }

  let body;
  const bodyRead = await readJsonBody(req, JSON_BODY_LIMITS.default);
  if (!bodyRead.ok) return bodyRead.response;
  try {
    body = Body.parse(bodyRead.parse());
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 });
  }
  if (!isAllowedUploadType(body.content_type)) {
    // The content type is signed into the upload URL and later served back to a
    // teacher, so the allowlist is where "image" stops meaning "any bytes the
    // client labelled".
    return NextResponse.json(
      { ok: false, error: "unsupported_content_type" },
      { status: 400 },
    );
  }

  const db = getDb();
  const access = await loadOwnAttempt(db, attemptId, auth.session);
  if (!access.ok) return access.response;
  if (!attemptAcceptsWrites(access.attempt)) return alreadySubmitted();
  // D-1..D-3 (docs/close-session-ends-attempts-design.md): no new upload slot
  // once the sitting is closed or expired. The completion route refuses as
  // well, but minting a presigned URL that can never be settled is worse than
  // saying no here — the client learns from the first request it makes.
  const closed = await refuseIfSittingOver(db, access.attempt);
  if (closed) return closed;
  // Security scan 2026-12-01, F51: the deadline and correction-lock guards
  // the sibling write routes make, in the same order. This route used to
  // skip them on the reasoning that a late slot could never be settled — but
  // on the presigned path the bytes go straight to S3 and land anyway.
  const clocked = await tickForWrite(db, access.attempt);
  if (!clocked.ok) return clocked.response;
  const expired = await refuseIfPastDeadline(db, clocked.judge);
  if (expired) return expired;
  const locked = refuseIfLocked(access.attempt, itemId);
  if (locked) return locked;

  const item = await loadItemForAttempt(db, access.attempt, itemId);
  if (!item) return notFound();
  if (item.type !== "drawing_upload") {
    return NextResponse.json(
      { ok: false, error: "item_does_not_take_uploads" },
      { status: 400 },
    );
  }

  try {
    const { uploadId, upload } = await registerUpload(
      db,
      access.attempt,
      item,
      body.content_type.trim().toLowerCase(),
      body.content_length,
    );
    return NextResponse.json(
      { upload_id: uploadId, upload, max_bytes: UPLOAD_MAX_BYTES },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof UploadTooLargeError) {
      return NextResponse.json({ ok: false, error: "upload_too_large" }, { status: 413 });
    }
    // F51: 429, not another 4xx — a retry later succeeds once expired slots
    // are reclaimed (within UPLOAD_URL_TTL_SECONDS).
    if (err instanceof TooManyUploadSlotsError) {
      return NextResponse.json({ ok: false, error: "too_many_uploads" }, { status: 429 });
    }
    throw err;
  }
}
