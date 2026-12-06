// Row GD slice 3 (docs/google-docs-release-design.md): the Doc's content,
// the Drive client, the release itself against the test DB with a fake
// Drive, and `POST /api/assessments/[id]/google-docs`.
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import type { Rubric } from "@secure-test/schema";
import { closeDb, getDb } from "../db/client";
import { PRODUCT_NAME } from "../lib/brand";
import {
  assessments,
  assets,
  attempt_feedback,
  attempts,
  competency_assignments,
  feedback_release_prefs,
  google_doc_folders,
  google_doc_releases,
  item_sets,
  items,
  response_feedback,
  response_uploads,
  responses,
  safeguarding_alerts,
  scores,
  students,
} from "../db/schema";
import { SESSION_COOKIE_NAME } from "../lib/auth/session";
import * as headersMod from "next/headers";
import * as sessionMod from "../lib/auth/session";
import { setLogSink } from "../lib/log";
import {
  DOUBLE_SPACING,
  PARAGRAPH_OPEN,
  buildDocHtml,
  scoreLabel,
  docTitle,
  plainContent,
  releaseStamp,
  type ReleaseContents,
} from "../lib/googleDocs/content";
import { buildFeedbackRelease } from "../lib/reporting/feedbackRelease";
import {
  DriveAuthError,
  DriveError,
  createDriveClient,
  type DriveClient,
} from "../lib/googleDocs/drive";
import { DRIVE_TOKEN_COOKIE_NAME, mintDriveTokenCookie } from "../lib/googleDocs/driveAuth";
import { releaseToGoogleDocs, type ReleaseOptions } from "../lib/googleDocs/release";
import { readReleaseContents } from "../lib/googleDocs/sendDialog";
import { loadFeedbackReleasePrefs } from "../lib/reporting/feedbackReleasePrefs";
import { buildResults } from "../lib/scoring/results";
import { passBackAttempt } from "../lib/api/passBackAttempt";
import { localFsProvider } from "../lib/storage/provider";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OTHER_STUDENT, STUDENT, TEACHER_EMAIL, clearRoster, seedRoster } from "./helpers/roster";

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(`google-docs-release tests require the test DB; got: ${url}`);
  }
};

const OWNER = "gd-owner-sub";
const OTHER = "gd-other-teacher";
type Principal = { sub: string; role: string; email?: string; actor_sub?: string } | null;
let principal: Principal = { sub: OWNER, role: "staff", email: TEACHER_EMAIL };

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

const restoreSink = setLogSink(() => {});
const realFetch = globalThis.fetch;
let originalSecret: string | undefined;

beforeAll(async () => {
  expectTestDb();
  originalSecret = process.env.DESIGN_TOOL_SESSION_SECRET;
  process.env.DESIGN_TOOL_SESSION_SECRET ||= "gd-release-test-secret-do-not-use";
  await seedRoster();
});

afterEach(async () => {
  principal = { sub: OWNER, role: "staff", email: TEACHER_EMAIL };
  globalThis.fetch = realFetch;
  const db = getDb();
  await db.execute(sql`truncate table google_doc_folders, google_doc_releases`);
  await db.execute(sql`truncate table assessments restart identity cascade`);
  await db.execute(sql`truncate table students restart identity cascade`);
});

afterAll(async () => {
  setLogSink(restoreSink);
  await clearRoster();
  await closeDb();
  if (originalSecret === undefined) delete process.env.DESIGN_TOOL_SESSION_SECRET;
  else process.env.DESIGN_TOOL_SESSION_SECRET = originalSecret;
});

const ALL: ReleaseContents = {
  prompt: true,
  sources: true,
  teacher_score: true,
  ai_score: true,
  teacher_feedback: true,
  ai_feedback: true,
  rubric_table: true,
};
const NONE: ReleaseContents = {
  prompt: false,
  sources: false,
  teacher_score: false,
  ai_score: false,
  teacher_feedback: false,
  ai_feedback: false,
  rubric_table: false,
};

// ── content ──────────────────────────────────────────────────────────────────

