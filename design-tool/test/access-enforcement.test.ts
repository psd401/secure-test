// Access slice 1 (docs/access-model-design.md, D-3): proves that OWNERSHIP,
// like the role gate before it, is decided in one place for every teacher
// route — by enumerating the routes from disk rather than sampling them.
//
// `test/auth-role-enforcement.test.ts` answers "is this principal the right
// KIND". Nothing answered "may this principal touch THIS row": the survey
// behind the design note found the check written inline in 36 route files, in
// two styles that disagreed about the status code. This file is the guard that
// keeps it in `lib/api/access.ts` from here on, and it is deliberately
// structural rather than behavioural: it reads the source of every route and
// asserts what the route imports and what it does not contain, so the failure
// mode it catches — a new route that quietly writes its own owner comparison —
// fails on the day that route lands instead of the day someone audits.
//
// The behavioural half lives in the per-feature suites (another teacher gets
// 404, the owner gets through) plus the unit tests at the bottom of this file.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { eq, sql } from "drizzle-orm";
import type { NextResponse } from "next/server";
import { closeDb, getDb } from "../db/client";
import {
  access_grants,
  assessments,
  assets,
  attempts,
  rubrics,
  students,
  test_sessions,
} from "../db/schema";
import {
  authorizeAssessment,
  authorizeAsset,
  authorizeAttempt,
  authorizeRubric,
  authorizeSitting,
  authorizeStudent,
  levelSatisfies,
} from "../lib/api/access";
import type { SessionPayload } from "../lib/auth/session";
import { resolveStudentForOwner } from "../lib/api/resolveStudent";
import { STUDENT, TEACHER_EMAIL, clearRoster, seedRoster, studentPrincipal } from "./helpers/roster";

const APP_ROOT = resolve(import.meta.dir, "../app");

/**
 * Where a route file can live. `app/api` is the bulk; `app/preview` is the one
 * teacher route outside it — and slice 1's sweep, which read `app/api` only,
 * consequently left that route's inline owner check and its 403 in place until
 * access slice 2. Sweeping both roots is what stops the next non-api route
 * repeating it. Paths are reported without the `api/` prefix, so the
 * classifications below read the same as the URL.
 */
const ROUTE_ROOTS = [
  { dir: join(APP_ROOT, "api"), prefix: "" },
  { dir: join(APP_ROOT, "preview"), prefix: "preview" },
];

/**
 * Student-plane routes. A student's access is the sitting's scope plus roster
 * membership and never consults ownership or grants, so these are exempt from
 * the whole file. The list mirrors STUDENT_ROUTES in the role-enforcement test
 * and is asserted against disk below; `attempts/[attemptId]/events` is here
 * even though its GET is the teacher's (it is the one split-role file), and it
 * DOES go through the helper for that method.
 */
const STUDENT_ROUTES = new Set([
  join("test-sessions", "redeem"),
  join("me", "sittings"),
  join("attempts"),
  join("attempts", "[attemptId]", "responses", "[itemId]"),
  join("attempts", "[attemptId]", "submit"),
  join("attempts", "[attemptId]", "events"),
  join("attempts", "[attemptId]", "peek", "pending"),
  join("attempts", "[attemptId]", "peek", "upload"),
  join("assessments", "[id]", "delivery"),
  join("attempts", "[attemptId]", "responses", "[itemId]", "upload-url"),
  join("attempts", "[attemptId]", "responses", "[itemId]", "upload"),
  join("client-errors"),
  // Renderer slice 3 (docs/server-delivered-renderer-design.md): the signed
  // renderer's files by manifest hash. Any student or staff session; no
  // owned row, no database — the files are public code.
  join("renderer", "[sha256]", "[file]"),
]);

/**
 * Teacher routes that address NO owned row, so there is nothing for
 * `authorize*` to decide. Each is here for a stated reason; the set is
 * asserted to match disk exactly, so a new route has to be classified rather
 * than silently inheriting an exemption.
 */
