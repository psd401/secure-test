// Rubric matrix slice 5: the editor's grid layout and column edits, pure.
import { describe, expect, test } from "bun:test";
import type { Rubric } from "@secure-test/schema";
import { addLevelColumn, criterionOnScale, displayOrder, editorGrid, renameColumn } from "../lib/rubric/editorGrid";

const lv = (id: string, label: string, points: number) => ({ id, label, points });

const RUBRIC: Rubric = {
  style: "analytic",
  criteria: [
    // Stored highest-first, as uploads often are.
    { id: "a", name: "Claim", levels: [lv("a3", "Meets", 3), lv("a1", "Below", 1), lv("a2", "Near", 2)] },
    { id: "b", name: "Style", levels: [lv("b2", "Strong", 4), lv("b1", "Weak", 0)] },
  ],
};

describe("editorGrid", () => {
  test("lowest points left, shorter criteria padded on the left, shared labels as headers", () => {
    const g = editorGrid(RUBRIC);
    expect(g.rows[0]!.cells).toEqual([1, 2, 0]);
    expect(g.rows[1]!.cells).toEqual([null, 1, 0]);
    expect(g.columns.map((c) => c.header)).toEqual(["Below", null, null]);
  });

  test("a frozen criterion keeps its order while its points box has focus", () => {
    // The teacher typed 9 into Below's points: sorted, Below would jump right.
    const typed: Rubric = {
      ...RUBRIC,
      criteria: [{ ...RUBRIC.criteria[0]!, levels: [lv("a3", "Meets", 3), lv("a1", "Below", 9), lv("a2", "Near", 2)] }, RUBRIC.criteria[1]!],
    };
    const held = { criterionId: "a", levelIds: displayOrder(RUBRIC, 0) };
    expect(held.levelIds).toEqual(["a1", "a2", "a3"]);
    expect(editorGrid(typed, held).rows[0]!.cells).toEqual([1, 2, 0]);
    // Focus leaves: it settles into place.
    expect(editorGrid(typed).rows[0]!.cells).toEqual([2, 0, 1]);
  });

  test("empty rubric criteria list: no columns", () => {
    expect(editorGrid({ ...RUBRIC, criteria: [] }).columns).toEqual([]);
  });
});

describe("renameColumn", () => {
  test("renames every level in the column, nothing else", () => {
    const shared: Rubric = {
      style: "analytic",
      criteria: [
        { id: "a", name: "A", levels: [lv("a0", "Low", 0), lv("a1", "High", 1)] },
        { id: "b", name: "B", levels: [lv("b0", "Low", 0), lv("b1", "High", 2)] },
      ],
    };
    const g = editorGrid(shared);
    const next = renameColumn(shared, g, 1, "Top");
    expect(next.criteria.map((c) => c.levels.map((l) => l.label))).toEqual([
      ["Low", "Top"],
      ["Low", "Top"],
    ]);
    expect(next.criteria[1]!.levels[1]!.points).toBe(2);
  });
});

describe("addLevelColumn", () => {
  test("a new top level on every criterion, one point above its own top", () => {
    let n = 0;
    const next = addLevelColumn(RUBRIC, () => `new${++n}`);
    expect(next.criteria[0]!.levels.at(-1)).toEqual({ id: "new1", label: "Level 4", points: 4 });
    expect(next.criteria[1]!.levels.at(-1)).toEqual({ id: "new2", label: "Level 4", points: 5 });
    // It lands in the right-hand column.
    const g = editorGrid(next);
    expect(g.rows.map((r) => r.cells.at(-1))).toEqual([3, 2]);
  });
});

describe("criterionOnScale", () => {
  test("a new row copies the widest criterion's labels and points, fresh ids, no descriptors", () => {
    let n = 0;
    const withText: Rubric = {
      ...RUBRIC,
      criteria: [{ ...RUBRIC.criteria[0]!, levels: RUBRIC.criteria[0]!.levels.map((l) => ({ ...l, descriptor: "x" })) }, RUBRIC.criteria[1]!],
    };
    const c = criterionOnScale(withText, "Criterion 3", () => `id${++n}`)!;
    expect(c.name).toBe("Criterion 3");
    expect(c.levels.map((l) => [l.label, l.points])).toEqual([["Meets", 3], ["Below", 1], ["Near", 2]]);
    expect(c.levels.every((l) => l.descriptor === undefined)).toBe(true);
    expect(new Set([c.id, ...c.levels.map((l) => l.id)]).size).toBe(4);
    // It lines up: every column of the grid with it is still full on that row.
    const g = editorGrid({ ...withText, criteria: [...withText.criteria, c] });
    expect(g.rows[2]!.cells.every((x) => x !== null)).toBe(true);
    expect(g.columns.map((col) => col.header)).toEqual(["Below", null, null]);
  });

  test("no criteria to copy: null", () => {
    expect(criterionOnScale({ ...RUBRIC, criteria: [] }, "C", () => "x")).toBeNull();
  });
});
