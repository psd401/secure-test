import { NextResponse } from "next/server";
import { and, count, eq, isNotNull, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { assessments, competency_assignments, items } from "@/db/schema";
import { requireStaff } from "@/lib/api/requireSession";
import { UUID_RE } from "@/lib/uuid";
import { authorizeAssessment, notFoundResponse } from "@/lib/api/access";
import { JSON_BODY_LIMITS, readJsonBody } from "@/lib/api/jsonBody";
import { lockAssessmentForPoints } from "@/lib/api/competencyLock";
import { isCompetencyAdmin } from "@/lib/auth/admin";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const CompetencyBody = z
  .object({
    pass_min_points_per_criterion: z.number().min(0).max(100),
  })
  .strict();

/**
 * Make this a competency assessment (docs/competency-assessment-design.md,
 * slice 1): `assigned_scope` becomes "district" and the pass rule is stored.
 * Sending it again changes the rule.
 *
 * A dedicated route rather than a PATCH field, for the reason `assigned_scope`
 * was kept off the authoring API: only Assessment staff (D-14,
 * `COMPETENCY_ADMIN_EMAILS`) may hand an assessment down from the district,
 * and only on an assessment they own — a listed person cannot claim someone
 * else's test, and an owner who is not listed cannot mark their own. A
 * session not on the list gets a 404, as the admin-only grants API does.
 *
 * B1 (docs/point-weighting-design.md, D6): refused with 409
 * `items_have_points` while any question carries a point weight — the pass
 * rule reads rubric criterion points, and the item routes refuse a weight on
 * a competency assessment, so the two must not meet. Both sides decide under
 * the assessment's row lock (lib/api/competencyLock.ts), so two concurrent
 * requests cannot both succeed.
 */
export async function PUT(req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  if (!isCompetencyAdmin(auth.session)) return notFoundResponse();
  const bodyRead = await readJsonBody(req, JSON_BODY_LIMITS.default);
  if (!bodyRead.ok) return bodyRead.response;
  let raw: unknown = null;
  try {
    raw = bodyRead.parse();
  } catch {
    // Malformed JSON falls through to the schema's refusal below.
  }
  const parsed = CompetencyBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 });
  }
  const db = getDb();
  const access = await authorizeAssessment(db, auth.session, id, "own", "write");
  if (!access.ok) return access.response;

  // B1 D6: decided under the assessment's row lock, the same lock a weighted
  // item save takes (lib/api/competencyLock.ts), so a concurrent save either
  // commits first and is seen here, or waits and then sees this conversion.
  const outcome = await db.transaction(async (tx) => {
    if ((await lockAssessmentForPoints(tx, id)) === null) return { kind: "gone" as const };
    const weighted = await tx
      .select({ position: items.position })
      .from(items)
      .where(and(eq(items.assessment_id, id), isNotNull(items.points)))
      .orderBy(items.position);
    if (weighted.length > 0) {
      return { kind: "weighted" as const, questions: weighted.map((w) => w.position + 1) };
    }
    const [row] = await tx
      .update(assessments)
      .set({
        assigned_scope: "district",
        competency_pass_min_points: parsed.data.pass_min_points_per_criterion,
        updated_at: new Date(),
      })
      .where(eq(assessments.id, id))
      .returning();
    return { kind: "ok" as const, row: row! };
  });
  if (outcome.kind === "gone") return notFoundResponse();
  if (outcome.kind === "weighted") {
    return NextResponse.json(
      {
        ok: false,
        error: "items_have_points",
        questions: outcome.questions,
        hint: "Clear Points on these questions first: a competency assessment scores on rubric points.",
      },
      { status: 409 },
    );
  }
  const updated = outcome.row;
  return NextResponse.json({ assessment: updated });
}

/**
 * Turn a competency assessment back into a teacher's own test (James
 * 2026-12-02, 2.1/2.2): `assigned_scope` returns to "teacher" and the pass
 * rule is cleared. Same door as PUT — Assessment staff, on an assessment they
 * own.
 *
 * Refused with 409 `has_live_assignments` while any case is not withdrawn:
 * delivery on a district assessment is filtered to the student's assigned
 * option, so a live case would quietly turn into "every option, to anyone in
 * the teacher's sections". Withdrawn cases stay as the record (D-21) and do
 * not block. Decided under the assessment's row lock, which every
 * assignment insert also takes before re-reading the scope
 * (lockDistrictAssessment, PR #298 review): an assignment either commits
 * first and is counted here, or waits and is then refused as not district.
 *
 * The count has no roster join, and needs none: competency_assignments.
 * student_ps_id references roster_students.ps_id (no cascade), so a case's
 * roster row cannot be deleted — the nightly sync only marks it inactive —
 * and the Assignments page, which joins the roster without an is_active
 * filter, lists every case this counts.
 */
export async function DELETE(_req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  if (!isCompetencyAdmin(auth.session)) return notFoundResponse();
  const db = getDb();
  const access = await authorizeAssessment(db, auth.session, id, "own", "write");
  if (!access.ok) return access.response;
  if (access.assessment.assigned_scope !== "district") {
    return NextResponse.json({ ok: false, error: "not_competency" }, { status: 409 });
  }

  const outcome = await db.transaction(async (tx) => {
    if ((await lockAssessmentForPoints(tx, id)) === null) return { kind: "gone" as const };
    const [live] = await tx
      .select({ n: count() })
      .from(competency_assignments)
      .where(and(eq(competency_assignments.assessment_id, id), ne(competency_assignments.status, "withdrawn")));
    if ((live?.n ?? 0) > 0) return { kind: "live" as const, n: live!.n };
    const [row] = await tx
      .update(assessments)
      .set({ assigned_scope: "teacher", competency_pass_min_points: null, updated_at: new Date() })
      .where(eq(assessments.id, id))
      .returning();
    return { kind: "ok" as const, row: row! };
  });
  if (outcome.kind === "gone") return notFoundResponse();
  if (outcome.kind === "live") {
    return NextResponse.json(
      {
        ok: false,
        error: "has_live_assignments",
        live_assignments: outcome.n,
        hint: "Withdraw every assignment on this assessment first.",
      },
      { status: 409 },
    );
  }
  return NextResponse.json({ assessment: outcome.row });
}
