// P-3 (docs/cba-page-flow-design.md, "Unscored questions"): an essay may be
// marked unscored — a planning or notes question worth no points that never
// enters the scoring queue. These tests hold the rules: the API stores and
// refuses it, the max is 0, every total / count leaves it out instead of
// counting it as awaiting a score, the queue and the manual-score routes skip
// or refuse it, the teacher bundle carries it, and a competency case's state
// is unaffected by an unscored planning essay.
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from "bun:test";
import { asc, eq, sql } from "drizzle-orm";
import { ItemBundleSchema, type Rubric } from "@secure-test/schema";
import { closeDb, getDb } from "../db/client";
import {
  assessments,
  attempts,
  competency_assignments,
  item_sets,
  items,
  responses,
  scores,
  students,
} from "../db/schema";
import { SESSION_COOKIE_NAME } from "../lib/auth/session";
import * as headersMod from "next/headers";
import * as sessionMod from "../lib/auth/session";
import { isUnscoredItem, itemMaxPoints, naturalMaxPoints } from "../lib/scoring/maxPoints";
import { buildResults } from "../lib/scoring/results";
import { buildFeedback, type FeedbackItemInput } from "../lib/feedback/buildFeedback";
import { buildItemAnalytics } from "../lib/reporting/analytics";
import { buildEvidencePackFromData } from "../lib/insights/evidencePack";
import { loadCaseStates } from "../lib/competency/caseState";
import { viewMaxInput, rowToView, toggleUnscored } from "../app/dashboard/[id]/editorModel";
import type { ItemRow } from "../db/schema";
import { STUDENT, clearRoster, seedRoster } from "./helpers/roster";

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(`unscored-items tests require the test DB DATABASE_URL; got: ${url}`);
  }
};

let originalSessionSecret: string | undefined;
let mockSub: string | null = null;

mock.module("next/headers", () => ({
  ...headersMod,
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (mockSub && name === SESSION_COOKIE_NAME ? { value: "x" } : undefined),
  }),
}));

mock.module("../lib/auth/session", () => ({
  ...sessionMod,
  readSessionFromCookies: async () => (mockSub ? { sub: mockSub, role: "staff" } : null),
}));

const OWNER = "unscored-teacher";

beforeAll(() => {
  expectTestDb();
  originalSessionSecret = process.env.DESIGN_TOOL_SESSION_SECRET;
  process.env.DESIGN_TOOL_SESSION_SECRET = "test-session-secret-do-not-use";
  mockSub = OWNER;
});

afterEach(async () => {
  mockSub = OWNER;
  const db = getDb();
  await db.execute(sql`truncate table assessments restart identity cascade`);
  await db.execute(sql`truncate table students restart identity cascade`);
});

afterAll(async () => {
  await closeDb();
  if (originalSessionSecret === undefined) delete process.env.DESIGN_TOOL_SESSION_SECRET;
  else process.env.DESIGN_TOOL_SESSION_SECRET = originalSessionSecret;
});

const RUBRIC: Rubric = {
  style: "holistic",
  criteria: [
    {
      id: "overall",
      name: "Overall",
      levels: [
        { id: "l1", label: "Emerging", points: 2 },
        { id: "l2", label: "Proficient", points: 4 },
      ],
    },
  ],
};

const ESSAY = { type: "essay", stem: "Plan your answer." };

// --- route helpers -----------------------------------------------------------

async function createAssessment(name: string): Promise<string> {
  const { POST } = await import("../app/api/assessments/route");
  const res = await POST(
    new Request("http://localhost/api/assessments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    }),
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as { assessment: { id: string } }).assessment.id;
}

async function createItem(aid: string, body: unknown) {
  const { POST } = await import("../app/api/assessments/[id]/items/route");
  return POST(
    new Request(`http://localhost/api/assessments/${aid}/items`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: aid }) },
  );
}