describe("content", () => {
  const at = new Date("2026-10-05T21:30:00Z"); // 14:30 Pacific

  test("title and stamp use Pacific 24-hour time (D-5)", () => {
    expect(releaseStamp(at)).toBe("2026-10-05 14:30");
    expect(docTitle("Ada Fixture", "Unit 3", at)).toBe("Ada Fixture – Unit 3 – 2026-10-05 14:30");
  });

  test("pictures become [Image: alt]; text is escaped", () => {
    expect(plainContent("See ![a chart](asset:11111111-1111-4111-8111-111111111111) now")).toBe(
      "See [Image: a chart] now",
    );
    const html = buildDocHtml({
      studentName: "A <b>",
      assessmentName: "T",
      draftAsOf: null,
      essays: [{ number: 1, stem: "x", stimulus: null, sources: [], answer: "1 < 2 & 3", feedback: [] }],
      contents: NONE,
    });
    expect(html).toContain("A &lt;b&gt;");
    expect(html).toContain("1 &lt; 2 &amp; 3");
  });

  // FR slice 3: the blocks come from the shared model (R-3), as release.ts
  // builds them — an approved AI final, the teacher's own comment.
  const CONTENT_RUBRIC: Rubric = {
    style: "analytic",
    criteria: [{ id: "claim", name: "Claim", levels: [{ id: "p", label: "Proficient", points: 3 }] }],
  };
  const aiFinal = (method: "ai" | "human") => ({
    method,
    status: "final",
    reviewed_by_sub: "t1",
    points: 3,
    max_points: 4,
    rationale: {
      criterion_scores: [{ criterion_id: "claim", level_id: "p", points: 3, rationale: "Clear claim." }],
      overall_rationale: "Solid overall.",
    },
    created_at: new Date("2026-10-01T00:00:00Z"),
  });
  const essayFor = (contents: ReleaseContents, method: "ai" | "human" = "ai") => ({
    number: 2,
    stem: "Argue it.",
    stimulus: "Read both.",
    sources: [{ label: "Source A", text: "Alpha text" }],
    answer: "Para one line one.\nLine two.\n\nPara two.",
    feedback: buildFeedbackRelease(contents, {
      questions: [{ rubric: CONTENT_RUBRIC, scores: [aiFinal(method)], teacher_feedback: "See me.", answer_updated_at: null }],
      overall_teacher_feedback: null,
    }).questions[0]!,
  });
  const doc = (contents: ReleaseContents, method: "ai" | "human" = "ai", overall: string | null = null) =>
    buildDocHtml({
      studentName: "S",
      assessmentName: "T",
      draftAsOf: null,
      essays: [essayFor(contents, method)],
      overall: buildFeedbackRelease(contents, { questions: [], overall_teacher_feedback: overall }).overall,
      contents,
    });

  test("the essay alone when every box is off; paragraphs and line breaks kept", () => {
    const html = doc(NONE);
    // GD-1: each body paragraph carries its own space after.
    expect(html).toContain(`${PARAGRAPH_OPEN}Para one line one.<br>Line two.</p>`);
    expect(html).toContain(`${PARAGRAPH_OPEN}Para two.</p>`);
    for (const absent of ["Argue it.", "Read both.", "Alpha text", "3 of 4", "See me.", "Solid overall.", "Clear claim.", "Proficient"]) {
      expect(html).not.toContain(absent);
    }
    expect(html).not.toContain("Question 2"); // one essay: no question heading
  });

  test("each box adds its part", () => {
    const html = doc(ALL);
    for (const present of ["Argue it.", "Read both.", "Source A", "Alpha text", "3 of 4", "Proficient", "Clear claim.", "Solid overall.", "See me."]) {
      expect(html).toContain(present);
    }
    const scoreOnly = doc({ ...NONE, ai_score: true });
    expect(scoreOnly).toContain("3 of 4");
    expect(scoreOnly).not.toContain("Clear claim.");
    expect(scoreOnly).not.toContain("See me.");
    expect(scoreOnly).not.toContain("<table"); // R-2: the table is its own box
    // The other score box alone prints nothing for an AI final (D-3).
    expect(doc({ ...NONE, teacher_score: true })).not.toContain("3 of 4");
  });

  test("FR D-10: AI feedback prints without the AI score, as a labelled list when the table is off (R-2)", () => {
    const html = doc({ ...NONE, ai_feedback: true });
    expect(html).not.toContain("3 of 4");
    expect(html).toContain("<p><b>AI feedback:</b></p>");
    expect(html).toContain("Solid overall.");
    expect(html).toContain("<li><b>Claim:</b> Clear claim.</li>");
    expect(html).not.toContain("<table");
  });

  test("FR R-2: the rubric table shows level always, points only beside a printed score, AI comments only with AI feedback", () => {
    const levelOnly = doc({ ...NONE, rubric_table: true });
    expect(levelOnly).toContain("<tr><th>Criterion</th><th>Level</th></tr><tr><td>Claim</td><td>Proficient</td></tr>");
    const withScore = doc({ ...NONE, rubric_table: true, ai_score: true, ai_feedback: true });
    expect(withScore).toContain(
      "<tr><th>Criterion</th><th>Level</th><th>Points</th><th>AI feedback</th></tr><tr><td>Claim</td><td>Proficient</td><td>3</td><td>Clear claim.</td></tr>",
    );
    expect(withScore).not.toContain("<li>"); // the comments are in the table, not listed twice
  });

  test("FR D-1: every score and feedback block names its source", () => {
    const html = doc(ALL, "ai", "Great unit.");
    expect(html).toContain("<b>AI score:</b> 3 of 4");
    expect(html).toContain("<th>AI feedback</th>");
    expect(html).toContain("<b>AI feedback:</b>");
    expect(html).toContain("<b>Teacher feedback:</b>");
    expect(html).not.toMatch(/<b>Feedback:|<th>Feedback<|<b>Score:/);
    const human = doc(ALL, "human");
    expect(human).toContain("<b>Teacher score:</b> 3 of 4");
    expect(human).not.toContain("AI score");
  });

  test("FR D-4: the overall teacher feedback prints once, before the questions", () => {
    const html = doc({ ...NONE, teacher_feedback: true }, "ai", "Great unit.");
    expect(html.split("Great unit.").length - 1).toBe(1);
    expect(html.indexOf("Great unit.")).toBeLessThan(html.indexOf("Para one"));
    expect(doc(NONE, "ai", "Great unit.")).not.toContain("Great unit.");
  });

  test("FR D-13: an answer key's score is a plain Score", () => {
    expect(scoreLabel("auto")).toBe("Score");
    expect(scoreLabel("human")).toBe("Teacher score");
    expect(scoreLabel("ai")).toBe("AI score");
  });

  test("a draft says so; two essays get question headings", () => {
    const html = buildDocHtml({
      studentName: "S",
      assessmentName: "T",
      draftAsOf: at,
      essays: [essayFor(NONE), { ...essayFor(NONE), number: 4, answer: null }],
      contents: NONE,
    });
    expect(html).toContain("Draft — not handed in as of 2026-10-05 14:30");
    expect(html).toContain("Question 2");
    expect(html).toContain("Question 4");
    expect(html).toContain("No response.");
  });

  test("FR D-5: a short answer is headed Answer, never Essay; plain, single-spaced, its math as typed", () => {
    const short = {
      number: 3,
      kind: "short_text" as const,
      stem: "Evaluate.",
      stimulus: null,
      sources: [],
      answer: "x < 4^2",
      // Rich text is essays only: a stray html never reaches the Doc.
      answer_html: "<p><strong>ignored</strong></p>",
      feedback: [],
    };
    const alone = buildDocHtml({ studentName: "S", assessmentName: "T", draftAsOf: null, essays: [short], contents: NONE, doubleSpace: true });
    expect(alone).toContain("<h3>Answer</h3>");
    expect(alone).not.toContain("<h3>Essay</h3>");
    // RT D-10 double spacing is essays only; the raw text is escaped, not KaTeX.
    expect(alone).toContain(`${PARAGRAPH_OPEN}x &lt; 4^2</p>`);
    expect(alone).not.toContain(DOUBLE_SPACING);
    expect(alone).not.toContain("ignored");
    expect(alone).not.toContain("katex");

    // Beside an essay: both get question headings, the essay keeps its own
    // heading and double spacing, a blank short answer says so.
    const both = buildDocHtml({
      studentName: "S",
      assessmentName: "T",
      draftAsOf: null,
      essays: [essayFor(NONE), { ...short, answer: null, answer_html: null }],
      contents: NONE,
      doubleSpace: true,
    });
    expect(both).toContain("Question 2");
    expect(both).toContain("Question 3");
    expect(both).toContain("<h3>Response</h3>");
    expect(both).toContain("<h3>Answer</h3>");
    expect(both).toContain(`<p style="margin:0 0 10pt 0;${DOUBLE_SPACING}">Para two.</p>`);
    expect(both).toContain("No response.");
  });
});

// ── Drive client ─────────────────────────────────────────────────────────────

describe("Drive client", () => {
  test("retries a rate limit, then succeeds", async () => {
    let calls = 0;
    const client = createDriveClient("tok", {
      sleep: async () => {},
      fetchImpl: (async () => {
        calls++;
        return calls === 1
          ? Response.json({ error: { errors: [{ reason: "userRateLimitExceeded" }] } }, { status: 403 })
          : Response.json({ id: "folder-1" });
      }) as unknown as typeof fetch,
    });
    expect(await client.createFolder("x", null)).toBe("folder-1");
    expect(calls).toBe(2);
  });

  test("the transfer PATCHes the student's permission to owner", async () => {
    let seen: { url: string; method?: string; body?: string } | null = null;
    const client = createDriveClient("tok", {
      fetchImpl: (async (url: string, init: RequestInit) => {
        seen = { url, method: init.method, body: String(init.body) };
        return Response.json({ id: "p1" });
      }) as unknown as typeof fetch,
    });
    await client.transferOwnership("f1", "p1");
    expect(seen!.method).toBe("PATCH");
    expect(seen!.url).toBe("https://www.googleapis.com/drive/v3/files/f1/permissions/p1?transferOwnership=true&fields=id");
    expect(JSON.parse(seen!.body!)).toEqual({ role: "owner" });
  });

  test("401 is DriveAuthError; other refusals carry the reason; a 404 folder is unusable", async () => {
    const respond = (res: Response) =>
      createDriveClient("tok", { sleep: async () => {}, fetchImpl: (async () => res.clone()) as unknown as typeof fetch });
    await expect(respond(new Response("", { status: 401 })).createFolder("x", null)).rejects.toBeInstanceOf(DriveAuthError);
    const err = await respond(Response.json({ error: { errors: [{ reason: "insufficientFilePermissions" }] } }, { status: 403 }))
      .shareWriter("f", "s@example.org")
      .catch((e) => e);
    expect(err).toBeInstanceOf(DriveError);
    expect((err as DriveError).code).toBe("insufficientFilePermissions");
    expect(await respond(new Response("{}", { status: 404 })).folderUsable("gone")).toBe(false);
    expect(await respond(Response.json({ id: "f", trashed: true })).folderUsable("f")).toBe(false);
  });
});

// ── release ──────────────────────────────────────────────────────────────────

const RUBRIC: Rubric = {
  style: "analytic",
  criteria: [
    {
      id: "claim",
      name: "Claim",
      levels: [
        { id: "c1", label: "Emerging", points: 1 },
        { id: "c2", label: "Proficient", points: 2 },
      ],
    },
  ],
};

class FakeDrive implements DriveClient {
  folders: Array<{ id: string; name: string; parent: string | null }> = [];
  docs: Array<{ id: string; name: string; parent: string; html: string }> = [];
  shares: Array<{ fileId: string; email: string }> = [];
  trashed = new Set<string>();
  failUploadAt: number | null = null;
  failWith: Error | null = null;
  private n = 0;
  async createFolder(name: string, parent: string | null) {
    const id = `folder-${++this.n}`;
    this.folders.push({ id, name, parent });
    return id;
  }
  async folderUsable(id: string) {
    return this.folders.some((f) => f.id === id) && !this.trashed.has(id);
  }
  async uploadDoc(name: string, parent: string, html: string) {
    if (this.failUploadAt !== null && this.docs.length + 1 >= this.failUploadAt) throw this.failWith!;
    const id = `doc-${++this.n}`;
    this.docs.push({ id, name, parent, html });
    return id;
  }
  async shareWriter(fileId: string, email: string) {
    this.shares.push({ fileId, email });
    return `perm-${fileId}`;
  }
  transfers: Array<{ fileId: string; permissionId: string }> = [];
  failTransferWith: Error | null = null;
  async transferOwnership(fileId: string, permissionId: string) {
    if (this.failTransferWith) throw this.failTransferWith;
    this.transfers.push({ fileId, permissionId });
  }
}

