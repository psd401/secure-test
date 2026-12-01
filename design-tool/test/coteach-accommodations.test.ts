// U-17 (docs/coteach-and-section-accommodations-design.md): co-teachers'
// accommodation records count, and F-1 — a co-teacher's exceptions attach to
// the owner's row.
//
// Fixture roster: teacher.two leads 5002 (Cy, 1003); teacher.one leads 5001
// (Ada 1001, Ben 1002) and 5003 (Ada). Here teacher.two OWNS the assessment
// and teacher.one is the co-teacher by grant.
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "../db/client";
import {
  access_grants,
  assessment_student_overrides,
  assessments,
  roster_section_teachers,
  student_accommodations,
  students,
  type AssessmentRow,
} from "../db/schema";
import { SESSION_COOKIE_NAME } from "../lib/auth/session";
import * as headersMod from "next/headers";
import * as sessionMod from "../lib/auth/session";
import { resolveEffectiveAccommodations } from "../lib/accommodations/effective";
import {
  coTeacherRecordStudentIds,
  stampOverlayOwnerEmail,
} from "../lib/accommodations/coTeacherRecords";
import { buildAccommodationsPreview } from "../lib/accommodations/preview";
import { otherTeachersRecords } from "../lib/accommodations/sharedRecords";
import {
  BIOLOGY_STUDENT,
  OTHER_STUDENT,
  OTHER_TEACHER_EMAIL,
  STUDENT,
  TEACHER_EMAIL,
  clearRoster,
  seedRoster,
} from "./helpers/roster";

const OWNER = "coteach-owner"; // teacher.two
const CO = "coteach-co"; // teacher.one
const STRANGER = "coteach-stranger";

let principal: { sub: string; role: string; email?: string } | null = null;

mock.module("next/headers", () => ({
  ...headersMod,
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (principal && name === SESSION_COOKIE_NAME ? { value: "x" } : undefined),
  }),
}));
mock.module("../lib/auth/session", () => ({
  ...sessionMod,
  readSessionFromCookies: async () => principal,
}));

beforeAll(async () => {
  if (!(process.env.DATABASE_URL ?? "").includes("secure_test_design_tool_test")) {
    throw new Error("coteach-accommodations tests require the test DB");
  }
  await seedRoster();
});

afterEach(async () => {
  principal = null;
  const db = getDb();
  await db.execute(sql`truncate table assessments restart identity cascade`);
  await db.execute(sql`truncate table students restart identity cascade`);
  await db.execute(sql`truncate table access_grants restart identity cascade`);
});

afterAll(async () => {
  await clearRoster();
  await closeDb();
});

// "live" is an ACCEPTED live grant; "pending" is live but not yet accepted.
async function seedAssessment(opts: { grant?: "live" | "pending" | "revoked" | "none" } = {}) {
  const db = getDb();
  const [assessment] = await db
    .insert(assessments)
    .values({
      owner_sub: OWNER,
      owner_email: OTHER_TEACHER_EMAIL,
      name: "Co-taught",
      allowed_accommodations: ["color_contrast", "spell_check", "zoom"],
    })
    .returning();
  if ((opts.grant ?? "live") !== "none") {
    await db.insert(access_grants).values({
      grantee_email: TEACHER_EMAIL,
      scope_kind: "assessment",
      scope_id: assessment!.id,
      level: "edit",
      granted_by_sub: OWNER,
      granted_by_email: OTHER_TEACHER_EMAIL,
      revoked_at: opts.grant === "revoked" ? new Date() : null,
      accepted_at: opts.grant === "pending" ? null : new Date(),
    });
  }
  return assessment as AssessmentRow;
}

async function overlay(owner: string, email: string | null, values: Partial<typeof students.$inferInsert>) {
  const [row] = await getDb()
    .insert(students)
    .values({ owner_sub: owner, owner_email: email, name: "", ...values })
    .returning();
  return row!;
}

async function record(studentId: string, tool_id: string, value: string) {
  await getDb()
    .insert(student_accommodations)
    .values({ student_id: studentId, subject: "ELA", tool_id, value, source: "manual" });
}

async function postException(assessmentId: string, body: Record<string, unknown>) {
  const { POST } = await import("../app/api/assessments/[id]/overrides/route");
  return POST(
    new Request("http://localhost/x", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: assessmentId }) },
  );
}

