import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isWellFormedCode } from "@/lib/api/testSessions";

// /quick-start.html draws the app instead of recording it, so a renamed button
// would leave the drawing wrong with nothing to notice. Each label below must
// be on the page AND in the source file that puts it on screen; when one
// changes, this names it.
const root = join(import.meta.dir, "..");
const publicDir = join(root, "public");
const read = (path: string) => readFileSync(join(root, path), "utf8");

const html = readFileSync(join(publicDir, "quick-start.html"), "utf8");
const body = html.slice(html.indexOf("<body>"), html.indexOf("<script>"));
const studentAt = body.indexOf('id="side-student"');
const teacherSide = body.slice(body.indexOf('id="side-teacher"'), studentAt);
const studentSide = body.slice(studentAt);

/** The label opens an element's own text, so "Publish" is not met by "Published" or "Publish, then…". */
const draws = (side: string, label: string) =>
  side.split(">").some((text) => text.startsWith(label) && !/^[\w,]/.test(text.slice(label.length)));

const EDITOR = "app/dashboard/[id]";
const ENTRY = "../client/SecureTest/SessionEntryViewController.swift";
const PAGE = "../client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift";

/** [label as drawn, source file, the exact text in that file] */
const TEACHER: [string, string, string][] = [
  ["Add question", `${EDITOR}/InsertQuestionMenu.tsx`, '"Add question"'],
  ["All changes saved", `${EDITOR}/AutosaveIndicator.tsx`, ">All changes saved<"],
  ["Multiple choice", "lib/items/typeLabel.ts", '"Multiple choice"'],
  ["Short answer", "lib/items/typeLabel.ts", '"Short answer"'],
  ["Publish", "components/app/PublishDialog.tsx", '"Publish"'],
  ["Practice on my Mac", `${EDITOR}/SittingsPanel.tsx`, '"Practice on my Mac"'],
  ["Start session", `${EDITOR}/SittingsPanel.tsx`, '"Start session"'],
  ["Not joined", "components/app/MonitorSummary.tsx", '"Not joined"'],
  ["In progress", "components/app/MonitorSummary.tsx", '"In progress"'],
  ["Handed in", "components/app/MonitorSummary.tsx", '"Handed in"'],
  ["Scoring queue", `${EDITOR}/scoring/ScoringQueue.tsx`, "Scoring queue —"],
  ["Score with AI", `${EDITOR}/scoring/ScoringQueue.tsx`, "Score with AI\n"],
  ["Approve", `${EDITOR}/scoring/ScoringQueue.tsx`, "Approve\n"],
];

const STUDENT: [string, string, string][] = [
  ["Sign in with Google", ENTRY, 'title: "Sign in with Google"'],
  ["Your tests", ENTRY, 'labelWithString: "Your tests"'],
  ["Join", ENTRY, 'title: "Join"'],
  ["Or enter a code from your teacher", ENTRY, '"Or enter a code from your teacher"'],
  ["Done", ENTRY, 'labelWithString: "Done"'],
  ["Time left", PAGE, "'Time left'"],
  ["Next", PAGE, "'Next'"],
  ["Saved.", PAGE, "'Saved.'"],
  ["Review and hand in", PAGE, "'Review and hand in'"],
  ["5 of 5 answered.", PAGE, "' of ' + total + ' answered."],
  ["Finish and hand in", PAGE, "'Finish and hand in'"],
];

describe("/quick-start.html draws the labels the app uses", () => {
  test.each(TEACHER)("teacher: %s", (label, file, source) => {
    expect(draws(teacherSide, label)).toBe(true);
    expect(read(file)).toContain(source);
  });

  test.each(STUDENT)("student: %s", (label, file, source) => {
    expect(draws(studentSide, label)).toBe(true);
    expect(read(file)).toContain(source);
  });
});

describe("/quick-start.html is wired up", () => {
  test("every local link and picture on it exists", () => {
    const paths = [...html.matchAll(/(?:href|src)="(\/[^"#?]+\.\w+)"/g)].map((m) => m[1]!);
    expect(paths).toContain("/help.html");
    // /icon.png is Next's app/icon.png; /dashboard has no extension, so it is not matched.
    const missing = paths.filter(
      (path) => !existsSync(join(publicDir, path)) && !existsSync(join(root, "app", path)),
    );
    expect(missing).toEqual([]);
  });

  test("every drawn scene has a timeline", () => {
    const from = html.indexOf("const SCENES = {");
    const timelines = html.slice(from, html.indexOf("\n  };", from));
    const scenes = [...body.matchAll(/data-scene="(\w+)"/g)].map((m) => m[1]!);
    expect(scenes).toHaveLength(9);
    for (const scene of scenes) expect(timelines).toMatch(new RegExp(`^ {4}${scene}: \\{`, "m"));
  });

  test("the drawn session code is one the app can never issue", () => {
    const codes = [...body.matchAll(/class="code[^>]*>([^<]+)</g)].map((m) => m[1]!);
    expect(codes).toEqual(["BIO101", "BIO101"]);
    for (const code of codes) expect(isWellFormedCode(code)).toBe(false);
  });

  test.each(["app/login/page.tsx", "components/app/AppHeader.tsx", "public/help.html"])(
    "%s links to it",
    (file) => expect(read(file)).toContain('href="/quick-start.html"'),
  );
});
