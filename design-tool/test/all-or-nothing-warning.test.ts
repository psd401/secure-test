// The editor's all-or-nothing warning (James 2026-12-09: warn, not block).
// Pure: which items get it and what it says. The card itself is a hand-check.
import { describe, expect, test } from "bun:test";
import type { Rubric } from "@secure-test/schema";
import { allOrNothingWarning } from "../lib/rubric/allOrNothing";

const lv = (id: string, points: number) => ({ id, label: id, points });
const rubric = (criteria: Rubric["criteria"]): Rubric => ({ style: "analytic", criteria });
const AON = rubric([
  { id: "a", name: "A. Identify", levels: [lv("a1", 1), lv("a0", 0)] },
  { id: "c", name: "C. Barriers", levels: [lv("c4", 4), lv("c0", 0)] },
]);

describe("allOrNothingWarning", () => {
  test("an AI or hybrid essay with one all-or-nothing criterion names it and its points", () => {
    for (const scoring_method of ["ai", "hybrid"]) {
      expect(allOrNothingWarning({ type: "essay", scoring_method, rubric: AON })).toBe(
        "The AI can only give 4 or 0 for “C. Barriers”. If an answer can earn partial credit, " +
          "the AI's score won't fit the rubric and that answer goes unscored — add a level for each " +
          "point value. If all-or-nothing is what you mean, keep it as it is.",
      );
    }
  });

  test("several criteria are listed with their points", () => {
    const two = rubric([
      { id: "b", name: "B", levels: [lv("b2", 2), lv("b0", 0)] },
      { id: "c", name: "C", levels: [lv("c4", 4), lv("c0", 0)] },
    ]);
    expect(allOrNothingWarning({ type: "essay", scoring_method: "ai", rubric: two })).toStartWith(
      "The AI can only give full points or 0 for “B” (2), “C” (4).",
    );
  });

  test("nothing to warn about", () => {
    // hand-scored, or the type default (null: human for an essay)
    expect(allOrNothingWarning({ type: "essay", scoring_method: "human", rubric: AON })).toBeNull();
    expect(allOrNothingWarning({ type: "essay", scoring_method: null, rubric: AON })).toBeNull();
    // no rubric
    expect(allOrNothingWarning({ type: "essay", scoring_method: "ai", rubric: null })).toBeNull();
    // not an essay (short answers are out of scope, James 2026-12-09)
    expect(allOrNothingWarning({ type: "short_text", scoring_method: "ai", rubric: AON })).toBeNull();
    // partial credit available; a 1-point criterion has nothing in between
    const fine = rubric([
      { id: "a", name: "A", levels: [lv("a1", 1), lv("a0", 0)] },
      { id: "c", name: "C", levels: [lv("c4", 4), lv("c2", 2), lv("c0", 0)] },
    ]);
    expect(allOrNothingWarning({ type: "essay", scoring_method: "ai", rubric: fine })).toBeNull();
  });
});

describe("AllOrNothingNote (the card's markup)", () => {
  test("renders a note with the warning for an AI essay, nothing otherwise", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { AllOrNothingNote } = await import("../app/dashboard/[id]/AllOrNothingNote");
    const html = renderToStaticMarkup(
      createElement(AllOrNothingNote, { item: { type: "essay", scoring_method: "hybrid", rubric: AON } }),
    );
    expect(html).toStartWith('<p role="note"');
    expect(html).toContain("The AI can only give 4 or 0 for “C. Barriers”.");
    expect(
      renderToStaticMarkup(
        createElement(AllOrNothingNote, { item: { type: "essay", scoring_method: "human", rubric: AON } }),
      ),
    ).toBe("");
  });
});