async function bindStudent(who: { ps_id: string; ssid: string }, name: string) {
  const [s] = await getDb()
    .insert(students)
    .values({ owner_sub: OWNER, ssid: who.ssid, roster_ps_id: who.ps_id, name })
    .returning();
  return s!;
}

/** Two roster-bound students who handed in one essay each (plus an MC). */
async function scene(opts: { essays?: number } = {}) {
  const db = getDb();
  const [a] = await db
    .insert(assessments)
    .values({ owner_sub: OWNER, owner_email: TEACHER_EMAIL, name: "Unit 3 essay" })
    .returning();
  const [set] = await db
    .insert(item_sets)
    .values({
      assessment_id: a!.id,
      stimulus_text: "Read the sources.",
      sources: [{ label: "Source A", text: "Alpha says so." }],
    })
    .returning();
  await db.insert(items).values({
    assessment_id: a!.id,
    position: 0,
    type: "multiple_choice_single",
    stem: "Pick one",
    choices: [{ id: "c1", text: "one" }],
    correct_choice_ids: ["c1"],
  });
  const essayItems = [];
  for (let i = 0; i < (opts.essays ?? 1); i++) {
    const [it] = await db
      .insert(items)
      .values({
        assessment_id: a!.id,
        position: 1 + i,
        type: "essay",
        stem: `Argue point ${i + 1}.`,
        item_set_id: set!.id,
        config: { rubric: RUBRIC },
      })
      .returning();
    essayItems.push(it!);
  }
  const ada = await bindStudent(STUDENT, "Ada Fixture");
  const ben = await bindStudent(OTHER_STUDENT, "Ben Sample");
  const made = [];
  for (const s of [ada, ben]) {
    const [at] = await db
      .insert(attempts)
      .values({ assessment_id: a!.id, student_id: s.id, status: "submitted", submitted_at: new Date() })
      .returning();
    const resp = [];
    for (const it of essayItems) {
      const [r] = await db
        .insert(responses)
        .values({ attempt_id: at!.id, item_id: it.id, response: { type: "essay", text: `${s.name} writes.` } })
        .returning();
      resp.push(r!);
    }
    made.push({ attempt: at!, responses: resp });
  }
  const results = await buildResults(a!.id);
  const section = results.rows[0]!.student.section!;
  return { assessment: a!, essayItems, ada: made[0]!, ben: made[1]!, section };
}

/**
 * FR D-5: a short answer at `position` (free in the scene), answered by each
 * student as given; `null` leaves that student without a response row.
 */
async function addShortAnswer(
  s: Awaited<ReturnType<typeof scene>>,
  position: number,
  answers: { ada: string | null; ben: string | null },
  config: Record<string, unknown> = {},
) {
  const db = getDb();
  const [item] = await db
    .insert(items)
    .values({
      assessment_id: s.assessment.id,
      position,
      type: "short_text",
      stem: `Short question at ${position}.`,
      correct_answer: "16",
      config,
    })
    .returning();
  const made: Record<"ada" | "ben", typeof responses.$inferSelect | null> = { ada: null, ben: null };
  for (const who of ["ada", "ben"] as const) {
    const text = answers[who];
    if (text === null) continue;
    const [r] = await db
      .insert(responses)
      .values({ attempt_id: s[who].attempt.id, item_id: item!.id, response: { type: "short_text", text } })
      .returning();
    made[who] = r!;
  }
  return { item: item!, ...made };
}

/** FR D-5: an AI short answer's holistic key (as test/ai-short-answer.test.ts). */
const SHORT_KEY: Rubric = {
  style: "holistic",
  criteria: [
    {
      id: "sa",
      name: "Answer",
      levels: [
        { id: "sa0", label: "No credit", points: 0 },
        { id: "sa1", label: "Partial credit", points: 1, descriptor: "Names the base." },
        { id: "sa2", label: "Full credit", points: 2, descriptor: "Names base and exponent." },
      ],
    },
  ],
};

const OPTS: ReleaseOptions = { contents: NONE, mode: "skip", includeDrafts: false };