describe("U-17: co-teachers' records count", () => {
  test("unioned with the owner's; On wins; the owner's value wins a conflict", async () => {
    const a = await seedAssessment();
    const own = await overlay(OWNER, OTHER_TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id });
    const co = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id });
    await record(own.id, "color_contrast", "Black on Rose");
    await record(own.id, "spell_check", "Off");
    await record(co.id, "color_contrast", "Yellow on Black");
    await record(co.id, "spell_check", "On");
    await record(co.id, "zoom", "2X");

    const coIds = await coTeacherRecordStudentIds(getDb(), a, STUDENT.ps_id);
    expect(coIds).toEqual([co.id]);
    const result = await resolveEffectiveAccommodations(getDb(), a, own.id, coIds);
    expect(result.enabled).toEqual({ color_contrast: "Black on Rose", spell_check: "On", zoom: "2X" });
  });

  test("an Off exception still withdraws a co-teacher's tool", async () => {
    const a = await seedAssessment();
    const own = await overlay(OWNER, OTHER_TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id });
    const co = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id });
    await record(co.id, "zoom", "2X");
    await getDb().insert(assessment_student_overrides).values({
      assessment_id: a.id,
      student_id: own.id,
      tool_id: "zoom",
      value: "Off",
      created_by_sub: OWNER,
    });
    const coIds = await coTeacherRecordStudentIds(getDb(), a, STUDENT.ps_id);
    expect((await resolveEffectiveAccommodations(getDb(), a, own.id, coIds)).enabled).toEqual({});
  });

  test("only while the co-teacher currently teaches the child (13.1)", async () => {
    const a = await seedAssessment();
    // teacher.one does not teach Cy (5002 is teacher.two's alone).
    await overlay(CO, TEACHER_EMAIL, { roster_ps_id: BIOLOGY_STUDENT.ps_id });
    expect(await coTeacherRecordStudentIds(getDb(), a, BIOLOGY_STUDENT.ps_id)).toEqual([]);
  });

  test("no grant, or a revoked one, means no co-teacher", async () => {
    for (const grant of ["none", "revoked"] as const) {
      const a = await seedAssessment({ grant });
      await overlay(CO, TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id });
      expect(await coTeacherRecordStudentIds(getDb(), a, STUDENT.ps_id)).toEqual([]);
      await getDb().execute(sql`truncate table assessments, students, access_grants restart identity cascade`);
    }
  });

  test("a co-teacher's unbound TIDE row is matched by the roster SSID", async () => {
    const a = await seedAssessment();
    const co = await overlay(CO, TEACHER_EMAIL, { ssid: OTHER_STUDENT.ssid });
    expect(await coTeacherRecordStudentIds(getDb(), a, OTHER_STUDENT.ps_id)).toEqual([co.id]);
  });

  test("the preview unions them, marks the source, and lists a co-teacher-only child", async () => {
    const a = await seedAssessment();
    const own = await overlay(OWNER, OTHER_TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id, name: "Ada" });
    const coAda = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id, name: "Ada" });
    const coBen = await overlay(CO, TEACHER_EMAIL, { ssid: OTHER_STUDENT.ssid, name: "Ben" });
    await record(own.id, "color_contrast", "Black on Rose");
    await record(coAda.id, "spell_check", "On");
    await record(coBen.id, "zoom", "2X");

    const preview = await buildAccommodationsPreview(getDb(), a);
    expect(preview.students.map((s) => s.name)).toEqual(["Ada", "Ben"]);
    const [ada, ben] = preview.students;
    expect(ada!.student_id).toBe(own.id);
    expect(ada!.tools.map((t) => [t.tool_id, t.from_record_of])).toEqual([
      ["color_contrast", null],
      ["spell_check", TEACHER_EMAIL],
    ]);
    expect(ben!.roster_ps_id).toBe(OTHER_STUDENT.ps_id);
    expect(ben!.tools.map((t) => [t.tool_id, t.from_record_of])).toEqual([["zoom", TEACHER_EMAIL]]);
  });
});

