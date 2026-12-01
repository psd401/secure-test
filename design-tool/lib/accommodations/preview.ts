import { and, eq, inArray, isNull, ne, or } from "drizzle-orm";
import {
  assessment_student_overrides,
  roster_enrollments,
  roster_students,
  student_accommodations,
  students,
  type AssessmentRow,
} from "@/db/schema";
import type { getDb } from "@/db/client";
import { explainAccommodations, isEnabledValue, type ToolSetting } from "@/lib/accommodations/effective";
import {
  coTeacherSourcesFor,
  sectionsTaughtForAssessment,
  teachersCurrentlyTeaching,
} from "@/lib/accommodations/coTeacherRecords";
import { configuredSectionsOf, ruleForSections } from "@/lib/accommodations/sections";
import { enrollmentIsCurrent, studentsInTeachersSections } from "@/lib/roster/queries";
import { assessmentOwner } from "@/lib/scoring/results";

type Db = ReturnType<typeof getDb>;

/**
 * U-16 (docs/roadmap-2026-09.md): "who gets what" on an assessment — every
 * student the rule has something to say about, worked out by the same
 * `explainAccommodations` the delivery route uses, in a fixed number of
 * queries rather than two per student.
 *
 * Population: the ASSESSMENT OWNER's overlay rows (delivery's tenant; practice
 * rows excluded) that carry a live accommodation record OR an exception on
 * this assessment. A student with neither gets nothing, so they are counted,
 * not listed: `others_count` is the owner's current class-list students
 * (roster) who get no tool. Null when the owner's email is unknown.
 *
 * U-17: co-teachers' records for the children they currently teach are
 * unioned in, owner first (the delivery rule), and a tool they supplied is
 * marked `from_record_of`. A child with only a co-teacher's record is listed
 * too — the join creates the owner's row with nothing on it.
 */
export interface PreviewTool {
  tool_id: string;
  value: string;
  /** Turned on by an exception rather than the record. */
  exception: boolean;
  construct_altering: boolean;
  /** U-17 (13.6): the co-teacher whose record supplied it; null when it came
   * from the owner's record or an exception. */
  from_record_of: string | null;
  /** U-18: a class-period grant supplied it. */
  from_section: boolean;
}

export interface PreviewStudent {
  student_id: string;
  name: string;
  ssid: string | null;
  roster_ps_id: string | null;
  tools: PreviewTool[];
  /** On the record, switched off by an exception on this assessment. */
  removed_by_exception: string[];
  /** On the record, not allowed on this assessment. */
  not_allowed: ToolSetting[];
}

export interface AccommodationsPreview {
  students: PreviewStudent[];
  others_count: number | null;
}

