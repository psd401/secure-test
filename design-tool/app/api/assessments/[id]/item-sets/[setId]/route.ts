import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { assessments, competency_assignments, item_sets } from "@/db/schema";
import { requireStaff } from "@/lib/api/requireSession";
import { requireDraftStatus } from "@/lib/api/requireDraft";
import {
  UpdateItemSetBody,
  checkAnswerSources,
  checkSourceItem,
  loadItemSetForSession,
} from "@/lib/api/itemSets";
import { UUID_RE } from "@/lib/uuid";
import { JSON_BODY_LIMITS, readJsonBody } from "@/lib/api/jsonBody";

interface RouteContext {
  params: Promise<{ id: string; setId: string }>;
}

// E5 slice 1: stimulus text + layout. Locked after publish like a stem.
export async function PATCH(req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id, setId } = await ctx.params;
  if (!UUID_RE.test(id) || !UUID_RE.test(setId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  let body;
  const bodyRead = await readJsonBody(req, JSON_BODY_LIMITS.longText);
  if (!bodyRead.ok) return bodyRead.response;
  try {
    body = UpdateItemSetBody.parse(bodyRead.parse());
  } catch (err) {
    const message = err instanceof Error ? err.message : "invalid_body";
    return NextResponse.json(
      { ok: false, error: "invalid_body", detail: message },
      { status: 400 },
    );
  }
  const owned = await loadItemSetForSession(id, setId, auth.session, "own");
  if (!owned.ok) return owned.response;
  const lock = requireDraftStatus(owned.parentStatus);
  if (lock) return lock;

  const db = getDb();
  // E12 slice 1: a source question must be the owner's, an essay or
  // short-text question, and in another assessment.
  if (typeof body.source_item_id === "string") {
    const check = await checkSourceItem(db, body.source_item_id, auth.session, id);
    if (!check.ok) return NextResponse.json({ ok: false, error: check.error }, { status: check.status });
  }
  // CBA page flow: answer sources are essay / short-text questions of THIS
  // assessment.
  // An entry already stored whose question was since deleted or retyped is
  // dropped rather than refused, so a stimulus-only save never fails on it.
  let answerSources = body.answer_sources;
  if (answerSources !== undefined) {
    const check = await checkAnswerSources(db, id, answerSources, owned.set.answer_sources ?? []);
    if (!check.ok) return NextResponse.json({ ok: false, error: check.error }, { status: 400 });
    answerSources = check.kept;
  }
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(item_sets)
      .set({
        ...(body.stimulus_text !== undefined ? { stimulus_text: body.stimulus_text } : {}),
        // Multi-source stimulus slice 2: replace semantics, like the text —
        // the whole ordered list arrives or nothing changes.
        ...(body.sources !== undefined ? { sources: body.sources } : {}),
        ...(body.layout !== undefined ? { layout: body.layout } : {}),
        ...(body.source_item_id !== undefined ? { source_item_id: body.source_item_id } : {}),
        ...(answerSources !== undefined ? { answer_sources: answerSources } : {}),
        updated_at: new Date(),
      })
      .where(eq(item_sets.id, setId))
      .returning();
    await tx
      .update(assessments)
      .set({ updated_at: new Date() })
      .where(eq(assessments.id, id));
    return row;
  });
  return NextResponse.json({ item_set: updated });
}

// Deleting a set frees its items (items.item_set_id is SET NULL on delete);
// the questions themselves stay.
export async function DELETE(_req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id, setId } = await ctx.params;
  if (!UUID_RE.test(id) || !UUID_RE.test(setId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  const owned = await loadItemSetForSession(id, setId, auth.session, "own");
  if (!owned.ok) return owned.response;
  const lock = requireDraftStatus(owned.parentStatus);
  if (lock) return lock;

  const db = getDb();
  // CBA slice 2: an option a student has been assigned cannot be deleted —
  // the FK would refuse it with a 500 otherwise. F-9 (hand-run): two
  // refusals, because the way out differs: a LIVE assignment can be switched
  // (option_assigned); a withdrawn one is the record of what the student took
  // and keeps the option for good (option_in_record).
  const refs = await db
    .select({ status: competency_assignments.status })
    .from(competency_assignments)
    .where(eq(competency_assignments.item_set_id, setId));
  if (refs.length > 0) {
    const live = refs.some((r) => r.status !== "withdrawn");
    return NextResponse.json(
      { ok: false, error: live ? "option_assigned" : "option_in_record" },
      { status: 409 },
    );
  }
  await db.transaction(async (tx) => {
    await tx.delete(item_sets).where(eq(item_sets.id, setId));
    await tx
      .update(assessments)
      .set({ updated_at: new Date() })
      .where(eq(assessments.id, id));
  });
  return new NextResponse(null, { status: 204 });
}
