// CBA page flow: the server half on the test DB. A question may start a new
// page inside its set (`config.page_break_before`, any type), and a set may
// show the student's own answers to other questions of the SAME test as
// extra source tabs (`item_sets.answer_sources`). The item API stores and
// clears the flag; the item-set PATCH refuses an answer source that is not an
// essay / short-text question of this assessment; export and import carry
// both (import remapping the ids). Delivery, including the competency option
// filter, is in competency-delivery.test.ts; the preview in
// preview-interactive.test.ts.
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "../db/client";
import { assessments, item_sets, items } from "../db/schema";
import { SESSION_COOKIE_NAME } from "../lib/auth/session";
import * as headersMod from "next/headers";
import * as sessionMod from "../lib/auth/session";
import { ItemBundleSchema } from "@secure-test/schema";
import { buildExportBundle } from "../lib/api/exportBundle";
import { importBundleForOwner, isImportBundleError } from "../lib/api/importBundle";

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(`CBA page flow tests require the test DB; got: ${url}`);
  }
};

const TEACHER = "page-flow-teacher";
const TEACHER_EMAIL = "page-flow-teacher@example.org";

type Principal = { sub: string; role: string; email?: string } | null;
let principal: Principal = null;

mock.module("next/headers", () => ({
  ...headersMod,
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) =>
      principal && name === SESSION_COOKIE_NAME ? { value: "x" } : undefined,
  }),
}));

mock.module("../lib/auth/session", () => ({
  ...sessionMod,
  readSessionFromCookies: async () => principal,
}));

const asTeacher = () => {
  principal = { sub: TEACHER, role: "staff", email: TEACHER_EMAIL };
};

beforeAll(() => {
  expectTestDb();
});

afterEach(async () => {
  principal = null;
  await getDb().execute(sql`truncate table assessments restart identity cascade`);
});

afterAll(async () => {
  await closeDb();
});

/** One set over a planning essay, a short answer and a final essay, plus an MC question in no set. */
async function seed(name = "Page flow") {
  const db = getDb();
  const [a] = await db
    .insert(assessments)
    .values({ owner_sub: TEACHER, owner_email: TEACHER_EMAIL, name, student_layout: "paged" })
    .returning();
  const [set] = await db
    .insert(item_sets)
    .values({ assessment_id: a!.id, stimulus_text: "The task", layout: "side_by_side" })
    .returning();
  const [plan, short, final, mc] = await db
    .insert(items)
    .values([
      { assessment_id: a!.id, item_set_id: set!.id, position: 0, type: "essay", stem: "Plan your answer" },
      { assessment_id: a!.id, item_set_id: set!.id, position: 1, type: "short_text", stem: "Name the claim", correct_answer: "x" },
      { assessment_id: a!.id, item_set_id: set!.id, position: 2, type: "essay", stem: "Write the final answer" },
      {
        assessment_id: a!.id,
        position: 3,
        type: "multiple_choice_single",
        stem: "Pick one",
        choices: [
          { id: "c1", text: "one" },
          { id: "c2", text: "two" },
        ],
        correct_choice_ids: ["c1"],
      },
    ])
    .returning();
  return { a: a!, set: set!, plan: plan!, short: short!, final: final!, mc: mc! };
}

async function itemPatch(assessmentId: string, itemId: string, body: unknown) {
  const { PATCH } = await import("../app/api/assessments/[id]/items/[itemId]/route");
  return PATCH(
    new Request("http://localhost/x", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: assessmentId, itemId }) },
  );
}

async function setPatch(assessmentId: string, setId: string, body: unknown) {
  const { PATCH } = await import("../app/api/assessments/[id]/item-sets/[setId]/route");
  return PATCH(
    new Request("http://localhost/x", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: assessmentId, setId }) },
  );
}

