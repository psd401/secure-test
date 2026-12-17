// Slice 39: review queue + manual score + approve + re-run AI. Covers the
// state transitions, append-only retention, reviewed_by stamping, and
// queue membership rules. Same harness as the other API tests.
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import type { GraphBoard, Rubric } from "@secure-test/schema";
import { closeDb, getDb } from "../db/client";
import {
  assessments,
  attempts,
  items,
  response_feedback,
  responses,
  scores,
  scoring_runs,
  students, item_sets } from "../db/schema";
import { SESSION_COOKIE_NAME } from "../lib/auth/session";
import * as headersMod from "next/headers";
import * as sessionMod from "../lib/auth/session";
import { ESSAY_SCORER_PROMPT_VERSION } from "../lib/ai/essayScorer/scoreCore";

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(`review-queue tests require the test DB DATABASE_URL; got: ${url}`);
  }
};

let originalSessionSecret: string | undefined;
let mockSub: string | null = null;

mock.module("next/headers", () => ({
  ...headersMod,
  // Slice 58: requireSession now reads an Authorization bearer header as
  // well as the cookie, so the mocked module has to provide headers().
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (mockSub && name === SESSION_COOKIE_NAME ? { value: "x" } : undefined),
  }),
}));

mock.module("../lib/auth/session", () => ({
  ...sessionMod,
  readSessionFromCookies: async () =>
    mockSub ? { sub: mockSub, role: "staff" } : null,
}));

const OWNER = "review-queue-teacher";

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
  await db.execute(sql`truncate table scoring_runs restart identity cascade`);
});

afterAll(async () => {
  await closeDb();
  if (originalSessionSecret === undefined) {
    delete process.env.DESIGN_TOOL_SESSION_SECRET;
  } else {
    process.env.DESIGN_TOOL_SESSION_SECRET = originalSessionSecret;
  }
});

const RUBRIC: Rubric = {
  style: "analytic",
  criteria: [
    {
      id: "ideas",
      name: "Ideas",
      levels: [
        { id: "i1", label: "Emerging", points: 1 },
        { id: "i2", label: "Developing", points: 2 },
        { id: "i3", label: "Proficient", points: 3 },
      ],
    },
    {
      id: "org",
      name: "Organization",
      levels: [
        { id: "o1", label: "Emerging", points: 1 },
        { id: "o2", label: "Proficient", points: 2 },
      ],
    },
  ],
};

// Seed: auto MC (final-scored), human essay w/ rubric, ai essay w/ rubric,
// human-picked short_text — one submitted attempt answering all four.
async function seedQueueScenario() {
  const db = getDb();
  const [assessment] = await db
    .insert(assessments)
    .values({ owner_sub: OWNER, name: "Queue" })
    .returning();
  const a = assessment!;
  const itemRows = await db
    .insert(items)
    .values([
      {
        assessment_id: a.id,
        position: 0,
        type: "multiple_choice_single",
        stem: "MC",
        choices: [
          { id: "a", text: "A" },
          { id: "b", text: "B" },
        ],
        correct_choice_ids: ["a"],
      },
      {
        assessment_id: a.id,
        position: 1,
        type: "essay",
        stem: "Human essay",
        config: { rubric: RUBRIC }, // human is the essay default
      },
      {
        assessment_id: a.id,
        position: 2,
        type: "essay",
        stem: "AI essay",
        config: { rubric: RUBRIC, scoring_method: "ai" },
      },
      {
        assessment_id: a.id,
        position: 3,
        type: "short_text",
        stem: "Short human",
        correct_answer: "x",
        config: { scoring_method: "human" },
      },
    ])
    .returning();
  const [student] = await db
    .insert(students)
    .values({ owner_sub: OWNER, ssid: "888", name: "Queue Student" })
    .returning();
  const [attempt] = await db
    .insert(attempts)
    .values({
      assessment_id: a.id,
      student_id: student!.id,
      status: "submitted",
      submitted_at: new Date(),
    })
    .returning();
  const at = attempt!;
  const responseRows = await db
    .insert(responses)
    .values([
      {
        attempt_id: at.id,
        item_id: itemRows[0]!.id,
        response: { type: "multiple_choice_single", choice_id: "a" },
      },
      {
        attempt_id: at.id,
        item_id: itemRows[1]!.id,
        response: { type: "essay", text: "Human-scored essay text." },
      },
      {
        attempt_id: at.id,
        item_id: itemRows[2]!.id,
        response: { type: "essay", text: "AI-scored essay text." },
      },
      {
        attempt_id: at.id,
        item_id: itemRows[3]!.id,
        // Roadmap 4b-f (2026-09-14): typed as math, so the payload carries
        // the rendered answer beside the raw text.
        response: { type: "short_text", text: "4^2" },
      },
    ])
    .returning();
  return { db, assessment: a, attempt: at, itemRows, responseRows };
}

async function getQueue(assessmentId: string) {
  const { GET } = await import("../app/api/assessments/[id]/review-queue/route");
  const res = await GET(
    new Request(`http://localhost/api/assessments/${assessmentId}/review-queue`),
    { params: Promise.resolve({ id: assessmentId }) },
  );
  return res;
}

async function postAutoScore(attemptId: string) {
  const { POST } = await import("../app/api/attempts/[attemptId]/score/route");
  return POST(new Request("http://localhost/x", { method: "POST" }), {
    params: Promise.resolve({ attemptId }),
  });
}

async function postAiScore(attemptId: string) {
  const { POST } = await import("../app/api/attempts/[attemptId]/score-ai/route");
  return POST(new Request("http://localhost/x", { method: "POST" }), {
    params: Promise.resolve({ attemptId }),
  });
}

async function postManualScore(responseId: string, body: unknown) {
  const { POST } = await import("../app/api/responses/[responseId]/score/route");
  return POST(
    new Request(`http://localhost/api/responses/${responseId}/score`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ responseId }) },
  );
}

async function postApprove(scoreId: string) {
  const { POST } = await import("../app/api/scores/[scoreId]/approve/route");
  return POST(new Request("http://localhost/x", { method: "POST" }), {
    params: Promise.resolve({ scoreId }),
  });
}

async function postRescoreAi(responseId: string) {
  const { POST } = await import(
    "../app/api/responses/[responseId]/rescore-ai/route"
  );
  return POST(new Request("http://localhost/x", { method: "POST" }), {
    params: Promise.resolve({ responseId }),
  });
}

