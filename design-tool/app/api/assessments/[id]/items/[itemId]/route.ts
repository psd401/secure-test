import { NextResponse } from "next/server";
import { and, eq, gt, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { assessments, item_sets, items, responses } from "@/db/schema";
import { requireStaff } from "@/lib/api/requireSession";
import { isAnswerKeyOnlyPatch, requireDraftStatus } from "@/lib/api/requireDraft";
import { itemConfigForWrite, parseItemBody, pointsNotAllowedResponse, wantsEmptyStem } from "@/lib/api/items";
import { lockAssessmentForPoints } from "@/lib/api/competencyLock";
import { isNewAuthoringEnabled } from "@/lib/authoring/flag";
import { rejectUnownedRubricId } from "@/lib/api/rubrics";
import { UUID_RE } from "@/lib/uuid";
import { authorizeAssessment, notFoundResponse, type AccessIntent } from "@/lib/api/access";
import type { SessionPayload } from "@/lib/auth/session";
import { JSON_BODY_LIMITS, readJsonBody } from "@/lib/api/jsonBody";
import { captureItemSnapshot } from "@/lib/authoring/itemHistory";

// DELETE's position collapse moves rows out of the live range first; the same
// offset as the reorder route's two-pass write.
const COLLAPSE_OFFSET = 1_000_000;

interface RouteContext {
  params: Promise<{ id: string; itemId: string }>;
}

/**
 * Authorize the parent assessment, then load the item inside it.
 *
 * The join this used to do carried the owner check in its select; `authorize*`
 * (docs/access-model-design.md, D-3) owns that question now, so what is left is
 * a plain scoped read plus the parent's status for the publish lock. An item id
 * that does not sit in this assessment is a 404, exactly as before.
 */
async function loadItemInAssessment(
  assessmentId: string,
  itemId: string,
  session: SessionPayload,
  intent: AccessIntent,
) {
  const db = getDb();
  const access = await authorizeAssessment(db, session, assessmentId, "edit", intent);
  if (!access.ok) return { ok: false as const, response: access.response };
  const [item] = await db
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.assessment_id, assessmentId)))
    .limit(1);
  if (!item) return { ok: false as const, response: notFoundResponse() };
  return {
    ok: true as const,
    item,
    parentStatus: access.assessment.status,
    competency: access.assessment.competency_pass_min_points != null,
  };
}

