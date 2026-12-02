/**
 * B1 D6 (docs/point-weighting-design.md): a point weight and a competency
 * assessment must never meet. Both writes that could bring them together —
 * a weighted item save, and `PUT /api/assessments/:id/competency` — take the
 * assessment row's lock (`FOR UPDATE`) first and decide inside the same
 * transaction, so under READ COMMITTED whichever commits second sees the
 * other's write (each later statement takes a fresh snapshot) and refuses.
 * A plain read before the transaction cannot: two concurrent requests would
 * both see the old state and both commit.
 *
 * `FOR UPDATE` rather than `FOR SHARE`: the item routes go on to update the
 * same assessment row (`updated_at`), and two SHARE holders upgrading would
 * deadlock. Taken only when a weight is being written, so ordinary saves are
 * unaffected. Lock order is always assessment, then item.
 */

import { eq } from "drizzle-orm";
import type { getDb } from "@/db/client";
import { assessments } from "@/db/schema";

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** Lock the assessment row; true when it is a competency assessment, null when it is gone. */
export async function lockAssessmentForPoints(tx: Tx, assessmentId: string): Promise<boolean | null> {
  const [row] = await tx
    .select({ competency: assessments.competency_pass_min_points })
    .from(assessments)
    .where(eq(assessments.id, assessmentId))
    .for("update");
  if (!row) return null;
  return row.competency !== null;
}

/**
 * CBA hub review (PR #298): the same row lock, for the writes that create a
 * competency assignment (POST …/competency/assignments, and Switch option's
 * new case). `DELETE /api/assessments/:id/competency` takes this lock, counts
 * the live cases and flips the scope back to "teacher" in one transaction; an
 * assignment insert that takes the lock first and re-reads the scope inside
 * its own transaction either commits before that count (and is counted, so
 * Turn off is refused) or waits and then sees "teacher" and is refused. A
 * scope read before the transaction (authorizeCompetency) cannot close that
 * window. True while the assessment is still a district one.
 */
export async function lockDistrictAssessment(tx: Tx, assessmentId: string): Promise<boolean> {
  const [row] = await tx
    .select({ scope: assessments.assigned_scope })
    .from(assessments)
    .where(eq(assessments.id, assessmentId))
    .for("update");
  return row?.scope === "district";
}