export async function buildAccommodationsPreview(
  db: Db,
  assessment: AssessmentRow,
  /** U-18: one class period — only its current students, under its rule. */
  opts: { section?: string | null } = {},
): Promise<AccommodationsPreview> {
  const section = opts.section ?? null;
  // U-17: co-teachers (D-2) whose records count for the children they
  // currently teach (13.1).
  const { granted, rosterOnly } = await coTeacherSourcesFor(db, assessment);
  const coEmails = [...new Set([...granted, ...rosterOnly])].sort();
  const rosterOnlySet = new Set(rosterOnly);
  const { ownerEmail } = await assessmentOwner(db, assessment.id);
  // A roster co-teacher never agreed to share their records, and shares only
  // some periods with the owner: their record is shown only for a child the
  // owner also currently teaches, never for one in their other periods.
  const ownerClassList =
    ownerEmail && (rosterOnly.length > 0 || !opts.section)
      ? new Set((await studentsInTeachersSections(db, ownerEmail)).map((r) => r.student.ps_id))
      : new Set<string>();

  const people = await db
    .select({
      id: students.id,
      name: students.name,
      ssid: students.ssid,
      roster_ps_id: students.roster_ps_id,
      owner_sub: students.owner_sub,
      owner_email: students.owner_email,
    })
    .from(students)
    .where(
      and(
        isNull(students.practice_for_sub),
        coEmails.length > 0
          ? or(
              eq(students.owner_sub, assessment.owner_sub),
              and(inArray(students.owner_email, coEmails), ne(students.owner_sub, assessment.owner_sub)),
            )
          : eq(students.owner_sub, assessment.owner_sub),
      ),
    );

  // A co-teacher's TIDE row is bound by SSID until the child joins one of
  // their own tests — tie it to the roster id through the roster's SSID.
  const unboundSsids = [
    ...new Set(
      people
        .filter((p) => p.owner_sub !== assessment.owner_sub && !p.roster_ps_id && p.ssid)
        .map((p) => p.ssid!),
    ),
  ];
  const psIdBySsid = new Map<string, string>();
  if (unboundSsids.length > 0) {
    const rows = await db
      .select({ ps_id: roster_students.ps_id, ssid: roster_students.ssid })
      .from(roster_students)
      .where(inArray(roster_students.ssid, unboundSsids));
    for (const r of rows) if (r.ssid) psIdBySsid.set(r.ssid, r.ps_id);
  }

  // One entry per child: the owner's row (if any) and the co-teachers' rows.
  type Person = (typeof people)[number];
  const children = new Map<
    string,
    { owner: Person | null; co: Person[]; psId: string | null; roster?: { name: string; ssid: string | null } }
  >();
  for (const p of people) {
    if (p.owner_sub === assessment.owner_sub) {
      const key = p.roster_ps_id ?? `row:${p.id}`;
      const entry = children.get(key) ?? { owner: null, co: [], psId: p.roster_ps_id };
      entry.owner = p;
      children.set(key, entry);
    } else {
      const psId = p.roster_ps_id ?? (p.ssid ? psIdBySsid.get(p.ssid) : undefined);
      if (!psId) continue; // cannot be tied to a child
      const entry = children.get(psId) ?? { owner: null, co: [], psId };
      entry.co.push(p);
      children.set(psId, entry);
    }
  }

  const grantSections = Object.entries(assessment.section_accommodations ?? {})
    .filter(([psId, c]) => c.grants.length > 0 && (!section || psId === section))
    .map(([psId]) => psId);
  // The class lists below are read only for students currently enrolled in a
  // period the owner or a co-teacher teaches: a period key is not proof that
  // anyone here teaches it (it may be stored from before that check, or have
  // left their roster), and the preview must not name a class nobody here
  // teaches. A taught student in such a period is still listed — delivery
  // still applies its grant to them.
  let taughtStudents: string[] = [];
  if (section || grantSections.length > 0) {
    const taughtSections = (await sectionsTaughtForAssessment(db, assessment)).map((s) => s.ps_id);
    if (taughtSections.length > 0) {
      taughtStudents = (
        await db
          .selectDistinct({ ps_id: roster_enrollments.student_ps_id })
          .from(roster_enrollments)
          .where(and(enrollmentIsCurrent, inArray(roster_enrollments.section_ps_id, taughtSections)))
      ).map((r) => r.ps_id);
    }
  }

  // U-18: with a period chosen, only its current students; without, each
  // child under their configured periods (D-8's no-sitting case).
  let sectionRoster: Set<string> | null = null;
  if (section) {
    sectionRoster = new Set(
      taughtStudents.length === 0
        ? []
        : (
            await db
              .select({ ps_id: roster_enrollments.student_ps_id })
              .from(roster_enrollments)
              .where(
                and(
                  enrollmentIsCurrent,
                  eq(roster_enrollments.section_ps_id, section),
                  inArray(roster_enrollments.student_ps_id, taughtStudents),
                ),
              )
          ).map((r) => r.ps_id),
    );
    for (const [key, child] of children) {
      if (!child.psId || !sectionRoster.has(child.psId)) children.delete(key);
    }
  }
  // A class-period grant reaches every student in the period, including those
  // with no record anywhere (the join creates the owner's row) — so those
  // periods' current (taught) students are listed too, named from the roster.
  if (grantSections.length > 0 && taughtStudents.length > 0) {
    const enrolled = await db
      .selectDistinct({
        ps_id: roster_students.ps_id,
        first: roster_students.first_name,
        last: roster_students.last_name,
        ssid: roster_students.ssid,
      })
      .from(roster_enrollments)
      .innerJoin(roster_students, eq(roster_students.ps_id, roster_enrollments.student_ps_id))
      .where(
        and(
          enrollmentIsCurrent,
          inArray(roster_enrollments.section_ps_id, grantSections),
          inArray(roster_enrollments.student_ps_id, taughtStudents),
        ),
      );
    for (const r of enrolled) {
      if (children.has(r.ps_id)) continue;
      children.set(r.ps_id, {
        owner: null,
        co: [],
        psId: r.ps_id,
        roster: { name: `${r.first} ${r.last}`.trim() || r.ps_id, ssid: r.ssid },
      });
    }
  }

  const psIds = [...children.values()].map((c) => c.psId).filter((x): x is string => !!x);
  const teaching = await teachersCurrentlyTeaching(db, coEmails, psIds);
  const sectionsByPs = section ? null : await configuredSectionsOf(db, assessment, psIds);

  const ids = people.map((p) => p.id);
  const records =
    ids.length === 0
      ? []
      : await db
          .select({
            student_id: student_accommodations.student_id,
            tool_id: student_accommodations.tool_id,
            value: student_accommodations.value,
          })
          .from(student_accommodations)
          .where(and(inArray(student_accommodations.student_id, ids), isNull(student_accommodations.removed_at)));
  const overrides = await db
    .select({
      student_id: assessment_student_overrides.student_id,
      tool_id: assessment_student_overrides.tool_id,
      value: assessment_student_overrides.value,
    })
    .from(assessment_student_overrides)
    .where(eq(assessment_student_overrides.assessment_id, assessment.id));
  const recordsBy = groupBy(records);
  const overridesBy = groupBy(overrides);

  const listed: PreviewStudent[] = [];
  for (const child of children.values()) {
    const teachers = child.psId ? (teaching.get(child.psId) ?? new Set<string>()) : new Set<string>();
    const co = child.co
      .filter((p) => p.owner_email && teachers.has(p.owner_email))
      .filter((p) => !rosterOnlySet.has(p.owner_email!) || (!!child.psId && ownerClassList.has(child.psId)))
      .sort((a, b) => (a.owner_email ?? "").localeCompare(b.owner_email ?? ""));
    if (!child.owner && co.length === 0 && !child.roster) continue;

    const ownerRecords = child.owner ? (recordsBy.get(child.owner.id) ?? []) : [];
    const coRecords = co.map((p) => ({ email: p.owner_email!, rows: recordsBy.get(p.id) ?? [] }));
    const rule = ruleForSections(
      assessment,
      section ? [section] : child.psId ? (sectionsByPs?.get(child.psId) ?? []) : [],
    );
    const explained = explainAccommodations(
      rule,
      [...ownerRecords, ...coRecords.flatMap((c) => c.rows)],
      child.owner ? (overridesBy.get(child.owner.id) ?? []) : [],
    );
    const granted = new Set(explained.grantedByException);
    const bySection = new Set(explained.grantedBySection);
    const altering = new Set(explained.constructAltering);
    const ownerOn = new Set(ownerRecords.filter((r) => isEnabledValue(r.value)).map((r) => r.tool_id));
    const sourceOf = (toolId: string): string | null => {
      if (granted.has(toolId) || bySection.has(toolId) || ownerOn.has(toolId)) return null;
      return coRecords.find((c) => c.rows.some((r) => r.tool_id === toolId && isEnabledValue(r.value)))?.email ?? null;
    };
    const tools = Object.entries(explained.enabled)
      .map(([tool_id, value]) => ({
        tool_id,
        value,
        exception: granted.has(tool_id),
        construct_altering: altering.has(tool_id),
        from_record_of: sourceOf(tool_id),
        from_section: bySection.has(tool_id),
      }))
      .sort((a, b) => a.tool_id.localeCompare(b.tool_id));
    if (tools.length === 0 && explained.removedByException.length === 0 && explained.notAllowed.length === 0) {
      continue; // every tool Off — nothing to say
    }
    const face = child.owner ?? co[0] ?? null;
    listed.push({
      // A roster-only child has no overlay row yet; the key is the roster id.
      student_id: face ? face.id : `roster:${child.psId}`,
      name: face ? face.name : child.roster!.name,
      ssid: face ? face.ssid : child.roster!.ssid,
      roster_ps_id: child.psId,
      tools,
      removed_by_exception: [...explained.removedByException].sort(),
      not_allowed: [...explained.notAllowed].sort((a, b) => a.tool_id.localeCompare(b.tool_id)),
    });
  }
  listed.sort((a, b) => a.name.localeCompare(b.name) || (a.ssid ?? "").localeCompare(b.ssid ?? ""));

  const getting = new Set(
    listed.filter((s) => s.tools.length > 0 && s.roster_ps_id).map((s) => s.roster_ps_id!),
  );
  if (sectionRoster) {
    return {
      students: listed,
      others_count: [...sectionRoster].filter((psId) => !getting.has(psId)).length,
    };
  }
  let othersCount: number | null = null;
  if (ownerEmail) {
    othersCount = [...ownerClassList].filter((psId) => !getting.has(psId)).length;
  }

  return { students: listed, others_count: othersCount };
}

function groupBy<T extends { student_id: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const list = out.get(row.student_id);
    if (list) list.push(row);
    else out.set(row.student_id, [row]);
  }
  return out;
}
