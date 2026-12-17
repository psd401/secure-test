// Security scan group 8a, slice 2: the picture references in imported text are
// found in one pass, with the same matches as the patterns they replace, and a
// file may not carry longer question text than the editor saves. Pure; no DB.
import { describe, expect, test } from "bun:test";
import type { ItemBundle } from "@secure-test/schema";
import { overlongItemText } from "../lib/api/importBody";
import { rewriteAssetRefs } from "../lib/api/importBundle";
import { plainText } from "../lib/feedback/buildFeedback";
import { ASSET_REF_ONE_RE, replaceAssetMarkdown, stripAssetImages } from "../lib/items/extractAssetRefs";

const A = "11111111-1111-4111-8111-111111111111";
const B = "ABCDEF22-2222-4222-8222-222222222222";
const NEW_A = "99999999-9999-4999-8999-999999999999";
const remap = new Map([[A, NEW_A]]);

// The patterns as they were.
const oldRewrite = (text: string) =>
  text.replace(
    /(!\[[^\]]*\]\(asset:)([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\))/gi,
    (whole, head, id, tail) => (remap.has(id.toLowerCase()) ? `${head}${remap.get(id.toLowerCase())}${tail}` : whole),
  );
const oldImages = (text: string) => text.replace(/!\[([^\]]*)\]\(asset:[^)]*\)/gi, (_m, alt: string) => `<${alt}>`);
const oldLinks = (text: string) => text.replace(/!?\[([^\]]*)\]\(asset:[^)]*\)/gi, (_m, alt: string) => `<${alt}>`);
const oldStrip = (text: string) => {
  for (let current = text; ; ) {
    const next = current
      .replace(/!?\[[^\]]*\]\(asset:[^)]*\)/gi, "")
      .replace(new RegExp(ASSET_REF_ONE_RE.source, "gi"), "");
    if (next === current) return next;
    current = next;
  }
};

/** Fixed-seed strings built from the pieces the patterns care about. */
function samples(count: number): string[] {
  let seed = 7;
  const next = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % n; // the low bits repeat too soon
  };
  const pieces = ["!", "[", "]", "(", ")", "![", "](asset:", "](ASSET:", `](asset:${A})`, `](asset:${B})`, "asset:", A, "x", " ", "\n", "!!["];
  return Array.from({ length: count }, () =>
    Array.from({ length: 1 + next(14) }, () => pieces[next(pieces.length)]!).join(""),
  );
}

function quickly<T>(work: () => T): T {
  const t = performance.now();
  const out = work();
  expect(performance.now() - t).toBeLessThan(5000); // ms: generous for a loaded CI runner
  return out;
}

describe("picture references, found in one pass", () => {
  test("the same matches as the patterns they replace", () => {
    let hits = 0;
    for (const text of samples(20_000)) {
      expect(rewriteAssetRefs(text, remap)).toBe(oldRewrite(text));
      expect(replaceAssetMarkdown(text, (alt) => `<${alt}>`)).toBe(oldImages(text));
      expect(replaceAssetMarkdown(text, (alt) => `<${alt}>`, { links: true })).toBe(oldLinks(text));
      expect(stripAssetImages(text)).toBe(oldStrip(text));
      if (oldRewrite(text) !== text) hits++;
    }
    expect(hits).toBeGreaterThan(100);
  });

  test("feedback text: a picture reads as its alt text, or [image]", () => {
    expect(plainText(`See ![ a map ](asset:${A}) and ![](asset:${A}).`)).toBe("See a map and [image].");
    expect(plainText("$5 [a](b) ![c](d)")).toBe("$5 [a](b) ![c](d)");
  });

  test("long runs of unfinished references are read quickly", () => {
    for (const text of ["![".repeat(1_000_000), "![](asset:".repeat(200_000), "](asset:".repeat(200_000), "![x](asset:1)".repeat(100_000)]) {
      quickly(() => rewriteAssetRefs(text, remap));
      quickly(() => plainText(text));
      quickly(() => replaceAssetMarkdown(text, () => "", { links: true }));
    }
    // At the instructions' own limit, one token nested in the next.
    quickly(() => stripAssetImages("asset:".repeat(470) + A.repeat(470)));
    quickly(() => stripAssetImages("![".repeat(10_000)));
  });
});

describe("question text longer than the editor saves", () => {
  const bundle = (...items: unknown[]) => ({ test_id: "t", title: "t", items }) as unknown as ItemBundle;

  test("a stem to 10,000 characters and any other text to 2,000", () => {
    const long = "x".repeat(2000);
    const choices = (text: string) => [{ id: "a", text }, { id: "b", text: "B" }];
    const mc = (stem: string, text: string) => ({ id: "q", type: "multiple_choice_single", stem, choices: choices(text) });
    expect(overlongItemText(bundle(mc("x".repeat(10_000), long)))).toBeNull();
    expect(overlongItemText(bundle(mc("x".repeat(10_001), "A")))!.path).toEqual(["items", 0, "stem"]);
    expect(overlongItemText(bundle(mc("Q", "A"), mc("Q", `${long}x`)))).toEqual({
      path: ["items", 1, "choices", 0, "text"],
      message: "question 2 has text longer than 2,000 characters",
    });
    expect(
      overlongItemText(bundle({ id: "q", type: "match", stem: "Q", pairs: [{ id: "p", left: "L", right: `${long}x` }] }))!.path,
    ).toEqual(["items", 0, "pairs", 0, "right"]);
    expect(
      overlongItemText(bundle({ id: "q", type: "table", stem: "Q", cell_keys: { r1: { c1: `${long}x` } } }))!.path,
    ).toEqual(["items", 0, "cell_keys", "r1", "c1"]);
  });
});
