import { and, asc, eq, isNotNull, min, ne } from "drizzle-orm";
import type { NextResponse } from "next/server";
import type { getDb } from "@/db/client";
import {
  assessments,
  competency_assignments,
  item_sets,
  items,
  type AssessmentRow,
  type CompetencyAssignmentStatus,
} from "@/db/schema";
import { authorizeAssessment, notFoundResponse } from "@/lib/api/access";
import { isCompetencyAdmin } from "@/lib/auth/admin";
import type { SessionPayload } from "@/lib/auth/session";
import { UUID_RE } from "@/lib/uuid";
import { schoolGrantSchools } from "@/lib/competency/schoolGrants";

type Db = ReturnType<typeof getDb>;

/**
 * Competency assignments (docs/competency-assessment-design.md, slice 2): the
 * one gate, the status machine and the option labels the routes and the
 * Assignments page share.
 */

/**
 * Where each STORED status may go next. Slice 6 (James 6.1) settled what is
 * stored: the milestones a person or a join writes — assigned, in progress
 * (first join, slice 4), released (Assessment's review, slice 6) and
 * withdrawn (a switch of option is a withdrawal plus a new assignment,
 * D-18). Handed in and Scored are read from the attempt and the final score
 * (lib/competency/caseState.ts) and never written, so they go nowhere here.
 * Released may be released again: a passed-back case that is rescored is
 * re-released with its new result. Withdrawn is final.
 */
export const ASSIGNMENT_TRANSITIONS: Record<CompetencyAssignmentStatus, readonly CompetencyAssignmentStatus[]> = {
  assigned: ["in_progress", "released", "withdrawn"],
  in_progress: ["released", "withdrawn"],
  handed_in: [],
  scored: [],
  released: ["released", "withdrawn"],
  withdrawn: [],
};

export function canTransition(from: CompetencyAssignmentStatus, to: CompetencyAssignmentStatus): boolean {
  return ASSIGNMENT_TRANSITIONS[from].includes(to);
}

export type CompetencyAccess =
  | {
      ok: true;
      assessment: AssessmentRow;
      /**
       * Null for Assessment staff, who work every case. For a counselor
       * (slice 8) the schools whose students they may see and assign — every
       * route filters by it, and Release stays Assessment's.
       */
      schools: string[] | null;
    }
  | { ok: false; response: NextResponse };

/**
 * Who works the cases on a district assessment, every refusal the same 404
 * so the route does not say which part failed:
 *
 *   - Assessment staff (D-14, `COMPETENCY_ADMIN_EMAILS`) who can edit it —
 *     `edit` rather than `own` lets a second listed person in once the owner
 *     shares it. Every case.
 *   - A counselor (slice 8, D-8): a live `school` grant at `run`. Only that
 *     school's students, on any district assessment that is not archived; no
 *     level on the assessment itself, so its items, results and scoring stay
 *     shut.
 *
 * A co-author not on the list, or anyone on a teacher's own assessment, gets
 * neither.
 */
export async function authorizeCompetency(
  db: Db,
  session: SessionPayload,
  assessmentId: string,
  intent: "read" | "write",
): Promise<CompetencyAccess> {
  if (isCompetencyAdmin(session)) {
    const access = await authorizeAssessment(db, session, assessmentId, "edit", intent);
    if (!access.ok) return access;
    if (access.assessment.assigned_scope !== "district") {
      return { ok: false, response: notFoundResponse() };
    }
    return { ok: true, assessment: access.assessment, schools: null };
  }
  if (!UUID_RE.test(assessmentId)) return { ok: false, response: notFoundResponse() };
  const schools = await schoolGrantSchools(db, session.email, "run");
  if (schools.length === 0) return { ok: false, response: notFoundResponse() };
  const [assessment] = await db.select().from(assessments).where(eq(assessments.id, assessmentId)).limit(1);
  if (!assessment || assessment.assigned_scope !== "district" || assessment.archived_at !== null) {
    return { ok: false, response: notFoundResponse() };
  }
  return { ok: true, assessment, schools };
}

export interface CompetencyOption {
  item_set_id: string;
  label: string;
}

const OPTION_TITLE_MAX = 120;

/**
 * An option's title: the first line of its introduction with emphasis marks
 * and a leading "Option N:" removed (the number is added back from the
 * option's place). Empty when the introduction is empty. An introduction
 * that opens with prose rather than a title line gives that sentence, cut at
 * 120 characters with an ellipsis.
 */