describe("page_break_before on the item API", () => {
  test("stored only when true, kept when omitted, cleared by false — essay and multiple choice", async () => {
    const { a, final, mc } = await seed();
    asTeacher();
    const essay = { type: "essay", stem: final.stem };
    expect((await itemPatch(a.id, final.id, { ...essay, page_break_before: true })).status).toBe(200);
    let [row] = await getDb().select().from(items).where(eq(items.id, final.id));
    expect(row!.config?.page_break_before).toBe(true);
    expect((await itemPatch(a.id, final.id, essay)).status).toBe(200);
    [row] = await getDb().select().from(items).where(eq(items.id, final.id));
    expect(row!.config?.page_break_before).toBe(true);
    expect((await itemPatch(a.id, final.id, { ...essay, page_break_before: false })).status).toBe(200);
    [row] = await getDb().select().from(items).where(eq(items.id, final.id));
    expect(row!.config?.page_break_before).toBeUndefined();

    const choice = {
      type: "multiple_choice_single",
      stem: mc.stem,
      choices: mc.choices,
      correct_choice_ids: ["c1"],
      page_break_before: true,
    };
    expect((await itemPatch(a.id, mc.id, choice)).status).toBe(200);
    [row] = await getDb().select().from(items).where(eq(items.id, mc.id));
    expect(row!.config?.page_break_before).toBe(true);
  });

  test("a non-boolean is refused", async () => {
    const { a, final } = await seed();
    asTeacher();
    const res = await itemPatch(a.id, final.id, { type: "essay", stem: final.stem, page_break_before: "yes" });
    expect(res.status).toBe(400);
  });
});

describe("answer_sources on the item-set PATCH", () => {
  test("essay and short-text questions of this assessment are accepted, replaced whole, and cleared by []", async () => {
    const { a, set, plan, short } = await seed();
    asTeacher();
    const list = [
      { item_id: plan.id, label: "Your plan" },
      { item_id: short.id, label: "Your claim" },
    ];
    const res = await setPatch(a.id, set.id, { answer_sources: list });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { item_set: { answer_sources: unknown } };
    expect(body.item_set.answer_sources).toEqual(list);
    // Another field alone leaves them untouched.
    expect((await setPatch(a.id, set.id, { stimulus_text: "Edited" })).status).toBe(200);
    let [row] = await getDb().select().from(item_sets).where(eq(item_sets.id, set.id));
    expect(row!.answer_sources).toEqual(list);
    expect((await setPatch(a.id, set.id, { answer_sources: [] })).status).toBe(200);
    [row] = await getDb().select().from(item_sets).where(eq(item_sets.id, set.id));
    expect(row!.answer_sources).toEqual([]);
  });

  test("a question of another assessment reads as not found; multiple choice is refused; more than 4 is refused", async () => {
    const { a, set, plan, mc } = await seed();
    const other = await seed("Other test");
    asTeacher();
    let res = await setPatch(a.id, set.id, { answer_sources: [{ item_id: other.plan.id, label: "Elsewhere" }] });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("answer_source_not_found");

    res = await setPatch(a.id, set.id, { answer_sources: [{ item_id: mc.id, label: "A choice" }] });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("answer_source_type_not_allowed");

    const five = Array.from({ length: 5 }, (_, i) => ({ item_id: plan.id, label: `Tab ${i}` }));
    expect((await setPatch(a.id, set.id, { answer_sources: five })).status).toBe(400);
    // An empty or over-long label is refused too.
    expect((await setPatch(a.id, set.id, { answer_sources: [{ item_id: plan.id, label: " " }] })).status).toBe(400);
    expect(
      (await setPatch(a.id, set.id, { answer_sources: [{ item_id: plan.id, label: "x".repeat(81) }] })).status,
    ).toBe(400);
    // Nothing was stored by any refusal.
    const [row] = await getDb().select().from(item_sets).where(eq(item_sets.id, set.id));
    expect(row!.answer_sources).toEqual([]);
  });

  test("a stored entry whose question was deleted or retyped never blocks a save; it is dropped", async () => {
    const { a, set, plan, short, mc } = await seed();
    const db = getDb();
    asTeacher();
    const stored = [
      { item_id: plan.id, label: "Your plan" },
      { item_id: short.id, label: "Your claim" },
      { item_id: mc.id, label: "Was an essay" },
    ];
    // The mc entry stands for a question retyped after it was added; then the
    // plan question is deleted. Neither has a foreign key to stop it.
    await db.update(item_sets).set({ answer_sources: stored }).where(eq(item_sets.id, set.id));
    await db.delete(items).where(eq(items.id, plan.id));
    // The editor resends the stored list with a stimulus edit.
    const res = await setPatch(a.id, set.id, { stimulus_text: "Edited", answer_sources: stored });
    expect(res.status).toBe(200);
    const [row] = await db.select().from(item_sets).where(eq(item_sets.id, set.id));
    expect(row!.stimulus_text).toBe("Edited");
    expect(row!.answer_sources).toEqual([{ item_id: short.id, label: "Your claim" }]);
    // A NEW entry that does not qualify is still refused.
    const refused = await setPatch(a.id, set.id, {
      answer_sources: [{ item_id: short.id, label: "Your claim" }, { item_id: mc.id, label: "New" }],
    });
    expect(refused.status).toBe(400);
  });
});