type QueueBody = {
  entries: Array<{
    response_id: string;
    item: { stem: string; stem_html: string; scoring_method: string };
    proposed: { score_id: string; points: number } | null;
  }>;
};

describe("GET review-queue", () => {
  test("auto items excluded; human/ai items appear; finals drop out", async () => {
    const { attempt } = await seedQueueScenario();
    // Score the auto MC final + propose the AI essay.
    expect((await postAutoScore(attempt.id)).status).toBe(200);
    expect((await postAiScore(attempt.id)).status).toBe(200);

    const res = await getQueue((await seededAssessmentId()) ?? "");
    expect(res.status).toBe(200);
    const body = (await res.json()) as QueueBody;
    // MC is auto (excluded). Human essay + short_text need manual; AI essay proposed.
    expect(body.entries).toHaveLength(3);
    const stems = body.entries.map((e) => e.item.stem).sort();
    expect(stems).toEqual(["AI essay", "Human essay", "Short human"]);
    const aiEntry = body.entries.find((e) => e.item.stem === "AI essay")!;
    expect(aiEntry.proposed).not.toBeNull();
    expect(
      body.entries.filter((e) => e.proposed === null).map((e) => e.item.stem).sort(),
    ).toEqual(["Human essay", "Short human"]);
  });

  // Teacher feedback (docs/feedback-release-design.md, D-4): each card
  // carries its saved comment so the box opens on it; none is null.
  test("entries carry their teacher feedback, or null", async () => {
    const { db, assessment, responseRows } = await seedQueueScenario();
    const human = responseRows[1]!; // "Human essay", awaiting a manual score
    await db.insert(response_feedback).values({
      response_id: human.id,
      author_sub: OWNER,
      text: "Add a second example.",
    });
    const body = (await (await getQueue(assessment.id)).json()) as {
      entries: Array<{ response_id: string; teacher_feedback: { text: string } | null }>;
    };
    const withFb = body.entries.find((e) => e.response_id === human.id)!;
    expect(withFb.teacher_feedback?.text).toBe("Add a second example.");
    for (const e of body.entries.filter((e) => e.response_id !== human.id)) {
      expect(e.teacher_feedback).toBeNull();
    }
  });

  // E12 slice 4: a question under a source-backed stimulus says what the
  // student saw — their outline written in place here, or nothing.
  test("entries under a source-backed stimulus carry the outline indicator", async () => {
    const { db, assessment, attempt, itemRows } = await seedQueueScenario();
    const [outline] = await db.insert(assessments).values({ owner_sub: OWNER, name: "Outline" }).returning();
    const [outlineQ] = await db
      .insert(items)
      .values({ assessment_id: outline!.id, position: 0, type: "essay", stem: "Outline your argument" })
      .returning();
    const [set] = await db
      .insert(item_sets)
      .values({ assessment_id: assessment.id, stimulus_text: "Your outline:", source_item_id: outlineQ!.id })
      .returning();
    await db.update(items).set({ item_set_id: set!.id }).where(eq(items.id, itemRows[1]!.id));

    let body = (await (await getQueue(assessment.id)).json()) as { entries: { item: { id: string }; outline: { origin: string; words: number } | null }[] };
    const human = () => body.entries.find((e) => e.item.id === itemRows[1]!.id)!;
    expect(human().outline).toEqual({ origin: "missing", words: 0 });
    expect(body.entries.find((e) => e.item.id === itemRows[2]!.id)!.outline).toBeNull();

    await db.insert(responses).values({ attempt_id: attempt.id, item_id: outlineQ!.id, response: { type: "essay", text: "one two three four" } });
    body = (await (await getQueue(assessment.id)).json()) as typeof body;
    expect(human().outline).toEqual({ origin: "inline", words: 4 });
  });

  // Roadmap 4b-f (2026-09-14, docs/math-entry-design.md §Follow-ups): the
  // queue is a client component, so a short-text answer is rendered through
  // KaTeX HERE — the same place stem_html is — and rides the payload beside
  // the raw text. An essay carries no answer_html.
  test("a short-text entry carries answer_html; an essay does not", async () => {
    const { assessment } = await seedQueueScenario();
    const body = (await (await getQueue(assessment.id)).json()) as {
      entries: Array<{
        item: { stem: string };
        response: { text?: string };
        answer_html: string | null;
      }>;
    };
    const short = body.entries.find((e) => e.item.stem === "Short human")!;
    expect(short.answer_html).toContain('class="katex"');
    expect(short.answer_html).not.toContain("4^2");
    // The raw typed text is still there for anything that wants it.
    expect(short.response.text).toBe("4^2");
    expect(
      body.entries.find((e) => e.item.stem === "Human essay")!.answer_html,
    ).toBeNull();
  });

  // RT slice 2 (docs/rich-text-essay-design.md): a formatted essay rides the
  // payload as essay_html, rendered by the one sanitising renderer (the
  // stored html cleaned again); a plain essay carries none and the card shows
  // response.text as before.
  test("a formatted essay carries essay_html, re-cleaned; a plain essay and a short text do not", async () => {
    const { assessment } = await seedQueueScenario();
    type Entry = { item: { stem: string }; essay_html: string | null };
    const before = (await (await getQueue(assessment.id)).json()) as { entries: Entry[] };
    for (const e of before.entries) expect(e.essay_html).toBeNull();

    const [essay] = await getDb().select().from(items).where(eq(items.stem, "Human essay"));
    await getDb()
      .update(responses)
      .set({
        response: {
          type: "essay",
          text: "Q-BOLD",
          html: '<p><strong>Q-BOLD</strong><iframe src="https://x"></iframe></p><ol><li>Q-ONE</li></ol>',
        },
      })
      .where(eq(responses.item_id, essay!.id));
    const body = (await (await getQueue(assessment.id)).json()) as { entries: Entry[] };
    const formatted = body.entries.find((e) => e.item.stem === "Human essay")!;
    expect(formatted.essay_html).toBe(
      '<div class="essay-rich"><p><strong>Q-BOLD</strong></p><ol><li>Q-ONE</li></ol></div>',
    );
    expect(body.entries.find((e) => e.item.stem === "Short human")!.essay_html).toBeNull();
  });

  test("404 for another teacher", async () => {
    // Access slice 1 (D-3): another teacher's assessment is indistinguishable
    // from one that does not exist.
    await seedQueueScenario();
    mockSub = "someone-else";
    const res = await getQueue((await seededAssessmentId()) ?? "");
    expect(res.status).toBe(404);
  });

  test("stem_html renders math; plain stems are escaped text", async () => {
    const { db, assessment, attempt } = await seedQueueScenario();
    const [mathItem] = await db
      .insert(items)
      .values({
        assessment_id: assessment.id,
        position: 4,
        type: "short_text",
        stem: "What is $\\frac{1}{2} + \\frac{1}{4}$?",
        correct_answer: "3/4",
        config: { scoring_method: "human" },
      })
      .returning();
    await db.insert(responses).values({
      attempt_id: attempt.id,
      item_id: mathItem!.id,
      response: { type: "short_text", text: "3/4" },
    });

    const res = await getQueue(assessment.id);
    expect(res.status).toBe(200);
    const body = (await res.json()) as QueueBody;
    const mathEntry = body.entries.find((e) => e.item.stem.startsWith("What is"))!;
    expect(mathEntry.item.stem_html).toContain("katex");
    expect(mathEntry.item.stem_html).not.toContain("$");
    const plainEntry = body.entries.find((e) => e.item.stem === "Human essay")!;
    expect(plainEntry.item.stem_html).toBe("Human essay");
  });
});

