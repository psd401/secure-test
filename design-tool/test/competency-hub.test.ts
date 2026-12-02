// CBA hub (James 2026-12-02): Assessment staff's list of district tasks with
// their case counts, and every scored case waiting for Release across them.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import type { Rubric } from "@secure-test/schema";
import { closeDb, getDb } from "../db/client";
import {
  access_grants,
  assessments,
  attempts,
  competency_assignments,
  item_sets,
  items,
  responses,
  scores,
  students,
} from "../db/schema";
import type { SessionPayload } from "../lib/auth/session";
import { loadCompetencyHub } from "../lib/competency/hub";
import { STUDENT, clearRoster, seedRoster } from "./helpers/roster";

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(`competency hub tests require the test DB; got: ${url}`);
  }
};

const STAFF = { sub: "assessment-office-sub", role: "staff", email: "assessment-office@psd401.net" } as SessionPayload;
const OTHER = { sub: "other-staff-sub", role: "staff", email: "other-staff@psd401.net" } as SessionPayload;
const COUNSELOR = { sub: "cba-counselor-sub", role: "staff", email: "cba-counselor@psd401.net" } as SessionPayload;

beforeAll(async () => {
  expectTestDb();
  await clearRoster();
  await seedRoster();
});

beforeEach(() => {
  process.env.COMPETENCY_ADMIN_EMAILS = STAFF.email;
});

afterEach(async () => {
  delete process.env.COMPETENCY_ADMIN_EMAILS;
  const db = getDb();
  await db.execute(sql`truncate table assessments restart identity cascade`);
  await db.execute(sql`truncate table students restart identity cascade`);
  await db.execute(sql`truncate table access_grants restart identity cascade`);
});

afterAll(async () => {
  await clearRoster();
  await closeDb();
});

const level = (n: number) => ({ id: `l${n}`, label: String(n), points: n });
const RUBRIC = {
  style: "analytic",
  criteria: ["claim", "evidence"].map((id) => ({ id, name: id, levels: [level(4), level(3), level(2), level(1)] })),
} as Rubric;

/** A district task with one option; STUDENT handed in, optionally scored. */
async function seedTask(opts: { name: string; scored?: [number, number]; withdrawn?: boolean; released?: boolean }) {
  const db = getDb();
  const [a] = await db
    .insert(assessments)
    .values({
      owner_sub: STAFF.sub,
      owner_email: STAFF.email!,
      name: opts.name,
      assigned_scope: "district",
      competency_pass_min_points: 3,
      status: "published",
    })
    .returning();
  const [set] = await db.insert(item_sets).values({ assessment_id: a!.id, stimulus_text: "Option 1: The task" }).returning();
  const [final] = await db
    .insert(items)
    .values({ assessment_id: a!.id, item_set_id: set!.id, position: 1, type: "essay", stem: "Final", config: { rubric: RUBRIC } })
    .returning();
  const [assignment] = await db
    .insert(competency_assignments)
    .values({
      assessment_id: a!.id,
      student_ps_id: STUDENT.ps_id,
      item_set_id: set!.id,
      proctor_email: "cba-proctor@psd401.net",
      assigned_by_sub: STAFF.sub,
      assigned_by_email: STAFF.email!,
      status: opts.withdrawn ? "withdrawn" : "in_progress",
    })
    .returning();
  // One overlay row per owner and student, shared by every task here.
  const [student] = await db
    .insert(students)
    .values({ owner_sub: STAFF.sub, roster_ps_id: STUDENT.ps_id, name: "x" })
    .onConflictDoUpdate({ target: [students.owner_sub, students.roster_ps_id], set: { name: "x" } })
    .returning();
  const [attempt] = await db
    .insert(attempts)
    .values({ assessment_id: a!.id, student_id: student!.id, status: "submitted" })
    .returning();
  const [response] = await db
    .insert(responses)
    .values({ attempt_id: attempt!.id, item_id: final!.id, response: { type: "essay", text: "essay" } })
    .returning();
  if (opts.scored) {
    const [claim, evidence] = opts.scored;
    await db.insert(scores).values({
      response_id: response!.id,
      method: "human",
      points: claim + evidence,
      max_points: 8,
      rationale: {
        criterion_scores: [
          { criterion_id: "claim", level_id: `l${claim}`, points: claim, rationale: "" },
          { criterion_id: "evidence", level_id: `l${evidence}`, points: evidence, rationale: "" },
        ],
      },
      scorer: STAFF.sub,
      status: "final",
    });
  }
  if (opts.released) {
    await db
      .update(competency_assignments)
      .set({ status: "released", result: "pass", released_at: new Date(), released_by_email: STAFF.email! })
      .where(eq(competency_assignments.id, assignment!.id));
  }
  return { a: a!, assignment: assignment!, attempt: attempt! };
}