describe("F-1: a co-teacher's exception attaches to the owner's row", () => {
  test("the co-teacher's own row is mapped to the owner's, created if missing", async () => {
    const a = await seedAssessment();
    const coBen = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: OTHER_STUDENT.ps_id, name: "Ben" });
    principal = { sub: CO, role: "staff", email: TEACHER_EMAIL };
    const res = await postException(a.id, { student_id: coBen.id, tool_id: "spell_check", value: "On" });
    expect(res.status).toBe(201);
    const { override } = (await res.json()) as { override: { student_id: string } };
    const [target] = await getDb().select().from(students).where(eq(students.id, override.student_id));
    expect(target!.owner_sub).toBe(OWNER);
    expect(target!.roster_ps_id).toBe(OTHER_STUDENT.ps_id);
    expect(target!.owner_email).toBe(OTHER_TEACHER_EMAIL);

    // Delivery's rule now applies it.
    const result = await resolveEffectiveAccommodations(getDb(), a, target!.id);
    expect(result.enabled).toEqual({ spell_check: "On" });

    // A second exception reuses the same owner row.
    const again = await postException(a.id, { student_id: coBen.id, tool_id: "zoom", value: "2X" });
    expect(((await again.json()) as { override: { student_id: string } }).override.student_id).toBe(target!.id);
  });

  test("the owner's row can be named directly by a co-teacher", async () => {
    const a = await seedAssessment();
    const own = await overlay(OWNER, OTHER_TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id });
    principal = { sub: CO, role: "staff", email: TEACHER_EMAIL };
    const res = await postException(a.id, { student_id: own.id, tool_id: "zoom", value: "2X" });
    expect(res.status).toBe(201);
  });

  test("an unlinked row is 400, someone else's row is 404", async () => {
    const a = await seedAssessment();
    const unlinked = await overlay(CO, TEACHER_EMAIL, { ssid: "WA-NOT-ON-ROSTER" });
    const foreign = await overlay(STRANGER, null, { roster_ps_id: STUDENT.ps_id });
    principal = { sub: CO, role: "staff", email: TEACHER_EMAIL };
    const r1 = await postException(a.id, { student_id: unlinked.id, tool_id: "zoom", value: "2X" });
    expect(r1.status).toBe(400);
    expect(((await r1.json()) as { error: string }).error).toBe("student_not_linked");
    const r2 = await postException(a.id, { student_id: foreign.id, tool_id: "zoom", value: "2X" });
    expect(r2.status).toBe(404);
  });
});

describe("13.3: owner_email stamp", () => {
  test("fills only the caller's rows that lack it", async () => {
    const blank = await overlay(CO, null, { ssid: "A" });
    const other = await overlay(CO, "kept@psd401.net", { ssid: "B" });
    const foreign = await overlay(STRANGER, null, { ssid: "C" });
    await stampOverlayOwnerEmail(getDb(), CO, "  Teacher.One@PSD401.net ");
    const rows = new Map(
      (await getDb().select().from(students)).map((r) => [r.id, r.owner_email]),
    );
    expect(rows.get(blank.id)).toBe(TEACHER_EMAIL);
    expect(rows.get(other.id)).toBe("kept@psd401.net");
    expect(rows.get(foreign.id)).toBeNull();
  });
});

async function acceptGrant(assessmentId: string) {
  const { POST } = await import("../app/api/assessments/[id]/grants/accept/route");
  return POST(new Request("http://localhost/x", { method: "POST" }), {
    params: Promise.resolve({ id: assessmentId }),
  });
}