async function seededAssessmentId(): Promise<string | undefined> {
  const db = getDb();
  const [row] = await db.select().from(assessments).limit(1);
  return row?.id;
}

describe("manual scoring + approve + re-run", () => {
  test("rubric manual score writes human final; queue shrinks", async () => {
    const { db, responseRows } = await seedQueueScenario();
    const humanEssay = responseRows[1]!;
    const res = await postManualScore(humanEssay.id, {
      points: 5,
      max_points: 5,
      criterion_scores: [
        { criterion_id: "ideas", level_id: "i3", points: 3 },
        { criterion_id: "org", level_id: "o2", points: 2 },
      ],
      note: "strong work",
    });
    expect(res.status).toBe(201);
    const rows = await db
      .select()
      .from(scores)
      .where(eq(scores.response_id, humanEssay.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.method).toBe("human");
    expect(rows[0]!.status).toBe("final");
    expect(rows[0]!.scorer).toBe(OWNER);
    expect(rows[0]!.reviewed_by_sub).toBe(OWNER);

    const queue = (await (await getQueue((await seededAssessmentId())!)).json()) as QueueBody;
    expect(queue.entries.map((e) => e.item.stem)).not.toContain("Human essay");
  });

  test("rubric bounds rejected with 400; bare points accepted without rubric", async () => {
    const { responseRows } = await seedQueueScenario();
    const humanEssay = responseRows[1]!;
    const bad = await postManualScore(humanEssay.id, {
      points: 5,
      max_points: 5,
      criterion_scores: [
        { criterion_id: "ideas", level_id: "nope", points: 3 },
        { criterion_id: "org", level_id: "o2", points: 2 },
      ],
    });
    expect(bad.status).toBe(400);

    // short_text has no rubric: bare points work.
    const shortText = responseRows[3]!;
    const ok = await postManualScore(shortText.id, { points: 1, max_points: 1 });
    expect(ok.status).toBe(201);
  });

  test("second final 409s (override path is one final, audit retained)", async () => {
    const { responseRows } = await seedQueueScenario();
    const shortText = responseRows[3]!;
    expect((await postManualScore(shortText.id, { points: 1, max_points: 1 })).status).toBe(201);
    const again = await postManualScore(shortText.id, { points: 0, max_points: 1 });
    expect(again.status).toBe(409);
  });

  test("approve copies the proposal to a final; proposed retained; reviewed_by stamped", async () => {
    const { db, attempt, responseRows } = await seedQueueScenario();
    expect((await postAiScore(attempt.id)).status).toBe(200);
    const aiResponse = responseRows[2]!;
    const [proposal] = await db
      .select()
      .from(scores)
      .where(eq(scores.response_id, aiResponse.id));
    expect(proposal!.status).toBe("proposed");

    const res = await postApprove(proposal!.id);
    expect(res.status).toBe(201);

    const rows = await db
      .select()
      .from(scores)
      .where(eq(scores.response_id, aiResponse.id));
    expect(rows).toHaveLength(2); // proposed retained + new final
    const final = rows.find((r) => r.status === "final")!;
    expect(final.method).toBe("ai");
    expect(final.scorer).toBe("mock"); // model authorship preserved
    expect(final.reviewed_by_sub).toBe(OWNER); // human approval stamped
    expect(final.points).toBe(proposal!.points);

    // Approving again: the same proposal now has a final → 409.
    expect((await postApprove(proposal!.id)).status).toBe(409);
  });

  test("override an AI proposal: human final lands, proposal retained", async () => {
    const { db, attempt, responseRows } = await seedQueueScenario();
    expect((await postAiScore(attempt.id)).status).toBe(200);
    const aiResponse = responseRows[2]!;
    const res = await postManualScore(aiResponse.id, {
      points: 2,
      max_points: 5,
      criterion_scores: [
        { criterion_id: "ideas", level_id: "i1", points: 1 },
        { criterion_id: "org", level_id: "o1", points: 1 },
      ],
      note: "AI was too generous",
    });
    expect(res.status).toBe(201);
    const rows = await db
      .select()
      .from(scores)
      .where(eq(scores.response_id, aiResponse.id));
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.status).sort()).toEqual(["final", "proposed"]);
    const final = rows.find((r) => r.status === "final")!;
    expect(final.method).toBe("human");
    expect(final.points).toBe(2);
  });

  test("re-run AI adds a second proposal; refuses once a final exists", async () => {
    const { db, attempt, responseRows } = await seedQueueScenario();
    expect((await postAiScore(attempt.id)).status).toBe(200);
    const aiResponse = responseRows[2]!;

    const rerun = await postRescoreAi(aiResponse.id);
    expect(rerun.status).toBe(201);
    const rows = await db
      .select()
      .from(scores)
      .where(eq(scores.response_id, aiResponse.id));
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.status === "proposed")).toBe(true);

    // Finalize via approve of the latest, then re-run must 409.
    const approve = await postApprove(rows[1]!.id);
    expect(approve.status).toBe(201);
    expect((await postRescoreAi(aiResponse.id)).status).toBe(409);
  });

  test("re-run AI on a non-AI item 400s", async () => {
    const { responseRows } = await seedQueueScenario();
    const humanEssay = responseRows[1]!;
    const res = await postRescoreAi(humanEssay.id);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "item_not_ai_scorable",
    );
  });

  test("cross-teacher actions are forbidden", async () => {
    const { attempt, responseRows } = await seedQueueScenario();
    expect((await postAiScore(attempt.id)).status).toBe(200);
    mockSub = "someone-else";
    // Access slice 1 (D-3): 404, not 403 — a response id another teacher can
    // name must not be confirmed by the refusal.
    expect(
      (await postManualScore(responseRows[1]!.id, { points: 1, max_points: 1 }))
        .status,
    ).toBe(404);
    expect((await postRescoreAi(responseRows[2]!.id)).status).toBe(404);
  });
});

