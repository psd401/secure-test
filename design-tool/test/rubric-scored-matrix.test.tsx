// Rubric matrix slice 4: a scored rubric is the whole table, chosen cell marked.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Rubric } from "@secure-test/schema";
import { scoredRubricMatrix, unscoredRubricMatrix } from "../lib/rubric/scoredMatrix";
import { scoredMatrixHtml } from "../lib/rubric/scoredMatrixHtml";
import { ScoredRubricTable, paperRubricCss } from "../components/app/ScoredRubricTable";
import { packetFullRubric } from "../lib/reporting/workPacket";

const RUBRIC: Rubric = {
  style: "analytic",
  criteria: [
    {
      id: "claim",
      name: "Claim",
      levels: [
        { id: "c3", label: "Strong", points: 3, descriptor: "Clear & arguable" },
        { id: "c1", label: "Weak", points: 1 },
      ],
    },
    {
      id: "evidence",
      name: "Evidence",
      levels: [
        { id: "e1", label: "Weak", points: 1 },
        { id: "e3", label: "Strong", points: 3 },
      ],
    },
  ],
};

const RATIONALE = {
  criterion_scores: [
    { criterion_id: "claim", level_id: "c3", points: 3, rationale: "States a position." },
    { criterion_id: "evidence", level_id: "e1", points: 1, rationale: "  " },
  ],
  overall_rationale: "Fine.",
};

describe("scoredRubricMatrix", () => {
  test("lays out the rubric and records each pick and non-blank comment", () => {
    const m = scoredRubricMatrix(RUBRIC, RATIONALE)!;
    expect(m.columns.map((c) => c.header)).toEqual(["Weak", "Strong"]);
    expect(m.picks).toEqual({ claim: "c3", evidence: "e1" });
    expect(m.comments).toEqual({ claim: "States a position." });
  });

  test("null without a rubric, without criterion scores, or with malformed rationale", () => {
    expect(scoredRubricMatrix(null, RATIONALE)).toBeNull();
    expect(scoredRubricMatrix(RUBRIC, { overall_rationale: "x" })).toBeNull();
    expect(scoredRubricMatrix(RUBRIC, null)).toBeNull();
    expect(scoredRubricMatrix(RUBRIC, "nope")).toBeNull();
  });

  test("null when a stored pick no longer lands on a cell (rubric edited after scoring)", () => {
    const stale = { criterion_scores: [{ criterion_id: "claim", level_id: "gone", points: 2 }] };
    expect(scoredRubricMatrix(RUBRIC, stale)).toBeNull();
    const goneCriterion = { criterion_scores: [{ criterion_id: "removed", level_id: "c3", points: 2 }] };
    expect(scoredRubricMatrix(RUBRIC, goneCriterion)).toBeNull();
  });

  test("null when a pick's stored points differ from the level's points now (rubric re-pointed)", () => {
    const repointed = { criterion_scores: [{ criterion_id: "claim", level_id: "c3", points: 2 }] };
    expect(scoredRubricMatrix(RUBRIC, repointed)).toBeNull();
    // No stored points at all: the level's own points stand.
    const bare = { criterion_scores: [{ criterion_id: "claim", level_id: "c3" }] };
    expect(scoredRubricMatrix(RUBRIC, bare)!.picks).toEqual({ claim: "c3" });
  });

  test("single point: the scoring view's Below / Meets / Exceeds, a derived pick marked", () => {
    const sp: Rubric = {
      style: "single_point",
      criteria: [{ id: "f", name: "Focus", levels: [{ id: "t", label: "Target", points: 2, descriptor: "On topic" }] }],
    };
    const m = scoredRubricMatrix(sp, { criterion_scores: [{ criterion_id: "f", level_id: "t.exceeds", points: 2 }] })!;
    expect(m.columns.map((c) => c.header)).toEqual(["Below target", "Meets target", "Exceeds target"]);
    expect(m.picks).toEqual({ f: "t.exceeds" });
  });

  test("comments can come from another row (final levels beside the AI's comments)", () => {
    const ai = { criterion_scores: [{ criterion_id: "evidence", level_id: "e3", points: 3, rationale: "Cites two sources." }] };
    const m = scoredRubricMatrix(RUBRIC, RATIONALE, ai)!;
    expect(m.picks).toEqual({ claim: "c3", evidence: "e1" });
    expect(m.comments).toEqual({ evidence: "Cites two sources." });
  });

  test("unscoredRubricMatrix: nothing marked, comments only", () => {
    const m = unscoredRubricMatrix(RUBRIC, RATIONALE)!;
    expect(m.picks).toEqual({});
    expect(m.comments).toEqual({ claim: "States a position." });
  });
});