export function optionTitle(stimulus: string): string {
  const line = stimulus.split("\n").map((l) => l.trim()).find((l) => l.length > 0) ?? "";
  const plain = line
    .replace(/\*\*/g, "")
    .replace(/^#+\s*/, "")
    .replace(/^option\s+\d+\s*[:.\-–—]\s*/i, "")
    .trim();
  return plain.length > OPTION_TITLE_MAX ? `${plain.slice(0, OPTION_TITLE_MAX - 1).trimEnd()}…` : plain;
}

export interface OptionSetRow {
  id: string;
  stimulus_text: string;
  sources: { label?: string }[];
  /** The smallest position of the set's questions; null when it has none. */
  first_position: number | null;
}

/**
 * Options in the order the student and the editor see them — by where each
 * set's questions sit in the test — labelled "Option N" plus the option's
 * title (the first line of its introduction), else its first source's label.
 * The title wins on purpose: with several sources per option the first
 * source is a document, not the option (the first imported CBAs showed
 * "Source 1: <document>" as the option's name), and the introduction is
 * where an option's name is written.
 * Rows arrive in creation order, which breaks ties and places sets that have
 * no questions last. (Ordering by creation alone numbered an imported test's
 * options at random: an import creates them all in one statement.)
 */
export function orderAndLabelOptions(rows: readonly OptionSetRow[]): CompetencyOption[] {
  const ordered = rows
    .map((r, i) => ({ r, i }))
    .sort((x, y) => {
      const px = x.r.first_position ?? Number.POSITIVE_INFINITY;
      const py = y.r.first_position ?? Number.POSITIVE_INFINITY;
      return px === py ? x.i - y.i : px - py;
    })
    .map(({ r }) => r);
  return ordered.map((s, i) => {
    const name = optionTitle(s.stimulus_text) || s.sources[0]?.label?.trim() || "";
    return { item_set_id: s.id, label: name ? `Option ${i + 1}: ${name}` : `Option ${i + 1}` };
  });
}

/** The assessment's options, ordered and labelled by orderAndLabelOptions. */
export async function competencyOptions(db: Db, assessmentId: string): Promise<CompetencyOption[]> {
  const sets = await db
    .select({ id: item_sets.id, stimulus_text: item_sets.stimulus_text, sources: item_sets.sources })
    .from(item_sets)
    .where(eq(item_sets.assessment_id, assessmentId))
    .orderBy(asc(item_sets.created_at), asc(item_sets.id));
  const positions = await db
    .select({ set: items.item_set_id, first: min(items.position) })
    .from(items)
    .where(and(eq(items.assessment_id, assessmentId), isNotNull(items.item_set_id)))
    .groupBy(items.item_set_id);
  const firstBySet = new Map(positions.map((p) => [p.set, p.first] as const));
  return orderAndLabelOptions(
    sets.map((s) => ({ ...s, first_position: firstBySet.get(s.id) ?? null })),
  );
}

/** True when the set is one of this assessment's options. */
export async function isOptionOf(db: Db, assessmentId: string, itemSetId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: item_sets.id })
    .from(item_sets)
    .where(and(eq(item_sets.id, itemSetId), eq(item_sets.assessment_id, assessmentId)))
    .limit(1);
  return Boolean(row);
}

/**
 * The student's live (not withdrawn) assignment on this assessment, or null —
 * what delivery filters the bundle by (slice 3). Keyed by the roster id: an
 * overlay student with none has no assignment.
 */
export async function liveAssignmentFor(
  db: Db,
  assessmentId: string,
  rosterPsId: string | null,
): Promise<{ id: string; item_set_id: string } | null> {
  if (!rosterPsId) return null;
  const [row] = await db
    .select({ id: competency_assignments.id, item_set_id: competency_assignments.item_set_id })
    .from(competency_assignments)
    .where(
      and(
        eq(competency_assignments.assessment_id, assessmentId),
        eq(competency_assignments.student_ps_id, rosterPsId),
        ne(competency_assignments.status, "withdrawn"),
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * Roster ids of the students on this assessment whose live assignment names
 * `proctorEmail` — the students a proctor may list in a sitting (slice 4).
 */
export async function proctoredStudentPsIds(
  db: Db,
  assessmentId: string,
  proctorEmail: string | null,
): Promise<Set<string>> {
  if (!proctorEmail) return new Set();
  const rows = await db
    .select({ ps: competency_assignments.student_ps_id })
    .from(competency_assignments)
    .where(
      and(
        eq(competency_assignments.assessment_id, assessmentId),
        eq(competency_assignments.proctor_email, proctorEmail),
        ne(competency_assignments.status, "withdrawn"),
      ),
    );
  return new Set(rows.map((r) => r.ps));
}

/**
 * The first join moves a case from assigned to in progress (slice 4). Only
 * from `assigned`, so a later join, or a case already further along, is
 * untouched; a no-op on anything that is not a district assignment.
 */
export async function markAssignmentStarted(db: Db, assessmentId: string, studentPsId: string): Promise<void> {
  await db
    .update(competency_assignments)
    .set({ status: "in_progress", updated_at: new Date() })
    .where(
      and(
        eq(competency_assignments.assessment_id, assessmentId),
        eq(competency_assignments.student_ps_id, studentPsId),
        eq(competency_assignments.status, "assigned"),
      ),
    );
}