// Review fix (2026-08-14, finding 4): max_points is not caller-chosen —
// rubric items require the rubric max, non-rubric items require 1.
describe("manual score max_points enforcement (review fix)", () => {
  test("non-rubric item rejects max_points != 1", async () => {
    const { responseRows } = await seedQueueScenario();
    const shortText = responseRows[3]!;
    const bad = await postManualScore(shortText.id, { points: 5, max_points: 5 });
    expect(bad.status).toBe(400);
    const body = (await bad.json()) as { error: string; expected: number };
    expect(body.error).toBe("max_points_mismatch");
    expect(body.expected).toBe(1);
    const ok = await postManualScore(shortText.id, { points: 1, max_points: 1 });
    expect(ok.status).toBe(201);
  });

  test("rubric item rejects bare points with the wrong max", async () => {
    const { responseRows } = await seedQueueScenario();
    const humanEssay = responseRows[1]!; // RUBRIC max = 3 + 2 = 5
    const bad = await postManualScore(humanEssay.id, { points: 3, max_points: 3 });
    expect(bad.status).toBe(400);
    const body = (await bad.json()) as { error: string; expected: number };
    expect(body.error).toBe("max_points_mismatch");
    expect(body.expected).toBe(5);
    const ok = await postManualScore(humanEssay.id, { points: 3, max_points: 5 });
    expect(ok.status).toBe(201);
  });
});

// E3 slice 2: a hand-scored table reaches the queue with its grid and keys,
// and the manual score is out of the table's cells — keyed cells when any,
// else every cell — the same denominator the auto path uses.
describe("review queue: table items (E3)", () => {
  async function seedTable(cellKeys: Record<string, Record<string, string>> | undefined) {
    const db = getDb();
    const [a] = await db.insert(assessments).values({ owner_sub: OWNER, name: "Tables" }).returning();
    const [item] = await db
      .insert(items)
      .values({
        assessment_id: a!.id,
        position: 0,
        type: "table",
        stem: "Chi-square",
        config: {
          columns: [{ id: "c1", label: "Observed" }, { id: "c2", label: "Expected" }],
          rows: [{ id: "r1", label: "Middle" }, { id: "r2", label: "Total" }],
          corner: "Chamber",
          ...(cellKeys ? { cell_keys: cellKeys } : {}),
          scoring_method: "human",
        },
      })
      .returning();
    const [student] = await db.insert(students).values({ owner_sub: OWNER, ssid: "889", name: "Table Student" }).returning();
    const [attempt] = await db
      .insert(attempts)
      .values({ assessment_id: a!.id, student_id: student!.id, status: "submitted", submitted_at: new Date() })
      .returning();
    const [response] = await db
      .insert(responses)
      .values({ attempt_id: attempt!.id, item_id: item!.id, response: { type: "table", cells: { r1: { c1: "12", c2: "1.50" } } } })
      .returning();
    return { assessment: a!, item: item!, response: response! };
  }

  test("the entry carries the grid, the keys, the cells and max_points = keyed cells", async () => {
    const s = await seedTable({ r1: { c1: "12", c2: "1.5" }, r2: { c1: "30" } });
    const res = await getQueue(s.assessment.id);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      entries: Array<{
        item: { type: string; max_points: number; table: { columns: unknown[]; rows: unknown[]; corner: string | null; cell_keys: unknown } | null };
        response: { cells: Record<string, Record<string, string>> };
      }>;
    };
    expect(body.entries).toHaveLength(1);
    const e = body.entries[0]!;
    expect(e.item.type).toBe("table");
    expect(e.item.max_points).toBe(3);
    expect(e.item.table?.columns).toHaveLength(2);
    expect(e.item.table?.corner).toBe("Chamber");
    expect(e.item.table?.cell_keys).toEqual({ r1: { c1: "12", c2: "1.5" }, r2: { c1: "30" } });
    expect(e.response.cells.r1?.c2).toBe("1.50");
  });

  test("a keyless table is worth every cell; the manual score must use that max", async () => {
    const s = await seedTable(undefined);
    const body = (await (await getQueue(s.assessment.id)).json()) as { entries: Array<{ item: { max_points: number; table: unknown } }> };
    expect(body.entries[0]!.item.max_points).toBe(4);
    expect(body.entries[0]!.item.table).not.toBeNull();

    const wrong = await postManualScore(s.response.id, { points: 1, max_points: 1 });
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error).toBe("max_points_mismatch");
    const right = await postManualScore(s.response.id, { points: 3, max_points: 4 });
    expect(right.status).toBe(201);
  });

  test("a non-table entry still says max_points 1 and no table", async () => {
    await seedQueueScenario();
    const body = (await (await getQueue((await seededAssessmentId()) ?? "")).json()) as {
      entries: Array<{ item: { stem: string; max_points: number; table: unknown } }>;
    };
    const short = body.entries.find((e) => e.item.stem === "Short human")!;
    expect(short.item.max_points).toBe(1);
    expect(short.item.table).toBeNull();
  });

  // E3-F1: with no explicit scoring_method, a keyless table's unset default
  // is human (lists in the queue) and a keyed table's is auto (skipped).
  async function seedTableNoExplicitMethod(cellKeys: Record<string, Record<string, string>> | undefined) {
    const db = getDb();
    const [a] = await db.insert(assessments).values({ owner_sub: OWNER, name: "Tables (default)" }).returning();
    const [item] = await db
      .insert(items)
      .values({
        assessment_id: a!.id,
        position: 0,
        type: "table",
        stem: "Chi-square (default)",
        config: {
          columns: [{ id: "c1", label: "Observed" }, { id: "c2", label: "Expected" }],
          rows: [{ id: "r1", label: "Middle" }, { id: "r2", label: "Total" }],
          corner: "Chamber",
          ...(cellKeys ? { cell_keys: cellKeys } : {}),
        },
      })
      .returning();
    const [student] = await db.insert(students).values({ owner_sub: OWNER, ssid: "890", name: "Table Student 2" }).returning();
    const [attempt] = await db
      .insert(attempts)
      .values({ assessment_id: a!.id, student_id: student!.id, status: "submitted", submitted_at: new Date() })
      .returning();
    await db
      .insert(responses)
      .values({ attempt_id: attempt!.id, item_id: item!.id, response: { type: "table", cells: { r1: { c1: "12", c2: "1.50" } } } });
    return { assessment: a! };
  }

  test("a keyless table with no explicit scoring_method lists itself (default human)", async () => {
    const s = await seedTableNoExplicitMethod(undefined);
    const body = (await (await getQueue(s.assessment.id)).json()) as { entries: Array<{ item: { max_points: number } }> };
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0]!.item.max_points).toBe(4);
  });

  test("a keyed table with no explicit scoring_method is skipped (default auto)", async () => {
    const s = await seedTableNoExplicitMethod({ r1: { c1: "12" } });
    const body = (await (await getQueue(s.assessment.id)).json()) as { entries: unknown[] };
    expect(body.entries).toHaveLength(0);
  });
});

