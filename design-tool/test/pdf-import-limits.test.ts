// Security scan group 8b: what one PDF may make the server hold or draw. Runs
// the real pdf.js on hand-built files whose size gives no hint of their cost.
import { describe, expect, test } from "bun:test";
import {
  DEFAULT_FIGURE_LIMITS,
  MAX_PATHS_PER_PAGE,
  MAX_PATH_PAIRS,
  VECTOR_RENDER_SCALE,
  extractPdfLayout,
  pageRenderScale,
  renderPagesForModel,
} from "../lib/pdfImport/extractFigures";
import { extractPdfText } from "../lib/pdfImport/extractText";
import {
  MAX_PAGE_RENDER_PIXELS,
  MAX_PDF_IMAGE_PIXELS,
  MAX_PDF_PAGES,
  PdfTooManyPagesError,
  PdfTooMuchTextError,
} from "../lib/pdfImport/openPdf";
import { MAX_EXTRACT_TEXT_CHARS } from "../lib/pdfImport/types";
import { makeMultiPageTextPdf, makeSharedPagesPdf } from "./helpers/pdf";

const LINE = "A line of question text that is long enough to read.";
const TEXT = `BT /F1 12 Tf 72 720 Td (${LINE}) Tj ET`;
const PICTURE = "q 200 0 0 200 72 300 cm /Im1 Do Q";

describe("pages and text", () => {
  test("a PDF over the page limit is refused before its pages are read", async () => {
    const at = await extractPdfText(makeSharedPagesPdf({ pages: MAX_PDF_PAGES, content: TEXT }));
    expect(at.pageCount).toBe(MAX_PDF_PAGES);
    const started = performance.now();
    const err = await extractPdfText(makeSharedPagesPdf({ pages: 5000, content: TEXT })).catch((e) => e);
    expect(err).toBeInstanceOf(PdfTooManyPagesError);
    expect((err as PdfTooManyPagesError).pageCount).toBe(5000);
    expect(performance.now() - started).toBeLessThan(5000);
  });

  test("text over the limit is refused, on one page or over several", async () => {
    const long = "word ".repeat(2000); // 10,000 characters
    // Tiny type: pdf.js leaves out text that runs off the page.
    const lines = (n: number) => `BT /F1 0.1 Tf 72 720 Td ${`(${long}) Tj 0 -10 Td `.repeat(n)} ET`;
    const block = lines(11);
    const under = await extractPdfText(makeSharedPagesPdf({ pages: 4, content: block }));
    expect(under.text.length).toBeGreaterThan(MAX_EXTRACT_TEXT_CHARS * 0.8);
    for (const pages of [5, 50]) {
      await expect(extractPdfText(makeSharedPagesPdf({ pages, content: block }))).rejects.toBeInstanceOf(PdfTooMuchTextError);
    }
    await expect(extractPdfText(makeSharedPagesPdf({ pages: 1, content: lines(60) }))).rejects.toBeInstanceOf(PdfTooMuchTextError);
  });

  test("the text is what unpdf's own merged extraction gives; the caller keeps its bytes", async () => {
    const { extractText } = await import("unpdf");
    const pdf = makeMultiPageTextPdf([["1. First  line", "a) two"], [], ["2. Last"]]);
    const size = pdf.byteLength;
    const { text, totalPages } = await extractText(pdf.slice(), { mergePages: true });
    expect(await extractPdfText(pdf)).toEqual({ text, pageCount: totalPages });
    expect(pdf.byteLength).toBe(size);
  });
});

describe("pictures and page drawings", () => {
  test("a picture over the pixel limit is left out; the text and the page image remain", async () => {
    const side = Math.sqrt(MAX_PDF_IMAGE_PIXELS);
    const big = makeSharedPagesPdf({ pages: 1, content: `${TEXT}\n${PICTURE}`, imagePx: side + 1 });
    const layout = await extractPdfLayout(big);
    expect(layout.textWithMarkers).toContain(LINE);
    expect(layout.figures.filter((f) => f.data_url !== null)).toEqual([]);
    expect(await renderPagesForModel(big)).toHaveLength(1);

    const ordinary = makeSharedPagesPdf({ pages: 1, content: `${TEXT}\n${PICTURE}`, imagePx: 1000 });
    const kept = (await extractPdfLayout(ordinary)).figures;
    expect(kept.map((f) => [f.width_px, f.omitted])).toEqual([[1000, undefined]]);
  });

  test("a page is drawn at 2x, and smaller only when it would pass the pixel limit", async () => {
    expect(pageRenderScale(612, 792)).toBe(VECTOR_RENDER_SCALE);
    expect(pageRenderScale(792, 1224)).toBe(VECTOR_RENDER_SCALE); // ledger
    for (const [w, h] of [[4000, 4000], [14_400, 14_400], [1, 1e9]] as const) {
      const s = pageRenderScale(w, h);
      expect(w * s * (h * s)).toBeLessThanOrEqual(MAX_PAGE_RENDER_PIXELS * 1.001);
    }
  });

  test("a chart on a very large page is still cropped from the right place", async () => {
    const bars = Array.from({ length: 10 }, (_, i) => `${400 + i * 60} 400 50 ${600 + i * 40} re f`).join("\n");
    const pdf = makeSharedPagesPdf({ pages: 1, content: `${TEXT}\n0 0 1 rg\n${bars}`, size: [4000, 4000] });
    const { figures } = await extractPdfLayout(pdf);
    expect(figures).toHaveLength(1);
    const [x0, y0, x1, y1] = figures[0]!.bbox;
    const s = pageRenderScale(4000, 4000);
    // The crop has 4 pt of margin on each side.
    expect(Math.abs(figures[0]!.width_px - (x1 - x0 + 8) * s)).toBeLessThan(2);
    expect(Math.abs(figures[0]!.height_px - (y1 - y0 + 8) * s)).toBeLessThan(2);
    expect(figures[0]!.data_url).not.toBeNull();
  });

  test("one picture painted many times on a page is encoded alike each time", async () => {
    const paints = [0, 1, 2].map((i) => `q 100 0 0 100 72 ${100 + i * 150} cm /Im1 Do Q`).join("\n");
    const pdf = makeSharedPagesPdf({ pages: 1, content: `${TEXT}\n${paints}`, imagePx: 300 });
    const { figures } = await extractPdfLayout(pdf, { ...DEFAULT_FIGURE_LIMITS });
    expect(figures).toHaveLength(3);
    expect(new Set(figures.map((f) => f.data_url)).size).toBe(1);
    expect(figures[0]!.data_url).not.toBeNull();
  });

  test("dense drawings on many pages cost charts, not text", async () => {
    const paths = Array.from({ length: MAX_PATHS_PER_PAGE }, (_, i) => `${(i * 37) % 580} ${(i * 91) % 700} 1 1 re f`).join("\n");
    const pages = Math.floor(MAX_PATH_PAIRS / MAX_PATHS_PER_PAGE ** 2) + 3;
    const layout = await extractPdfLayout(makeSharedPagesPdf({ pages, content: `${TEXT}\n0 0 1 rg\n${paths}` }));
    expect(layout.pages).toHaveLength(pages);
    const texts = layout.textWithMarkers.split("\n\n");
    // The last page is past the budget: not clustered, so its text is whole.
    expect(texts.at(-1)).toContain(LINE);
    expect(layout.figures.some((f) => f.page === pages)).toBe(false);
  });
});
