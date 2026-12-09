// Rubric shapes: failed-score response ids → their items'
// rubric structure. The flags must catch the shapes that confuse the model,
// and the printed text must carry no descriptor, stem or student text — it
// lands in CloudWatch.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import type { Rubric } from "@secure-test/schema";
import { closeDb, getDb } from "../db/client";
import { assessments, attempts, items, responses, students } from "../db/schema";
import {
  formatRubricShapes,
  isUuid,
  loadRubricShapes,
  numberInLabel,
  partMarkers,
  rubricFlags,
} from "../lib/observability/rubricShape";

const analytic = (criteria: Rubric["criteria"]): Rubric => ({ style: "analytic", criteria });

describe("rubricFlags", () => {
  test("a clean rubric has no flags", () => {
    const r = analytic([
      {
        id: "c1",
        name: "Claim",
        levels: [
          { id: "l1", label: "Beginning", points: 1 },
          { id: "l2", label: "Developing", points: 2 },
        ],
      },
      {
        id: "c2",
        name: "Evidence",
        levels: [
          { id: "l3", label: "4 - Exceeds", points: 4 },
          { id: "l4", label: "3 - Meets", points: 3 },
        ],
      },
    ]);
    expect(rubricFlags(r)).toEqual([]);
  });

  test("duplicate criterion and level ids", () => {
    const r = analytic([
      { id: "c1", name: "A", levels: [{ id: "l1", label: "x", points: 0 }, { id: "l2", label: "y", points: 1 }] },
      { id: "c1", name: "B", levels: [{ id: "l1", label: "x", points: 0 }, { id: "l3", label: "y", points: 2 }] },
    ]);
    const flags = rubricFlags(r);
    expect(flags).toContain('duplicate criterion id "c1" (×2)');
    expect(flags).toContain('duplicate level id "l1" (×2)');
  });

  test("a number in a label that differs from the points", () => {
    const r = analytic([
      {
        id: "c1",
        name: "Claim",
        levels: [
          { id: "l1", label: "0 - No evidence", points: 1 },
          { id: "l2", label: "2 - Proficient", points: 2 },
        ],
      },
    ]);
    expect(rubricFlags(r)).toEqual(['level "l1" label says 0, points 1']);
  });

  test("points out of order, and two levels sharing points", () => {
    const r = analytic([
      {
        id: "c1",
        name: "Claim",
        levels: [
          { id: "l1", label: "a", points: 2 },
          { id: "l2", label: "b", points: 4 },
          { id: "l3", label: "c", points: 2 },
        ],
      },
    ]);
    const flags = rubricFlags(r);
    expect(flags).toContain('criterion "c1" level points out of order (2, 4, 2)');
    expect(flags).toContain('criterion "c1" levels "l1" and "l3" share 2 points');
  });

  test("a criterion name holding several numbered parts", () => {
    expect(partMarkers("1a) Claim 1b) Counterclaim")).toBe(2);
    expect(partMarkers("Part 1 and Part 2")).toBe(2);
    expect(partMarkers("Claim")).toBe(0);
    expect(partMarkers("Uses 3 sources")).toBe(0);
    const r = analytic([
      { id: "c1", name: "a) Thesis b) Support", levels: [{ id: "l1", label: "x", points: 0 }, { id: "l2", label: "y", points: 1 }] },
    ]);
    expect(rubricFlags(r)).toEqual(['criterion "c1" name has 2 numbered parts']);
  });

  test("a single-point view's meets/exceeds twins are not flagged", () => {
    const sp: Rubric = {
      style: "single_point",
      criteria: [{ id: "t1", name: "Thesis", levels: [{ id: "t1l", label: "Target", points: 3 }] }],
    };
    expect(rubricFlags(sp)).toEqual([]);
  });

  test("an analytic rubric's own .exceeds level is still checked for shared points", () => {
    const r = analytic([
      {
        id: "c1",
        name: "Claim",
        levels: [
          { id: "t.meets", label: "Meets", points: 3 },
          { id: "t.exceeds", label: "Exceeds", points: 3 },
        ],
      },
    ]);
    expect(rubricFlags(r)).toEqual(['criterion "c1" levels "t.meets" and "t.exceeds" share 3 points']);
  });

  test("numberInLabel / isUuid", () => {
    expect(numberInLabel("Level 2.5")).toBe(2.5);
    expect(numberInLabel("Meets")).toBeNull();
    expect(isUuid("4f7865da-b612-467f-9fcc-940da55d1157")).toBe(true);
    expect(isUuid("x'; drop table items; --")).toBe(false);
  });
});

