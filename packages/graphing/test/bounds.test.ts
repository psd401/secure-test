// A stimulus graph is drawn on the design tool's one server task and on every
// student's test page, so no short row may ask for work without end. Each case
// here either never finished or ran out of memory before its limit.

import { describe, expect, test } from "bun:test";
import { analyze, type Settings } from "../src/engine/analyze";
import { describeGraph, latexToText } from "../src/engine/describe";
import { boxBudget } from "../src/engine/implicit";
import { renderGraphSvg } from "../src/engine/svg";

const LIMIT_MS = 5000;
const view = { xmin: -10, xmax: 10, ymin: -10, ymax: 10 };
const rows = (...latex: string[]) => latex.map((l, i) => ({ id: String(i), latex: l }));
const sum = (term: string, n: number) => Array(n).fill(term).join("+");

function timed<T>(run: () => T): T {
  const started = performance.now();
  const result = run();
  expect(performance.now() - started).toBeLessThan(LIMIT_MS);
  return result;
}
const value = (latex: string, s?: Settings) => {
  const a = analyze(rows(latex), s)[0]!;
  return a.kind === "value" ? a.value : a;
};
const kinds = (...latex: string[]) => analyze(rows(...latex)).map((a) => a.kind);

describe("nPr and nCr", () => {
  test("a huge argument answers at once", () => {
    expect(timed(() => value("\\operatorname{nPr}(10^{20},10^{20})"))).toBe(Infinity);
    expect(timed(() => value("\\operatorname{nCr}(10^{20},10^{19})"))).toBe(Infinity);
  });

  test("ordinary arguments are unchanged", () => {
    expect(value("\\operatorname{nPr}(5,2)")).toBe(20);
    expect(value("\\operatorname{nPr}(170,170)")).toBeCloseTo(7.257415615307999e306, -294);
    expect(value("\\operatorname{nCr}(52,5)")).toBe(2598960);
    expect(value("\\operatorname{nCr}(1000,500)")).toBeGreaterThan(2.7e299);
    expect(value("\\operatorname{nPr}(3,5)")).toBe(0);
  });
});

describe("a root whose index is never closed", () => {
  test.each(["y=\\sqrt[3", "y=\\sqrt[", "y=\\sqrt[3{x}", "\\sqrt[\\sqrt[\\sqrt[x"])("%s stays short", (latex) => {
    expect(timed(() => latexToText(latex)).length).toBeLessThan(60);
    expect(describeGraph({ rows: [{ latex }], view }).length).toBeLessThan(200);
  });

  test("what is typed so far reads as the radicand until the index closes", () => {
    expect(latexToText("y=\\sqrt[3")).toBe("y = √(3)");
  });

  test("a closed index reads as before", () => {
    expect(latexToText("y=\\sqrt[3]{x}")).toBe("y = 3√(x)");
    expect(latexToText("\\sqrt{x}")).toBe("√(x)");
  });
});

describe("functions that call functions", () => {
  const chain = ["a(x)=x", ...["b", "c", "d", "g"].map((f, i) => `${f}(x)=${sum(`${"abcd"[i]}(x)`, 60)}`)];

  test("a chain past the limit is reported, not drawn, and so is every row that uses it", () => {
    const out = timed(() => analyze(rows(...chain, "y=g(x)", "g(1)", "k=g(2)", "y>g(x)")));
    for (const a of out.slice(3)) {
      expect(a).toEqual({ kind: "error", message: "Too complex to calculate", missing: [] });
    }
    expect(out[0]!.kind).toBe("function");
    timed(() => renderGraphSvg({ rows: rows(...chain, "y=g(x)"), view }));
  });

  test("a row can be too complex when no single function is", () => {
    const out = analyze(rows("a(x)=x", `b(x)=${sum("a(x)", 60)}`, `y=${sum("b(x)", 60)}`));
    expect(out[1]!.kind).toBe("function");
    expect(out[2]).toMatchObject({ kind: "error", message: "Too complex to calculate" });
  });

  test("a variable set from such a function does not evaluate it for another row", () => {
    const out = timed(() => analyze(rows(...chain, "k=g(2)", "y=kx")));
    expect(out.at(-1)!.kind).toBe("error");
  });

  test("ordinary nesting still works", () => {
    expect(kinds("f(x)=x^{2}+1", "g(x)=2f(x)-f(x-1)", "y=g(f(g(x)))")).toEqual(["function", "function", "curve"]);
    expect(analyze(rows("f(x)=x^{2}", "f(f(f(2)))"))[1]).toMatchObject({ kind: "value", value: 256 });
  });

  test("nested calls in an implicit row are analysed at once", () => {
    const cases = `f(x)=\\{${Array(100).fill("x>x").join(",")}\\}`;
    expect(timed(() => kinds(cases, "f(f(f(f(x))))=y^{2}"))[1]).toBe("implicit");
    const wide = ["p(x)=x", "q(x)", "r(x)", "s(x)", "u(x)"];
    const grown = wide.map((w, i) => (i === 0 ? w : `${w}=${"pqrs"[i - 1]}(${sum("x", 100)})`));
    timed(() => analyze(rows(...grown, "u(x)+0=y^{2}")));
  });

  test("a costly implicit row draws fewer boxes; an ordinary one keeps them all", () => {
    const costOf = (...latex: string[]) => {
      const a = analyze(rows(...latex)).at(-1)!;
      if (a.kind !== "implicit" && a.kind !== "region") throw new Error(a.kind);
      return a.cost;
    };
    for (const latex of ["x^{2}+y^{2}=25", "\\sin(xy)=\\cos(x)", "0<y<x"]) expect(boxBudget(costOf(latex))).toBe(120_000);
    expect(boxBudget(costOf("f(x)=x^{2}+1", "f(x)+f(y)=f(3)"))).toBe(120_000);
    const costly = ["a(x)=\\sin(x)", `b(x)=${sum("a(x)", 40)}`, `c(x)=${sum("b(x)", 20)}`, "0c(x)=0y"];
    expect(boxBudget(costOf(...costly))).toBeLessThan(5000);
    timed(() => renderGraphSvg({ rows: rows(...costly, "0c(x)=0y", "0c(x)=0y"), view }));
  });

  test("a short implicit row with a function is still bounded closely", () => {
    const a = analyze(rows("f(x)=x^{2}", "f(x)+f(y)=4"))[1]!;
    if (a.kind !== "implicit") throw new Error(a.kind);
    const box = a.fi({
      x: { lo: 3, hi: 4, def: "all" },
      y: { lo: 0, hi: 1, def: "all" },
    });
    expect(box.lo).toBeCloseTo(5, 6);
    expect(box.hi).toBeCloseTo(13, 6);
  });
});