describe("a grant makes a co-teacher only once the grantee accepts it", () => {
  test("pending: no records at delivery, none in the preview, no 'Also on' either way", async () => {
    const a = await seedAssessment({ grant: "pending" });
    const ownAda = await overlay(OWNER, OTHER_TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id, name: "Ada" });
    const coAda = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id, name: "Ada" });
    const coBen = await overlay(CO, TEACHER_EMAIL, { ssid: OTHER_STUDENT.ssid, name: "Ben" });
    await record(ownAda.id, "zoom", "2X");
    await record(coAda.id, "spell_check", "On");
    await record(coBen.id, "zoom", "2X");

    expect(await coTeacherRecordStudentIds(getDb(), a, STUDENT.ps_id)).toEqual([]);
    const preview = await buildAccommodationsPreview(getDb(), a);
    expect(preview.students.map((s) => s.name)).toEqual(["Ada"]);
    expect(preview.students[0]!.tools.map((t) => t.from_record_of)).toEqual([null]);
    const forOwner = await otherTeachersRecords(getDb(), { sub: OWNER, email: OTHER_TEACHER_EMAIL }, [STUDENT.ps_id]);
    expect(forOwner.size).toBe(0);
  });

  test("the grantee accepts on their own email; then the records count", async () => {
    const a = await seedAssessment({ grant: "pending" });
    const co = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id });

    // Somebody else cannot accept it, and an admin acting as the grantee cannot either.
    principal = { sub: STRANGER, role: "staff", email: "stranger@psd401.net" };
    expect((await acceptGrant(a.id)).status).toBe(404);
    principal = { sub: CO, role: "staff", email: TEACHER_EMAIL, actor_sub: "some-admin" } as typeof principal;
    expect((await acceptGrant(a.id)).status).toBe(403);
    expect(await coTeacherRecordStudentIds(getDb(), a, STUDENT.ps_id)).toEqual([]);

    principal = { sub: CO, role: "staff", email: TEACHER_EMAIL };
    const res = await acceptGrant(a.id);
    expect(res.status).toBe(200);
    const [row] = await getDb().select().from(access_grants).where(eq(access_grants.scope_id, a.id));
    const first = row!.accepted_at;
    expect(first).not.toBeNull();
    expect(await coTeacherRecordStudentIds(getDb(), a, STUDENT.ps_id)).toEqual([co.id]);

    // Idempotent: a second accept keeps the first time.
    expect((await acceptGrant(a.id)).status).toBe(200);
    const [again] = await getDb().select().from(access_grants).where(eq(access_grants.scope_id, a.id));
    expect(again!.accepted_at?.getTime()).toBe(first!.getTime());
  });

  test("a revoked grant cannot be accepted", async () => {
    const a = await seedAssessment({ grant: "revoked" });
    principal = { sub: CO, role: "staff", email: TEACHER_EMAIL };
    expect((await acceptGrant(a.id)).status).toBe(404);
  });
});

async function exceptionStudents(assessmentId: string) {
  const { GET } = await import("../app/api/assessments/[id]/exception-students/route");
  return GET(new Request("http://localhost/x"), { params: Promise.resolve({ id: assessmentId }) });
}

describe("U-17 slice 2: who an exception can be added for", () => {
  test("owner: their own records; co-teacher: the owner's plus their own for children the owner lacks", async () => {
    const a = await seedAssessment();
    const own = await overlay(OWNER, OTHER_TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id, ssid: STUDENT.ssid, name: "Ada" });
    const coAda = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id, ssid: STUDENT.ssid, name: "Ada" });
    const coBen = await overlay(CO, TEACHER_EMAIL, { ssid: OTHER_STUDENT.ssid, name: "Ben" });

    principal = { sub: OWNER, role: "staff", email: OTHER_TEACHER_EMAIL };
    const asOwner = (await (await exceptionStudents(a.id)).json()) as { students: { id: string }[] };
    expect(asOwner.students.map((x) => x.id)).toEqual([own.id]);

    principal = { sub: CO, role: "staff", email: TEACHER_EMAIL };
    const asCo = (await (await exceptionStudents(a.id)).json()) as { students: { id: string }[] };
    expect(asCo.students.map((x) => x.id).sort()).toEqual([own.id, coBen.id].sort());
    expect(asCo.students.some((x) => x.id === coAda.id)).toBe(false);
  });

  test("a teacher without edit is refused", async () => {
    const a = await seedAssessment();
    principal = { sub: STRANGER, role: "staff", email: "stranger@psd401.net" };
    expect((await exceptionStudents(a.id)).status).toBe(404);
  });
});

