// Rubric matrix slice 3: scoring is a click on a criteria × levels table.
import { describe, expect, test } from "bun:test";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Rubric } from "@secure-test/schema";
import { RubricMatrixPicker } from "../components/app/RubricMatrixPicker";
import { scoringView } from "../lib/ai/essayScorer/scoreCore";

const ANALYTIC: Rubric = {
  style: "analytic",
  criteria: [
    {
      id: "c1",
      name: "Claim",
      levels: [
        { id: "c1.hi", label: "Strong", points: 3, descriptor: "Clear, arguable claim" },
        { id: "c1.lo", label: "Weak", points: 1 },
      ],
    },
    {
      id: "c2",
      name: "Evidence",
      levels: [
        { id: "c2.lo", label: "Weak", points: 1 },
        { id: "c2.hi", label: "Strong", points: 3 },
      ],
    },
  ],
};

/** Every <button> element in a rendered tree, props intact (no DOM here). */
function buttons(node: ReactNode): ReactElement<{ onClick?: () => void; "data-level-id"?: string }>[] {
  const out: ReactElement<{ onClick?: () => void; "data-level-id"?: string }>[] = [];
  (function walk(n: ReactNode) {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!isValidElement(n)) return;
    const el = n as ReactElement<{ children?: ReactNode }>;
    if (el.type === "button") out.push(el as never);
    walk(el.props.children);
  })(node);
  return out;
}

describe("RubricMatrixPicker", () => {
  test("a table: level headers lowest to highest, a row per criterion, descriptors visible", () => {
    const html = renderToStaticMarkup(
      <RubricMatrixPicker rubric={ANALYTIC} selection={{}} onPick={() => {}} />,
    );
    expect(html).toContain("<table");
    expect(html.indexOf(">Weak</th>")).toBeLessThan(html.indexOf(">Strong</th>"));
    expect(html).toContain(">Claim</th>");
    expect(html).toContain(">Evidence</th>");
    // The descriptor is on the page, not in a hover-only title attribute.
    expect(html).toContain("Clear, arguable claim");
    expect(html).not.toContain("title=");
  });

  test("the picked cell is pressed; the others are not", () => {
    const html = renderToStaticMarkup(
      <RubricMatrixPicker rubric={ANALYTIC} selection={{ c1: "c1.hi" }} onPick={() => {}} />,
    );
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(3);
    expect(html).toMatch(/aria-pressed="true" data-level-id="c1\.hi"/);
  });

  test("clicking a cell picks that criterion's level", () => {
    const picks: Array<[string, string]> = [];
    const tree = RubricMatrixPicker({
      rubric: ANALYTIC,
      selection: {},
      onPick: (c, l) => picks.push([c, l]),
    });
    const all = buttons(tree);
    expect(all.map((b) => b.props["data-level-id"])).toEqual(["c1.lo", "c1.hi", "c2.lo", "c2.hi"]);
    all[1]!.props.onClick!();
    all[2]!.props.onClick!();
    expect(picks).toEqual([
      ["c1", "c1.hi"],
      ["c2", "c2.lo"],
    ]);
  });

  test("each cell's accessible text names its criterion and level (the header is visual only)", () => {
    const html = renderToStaticMarkup(
      <RubricMatrixPicker rubric={ANALYTIC} selection={{}} onPick={() => {}} />,
    );
    expect(html).toContain('<span class="sr-only">Claim: Weak, </span>');
    expect(html).toContain('<span class="sr-only">Evidence: Strong, </span>');
  });

  test("a single-point scoring view reads Below | Meets | Exceeds target, left to right", () => {
    const view = scoringView({
      style: "single_point",
      criteria: [{ id: "t", name: "Focus", levels: [{ id: "t1", label: "Target", points: 2, descriptor: "On topic" }] }],
    });
    const html = renderToStaticMarkup(
      <RubricMatrixPicker rubric={view} selection={{}} onPick={() => {}} />,
    );
    const below = html.indexOf(">Below target</th>");
    const meets = html.indexOf(">Meets target</th>");
    const exceeds = html.indexOf(">Exceeds target</th>");
    expect(below).toBeGreaterThan(-1);
    expect(below).toBeLessThan(meets);
    expect(meets).toBeLessThan(exceeds);
  });

  test("disabled disables every cell", () => {
    const html = renderToStaticMarkup(
      <RubricMatrixPicker rubric={ANALYTIC} selection={{}} onPick={() => {}} disabled />,
    );
    expect(html.match(/<button[^>]*disabled=""/g)).toHaveLength(4);
  });
});