describe("loadCompetencyHub", () => {
  test("lists each task with its counts, and only scored cases as ready to release", async () => {
    const ready = await seedTask({ name: "B task", scored: [3, 2] });
    await seedTask({ name: "A task" }); // handed in, not scored
    const hub = await loadCompetencyHub(getDb(), STAFF);
    expect(hub.tasks.map((t) => [t.name, t.active, t.ready])).toEqual([
      ["A task", 1, 0],
      ["B task", 1, 1],
    ]);
    expect(hub.ready).toHaveLength(1);
    expect(hub.ready[0]).toMatchObject({
      assignment_id: ready.assignment.id,
      assessment_name: "B task",
      option_label: "Option 1: The task",
      result: "needs_revision",
      attempt_id: ready.attempt.id,
      rerelease: false,
    });
  });

  test("withdrawn cases are not counted; a released case does not wait for release", async () => {
    await seedTask({ name: "Withdrawn", scored: [3, 3], withdrawn: true });
    await seedTask({ name: "Released", scored: [3, 3], released: true });
    const hub = await loadCompetencyHub(getDb(), STAFF);
    expect(hub.tasks.map((t) => [t.name, t.active, t.ready])).toEqual([
      ["Released", 1, 0],
      ["Withdrawn", 0, 0],
    ]);
    expect(hub.ready).toEqual([]);
  });

  test("a released case that is rescored waits again, marked as a re-release", async () => {
    const { assignment } = await seedTask({ name: "Rescored", scored: [3, 3], released: true });
    // A newer final score than the release (e.g. after a pass back).
    const db = getDb();
    const [resp] = await db.select({ id: responses.id }).from(responses);
    await db.update(scores).set({ status: "superseded" }).where(eq(scores.response_id, resp!.id));
    await db.insert(scores).values({
      response_id: resp!.id,
      method: "human",
      points: 5,
      max_points: 8,
      rationale: {
        criterion_scores: [
          { criterion_id: "claim", level_id: "l3", points: 3, rationale: "" },
          { criterion_id: "evidence", level_id: "l2", points: 2, rationale: "" },
        ],
      },
      scorer: STAFF.sub,
      status: "final",
      created_at: new Date(Date.now() + 60_000),
    });
    const hub = await loadCompetencyHub(db, STAFF);
    expect(hub.ready).toHaveLength(1);
    expect(hub.ready[0]).toMatchObject({ assignment_id: assignment.id, result: "needs_revision", rerelease: true });
  });

  test("a counselor's school-scoped access does not reach the hub", async () => {
    await seedTask({ name: "Task", scored: [3, 3] });
    await getDb().insert(access_grants).values({
      grantee_email: COUNSELOR.email!,
      scope_kind: "school",
      scope_id: "fixture-school",
      level: "run",
      granted_by_sub: STAFF.sub,
      granted_by_email: STAFF.email!,
    });
    expect(await loadCompetencyHub(getDb(), COUNSELOR)).toEqual({ tasks: [], ready: [] });
  });

  test("a staff member who is not Assessment staff gets an empty hub", async () => {
    await seedTask({ name: "Task", scored: [3, 3] });
    const hub = await loadCompetencyHub(getDb(), OTHER);
    expect(hub).toEqual({ tasks: [], ready: [] });
  });
});
