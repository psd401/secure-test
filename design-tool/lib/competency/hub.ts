import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import type { getDb } from "@/db/client";
import { assessments, competency_assignments, roster_students } from "@/db/schema";
import type { SessionPayload } from "@/lib/auth/session";
import type { CompetencyResult } from "@/lib/scoring/competencyResult";
import { studentDisplayName } from "@/lib/roster/teacherRoster";
import { authorizeCompetency, competencyOptions } from "./assignments";
import { loadCaseStates } from "./caseState";

type Db = ReturnType<typeof getDb>;

export interface HubTask {
  id: string;
  name: string;
  published: boolean;
  /** Cases that are not withdrawn. */
  active: number;
  /** Cases scored and waiting for Release (a re-score after a release counts). */
  ready: number;
}

export interface HubReadyCase {
  assignment_id: string;
  assessment_id: string;
  assessment_name: string;
  student_name: string;
  grade: string | null;
  option_label: string;
  result: CompetencyResult;
  attempt_id: string | null;
  /** True when an earlier result was released and the score has changed since. */
  rerelease: boolean;
}

export interface CompetencyHub {
  tasks: HubTask[];
  ready: HubReadyCase[];
}

/**
 * Assessment staff's hub (/dashboard/competency): every district assessment
 * they can work (authorizeCompetency — on the list AND able to edit it), with
 * its case counts, and every case across them that is scored and waiting for
 * Release (D-10: released one at a time, after review). The page checks
 * isCompetencyAdmin first; the `schools === null` filter below also keeps a
 * counselor's school-scoped access (slice 8) out of the hub.
 */
export async function loadCompetencyHub(db: Db, session: SessionPayload): Promise<CompetencyHub> {
  const rows = await db
    .select({ id: assessments.id })
    .from(assessments)
    .where(and(eq(assessments.assigned_scope, "district"), isNull(assessments.archived_at)))
    .orderBy(asc(assessments.name));

  const tasks: HubTask[] = [];
  const ready: HubReadyCase[] = [];
  for (const { id } of rows) {
    const access = await authorizeCompetency(db, session, id, "read");
    if (!access.ok || access.schools !== null) continue;
    const assessment = access.assessment;
    const cases = await db
      .select({ a: competency_assignments, s: roster_students })
      .from(competency_assignments)
      .innerJoin(roster_students, eq(roster_students.ps_id, competency_assignments.student_ps_id))
      .where(
        and(
          eq(competency_assignments.assessment_id, id),
          ne(competency_assignments.status, "withdrawn"),
        ),
      )
      .orderBy(desc(competency_assignments.created_at));
    const states = await loadCaseStates(
      db,
      assessment,
      cases.map((c) => c.a),
    );
    const labelOf = new Map((await competencyOptions(db, id)).map((o) => [o.item_set_id, o.label]));
    let readyHere = 0;
    for (const { a, s } of cases) {
      const state = states.get(a.id);
      if (state?.status !== "scored" || !state.result) continue;
      readyHere += 1;
      ready.push({
        assignment_id: a.id,
        assessment_id: id,
        assessment_name: assessment.name,
        student_name: studentDisplayName(s),
        grade: s.grade,
        option_label: labelOf.get(a.item_set_id) ?? "Option",
        result: state.result,
        attempt_id: state.attempt_id,
        rerelease: a.released_at !== null,
      });
    }
    tasks.push({
      id,
      name: assessment.name,
      published: assessment.status === "published",
      active: cases.length,
      ready: readyHere,
    });
  }
  return { tasks, ready };
}
