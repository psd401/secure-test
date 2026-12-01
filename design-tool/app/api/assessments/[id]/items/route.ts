import { NextResponse } from "next/server";
import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { assessments, items } from "@/db/schema";
import { requireStaff } from "@/lib/api/requireSession";
import { requireDraft } from "@/lib/api/requireDraft";
import { itemConfigForWrite, parseItemBody, pointsNotAllowedResponse, wantsEmptyStem } from "@/lib/api/items";
import { lockAssessmentForPoints } from "@/lib/api/competencyLock";
import { isNewAuthoringEnabled } from "@/lib/authoring/flag";
import { rejectUnownedRubricId } from "@/lib/api/rubrics";
import { UUID_RE } from "@/lib/uuid";
import { authorizeAssessment } from "@/lib/api/access";
import { loadItemSetsInOrder } from "@/lib/api/itemSets";
import { JSON_BODY_LIMITS, readJsonBody } from "@/lib/api/jsonBody";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  const access = await authorizeAssessment(getDb(), auth.session, id, "edit", "read");
  if (!access.ok) return access.response;
  const db = getDb();
  const rows = await db
    .select()
    .from(items)
    .where(eq(items.assessment_id, id))
    .orderBy(asc(items.position));
  // E5 slice 1: the sets ride along so the editor loads both in one call;
  // each row carries its item_set_id.
  return NextResponse.json({ items: rows, item_sets: await loadItemSetsInOrder(id) });
}

export async function POST(req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  let body;
  const bodyRead = await readJsonBody(req, JSON_BODY_LIMITS.default);
  if (!bodyRead.ok) return bodyRead.response;
  try {
    const raw = bodyRead.parse();
    // R-6: the new editor's questions start empty (parseItemBody).
    const allowEmptyStem = wantsEmptyStem(raw) && (await isNewAuthoringEnabled(getDb(), auth.session));
    body = parseItemBody(raw, { allowEmptyStem });
  } catch (err) {
    const message = err instanceof Error ? err.message : "invalid_body";
    return NextResponse.json(
      { ok: false, error: "invalid_body", detail: message },
      { status: 400 },
    );
  }
  const access = await authorizeAssessment(getDb(), auth.session, id, "edit", "write");
  if (!access.ok) return access.response;
  const draftGuard = requireDraft(access.assessment);
  if (draftGuard) return draftGuard;
  // B1 D6: no point weights on a competency assessment. The early read is a
  // fast refusal; the decision is re-made under the assessment's row lock
  // inside the write's transaction (lib/api/competencyLock.ts).
  if (body.points != null && access.assessment.competency_pass_min_points != null) {
    return pointsNotAllowedResponse();
  }
  // Rubric library slice 3: an item may point at a rubric in the caller's
  // OWN library only.
  const rubricGuard = await rejectUnownedRubricId(
    body.type === "essay" ? body.rubric_id : null,
    auth.session,
  );
  if (rubricGuard) return rubricGuard;

  const db = getDb();
  const inserted = await db.transaction(async (tx) => {
    if (body.points != null && (await lockAssessmentForPoints(tx, id)) === true) return "competency" as const;
    const [last] = await tx
      .select({ position: items.position })
      .from(items)
      .where(eq(items.assessment_id, id))
      .orderBy(desc(items.position))
      .limit(1);
    const nextPos = (last?.position ?? -1) + 1;
    const [row] = await tx
      .insert(items)
      .values({
        assessment_id: id,
        position: nextPos,
        type: body.type,
        stem: body.stem,
        choices: body.choices,
        correct_choice_ids: body.correct_choice_ids,
        correct_answer: body.correct_answer ?? null,
        config: itemConfigForWrite(body),
        standards: body.standards ?? [],
        // P-3 review nit: an unscored essay never stores a weight (it is worth 0).
        points: body.type === "essay" && body.unscored === true ? null : (body.points ?? null),
      })
      .returning();
    await tx
      .update(assessments)
      .set({ updated_at: new Date() })
      .where(and(eq(assessments.id, id)));
    return row;
  });

  if (inserted === "competency") return pointsNotAllowedResponse();
  return NextResponse.json({ item: inserted }, { status: 201 });
}