// Slice 4 of docs/rubric-upload-design.md (D-5): a single-point rubric is
// scored through the derived below/meets/exceeds ladder — the AI proposes
// those ids and the manual route accepts them (and only them).
describe("single-point scoring (D-5)", () => {
  const SINGLE_POINT: Rubric = {
    style: "single_point",
    criteria: [
      {
        id: "focus",
        name: "Focus",
        levels: [{ id: "t", label: "Target", points: 2 }],
      },
      {
        id: "evidence",
        name: "Evidence",
        levels: [{ id: "t2", label: "Target", points: 1 }],
      },
    ],
  };

  async function seedSinglePoint(method: "human" | "ai") {
    const db = getDb();
    const [a] = await db
      .insert(assessments)
      .values({ owner_sub: OWNER, name: "Single point" })
      .returning();
    const [item] = await db
      .insert(items)
      .values({
        assessment_id: a!.id,
        position: 0,
        type: "essay",
        stem: "Single-point essay",
        config: { rubric: SINGLE_POINT, scoring_method: method },
      })
      .returning();
    const [student] = await db
      .insert(students)
      .values({ owner_sub: OWNER, ssid: "891", name: "SP Student" })
      .returning();
    const [attempt] = await db
      .insert(attempts)
      .values({
        assessment_id: a!.id,
        student_id: student!.id,
        status: "submitted",
        submitted_at: new Date(),
      })
      .returning();
    const [response] = await db
      .insert(responses)
      .values({
        attempt_id: attempt!.id,
        item_id: item!.id,
        response: { type: "essay", text: "An essay against a single-point rubric." },
      })
      .returning();
    return { db, assessment: a!, attempt: attempt!, response: response! };
  }

  test("the queue asks for the target total as the denominator", async () => {
    const s = await seedSinglePoint("human");
    const body = (await (await getQueue(s.assessment.id)).json()) as {
      entries: Array<{ item: { max_points: number; rubric: Rubric | null } }>;
    };
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0]!.item.max_points).toBe(3);
    expect(body.entries[0]!.item.rubric?.style).toBe("single_point");
  });

  test("a manual score takes the derived below/meets/exceeds ids", async () => {
    const s = await seedSinglePoint("human");
    const res = await postManualScore(s.response.id, {
      points: 2,
      max_points: 3,
      criterion_scores: [
        { criterion_id: "focus", level_id: "t.meets", points: 2, rationale: "one claim" },
        { criterion_id: "evidence", level_id: "t2.below", points: 0, rationale: "thin" },
      ],
    });
    expect(res.status).toBe(201);
    const [row] = await s.db
      .select()
      .from(scores)
      .where(eq(scores.response_id, s.response.id));
    expect(row!.status).toBe("final");
    const stored = row!.rationale as {
      criterion_scores: Array<{ level_id: string }>;
    };
    expect(stored.criterion_scores.map((c) => c.level_id)).toEqual([
      "t.meets",
      "t2.below",
    ]);
  });

  test("the authored target id is rejected — the view is the contract", async () => {
    const s = await seedSinglePoint("human");
    const res = await postManualScore(s.response.id, {
      points: 3,
      max_points: 3,
      criterion_scores: [
        { criterion_id: "focus", level_id: "t", points: 2 },
        { criterion_id: "evidence", level_id: "t2", points: 1 },
      ],
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("rubric_bounds");
  });

  test("AI scoring writes derived ids and the rubric's own maximum", async () => {
    const s = await seedSinglePoint("ai");
    expect((await postAiScore(s.attempt.id)).status).toBe(200);
    const [row] = await s.db
      .select()
      .from(scores)
      .where(eq(scores.response_id, s.response.id));
    expect(row!.status).toBe("proposed");
    expect(row!.max_points).toBe(3);
    expect(row!.points).toBe(3); // mock picks the middle level = meets
    const stored = row!.rationale as {
      criterion_scores: Array<{ level_id: string }>;
    };
    expect(stored.criterion_scores.map((c) => c.level_id)).toEqual([
      "t.meets",
      "t2.meets",
    ]);
  });
});

