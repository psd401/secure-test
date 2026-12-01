// U-18 (docs/coteach-and-section-accommodations-design.md): accommodations by
// class period — the rule, write validation, delivery's section choice, the
// preview's ?section=, and what copies keep (U-20 slice 2).
//
// Fixture roster: teacher.one leads 5001 (Ada 1001, Ben 1002) and 5003 (Ada).
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "../db/client";
import {
  access_grants,
  assessment_shares,
  assessment_student_overrides,
  assessments,
  roster_enrollments,
  roster_section_teachers,
  student_accommodations,
  students,
  test_sessions,
  type AssessmentRow,
} from "../db/schema";
import { SESSION_COOKIE_NAME } from "../lib/auth/session";
import * as headersMod from "next/headers";
import * as sessionMod from "../lib/auth/session";
import { explainAccommodations, resolveEffectiveAccommodations } from "../lib/accommodations/effective";
import {
  ruleForSections,
  sectionsForAttempt,
  validateSectionAccommodations,
  type SectionAccommodations,
} from "../lib/accommodations/sections";
import { buildAccommodationsPreview } from "../lib/accommodations/preview";
import { buildExportBundle } from "../lib/api/exportBundle";
import { duplicateAssessment } from "../lib/api/duplicateAssessment";
import { acceptShare } from "../lib/api/shares";
import type { SessionPayload } from "../lib/auth/session";
import {
  BIOLOGY_STUDENT,
  OTHER_STUDENT,
  OTHER_TEACHER_EMAIL,
  STUDENT,
  TEACHER_EMAIL,
  clearRoster,
  seedRoster,
} from "./helpers/roster";

const TEACHER = "section-acc-teacher";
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
    throw new Error("section-accommodations tests require the test DB");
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

const rule = (sections: SectionAccommodations, scope = "teacher") => ({
  allowed_accommodations: ["color_contrast", "spell_check", "zoom"],
  construct_altering: [] as string[],
  assigned_scope: scope,
  section_accommodations: sections,
});

describe("ruleForSections", () => {
  test("no configured period: the test's list, no grants", () => {
    const r = ruleForSections(rule({ "5003": { allowed: ["zoom"], grants: [] } }), ["5001"]);
    expect(r.allowed_accommodations).toEqual(["color_contrast", "spell_check", "zoom"]);
    expect(r.grants).toEqual([]);
  });

  test("a period's list replaces the test's; null keeps it; grants come along", () => {
    const cfg: SectionAccommodations = {
      "5001": { allowed: ["zoom", "tts_test_content"], grants: [{ tool_id: "zoom", value: "2X" }] },
      "5003": { allowed: null, grants: [{ tool_id: "spell_check", value: "On" }] },
    };
    const a = ruleForSections(rule(cfg), ["5001"]);
    expect([...(a.allowed_accommodations as string[])].sort()).toEqual(["tts_test_content", "zoom"]);
    expect(a.grants).toEqual([{ tool_id: "zoom", value: "2X" }]);
    const b = ruleForSections(rule(cfg), ["5003"]);
    expect([...(b.allowed_accommodations as string[])].sort()).toEqual(["color_contrast", "spell_check", "zoom"]);
    expect(b.grants).toEqual([{ tool_id: "spell_check", value: "On" }]);
  });

  test("two configured periods union their lists and grants", () => {
    const r = ruleForSections(
      rule({
        "5001": { allowed: ["zoom"], grants: [{ tool_id: "zoom", value: "2X" }] },
        "5003": { allowed: ["spell_check"], grants: [{ tool_id: "spell_check", value: "On" }] },
      }),
      ["5001", "5003"],
    );
    expect([...(r.allowed_accommodations as string[])].sort()).toEqual(["spell_check", "zoom"]);
    expect(r.grants?.map((g) => g.tool_id).sort()).toEqual(["spell_check", "zoom"]);
  });

  test("on a district test a period cannot widen the test's list", () => {
    const r = ruleForSections(rule({ "5001": { allowed: ["zoom", "tts_test_content"], grants: [] } }, "district"), [
      "5001",
    ]);
    expect(r.allowed_accommodations).toEqual(["zoom"]);
  });
});