const NO_OWNED_ROW = new Map<string, string>([
  [join("auth", "start"), "login surface — no principal yet"],
  [join("auth", "callback"), "login surface — no principal yet"],
  [join("auth", "exchange"), "login surface — no principal yet"],
  [join("auth", "logout"), "login surface — no principal yet"],
  [join("health"), "ALB probe; reads nothing"],
  [join("[...unknown]"), "404 for any /api path no route serves; reads nothing (security scan F29/F39)"],
  // Row GD slice 2: Google Drive authorization for the caller's OWN Google
  // account. The token lands in the caller's cookie; no row is read or written.
  [join("google", "drive", "start"), "Drive authorization for the caller's own account"],
  [join("google", "drive", "callback"), "Drive authorization for the caller's own account"],
  [join("debug", "throw"), "row 67's knob; reads nothing, writes nothing"],
  [join("feedback"), "writes a feedback row of the caller's own"],
  // Editor redesign R-12: the caller's own new-authoring opt-in, keyed by sub.
  [join("me", "preferences"), "reads/writes the caller's own preference row"],
  // Editor redesign Phase 5 slice B (ADR 0019): the interactive preview's
  // frame document — the same bytes for every assessment; content arrives
  // from the editor page by postMessage, never through this route.
  // Its only gate is staff + the caller's R-12 flag (404 otherwise), pinned by
  // the GET tests in test/preview-shell.test.ts.
  [join("preview", "shell"), "fixed frame document: no item content, no owned row"],
  [
    join("assessments"),
    "LIST + CREATE: the WHERE clause is the scope, widened in access slice 2",
  ],
  [join("assets"), "LIST of the caller's own assets"],
  [join("rubrics"), "LIST + CREATE of the caller's own rubric library"],
  [join("students"), "LIST + CREATE of the caller's own overlay rows"],
  [join("uploads", "image"), "CREATE: dedup + insert under the caller's sub"],
  [
    join("test-sessions"),
    "LIST of the caller's sittings; the POST authorizes its assessment",
  ],
  [
    join("assessments", "import"),
    "CREATE: a bundle becomes a NEW assessment owned by the caller",
  ],
  // Editor redesign Phase 7 slice C (R-9): the import's preview — reads the
  // caller's own assessment names and source links, writes nothing.
  [
    join("assessments", "import", "preview"),
    "PREVIEW of an import: creates nothing; reads only the caller's own rows",
  ],
  [join("shares"), "offers addressed to the caller's own email"],
  [
    join("shares", "[shareId]", "accept"),
    "authorized by the RECIPIENT's email, not by ownership of the source",
  ],
  [join("roster", "sections"), "roster read, keyed on the caller's email"],
  [join("roster", "students"), "roster read, keyed on the caller's email"],
  // BG slice 2: the standards catalog is shipped reference data, the same for
  // every teacher — nothing owned to authorize.
  [join("standards"), "catalog search: shipped reference data, no owned row"],
  [join("standards", "lookup"), "catalog lookup: shipped reference data, no owned row"],
  [
    join("accommodations", "import"),
    "TIDE import into the caller's own overlay rows",
  ],
  // Access slice 2 (D-1 / D-6): the admin grant surface. It addresses a SCOPE
  // (a teacher's email, a school id) rather than an owned row, and its own gate
  // is `isAdmin` — which refuses with 404, not 403, for the same
  // no-existence-leak reason as the helper.
  [
    join("grants"),
    "admin surface: scope-addressed, gated by isAdmin with a 404 refusal",
  ],
  // Access slice 5 (D-8): act-as. Addresses a PRINCIPAL (a staff email), not
  // an owned row — there is nothing for authorize* to decide — and carries the
  // same isAdmin-with-a-404 gate as the grants surface. Stop is gated on the
  // session's own actor_* instead, because by then the principal IS the target
  // teacher and isAdmin is deliberately false for them.
  [
    join("admin", "impersonate"),
    "admin surface: principal-addressed, gated by isAdmin with a 404 refusal",
  ],
  // Safeguarding alerts slice 2 (D-7): the district-wide alert list. It
  // addresses no one row — every alert, for the system admin — and carries the
  // same isAdmin-with-a-404 gate as the rest of the admin surface.
  [
    join("admin", "safeguarding-alerts"),
    "admin surface: district-wide list, gated by isAdmin with a 404 refusal",
  ],
  // CBA slice 6 (docs/competency-assessment-design.md, 6.2): counselor
  // grants address a SCHOOL, not an owned row, and carry the
  // isCompetencyAdmin-with-a-404 gate.
  [
    join("competency", "counselors"),
    "Assessment-staff surface: school-scoped grants, gated by isCompetencyAdmin with a 404",
  ],
  [
    join("competency", "counselors", "[grantId]"),
    "Assessment-staff surface: revokes a school-scoped view grant, gated by isCompetencyAdmin with a 404",
  ],
  [
    join("admin", "impersonate", "stop"),
    "gated on the session's own actor_* with a 404 refusal; addresses no row",
  ],
]);