// Slice 1 of docs/scoring-corpus-design.md: a `research` score row belongs to
// a corpus run, not to a teacher. Every route in this file must behave as if
// it were not there — the queue, the attempt-wide AI run's "already scored"
// skip, manual scoring, approve, and re-run AI.
describe("research rows are invisible to the review surfaces", () => {
  async function seedRun(db: ReturnType<typeof getDb>) {
    const [run] = await db
      .insert(scoring_runs)
      .values({
        label: `corpus ${crypto.randomUUID()}`,
        provider_id: "mock",
        prompt_version: "2026-09-14",
        created_by: "cli:test",
      })
      .returning();
    return run!;
  }

  async function addResearchRow(
    db: ReturnType<typeof getDb>,
    responseId: string,
    runId: string,
  ) {
    await db.insert(scores).values({
      response_id: responseId,
      method: "ai",
      points: 2,
      max_points: 5,
      scorer: "mock",
      status: "research",
      run_id: runId,
      prompt_version: "2026-09-14",
      rationale: { overall_rationale: "Research run — never shown." },
    });
  }

  test("the queue entry is unchanged: no proposal appears, the entry stays open", async () => {
    const { db, attempt, responseRows } = await seedQueueScenario();
    const run = await seedRun(db);
    // The AI essay carries ONLY a research row; the human essay one too.
    await addResearchRow(db, responseRows[1]!.id, run.id);
    await addResearchRow(db, responseRows[2]!.id, run.id);

    const res = await getQueue(attempt.assessment_id);
    expect(res.status).toBe(200);
    const body = (await res.json()) as QueueBody;
    expect(body.entries).toHaveLength(3);
    // Every entry still needs a human: the research rows are neither a
    // proposal to approve nor a final that drops the entry.
    expect(body.entries.every((e) => e.proposed === null)).toBe(true);
  });

  test("a research row beside a proposal and a final changes neither", async () => {
    const { db, attempt, responseRows } = await seedQueueScenario();
    expect((await postAiScore(attempt.id)).status).toBe(200);
    expect(
      (await postManualScore(responseRows[1]!.id, { points: 3, max_points: 5,
        criterion_scores: [
          { criterion_id: "ideas", level_id: "i2", points: 2 },
          { criterion_id: "org", level_id: "o1", points: 1 },
        ] })).status,
    ).toBe(201);
    const run = await seedRun(db);
    await addResearchRow(db, responseRows[1]!.id, run.id); // beside a final
    await addResearchRow(db, responseRows[2]!.id, run.id); // beside a proposal

    const body = (await (await getQueue(attempt.assessment_id)).json()) as QueueBody;
    // The scored human essay drops out; the AI essay keeps its own proposal.
    const stems = body.entries.map((e) => e.item.stem).sort();
    expect(stems).toEqual(["AI essay", "Short human"]);
    const aiEntry = body.entries.find((e) => e.item.stem === "AI essay")!;
    expect(aiEntry.proposed).not.toBeNull();
    expect(aiEntry.proposed!.points).toBe(4); // the mock's proposal, not the research 2
  });

  test("the attempt-wide AI run does NOT skip a response a corpus run scored", async () => {
    const { db, attempt, responseRows } = await seedQueueScenario();
    const run = await seedRun(db);
    await addResearchRow(db, responseRows[2]!.id, run.id);

    const res = await postAiScore(attempt.id);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      scored_proposed: number;
      already_scored: number;
    };
    expect(body.scored_proposed).toBe(1);
    expect(body.already_scored).toBe(0);
    const rows = await db
      .select()
      .from(scores)
      .where(eq(scores.response_id, responseRows[2]!.id));
    expect(rows.map((r) => r.status).sort()).toEqual(["proposed", "research"]);
  });

  test("a live proposal is stamped with the provider's prompt version", async () => {
    const { db, attempt, responseRows } = await seedQueueScenario();
    expect((await postAiScore(attempt.id)).status).toBe(200);
    const [row] = await db
      .select()
      .from(scores)
      .where(eq(scores.response_id, responseRows[2]!.id));
    expect(row!.prompt_version).toBe(ESSAY_SCORER_PROMPT_VERSION);
    expect(row!.run_id).toBeNull();
  });

  test("manual scoring and re-run AI are unaffected by a research row", async () => {
    const { db, responseRows } = await seedQueueScenario();
    const run = await seedRun(db);
    await addResearchRow(db, responseRows[1]!.id, run.id);
    await addResearchRow(db, responseRows[2]!.id, run.id);

    // No phantom final_exists from the research row.
    expect(
      (await postManualScore(responseRows[1]!.id, { points: 2, max_points: 5,
        criterion_scores: [
          { criterion_id: "ideas", level_id: "i1", points: 1 },
          { criterion_id: "org", level_id: "o1", points: 1 },
        ] })).status,
    ).toBe(201);
    expect((await postRescoreAi(responseRows[2]!.id)).status).toBe(201);
  });

  test("approving a research row by id is not found", async () => {
    const { db, responseRows } = await seedQueueScenario();
    const run = await seedRun(db);
    await addResearchRow(db, responseRows[2]!.id, run.id);
    const [research] = await db
      .select()
      .from(scores)
      .where(eq(scores.response_id, responseRows[2]!.id));
    const res = await postApprove(research!.id);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe("not_found");
    // Nothing was promoted.
    const rows = await db
      .select()
      .from(scores)
      .where(eq(scores.response_id, responseRows[2]!.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("research");
  });
});

// FB slice 3 (docs/fill-in-blank-design.md): a hand-scored fill-in-the-blank
// reaches the queue as the filled sentence — answers in place (a dropdown as
// its option TEXT), ✓ / ✗ + expected on keyed blanks, "no key" on an unkeyed
// one — and the manual score is out of fillBlankMaxPoints.
describe("review queue: fill-in-the-blank items (FB slice 3)", () => {
  async function seedFillBlank(keyed: boolean) {
    const db = getDb();
    const [a] = await db.insert(assessments).values({ owner_sub: OWNER, name: "Blanks" }).returning();
    const [item] = await db
      .insert(items)
      .values({
        assessment_id: a!.id,
        position: 0,
        type: "fill_blank",
        stem: "The [[b1]] side is wet and the [[b2]] side is $x^2$ dry.",
        config: {
          scoring_method: "human",
          blanks: [
            {
              id: "b1",
              kind: "dropdown",
              options: [
                { id: "o1", text: "windward" },
                { id: "o2", text: "leeward" },
              ],
              ...(keyed ? { correct_option_id: "o1" } : {}),
            },
            { id: "b2", kind: "text" },
          ],
        },
      })
      .returning();
    const [student] = await db.insert(students).values({ owner_sub: OWNER, ssid: "891", name: "Blank Student" }).returning();
    const [attempt] = await db
      .insert(attempts)
      .values({ assessment_id: a!.id, student_id: student!.id, status: "submitted", submitted_at: new Date() })
      .returning();
    const [response] = await db
      .insert(responses)
      .values({
        attempt_id: attempt!.id,
        item_id: item!.id,
        response: { type: "fill_blank", answers: { b1: "o2", b2: "<b>dusty</b>" } },
      })
      .returning();
    return { assessment: a!, response: response! };
  }

  type FbEntry = { item: { max_points: number }; fill_blank_html: string | null; answer_html: string | null };

  test("a partly keyed item: the sentence, a ✗ with the expected option text, the unkeyed blank called out", async () => {
    const s = await seedFillBlank(true);
    const body = (await (await getQueue(s.assessment.id)).json()) as { entries: FbEntry[] };
    expect(body.entries).toHaveLength(1);
    const e = body.entries[0]!;
    // FB-R3 (hand-run 2026-10-07, James): the item is set to Human, so the
    // teacher scores EVERY blank — two points, and the unkeyed blank is
    // scored by hand rather than "not scored".
    expect(e.item.max_points).toBe(2);
    const html = e.fill_blank_html!;
    expect(html).toContain('<span class="fb-answer">leeward</span>');
    expect(html).not.toContain(">o2<");
    expect(html).toContain("expected windward");
    expect(html).toContain("no key, score by hand");
    expect(html).toContain("&lt;b&gt;dusty&lt;/b&gt;");
    expect(html).not.toContain("<b>dusty</b>");
    expect(html).toContain("katex");
    expect(html).not.toContain("[[b1]]");
    expect(html).toContain("Keyed blanks matching the key: 0 of 1. 1 blank has no key — score it by hand (an equal share each).");
    expect(e.answer_html).toBeNull();
  });

  test("a keyless item is worth every blank and says to score each by hand", async () => {
    const s = await seedFillBlank(false);
    const body = (await (await getQueue(s.assessment.id)).json()) as { entries: FbEntry[] };
    const e = body.entries[0]!;
    expect(e.item.max_points).toBe(2);
    expect(e.fill_blank_html).toContain("No blank has a key — score each blank by hand (an equal share each).");
    expect(e.fill_blank_html).not.toContain("✗");
    const right = await postManualScore(s.response.id, { points: 1, max_points: 2 });
    expect(right.status).toBe(201);
  });

  test("a non-fill_blank entry carries fill_blank_html null", async () => {
    await seedQueueScenario();
    const body = (await (await getQueue((await seededAssessmentId()) ?? "")).json()) as { entries: FbEntry[] };
    expect(body.entries.every((e) => e.fill_blank_html === null)).toBe(true);
  });
});

// Hybrid transparency slice 2 (docs/hybrid-scoring-transparency-design.md,
// D-3, 5.3, 5.4): a final AI score no teacher reviewed is listed apart as
// `unreviewed`, Approve marks it reviewed in place, and `?section=` filters
// both lists the way the results matrix does.
describe("unreviewed AI finals (Hybrid transparency slice 2)", () => {
  async function seedHybridFinal() {
    const scenario = await seedQueueScenario();
    const [final] = await scenario.db
      .insert(scores)
      .values({
        response_id: scenario.responseRows[2]!.id,
        method: "ai",
        points: 4,
        max_points: 5,
        scorer: "mock",
        status: "final",
        rationale: { overall_rationale: "Clear thesis.", confidence: 0.9 },
      })
      .returning();
    return { ...scenario, final: final! };
  }

  async function getQueueWith(assessmentId: string, query: string) {
    const { GET } = await import("../app/api/assessments/[id]/review-queue/route");
    return GET(
      new Request(`http://localhost/api/assessments/${assessmentId}/review-queue${query}`),
      { params: Promise.resolve({ id: assessmentId }) },
    );
  }

  type Body = {
    entries: Array<{ response_id: string }>;
    unreviewed: Array<{ response_id: string; final: { score_id: string; points: number } }>;
    sections: { labels: string[]; hasBlank: boolean };
  };

  test("listed apart from entries, with its final", async () => {
    const { assessment, responseRows, final } = await seedHybridFinal();
    const body = (await (await getQueue(assessment.id)).json()) as Body;
    expect(body.entries.map((e) => e.response_id)).not.toContain(responseRows[2]!.id);
    expect(body.unreviewed).toHaveLength(1);
    expect(body.unreviewed[0]!.response_id).toBe(responseRows[2]!.id);
    expect(body.unreviewed[0]!.final.score_id).toBe(final.id);
    expect(body.unreviewed[0]!.final.points).toBe(4);
  });

  test("Approve marks it reviewed in place, no new row; a second press is harmless", async () => {
    const { db, assessment, responseRows, final } = await seedHybridFinal();
    const res = await postApprove(final.id);
    expect(res.status).toBe(200);

    const rows = await db.select().from(scores).where(eq(scores.response_id, responseRows[2]!.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.reviewed_by_sub).toBe(OWNER);
    expect(rows[0]!.points).toBe(4);

    const body = (await (await getQueue(assessment.id)).json()) as Body;
    expect(body.unreviewed).toHaveLength(0);
    expect(body.entries.map((e) => e.response_id)).not.toContain(responseRows[2]!.id);

    expect((await postApprove(final.id)).status).toBe(200);
  });

  test("a human final is not approvable", async () => {
    const { db, responseRows } = await seedQueueScenario();
    const [human] = await db
      .insert(scores)
      .values({
        response_id: responseRows[1]!.id,
        method: "human",
        points: 3,
        max_points: 5,
        scorer: OWNER,
        status: "final",
        reviewed_by_sub: OWNER,
      })
      .returning();
    expect((await postApprove(human!.id)).status).toBe(400);
  });

  test("another teacher cannot approve it", async () => {
    const { final } = await seedHybridFinal();
    mockSub = "someone-else";
    expect((await postApprove(final.id)).status).toBe(404);
  });

  test("someone without access gets the same 404 whatever the score's status (scan F80)", async () => {
    const { final } = await seedHybridFinal();
    const answers = new Set<string>();
    for (const status of ["final", "superseded", "proposed", "research"] as const) {
      for (const method of ["human", "ai"] as const) {
        await getDb().update(scores).set({ status, method }).where(eq(scores.id, final.id));
        mockSub = "someone-else";
        const res = await postApprove(final.id);
        answers.add(`${res.status} ${await res.text()}`);
        mockSub = OWNER;
      }
    }
    const missing = await postApprove("00000000-0000-4000-8000-000000000009");
    expect([...answers]).toEqual([`404 ${await missing.text()}`]);
  });

  test("?section= filters both lists; the payload names the sections", async () => {
    // The seed's student has no roster binding, so its section is none.
    const { assessment } = await seedHybridFinal();
    const all = (await (await getQueue(assessment.id)).json()) as Body;
    expect(all.sections.hasBlank).toBe(true);

    const none = (await (await getQueueWith(assessment.id, "?section=__none__")).json()) as Body;
    expect(none.unreviewed).toHaveLength(1);
    expect(none.entries.length).toBe(all.entries.length);

    const other = (await (await getQueueWith(assessment.id, "?section=Period%202")).json()) as Body;
    expect(other.unreviewed).toHaveLength(0);
    expect(other.entries).toHaveLength(0);
  });
});

// Graphing calculator D-9: a hand-scored graph answer reaches the queue in
// words (one line per object), marked against a key when the item has one.
describe("graph answers in the queue", () => {
  const BOARD: GraphBoard = { x: [-10, 10], y: [-10, 10], grid: 1, snap: "1", tools: ["point", "line"], max_objects: 2 };
  type GraphEntry = { graph_lines: { text: string; correct: boolean | null }[] | null };

  async function seedGraph(config: Record<string, unknown>) {
    const db = getDb();
    const [a] = await db.insert(assessments).values({ owner_sub: OWNER, name: "Graph queue" }).returning();
    const [item] = await db
      .insert(items)
      .values({ assessment_id: a!.id, position: 0, type: "graph", stem: "Graph it", config: { graph_board: BOARD, ...config } })
      .returning();
    const [student] = await db.insert(students).values({ owner_sub: OWNER, ssid: "889", name: "Graph Student" }).returning();
    const [attempt] = await db
      .insert(attempts)
      .values({ assessment_id: a!.id, student_id: student!.id, status: "submitted", submitted_at: new Date() })
      .returning();
    await db.insert(responses).values({
      attempt_id: attempt!.id,
      item_id: item!.id,
      response: { type: "graph", objects: [{ tool: "line", points: [[0, 1], [1, 3]] }, { tool: "point", points: [[2, 2]] }] },
    });
    return a!.id;
  }

  test("keyless: each object in words, unmarked", async () => {
    const id = await seedGraph({});
    const body = (await (await getQueue(id)).json()) as { entries: GraphEntry[] };
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0]!.graph_lines).toEqual([
      { text: "y = 2x + 1", correct: null },
      { text: "point (2, 2)", correct: null },
    ]);
  });

  test("keyed but hand-scored: marked against the key", async () => {
    const id = await seedGraph({
      graph_key: { objects: [{ tool: "line", points: [[1, 3], [2, 5]] }], scoring: "all" },
      scoring_method: "human",
    });
    const body = (await (await getQueue(id)).json()) as { entries: GraphEntry[] };
    expect(body.entries[0]!.graph_lines).toEqual([
      { text: "y = 2x + 1", correct: true },
      { text: "point (2, 2)", correct: false },
    ]);
  });

  test("a non-graph entry carries graph_lines null", async () => {
    const { assessment } = await seedQueueScenario();
    const body = (await (await getQueue(assessment.id)).json()) as { entries: GraphEntry[] };
    expect(body.entries.every((e) => e.graph_lines === null)).toBe(true);
  });
});

