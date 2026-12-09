// Slice 38: AI essay scoring — core validators, mock provider contract,
// and the score-ai route (proposed/final split, hybrid confidence gate,
// idempotency, guardrail wiring). DB parts use the items-api harness.
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { eq, isNotNull, sql } from "drizzle-orm";
import { RubricSchema, type Rubric } from "@secure-test/schema";
import { closeDb, getDb } from "../db/client";
import {
  assessments,
  attempts,
  guardrail_events,
  items,
  responses,
  scores,
  students,
} from "../db/schema";
import { SESSION_COOKIE_NAME } from "../lib/auth/session";
import * as headersMod from "next/headers";
import * as sessionMod from "../lib/auth/session";
import { setLogSink } from "../lib/log";
import { mockEssayScorer } from "../lib/ai/essayScorer/mockProvider";
import {
  ESSAY_SCORE_SYSTEM_PROMPT,
  HYBRID_AUTO_FINALIZE_CONFIDENCE,
  describeLevel,
  isScorableRubricStyle,
  parseScoreResult,
  reconcileLevelIds,
  reconcilePointsTotal,
  RubricMismatchError,
  rubricMaxPoints,
  scoringView,
  validateAgainstRubric,
} from "../lib/ai/essayScorer/scoreCore";

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(`essay-scorer tests require the test DB DATABASE_URL; got: ${url}`);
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

const OWNER = "essay-scorer-teacher";

beforeAll(() => {
  expectTestDb();
  originalSessionSecret = process.env.DESIGN_TOOL_SESSION_SECRET;
  process.env.DESIGN_TOOL_SESSION_SECRET = "test-session-secret-do-not-use";
  mockSub = OWNER;
});

