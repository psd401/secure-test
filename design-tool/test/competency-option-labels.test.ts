// Competency option labels (docs/competency-assessment-design.md): the
// Assignments, Proctoring and counselor pages name each option "Option N:
// <title>", numbered in the order the test shows them. An imported test
// creates every option in one statement, so creation order cannot number them.
import { describe, expect, test } from "bun:test";
import { optionTitle, orderAndLabelOptions, type OptionSetRow } from "../lib/competency/assignments";

const row = (id: string, first: number | null, stimulus = "", label?: string): OptionSetRow => ({
  id,
  stimulus_text: stimulus,
  sources: label ? [{ label }] : [],
  first_position: first,
});

describe("optionTitle", () => {
  test("first line, emphasis and a leading 'Option N:' removed", () => {
    expect(optionTitle("**Option 3: The New Deal: continuity or rupture?**\n\nRoughly 1929")).toBe(
      "The New Deal: continuity or rupture?",
    );
  });

  test("skips blank lines and keeps a title that names no option", () => {
    expect(optionTitle("\n\n  Japanese Americans in two places \nmore")).toBe("Japanese Americans in two places");
  });

  test("empty introduction gives an empty title", () => {
    expect(optionTitle("")).toBe("");
  });

  test("a long first line is cut", () => {
    const t = optionTitle("x".repeat(300));
    expect(t.length).toBe(120);
    expect(t.endsWith("…")).toBe(true);
  });
});

describe("orderAndLabelOptions", () => {
  test("numbers options by where their questions sit, not by creation order", () => {
    // Creation order (as rows arrive) is c, a, b; the test shows a, b, c.
    const out = orderAndLabelOptions([
      row("c", 6, "**Option 3: Third**"),
      row("a", 0, "**Option 1: First**"),
      row("b", 3, "**Option 2: Second**"),
    ]);
    expect(out).toEqual([
      { item_set_id: "a", label: "Option 1: First" },
      { item_set_id: "b", label: "Option 2: Second" },
      { item_set_id: "c", label: "Option 3: Third" },
    ]);
  });

  test("the title wins over the first source's label; the label is the fallback", () => {
    const out = orderAndLabelOptions([
      row("a", 0, "Reconstruction", "Source 1: Fourteenth Amendment"),
      row("b", 1, "", "Topic two"),
      row("c", 2),
    ]);
    expect(out.map((o) => o.label)).toEqual(["Option 1: Reconstruction", "Option 2: Topic two", "Option 3"]);
  });

  test("sets with no questions go last, in creation order", () => {
    const out = orderAndLabelOptions([row("empty1", null), row("x", 5), row("empty2", null), row("y", 1)]);
    expect(out.map((o) => o.item_set_id)).toEqual(["y", "x", "empty1", "empty2"]);
  });
});