// ---- DB: the response → item join -------------------------------------

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(`rubric-shape tests require the test DB; got: ${url}`);
  }
};

const OWNER = "rubric-shape-owner";
const STEM = "STEM-SENTINEL write about it";
const ESSAY = "ESSAY-SENTINEL the student's words";
const DESCRIPTOR = "DESCRIPTOR-SENTINEL";

const clear = async () => {
  await getDb().execute(sql`truncate table assessments restart identity cascade`);
  await getDb().execute(sql`delete from students where owner_sub = ${OWNER}`);
};

beforeAll(async () => {
  expectTestDb();
  await clear();
});
afterEach(clear);
afterAll(async () => {
  await closeDb();
});

async function seed() {
  const db = getDb();
  const rubric = analytic([
    {
      id: "c1",
      name: "Claim",
      levels: [
        { id: "l1", label: "0 - None", points: 1, descriptor: DESCRIPTOR },
        { id: "l2", label: "Strong", points: 2 },
      ],
    },
  ]);
  const [a] = await db
    .insert(assessments)
    .values({ owner_sub: OWNER, owner_email: "owner@example.test", name: "Shapes" })
    .returning();
  const [essay] = await db
    .insert(items)
    .values({
      assessment_id: a!.id,
      position: 0,
      type: "essay",
      stem: STEM,
      config: { scoring_method: "ai", rubric },
    })
    .returning();
  const [bare] = await db
    .insert(items)
    .values({ assessment_id: a!.id, position: 1, type: "essay", stem: STEM })
    .returning();
  const responseIds: string[] = [];
  for (const [n, item] of [essay, essay, bare].entries()) {
    const [stu] = await db
      .insert(students)
      .values({ owner_sub: OWNER, ssid: `shape-${n}`, name: `Shape ${n}` })
      .returning();
    const [att] = await db
      .insert(attempts)
      .values({ assessment_id: a!.id, student_id: stu!.id, status: "submitted", submitted_at: new Date() })
      .returning();
    const [resp] = await db
      .insert(responses)
      .values({ attempt_id: att!.id, item_id: item!.id, response: { type: "essay", text: ESSAY } })
      .returning();
    responseIds.push(resp!.id);
  }
  return { assessmentId: a!.id, essayId: essay!.id, bareId: bare!.id, responseIds };
}

describe("loadRubricShapes", () => {
  test("groups responses by item, reports missing ids, and prints structure only", async () => {
    const s = await seed();
    const missing = "00000000-0000-4000-8000-000000000000";
    const report = await loadRubricShapes(getDb(), [...s.responseIds, s.responseIds[0]!, missing]);

    expect(report.requested).toBe(4);
    expect(report.missing).toEqual([missing]);
    expect(report.items.map((i) => [i.item_id, i.responses, i.method])).toEqual([
      [s.essayId, 2, "ai"],
      [s.bareId, 1, "human"],
    ]);
    expect(report.items[0]!.assessment_id).toBe(s.assessmentId);

    const text = formatRubricShapes(report);
    expect(text).toContain(`item ${s.essayId}`);
    expect(text).toContain('level l1         points=1     label="0 - None"');
    expect(text).toContain('level "l1" label says 0, points 1');
    expect(text).toContain("(no rubric)");
    for (const secret of [STEM, ESSAY, DESCRIPTOR]) expect(text).not.toContain(secret);
  });

  test("the read runs in a READ ONLY transaction", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const real = getDb();
    const spy = {
      transaction: (fn: (tx: unknown) => Promise<unknown>) =>
        real.transaction(async (tx) => {
          // After the function's own SETs: deleting either fails this.
          const out = await fn(tx);
          const [mode] = (await tx.execute(sql`show transaction_read_only`)) as unknown as Array<Record<string, unknown>>;
          const [to] = (await tx.execute(sql`show statement_timeout`)) as unknown as Array<Record<string, unknown>>;
          seen.push({ ...mode, ...to });
          return out;
        }),
    } as unknown as typeof real;
    await loadRubricShapes(spy, ["00000000-0000-4000-8000-000000000000"]);
    expect(seen).toEqual([{ transaction_read_only: "on", statement_timeout: "30s" }]);
  });
});