describe("releaseToGoogleDocs", () => {
  test("a section send: one Doc each in secure-test / assessment / section, shared as writer", async () => {
    const s = await scene();
    const drive = new FakeDrive();
    const r = await releaseToGoogleDocs(getDb(), {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { section: s.section },
      options: OPTS,
      drive,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.outcomes.map((o) => o.status)).toEqual(["sent", "sent"]);
    expect(drive.folders.map((f) => f.name)).toEqual([PRODUCT_NAME, "Unit 3 essay", s.section]);
    expect(drive.folders[1]!.parent).toBe(drive.folders[0]!.id);
    expect(drive.docs.every((d) => d.parent === drive.folders[2]!.id)).toBe(true);
    expect(drive.shares.map((x) => x.email).sort()).toEqual([OTHER_STUDENT.email, STUDENT.email].sort());
    expect(drive.docs[0]!.name).toMatch(/^Ada Fixture – Unit 3 essay – \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(r.outcomes[0]!.url).toBe(`https://docs.google.com/document/d/${drive.docs[0]!.id}/edit`);
    expect((await getDb().select().from(google_doc_releases)).length).toBe(2);
  });

  // RT slice 2 (docs/rich-text-essay-design.md): a formatted essay goes into
  // the Doc formatted (its stored html re-cleaned), a plain one as before;
  // D-10 double spacing reaches both.
  test("a formatted essay keeps its formatting in the Doc; double spacing reaches every essay", async () => {
    const s = await scene();
    await getDb()
      .update(responses)
      .set({
        response: {
          type: "essay",
          text: "Ada bold.",
          html: '<p data-indent="first"><strong>Ada bold.</strong><script>alert(1)</script></p>',
        },
      })
      .where(eq(responses.id, s.ada.responses[0]!.id));
    const drive = new FakeDrive();
    const r = await releaseToGoogleDocs(getDb(), {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { section: s.section },
      options: { ...OPTS, doubleSpace: true },
      drive,
    });
    if (!r.ok) throw new Error(r.error);
    const ada = drive.docs.find((d) => d.name.startsWith("Ada"))!.html;
    const ben = drive.docs.find((d) => d.name.startsWith("Ben"))!.html;
    expect(ada).toContain('<p style="margin:0;text-indent:36pt;line-height:2.0"><b>Ada bold.</b></p>');
    expect(ada).not.toContain("script");
    expect(ben).toContain('<p style="margin:0 0 10pt 0;line-height:2.0">Ben Sample writes.</p>');

    // Off (the default): no line spacing, the formatting still there.
    const single = new FakeDrive();
    await releaseToGoogleDocs(getDb(), {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { section: s.section },
      options: { ...OPTS, mode: "new" },
      drive: single,
    });
    expect(single.docs.every((d) => !d.html.includes("line-height"))).toBe(true);
    expect(single.docs.find((d) => d.name.startsWith("Ada"))!.html).toContain("<b>Ada bold.</b>");
  });

  test("skip vs new on a re-send; folders are reused, and remade when trashed", async () => {
    const s = await scene();
    const drive = new FakeDrive();
    const send = (mode: "skip" | "new") =>
      releaseToGoogleDocs(getDb(), {
        assessment: s.assessment,
        senderSub: OWNER,
        scope: { section: s.section },
        options: { ...OPTS, mode },
        drive,
      });
    await send("skip");
    const again = await send("skip");
    if (!again.ok) throw new Error(again.error);
    expect(again.outcomes.map((o) => o.reason)).toEqual(["already_released", "already_released"]);
    expect(drive.docs.length).toBe(2);
    expect(drive.folders.length).toBe(3);

    const fresh = await send("new");
    if (!fresh.ok) throw new Error(fresh.error);
    expect(fresh.outcomes.map((o) => o.status)).toEqual(["sent", "sent"]);
    expect(drive.folders.length).toBe(3);

    drive.trashed.add(drive.folders[2]!.id);
    await send("new");
    expect(drive.folders.length).toBe(4);
    const [row] = await getDb()
      .select()
      .from(google_doc_folders)
      .where(eq(google_doc_folders.scope_key, `a:${s.assessment.id}:s:${s.section}`));
    expect(row!.drive_folder_id).toBe(drive.folders[3]!.id);
  });

  test("drafts are skipped unless asked for, and marked as drafts (D-12)", async () => {
    const s = await scene();
    await getDb().update(attempts).set({ status: "in_progress", submitted_at: null }).where(eq(attempts.id, s.ben.attempt.id));
    const drive = new FakeDrive();
    const run = (includeDrafts: boolean) =>
      releaseToGoogleDocs(getDb(), {
        assessment: s.assessment,
        senderSub: OWNER,
        scope: { section: s.section },
        options: { ...OPTS, mode: "new", includeDrafts },
        drive,
      });
    const without = await run(false);
    if (!without.ok) throw new Error(without.error);
    expect(without.outcomes.find((o) => o.attempt_id === s.ben.attempt.id)!.reason).toBe("not_handed_in");
    await run(true);
    expect(drive.docs.filter((d) => d.html.includes("Draft — not handed in")).length).toBe(1);
    const rows = await getDb().select().from(google_doc_releases).where(eq(google_doc_releases.attempt_id, s.ben.attempt.id));
    expect(rows[0]!.was_draft).toBe(true);
  });

  test("an open safeguarding alert holds the Doc back until acknowledged (D-6)", async () => {
    const s = await scene();
    const [alert] = await getDb()
      .insert(safeguarding_alerts)
      .values({
        response_id: s.ada.responses[0]!.id,
        attempt_id: s.ada.attempt.id,
        assessment_id: s.assessment.id,
        item_id: s.essayItems[0]!.id,
        kind: "wellbeing",
        category: "self_harm",
        detector: "mock",
      })
      .returning();
    const drive = new FakeDrive();
    const run = () =>
      releaseToGoogleDocs(getDb(), {
        assessment: s.assessment,
        senderSub: OWNER,
        scope: { attemptId: s.ada.attempt.id },
        options: OPTS,
        drive,
      });
    const held = await run();
    if (!held.ok) throw new Error(held.error);
    expect(held.outcomes[0]!.reason).toBe("safeguarding_alert");
    expect(drive.folders.length).toBe(0); // nothing touched Drive
    await getDb().update(safeguarding_alerts).set({ acknowledged_at: new Date() }).where(eq(safeguarding_alerts.id, alert!.id));
    const sent = await run();
    if (!sent.ok) throw new Error(sent.error);
    expect(sent.outcomes[0]!.status).toBe("sent");
  });

  test("one Doc holds every essay, sources once, approved scores only (D-10, D-13)", async () => {
    const s = await scene({ essays: 2 });
    const db = getDb();
    await db.insert(scores).values([
      {
        response_id: s.ada.responses[0]!.id,
        method: "ai",
        points: 2,
        max_points: 2,
        scorer: "mock",
        status: "final",
        rationale: { criterion_scores: [{ criterion_id: "claim", level_id: "c2", points: 2, rationale: "Strong claim." }], overall_rationale: "Well argued." },
      },
      { response_id: s.ada.responses[1]!.id, method: "ai", points: 1, max_points: 2, scorer: "mock", status: "proposed" },
    ]);
    const drive = new FakeDrive();
    await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ada.attempt.id },
      options: { ...OPTS, contents: ALL },
      drive,
    });
    expect(drive.docs.length).toBe(1);
    const html = drive.docs[0]!.html;
    expect(html).toContain("Question 2");
    expect(html).toContain("Question 3");
    expect(html.split("Alpha says so.").length - 1).toBe(1);
    expect(html).toContain("2 of 2");
    expect(html).toContain("Strong claim.");
    expect(html).not.toContain("1 of 2"); // the proposal is never released
  });

  test("FR slice 1: a score-change reason never reaches the Doc as teacher feedback", async () => {
    const s = await scene();
    const db = getDb();
    await db.insert(scores).values({
      response_id: s.ada.responses[0]!.id,
      method: "human",
      points: 1,
      max_points: 2,
      scorer: OWNER,
      status: "final",
      reviewed_by_sub: OWNER,
      rationale: { note: "Regraded after appeal." },
    });
    const drive = new FakeDrive();
    await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ada.attempt.id },
      options: { ...OPTS, contents: ALL },
      drive,
    });
    const html = drive.docs[0]!.html;
    expect(html).toContain("<b>Teacher score:</b> 1 of 2");
    expect(html).not.toContain("Regraded after appeal.");
    expect(html).not.toContain("Teacher feedback");
  });

  test("FR D-10 / D-3: after an override the AI's comments print as AI feedback, its score and levels never", async () => {
    const s = await scene();
    const db = getDb();
    await db.insert(scores).values([
      {
        response_id: s.ada.responses[0]!.id,
        method: "ai",
        points: 1,
        max_points: 2,
        scorer: "mock",
        status: "proposed",
        rationale: {
          criterion_scores: [{ criterion_id: "claim", level_id: "c1", points: 1, rationale: "Claim is vague." }],
          overall_rationale: "Needs a sharper claim.",
        },
      },
      {
        response_id: s.ada.responses[0]!.id,
        method: "human",
        points: 2,
        max_points: 2,
        scorer: OWNER,
        status: "final",
        reviewed_by_sub: OWNER,
        rationale: { criterion_scores: [{ criterion_id: "claim", level_id: "c2", points: 2 }] },
      },
    ]);
    const drive = new FakeDrive();
    await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ada.attempt.id },
      options: { ...OPTS, contents: ALL },
      drive,
    });
    const html = drive.docs[0]!.html;
    expect(html).toContain("<b>Teacher score:</b> 2 of 2");
    expect(html).not.toContain("AI score");
    expect(html).not.toContain("1 of 2");
    expect(html).toContain("Needs a sharper claim.");
    // Rubric matrix slice 4: the whole rubric, the TEACHER's level marked
    // (never the overridden AI's), the AI's comment beside it.
    expect(html).toContain(
      '<tr><td><b>Claim</b></td><td>(1 pt)</td><td style="background-color:#d9e7dd;border:3px solid #000000;font-weight:bold">✓ (2 pts)</td><td>Claim is vague.</td></tr>',
    );
    // "Emerging" is only a column of the rubric now, never a mark.
    expect(html.match(/✓/g)).toHaveLength(1);
  });

  test("FR D-10: a proposal left from before a pass-back is not sent once the student rewrites", async () => {
    const s = await scene();
    const db = getDb();
    const resp = s.ada.responses[0]!;
    // Explicit instants, so the order does not hang on the clock's resolution.
    const at = (ms: number) => new Date(resp.updated_at.getTime() + ms);
    await db.insert(scores).values({
      response_id: resp.id,
      method: "ai",
      points: 1,
      max_points: 2,
      scorer: "mock",
      status: "proposed",
      rationale: { overall_rationale: "About the first draft." },
      created_at: at(1_000),
    });
    // Pass back: finals superseded, the proposal left alone (passBackAttempt).
    await passBackAttempt(db, s.ada.attempt, OWNER);
    const send = async () => {
      const drive = new FakeDrive();
      await releaseToGoogleDocs(db, {
        assessment: s.assessment,
        senderSub: OWNER,
        scope: { attemptId: s.ada.attempt.id },
        options: { ...OPTS, mode: "new", includeDrafts: true, contents: ALL },
        drive,
      });
      return drive.docs[0]!.html;
    };
    // Not rewritten yet: the proposal is about this answer, so it still sends.
    expect(await send()).toContain("About the first draft.");
    // The student rewrites (the save route moves updated_at) and hands it in;
    // the teacher scores by hand without re-running AI.
    await db
      .update(responses)
      .set({ response: { type: "essay", text: "A rewritten essay." }, updated_at: at(60_000) })
      .where(eq(responses.id, resp.id));
    await db
      .update(attempts)
      .set({ status: "submitted", submitted_at: at(61_000) })
      .where(eq(attempts.id, s.ada.attempt.id));
    await db.insert(scores).values({
      response_id: resp.id,
      method: "human",
      points: 2,
      max_points: 2,
      scorer: OWNER,
      status: "final",
      reviewed_by_sub: OWNER,
      rationale: {},
      created_at: at(120_000),
    });
    const html = await send();
    expect(html).toContain("A rewritten essay.");
    expect(html).toContain("<b>Teacher score:</b> 2 of 2");
    expect(html).not.toContain("About the first draft.");
    expect(html).not.toContain("AI feedback");
  });

  test("FR R-1 / D-4: the teacher's own comments print under their labels, only with the box", async () => {
    const s = await scene();
    const db = getDb();
    await db.insert(response_feedback).values({ response_id: s.ada.responses[0]!.id, author_sub: OWNER, text: "Cite a source next time." });
    await db.insert(attempt_feedback).values({ attempt_id: s.ada.attempt.id, author_sub: OWNER, text: "Strong unit overall." });
    const drive = new FakeDrive();
    const send = (contents: ReleaseContents) =>
      releaseToGoogleDocs(db, {
        assessment: s.assessment,
        senderSub: OWNER,
        scope: { attemptId: s.ada.attempt.id },
        options: { ...OPTS, mode: "new", contents },
        drive,
      });
    await send({ ...NONE, teacher_feedback: true });
    const html = drive.docs[0]!.html;
    expect(html).toContain(`<p><b>Teacher feedback:</b></p>${PARAGRAPH_OPEN}Strong unit overall.</p>`);
    expect(html).toContain(`<p><b>Teacher feedback:</b></p>${PARAGRAPH_OPEN}Cite a source next time.</p>`);
    expect(html.indexOf("Strong unit overall.")).toBeLessThan(html.indexOf("Ada Fixture writes."));
    await send(NONE);
    expect(drive.docs[1]!.html).not.toContain("Teacher feedback");
    // Ben has no comments: nothing borrowed from Ada.
    const ben = await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ben.attempt.id },
      options: { ...OPTS, contents: ALL },
      drive,
    });
    if (!ben.ok) throw new Error(ben.error);
    expect(drive.docs[2]!.html).not.toContain("Teacher feedback");
    // The release row stores the new boxes (FR slice 3).
    const rows = await db.select().from(google_doc_releases).where(eq(google_doc_releases.attempt_id, s.ada.attempt.id));
    expect(rows[0]!.contents).toEqual({ ...NONE, teacher_feedback: true });
  });

  test("blank essays, no email, no essays on the assessment, a foreign attempt", async () => {
    const s = await scene();
    const db = getDb();
    await db.update(responses).set({ response: { type: "essay", text: "  " } }).where(eq(responses.id, s.ada.responses[0]!.id));
    await db.update(students).set({ roster_ps_id: null }).where(eq(students.name, "Ben Sample"));
    const drive = new FakeDrive();
    const ada = await releaseToGoogleDocs(db, {
      assessment: s.assessment, senderSub: OWNER, scope: { attemptId: s.ada.attempt.id }, options: OPTS, drive,
    });
    if (!ada.ok) throw new Error(ada.error);
    expect(ada.outcomes[0]!.reason).toBe("no_essay");
    const ben = await releaseToGoogleDocs(db, {
      assessment: s.assessment, senderSub: OWNER, scope: { attemptId: s.ben.attempt.id }, options: OPTS, drive,
    });
    if (!ben.ok) throw new Error(ben.error);
    expect(ben.outcomes[0]!.reason).toBe("no_email");
    const foreign = await releaseToGoogleDocs(db, {
      assessment: s.assessment, senderSub: OWNER, scope: { attemptId: "11111111-1111-4111-8111-111111111111" }, options: OPTS, drive,
    });
    expect(foreign).toEqual({ ok: false, error: "attempt_not_found" });
    await db.delete(items).where(eq(items.type, "essay"));
    const none = await releaseToGoogleDocs(db, {
      assessment: s.assessment, senderSub: OWNER, scope: { section: s.section }, options: OPTS, drive,
    });
    expect(none).toEqual({ ok: false, error: "no_essays" });
  });

  test("FR D-5: short answers sit beside the essays in question order, with the same score and feedback blocks", async () => {
    const s = await scene({ essays: 2 });
    const db = getDb();
    // Essays at 1 and 3 (Q2, Q4); an AI-scored short answer between them at
    // 2 (Q3) and an exact-match one after them at 4 (Q5).
    await db.update(items).set({ position: 3 }).where(eq(items.id, s.essayItems[1]!.id));
    const ai = await addShortAnswer(s, 2, { ada: "4 to the 2", ben: "16" }, { scoring_method: "ai", rubric: SHORT_KEY });
    const auto = await addShortAnswer(s, 4, { ada: "16", ben: "16" });
    await db.insert(scores).values([
      {
        response_id: ai.ada!.id,
        method: "ai",
        points: 1,
        max_points: 2,
        scorer: "mock",
        status: "final",
        rationale: {
          criterion_scores: [{ criterion_id: "sa", level_id: "sa1", points: 1, rationale: "Names the base only." }],
          overall_rationale: "Add the exponent.",
        },
      },
      { response_id: auto.ada!.id, method: "auto", points: 1, max_points: 1, scorer: "auto", status: "final" },
    ]);
    await db.insert(response_feedback).values({ response_id: ai.ada!.id, author_sub: OWNER, text: "Close — try again." });
    const drive = new FakeDrive();
    const r = await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ada.attempt.id },
      options: { ...OPTS, contents: ALL, doubleSpace: true },
      drive,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.outcomes[0]!.status).toBe("sent");
    const html = drive.docs[0]!.html;
    const at = (needle: string) => {
      const i = html.indexOf(needle);
      expect(i).toBeGreaterThan(-1);
      return i;
    };
    // Question order (GD D-10): Q2 essay, Q3 short, Q4 essay, Q5 short.
    expect(at("Question 2")).toBeLessThan(at("Question 3"));
    expect(at("Question 3")).toBeLessThan(at("Question 4"));
    expect(at("Question 4")).toBeLessThan(at("Question 5"));
    expect(at("Short question at 2.")).toBeGreaterThan(at("Question 3"));
    expect(at("Short question at 2.")).toBeLessThan(at("Question 4"));
    // The answer, plain and single-spaced even with double spacing on (RT D-10).
    expect(html).toContain(`${PARAGRAPH_OPEN}4 to the 2</p>`);
    expect(html.split("<h3>Answer</h3>").length - 1).toBe(2);
    // The AI's holistic score, its level and the teacher's comment (FR D-1,
    // R-3) — but never the AI's comments on a short answer, which can state
    // its key (PR #157 review, withhold_ai_feedback), though AI feedback and
    // the rubric table are both ticked.
    expect(html).toContain("<b>AI score:</b> 1 of 2");
    expect(html).not.toContain("Add the exponent.");
    expect(html).not.toContain("Names the base only.");
    expect(html).toContain("Partial credit");
    expect(html).toContain("Close — try again.");
    // The exact-match one prints a plain Score (D-13).
    expect(html).toContain("<b>Score:</b> 1 of 1");
    // Sources still print once, at the set's first included item.
    expect(html.split("Alpha says so.").length - 1).toBe(1);
  });

  test("FR D-5: a short answer alone gets a Doc; an answer of the other type is no answer", async () => {
    const s = await scene();
    const db = getDb();
    await addShortAnswer(s, 5, { ada: "16", ben: null });
    await db.update(responses).set({ response: { type: "essay", text: " " } }).where(eq(responses.id, s.ada.responses[0]!.id));
    // Ben's essay item holds a short answer (left from a type change): not an essay.
    await db
      .update(responses)
      .set({ response: { type: "short_text", text: "Wrong shape." } })
      .where(eq(responses.id, s.ben.responses[0]!.id));
    const drive = new FakeDrive();
    const r = await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { section: s.section },
      options: OPTS,
      drive,
    });
    if (!r.ok) throw new Error(r.error);
    const by = new Map(r.outcomes.map((o) => [o.name, o]));
    // Ada left the essay blank but answered the short answer: sent.
    expect(by.get("Ada Fixture")!.status).toBe("sent");
    const html = drive.docs[0]!.html;
    expect(html).toContain(`${PARAGRAPH_OPEN}16</p>`);
    expect(html).toContain("No response."); // the blank essay
    // Ben wrote nothing of either type.
    expect(by.get("Ben Sample")!.reason).toBe("no_essay");
    expect(drive.docs.length).toBe(1);
    expect(drive.docs.some((d) => d.html.includes("Wrong shape."))).toBe(false);

    // Only short answers on the assessment: still a Doc.
    await db
      .delete(items)
      .where(and(eq(items.assessment_id, s.assessment.id), eq(items.type, "essay")));
    const only = new FakeDrive();
    const r2 = await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ada.attempt.id },
      options: { ...OPTS, mode: "new" },
      drive: only,
    });
    if (!r2.ok) throw new Error(r2.error);
    expect(r2.outcomes[0]!.status).toBe("sent");
    expect(only.docs[0]!.html).toContain("<h3>Answer</h3>");
    expect(only.docs[0]!.html).not.toContain("Question"); // one question: no heading
    // Neither type: refused before any student is looked at.
    await db
      .delete(items)
      .where(and(eq(items.assessment_id, s.assessment.id), eq(items.type, "short_text")));
    const none = await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { section: s.section },
      options: OPTS,
      drive: only,
    });
    expect(none).toEqual({ ok: false, error: "no_essays" });
  });

  test("FR D-5 / GD D-6: an open alert on a short answer holds the whole Doc back", async () => {
    const s = await scene();
    const short = await addShortAnswer(s, 5, { ada: "16", ben: "16" });
    const [alert] = await getDb()
      .insert(safeguarding_alerts)
      .values({
        response_id: short.ada!.id,
        attempt_id: s.ada.attempt.id,
        assessment_id: s.assessment.id,
        item_id: short.item.id,
        kind: "wellbeing",
        category: "self_harm",
        detector: "mock",
      })
      .returning();
    const drive = new FakeDrive();
    const run = () =>
      releaseToGoogleDocs(getDb(), {
        assessment: s.assessment,
        senderSub: OWNER,
        scope: { attemptId: s.ada.attempt.id },
        options: OPTS,
        drive,
      });
    const held = await run();
    if (!held.ok) throw new Error(held.error);
    expect(held.outcomes[0]!.reason).toBe("safeguarding_alert");
    expect(drive.docs.length).toBe(0);
    expect(drive.folders.length).toBe(0);
    await getDb().update(safeguarding_alerts).set({ acknowledged_at: new Date() }).where(eq(safeguarding_alerts.id, alert!.id));
    const sent = await run();
    if (!sent.ok) throw new Error(sent.error);
    expect(sent.outcomes[0]!.status).toBe("sent");
  });

  test("ownership transfer: done after the share, recorded on the row (slice 5)", async () => {
    const s = await scene();
    const drive = new FakeDrive();
    const r = await releaseToGoogleDocs(getDb(), {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ada.attempt.id },
      options: { ...OPTS, transferOwnership: true },
      drive,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.outcomes[0]).toMatchObject({ status: "sent", ownership: "transferred" });
    expect(drive.transfers).toEqual([{ fileId: drive.docs[0]!.id, permissionId: `perm-${drive.docs[0]!.id}` }]);
    const [row] = await getDb().select().from(google_doc_releases);
    expect(row!.ownership_transferred_at).not.toBeNull();
  });

  test("a refused transfer still counts as sent, shared as editor (slice 5)", async () => {
    const s = await scene();
    const drive = new FakeDrive();
    drive.failTransferWith = new DriveError(403, "consentRequiredForOwnershipTransfer");
    const r = await releaseToGoogleDocs(getDb(), {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ada.attempt.id },
      options: { ...OPTS, transferOwnership: true },
      drive,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.outcomes[0]).toMatchObject({
      status: "sent",
      ownership: "not_transferred",
      ownership_error: "consentRequiredForOwnershipTransfer",
    });
    const [row] = await getDb().select().from(google_doc_releases);
    expect(row!.ownership_transferred_at).toBeNull();
  });

  test("no transfer unless asked", async () => {
    const s = await scene();
    const drive = new FakeDrive();
    const r = await releaseToGoogleDocs(getDb(), {
      assessment: s.assessment, senderSub: OWNER, scope: { attemptId: s.ada.attempt.id }, options: OPTS, drive,
    });
    if (!r.ok) throw new Error(r.error);
    expect(drive.transfers.length).toBe(0);
    expect(r.outcomes[0]!.ownership).toBeUndefined();
  });

  test("a lost token mid-send stops the rest; another refusal fails that student only", async () => {
    const s = await scene();
    const lost = new FakeDrive();
    lost.failUploadAt = 2;
    lost.failWith = new DriveAuthError();
    const r = await releaseToGoogleDocs(getDb(), {
      assessment: s.assessment, senderSub: OWNER, scope: { section: s.section }, options: OPTS, drive: lost,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.drive_auth_needed).toBe(true);
    expect(r.outcomes.filter((o) => o.reason === "drive_auth_expired").length).toBe(1);

    await getDb().execute(sql`truncate table google_doc_releases`);
    const refused = new FakeDrive();
    refused.failUploadAt = 1;
    refused.failWith = new DriveError(403, "storageQuotaExceeded");
    const f = await releaseToGoogleDocs(getDb(), {
      assessment: s.assessment, senderSub: OWNER, scope: { section: s.section }, options: OPTS, drive: refused,
    });
    if (!f.ok) throw new Error(f.error);
    expect(f.outcomes.every((o) => o.status === "failed" && o.reason === "storageQuotaExceeded")).toBe(true);
  });
});