afterEach(async () => {
  mockSub = OWNER;
  delete process.env.MOCK_ESSAY_SCORER_CONFIDENCE;
  delete process.env.GUARDRAIL_PROVIDER;
  const db = getDb();
  await db.execute(sql`truncate table assessments restart identity cascade`);
  await db.execute(sql`truncate table students restart identity cascade`);
  await db.execute(sql`truncate table guardrail_events restart identity cascade`);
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

const SINGLE_POINT: Rubric = {
  style: "single_point",
  criteria: [
    {
      id: "c1",
      name: "Focus",
      levels: [
        { id: "t", label: "Target", points: 2, descriptor: "Holds one clear claim." },
      ],
    },
    { id: "c2", name: "Evidence", levels: [{ id: "t2", label: "Target", points: 1 }] },
  ],
};

describe("scoreCore validators", () => {
  test("rubricMaxPoints sums the top level of each criterion", () => {
    expect(rubricMaxPoints(RUBRIC)).toBe(5);
  });

  test("isScorableRubricStyle: every style, single_point included (D-5)", () => {
    expect(isScorableRubricStyle(RUBRIC)).toBe(true);
    expect(isScorableRubricStyle(SINGLE_POINT)).toBe(true);
  });

  const good = {
    criterion_scores: [
      { criterion_id: "ideas", level_id: "i2", points: 2, rationale: "r" },
      { criterion_id: "org", level_id: "o2", points: 2, rationale: "r" },
    ],
    points: 4,
    max_points: 5,
    overall_rationale: "solid",
    confidence: 0.9,
  };

  test("validateAgainstRubric accepts a consistent result", () => {
    expect(validateAgainstRubric(good, RUBRIC)).toEqual({ valid: true });
  });

  test.each([
    [
      "unknown criterion",
      { ...good, criterion_scores: [{ ...good.criterion_scores[0]!, criterion_id: "nope" }, good.criterion_scores[1]!] },
    ],
    [
      "unknown level",
      { ...good, criterion_scores: [{ ...good.criterion_scores[0]!, level_id: "nope" }, good.criterion_scores[1]!] },
    ],
    [
      "points not matching the level",
      { ...good, criterion_scores: [{ ...good.criterion_scores[0]!, points: 3 }, good.criterion_scores[1]!] },
    ],
    [
      "criterion scored twice",
      { ...good, criterion_scores: [good.criterion_scores[0]!, good.criterion_scores[0]!] },
    ],
    [
      "missing a criterion",
      { ...good, criterion_scores: [good.criterion_scores[0]!], points: 2 },
    ],
    ["sum mismatch", { ...good, points: 5 }],
    ["max mismatch", { ...good, max_points: 6 }],
  ])("rejects %s", (_label, result) => {
    const verdict = validateAgainstRubric(result, RUBRIC);
    expect(verdict.valid).toBe(false);
  });

  test("reconcilePointsTotal sets a mis-added total to the level sum (2026-10-05)", () => {
    const off = { ...good, points: good.points + 1 };
    expect(validateAgainstRubric(off, RUBRIC).valid).toBe(false);
    const { result, corrected } = reconcilePointsTotal(off, RUBRIC);
    expect(corrected).toEqual({ points: { from: good.points + 1, to: good.points } });
    expect(result.points).toBe(good.points);
    expect(validateAgainstRubric(result, RUBRIC)).toEqual({ valid: true });
  });

  test("reconcilePointsTotal sets max_points to the rubric max (2026-11-19)", () => {
    // 2026-11-19 alarm: valid levels, a mis-added total AND a wrong
    // max_points. Correcting the total alone still failed the bounds check,
    // so the essay failed on every retry. max_points comes from the rubric.
    const both = { ...good, points: good.points + 1, max_points: good.max_points + 1 };
    expect(validateAgainstRubric(both, RUBRIC).valid).toBe(false);
    const fixedBoth = reconcilePointsTotal(both, RUBRIC);
    expect(fixedBoth.corrected).toEqual({
      points: { from: good.points + 1, to: good.points },
      max_points: { from: good.max_points + 1, to: good.max_points },
    });
    expect(validateAgainstRubric(fixedBoth.result, RUBRIC)).toEqual({ valid: true });

    const maxOnly = { ...good, max_points: good.max_points + 1 };
    const fixedMax = reconcilePointsTotal(maxOnly, RUBRIC);
    expect(fixedMax.corrected).toEqual({
      max_points: { from: good.max_points + 1, to: good.max_points },
    });
    expect(validateAgainstRubric(fixedMax.result, RUBRIC)).toEqual({ valid: true });
  });

  test("reconcilePointsTotal sets half-point totals (2026-11-19)", () => {
    const half: Rubric = {
      style: "analytic",
      criteria: [
        { id: "a", name: "A", levels: [{ id: "a1", label: "1", points: 0.5 }, { id: "a2", label: "2", points: 1.5 }] },
        { id: "b", name: "B", levels: [{ id: "b1", label: "1", points: 1 }, { id: "b2", label: "2", points: 2.5 }] },
      ],
    };
    const off = {
      criterion_scores: [
        { criterion_id: "a", level_id: "a2", points: 1.5, rationale: "r" },
        { criterion_id: "b", level_id: "b1", points: 1, rationale: "r" },
      ],
      points: 3,
      max_points: 4,
      overall_rationale: "r",
      confidence: 0.9,
    };
    const { result, corrected } = reconcilePointsTotal(off, half);
    expect(corrected).toEqual({ points: { from: 3, to: 2.5 } });
    expect(validateAgainstRubric(result, half)).toEqual({ valid: true });
  });

  test("reconcilePointsTotal leaves a correct result and level defects alone", () => {
    expect(reconcilePointsTotal(good, RUBRIC)).toEqual({ result: good, corrected: null });
    const badLevel = {
      ...good,
      points: good.points + 1,
      max_points: good.max_points + 1,
      criterion_scores: [{ ...good.criterion_scores[0]!, level_id: "nope" }, good.criterion_scores[1]!],
    };
    expect(reconcilePointsTotal(badLevel, RUBRIC)).toEqual({ result: badLevel, corrected: null });
    const badPoints = {
      ...good,
      points: good.points + 1,
      criterion_scores: [{ ...good.criterion_scores[0]!, points: 3 }, good.criterion_scores[1]!],
    };
    expect(reconcilePointsTotal(badPoints, RUBRIC).corrected).toBeNull();
  });

  test("parseScoreResult takes the object out of prose wrapping (2026-09-15)", () => {
    const body = JSON.stringify({
      criterion_scores: [{ criterion_id: "c1", level_id: "l1", points: 1, rationale: "r" }],
      points: 1,
      max_points: 1,
      overall_rationale: "ok",
      confidence: 0.5,
    });
    const parsed = parseScoreResult(`Here is the score:\n${body}\nDone.`, "t");
    expect(parsed.points).toBe(1);
    expect(() => parseScoreResult("Here is the score: {\"points\": 1", "t")).toThrow(
      "did not return valid JSON",
    );
  });

  test("reconcileLevelIds repairs a per-criterion-numbered level id by points (2026-09-15)", () => {
    const rubric: Rubric = {
      style: "analytic",
      criteria: [
        { id: "c1", name: "A", levels: [{ id: "l1", label: "0", points: 0, descriptor: "" }, { id: "l2", label: "2", points: 2, descriptor: "" }] },
        { id: "c2", name: "B", levels: [{ id: "l3", label: "0", points: 0, descriptor: "" }, { id: "l4", label: "2", points: 2, descriptor: "" }] },
        { id: "c3", name: "C", levels: [{ id: "l5", label: "1", points: 1, descriptor: "" }, { id: "l6", label: "1b", points: 1, descriptor: "" }] },
      ],
    };
    const result = {
      criterion_scores: [
        { criterion_id: "c1", level_id: "l2", points: 2 },
        // the model numbered c2's levels from l1: "l2" here means l4
        { criterion_id: "c2", level_id: "l2", points: 2 },
        // two candidates carry 1 point — ambiguous, left alone
        { criterion_id: "c3", level_id: "l9", points: 1 },
      ],
    };
    const { result: fixed, repaired } = reconcileLevelIds(result, rubric);
    expect(repaired).toBe(1);
    expect(fixed.criterion_scores[1]!.level_id).toBe("l4");
    expect(fixed.criterion_scores[2]!.level_id).toBe("l9");
    expect(fixed.criterion_scores[0]!.level_id).toBe("l2");
  });

  test("validateAgainstRubric names the criterion whose selection failed (2026-12-09)", () => {
    const bad = (cs: { criterion_id: string; level_id: string; points: number }[]) =>
      validateAgainstRubric({ criterion_scores: cs, points: 0, max_points: 5 }, RUBRIC);
    // only points NO level of the criterion carries is a points_mismatch
    expect(bad([{ criterion_id: "ideas", level_id: "i1", points: 2.5 }])).toMatchObject({
      valid: false,
      criterion_id: "ideas",
      points_mismatch: true,
    });
    // another level (o1) carries 1 point: the model named the wrong level, a
    // retryable slip — not "no level offers" (PR 321 re-review)
    const wrongLevel = bad([{ criterion_id: "org", level_id: "o2", points: 1 }]);
    expect(wrongLevel).toMatchObject({ valid: false, criterion_id: "org" });
    expect("points_mismatch" in wrongLevel).toBe(false);
    const unknownLevel = bad([{ criterion_id: "org", level_id: "zz", points: 1 }]);
    expect(unknownLevel).toMatchObject({ valid: false, criterion_id: "org" });
    expect("points_mismatch" in unknownLevel).toBe(false);
    expect(
      bad([
        { criterion_id: "org", level_id: "o1", points: 1 },
        { criterion_id: "org", level_id: "o1", points: 1 },
      ]),
    ).toMatchObject({ valid: false, criterion_id: "org" });
    // a missing criterion names none
    const missing = bad([{ criterion_id: "ideas", level_id: "i1", points: 1 }]);
    expect(missing).toMatchObject({ valid: false, reason: "not every rubric criterion was scored" });
    expect("criterion_id" in missing).toBe(false);
  });

  test("reconcileLevelIds repairs an existing id whose points disagree, by points (2026-12-09)", () => {
    const rubric: Rubric = {
      style: "analytic",
      criteria: [
        // "1 point / Not evident": the model answered l1 with 0 points
        { id: "c1", name: "A", levels: [{ id: "l1", label: "1", points: 1 }, { id: "l2", label: "0", points: 0 }] },
        // all-or-nothing 4 / 0: 2 points match no level — left alone
        { id: "c2", name: "B", levels: [{ id: "l3", label: "4", points: 4 }, { id: "l4", label: "0", points: 0 }] },
        // two levels carry 2 — ambiguous, left alone
        { id: "c3", name: "C", levels: [{ id: "l5", label: "2a", points: 2 }, { id: "l6", label: "2b", points: 2 }, { id: "l7", label: "0", points: 0 }] },
      ],
    };
    const result = {
      criterion_scores: [
        { criterion_id: "c1", level_id: "l1", points: 0 },
        { criterion_id: "c2", level_id: "l3", points: 2 },
        { criterion_id: "c3", level_id: "l7", points: 2 },
      ],
      points: 2,
      max_points: 7,
    };
    const { result: fixed, repaired, criteria } = reconcileLevelIds(result, rubric);
    expect(repaired).toBe(1);
    expect(criteria).toEqual(["c1"]);
    expect(fixed.criterion_scores.map((cs) => cs.level_id)).toEqual(["l2", "l3", "l7"]);
    // the unrepairable ones still fail the bounds check, as before
    expect(validateAgainstRubric(fixed, rubric).valid).toBe(false);
    // a consistent id is never touched
    const ok = { criterion_scores: [{ criterion_id: "c1", level_id: "l1", points: 1 }] };
    expect(reconcileLevelIds(ok, rubric)).toEqual({ result: ok, repaired: 0, criteria: [] });
  });

  test("a single-point view: exceeds with 0 points repairs to below; below with P points stays", () => {
    const view = scoringView(SINGLE_POINT);
    const c = view.criteria[0]!;
    const target = c.levels[1]!.points;
    const { result: a, repaired: ra } = reconcileLevelIds(
      { criterion_scores: [{ criterion_id: c.id, level_id: c.levels[2]!.id, points: 0 }] },
      view,
    );
    expect(ra).toBe(1);
    expect(a.criterion_scores[0]!.level_id).toBe(c.levels[0]!.id);
    // "below" (0 points) sent with P points: inconsistent, so not the early
    // return — and meets and exceeds both carry P, so ambiguous, left alone
    expect([c.levels[0]!.id, c.levels[0]!.points]).toEqual(["t.below", 0]);
    expect(target).toBeGreaterThan(0);
    const { repaired: rb } = reconcileLevelIds(
      { criterion_scores: [{ criterion_id: c.id, level_id: c.levels[0]!.id, points: target }] },
      view,
    );
    expect(rb).toBe(0);
  });

  test("parseScoreResult strips markdown fences and validates shape", () => {
    const fenced = "```json\n" + JSON.stringify(good) + "\n```";
    expect(parseScoreResult(fenced, "t").points).toBe(4);
    expect(() => parseScoreResult("not json", "t")).toThrow(/valid JSON/);
    expect(() => parseScoreResult('{"points": 1}', "t")).toThrow(/validation/);
  });
});

// Slice 4 of docs/rubric-upload-design.md (D-5): single-point rubrics score
// through a derived below/meets/exceeds ladder.
describe("scoringView (D-5)", () => {
  test("analytic and holistic pass through unchanged", () => {
    expect(scoringView(RUBRIC)).toBe(RUBRIC);
  });

  test("a single-point target becomes below / meets / exceeds", () => {
    const view = scoringView(SINGLE_POINT);
    const focus = view.criteria[0]!;
    expect(focus.levels).toEqual([
      { id: "t.below", label: "Below target", points: 0 },
      {
        id: "t.meets",
        label: "Meets target",
        points: 2,
        descriptor: "Holds one clear claim.",
      },
      { id: "t.exceeds", label: "Exceeds target", points: 2 },
    ]);
    // The view is a rubric RubricSchema accepts (single_point cardinality is
    // exactly one level, so the expansion is reported as analytic).
    expect(view.style).toBe("analytic");
    expect(RubricSchema.safeParse(view).success).toBe(true);
  });

  test("the expansion does not move the rubric maximum", () => {
    expect(rubricMaxPoints(scoringView(SINGLE_POINT))).toBe(
      rubricMaxPoints(SINGLE_POINT),
    );
    expect(rubricMaxPoints(SINGLE_POINT)).toBe(3);
    expect(rubricMaxPoints(scoringView(RUBRIC))).toBe(rubricMaxPoints(RUBRIC));
  });

  test("the view is idempotent", () => {
    const once = scoringView(SINGLE_POINT);
    expect(scoringView(once)).toEqual(once);
  });

  test("describeLevel resolves derived ids and ordinary ones", () => {
    expect(describeLevel(SINGLE_POINT, "c1", "t.meets")).toEqual({
      label: "Meets target",
      points: 2,
    });
    expect(describeLevel(SINGLE_POINT, "c1", "t.below")).toEqual({
      label: "Below target",
      points: 0,
    });
    expect(describeLevel(RUBRIC, "ideas", "i3")).toEqual({
      label: "Proficient",
      points: 3,
    });
    // The authored target id is not a scoring selection any more.
    expect(describeLevel(SINGLE_POINT, "c1", "t")).toBeNull();
    expect(describeLevel(RUBRIC, "nope", "i3")).toBeNull();
  });

  test("validateAgainstRubric rejects an analytic-style id on a single-point rubric", () => {
    const view = scoringView(SINGLE_POINT);
    const raw = {
      criterion_scores: [
        { criterion_id: "c1", level_id: "t", points: 2, rationale: "r" },
        { criterion_id: "c2", level_id: "t2.meets", points: 1, rationale: "r" },
      ],
      points: 3,
      max_points: 3,
    };
    const verdict = validateAgainstRubric(raw, view);
    expect(verdict.valid).toBe(false);
    expect((verdict as { reason: string }).reason).toContain('unknown level "t"');
  });

  test("the system prompt explains the Below / Meets / Exceeds labels", () => {
    expect(ESSAY_SCORE_SYSTEM_PROMPT).toContain("Below / Meets / Exceeds target");
  });
});

describe("mockEssayScorer", () => {
  test("returns a rubric-valid middle-level result", async () => {
    const result = await mockEssayScorer.scoreEssay({
      stem: "Discuss.",
      response_text: "An essay.",
      rubric: RUBRIC,
    });
    expect(validateAgainstRubric(result, RUBRIC)).toEqual({ valid: true });
    expect(result.confidence).toBe(0.9);
    // middle levels: ideas → i2 (2), org → o2 (index 1 of 2 → points 2)
    expect(result.points).toBe(4);
  });

  test("MOCK_ESSAY_SCORER_CONFIDENCE overrides confidence", async () => {
    process.env.MOCK_ESSAY_SCORER_CONFIDENCE = "0.4";
    const result = await mockEssayScorer.scoreEssay({
      stem: "s",
      response_text: "t",
      rubric: RUBRIC,
    });
    expect(result.confidence).toBe(0.4);
  });

  test("scores a single_point rubric through the derived ladder", async () => {
    const result = await mockEssayScorer.scoreEssay({
      stem: "s",
      response_text: "t",
      rubric: SINGLE_POINT,
    });
    // Middle of three derived levels = meets.
    expect(result.criterion_scores.map((c) => c.level_id)).toEqual([
      "t.meets",
      "t2.meets",
    ]);
    expect(result.points).toBe(3);
    expect(result.max_points).toBe(3);
    expect(validateAgainstRubric(result, scoringView(SINGLE_POINT))).toEqual({
      valid: true,
    });
  });
});

async function seedAiScenario() {
  const db = getDb();
  const [assessment] = await db
    .insert(assessments)
    .values({ owner_sub: OWNER, name: "AI score me" })
    .returning();
  const a = assessment!;
  const itemRows = await db
    .insert(items)
    .values([
      {
        assessment_id: a.id,
        position: 0,
        type: "essay",
        stem: "AI essay",
        config: { rubric: RUBRIC, scoring_method: "ai" },
      },
      {
        assessment_id: a.id,
        position: 1,
        type: "essay",
        stem: "Hybrid essay",
        config: { rubric: RUBRIC, scoring_method: "hybrid" },
      },
      // default human — must be untouched
      { assessment_id: a.id, position: 2, type: "essay", stem: "Human essay" },
    ])
    .returning();
  const [student] = await db
    .insert(students)
    .values({ owner_sub: OWNER, ssid: "777", name: "S" })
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
  await db.insert(responses).values(
    itemRows.map((item) => ({
      attempt_id: at.id,
      item_id: item.id,
      response: { type: "essay" as const, text: `Response for ${item.stem}.` },
    })),
  );
  return { db, assessment: a, attempt: at, itemRows };
}

async function postScoreAi(attemptId: string) {
  const { POST } = await import("../app/api/attempts/[attemptId]/score-ai/route");
  return POST(
    new Request(`http://localhost/api/attempts/${attemptId}/score-ai`, { method: "POST" }),
    { params: Promise.resolve({ attemptId }) },
  );
}

describe("POST /api/attempts/:id/score-ai", () => {
  test("ai → proposed; hybrid ≥ gate → final; human untouched; idempotent", async () => {
    expect(HYBRID_AUTO_FINALIZE_CONFIDENCE).toBe(0.85);
    const { db, attempt } = await seedAiScenario();
    const res = await postScoreAi(attempt.id);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    // mock confidence 0.9 ≥ 0.85 → hybrid finalizes, ai stays proposed
    expect(body.scored_proposed).toBe(1);
    expect(body.scored_final).toBe(1);
    expect(body.skipped_not_ai).toBe(1);
    expect(body.blocked).toBe(0);

    const rows = await db.select().from(scores);
    expect(rows).toHaveLength(2);
    for (const s of rows) {
      expect(s.method).toBe("ai");
      expect(s.scorer).toBe("mock");
      expect(s.points).toBe(4);
      expect(s.max_points).toBe(5);
      const rationale = s.rationale as { confidence: number };
      expect(rationale.confidence).toBe(0.9);
    }
    expect(rows.map((s) => s.status).sort()).toEqual(["final", "proposed"]);

    // Re-run: both AI-eligible responses already have a score row.
    const res2 = await postScoreAi(attempt.id);
    const body2 = (await res2.json()) as Record<string, unknown>;
    expect(body2.scored_proposed).toBe(0);
    expect(body2.scored_final).toBe(0);
    expect(body2.already_scored).toBe(2);
    expect(await db.select().from(scores)).toHaveLength(2);
  });

  // SEC-05 (security audit 2026-10-24): the finalize gate itself. With a
  // screener configured, a Hybrid answer nobody has screened lands proposed
  // however confident the model is; once screened, the same answer is final.
  test("hybrid ≥ gate but unscreened while a screener is configured → proposed; screened → final", async () => {
    process.env.SAFEGUARDING_SCREENER_PROVIDER = "mock";
    try {
      const { db, attempt, itemRows } = await seedAiScenario();
      const hybrid = itemRows[1]!;
      const [response] = await db
        .select()
        .from(responses)
        .where(eq(responses.item_id, hybrid.id));
      const { aiScoreResponse } = await import("../lib/scoring/aiScoreResponse");

      const unscreened = await aiScoreResponse({ item: hybrid, response: response!, ownerSub: OWNER });
      expect(unscreened).toEqual({ kind: "scored", status: "proposed" });

      await db
        .update(responses)
        .set({ safeguarding_screened_at: new Date(Date.now() + 1_000) })
        .where(eq(responses.id, response!.id));
      const [fresh] = await db.select().from(responses).where(eq(responses.id, response!.id));
      const screened = await aiScoreResponse({ item: hybrid, response: fresh!, ownerSub: OWNER });
      expect(screened).toEqual({ kind: "scored", status: "final" });
      void attempt;
    } finally {
      delete process.env.SAFEGUARDING_SCREENER_PROVIDER;
    }
  });

  test("hybrid below the confidence gate lands proposed", async () => {
    process.env.MOCK_ESSAY_SCORER_CONFIDENCE = "0.5";
    const { db, attempt } = await seedAiScenario();
    const res = await postScoreAi(attempt.id);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.scored_proposed).toBe(2); // ai AND hybrid both proposed
    expect(body.scored_final).toBe(0);
    const rows = await db.select().from(scores);
    expect(rows.every((s) => s.status === "proposed")).toBe(true);
  });

  // 2026-09-25 pilot report: essay scoring records an input hit as "flag"
  // and still scores — the essay is the student's own work (inputMode record).
  test("guardrail mock flags BLOCKME input, still scores, records telemetry", async () => {
    process.env.GUARDRAIL_PROVIDER = "mock";
    const { db, attempt, itemRows } = await seedAiScenario();
    // Put the mock guardrail sentinel in the ai item's response.
    await db
      .update(responses)
      .set({ response: { type: "essay", text: "BLOCKME plus essay text" } })
      .where(eq(responses.item_id, itemRows[0]!.id));

    const res = await postScoreAi(attempt.id);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.blocked).toBe(0);

    const flagged = await db
      .select()
      .from(guardrail_events)
      .where(eq(guardrail_events.action, "flag"));
    expect(flagged).toHaveLength(1);
    expect(flagged[0]!.surface).toBe("essay-score");
    expect(flagged[0]!.stage).toBe("input");
    const blocked = await db
      .select()
      .from(guardrail_events)
      .where(eq(guardrail_events.action, "block"));
    expect(blocked).toHaveLength(0);

    // Both responses got a score row (ai proposed + hybrid).
    const rows = await db.select().from(scores);
    expect(rows).toHaveLength(2);
  });

  // 2026-11-06 beta report: the OUTPUT check stopping the AI's feedback no
  // longer leaves the teacher with nothing — the score is proposed with the
  // feedback blanked and the filter recorded; never auto-finalized.
  test("output block → proposal with feedback withheld, never final; corpus path still blocked", async () => {
    process.env.GUARDRAIL_PROVIDER = "mock";
    const { db, itemRows } = await seedAiScenario();
    // The mock scorer writes the criterion name into its rationale, so the
    // sentinel trips only the output check (the answer text is clean).
    const hybrid = itemRows[1]!;
    const rubric = {
      ...RUBRIC,
      criteria: RUBRIC.criteria.map((c, i) => (i === 0 ? { ...c, name: "BLOCKME criterion" } : c)),
    };
    await db
      .update(items)
      .set({ config: { rubric, scoring_method: "hybrid" } })
      .where(eq(items.id, hybrid.id));
    const [item] = await db.select().from(items).where(eq(items.id, hybrid.id));
    const [response] = await db.select().from(responses).where(eq(responses.item_id, hybrid.id));
    const { aiScoreResponse, runEssayScorer } = await import("../lib/scoring/aiScoreResponse");

    // Confidence 0.9 ≥ the Hybrid gate, yet a withheld proposal stays proposed.
    const outcome = await aiScoreResponse({ item: item!, response: response!, ownerSub: OWNER });
    expect(outcome).toEqual({ kind: "scored", status: "proposed" });

    const [row] = await db.select().from(scores).where(eq(scores.response_id, response!.id));
    expect(row!.status).toBe("proposed");
    expect(row!.points).toBe(4);
    const rationale = row!.rationale as {
      overall_rationale: string;
      criterion_scores: Array<{ rationale: string; level_id: string }>;
      feedback_withheld: { filters: string[] };
    };
    expect(rationale.overall_rationale).toBe("");
    expect(rationale.criterion_scores.every((c) => c.rationale === "")).toBe(true);
    expect(rationale.criterion_scores.every((c) => c.level_id.length > 0)).toBe(true);
    expect(rationale.feedback_withheld).toEqual({ filters: ["blockme"] });
    expect(JSON.stringify(rationale)).not.toContain("BLOCKME");

    const blocks = await db
      .select()
      .from(guardrail_events)
      .where(eq(guardrail_events.action, "block"));
    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.stage).toBe("output");

    // The corpus runner does not opt in: a block is still a block there.
    const corpus = await runEssayScorer({ item: item!, response: response!, ownerSub: OWNER });
    expect(corpus).toEqual({ kind: "blocked" });
  });

  test("blank essay text is skipped, not sent to the model", async () => {
    const { db, attempt, itemRows } = await seedAiScenario();
    await db
      .update(responses)
      .set({ response: { type: "essay", text: "   " } })
      .where(eq(responses.item_id, itemRows[0]!.id));
    const res = await postScoreAi(attempt.id);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.skipped_unscorable).toBe(1);
    expect(body.scored_proposed).toBe(0);
    expect(body.scored_final).toBe(1);
  });

  test("AI short answer (2026-10-27): a hybrid short answer is scored against its holistic rubric", async () => {
    const { db, assessment, attempt } = await seedAiScenario();
    const shortRubric: Rubric = {
      style: "holistic",
      criteria: [
        {
          id: "sa",
          name: "Answer",
          levels: [
            { id: "sa0", label: "No credit", points: 0 },
            { id: "sa1", label: "Partial credit", points: 1, descriptor: "Names births." },
            { id: "sa2", label: "Full credit", points: 2, descriptor: "Births per 1000 people." },
          ],
        },
      ],
    };
    const [short, keyed] = await db
      .insert(items)
      .values([
        {
          assessment_id: assessment.id,
          position: 3,
          type: "short_text",
          stem: "Define birth rate.",
          config: { rubric: shortRubric, scoring_method: "hybrid" },
        },
        // An auto short answer is never the AI scorer's.
        { assessment_id: assessment.id, position: 4, type: "short_text", stem: "Auto", correct_answer: "x" },
      ])
      .returning();
    await db.insert(responses).values([
      { attempt_id: attempt.id, item_id: short!.id, response: { type: "short_text" as const, text: "births per 1000" } },
      { attempt_id: attempt.id, item_id: keyed!.id, response: { type: "short_text" as const, text: "x" } },
    ]);
    const body = (await (await postScoreAi(attempt.id)).json()) as Record<string, unknown>;
    expect(body.scored_final).toBe(2);
    expect(body.skipped_not_ai).toBe(2);
    const [row] = await db
      .select()
      .from(scores)
      .innerJoin(responses, eq(scores.response_id, responses.id))
      .where(eq(responses.item_id, short!.id));
    // The mock picks the middle level of three.
    expect(row!.scores).toMatchObject({ method: "ai", status: "final", points: 1, max_points: 2 });
  });

  test("AI short answer: the scorer is asked with kind short_answer; an essay answer on a short-answer item is unscorable", async () => {
    const { runEssayScorer } = await import("../lib/scoring/aiScoreResponse");
    const { db, assessment, attempt } = await seedAiScenario();
    const [short] = await db
      .insert(items)
      .values({
        assessment_id: assessment.id,
        position: 3,
        type: "short_text",
        stem: "Define migration.",
        config: { rubric: RUBRIC, scoring_method: "ai" },
      })
      .returning();
    const [resp] = await db
      .insert(responses)
      .values({ attempt_id: attempt.id, item_id: short!.id, response: { type: "short_text" as const, text: "Moving." } })
      .returning();
    const kinds: unknown[] = [];
    const spy = {
      id: "spy",
      promptVersion: mockEssayScorer.promptVersion,
      scoreEssay: (req: Parameters<typeof mockEssayScorer.scoreEssay>[0], owner?: string) => {
        kinds.push(req.kind);
        return mockEssayScorer.scoreEssay(req, owner);
      },
    };
    const ok = await runEssayScorer({ item: short!, response: resp!, ownerSub: OWNER, provider: spy });
    expect(ok.kind).toBe("ok");
    expect(kinds).toEqual(["short_answer"]);
    const mismatched = await runEssayScorer({
      item: short!,
      response: { ...resp!, response: { type: "essay", text: "Moving." } },
      ownerSub: OWNER,
      provider: spy,
    });
    expect(mismatched).toEqual({ kind: "unscorable", reason: "empty_response" });
  });

  test("404 for another teacher's attempt", async () => {
    const { attempt } = await seedAiScenario();
    mockSub = "someone-else";
    const res = await postScoreAi(attempt.id);
    // Access slice 1 (D-3): the refusal is 404 — not-yours is indistinguishable
    // from not-there.
    expect(res.status).toBe(404);
  });
});