// F1: a ROSTER co-teacher (no accepted grant) never agreed to share, and shares
// only some periods with the owner. Their record shows to staff only for a
// child the owner (or the viewer) also currently teaches. Here teacher.two is
// made Co-Teacher on 5003 (Ada), so teacher.one becomes their roster
// co-teacher; Ben is in teacher.one's 5001 only.
describe("F1: a roster co-teacher's records stay within the shared class", () => {
  async function withSharedSection<T>(fn: () => Promise<T>): Promise<T> {
    const db = getDb();
    await db.insert(roster_section_teachers).values({
      section_ps_id: "5003",
      teacher_ps_id: "f1-shared-teacher",
      teacher_email: OTHER_TEACHER_EMAIL,
      role_name: "Co-Teacher",
      start_date: "2000-01-01",
      end_date: "2999-12-31",
      last_seen_snapshot_id: "f1-test",
    });
    try {
      return await fn();
    } finally {
      await db.delete(roster_section_teachers).where(eq(roster_section_teachers.teacher_ps_id, "f1-shared-teacher"));
    }
  }

  test("preview: the shared child keeps the co-teacher's tool; a child the owner does not teach is not listed", async () => {
    await withSharedSection(async () => {
      const a = await seedAssessment({ grant: "none" });
      const coAda = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id, name: "Ada" });
      const coBen = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: OTHER_STUDENT.ps_id, name: "Ben" });
      await record(coAda.id, "spell_check", "On");
      await record(coBen.id, "zoom", "2X");

      const preview = await buildAccommodationsPreview(getDb(), a);
      expect(preview.students.map((s) => s.name)).toEqual(["Ada"]);
      expect(preview.students[0]!.tools.map((t) => [t.tool_id, t.from_record_of])).toEqual([
        ["spell_check", TEACHER_EMAIL],
      ]);
      expect(JSON.stringify(preview)).not.toContain(OTHER_STUDENT.ps_id);
      expect(JSON.stringify(preview)).not.toContain(OTHER_STUDENT.ssid!);
    });
  });

  test("'Also on': only for children the caller also teaches", async () => {
    await withSharedSection(async () => {
      const coAda = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id });
      const coBen = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: OTHER_STUDENT.ps_id });
      await record(coAda.id, "spell_check", "On");
      await record(coBen.id, "spell_check", "On");
      const forOwner = await otherTeachersRecords(
        getDb(),
        { sub: OWNER, email: OTHER_TEACHER_EMAIL },
        [STUDENT.ps_id, OTHER_STUDENT.ps_id],
      );
      expect(forOwner.get(STUDENT.ps_id)).toEqual([
        { email: TEACHER_EMAIL, tools: [{ tool_id: "spell_check", value: "On" }] },
      ]);
      expect(forOwner.has(OTHER_STUDENT.ps_id)).toBe(false);
    });
  });
});

describe("U-17 slice 2: 'Also on X's record' (D-3)", () => {
  test("both directions, only for children the other teacher teaches, enabled visible tools only", async () => {
    await seedAssessment();
    const ownAda = await overlay(OWNER, OTHER_TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id });
    const coAda = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: STUDENT.ps_id });
    const coCy = await overlay(CO, TEACHER_EMAIL, { roster_ps_id: BIOLOGY_STUDENT.ps_id });
    await record(ownAda.id, "color_contrast", "Black on Rose");
    await record(coAda.id, "spell_check", "On");
    await record(coAda.id, "zoom", "Off");
    await record(coAda.id, "desmos_calculator", "On"); // hidden from teachers
    await record(coCy.id, "spell_check", "On");

    // The owner (teacher.two) sees teacher.one's record for Ada (taught by
    // teacher.one) but not for Cy (teacher.one does not teach Cy).
    const forOwner = await otherTeachersRecords(
      getDb(),
      { sub: OWNER, email: OTHER_TEACHER_EMAIL },
      [STUDENT.ps_id, BIOLOGY_STUDENT.ps_id],
    );
    expect(forOwner.get(STUDENT.ps_id)).toEqual([
      { email: TEACHER_EMAIL, tools: [{ tool_id: "spell_check", value: "On" }] },
    ]);
    expect(forOwner.has(BIOLOGY_STUDENT.ps_id)).toBe(false);

    // The co-teacher sees the owner's only where the owner teaches the child:
    // teacher.two teaches Cy, not Ada.
    await record((await overlay(OWNER, OTHER_TEACHER_EMAIL, { roster_ps_id: BIOLOGY_STUDENT.ps_id })).id, "zoom", "2X");
    const forCo = await otherTeachersRecords(getDb(), { sub: CO, email: TEACHER_EMAIL }, [
      STUDENT.ps_id,
      BIOLOGY_STUDENT.ps_id,
    ]);
    expect(forCo.has(STUDENT.ps_id)).toBe(false);
    expect(forCo.get(BIOLOGY_STUDENT.ps_id)).toEqual([
      { email: OTHER_TEACHER_EMAIL, tools: [{ tool_id: "zoom", value: "2X" }] },
    ]);
  });
});