// ── route ────────────────────────────────────────────────────────────────────

describe("whole test (U-25 slice 4)", () => {
  const WHOLE: ReleaseOptions = { ...OPTS, wholeTest: true };

  /** Two more questions on the scene: a two-option MC and a keyed table. */
  async function addChoiceAndTable(s: Awaited<ReturnType<typeof scene>>) {
    const db = getDb();
    const [mc] = await db
      .insert(items)
      .values({
        assessment_id: s.assessment.id,
        position: 5,
        type: "multiple_choice_single",
        stem: "Which is even?",
        choices: [{ id: "e1", text: "Three" }, { id: "e2", text: "Four" }],
        correct_choice_ids: ["e2"],
      })
      .returning();
    const [table] = await db
      .insert(items)
      .values({
        assessment_id: s.assessment.id,
        position: 6,
        type: "table",
        stem: "Fill the table.",
        config: {
          columns: [{ id: "c1", label: "Value" }],
          rows: [{ id: "r1", label: "Twice two" }],
          cell_keys: { r1: { c1: "ZZKEYZZ" } },
        },
      })
      .returning();
    const [adaMc] = await db
      .insert(responses)
      .values({ attempt_id: s.ada.attempt.id, item_id: mc!.id, response: { type: "multiple_choice_single", choice_id: "e1" } })
      .returning();
    const [adaTable] = await db
      .insert(responses)
      .values({ attempt_id: s.ada.attempt.id, item_id: table!.id, response: { type: "table", cells: { r1: { c1: "5" } } } })
      .returning();
    return { mc: mc!, table: table!, adaMc: adaMc!, adaTable: adaTable! };
  }

  test("every question in order, the choice marked, no key, approved scores only (D-11, D-12)", async () => {
    const s = await scene();
    const db = getDb();
    const q = await addChoiceAndTable(s);
    await db.insert(scores).values([
      { response_id: q.adaMc.id, method: "auto", points: 0, max_points: 1, scorer: "auto", status: "final" },
      {
        response_id: q.adaTable.id,
        method: "ai",
        points: 0,
        max_points: 1,
        scorer: "mock",
        status: "final",
        reviewed_by_sub: OWNER,
        rationale: { overall_rationale: "The answer should be ZZKEYZZ." },
      },
    ]);
    const drive = new FakeDrive();
    const r = await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ada.attempt.id },
      options: { ...WHOLE, contents: ALL },
      drive,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.outcomes[0]!.status).toBe("sent");
    const html = drive.docs[0]!.html;
    // Question 1 is the scene's unanswered MC; the essay, then the two added
    // (numbered by order, not by stored position).
    const order = ["<h2>Question 1</h2>", "Pick one", "<h2>Question 2</h2>", "Argue point 1.", "<h2>Question 3</h2>", "Which is even?", "<h2>Question 4</h2>", "Fill the table."];
    let at = -1;
    for (const part of order) {
      const i = html.indexOf(part);
      expect(i).toBeGreaterThan(at);
      at = i;
    }
    expect(html).toContain("<p><i>No answer.</i></p>");
    expect(html).toContain("☑ Three");
    expect(html).toContain("☐ Four");
    expect(html).toContain("<td>5</td>");
    expect(html).toContain("Score:</b> 0 of 1");
    // D-11: the table's key and the AI's comment restating it never go.
    expect(html).not.toContain("ZZKEYZZ");
    expect(html).not.toMatch(/[✓✗]/);
    const [row] = await db.select().from(google_doc_releases).where(eq(google_doc_releases.attempt_id, s.ada.attempt.id));
    expect(row!.contents.whole_test).toBe(true);
  });

  test("without the option the Doc stays essays and short answers", async () => {
    const s = await scene();
    await addChoiceAndTable(s);
    const drive = new FakeDrive();
    const r = await releaseToGoogleDocs(getDb(), {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ada.attempt.id },
      options: OPTS,
      drive,
    });
    if (!r.ok) throw new Error(r.error);
    expect(drive.docs[0]!.html).not.toContain("Which is even?");
    const [row] = await getDb().select().from(google_doc_releases);
    expect(row!.contents.whole_test).toBeUndefined();
  });

  test("a student with any answer gets a Doc; nothing answered is no_answers; no questions is no_items", async () => {
    const s = await scene();
    const db = getDb();
    await addChoiceAndTable(s);
    // Ada's essay blank, but she answered the MC and the table: sent.
    await db.update(responses).set({ response: { type: "essay", text: " " } }).where(eq(responses.id, s.ada.responses[0]!.id));
    // Ben wrote nothing anywhere.
    await db.update(responses).set({ response: { type: "essay", text: "" } }).where(eq(responses.id, s.ben.responses[0]!.id));
    const drive = new FakeDrive();
    const r = await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { section: s.section },
      options: WHOLE,
      drive,
    });
    if (!r.ok) throw new Error(r.error);
    const by = new Map(r.outcomes.map((o) => [o.name, o]));
    expect(by.get("Ada Fixture")!.status).toBe("sent");
    expect(by.get("Ben Sample")!.reason).toBe("no_answers");

    await db.delete(items).where(eq(items.assessment_id, s.assessment.id));
    const none = await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { section: s.section },
      options: WHOLE,
      drive,
    });
    expect(none).toEqual({ ok: false, error: "no_items" });
  });

  test("a passed-back student: skipped until handed in, or the latest answers as a draft (D-13, 1.6)", async () => {
    const s = await scene();
    const db = getDb();
    const q = await addChoiceAndTable(s);
    await passBackAttempt(db, s.ada.attempt, OWNER);
    await db
      .update(responses)
      .set({ response: { type: "multiple_choice_single", choice_id: "e2" }, updated_at: new Date() })
      .where(eq(responses.id, q.adaMc.id));
    const skipped = await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ada.attempt.id },
      options: WHOLE,
      drive: new FakeDrive(),
    });
    if (!skipped.ok) throw new Error(skipped.error);
    expect(skipped.outcomes[0]!.reason).toBe("not_handed_in");

    const drive = new FakeDrive();
    const draft = await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ada.attempt.id },
      options: { ...WHOLE, includeDrafts: true },
      drive,
    });
    if (!draft.ok) throw new Error(draft.error);
    const html = drive.docs[0]!.html;
    expect(html).toContain("Draft — not handed in");
    expect(html).toContain("☐ Three");
    expect(html).toContain("☑ Four");
  });
});