// B1 (docs/point-weighting-design.md, D1 + slice 3): a rubric question worth
// 10 points with a 5-point rubric. Teachers and the AI score in rubric
// points; the stored final is on the weight; criterion scores stay in rubric
// points; a proposal made before a points change is approved on the new one.
describe("B1 — weighted rubric items through the routes", () => {
  async function weight(itemId: string, points: number | null) {
    await getDb().update(items).set({ points }).where(eq(items.id, itemId));
  }
  const picks = [
    { criterion_id: "ideas", level_id: "i3", points: 3 },
    { criterion_id: "org", level_id: "o2", points: 2 },
  ];

  test("a hand score and a changed score are stored on the weight", async () => {
    const { db, itemRows, responseRows } = await seedQueueScenario();
    const humanEssay = responseRows[1]!;
    await weight(itemRows[1]!.id, 10);
    // The queue still asks for rubric points.
    const queue = (await (await getQueue((await seededAssessmentId())!)).json()) as {
      entries: Array<{ response_id: string; item: { max_points: number } }>;
    };
    expect(queue.entries.find((e) => e.response_id === humanEssay.id)!.item.max_points).toBe(5);

    const res = await postManualScore(humanEssay.id, { points: 5, max_points: 5, criterion_scores: picks });
    expect(res.status).toBe(201);
    const [row] = await db.select().from(scores).where(eq(scores.response_id, humanEssay.id));
    expect(row).toMatchObject({ points: 10, max_points: 10 });
    // Criterion scores keep their rubric points (the schema adds an empty rationale).
    expect((row!.rationale as { criterion_scores: unknown }).criterion_scores).toMatchObject(picks);

    const { POST } = await import("../app/api/responses/[responseId]/change-score/route");
    const changed = await POST(
      new Request(`http://localhost/api/responses/${humanEssay.id}/change-score`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ points: 2, max_points: 5, reason: "recheck" }),
      }),
      { params: Promise.resolve({ responseId: humanEssay.id }) },
    );
    expect(changed.status).toBe(201);
    const finalsNow = await db
      .select()
      .from(scores)
      .where(and(eq(scores.response_id, humanEssay.id), eq(scores.status, "final")));
    expect(finalsNow[0]).toMatchObject({ points: 4, max_points: 10 });
  });

  test("an AI proposal is stored on the weight; a stale one is approved on the new points", async () => {
    const { db, attempt, itemRows, responseRows } = await seedQueueScenario();
    const aiEssay = responseRows[2]!;
    expect((await postAiScore(attempt.id)).status).toBe(200);
    const [proposal] = await db
      .select()
      .from(scores)
      .where(and(eq(scores.response_id, aiEssay.id), eq(scores.status, "proposed")));
    expect(proposal!.max_points).toBe(5); // no weight yet: rubric max

    await weight(itemRows[2]!.id, 10);
    const res = await postApprove(proposal!.id);
    expect(res.status).toBe(201);
    const [final] = await db
      .select()
      .from(scores)
      .where(and(eq(scores.response_id, aiEssay.id), eq(scores.status, "final")));
    expect(final).toMatchObject({ method: "ai", max_points: 10, points: Math.round(proposal!.points * 200) / 100 });
    expect(final!.rationale).toMatchObject({
      rescaled_from: { score_id: proposal!.id, points: proposal!.points, max_points: 5 },
    });
  });

  test("AI scoring on a weighted item writes the weighted total, criterion scores in rubric points", async () => {
    const { db, attempt, itemRows, responseRows } = await seedQueueScenario();
    await weight(itemRows[2]!.id, 10);
    expect((await postAiScore(attempt.id)).status).toBe(200);
    const [proposal] = await db
      .select()
      .from(scores)
      .where(and(eq(scores.response_id, responseRows[2]!.id), eq(scores.status, "proposed")));
    expect(proposal!.max_points).toBe(10);
    const crit = (proposal!.rationale as { criterion_scores: Array<{ points: number }> }).criterion_scores;
    const rubricTotal = crit.reduce((n, c) => n + c.points, 0);
    expect(rubricTotal).toBeLessThanOrEqual(5);
    expect(proposal!.points).toBe(Math.round(rubricTotal * 200) / 100);
  });
});
