// CBA page flow (P-1): the test-level "Before you begin" text on the test
// DB — set and cleared through the authoring API, capped, locked once
// Published (student-facing content), and carried by the teacher bundle
// (export / import / Duplicate). The delivery side is in
// delivery-api.test.ts, the preview side in preview-interactive.test.ts and
// preview-render.test.ts.
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "../db/client";
import { assessments, items } from "../db/schema";
import { SESSION_COOKIE_NAME } from "../lib/auth/session";
import * as headersMod from "next/headers";
import * as sessionMod from "../lib/auth/session";
import { duplicateAssessment } from "../lib/api/duplicateAssessment";
import { buildExportBundle } from "../lib/api/exportBundle";
import { importBundleForOwner, isImportBundleError } from "../lib/api/importBundle";

const expectTestDb = () => {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("secure_test_design_tool_test")) {
    throw new Error(`instructions tests require the test DB; got: ${url}`);
  }
};

const TEACHER = "instructions-teacher";
const TEACHER_EMAIL = "instructions-teacher@example.org";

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

async function seed(opts: { status?: "draft" | "published"; instructions?: string } = {}) {
  const db = getDb();
  const [a] = await db
    .insert(assessments)
    .values({
      owner_sub: TEACHER,
      owner_email: TEACHER_EMAIL,
      name: "Instructions",
      status: opts.status ?? "draft",
      instructions: opts.instructions ?? "",
    })
    .returning();
  await db.insert(items).values({
    assessment_id: a!.id,
    position: 0,
    type: "short_text",
    stem: "What is 12 × 13?",
    correct_answer: "156",
  });
  return a!;
}

async function patch(assessmentId: string, body: unknown) {
  const { PATCH } = await import("../app/api/assessments/[id]/route");
  return PATCH(
    new Request("http://localhost/x", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: assessmentId }) },
  );
}

async function stored(id: string) {
  const [row] = await getDb().select().from(assessments).where(eq(assessments.id, id));
  return row!;
}

const TEXT = "Read **each source** first.\nYou may use _your notes_. $x^2$";