export async function GET(_req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id, itemId } = await ctx.params;
  if (!UUID_RE.test(id) || !UUID_RE.test(itemId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  const owned = await loadItemInAssessment(id, itemId, auth.session, "read");
  if (!owned.ok) return owned.response;
  return NextResponse.json({ item: owned.item });
}

export async function PATCH(req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id, itemId } = await ctx.params;
  if (!UUID_RE.test(id) || !UUID_RE.test(itemId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  let body;
  const bodyRead = await readJsonBody(req, JSON_BODY_LIMITS.default);
  if (!bodyRead.ok) return bodyRead.response;
  // R-12: the new editor allows an empty stem and an in-place type change (R-6).
  let newAuthoring: boolean | null = null;
  const flagOn = async () => (newAuthoring ??= await isNewAuthoringEnabled(getDb(), auth.session));
  try {
    const raw = bodyRead.parse();
    body = parseItemBody(raw, { allowEmptyStem: wantsEmptyStem(raw) && (await flagOn()) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "invalid_body";
    return NextResponse.json(
      { ok: false, error: "invalid_body", detail: message },
      { status: 400 },
    );
  }
  const owned = await loadItemInAssessment(id, itemId, auth.session, "write");
  if (!owned.ok) return owned.response;
  const typeChanged = body.type !== owned.item.type;
  if (typeChanged && !(await flagOn())) {
    return NextResponse.json(
      { ok: false, error: "type_change_not_supported" },
      { status: 400 },
    );
  }
  // R-6: a type change is a draft-only edit (the publish lock below refuses
  // it, since it is never key-only), and is refused once students have
  // answered the question — their answers are in the old type's shape.
  if (typeChanged && owned.parentStatus === "draft") {
    const [answered] = await getDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(responses)
      .where(eq(responses.item_id, itemId));
    if ((answered?.n ?? 0) > 0) {
      return NextResponse.json({ ok: false, error: "type_change_has_responses" }, { status: 409 });
    }
  }
  // Publish lock (slice 19) with one door: answer-key-only edits
  // (2026-09-01, see isAnswerKeyOnlyPatch). Everything else still 409s.
  if (owned.parentStatus !== "draft" && !isAnswerKeyOnlyPatch(body, owned.item)) {
    return NextResponse.json(
      {
        ok: false,
        error: "assessment_published_editing_locked",
        hint:
          "While published, only the answer key (correct choice, correct answer, " +
          "hotspot region) and the standards tags can change. Set status: 'draft' on the parent " +
          "assessment for other edits.",
      },
      { status: 409 },
    );
  }

  // B1 D6: no point weights on a competency assessment.
  if (body.points != null && owned.competency) return pointsNotAllowedResponse();

  // Rubric library slice 3: an item may point at a rubric in the caller's
  // OWN library only.
  const rubricGuard = await rejectUnownedRubricId(
    body.type === "essay" ? body.rubric_id : null,
    auth.session,
  );
  if (rubricGuard) return rubricGuard;

  const db = getDb();
  // R-5 (docs/editor-redesign-design.md): the write and the history copy of
  // the content it replaces land together. `?restore=1` (the new editor's
  // History → Restore) always copies, so a restore can itself be undone.
  const restore = new URL(req.url).searchParams.get("restore") === "1";
  const updated = await db.transaction(async (tx) => {
    // B1 D6: re-decided under the assessment's row lock (lib/api/competencyLock.ts),
    // taken before the item's own lock — always assessment, then item.
    if (body.points != null && (await lockAssessmentForPoints(tx, id)) === true) return "competency" as const;
    // The content this write replaces, read under a row lock: two saves at
    // once (two open tabs) would otherwise share one "before", and the
    // history would miss the first save's version.
    const [before] = await tx.select().from(items).where(eq(items.id, itemId)).for("update");
    if (!before) return null;
    const [row] = await tx
      .update(items)
      .set({
        type: body.type,
        stem: body.stem,
        choices: body.choices,
        correct_choice_ids: body.correct_choice_ids,
        correct_answer: body.correct_answer ?? null,
        // A type change starts the config afresh: nothing the old type stored
        // (a scoring method it allowed, a rubric's provenance) carries over.
        config: itemConfigForWrite(body, typeChanged ? undefined : (owned.item.config ?? undefined)),
        // BG slice 2: omitted = keep the stored tags (a key-only PATCH from an
        // older caller must not wipe them); an array replaces them.
        ...(body.standards !== undefined ? { standards: body.standards } : {}),
        // B1: omitted = keep the stored weight; null = back to the natural max.
        // P-3 review nit: turning Unscored on clears a stored weight (an
        // unscored essay is worth 0, so a kept weight would only mislead).
        ...(body.type === "essay" && body.unscored === true
          ? { points: null }
          : body.points !== undefined
            ? { points: body.points }
            : {}),
        updated_at: new Date(),
      })
      .where(eq(items.id, itemId))
      .returning();
    if (!row) return null;
    await captureItemSnapshot(tx, before, row, { force: restore });
    return row;
  });
  if (updated === "competency") return pointsNotAllowedResponse();
  // Deleted between the access check and the write.
  if (!updated) return notFoundResponse();
  await db
    .update(assessments)
    .set({ updated_at: new Date() })
    .where(eq(assessments.id, id));
  return NextResponse.json({ item: updated });
}

export async function DELETE(_req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id, itemId } = await ctx.params;
  if (!UUID_RE.test(id) || !UUID_RE.test(itemId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  const owned = await loadItemInAssessment(id, itemId, auth.session, "write");
  if (!owned.ok) return owned.response;
  const lock = requireDraftStatus(owned.parentStatus);
  if (lock) return lock;
  const db = getDb();
  // Review fix (2026-08-14): responses.item_id and scores.response_id
  // cascade on delete — deleting an item that students have answered would
  // silently destroy their responses AND final scores (and the app's own
  // 409 hint steers teachers into published→draft→delete). Block it.
  const [respCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(responses)
    .where(eq(responses.item_id, itemId));
  if ((respCount?.n ?? 0) > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: "has_responses",
        hint:
          "Students have responded to this item; deleting it would destroy " +
          "their responses and scores, so deletion is blocked.",
      },
      { status: 409 },
    );
  }
  const removedPosition = owned.item.position;
  const setId = owned.item.item_set_id;
  await db.transaction(async (tx) => {
    await tx.delete(items).where(eq(items.id, itemId));
    // E5 slice 1: a set whose last question is gone is deleted with it
    // (James 2026-09-01: auto-delete, not a readiness gap). Removing a
    // middle question keeps the block contiguous — positions collapse below.
    if (setId) {
      const [left] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(items)
        .where(eq(items.item_set_id, setId));
      if ((left?.n ?? 0) === 0) await tx.delete(item_sets).where(eq(item_sets.id, setId));
    }
    // Collapse positions above the removed one so they remain contiguous.
    // Two passes, as the reorder route does (2026-12-09, prod 500 on
    // 12-08): the unique (assessment_id, position) is not deferrable, so it
    // is checked per row in the order the UPDATE visits rows — storage
    // order, which an edit can leave out of position order. A single
    // `position - 1` then lands a row on a position not yet vacated. Bump
    // the range clear of every live position first, then bring it back down.
    const above = and(eq(items.assessment_id, id), gt(items.position, removedPosition));
    await tx
      .update(items)
      .set({ position: sql`${items.position} + ${COLLAPSE_OFFSET}` })
      .where(above);
    await tx
      .update(items)
      .set({ position: sql`${items.position} - ${COLLAPSE_OFFSET + 1}` })
      .where(
        and(eq(items.assessment_id, id), gt(items.position, COLLAPSE_OFFSET)),
      );
    await tx
      .update(assessments)
      .set({ updated_at: new Date() })
      .where(eq(assessments.id, id));
  });
  return new NextResponse(null, { status: 204 });
}