describe("export / import", () => {
  test("both ride the teacher bundle; import remaps the ids and drops what no longer qualifies", async () => {
    const { a, set, plan, short, final } = await seed();
    const db = getDb();
    await db.update(items).set({ config: { page_break_before: true } }).where(eq(items.id, final.id));
    await db
      .update(item_sets)
      .set({
        answer_sources: [
          { item_id: plan.id, label: "Your plan" },
          { item_id: short.id, label: "Your claim" },
        ],
      })
      .where(eq(item_sets.id, set.id));

    const built = await buildExportBundle(db, a, TEACHER, true);
    if (!built.ok) throw new Error("export failed");
    expect(built.bundle.items[2]!.page_break_before).toBe(true);
    expect("page_break_before" in built.bundle.items[0]!).toBe(false);
    expect(built.bundle.item_sets![0]!.answer_sources).toEqual([
      { item_id: plan.id, label: "Your plan" },
      { item_id: short.id, label: "Your claim" },
    ]);

    // A hand-edited bundle: one source names a question not in the bundle,
    // and the short answer has become multiple choice.
    const edited = structuredClone(built.bundle);
    edited.item_sets![0]!.answer_sources!.push({ item_id: "not-in-bundle", label: "Missing" });
    edited.items[1] = {
      type: "multiple_choice_single",
      id: short.id,
      stem: "Now a choice",
      choices: [
        { id: "c1", text: "one" },
        { id: "c2", text: "two" },
      ],
      correct_choice_id: "c1",
    };
    const parsed = ItemBundleSchema.parse(edited);
    const imported = await importBundleForOwner(parsed, TEACHER, TEACHER_EMAIL);
    if (isImportBundleError(imported)) throw new Error(imported.error);
    const back = await db
      .select()
      .from(items)
      .where(eq(items.assessment_id, imported.assessment_id))
      .orderBy(items.position);
    expect(back[2]!.config?.page_break_before).toBe(true);
    expect(back[0]!.config?.page_break_before).toBeUndefined();
    const [copySet] = await db.select().from(item_sets).where(eq(item_sets.assessment_id, imported.assessment_id));
    expect(copySet!.answer_sources).toEqual([{ item_id: back[0]!.id, label: "Your plan" }]);
    expect(back[0]!.id).not.toBe(plan.id);
  });

  test("an answer source whose question was deleted or retyped is not exported", async () => {
    const { a, set, plan, mc } = await seed();
    const db = getDb();
    await db
      .update(item_sets)
      .set({ answer_sources: [{ item_id: mc.id, label: "Retyped" }, { item_id: plan.id, label: "Your plan" }] })
      .where(eq(item_sets.id, set.id));
    await db.delete(items).where(eq(items.id, plan.id));
    const built = await buildExportBundle(db, a, TEACHER, true);
    if (!built.ok) throw new Error("export failed");
    expect("answer_sources" in built.bundle.item_sets![0]!).toBe(false);
  });
});