describe("whole test pictures (U-25 slice 4, images)", () => {
  let root = "";
  let savedRoot: string | undefined;
  beforeAll(async () => {
    savedRoot = process.env.STORAGE_LOCAL_ROOT;
    root = await mkdtemp(join(tmpdir(), "gd-whole-pictures-"));
    process.env.STORAGE_LOCAL_ROOT = root;
  });
  afterAll(async () => {
    if (savedRoot === undefined) delete process.env.STORAGE_LOCAL_ROOT;
    else process.env.STORAGE_LOCAL_ROOT = savedRoot;
    await rm(root, { recursive: true, force: true });
  });

  async function storedAsset(contentType: string, bytes: Uint8Array) {
    const id = crypto.randomUUID();
    await localFsProvider.put({ id, bytes, content_type: contentType } as Parameters<typeof localFsProvider.put>[0]);
    const [row] = await getDb()
      .insert(assets)
      .values({
        id,
        owner_sub: OWNER,
        content_type: contentType,
        size_bytes: bytes.length,
        sha256: id,
        storage_provider: "local-fs",
        storage_key: id,
      })
      .returning();
    return row!;
  }

  test("a hotspot picture, a picture in an option and a drawing are embedded; an svg stays text (1.1, 1.5)", async () => {
    const s = await scene();
    const db = getDb();
    const png = await storedAsset("image/png", new Uint8Array([1, 2, 3]));
    const gif = await storedAsset("image/gif", new Uint8Array([4, 5]));
    const svg = await storedAsset("image/svg+xml", new TextEncoder().encode("<svg/>"));
    const [hot] = await db
      .insert(items)
      .values({
        assessment_id: s.assessment.id,
        position: 5,
        type: "hotspot",
        stem: `Click the cell. ![a diagram](asset:${svg.id})`,
        config: { image_asset_id: png.id, regions: [{ id: "r1", x: 0, y: 0, w: 0.5, h: 0.5 }], correct_region_ids: ["r1"] },
      })
      .returning();
    const [mc] = await db
      .insert(items)
      .values({
        assessment_id: s.assessment.id,
        position: 6,
        type: "multiple_choice_single",
        stem: "Which shape?",
        choices: [{ id: "k1", text: `![a dot](asset:${gif.id})` }, { id: "k2", text: "None" }],
        correct_choice_ids: ["k1"],
      })
      .returning();
    const [draw] = await db
      .insert(items)
      .values({ assessment_id: s.assessment.id, position: 7, type: "drawing_upload", stem: "Draw it." })
      .returning();
    const storageKey = `responses/${s.ada.attempt.id}/${draw!.id}/${crypto.randomUUID()}`;
    await localFsProvider.put({ id: storageKey, bytes: new Uint8Array([9, 9, 9, 9]), content_type: "image/png" } as Parameters<typeof localFsProvider.put>[0]);
    const [upload] = await db
      .insert(response_uploads)
      .values({
        attempt_id: s.ada.attempt.id,
        item_id: draw!.id,
        storage_provider: "local-fs",
        storage_key: storageKey,
        content_type: "image/png",
        status: "complete",
      })
      .returning();
    await db.insert(responses).values([
      { attempt_id: s.ada.attempt.id, item_id: hot!.id, response: { type: "hotspot", region_ids: ["r1"] } },
      { attempt_id: s.ada.attempt.id, item_id: mc!.id, response: { type: "multiple_choice_single", choice_id: "k2" } },
      { attempt_id: s.ada.attempt.id, item_id: draw!.id, response: { type: "drawing_upload", upload_id: upload!.id } },
    ]);
    const drive = new FakeDrive();
    const r = await releaseToGoogleDocs(db, {
      assessment: s.assessment,
      senderSub: OWNER,
      scope: { attemptId: s.ada.attempt.id },
      options: { contents: NONE, mode: "skip", includeDrafts: false, wholeTest: true },
      drive,
    });
    if (!r.ok) throw new Error(r.error);
    const html = drive.docs[0]!.html;
    expect(html).toContain(`<img src="data:image/png;base64,${Buffer.from([1, 2, 3]).toString("base64")}" alt="Picture for question 3"`);
    expect(html).toContain(`☐ <img src="data:image/gif;base64,${Buffer.from([4, 5]).toString("base64")}" alt="a dot"`);
    expect(html).toContain("☑ None");
    expect(html).toContain(`<img src="data:image/png;base64,${Buffer.from([9, 9, 9, 9]).toString("base64")}" alt="Drawing for question 5"`);
    expect(html).toContain("<i>[Picture: a diagram]</i>");
    expect(html).toContain("You picked 1 area.");
  });
});

