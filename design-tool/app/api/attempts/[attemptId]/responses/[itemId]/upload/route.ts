import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { requireStudentOrPractice } from "@/lib/api/requireSession";
import {
  alreadySubmitted,
  attemptAcceptsWrites,
  loadItemForAttempt,
  loadOwnAttempt,
  notFound,
} from "@/lib/api/studentAttempt";
import { refuseIfPastDeadline } from "@/lib/api/attemptDeadline";
import { tickForWrite } from "@/lib/api/workingClock";
import { refuseIfLocked } from "@/lib/api/correctionLocks";
import { refuseIfSittingOver } from "@/lib/api/sittingOver";
import {
  UPLOAD_MAX_BYTES,
  loadUploadForItem,
  markUploadComplete,
} from "@/lib/api/responseUploads";
import { getStorageProviderById } from "@/lib/storage/provider";
import { readBodyWithin } from "@/lib/api/jsonBody";
import { UUID_RE } from "@/lib/uuid";

interface RouteContext {
  params: Promise<{ attemptId: string; itemId: string }>;
}

/**
 * Slice 65: the fallback upload target for backends that cannot presign
 * (local-fs in development). The bytes come through this app instead of going
 * straight to object storage.
 *
 * Everything the presigned path gets from the signature has to be enforced here
 * by hand — ownership of the slot, the declared content type, and the size cap
 * — because there is no signature to lean on.
 */
export async function PUT(req: Request, ctx: RouteContext) {
  // The shipped client's drawing-upload PUT carries the bearer but not
  // `X-SecureTest-Version` (APIClient.uploadBytes); production uploads go to
  // S3 and never reach this route. The upload slot it names was minted on a
  // version-checked request.
  const auth = await requireStudentOrPractice({ versionHeaderOptional: true });
  if (!auth.ok) return auth.response;

  const { attemptId, itemId } = await ctx.params;
  if (!UUID_RE.test(attemptId) || !UUID_RE.test(itemId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  const uploadId = new URL(req.url).searchParams.get("upload_id");
  if (!uploadId || !UUID_RE.test(uploadId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }

  const db = getDb();
  const access = await loadOwnAttempt(db, attemptId, auth.session);
  if (!access.ok) return access.response;
  if (!attemptAcceptsWrites(access.attempt)) return alreadySubmitted();
  // D-1..D-3: a canvas whose bytes arrive after the teacher pressed Close
  // does not land either. No grace (D-3).
  const closed = await refuseIfSittingOver(db, access.attempt);
  if (closed) return closed;
  // D-4: the drawing-slot completion is a write like any other — a canvas
  // finished after time is up does not land.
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

  const registered = await loadUploadForItem(db, access.attempt, item, uploadId);
  if (!registered) return notFound();
  // Security scan 2026-12-01, F11: write-once, like the presigned S3 PUT
  // (`IfNoneMatch: "*"`). A slot that already holds bytes is never replaced:
  // the answer that names it may already be handed in.
  if (registered.status === "complete") {
    return NextResponse.json({ ok: false, error: "upload_already_complete" }, { status: 409 });
  }

  // The cap is applied while the bytes arrive (SEC-08), not after buffering
  // them: on this path there is no signature holding the client to its
  // declared size, and a Content-Length can be absent or false.
  const bytes = await readBodyWithin(req, UPLOAD_MAX_BYTES);
  if (bytes === null) {
    return NextResponse.json({ ok: false, error: "upload_too_large" }, { status: 413 });
  }
  if (bytes.byteLength === 0) {
    return NextResponse.json({ ok: false, error: "empty_upload" }, { status: 400 });
  }

  const provider = getStorageProviderById(registered.storage_provider);
  await provider.put({
    id: registered.storage_key,
    bytes,
    content_type: registered.content_type,
  });
  await markUploadComplete(db, registered.id);

  return NextResponse.json({ ok: true, upload_id: registered.id });
}