describe("create / PATCH", () => {
  test("POST accepts instructions; absent is none", async () => {
    asTeacher();
    const { POST } = await import("../app/api/assessments/route");
    const post = (body: unknown) =>
      POST(
        new Request("http://localhost/x", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    const on = await (await post({ name: "On", instructions: TEXT })).json();
    expect(on.assessment.instructions).toBe(TEXT);
    const off = await (await post({ name: "Off" })).json();
    expect(off.assessment.instructions).toBe("");
  });

  test("a draft sets and clears it", async () => {
    const a = await seed();
    asTeacher();
    expect((await patch(a.id, { instructions: TEXT })).status).toBe(200);
    expect((await stored(a.id)).instructions).toBe(TEXT);
    expect((await patch(a.id, { instructions: "" })).status).toBe(200);
    expect((await stored(a.id)).instructions).toBe("");
  });

  test("20 000 characters is the cap; a non-string is a 400", async () => {
    const a = await seed();
    asTeacher();
    expect((await patch(a.id, { instructions: "x".repeat(20000) })).status).toBe(200);
    expect((await patch(a.id, { instructions: "x".repeat(20001) })).status).toBe(400);
    expect((await patch(a.id, { instructions: 5 })).status).toBe(400);
    expect((await stored(a.id)).instructions).toBe("x".repeat(20000));
  });

  test("a picture is refused (instructions carry no assets)", async () => {
    const a = await seed();
    asTeacher();
    const res = await patch(a.id, {
      instructions: "Read this. ![A map](asset:0b6f3a1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b)",
    });
    // Its own code, so the editor can say what to change (not the generic
    // "isn't complete yet" copy invalid_body gets).
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("instructions_no_pictures");
    expect((await stored(a.id)).instructions).toBe("");
    const { itemErrorCopy } = await import("../lib/ui/errorCopy");
    expect(itemErrorCopy("instructions_no_pictures").message).toContain("Before you begin");
    // Any other schema refusal is still invalid_body.
    const other = await patch(a.id, { instructions: 5 });
    expect((await other.json()).error).toBe("invalid_body");
  });

  test("locked once Published: a change is refused, even beside an allowed setting", async () => {
    const a = await seed({ status: "published", instructions: TEXT });
    asTeacher();
    expect((await patch(a.id, { instructions: "Changed" })).status).toBe(409);
    expect((await patch(a.id, { instructions: "" })).status).toBe(409);
    // Not through the feedback-settings door…
    expect((await patch(a.id, { instructions: "Changed", allow_highlighting: true })).status).toBe(409);
    // …nor through the unlock door.
    expect((await patch(a.id, { instructions: "Changed", status: "draft" })).status).toBe(409);
    expect((await stored(a.id)).instructions).toBe(TEXT);
    // The editor sends every field: an unchanged value does not block the
    // unlock or an allowed setting.
    expect((await patch(a.id, { instructions: TEXT, allow_highlighting: true })).status).toBe(200);
    expect((await patch(a.id, { instructions: TEXT, status: "draft" })).status).toBe(200);
    expect((await stored(a.id)).status).toBe("draft");
  });
});

describe("export / import / duplicate", () => {
  test("export carries it; import and Duplicate keep it", async () => {
    const source = await seed({ instructions: TEXT });
    const built = await buildExportBundle(getDb(), source, TEACHER, true);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.bundle.instructions).toBe(TEXT);

    const imported = await importBundleForOwner(built.bundle, TEACHER, TEACHER_EMAIL);
    if (isImportBundleError(imported)) throw new Error(imported.error);
    expect((await stored(imported.assessment_id)).instructions).toBe(TEXT);

    const copy = await duplicateAssessment(getDb(), source, TEACHER, TEACHER_EMAIL);
    if (!copy.ok) throw new Error("duplicate failed");
    expect((await stored(copy.assessment_id)).instructions).toBe(TEXT);
  });

  test("none: not emitted; a bundle without the field imports as none", async () => {
    const source = await seed();
    const built = await buildExportBundle(getDb(), source, TEACHER, true);
    if (!built.ok) throw new Error("export failed");
    expect("instructions" in built.bundle).toBe(false);
    const imported = await importBundleForOwner(built.bundle, TEACHER, TEACHER_EMAIL);
    if (isImportBundleError(imported)) throw new Error(imported.error);
    expect((await stored(imported.assessment_id)).instructions).toBe("");
  });

  test("import drops a picture from the instructions and keeps the text", async () => {
    const source = await seed({ instructions: TEXT });
    const built = await buildExportBundle(getDb(), source, TEACHER, true);
    if (!built.ok) throw new Error("export failed");
    const withPicture = {
      ...built.bundle,
      instructions: `${TEXT}![A map](asset:0b6f3a1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b)`,
    };
    const imported = await importBundleForOwner(withPicture, TEACHER, TEACHER_EMAIL);
    if (isImportBundleError(imported)) throw new Error(imported.error);
    expect((await stored(imported.assessment_id)).instructions).toBe(TEXT);
  });

  test("import removes every asset ref, so a later settings save of the value is never refused", async () => {
    const source = await seed();
    const built = await buildExportBundle(getDb(), source, TEACHER, true);
    if (!built.ok) throw new Error("export failed");
    const uuid = "0b6f3a1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
    for (const instructions of [
      `See [the map](asset:${uuid}) first.`, // a link, not a picture
      `Look. ![a]b](asset:${uuid})`, // an alt text containing "]"
      `Bare asset:${uuid} ref.`,
      `Nested asset:asset:${uuid}${uuid} ref.`, // removing one token forms another
    ]) {
      const imported = await importBundleForOwner({ ...built.bundle, instructions }, TEACHER, TEACHER_EMAIL);
      if (isImportBundleError(imported)) throw new Error(imported.error);
      const value = (await stored(imported.assessment_id)).instructions;
      expect(value).not.toContain("asset:");
      // The editor resends the value on every settings save.
      asTeacher();
      expect((await patch(imported.assessment_id, { instructions: value })).status).toBe(200);
    }
  });

  test("the bundle schema caps the field at 20 000 characters", async () => {
    const { ItemBundleSchema } = await import("@secure-test/schema");
    const ok = ItemBundleSchema.safeParse({ test_id: "t", title: "T", items: [], instructions: "x".repeat(20000) });
    expect(ok.success).toBe(true);
    const bad = ItemBundleSchema.safeParse({ test_id: "t", title: "T", items: [], instructions: "x".repeat(20001) });
    expect(bad.success).toBe(false);
  });
});