async function postRescoreAi(responseId: string, body?: string) {
  const { POST } = await import("../app/api/responses/[responseId]/rescore-ai/route");
  return POST(
    new Request(`http://localhost/api/responses/${responseId}/rescore-ai`, {
      method: "POST",
      ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body }),
    }),
    { params: Promise.resolve({ responseId }) },
  );
}

describe("POST /api/responses/:id/rescore-ai body", () => {
  test("a body past the default limit is 413 and nothing is scored (PR #169 re-review)", async () => {
    const { db, itemRows } = await seedAiScenario();
    const [aiResponse] = await db
      .select()
      .from(responses)
      .where(eq(responses.item_id, itemRows[0]!.id));
    const res = await postRescoreAi(
      aiResponse!.id,
      JSON.stringify({ force: true, pad: "x".repeat(300 * 1024) }),
    );
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: string }).error).toBe("body_too_large");
    expect(await db.select().from(scores)).toHaveLength(0);
  });

  test("a scorer failure is 502 provider_error with a detail the queue shows (beta report 2026-11-20)", async () => {
    const spy = spyOn(mockEssayScorer, "scoreEssay").mockRejectedValue(
      new Error("bedrock: model score failed rubric bounds: points 59 != criterion sum 58.5"),
    );
    try {
      const { db, itemRows } = await seedAiScenario();
      const [aiResponse] = await db
        .select()
        .from(responses)
        .where(eq(responses.item_id, itemRows[0]!.id));
      const res = await postRescoreAi(aiResponse!.id);
      expect(res.status).toBe(502);
      const body = (await res.json()) as { error: string; detail?: string };
      expect(body.error).toBe("provider_error");
      expect(body.detail).toBe(
        "The AI couldn't produce a usable score for this answer. Try again in a minute, or score it by hand with the rubric.",
      );
      expect(await db.select().from(scores)).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });

  test("a score that didn't fit the rubric is 422 rubric_mismatch naming the criterion (2026-12-09)", async () => {
    const spy = spyOn(mockEssayScorer, "scoreEssay").mockRejectedValue(
      new RubricMismatchError(
        'bedrock: model score failed rubric bounds: points 2 != level "o2" points 2.5 (after 2 attempts)',
        "org",
      ),
    );
    try {
      const { db, itemRows } = await seedAiScenario();
      const [aiResponse] = await db
        .select()
        .from(responses)
        .where(eq(responses.item_id, itemRows[0]!.id));
      const res = await postRescoreAi(aiResponse!.id);
      expect(res.status).toBe(422);
      const body = (await res.json()) as { error: string; detail?: string };
      expect(body.error).toBe("rubric_mismatch");
      expect(body.detail).toBe(
        "The AI's score didn't fit the rubric at “Organization”: it chose points that no level there offers. " +
          "Retrying won't help. Give that criterion a level for each point value, or score this answer by hand.",
      );
      expect(await db.select().from(scores)).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("POST /api/attempts/:id/score-ai rubric mismatches", () => {
  test("counted apart from provider errors, with the criteria named (2026-12-09)", async () => {
    let call = 0;
    const spy = spyOn(mockEssayScorer, "scoreEssay").mockImplementation(async () => {
      call += 1;
      if (call === 1) throw new RubricMismatchError("bedrock: model score failed rubric bounds: x", "ideas");
      throw new Error("bedrock: model did not return valid JSON");
    });
    try {
      const { db, attempt } = await seedAiScenario();
      const res = await postScoreAi(attempt.id);
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.rubric_mismatches).toBe(1);
      expect(body.rubric_mismatch_criteria).toEqual(["Ideas"]);
      expect(body.provider_errors).toBe(1);
      expect(await db.select().from(scores)).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });

  test("a rubric-check slip a retry can fix (a criterion left out) stays a provider error", async () => {
    const original = mockEssayScorer.scoreEssay.bind(mockEssayScorer);
    const spy = spyOn(mockEssayScorer, "scoreEssay").mockImplementation(async (...args: Parameters<typeof original>) => {
      const full = await original(...args);
      // drop the second criterion: "not every rubric criterion was scored"
      const kept = full.criterion_scores.slice(0, 1);
      return { ...full, criterion_scores: kept, points: kept[0]!.points };
    });
    try {
      const { attempt } = await seedAiScenario();
      const body = (await (await postScoreAi(attempt.id)).json()) as Record<string, unknown>;
      expect(body.provider_errors).toBe(2);
      expect(body.rubric_mismatches).toBe(0);
      expect(body.rubric_mismatch_criteria).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });

  test("a mismatch with no criterion id is still counted, unnamed", async () => {
    const spy = spyOn(mockEssayScorer, "scoreEssay").mockRejectedValue(
      new RubricMismatchError("bedrock: model score failed rubric bounds: points 5 != criterion sum 4", null),
    );
    try {
      const { attempt } = await seedAiScenario();
      const body = (await (await postScoreAi(attempt.id)).json()) as Record<string, unknown>;
      expect(body.rubric_mismatches).toBe(2);
      expect(body.rubric_mismatch_criteria).toEqual([]);
      expect(body.provider_errors).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });
});

// F66: a failed write whose params carry the AI's feedback (the scores row's
// rationale, the guardrail_events text_snippet) logs a code, never the error's
// message — a DrizzleQueryError's message lists the insert's params.
describe("failed AI score writes log codes only", () => {
  test("the scores and guardrail_events inserts fail; neither log carries the feedback", async () => {
    process.env.GUARDRAIL_PROVIDER = "mock";
    const feedback = "Placeholder feedback quoting the placeholder essay.";
    const original = mockEssayScorer.scoreEssay.bind(mockEssayScorer);
    // A NUL Postgres refuses in a text param (guardrail_events.text_snippet)
    // and as a jsonb escape (scores.rationale): both inserts fail for real,
    // with the feedback among their params.
    const scorer = spyOn(mockEssayScorer, "scoreEssay").mockImplementation(
      async (...args: Parameters<typeof original>) => ({
        ...(await original(...args)),
        overall_rationale: `${feedback}\u0000`,
      }),
    );
    const lines: string[] = [];
    const previousSink = setLogSink((line) => lines.push(line));
    const consoles = [
      spyOn(console, "error").mockImplementation(() => {}),
      spyOn(console, "warn").mockImplementation(() => {}),
      spyOn(console, "log").mockImplementation(() => {}),
    ];
    try {
      const { db, itemRows } = await seedAiScenario();
      const ai = itemRows[0]!;
      const [response] = await db
        .select()
        .from(responses)
        .where(eq(responses.item_id, ai.id));
      const { aiScoreResponse } = await import("../lib/scoring/aiScoreResponse");

      const outcome = await aiScoreResponse({ item: ai, response: response!, ownerSub: OWNER });
      expect(outcome).toEqual({ kind: "provider_error" });
      expect(await db.select().from(scores)).toHaveLength(0);

      // Nothing bypassed the structured log, and no line carries the text.
      expect(consoles.flatMap((c) => c.mock.calls)).toEqual([]);
      for (const line of lines) {
        expect(line).not.toContain("Placeholder");
        expect(line).not.toContain("Failed query");
      }
      const parsed = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
      expect(parsed).toContainEqual({
        level: "warn",
        event: "guardrail_telemetry_write_failed",
        surface: "essay-score",
        stage: "output",
        code: "22021",
      });
      expect(parsed).toContainEqual({
        level: "error",
        event: "essay_score_insert_failed",
        response_id: response!.id,
        code: "22P05",
      });
    } finally {
      for (const c of consoles) c.mockRestore();
      setLogSink(previousSink);
      scorer.mockRestore();
    }
  });
});

// docs/ai-score-concurrency-design.md: a short-lived claim per response so
// concurrent requests never both call the scorer.
describe("score-ai concurrency (claim)", () => {
  // Slow the mock so two requests overlap inside the scorer call, and count
  // the calls — a duplicate proposal costs a second Bedrock call.
  function slowScorer() {
    const original = mockEssayScorer.scoreEssay.bind(mockEssayScorer);
    return spyOn(mockEssayScorer, "scoreEssay").mockImplementation(
      async (...args: Parameters<typeof original>) => {
        await new Promise((r) => setTimeout(r, 150));
        return original(...args);
      },
    );
  }

  test("two concurrent batch runs score each essay once", async () => {
    process.env.MOCK_ESSAY_SCORER_CONFIDENCE = "0.5"; // both land proposed
    const spy = slowScorer();
    try {
      const { db, attempt } = await seedAiScenario();
      const [a, b] = await Promise.all([
        postScoreAi(attempt.id),
        postScoreAi(attempt.id),
      ]);
      const bodies = (await Promise.all([a.json(), b.json()])) as Record<
        string,
        number
      >[];
      expect(spy).toHaveBeenCalledTimes(2); // two AI essays, once each
      const rows = await db.select().from(scores);
      expect(rows).toHaveLength(2);
      expect(new Set(rows.map((r) => r.response_id)).size).toBe(2);
      const total = (k: string) => bodies[0]![k]! + bodies[1]![k]!;
      expect(total("scored_proposed")).toBe(2);
      // Each essay the losing request did not score was either still being
      // scored (in_progress) or already scored by the time it looked.
      expect(total("in_progress") + total("already_scored")).toBe(2);
      // Claims are released.
      const claims = await db
        .select({ c: responses.ai_scoring_claimed_at })
        .from(responses);
      expect(claims.every((r) => r.c === null)).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  test("per-essay Score with AI during a batch answers 409 scoring_in_progress", async () => {
    process.env.MOCK_ESSAY_SCORER_CONFIDENCE = "0.5";
    const spy = slowScorer();
    try {
      const { db, attempt } = await seedAiScenario();
      const batch = postScoreAi(attempt.id);
      // Wait for the batch to claim an essay, and target THAT one: the
      // route reads responses in no particular order, so which essay it
      // reaches first is not fixed.
      let aiResponse: typeof responses.$inferSelect | undefined;
      for (let i = 0; i < 100 && !aiResponse; i++) {
        await new Promise((r) => setTimeout(r, 10));
        [aiResponse] = await db
          .select()
          .from(responses)
          .where(isNotNull(responses.ai_scoring_claimed_at));
      }
      expect(aiResponse).toBeDefined();
      const single = await postRescoreAi(aiResponse!.id);
      expect(single.status).toBe(409);
      expect(((await single.json()) as { error: string }).error).toBe(
        "scoring_in_progress",
      );
      expect((await batch).status).toBe(200);
      const rows = await db
        .select()
        .from(scores)
        .where(eq(scores.response_id, aiResponse!.id));
      expect(rows).toHaveLength(1);
      // Once the batch is done, a deliberate re-run still adds a proposal.
      const rerun = await postRescoreAi(aiResponse!.id);
      expect(rerun.status).toBe(201);
      expect(
        await db.select().from(scores).where(eq(scores.response_id, aiResponse!.id)),
      ).toHaveLength(2);
    } finally {
      spy.mockRestore();
    }
  });

  test("a claim older than 5 minutes is taken over; a fresh one is honoured", async () => {
    process.env.MOCK_ESSAY_SCORER_CONFIDENCE = "0.5";
    const { db, attempt, itemRows } = await seedAiScenario();
    await db
      .update(responses)
      .set({ ai_scoring_claimed_at: sql`now() - interval '6 minutes'` })
      .where(eq(responses.item_id, itemRows[0]!.id));
    await db
      .update(responses)
      .set({ ai_scoring_claimed_at: sql`now()` })
      .where(eq(responses.item_id, itemRows[1]!.id));
    const body = (await (await postScoreAi(attempt.id)).json()) as Record<
      string,
      number
    >;
    expect(body.scored_proposed).toBe(1);
    expect(body.in_progress).toBe(1);
    const [stale] = await db
      .select({ c: responses.ai_scoring_claimed_at })
      .from(responses)
      .where(eq(responses.item_id, itemRows[0]!.id));
    expect(stale!.c).toBeNull();
  });
});