describe("explainAccommodations with period grants", () => {
  const base = { allowed_accommodations: ["zoom", "spell_check"], construct_altering: [] as string[], assigned_scope: "teacher" };

  test("a grant adds a tool; the record's own value wins; an Off exception removes it", () => {
    const r = explainAccommodations(
      { ...base, grants: [{ tool_id: "zoom", value: "2X" }, { tool_id: "spell_check", value: "On" }] },
      [{ tool_id: "zoom", value: "3X" }],
      [{ tool_id: "spell_check", value: "Off" }],
    );
    expect(r.enabled).toEqual({ zoom: "3X" });
    expect(r.grantedBySection).toEqual([]);
    expect(r.removedByException).toEqual(["spell_check"]);
  });

  test("grantedBySection names what the grant supplied", () => {
    const r = explainAccommodations({ ...base, grants: [{ tool_id: "spell_check", value: "On" }] }, [], []);
    expect(r.enabled).toEqual({ spell_check: "On" });
    expect(r.grantedBySection).toEqual(["spell_check"]);
  });
});

describe("validateSectionAccommodations", () => {
  const ok = (v: SectionAccommodations, scope = "teacher") =>
    validateSectionAccommodations(v, ["zoom", "spell_check"], scope);

  test("accepts a teacher-test period that widens, with grants it allows", () => {
    expect(ok({ "5001": { allowed: ["zoom", "tts_test_content"], grants: [{ tool_id: "tts_test_content", value: "On" }] } }))
      .toEqual({ ok: true });
  });

  test("refuses widening on a district test, a grant outside the period, an Off grant, a repeat", () => {
    expect(ok({ "5001": { allowed: ["tts_test_content"], grants: [] } }, "district")).toMatchObject({
      error: "section_allowed_must_be_subset",
      tool_id: "tts_test_content",
    });
    expect(ok({ "5001": { allowed: ["zoom"], grants: [{ tool_id: "spell_check", value: "On" }] } })).toMatchObject({
      error: "grant_not_allowed",
    });
    expect(ok({ "5001": { allowed: null, grants: [{ tool_id: "zoom", value: "Off" }] } })).toMatchObject({
      error: "grant_value_off",
    });
    expect(
      ok({ "5001": { allowed: null, grants: [{ tool_id: "zoom", value: "2X" }, { tool_id: "zoom", value: "3X" }] } }),
    ).toMatchObject({ error: "grant_repeated" });
  });
});

async function seed(sections: SectionAccommodations) {
  const db = getDb();
  const [a] = await db
    .insert(assessments)
    .values({
      owner_sub: TEACHER,
      owner_email: TEACHER_EMAIL,
      name: "By period",
      allowed_accommodations: ["color_contrast", "spell_check", "zoom"],
      section_accommodations: sections,
    })
    .returning();
  return a as AssessmentRow;
}