async function post(assessmentId: string, body: unknown, cookie?: string) {
  const { POST } = await import("../app/api/assessments/[id]/google-docs/route");
  const headers = new Headers({ "content-type": "application/json" });
  if (cookie) headers.set("cookie", `${DRIVE_TOKEN_COOKIE_NAME}=${encodeURIComponent(cookie)}`);
  const res = await POST(
    new Request(`http://localhost/api/assessments/${assessmentId}/google-docs`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: assessmentId }) },
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe("POST /api/assessments/[id]/google-docs", () => {
  const body = (over: Record<string, unknown> = {}) => ({
    contents: NONE,
    mode: "skip",
    include_drafts: false,
    ...over,
  });

  test("refusals: no Drive token, another teacher, act-as, a bad body", async () => {
    const s = await scene();
    expect((await post(s.assessment.id, body({ section: s.section }))).body.error).toBe("drive_auth_needed");
    const cookie = await mintDriveTokenCookie("ya29.t", OWNER, 600);
    expect((await post(s.assessment.id, body({ section: s.section, attempt_id: s.ada.attempt.id }), cookie)).status).toBe(400);
    principal = { sub: OTHER, role: "staff", email: "other@example.org" };
    expect((await post(s.assessment.id, body({ section: s.section }), cookie)).status).toBe(404);
    principal = { sub: OWNER, role: "staff", email: TEACHER_EMAIL, actor_sub: "admin" };
    expect((await post(s.assessment.id, body({ section: s.section }), cookie)).status).toBe(403);
  });

  test("FR slice 3: an older dialog's `score` still sends, as both score boxes; the choice is remembered (R-4)", async () => {
    const s = await scene();
    let n = 0;
    globalThis.fetch = (async () => Response.json({ id: `id-${++n}` })) as unknown as typeof fetch;
    const cookie = await mintDriveTokenCookie("ya29.t", OWNER, 600);
    const legacy = { prompt: true, sources: false, score: true, teacher_feedback: false, ai_feedback: true };
    const res = await post(s.assessment.id, body({ section: s.section, contents: legacy }), cookie);
    expect(res.status).toBe(200);
    const want = { ...NONE, prompt: true, teacher_score: true, ai_score: true, ai_feedback: true };
    const [release] = await getDb().select().from(google_doc_releases).limit(1);
    expect(release!.contents).toEqual(want); // no `score` key stored
    expect(await loadFeedbackReleasePrefs(getDb(), OWNER, s.assessment.id)).toEqual(want);
    // Another teacher, another assessment: nothing remembered.
    expect(await loadFeedbackReleasePrefs(getDb(), OTHER, s.assessment.id)).toBeNull();

    // The next send replaces the remembered boxes.
    const next = { ...NONE, rubric_table: true, teacher_feedback: true };
    expect((await post(s.assessment.id, body({ section: s.section, mode: "new", contents: next }), cookie)).status).toBe(200);
    expect(await loadFeedbackReleasePrefs(getDb(), OWNER, s.assessment.id)).toEqual(next);
    const prefRows = await getDb().select().from(feedback_release_prefs);
    expect(prefRows.length).toBe(1);

    // A refused body remembers nothing.
    const bad = await post(s.assessment.id, body({ section: s.section, contents: { ...next, ai_score: "yes" } }), cookie);
    expect(bad.status).toBe(400);
    expect(await loadFeedbackReleasePrefs(getDb(), OWNER, s.assessment.id)).toEqual(next);
  });

  test("an old release row reads its `score` as both score boxes", () => {
    const old = { prompt: true, sources: true, score: true, teacher_feedback: true, ai_feedback: false };
    expect(readReleaseContents(old)).toEqual({
      ...NONE,
      prompt: true,
      sources: true,
      teacher_score: true,
      ai_score: true,
      teacher_feedback: true,
    });
    expect(readReleaseContents({ ...old, score: false })).toMatchObject({ teacher_score: false, ai_score: false });
  });

  test("a token minted for another session is no token", async () => {
    const s = await scene();
    const cookie = await mintDriveTokenCookie("ya29.t", OTHER, 600);
    expect((await post(s.assessment.id, body({ section: s.section }), cookie)).status).toBe(401);
  });

  test("double_space reaches the uploaded Doc; absent means single (RT D-10)", async () => {
    const s = await scene();
    const uploads: string[] = [];
    let n = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/upload/")) uploads.push(String(init?.body ?? ""));
      return Response.json({ id: `id-${++n}` });
    }) as typeof fetch;
    const cookie = await mintDriveTokenCookie("ya29.t", OWNER, 600);
    const res = await post(s.assessment.id, body({ section: s.section, double_space: true }), cookie);
    expect(res.status).toBe(200);
    expect(uploads.length).toBe(2);
    expect(uploads.every((u) => u.includes("line-height:2.0"))).toBe(true);

    uploads.length = 0;
    const again = await post(s.assessment.id, body({ section: s.section, mode: "new" }), cookie);
    expect(again.status).toBe(200);
    expect(uploads.length).toBe(2);
    expect(uploads.some((u) => u.includes("line-height"))).toBe(false);
    expect((await post(s.assessment.id, body({ section: s.section, double_space: "yes" }), cookie)).status).toBe(400);
  });

  test("whole_test reaches the release; absent means essays only (U-25 slice 4)", async () => {
    const s = await scene();
    const uploads: string[] = [];
    let n = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/upload/")) uploads.push(String(init?.body ?? ""));
      return Response.json({ id: `id-${++n}` });
    }) as typeof fetch;
    const cookie = await mintDriveTokenCookie("ya29.t", OWNER, 600);
    const res = await post(s.assessment.id, body({ section: s.section, whole_test: true }), cookie);
    expect(res.status).toBe(200);
    expect(uploads.length).toBe(2);
    expect(uploads.every((u) => u.includes("Pick one"))).toBe(true);

    uploads.length = 0;
    const again = await post(s.assessment.id, body({ section: s.section, mode: "new" }), cookie);
    expect(again.status).toBe(200);
    expect(uploads.some((u) => u.includes("Pick one"))).toBe(false);
    expect((await post(s.assessment.id, body({ section: s.section, whole_test: 1 }), cookie)).status).toBe(400);
  });

  test("sends through real Drive calls (stubbed fetch)", async () => {
    const s = await scene();
    const seen: string[] = [];
    let n = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      seen.push(`${init?.method ?? "GET"} ${url.split("?")[0]}`);
      expect((init?.headers as Record<string, string>).authorization).toBe("Bearer ya29.t");
      return Response.json({ id: `id-${++n}` });
    }) as typeof fetch;
    const cookie = await mintDriveTokenCookie("ya29.t", OWNER, 600);
    const lines: Array<Record<string, unknown>> = [];
    const prior = setLogSink((line) => lines.push(JSON.parse(line)));
    const res = await post(s.assessment.id, body({ section: s.section }), cookie);
    setLogSink(prior);
    expect(res.status).toBe(200);
    // Row 444 (b): the send's wall time is on the log line, nothing about a student.
    const logged = lines.find((l) => l.event === "google_docs_released")!;
    expect(logged).toMatchObject({ sent: 2, skipped: 0, failed: 0 });
    expect(typeof logged.duration_ms).toBe("number");
    expect(JSON.stringify(logged)).not.toContain("Ada");
    expect((res.body.outcomes as Array<{ status: string }>).map((o) => o.status)).toEqual(["sent", "sent"]);
    expect(seen.filter((x) => x.startsWith("POST https://www.googleapis.com/upload/")).length).toBe(2);
    expect(seen.filter((x) => x.includes("/permissions")).length).toBe(2);
  });
});

