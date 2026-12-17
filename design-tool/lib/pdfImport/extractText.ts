import {
  MAX_PDF_PAGES,
  PdfTooManyPagesError,
  PdfTooMuchTextError,
  openPdf,
  yieldToServer,
} from "./openPdf";
import { MAX_EXTRACT_TEXT_CHARS } from "./types";

// Slice 42: text-layer PDF extraction via unpdf (pure JS, no native deps —
// the ADR 0013 lesson rules out headless-Chrome / native rasterization in
// this environment). Spike 2026-07-09: 66-page OSPI PDF → 170k chars in
// ~490ms. Image/scanned PDFs yield little text; looksScanned() detects
// that so the route can reject with a helpful message. OCR is deferred but
// a KNOWN future need (docs/phase-3-slices.md).

export interface ExtractedPdf {
  text: string;
  pageCount: number;
}

/**
 * The document's text, all pages merged and whitespace collapsed (what
 * unpdf's `extractText` with `mergePages` returns). Read here page by page
 * because that one starts every page at once and has no limit: the page count
 * is checked first (PdfTooManyPagesError), and the text as it arrives
 * (PdfTooMuchTextError).
 */
export async function extractPdfText(bytes: Uint8Array, signal?: AbortSignal): Promise<ExtractedPdf> {
  const pdf = await openPdf(bytes, {}, signal);
  try {
    const pageCount = pdf.numPages;
    if (pageCount > MAX_PDF_PAGES) throw new PdfTooManyPagesError(pageCount);
    const pages: string[] = [];
    let chars = 0;
    for (let p = 1; p <= pageCount; p++) {
      signal?.throwIfAborted();
      const page = await pdf.getPage(p);
      const reader = (page.streamTextContent() as ReadableStream<TextChunk>).getReader();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const item of value.items) {
          if (item.str == null) continue;
          text += item.str + (item.hasEOL ? "\n" : "");
        }
        if (chars + text.length > MAX_EXTRACT_TEXT_CHARS) {
          await reader.cancel(new Error("too much text")).catch(() => {});
          throw new PdfTooMuchTextError(`more than ${MAX_EXTRACT_TEXT_CHARS} characters`);
        }
      }
      chars += text.length;
      pages.push(text);
      page.cleanup();
      await yieldToServer();
    }
    return { text: pages.join("\n").replace(/\s+/g, " "), pageCount };
  } finally {
    await pdf.destroy();
  }
}

/** One piece of pdf.js's text stream; marked-content items have no `str`. */
interface TextChunk {
  items: { str?: string; hasEOL?: boolean }[];
}

// Below this many extracted characters per page we treat the PDF as
// scanned/image-only (no usable text layer). A prose test PDF runs
// thousands of chars/page; a scanned one runs ~0. 40 is a wide margin that
// still rejects near-empty text layers.
export const MIN_CHARS_PER_PAGE = 40;

export function looksScanned(text: string, pageCount: number): boolean {
  if (pageCount <= 0) return true;
  const nonWhitespace = text.replace(/\s+/g, "").length;
  return nonWhitespace / pageCount < MIN_CHARS_PER_PAGE;
}
