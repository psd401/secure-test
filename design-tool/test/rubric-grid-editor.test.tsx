// Rubric matrix slice 5: the editable grid's markup (no DOM harness here;
// typing and focus are hand-check rows).
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Rubric } from "@secure-test/schema";
import { RubricGridEditor } from "../app/dashboard/[id]/RubricGridEditor";
import { ShortAnswerAiKey } from "../app/dashboard/[id]/ShortAnswerAiKey";

const lv = (id: string, label: string, points: number, descriptor?: string) => ({
  id,
  label,
  points,
  ...(descriptor ? { descriptor } : {}),
});

const render = (rubric: Rubric) =>
  renderToStaticMarkup(<RubricGridEditor rubric={rubric} onChange={() => {}} onAddCriterion={() => {}} />);

describe("RubricGridEditor", () => {
  test("shared labels are edited in the header; cells hold points and descriptor; lowest first", () => {
    const html = render({
      style: "analytic",
      criteria: [
        { id: "a", name: "Claim", levels: [lv("a1", "High", 2, "Clear"), lv("a0", "Low", 0)] },
        { id: "b", name: "Style", levels: [lv("b0", "Low", 0), lv("b1", "High", 3)] },
      ],
    });
    expect(html).toContain('aria-label="Level name for column 1" value="Low"');
    expect(html).toContain('aria-label="Level name for column 2" value="High"');
    expect(html.indexOf('value="Low"')).toBeLessThan(html.indexOf('value="High"'));
    // No per-cell label boxes while every column's label is shared.
    expect(html).not.toContain('placeholder="Level name"');
    expect(html).toContain('aria-label="Points, Claim, High"');
    expect(html).toContain(">Clear</textarea>");
    expect(html).toContain("+ Add level");
    expect(html).toContain("+ Add criterion");
  });

  test("labels that differ: a blank-header note and a label box in each cell", () => {
    const html = render({
      style: "analytic",
      criteria: [
        { id: "a", name: "A", levels: [lv("a0", "Low", 0), lv("a1", "High", 1)] },
        { id: "b", name: "B", levels: [lv("b0", "Weak", 0), lv("b1", "Strong", 1)] },
      ],
    });
    expect(html).toContain("Level names differ");
    expect(html.match(/placeholder="Level name"/g)).toHaveLength(4);
  });

  test("a criterion at two levels cannot lose one; a lone criterion cannot be removed", () => {
    const html = render({
      style: "analytic",
      criteria: [{ id: "a", name: "A", levels: [lv("a0", "Low", 0), lv("a1", "High", 1)] }],
    });
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Remove criterion A"/);
    expect(html.match(/<button[^>]*disabled=""[^>]*aria-label="Remove level/g)).toHaveLength(2);
  });

  test("single point: one Target column, no level names, no Add level", () => {
    const html = render({
      style: "single_point",
      criteria: [{ id: "a", name: "Focus", levels: [lv("t", "On target", 2, "On topic")] }],
    });
    expect(html).toContain(">Target</th>");
    expect(html).not.toContain("On target");
    expect(html).not.toContain("+ Add level");
  });

  test("holistic: one row, no Add criterion", () => {
    const html = render({
      style: "holistic",
      criteria: [{ id: "h", name: "Overall", levels: [lv("h1", "1", 1), lv("h2", "2", 2)] }],
    });
    expect(html.match(/<tr>/g)).toHaveLength(2); // header + one criterion
    expect(html).not.toContain("+ Add criterion");
  });
});

describe("ShortAnswerAiKey", () => {
  test("one row: the credit levels across the top, points and text under each", () => {
    const rubric: Rubric = {
      style: "holistic",
      criteria: [
        {
          id: "sa",
          name: "Answer",
          levels: [
            lv("sa-0", "No credit", 0),
            lv("sa-2", "Partial credit", 1, "Names births."),
            lv("sa-1", "Full credit", 2, "Births per 1000 people."),
          ],
        },
      ],
    };
    const html = renderToStaticMarkup(<ShortAnswerAiKey rubric={rubric} onChange={() => {}} disabled={false} />);
    expect(html).toContain("data-short-answer-key-grid");
    expect(html.indexOf("Partial credit")).toBeLessThan(html.indexOf("Full credit"));
    expect(html).toContain('aria-label="Partial credit points"');
    expect(html).toContain(">Births per 1000 people.</textarea>");
    expect(html).not.toContain("No credit");
  });

  test("the fieldset can shrink, so a wide credit table scrolls inside its box (row 1015)", () => {
    const rubric: Rubric = {
      style: "holistic",
      criteria: [{ id: "sa", name: "Answer", levels: [lv("sa-0", "No credit", 0), lv("sa-1", "Full credit", 1, "12")] }],
    };
    const html = renderToStaticMarkup(<ShortAnswerAiKey rubric={rubric} onChange={() => {}} disabled={false} />);
    // A fieldset defaults to min-inline-size: min-content and would widen
    // past the editor card instead. This only pins the class: there is no
    // layout engine here, so the real check that the table scrolls inside
    // the card is hand-check row 1015 in docs/design-tool-manual-checks.md.
    expect(html).toMatch(/<fieldset class="min-w-0[ "]/);
    expect(html).toContain('class="min-w-0 overflow-x-auto" data-short-answer-key-grid');
  });
});