describe("ScoredRubricTable", () => {
  const m = scoredRubricMatrix(RUBRIC, RATIONALE)!;

  test("screen: the whole table, exactly one marked cell per scored criterion, comments column", () => {
    const html = renderToStaticMarkup(<ScoredRubricTable matrix={m} />);
    expect(html.match(/data-picked=""/g)).toHaveLength(2);
    expect(html).toContain("Clear &amp; arguable");
    expect(html).toContain('<span class="sr-only">Chosen: </span>');
    expect(html).toContain(">Why</th>");
    expect(html).toContain("States a position.");
    // Evidence wrote no comment: the column shows a dash, not blank.
    expect(html).toContain(">—</td>");
    expect(html).toContain("(3 pts)");
  });

  test("points hidden when no score is shown (decision 4.2)", () => {
    const html = renderToStaticMarkup(<ScoredRubricTable matrix={m} showPoints={false} />);
    expect(html).not.toContain("pts)");
    expect(html).not.toContain("pt)");
  });

  test("no comments → no comments column", () => {
    const quiet = scoredRubricMatrix(RUBRIC, { criterion_scores: [{ criterion_id: "claim", level_id: "c1", points: 1 }] })!;
    const html = renderToStaticMarkup(<ScoredRubricTable matrix={quiet} />);
    expect(html).not.toContain(">Why</th>");
  });

  test("paper: plain classes for the page's own stylesheet, ✓ on the picked cell", () => {
    const html = renderToStaticMarkup(<ScoredRubricTable matrix={m} variant="paper" commentsHeading="Comment" />);
    expect(html).toContain('<table class="rubric-matrix"');
    expect(html.match(/class="picked"/g)).toHaveLength(2);
    expect(html).toContain("✓ ");
    expect(html).toContain(">Comment</th>");
  });
});

describe("scoredMatrixHtml (Google Doc)", () => {
  const m = scoredRubricMatrix(RUBRIC, RATIONALE)!;

  test("a bordered table; the chosen cell has a ✓, bold and shading inline; text escaped", () => {
    const html = scoredMatrixHtml(m, { showPoints: true, commentsHeading: "AI feedback" });
    expect(html.startsWith('<table border="1">')).toBe(true);
    expect(html.match(/✓ /g)).toHaveLength(2);
    expect(html.match(/font-weight:bold/g)).toHaveLength(2);
    expect(html).toContain("Clear &amp; arguable");
    expect(html).toContain("<th>AI feedback</th>");
    expect(html).toContain("(3 pts)");
  });

  test("points left out when no score is shown", () => {
    expect(scoredMatrixHtml(m, { showPoints: false, commentsHeading: "x" })).not.toContain("pts)");
  });
});

describe("paperRubricCss", () => {
  test("styles exactly the classes the paper table emits, under the page's scope", () => {
    const m = scoredRubricMatrix(RUBRIC, RATIONALE)!;
    const html = renderToStaticMarkup(<ScoredRubricTable matrix={m} variant="paper" />);
    const css = paperRubricCss(".packet", "9pt");
    for (const cls of ["rubric-matrix", "picked", "descriptor"]) {
      expect(html).toContain(cls);
      expect(css).toContain(`.${cls}`);
    }
    expect(css).toContain(".packet table.rubric-matrix");
    expect(css).toContain("font-size: 9pt");
  });
});

describe("packetFullRubric (decision 4.1, work packet route)", () => {
  test("student copy: essays only — a short answer's descriptors state its key", () => {
    expect(packetFullRubric("essay", false)).toBe(true);
    expect(packetFullRubric("short_text", false)).toBe(false);
    expect(packetFullRubric("table", false)).toBe(false);
  });
  test("teacher copy: any type", () => {
    expect(packetFullRubric("short_text", true)).toBe(true);
    expect(packetFullRubric("essay", true)).toBe(true);
  });
});
