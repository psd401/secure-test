import { getDocumentProxy } from "unpdf";

// Security scan group 8b: what an uploaded PDF may make the server hold or draw. The file's size says little
// about either: a blank 6,000 × 6,000 picture is 100 KB in the file and over
// 100 MB once decoded, and thousands of pages can share one page's content.

/** Pages a PDF with a text layer may have. Scans have their own, lower cap
 * (MAX_OCR_PAGES). */
export const MAX_PDF_PAGES = 100;
/** A picture with more pixels than this is not decoded: pdf.js leaves it out
 * and the page's text still reads. Most phone photos are 12 megapixels. */
export const MAX_PDF_IMAGE_PIXELS = 4096 * 4096;
/** A page drawn to crop its charts from stays under this many pixels: more
 * than a ledger-size page at VECTOR_RENDER_SCALE. */
export const MAX_PAGE_RENDER_PIXELS = 8_000_000;

/** The PDF has more pages than one import reads. */
export class PdfTooManyPagesError extends Error {
  constructor(readonly pageCount: number) {
    super(`the PDF has ${pageCount} pages; the limit is ${MAX_PDF_PAGES}`);
  }
}

/** The PDF has more text than one import reads. */
export class PdfTooMuchTextError extends Error {}

export type PdfDocument = Awaited<ReturnType<typeof getDocumentProxy>>;

/** Every PDF the server opens goes through here, so each one has the picture
 * limit. pdf.js TRANSFERS the buffer it is handed (the caller's array would be
 * left empty), so it gets a copy. When `signal` aborts the document is closed,
 * which stops pdf.js part way through a page. */
export async function openPdf(
  bytes: Uint8Array,
  options: Parameters<typeof getDocumentProxy>[1] = {},
  signal?: AbortSignal,
): Promise<PdfDocument> {
  const doc = await getDocumentProxy(bytes.slice(), { maxImageSize: MAX_PDF_IMAGE_PIXELS, ...options });
  const close = () => void doc.destroy().catch(() => {});
  if (signal?.aborted) {
    close();
    throw signal.reason;
  }
  signal?.addEventListener("abort", close, { once: true });
  return doc;
}

/** Lets other requests run between two pages of a long document. */
export const yieldToServer = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