async function sitting(assessmentId: string, section: string | null) {
  const [row] = await getDb()
    .insert(test_sessions)
    .values({
      assessment_id: assessmentId,
      owner_sub: TEACHER,
      owner_email: TEACHER_EMAIL,
      section_ps_id: section,
      code: `C${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      expires_at: new Date(Date.now() + 3_600_000),
    })
    .returning();
  return row!;
}

describe("delivery's period choice (D-8)", () => {
  const cfg: SectionAccommodations = {
    "5001": { allowed: null, grants: [{ tool_id: "zoom", value: "2X" }] },
    "5003": { allowed: ["spell_check"], grants: [{ tool_id: "spell_check", value: "On" }] },
  };

  test("the sitting's period when it names one, else the student's configured periods", async () => {
    const a = await seed(cfg);
    const [ada] = await getDb()
      .insert(students)
      .values({ owner_sub: TEACHER, roster_ps_id: STUDENT.ps_id, name: "Ada" })
      .returning();

    const in5003 = await sitting(a.id, "5003");
    const s1 = await sectionsForAttempt(getDb(), a, { test_session_id: in5003.id }, STUDENT.ps_id);
    expect(s1).toEqual(["5003"]);
    expect((await resolveEffectiveAccommodations(getDb(), a, ada!.id, [], s1)).enabled).toEqual({ spell_check: "On" });

    const all = await sitting(a.id, null);
    const s2 = await sectionsForAttempt(getDb(), a, { test_session_id: all.id }, STUDENT.ps_id);
    expect(s2).toEqual(["5001", "5003"]);
    expect((await resolveEffectiveAccommodations(getDb(), a, ada!.id, [], s2)).enabled).toEqual({
      spell_check: "On",
      zoom: "2X",
    });
  });

  test("no configuration: no periods, the test's rule", async () => {
    const a = await seed({});
    expect(await sectionsForAttempt(getDb(), a, { test_session_id: null }, STUDENT.ps_id)).toEqual([]);
  });
});

async function patch(id: string, body: unknown) {
  const { PATCH } = await import("../app/api/assessments/[id]/route");
  return PATCH(
    new Request("http://localhost/x", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("PATCH section_accommodations", () => {
  test("saves a valid value, refuses an invalid one, locked while Published", async () => {
    const a = await seed({});
    principal = { sub: TEACHER, role: "staff", email: TEACHER_EMAIL };
    const good = { "5001": { allowed: null, grants: [{ tool_id: "zoom", value: "2X" }] } };
    const res = await patch(a.id, { section_accommodations: good });
    expect(res.status).toBe(200);
    const [row] = await getDb().select().from(assessments).where(eq(assessments.id, a.id));
    expect(row!.section_accommodations).toEqual(good);

    const bad = await patch(a.id, {
      section_accommodations: { "5001": { allowed: ["zoom"], grants: [{ tool_id: "spell_check", value: "On" }] } },
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: "grant_not_allowed", section_ps_id: "5001", tool_id: "spell_check" });

    await getDb().update(assessments).set({ status: "published" }).where(eq(assessments.id, a.id));
    expect((await patch(a.id, { section_accommodations: {} })).status).toBe(409);
  });
});

describe("preview ?section=", () => {
  test("only that period's students, under its rule, with the grant flagged", async () => {
    const a = await seed({ "5003": { allowed: ["spell_check", "zoom"], grants: [{ tool_id: "spell_check", value: "On" }] } });
    const db = getDb();
    const [ada, ben] = await db
      .insert(students)
      .values([
        { owner_sub: TEACHER, roster_ps_id: STUDENT.ps_id, name: "Ada" },
        { owner_sub: TEACHER, roster_ps_id: OTHER_STUDENT.ps_id, name: "Ben" },
      ])
      .returning();
    await db.insert(student_accommodations).values([
      { student_id: ada!.id, subject: "ELA", tool_id: "color_contrast", value: "Black on Rose", source: "manual" },
      { student_id: ben!.id, subject: "ELA", tool_id: "zoom", value: "2X", source: "manual" },
    ]);

    const p5003 = await buildAccommodationsPreview(db, a, { section: "5003" });
    expect(p5003.students.map((s) => s.name)).toEqual(["Ada"]); // Ben is not in 5003
    expect(p5003.students[0]!.tools).toEqual([
      { tool_id: "spell_check", value: "On", exception: false, construct_altering: false, from_record_of: null, from_section: true },
    ]);
    expect(p5003.students[0]!.not_allowed).toEqual([{ tool_id: "color_contrast", value: "Black on Rose" }]);
    expect(p5003.others_count).toBe(0); // Ada is the period's only student and she gets a tool

    // An Off exception removes the period grant for Ada.
    await db.insert(assessment_student_overrides).values({
      assessment_id: a.id,
      student_id: ada!.id,
      tool_id: "spell_check",
      value: "Off",
      created_by_sub: TEACHER,
    });
    const after = await buildAccommodationsPreview(db, a, { section: "5003" });
    expect(after.students[0]!.tools).toEqual([]);
    expect(after.students[0]!.removed_by_exception).toEqual(["spell_check"]);
  });
});

describe("copies and per-period settings (U-20 slice 2, reversing 13.10)", () => {
  const cfg: SectionAccommodations = {
    "5001": { allowed: null, grants: [{ tool_id: "zoom", value: "2X" }] },
    "5002": { allowed: ["spell_check"], grants: [{ tool_id: "spell_check", value: "On" }] },
  };

  test("the export bundle still leaves them behind", async () => {
    const a = await seed(cfg);
    const built = await buildExportBundle(getDb(), a, TEACHER, true);
    expect(built.ok).toBe(true);
    if (built.ok) expect(JSON.stringify(built.bundle)).not.toContain("section_accommodations");
  });

  test("Duplicate keeps them whole", async () => {
    const a = await seed(cfg);
    const dup = await duplicateAssessment(getDb(), a, TEACHER, TEACHER_EMAIL);
    expect(dup.ok).toBe(true);
    if (!dup.ok) return;
    const [copy] = await getDb().select().from(assessments).where(eq(assessments.id, dup.assessment_id));
    expect(copy!.section_accommodations).toEqual(cfg);
    expect(copy!.allowed_accommodations).toEqual(["color_contrast", "spell_check", "zoom"]);
  });

  test("a Share copy keeps only the periods the recipient teaches", async () => {
    // The fixture's teacher leads 5001 and 5003, not 5002: shared TO them
    // from another owner, only 5001 survives.
    const db = getDb();
    const [src] = await db
      .insert(assessments)
      .values({
        owner_sub: "section-acc-sharer",
        owner_email: "sharer@psd401.net",
        name: "Shared by period",
        allowed_accommodations: ["color_contrast", "spell_check", "zoom"],
        section_accommodations: cfg,
      })
      .returning();
    const [share] = await db
      .insert(assessment_shares)
      .values({
        assessment_id: src!.id,
        recipient_email: TEACHER_EMAIL,
        shared_by_sub: "section-acc-sharer",
        shared_by_email: "sharer@psd401.net",
      })
      .returning();
    const accepted = await acceptShare(share!.id, { sub: TEACHER, role: "staff", email: TEACHER_EMAIL } as SessionPayload);
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const [copy] = await db.select().from(assessments).where(eq(assessments.id, accepted.assessment_id));
    expect(copy!.section_accommodations).toEqual({ "5001": cfg["5001"]! });
  });

  test("a Share copy to a teacher with none of the periods keeps none", async () => {
    const db = getDb();
    const [src] = await db
      .insert(assessments)
      .values({ owner_sub: TEACHER, owner_email: TEACHER_EMAIL, name: "Mine", section_accommodations: cfg })
      .returning();
    const [share] = await db
      .insert(assessment_shares)
      .values({
        assessment_id: src!.id,
        recipient_email: "nobody.teaches@psd401.net",
        shared_by_sub: TEACHER,
        shared_by_email: TEACHER_EMAIL,
      })
      .returning();
    const accepted = await acceptShare(share!.id, {
      sub: "section-acc-recipient",
      role: "staff",
      email: "nobody.teaches@psd401.net",
    } as SessionPayload);
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const [copy] = await db.select().from(assessments).where(eq(assessments.id, accepted.assessment_id));
    expect(copy!.section_accommodations).toEqual({});
  });
});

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

describe("17.2: an exception may name a tool the student's period allows", () => {
  test("allowed for a student in that period, refused otherwise; nothing created on an early refusal", async () => {
    const a = await seed({ "5003": { allowed: ["tts_test_content"], grants: [] } });
    const db = getDb();
    const [ada, ben] = await db
      .insert(students)
      .values([
        { owner_sub: TEACHER, roster_ps_id: STUDENT.ps_id, name: "Ada" }, // in 5003
        { owner_sub: TEACHER, roster_ps_id: OTHER_STUDENT.ps_id, name: "Ben" }, // not in 5003
      ])
      .returning();
    principal = { sub: TEACHER, role: "staff", email: TEACHER_EMAIL };

    expect((await postException(a.id, { student_id: ada!.id, tool_id: "tts_test_content", value: "On" })).status).toBe(201);
    const refused = await postException(a.id, { student_id: ben!.id, tool_id: "tts_test_content", value: "On" });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toBe("tool_not_in_allowed_accommodations");

    const before = (await db.select().from(students)).length;
    expect((await postException(a.id, { student_id: ada!.id, tool_id: "optional_font", value: "On" })).status).toBe(400);
    expect((await db.select().from(students)).length).toBe(before);
  });

  test("shrinking the test's list keeps exceptions a period still allows", async () => {
    const a = await seed({ "5003": { allowed: ["zoom"], grants: [] } });
    const db = getDb();
    const [ada] = await db.insert(students).values({ owner_sub: TEACHER, roster_ps_id: STUDENT.ps_id, name: "Ada" }).returning();
    await db.insert(assessment_student_overrides).values([
      { assessment_id: a.id, student_id: ada!.id, tool_id: "zoom", value: "2X", created_by_sub: TEACHER },
      { assessment_id: a.id, student_id: ada!.id, tool_id: "spell_check", value: "On", created_by_sub: TEACHER },
    ]);
    principal = { sub: TEACHER, role: "staff", email: TEACHER_EMAIL };
    expect((await patch(a.id, { allowed_accommodations: ["color_contrast"] })).status).toBe(200);
    const left = await db
      .select({ tool_id: assessment_student_overrides.tool_id })
      .from(assessment_student_overrides)
      .where(eq(assessment_student_overrides.assessment_id, a.id));
    expect(left.map((r) => r.tool_id)).toEqual(["zoom"]);
  });
});

describe("GET section-options (13.9)", () => {
  test("the owner's current periods, plus a configured period no longer on the roster", async () => {
    const a = await seed({ "9999": { allowed: null, grants: [{ tool_id: "zoom", value: "2X" }] } });
    principal = { sub: TEACHER, role: "staff", email: TEACHER_EMAIL };
    const { GET } = await import("../app/api/assessments/[id]/section-options/route");
    const res = await GET(new Request("http://localhost/x"), { params: Promise.resolve({ id: a.id }) });
    const { sections } = (await res.json()) as {
      sections: { ps_id: string; on_roster: boolean; configured: boolean }[];
    };
    const byId = new Map(sections.map((s) => [s.ps_id, s]));
    expect(byId.get("5001")).toMatchObject({ on_roster: true, configured: false });
    expect(byId.get("5003")).toMatchObject({ on_roster: true, configured: false });
    expect(byId.get("9999")).toMatchObject({ on_roster: false, configured: true });
  });
});

describe("preview lists a granted period's students who have no record", () => {
  test("named from the roster, the grant flagged, none left over", async () => {
    const a = await seed({ "5001": { allowed: null, grants: [{ tool_id: "zoom", value: "2X" }] } });
    const p = await buildAccommodationsPreview(getDb(), a, { section: "5001" });
    // 5001's current students in the fixture: Ada and Ben (no overlay rows).
    expect(p.students.map((s) => s.roster_ps_id).sort()).toEqual([STUDENT.ps_id, OTHER_STUDENT.ps_id].sort());
    expect(p.students.every((s) => s.student_id.startsWith("roster:"))).toBe(true);
    expect(p.students[0]!.tools).toEqual([
      { tool_id: "zoom", value: "2X", exception: false, construct_altering: false, from_record_of: null, from_section: true },
    ]);
    expect(p.others_count).toBe(0);
  });
});


// A period key names a class list the preview reads: only a period the owner
// or a co-teacher teaches may be added, and the preview names only students
// who are in one of those periods. teacher.two (5002: Cy) is not on this test
// unless they accept a grant.
const ZOOM_GRANT = { allowed: null, grants: [{ tool_id: "zoom", value: "2X" }] };

async function sectionOptions(id: string) {
  const { GET } = await import("../app/api/assessments/[id]/section-options/route");
  const res = await GET(new Request("http://localhost/x"), { params: Promise.resolve({ id }) });
  return ((await res.json()) as { sections: { ps_id: string }[] }).sections.map((s) => s.ps_id);
}

describe("periods nobody on the test teaches", () => {
  test("PATCH refuses a new one; a stored one stays editable", async () => {
    const a = await seed({});
    principal = { sub: TEACHER, role: "staff", email: TEACHER_EMAIL };
    const refused = await patch(a.id, { section_accommodations: { "5001": ZOOM_GRANT, "5002": ZOOM_GRANT } });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: "section_not_taught", section_ps_id: "5002" });
    const [row] = await getDb().select().from(assessments).where(eq(assessments.id, a.id));
    expect(row!.section_accommodations).toEqual({});

    const stored = await seed({ "9999": ZOOM_GRANT });
    const kept = await patch(stored.id, {
      section_accommodations: { "9999": { allowed: null, grants: [{ tool_id: "zoom", value: "3X" }] }, "5001": ZOOM_GRANT },
    });
    expect(kept.status).toBe(200);
  });

  test("a roster co-teacher adds only the shared periods until they accept a grant", async () => {
    // teacher.two becomes Co-Teacher on teacher.one's 5003, so they are a roster
    // co-teacher of this test's owner. Their own 5002 (Cy) is not shared.
    await getDb().insert(roster_section_teachers).values({
      section_ps_id: "5003",
      teacher_ps_id: "roster-co-shared",
      teacher_email: OTHER_TEACHER_EMAIL,
      role_name: "Co-Teacher",
      start_date: "2000-01-01",
      end_date: "2999-12-31",
      last_seen_snapshot_id: "roster-co-test",
    });
    try {
      const a = await seed({});
      principal = { sub: TEACHER, role: "staff", email: TEACHER_EMAIL };
      const offered = await sectionOptions(a.id);
      expect(offered).toContain("5003");
      expect(offered).not.toContain("5002");
      expect((await patch(a.id, { section_accommodations: { "5002": ZOOM_GRANT } })).status).toBe(400);
      expect((await buildAccommodationsPreview(getDb(), a, { section: "5002" })).others_count).toBe(0);

      await getDb().insert(access_grants).values({
        grantee_email: OTHER_TEACHER_EMAIL,
        scope_kind: "assessment",
        scope_id: a.id,
        level: "edit",
        granted_by_sub: TEACHER,
        granted_by_email: TEACHER_EMAIL,
        accepted_at: new Date(),
      });
      expect(await sectionOptions(a.id)).toContain("5002");
      expect((await buildAccommodationsPreview(getDb(), a, { section: "5002" })).others_count).toBe(1);
    } finally {
      await getDb()
        .delete(roster_section_teachers)
        .where(eq(roster_section_teachers.teacher_ps_id, "roster-co-shared"));
    }
  });

  test("a grantee who has not accepted adds no periods; once accepted, theirs count", async () => {
    const a = await seed({});
    await getDb().insert(access_grants).values({
      grantee_email: OTHER_TEACHER_EMAIL,
      scope_kind: "assessment",
      scope_id: a.id,
      level: "view",
      granted_by_sub: TEACHER,
      granted_by_email: TEACHER_EMAIL,
    });
    principal = { sub: TEACHER, role: "staff", email: TEACHER_EMAIL };
    expect(await sectionOptions(a.id)).not.toContain("5002");
    const refused = await patch(a.id, { section_accommodations: { "5002": ZOOM_GRANT } });
    expect(refused.status).toBe(400);
    expect((await buildAccommodationsPreview(getDb(), a, { section: "5002" })).others_count).toBe(0);

    await getDb().update(access_grants).set({ accepted_at: new Date() }).where(eq(access_grants.scope_id, a.id));
    expect(await sectionOptions(a.id)).toContain("5002");
    expect((await patch(a.id, { section_accommodations: { "5002": ZOOM_GRANT } })).status).toBe(200);
    // Once accepted, the grantee's period is read: Cy (5002) is counted, so the
    // 0 above came from the pending gate, not from an empty period.
    expect((await buildAccommodationsPreview(getDb(), a, { section: "5002" })).others_count).toBe(1);
  });

  test("the preview names nobody from a stored one, and ?section= counts nobody", async () => {
    const a = await seed({ "5002": ZOOM_GRANT });
    const all = await buildAccommodationsPreview(getDb(), a);
    expect(all.students.some((s) => s.roster_ps_id === BIOLOGY_STUDENT.ps_id)).toBe(false);
    const one = await buildAccommodationsPreview(getDb(), a, { section: "5002" });
    expect(one.students).toEqual([]);
    expect(one.others_count).toBe(0);

    // A period the owner teaches is unchanged: both its students counted.
    const plain = await seed({});
    expect((await buildAccommodationsPreview(getDb(), plain, { section: "5001" })).others_count).toBe(2);
  });

  test("a taught student also enrolled in one is still listed with its grant (delivery applies it)", async () => {
    const db = getDb();
    // Ben (5001, taught) also enrolled in 5002 (not taught here).
    await db.insert(roster_enrollments).values({
      ps_id: "f2-test-enrolment",
      student_ps_id: OTHER_STUDENT.ps_id,
      section_ps_id: "5002",
      dateenrolled: "2000-01-01",
      dateleft: "2999-12-31",
      last_seen_snapshot_id: "f2-test",
    });
    try {
      const a = await seed({ "5002": ZOOM_GRANT });
      const all = await buildAccommodationsPreview(db, a);
      expect(all.students.map((s) => s.roster_ps_id)).toEqual([OTHER_STUDENT.ps_id]);
      expect(all.students[0]!.tools).toEqual([
        { tool_id: "zoom", value: "2X", exception: false, construct_altering: false, from_record_of: null, from_section: true },
      ]);
      const one = await buildAccommodationsPreview(db, a, { section: "5002" });
      expect(one.students.map((s) => s.roster_ps_id)).toEqual([OTHER_STUDENT.ps_id]);
      expect(one.others_count).toBe(0);
    } finally {
      await db.delete(roster_enrollments).where(eq(roster_enrollments.ps_id, "f2-test-enrolment"));
    }
  });
});
