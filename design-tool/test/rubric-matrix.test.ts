import { describe, expect, test } from "bun:test";
import type { Rubric } from "@secure-test/schema";
import { cellShowsLabel, pointsText, rubricMatrix } from "../lib/rubric/matrix";

const level = (id: string, label: string, points: number, descriptor?: string) => ({
  id,
  label,
  points,
  ...(descriptor ? { descriptor } : {}),
});

describe("rubricMatrix", () => {
  test("analytic: levels run lowest to highest points, left to right", () => {
    const rubric: Rubric = {
      style: "analytic",
      criteria: [
        {
          id: "c1",
          name: "Claim",
          // Authored highest-first, as many teachers write them.
          levels: [level("a4", "Exceeds", 4, "Precise"), level("a2", "Approaching", 2), level("a3", "Meets", 3)],
        },
        {
          id: "c2",
          name: "Evidence",
          levels: [level("b2", "Approaching", 2), level("b4", "Exceeds", 4), level("b3", "Meets", 3)],
        },
      ],
    };
    const m = rubricMatrix(rubric);
    expect(m.columns.map((c) => c.header)).toEqual(["Approaching", "Meets", "Exceeds"]);
    expect(m.rows.map((r) => r.name)).toEqual(["Claim", "Evidence"]);
    expect(m.rows[0]!.cells.map((c) => c?.levelId)).toEqual(["a2", "a3", "a4"]);
    expect(m.rows[0]!.cells[2]!.descriptor).toBe("Precise");
    expect(m.rows[0]!.cells[0]!.descriptor).toBe("");
    expect(cellShowsLabel(m, 0)).toBe(false);
  });

  test("equal points keep the authored order", () => {
    const rubric: Rubric = {
      style: "holistic",
      criteria: [{ id: "c1", name: "Overall", levels: [level("x", "First", 1), level("y", "Second", 1), level("z", "Top", 2)] }],
    };
    expect(rubricMatrix(rubric).rows[0]!.cells.map((c) => c?.levelId)).toEqual(["x", "y", "z"]);
  });

  test("holistic: one row, levels as columns", () => {
    const rubric: Rubric = {
      style: "holistic",
      criteria: [{ id: "c1", name: "Overall", levels: [level("h1", "1", 1), level("h2", "2", 2)] }],
    };
    const m = rubricMatrix(rubric);
    expect(m.rows).toHaveLength(1);
    expect(m.columns.map((c) => c.header)).toEqual(["1", "2"]);
  });

  test("a shorter criterion pads on the left so top levels line up on the right", () => {
    const rubric: Rubric = {
      style: "analytic",
      criteria: [
        { id: "c1", name: "Four", levels: [level("a1", "1", 1), level("a2", "2", 2), level("a3", "3", 3), level("a4", "4", 4)] },
        { id: "c2", name: "Two", levels: [level("b1", "Low", 0), level("b2", "High", 5)] },
      ],
    };
    const m = rubricMatrix(rubric);
    expect(m.columns).toHaveLength(4);
    expect(m.rows[1]!.cells.map((c) => c?.levelId ?? null)).toEqual([null, null, "b1", "b2"]);
    // Columns 0–1 only have "Four"'s labels, so they keep a header; columns
    // 2–3 disagree ("3" vs "Low", "4" vs "High"), so each cell labels itself.
    expect(m.columns.map((c) => c.header)).toEqual(["1", "2", null, null]);
    expect(cellShowsLabel(m, 0)).toBe(false);
    expect(cellShowsLabel(m, 3)).toBe(true);
  });

  test("labels that differ only by surrounding spaces still share a header", () => {
    const rubric: Rubric = {
      style: "analytic",
      criteria: [
        { id: "c1", name: "A", levels: [level("a1", "Low ", 0), level("a2", "High", 1)] },
        { id: "c2", name: "B", levels: [level("b1", "Low", 0), level("b2", " High", 1)] },
      ],
    };
    expect(rubricMatrix(rubric).columns.map((c) => c.header)).toEqual(["Low", "High"]);
  });

  test("single_point: Concerns | Target | Advanced, the level in the middle", () => {
    const rubric: Rubric = {
      style: "single_point",
      criteria: [
        { id: "c1", name: "Focus", levels: [level("t1", "On target", 2, "Stays on topic")] },
        { id: "c2", name: "Voice", levels: [level("t2", "On target", 1)] },
      ],
    };
    const m = rubricMatrix(rubric);
    expect(m.columns.map((c) => c.header)).toEqual(["Concerns", "Target", "Advanced"]);
    expect(m.rows[0]!.cells[0]).toBeNull();
    expect(m.rows[0]!.cells[1]).toEqual({ levelId: "t1", label: "On target", points: 2, descriptor: "Stays on topic" });
    expect(m.rows[0]!.cells[2]).toBeNull();
    expect(cellShowsLabel(m, 1)).toBe(false);
  });
});

describe("pointsText", () => {
  test("singular and plural", () => {
    expect(pointsText(1)).toBe("1 pt");
    expect(pointsText(0)).toBe("0 pts");
    expect(pointsText(2.5)).toBe("2.5 pts");
  });
});