describe("F58: a district assessment's Doc", () => {
  test("carries only the student's own option: another option's prompt and sources never reach it", async () => {
    const db = getDb();
    const [a] = await db
      .insert(assessments)
      .values({ owner_sub: OWNER, owner_email: TEACHER_EMAIL, name: "CBA", assigned_scope: "district" })
      .returning();
    const [s1, s2] = await db
      .insert(item_sets)
      .values([
        { assessment_id: a!.id, stimulus_text: "Prompt one.", sources: [{ label: "Source 1", text: "Option one source." }] },
        { assessment_id: a!.id, stimulus_text: "Prompt two.", sources: [{ label: "Source 2", text: "Option two source." }] },
      ])
      .returning();
    const [e1] = await db
      .insert(items)
      .values([
        { assessment_id: a!.id, item_set_id: s1!.id, position: 0, type: "essay", stem: "Essay one." },
        { assessment_id: a!.id, item_set_id: s2!.id, position: 1, type: "essay", stem: "Essay two." },
      ])
      .returning();
    await db.insert(competency_assignments).values({
      assessment_id: a!.id,
      student_ps_id: STUDENT.ps_id,
      item_set_id: s1!.id,
      proctor_email: "cba-proctor@psd401.net",
      assigned_by_sub: OWNER,
      assigned_by_email: TEACHER_EMAIL,
    });
    const ada = await bindStudent(STUDENT, "Ada Fixture");
    const [at] = await db
      .insert(attempts)
      .values({ assessment_id: a!.id, student_id: ada.id, status: "submitted", submitted_at: new Date() })
      .returning();
    await db.insert(responses).values({ attempt_id: at!.id, item_id: e1!.id, response: { type: "essay", text: "Ada writes." } });
    for (const wholeTest of [false, true]) {
      const drive = new FakeDrive();
      const r = await releaseToGoogleDocs(db, {
        assessment: a!,
        senderSub: OWNER,
        scope: { attemptId: at!.id },
        options: { ...OPTS, mode: "new", contents: ALL, wholeTest },
        drive,
      });
      if (!r.ok) throw new Error(r.error);
      expect(drive.docs.length).toBe(1);
      const html = drive.docs[0]!.html;
      expect(html).toContain("Essay one.");
      expect(html).toContain("Option one source.");
      expect(html).not.toContain("Essay two.");
      expect(html).not.toContain("Prompt two.");
      expect(html).not.toContain("Option two source.");
    }
  });
});