async function patchItem(aid: string, itemId: string, body: unknown) {
  const { PATCH } = await import("../app/api/assessments/[id]/items/[itemId]/route");
  return PATCH(
    new Request(`http://localhost/api/assessments/${aid}/items/${itemId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: aid, itemId }) },
  );
}

async function publish(aid: string) {
  const { PATCH } = await import("../app/api/assessments/[id]/route");
  const res = await PATCH(
    new Request(`http://localhost/api/assessments/${aid}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "published" }),
    }),
    { params: Promise.resolve({ id: aid }) },
  );
  expect(res.status).toBe(200);
}

async function exportAssessment(aid: string) {
  const { GET } = await import("../app/api/assessments/[id]/export/route");
  return GET(new Request(`http://localhost/api/assessments/${aid}/export`), {
    params: Promise.resolve({ id: aid }),
  });
}

async function importBundle(body: unknown) {
  const { POST } = await import("../app/api/assessments/import/route");
  return POST(
    new Request("http://localhost/api/assessments/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

const itemOf = async (res: Response) =>
  ((await res.json()) as { item: { id: string; config: Record<string, unknown>; points?: number | null } }).item;

async function rowsOf(aid: string) {
  return getDb().select().from(items).where(eq(items.assessment_id, aid)).orderBy(asc(items.position));
}

// --- pure rules --------------------------------------------------------------

describe("max points", () => {
  test("an unscored essay is worth 0, whatever weight the row carries", () => {
    const unscored = { type: "essay" as const, config: { unscored: true }, points: 3 };
    expect(isUnscoredItem(unscored)).toBe(true);
    expect(naturalMaxPoints(unscored)).toBe(0);
    expect(itemMaxPoints(unscored)).toBe(0);
    expect(itemMaxPoints({ type: "essay", config: {}, points: null })).toBe(1);
    // The flag means nothing on another type (the API never stores it there).
    expect(isUnscoredItem({ type: "short_text", config: { unscored: true } })).toBe(false);
  });

  test("the editor's view carries the flag, so its totals match the server", () => {
    const row = {
      id: "i1",
      position: 0,
      item_set_id: null,
      type: "essay",
      stem: "Plan",
      choices: [],
      correct_choice_ids: [],
      correct_answer: null,
      config: { unscored: true },
      standards: [],
      points: null,
    } as unknown as ItemRow;
    const view = rowToView(row);
    expect(view.unscored).toBe(true);
    expect(itemMaxPoints(viewMaxInput(view))).toBe(0);
  });

  test("editor: ticking Unscored then unticking puts the rubric, method and points back", () => {
    const view = rowToView({
      id: "00000000-0000-4000-8000-000000000002",
      assessment_id: "00000000-0000-4000-8000-000000000003",
      position: 0,
      item_set_id: null,
      type: "essay",
      stem: "Final response",
      choices: [],
      correct_choice_ids: [],
      correct_answer: null,
      config: { rubric: RUBRIC, scoring_method: "human" },
      standards: [],
      points: 6,
    } as unknown as ItemRow);
    const on = toggleUnscored(view, true, null);
    expect(on.item.unscored).toBe(true);
    expect(on.item.rubric).toBeNull();
    expect(on.item.scoring_method).toBeNull();
    expect(on.item.points).toBeNull();
    expect(itemMaxPoints(viewMaxInput(on.item))).toBe(0);
    const off = toggleUnscored(on.item, false, on.stash);
    expect(off.item.unscored).toBeNull();
    expect(off.item.rubric).toEqual(RUBRIC);
    expect(off.item.scoring_method).toBe("human");
    expect(off.item.points).toBe(6);
    expect(off.stash).toBeNull();
    // No stash (the page was reloaded in between): only the flag clears.
    const bare = toggleUnscored(on.item, false, null);
    expect(bare.item.unscored).toBeNull();
    expect(bare.item.rubric).toBeNull();
  });
});

describe("instant feedback", () => {
  const mc = {
    id: "mc",
    position: 0,
    type: "multiple_choice_single",
    choices: [
      { id: "a", text: "A" },
      { id: "b", text: "B" },
    ],
    correct_choice_ids: ["a"],
    correct_answer: null,
    config: {},
    points: null,
  } as unknown as FeedbackItemInput;
  const plan = {
    id: "plan",
    position: 1,
    type: "essay",
    choices: [],
    correct_choice_ids: [],
    correct_answer: null,
    config: { unscored: true },
    points: null,
  } as unknown as FeedbackItemInput;
  const essay = { ...plan, id: "essay", position: 2, config: {} } as FeedbackItemInput;

  test("an unscored question adds no line and no pending count; numbers keep their positions", () => {
    const fb = buildFeedback({
      settings: { student_feedback: "right_wrong" } as never,
      items: [mc, plan, essay],
      responses: new Map([
        ["mc", { type: "multiple_choice_single", choice_id: "a" }],
        ["plan", { type: "essay", text: "notes" }],
        ["essay", { type: "essay", text: "answer" }],
      ]) as never,
      finals: new Map([["mc", { points: 1, max_points: 1 }]]),
    });
    expect(fb).not.toBeNull();
    expect(fb!.pending_count).toBe(1); // the scored essay only
    expect(fb!.earned).toBe(1);
    expect(fb!.max_auto).toBe(1);
    expect(fb!.items!.map((i) => [i.item_id, i.number])).toEqual([
      ["mc", 1],
      ["essay", 3],
    ]);
  });
});

describe("item analytics and the evidence pack", () => {
  test("analytics never count an unscored question's answers as unscored", () => {
    const [a] = buildItemAnalytics(
      [{ id: "plan", position: 0, type: "essay", max_points: 0, unscored: true }],
      [{ item_id: "plan", response: null, points: null }],
      1,
    );
    expect(a).toMatchObject({ answered_count: 1, unscored_count: 0, p_value: null });
  });

  test("the evidence pack leaves the question out entirely", () => {
    const { pack } = buildEvidencePackFromData({
      assessment: {
        title: "T",
        items: [
          { id: "mc", position: 0, type: "short_text", stem: "Q", max_points: 1, standards: [], correct_answer: "x" },
          { id: "plan", position: 1, type: "essay", stem: "Plan", max_points: 0, unscored: true, standards: [] },
        ],
      },
      section: null,
      attempts: [{ attempt_id: "at1", status: "submitted", display_name: "S" }],
      responses: [
        { response_id: "r1", attempt_id: "at1", item_id: "mc", response: null, final: { points: 1, max_points: 1, rationale: null } },
        { response_id: "r2", attempt_id: "at1", item_id: "plan", response: null, final: null },
      ],
      open_alert_response_ids: new Set(),
    });
    expect(pack.scope.unscored_responses).toBe(0);
    expect(pack.scope.scored).toBe(1);
    expect(pack.assessment.max_points).toBe(1);
    expect(pack.assessment.items.map((i) => i.label)).toEqual(["Q1"]);
  });
});

// --- the item API ------------------------------------------------------------

describe("the item API", () => {
  test("stored only when true; cleared when turned off", async () => {
    const aid = await createAssessment("unscored");
    const created = await itemOf(await createItem(aid, { ...ESSAY, unscored: true }));
    expect(created.config.unscored).toBe(true);

    const off = await patchItem(aid, created.id, { ...ESSAY, unscored: false });
    expect(off.status).toBe(200);
    expect((await itemOf(off)).config.unscored).toBeUndefined();

    const plain = await itemOf(await createItem(aid, ESSAY));
    expect(plain.config.unscored).toBeUndefined();
  });

  test("refused with a rubric, or with an ai / hybrid method", async () => {
    const aid = await createAssessment("unscored refusals");
    const withRubric = await createItem(aid, { ...ESSAY, unscored: true, rubric: RUBRIC });
    expect(withRubric.status).toBe(400);
    expect(JSON.stringify(await withRubric.json())).toContain("unscored question cannot have a rubric");
    for (const method of ["ai", "hybrid"]) {
      const res = await createItem(aid, { ...ESSAY, unscored: true, rubric: RUBRIC, scoring_method: method });
      expect(res.status).toBe(400);
      const detail = ((await res.json()) as { detail: string }).detail;
      expect(detail).toContain("cannot be scored with");
      expect(detail).toContain(method);
    }
    // human is the essay default and is fine (and not stored).
    const human = await createItem(aid, { ...ESSAY, unscored: true, scoring_method: "human" });
    expect(human.status).toBe(201);
    expect((await itemOf(human)).config).toEqual({ unscored: true });
  });

  test("a PATCH that turns it on drops a method kept from the stored row", async () => {
    const aid = await createAssessment("unscored preserve");
    const created = await itemOf(await createItem(aid, { ...ESSAY, scoring_method: "human" }));
    expect(created.config.scoring_method).toBe("human");
    // scoring_method omitted = preserve; unscored drops it anyway.
    const on = await patchItem(aid, created.id, { ...ESSAY, unscored: true });
    expect(on.status).toBe(200);
    expect((await itemOf(on)).config).toEqual({ unscored: true });
  });

  test("an unscored essay never keeps a point weight", async () => {
    const aid = await createAssessment("unscored weight");
    const created = await createItem(aid, { ...ESSAY, unscored: true, points: 5 });
    expect(created.status).toBe(201);
    expect((await itemOf(created)).points).toBeNull();

    const weighted = await itemOf(await createItem(aid, { ...ESSAY, points: 5 }));
    expect(weighted.points).toBe(5);
    // Turning Unscored on with points omitted clears the stored weight.
    const on = await patchItem(aid, weighted.id, { ...ESSAY, unscored: true });
    expect(on.status).toBe(200);
    expect((await itemOf(on)).points).toBeNull();
  });

  test("a non-essay item never stores it", async () => {
    const aid = await createAssessment("unscored other types");
    const res = await createItem(aid, {
      type: "short_text",
      stem: "Capital?",
      correct_answer: "Olympia",
      unscored: true,
    });
    expect(res.status).toBe(201);
    expect((await itemOf(res)).config.unscored).toBeUndefined();
  });

  test("the publish lock refuses changing it (it changes points)", async () => {
    const aid = await createAssessment("unscored lock");
    const plain = await itemOf(await createItem(aid, ESSAY));
    const plan = await itemOf(await createItem(aid, { ...ESSAY, unscored: true }));
    await publish(aid);
    expect((await patchItem(aid, plain.id, { ...ESSAY, unscored: true })).status).toBe(409);
    expect((await patchItem(aid, plan.id, ESSAY)).status).toBe(409);
  });
});

describe("export / import", () => {
  test("export emits it only when on; import brings it back", async () => {
    const aid = await createAssessment("unscored export");
    expect((await createItem(aid, ESSAY)).status).toBe(201);
    expect((await createItem(aid, { ...ESSAY, unscored: true })).status).toBe(201);

    const exp = await exportAssessment(aid);
    expect(exp.status).toBe(200);
    const bundle = ItemBundleSchema.parse(await exp.json());
    const [plain, plan] = bundle.items;
    expect(plain).not.toHaveProperty("unscored");
    expect(plan).toHaveProperty("unscored", true);

    const res = await importBundle(bundle);
    expect(res.status).toBe(201);
    const { assessment } = (await res.json()) as { assessment: { id: string } };
    const rows = await rowsOf(assessment.id);
    expect(rows[0]?.config.unscored).toBeUndefined();
    expect(rows[1]?.config).toEqual({ unscored: true });
  });

  test("import drops the flag (keeping the rubric) when a file pairs it with a rubric", async () => {
    const aid = await createAssessment("unscored import clamp");
    expect((await createItem(aid, ESSAY)).status).toBe(201);
    const bundle = ItemBundleSchema.parse(await (await exportAssessment(aid)).json());
    // A hand-edited file: the export leaves a hidden rubric out, so add one.
    const tampered = {
      ...bundle,
      items: bundle.items.map((it) => ({ ...it, unscored: true, rubric: RUBRIC, scoring_method: "ai" })),
    };
    const res = await importBundle(tampered);
    expect(res.status).toBe(201);
    const { assessment } = (await res.json()) as { assessment: { id: string } };
    const [row] = await rowsOf(assessment.id);
    expect(row?.config.unscored).toBeUndefined();
    expect(row?.config.rubric).toEqual(RUBRIC);
    expect(row?.config.scoring_method).toBe("ai");
  });
});

// --- results, queue, manual score -------------------------------------------

/** MC (auto final 1/1) + unscored planning essay + human essay, all answered. */
async function seedHandIn() {
  const db = getDb();
  const [a] = await db.insert(assessments).values({ owner_sub: OWNER, name: "Unscored results" }).returning();
  const [mc, plan, essay] = await db
    .insert(items)
    .values([
      {
        assessment_id: a!.id,
        position: 0,
        type: "multiple_choice_single",
        stem: "MC",
        choices: [
          { id: "a", text: "A" },
          { id: "b", text: "B" },
        ],
        correct_choice_ids: ["a"],
      },
      { assessment_id: a!.id, position: 1, type: "essay", stem: "Plan", config: { unscored: true } },
      { assessment_id: a!.id, position: 2, type: "essay", stem: "Essay" },
    ])
    .returning();
  const [student] = await db.insert(students).values({ owner_sub: OWNER, ssid: "1", name: "S" }).returning();
  const [attempt] = await db
    .insert(attempts)
    .values({ assessment_id: a!.id, student_id: student!.id, status: "submitted", submitted_at: new Date() })
    .returning();
  const [mcR, planR, essayR] = await db
    .insert(responses)
    .values([
      { attempt_id: attempt!.id, item_id: mc!.id, response: { type: "multiple_choice_single", choice_id: "a" } },
      { attempt_id: attempt!.id, item_id: plan!.id, response: { type: "essay", text: "my notes" } },
      { attempt_id: attempt!.id, item_id: essay!.id, response: { type: "essay", text: "my essay" } },
    ])
    .returning();
  await db.insert(scores).values({
    response_id: mcR!.id,
    method: "auto",
    points: 1,
    max_points: 1,
    scorer: "auto",
    status: "final",
  });
  return { a: a!, planR: planR!, essayR: essayR! };
}

describe("results", () => {
  test("an answered unscored essay is not awaiting a score and is out of the total and max", async () => {
    const { a, essayR } = await seedHandIn();
    let [row] = (await buildResults(a.id)).rows;
    expect(row!.cells.map((c) => c.status)).toEqual(["final", "no_points", "unscored"]);
    expect(row!.answered_count).toBe(3);
    expect(row!.unscored_count).toBe(1); // the scored essay only
    expect(row!.max_points).toBe(2); // MC 1 + essay 1; the plan adds 0
    expect(row!.percent).toBeNull();

    // Score the real essay: nothing left awaiting, so the percent appears.
    await getDb().insert(scores).values({
      response_id: essayR.id,
      method: "human",
      points: 1,
      max_points: 1,
      scorer: OWNER,
      status: "final",
      reviewed_by_sub: OWNER,
    });
    [row] = (await buildResults(a.id)).rows;
    expect(row!.unscored_count).toBe(0);
    expect(row!.total_points).toBe(2);
    expect(row!.percent).toBe(100);
  });
});

describe("review queue and manual scores", () => {
  async function getQueue(aid: string) {
    const { GET } = await import("../app/api/assessments/[id]/review-queue/route");
    const res = await GET(new Request(`http://localhost/api/assessments/${aid}/review-queue`), {
      params: Promise.resolve({ id: aid }),
    });
    expect(res.status).toBe(200);
    return (await res.json()) as { entries: Array<{ response_id: string }> };
  }

  async function postScore(route: "score" | "change-score", responseId: string, body: unknown) {
    const { POST } = await import(`../app/api/responses/[responseId]/${route}/route`);
    return (POST as (r: Request, c: unknown) => Promise<Response>)(
      new Request(`http://localhost/api/responses/${responseId}/${route}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ responseId }) },
    );
  }

  test("the queue omits an unscored question", async () => {
    const { a, planR, essayR } = await seedHandIn();
    const ids = (await getQueue(a.id)).entries.map((e) => e.response_id);
    expect(ids).toContain(essayR.id);
    expect(ids).not.toContain(planR.id);
  });

  test("manual score and change score refuse it (item_unscored)", async () => {
    const { planR } = await seedHandIn();
    const scored = await postScore("score", planR.id, { points: 1, max_points: 1 });
    expect(scored.status).toBe(409);
    expect(await scored.json()).toMatchObject({ error: "item_unscored" });

    // A stray final (written before the question was marked unscored) still
    // cannot be changed.
    await getDb().insert(scores).values({
      response_id: planR.id,
      method: "human",
      points: 1,
      max_points: 1,
      scorer: OWNER,
      status: "final",
      reviewed_by_sub: OWNER,
    });
    const changed = await postScore("change-score", planR.id, { points: 0, max_points: 1, reason: "x" });
    expect(changed.status).toBe(409);
    expect(await changed.json()).toMatchObject({ error: "item_unscored" });
  });
});

// --- competency --------------------------------------------------------------

describe("competency case state", () => {
  beforeAll(async () => {
    await clearRoster();
    await seedRoster();
  });
  afterAll(async () => {
    await clearRoster();
  });

  test("an unscored planning essay — even placed after the final — changes nothing", async () => {
    const db = getDb();
    const analytic = {
      style: "analytic",
      criteria: ["claim", "evidence"].map((id) => ({
        id,
        name: id,
        levels: [4, 3, 2, 1].map((n) => ({ id: `l${n}`, label: String(n), points: n })),
      })),
    } as Rubric;
    const [a] = await db
      .insert(assessments)
      .values({
        owner_sub: OWNER,
        name: "CBA",
        assigned_scope: "district",
        competency_pass_min_points: 3,
        status: "published",
      })
      .returning();
    const [set] = await db.insert(item_sets).values({ assessment_id: a!.id }).returning();
    const [plan, final, notes] = await db
      .insert(items)
      .values([
        { assessment_id: a!.id, item_set_id: set!.id, position: 0, type: "essay", stem: "Plan", config: { unscored: true } },
        { assessment_id: a!.id, item_set_id: set!.id, position: 1, type: "essay", stem: "Final", config: { rubric: analytic } },
        { assessment_id: a!.id, item_set_id: set!.id, position: 2, type: "essay", stem: "Notes", config: { unscored: true } },
      ])
      .returning();
    const [assignment] = await db
      .insert(competency_assignments)
      .values({
        assessment_id: a!.id,
        student_ps_id: STUDENT.ps_id,
        item_set_id: set!.id,
        proctor_email: "cba-proctor@example.org",
        assigned_by_sub: OWNER,
        assigned_by_email: "office@example.org",
        status: "in_progress",
      })
      .returning();
    const [student] = await db
      .insert(students)
      .values({ owner_sub: OWNER, roster_ps_id: STUDENT.ps_id, name: "x" })
      .returning();
    const [attempt] = await db
      .insert(attempts)
      .values({ assessment_id: a!.id, student_id: student!.id, status: "submitted", submitted_at: new Date() })
      .returning();
    const [, finalR] = await db
      .insert(responses)
      .values([
        { attempt_id: attempt!.id, item_id: plan!.id, response: { type: "essay", text: "plan" } },
        { attempt_id: attempt!.id, item_id: final!.id, response: { type: "essay", text: "final" } },
        { attempt_id: attempt!.id, item_id: notes!.id, response: { type: "essay", text: "notes" } },
      ])
      .returning();

    const state = async () => (await loadCaseStates(db, a!, [assignment!])).get(assignment!.id)!;
    expect((await state()).status).toBe("handed_in");

    await db.insert(scores).values({
      response_id: finalR!.id,
      method: "human",
      points: 7,
      max_points: 8,
      rationale: {
        criterion_scores: [
          { criterion_id: "claim", level_id: "l3", points: 3, rationale: "" },
          { criterion_id: "evidence", level_id: "l4", points: 4, rationale: "" },
        ],
      },
      scorer: OWNER,
      status: "final",
    });
    expect(await state()).toMatchObject({ status: "scored", result: "pass", attempt_id: attempt!.id });

    // And the results row: the two unscored answers hold nothing back.
    const [row] = (await buildResults(a!.id)).rows;
    expect(row!.unscored_count).toBe(0);
    expect(row!.max_points).toBe(8);
    expect(row!.percent).toBe(88);
  });
});