/**
 * Routes that authorize through a shared loader rather than importing
 * `authorize*` themselves. The loader is named, and the test proves the loader
 * itself goes through `lib/api/access` — so the chain is checked end to end
 * instead of being taken on trust.
 */
const VIA_HELPER = new Map<string, { symbol: string; module: string }>([
  // Competency assignments (docs/competency-assessment-design.md, slice 2):
  // Assessment staff on a district assessment they can edit — the list,
  // then authorizeAssessment(edit), then the scope, all 404.
  [
    join("assessments", "[id]", "competency", "assignments"),
    { symbol: "authorizeCompetency", module: "lib/competency/assignments.ts" },
  ],
  [
    join("assessments", "[id]", "competency", "assignments", "[assignmentId]"),
    { symbol: "authorizeCompetency", module: "lib/competency/assignments.ts" },
  ],
  [
    join("assessments", "[id]", "competency", "students"),
    { symbol: "authorizeCompetency", module: "lib/competency/assignments.ts" },
  ],
  [
    join("assessments", "[id]", "item-sets", "[setId]"),
    { symbol: "loadItemSetForSession", module: "lib/api/itemSets.ts" },
  ],
  [
    join("assessments", "[id]", "item-sets", "[setId]", "items"),
    { symbol: "loadItemSetForSession", module: "lib/api/itemSets.ts" },
  ],
  [
    join("assessments", "[id]", "item-sets", "[setId]", "items", "[itemId]"),
    { symbol: "loadItemSetForSession", module: "lib/api/itemSets.ts" },
  ],
  [
    join("assessments", "[id]", "item-sets", "[setId]", "split"),
    { symbol: "loadItemSetForSession", module: "lib/api/itemSets.ts" },
  ],
  [
    join("responses", "[responseId]", "score"),
    { symbol: "loadResponseChain", module: "lib/api/reviewActions.ts" },
  ],
  [
    join("responses", "[responseId]", "change-score"),
    { symbol: "loadResponseChain", module: "lib/api/reviewActions.ts" },
  ],
  [
    join("responses", "[responseId]", "rescore-ai"),
    { symbol: "loadResponseChain", module: "lib/api/reviewActions.ts" },
  ],
  // Teacher feedback (docs/feedback-release-design.md, D-12): the score
  // routes' door, at the same edit level.
  [
    join("responses", "[responseId]", "feedback"),
    { symbol: "loadResponseChain", module: "lib/api/reviewActions.ts" },
  ],
  [
    join("scores", "[scoreId]", "approve"),
    { symbol: "loadResponseChain", module: "lib/api/reviewActions.ts" },
  ],
  // Gradebook push (docs/gradebook-push-design.md, "Authorization, in one
  // place"): `edit` on the assessment through authorizeAssessment, THEN the
  // sender must currently teach the section — both 404.
  [
    join("assessments", "[id]", "gradebook-send"),
    { symbol: "authorizeSend", module: "lib/gradebook/authorizeSend.ts" },
  ],
  [
    join("assessments", "[id]", "gradebook-categories"),
    { symbol: "authorizeSend", module: "lib/gradebook/authorizeSend.ts" },
  ],
]);

/**
 * Route files that may still mention `owner_sub` — every one a LIST scope or a
 * write of the column, never a per-row refusal. Anywhere else the literal is
 * the signature of the inline check this slice removed.
 */
const OWNER_SUB_ALLOWED = new Map<string, string>([
  [join("assessments"), "list WHERE + insert value"],
  [join("assets"), "list WHERE"],
  [join("rubrics"), "list WHERE + insert value"],
  [
    join("rubrics", "[id]"),
    "detach subquery scoped to the caller's own items on DELETE",
  ],
  [join("students"), "list WHERE + ssid dedup + insert value"],
  [join("test-sessions"), "list WHERE + insert value"],
  [join("uploads", "image"), "sha256 dedup WHERE + insert value"],
  [
    join("assessments", "[id]", "review-queue"),
    "overlay-student lookup scoped to the assessment's owner (not the queue's own gate); G-1 moved the asset lookup to lib/assets",
  ],
  // Class insights slice 4 (D-5): the chat thread's own column — the teacher
  // whose thread it is — read and written under the caller's sub after
  // authorizeAssessment has decided access. Not an assessment ownership check.
  // U-17 slice 2 (F-1): after authorizeAssessment(edit), lists the
  // ASSESSMENT OWNER's overlay rows plus the caller's own — read scopes, not
  // an ownership refusal.
  [
    join("assessments", "[id]", "exception-students"),
    "overlay lists scoped to the assessment's owner and the caller after authorizeAssessment",
  ],
  [
    join("assessments", "[id]", "class-insights", "chat"),
    "the thread's own teacher column, scoped to the caller after authorizeAssessment",
  ],
]);

function findRouteFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findRouteFiles(full));
    else if (entry.name === "route.ts") out.push(full);
  }
  return out;
}

const allRoutes = ROUTE_ROOTS.flatMap(({ dir, prefix }) =>
  findRouteFiles(dir).map((file) => ({
    file,
    path: join(prefix, file.slice(dir.length + 1).replace(/\/route\.ts$/, "")),
    source: readFileSync(file, "utf8"),
  })),
).sort((a, b) => a.path.localeCompare(b.path));

const staffRoutes = allRoutes.filter((r) => !STUDENT_ROUTES.has(r.path));

const IMPORTS_ACCESS = /from\s+"@\/lib\/api\/access"/;

describe("ownership enforcement across every teacher route", () => {
  test("the sweep found the routes", () => {
    expect(allRoutes.length).toBeGreaterThanOrEqual(60);
    expect(staffRoutes.length).toBeGreaterThanOrEqual(45);
  });

  test("every classified student route exists on disk", () => {
    const onDisk = new Set(allRoutes.map((r) => r.path));
    const missing = [...STUDENT_ROUTES].filter((p) => !onDisk.has(p));
    expect(missing).toEqual([]);
  });

  // Practice sittings (docs/practice-sitting-design.md, D-3): the twelve
  // student-plane routes admit a practice principal through ONE gate helper.
  // A student route that kept the bare `requireStudent()` would silently
  // refuse practice; one that reached for `requireSession()` would admit any
  // role. Both fail here on the day they land.
  test("every student route gates through requireStudentOrPractice", () => {
    const wrong: string[] = [];
    for (const r of allRoutes.filter((x) => STUDENT_ROUTES.has(x.path))) {
      if (!r.source.includes("requireStudentOrPractice(")) wrong.push(`/${r.path} lacks it`);
      // Security scan F32: only the drawing-upload PUT (which shipped clients
      // send without X-SecureTest-Version) may skip the client version check.
      if (
        r.source.includes("versionHeaderOptional") &&
        !r.path.endsWith(join("responses", "[itemId]", "upload"))
      ) {
        wrong.push(`/${r.path} skips the client version check`);
      }
      if (/requireStudent\(\)/.test(r.source)) wrong.push(`/${r.path} still calls requireStudent()`);
    }
    expect(wrong).toEqual([]);
  });

  test("every classification names a route that exists", () => {
    // A typo in any of the three sets would silently exempt a route from the
    // assertions below, which is the one way this test can pass for the wrong
    // reason.
    const onDisk = new Set(allRoutes.map((r) => r.path));
    const stale = [
      ...NO_OWNED_ROW.keys(),
      ...VIA_HELPER.keys(),
      ...OWNER_SUB_ALLOWED.keys(),
    ].filter((p) => !onDisk.has(p));
    expect(stale).toEqual([]);
  });

  test("every teacher route that addresses an owned row goes through the helper", () => {
    const wrong: string[] = [];
    for (const { path, source } of staffRoutes) {
      if (NO_OWNED_ROW.has(path)) continue;
      const via = VIA_HELPER.get(path);
      if (via) {
        if (!source.includes(via.symbol)) {
          wrong.push(`/${path} should authorize through ${via.symbol}`);
        }
        continue;
      }
      if (!IMPORTS_ACCESS.test(source)) {
        wrong.push(
          `/${path} imports nothing from @/lib/api/access — add the authorize* call, ` +
            "or classify it in NO_OWNED_ROW / VIA_HELPER with a reason",
        );
      }
    }
    expect(wrong).toEqual([]);
  });

  test("the shared loaders behind VIA_HELPER go through the helper themselves", () => {
    const wrong: string[] = [];
    for (const { symbol, module } of VIA_HELPER.values()) {
      const source = readFileSync(resolve(import.meta.dir, "..", module), "utf8");
      if (!IMPORTS_ACCESS.test(source)) wrong.push(`${module} (${symbol})`);
      if (!source.includes(`export async function ${symbol}`)) {
        wrong.push(`${module} no longer exports ${symbol}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  test("no teacher route contains an inline owner_sub comparison", () => {
    const wrong: string[] = [];
    for (const { path, source } of staffRoutes) {
      if (!source.includes("owner_sub")) continue;
      if (OWNER_SUB_ALLOWED.has(path)) continue;
      wrong.push(
        `/${path} mentions owner_sub — ownership belongs in lib/api/access.ts; ` +
          "if this is a list scope or an insert value, classify it in OWNER_SUB_ALLOWED",
      );
    }
    expect(wrong).toEqual([]);
  });

  test("an allowlisted owner_sub mention is a scope or a write, never a comparison", () => {
    // The shape the inline checks all had: `row.owner_sub !== session.sub` (or
    // the reverse). A list WHERE and an insert value never look like that, so
    // the allowlist cannot be used to smuggle a refusal back in.
    const comparison = /owner_sub\s*(?:!==|===|==|!=)|(?:!==|===|==|!=)\s*\w+\.owner_sub/;
    const wrong: string[] = [];
    for (const { path, source } of staffRoutes) {
      if (!OWNER_SUB_ALLOWED.has(path)) continue;
      if (comparison.test(source)) wrong.push(`/${path}`);
    }
    expect(wrong).toEqual([]);
  });

  test("no teacher route builds its own 403 for a row it cannot reach", () => {
    // D-3: an ACCESS refusal is 404 everywhere, and `forbidden` is the ROLE
    // gate's word alone (requireStaff owns it). The 403s that remain are
    // not about access to a row, so they are named here rather than hidden by
    // a looser pattern.
    const nonAccess403 = new Map<string, string>([
      [join("auth", "exchange"), "the email's domain is not a district domain"],
      [join("auth", "logout"), "the request did not come from one of the app's own pages (scan F69)"],
      [join("ai", "generate-item"), "llm_authoring_disabled on the assessment"],
      [join("ai", "generate-items"), "llm_authoring_disabled on the assessment (BG slice 3)"],
      [join("ai", "suggest-standards"), "llm_authoring_disabled on the assessment (BG slice 5)"],
      [join("google", "drive", "start"), "an act-as session may not grant Drive (GD slice 2)"],
      [join("google", "drive", "callback"), "an act-as session may not grant Drive (GD slice 2)"],
      [join("assessments", "[id]", "google-docs"), "an act-as session may not send to Drive (GD slice 3)"],
      [join("me", "preferences"), "an act-as session may not change the teacher's editor opt-in (R-12)"],
      [join("assessments", "[id]", "grants", "accept"), "an act-as session may not accept co-teaching for the teacher"],
    ]);
    const wrong: string[] = [];
    for (const { path, source } of staffRoutes) {
      if (/error:\s*"forbidden"/.test(source)) wrong.push(`/${path} (forbidden body)`);
      if (/status:\s*403\s*\}/.test(source) && !nonAccess403.has(path)) {
        wrong.push(`/${path} (status 403)`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

// ── The helper itself ────────────────────────────────────────────────────────
//
// One session per role, and rows inserted directly: the point is the decision
// `authorize*` makes, not the routes above it.

const OWNER: SessionPayload = {
  sub: "access-owner",
  role: "staff",
  email: "owner@psd401.net",
} as SessionPayload;
const OTHER: SessionPayload = {
  sub: "access-other",
  role: "staff",
  email: "other@psd401.net",
} as SessionPayload;

const MALFORMED = "not-a-uuid";

async function status(response: NextResponse): Promise<number> {
  return response.status;
}

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(
      `access-enforcement tests require the test DB DATABASE_URL; got: ${url}`,
    );
  }
};

beforeAll(() => {
  expectTestDb();
});

afterEach(async () => {
  const db = getDb();
  await db.execute(sql`truncate table assessments restart identity cascade`);
  await db.execute(sql`truncate table students restart identity cascade`);
  await db.execute(sql`truncate table rubrics restart identity cascade`);
  await db.execute(sql`truncate table assets restart identity cascade`);
});

afterAll(async () => {
  await closeDb();
});

describe("authorize* resolves the owner and refuses everyone else with 404", () => {
  const db = getDb();

  test("an assessment: owner → own/owner, another teacher → 404", async () => {
    const [row] = await db
      .insert(assessments)
      .values({ owner_sub: OWNER.sub, name: "Access helper fixture" })
      .returning();
    const id = row!.id;

    const mine = await authorizeAssessment(db, OWNER, id, "own", "read");
    expect(mine.ok).toBe(true);
    if (mine.ok) {
      expect(mine.level).toBe("own");
      expect(mine.via).toBe("owner");
      expect(mine.assessment.id).toBe(id);
    }

    // Every level the ladder has, since `own` satisfies all of them.
    for (const need of ["view", "run", "score", "edit", "own"] as const) {
      const at = await authorizeAssessment(db, OWNER, id, need, "read");
      expect(at.ok).toBe(true);
    }

    const theirs = await authorizeAssessment(db, OTHER, id, "view", "read");
    expect(theirs.ok).toBe(false);
    if (!theirs.ok) {
      expect(await status(theirs.response)).toBe(404);
      expect(await theirs.response.json()).toEqual({
        ok: false,
        error: "not_found",
      });
    }

    await db.delete(assessments).where(eq(assessments.id, id));
  });

  test("an unknown id is the same 404 as another teacher's row", async () => {
    const unknown = "11111111-1111-4111-8111-111111111111";
    const missing = await authorizeAssessment(db, OWNER, unknown, "view", "read");
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(await status(missing.response)).toBe(404);
      expect(await missing.response.json()).toEqual({
        ok: false,
        error: "not_found",
      });
    }
  });

  test("a malformed id is 400 invalid_id on every entry point", async () => {
    const calls = [
      authorizeAssessment(db, OWNER, MALFORMED, "view", "read"),
      authorizeSitting(db, OWNER, MALFORMED, "view", "read"),
      authorizeAttempt(db, OWNER, MALFORMED, "view", "read"),
      authorizeStudent(db, OWNER, MALFORMED, "view", "read"),
      authorizeRubric(db, OWNER, MALFORMED, "view", "read"),
      authorizeAsset(db, OWNER, MALFORMED, "view", "read"),
    ];
    for (const result of await Promise.all(calls)) {
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(await status(result.response)).toBe(400);
        expect(await result.response.json()).toEqual({
          ok: false,
          error: "invalid_id",
        });
      }
    }
  });

  test("a sitting resolves through its assessment", async () => {
    const [assessment] = await db
      .insert(assessments)
      .values({ owner_sub: OWNER.sub, name: "Access sitting fixture" })
      .returning();
    const [sitting] = await db
      .insert(test_sessions)
      .values({
        assessment_id: assessment!.id,
        owner_sub: OWNER.sub,
        code: `AX${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        expires_at: new Date(Date.now() + 3_600_000),
      })
      .returning();

    const mine = await authorizeSitting(db, OWNER, sitting!.id, "run", "read");
    expect(mine.ok).toBe(true);
    if (mine.ok) {
      expect(mine.sitting.id).toBe(sitting!.id);
      expect(mine.assessment.id).toBe(assessment!.id);
      expect(mine.level).toBe("own");
    }

    const theirs = await authorizeSitting(db, OTHER, sitting!.id, "view", "read");
    expect(theirs.ok).toBe(false);
    if (!theirs.ok) expect(await status(theirs.response)).toBe(404);

    await db.delete(assessments).where(eq(assessments.id, assessment!.id));
  });

  test("an attempt resolves through its assessment", async () => {
    const [assessment] = await db
      .insert(assessments)
      .values({ owner_sub: OWNER.sub, name: "Access attempt fixture" })
      .returning();
    const [student] = await db
      .insert(students)
      .values({ owner_sub: OWNER.sub, ssid: `AX${Date.now()}`, name: "" })
      .returning();
    const [attempt] = await db
      .insert(attempts)
      .values({ assessment_id: assessment!.id, student_id: student!.id })
      .returning();

    const mine = await authorizeAttempt(db, OWNER, attempt!.id, "edit", "read");
    expect(mine.ok).toBe(true);
    if (mine.ok) {
      expect(mine.attempt.id).toBe(attempt!.id);
      expect(mine.assessment.id).toBe(assessment!.id);
    }

    const theirs = await authorizeAttempt(db, OTHER, attempt!.id, "view", "read");
    expect(theirs.ok).toBe(false);
    if (!theirs.ok) expect(await status(theirs.response)).toBe(404);

    await db.delete(assessments).where(eq(assessments.id, assessment!.id));
    await db.delete(students).where(eq(students.id, student!.id));
  });

  test("the overlay student, a rubric and an asset resolve on their own owner_sub", async () => {
    const [student] = await db
      .insert(students)
      .values({ owner_sub: OWNER.sub, ssid: `AY${Date.now()}`, name: "" })
      .returning();
    const [rubric] = await db
      .insert(rubrics)
      .values({
        owner_sub: OWNER.sub,
        title: "Access fixture rubric",
        rubric: { style: "holistic", criteria: [] },
      })
      .returning();
    const [asset] = await db
      .insert(assets)
      .values({
        owner_sub: OWNER.sub,
        content_type: "image/png",
        size_bytes: 1,
        sha256: `ax${Date.now()}`,
        storage_provider: "local",
        storage_key: `access/${Date.now()}`,
      })
      .returning();

    expect((await authorizeStudent(db, OWNER, student!.id, "own", "read")).ok).toBe(true);
    expect((await authorizeRubric(db, OWNER, rubric!.id, "own", "read")).ok).toBe(true);
    expect((await authorizeAsset(db, OWNER, asset!.id, "own", "read")).ok).toBe(true);

    for (const denied of [
      await authorizeStudent(db, OTHER, student!.id, "view", "read"),
      await authorizeRubric(db, OTHER, rubric!.id, "view", "read"),
      await authorizeAsset(db, OTHER, asset!.id, "view", "read"),
    ]) {
      expect(denied.ok).toBe(false);
      if (!denied.ok) expect(await status(denied.response)).toBe(404);
    }

    await db.delete(students).where(eq(students.id, student!.id));
    await db.delete(rubrics).where(eq(rubrics.id, rubric!.id));
    await db.delete(assets).where(eq(assets.id, asset!.id));
  });

  test("the ladder orders view < run < score < edit < own", () => {
    expect(levelSatisfies("own", "view")).toBe(true);
    expect(levelSatisfies("edit", "score")).toBe(true);
    expect(levelSatisfies("score", "run")).toBe(true);
    expect(levelSatisfies("edit", "run")).toBe(true);
    expect(levelSatisfies("run", "view")).toBe(true);
    expect(levelSatisfies("view", "view")).toBe(true);
    expect(levelSatisfies("view", "run")).toBe(false);
    expect(levelSatisfies("run", "score")).toBe(false);
    expect(levelSatisfies("score", "edit")).toBe(false);
    expect(levelSatisfies("run", "edit")).toBe(false);
    expect(levelSatisfies("edit", "own")).toBe(false);
  });
});

// ── Practice sittings (docs/practice-sitting-design.md, security notes) ─────
//
// The practice resolver in the three shapes the note names, plus the one that
// must succeed. `resolveStudentForOwner` is the seam every student-plane
// route resolves through (join, redeem, and — without a sitting — the
// per-attempt routes and delivery), so these are the access decisions.

describe("the practice principal reaches only its own practice sitting", () => {
  const db = getDb();
  const PRACTICE_OWNER = "practice-access-owner";
  const TEACHER_A = { sub: "practice-access-a", role: "staff", email: TEACHER_EMAIL } as SessionPayload;
  const TEACHER_B = { sub: "practice-access-b", role: "staff", email: "b@psd401.net" } as SessionPayload;

  async function seedSittings() {
    await seedRoster();
    const [assessment] = await db
      .insert(assessments)
      .values({ owner_sub: PRACTICE_OWNER, owner_email: TEACHER_EMAIL, name: "Practice access", status: "published" })
      .returning();
    // A practises as a co-teacher: the grant is what let them open the sitting.
    await db.insert(access_grants).values({
      grantee_email: TEACHER_A.email!,
      scope_kind: "assessment",
      scope_id: assessment!.id,
      level: "run",
      granted_by_sub: PRACTICE_OWNER,
      granted_by_email: "owner@psd401.net",
    });
    const expires = new Date(Date.now() + 3_600_000);
    const [classSitting] = await db
      .insert(test_sessions)
      .values({
        assessment_id: assessment!.id,
        owner_sub: PRACTICE_OWNER,
        owner_email: TEACHER_EMAIL,
        code: "PRACL1",
        expires_at: expires,
      })
      .returning();
    const [practiceForA] = await db
      .insert(test_sessions)
      .values({
        assessment_id: assessment!.id,
        owner_sub: TEACHER_A.sub,
        owner_email: TEACHER_EMAIL,
        kind: "practice",
        practice_for_sub: TEACHER_A.sub,
        code: "PRACA1",
        expires_at: expires,
      })
      .returning();
    return { assessment: assessment!, classSitting: classSitting!, practiceForA: practiceForA! };
  }

  afterEach(async () => {
    await clearRoster();
    await db.delete(access_grants).where(eq(access_grants.granted_by_sub, PRACTICE_OWNER));
  });

  test("(staff, class sitting) → not_in_sitting", async () => {
    const { classSitting } = await seedSittings();
    const r = await resolveStudentForOwner(db, PRACTICE_OWNER, TEACHER_A, classSitting);
    expect(r).toEqual({ ok: false, reason: "not_in_sitting" });
  });

  test("(student, practice sitting) → not_in_sitting, even a student the owner teaches", async () => {
    const { classSitting, practiceForA } = await seedSittings();
    // The control: the same student IS admitted to the owner's class sitting.
    expect((await resolveStudentForOwner(db, PRACTICE_OWNER, studentPrincipal(STUDENT.email), classSitting)).ok).toBe(true);
    const r = await resolveStudentForOwner(db, TEACHER_A.sub, studentPrincipal(STUDENT.email), practiceForA);
    expect(r).toEqual({ ok: false, reason: "not_in_sitting" });
  });

  test("(staff A, practice sitting for B) → not_in_sitting", async () => {
    const { practiceForA } = await seedSittings();
    const r = await resolveStudentForOwner(db, TEACHER_A.sub, TEACHER_B, practiceForA);
    expect(r).toEqual({ ok: false, reason: "not_in_sitting" });
  });

  test("(staff A, own practice sitting) → the practice overlay, under the ASSESSMENT owner", async () => {
    const { assessment, practiceForA } = await seedSittings();
    const r = await resolveStudentForOwner(db, practiceForA.owner_sub, TEACHER_A, practiceForA);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.roster).toBeNull();
    expect(r.student.owner_sub).toBe(PRACTICE_OWNER);
    expect(r.student.practice_for_sub).toBe(TEACHER_A.sub);
    expect(r.student.roster_ps_id).toBeNull();
    expect(r.student.ssid).toBeNull();

    // Idempotent: a second join finds the same row.
    const again = await resolveStudentForOwner(db, practiceForA.owner_sub, TEACHER_A, practiceForA);
    expect(again.ok && again.student.id).toBe(r.student.id);

    // Without a sitting (the per-attempt routes): found for A, never for B,
    // and B's probe leaves no row behind.
    const noSitting = await resolveStudentForOwner(db, PRACTICE_OWNER, TEACHER_A, undefined, assessment.id);
    expect(noSitting.ok && noSitting.student.id).toBe(r.student.id);
    expect(await resolveStudentForOwner(db, PRACTICE_OWNER, TEACHER_B, undefined, assessment.id)).toEqual({
      ok: false,
      reason: "not_on_roster",
    });
    const rows = await db.select().from(students).where(eq(students.owner_sub, PRACTICE_OWNER));
    expect(rows.filter((x) => x.practice_for_sub !== null).length).toBe(1);
  });

  test.each([
    ["revoked", { revoked_at: new Date() }],
    ["run out", { starts_at: new Date(Date.now() - 7_200_000), ends_at: new Date(Date.now() - 60_000) }],
    ["lowered to view", { level: "view" as const }],
  ])("a grant that is %s ends practice at once, with or without the sitting (scan F68)", async (_label, change) => {
    const { assessment, practiceForA } = await seedSittings();
    expect((await resolveStudentForOwner(db, PRACTICE_OWNER, TEACHER_A, practiceForA)).ok).toBe(true);
    await db.update(access_grants).set(change).where(eq(access_grants.granted_by_sub, PRACTICE_OWNER));
    expect(await resolveStudentForOwner(db, PRACTICE_OWNER, TEACHER_A, practiceForA)).toEqual({
      ok: false,
      reason: "not_in_sitting",
    });
    expect(await resolveStudentForOwner(db, PRACTICE_OWNER, TEACHER_A, undefined, assessment.id)).toEqual({
      ok: false,
      reason: "not_on_roster",
    });
  });

  test("a staff caller with no assessment to check is refused", async () => {
    const { practiceForA } = await seedSittings();
    await resolveStudentForOwner(db, PRACTICE_OWNER, TEACHER_A, practiceForA);
    expect((await resolveStudentForOwner(db, PRACTICE_OWNER, TEACHER_A)).ok).toBe(false);
  });
});
