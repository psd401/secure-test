// Text a student or teacher wrote is processed on the one server task, so its
// cost must grow with its length, not with the square of it. Inputs here are
// several times the request caps: the linear versions take milliseconds, the
// quadratic ones they replaced took many seconds.

import { describe, expect, test } from "bun:test";
import { extractAssetRefs, findAssetImages } from "../lib/items/extractAssetRefs";
import { renderItemContent } from "../lib/items/renderItemContent";
import { definesMacro, maxExpandFor } from "../lib/math/macroLimits";
import { renderLatex } from "../lib/math/renderLatex";
import { renderShortTextAnswer } from "../lib/reporting/shortTextView";
import { essayTextFromHtml, sanitizeEssayHtml } from "../lib/richText/essayHtml";

const LIMIT_MS = 2000;

function timed<T>(run: () => T): T {
  const started = performance.now();
  const result = run();
  expect(performance.now() - started).toBeLessThan(LIMIT_MS);
  return result;
}

const UUID = "11111111-1111-1111-1111-111111111111";

describe("essay HTML is processed in linear time", () => {
  test("many raw-text elements", () => {
    const html = "<XMP></XMP>".repeat(200_000) + "<p>end</p>";
    expect(timed(() => sanitizeEssayHtml(html))).toBe("<p>end</p>");
  });

  test("a long style attribute", () => {
    const style = "text-decoration:".repeat(80_000);
    expect(timed(() => sanitizeEssayHtml(`<span style="${style}">a</span>`))).toBe("<p>a</p>");
  });

  test("a long run of line breaks", () => {
    const html = "<p>a" + "<br>".repeat(300_000) + "b</p>";
    expect(timed(() => essayTextFromHtml(html)).length).toBe(300_002);
  });
});

describe("essay HTML reads as it did", () => {
  test("raw-text content is dropped whatever the end tag's case", () => {
    expect(sanitizeEssayHtml("<p>a</p><Style>x</sTYLE><p>b</p>")).toBe("<p>a</p><p>b</p>");
    expect(sanitizeEssayHtml("<p>a</p><style>never closed <p>b</p>")).toBe("<p>a</p>");
  });

  test("a character whose lower case is longer does not shift the text after it", () => {
    const dotted = "İİİ";
    expect(sanitizeEssayHtml(`<p>${dotted}</p><style>x</style><p>b</p>`)).toBe(
      `<p>${dotted}</p><p>b</p>`,
    );
  });

  test.each([
    ["text-decoration: underline", true],
    ["text-decoration-line: underline", true],
    ["-webkit-text-decoration: underline", true],
    ["color: red; TEXT-DECORATION : underline dotted", true],
    ["text-decoration: line-through", false],
    ["text-decoration: none; content: underline", false],
    ["text-decoration-color: underline", false],
  ])("style %p underlines: %p", (style, underlined) => {
    const text = underlined ? "<u>a</u>" : "a";
    expect(sanitizeEssayHtml(`<span style="${style}">a</span>`)).toBe(`<p>${text}</p>`);
  });

  test("leading and trailing line breaks are dropped, inner ones kept", () => {
    expect(essayTextFromHtml("<p><br>a<br><br>b<br><br></p>")).toBe("a\n\nb");
  });
});

describe("asset refs", () => {
  test("text full of unclosed image openers is scanned in linear time", () => {
    const text = "![".repeat(500_000);
    expect(timed(() => extractAssetRefs(text))).toEqual([]);
    expect(timed(() => extractAssetRefs(`${text}](asset:${UUID})`))).toEqual([UUID]);
  });

  test("finds exactly what the regular expression it replaced found", () => {
    const old =
      /!\[([^\]]*)\]\(asset:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi;
    const pieces = ["![", "[", "]", "!", "a", "\n", `](asset:${UUID})`, "](asset:no)", `![x](asset:${UUID})`];
    let seed = 7;
    const next = (n: number): number => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    for (let i = 0; i < 5000; i++) {
      const text = Array.from({ length: 1 + next(12) }, () => pieces[next(pieces.length)]!).join("");
      const expected = [...text.matchAll(old)].map((m) => ({
        start: m.index,
        end: m.index + m[0].length,
        alt: m[1]!,
        id: m[2]!,
      }));
      expect(findAssetImages(text)).toEqual(expected);
    }
  });
});

describe("self-defined macros are bounded", () => {
  const amplified = "\\def\\a{" + "x".repeat(1800) + "}" + "\\a".repeat(90);
  const doubling = "\\newcommand{\\a}[1]{#1#1}\\a{\\a{\\a{x}}}";
  const expanding = "\\def\\a{xx}\\edef\\a{\\a\\a}\\a";

  test("ordinary math keeps KaTeX's own limit, at any length", () => {
    expect(maxExpandFor("\\frac{1}{2}".repeat(1000))).toBe(1000);
    expect(definesMacro("\\left( \\leq \\default")).toBe(false);
  });

  test("a short definition is unaffected; a long text shares one budget", () => {
    expect(maxExpandFor("\\def\\v{v}\\v=3")).toBe(1000);
    expect(maxExpandFor("\\def\\v{v}\\v=3", 2000)).toBe(10);
    expect(maxExpandFor(doubling)).toBe(0);
    expect(maxExpandFor(expanding)).toBe(0);
    expect(maxExpandFor("\\def\\v{\\#}\\v")).toBe(1000);
  });

  test.each([
    ["renderLatex", (tex: string) => renderLatex(`$${tex}$`)],
    ["renderItemContent", (tex: string) => renderItemContent(`$${tex}$`, new Map())],
  ] as const)("%s shows an over-budget run as an error, quickly", (_name, render) => {
    for (const tex of [amplified, doubling, expanding]) {
      const html = timed(() => render(tex));
      expect(html).toContain("#cc0000");
      expect(html.length).toBeLessThan(20_000);
    }
  });

  test("splitting one text into many runs does not multiply the budget", () => {
    const run = "$\\def\\a{" + "x".repeat(80) + "}" + "\\a".repeat(100) + "$ ";
    const html = timed(() => renderItemContent(run.repeat(30), new Map()));
    expect(html.length).toBeLessThan(200_000);
  });

  test("a short answer that defines a macro is shown as typed", () => {
    for (const answer of [amplified, "\\def\\a{x}\\a", "\\let\\b\\frac"]) {
      expect(timed(() => renderShortTextAnswer(answer))).toStartWith('<span class="short-text-plain">');
    }
    expect(renderShortTextAnswer("\\frac{1}{2}")).toContain('class="katex"');
  });
});
