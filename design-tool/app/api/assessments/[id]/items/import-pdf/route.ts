import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { extractPdfText, looksScanned } from "@/lib/pdfImport/extractText";
import {
  IMPORT_AI_TIMEOUT_MS,
  ImportReadTimeoutError,
  startReading,
  takeImportPlace,
  type Reading,
} from "@/lib/pdfImport/importGate";
import { MAX_PDF_PAGES, PdfTooManyPagesError, PdfTooMuchTextError } from "@/lib/pdfImport/openPdf";
import {
  DEFAULT_FIGURE_LIMITS,
  extractPdfLayout,
  pageImagesWanted,
  renderPagesForModel,
  type PdfFigure,
} from "@/lib/pdfImport/extractFigures";
import { getPdfExtractorProvider } from "@/lib/pdfImport/provider";
import {
  MAX_OCR_BYTES,
  MAX_OCR_PAGES,
  PdfExtractError,
  adjacencyFallback,
  countNumberedItems,
  dropPrintCopies,
  fillBlankTableHeadings,
  flagShortenedSources,
  formsReport,
  keyFiguresFromText,
  normalizePdfCandidate,
  numberingReport,
  proposalScreenText,
  readSourceNumbers,
  readCandidateChanges,
  validatePdfCandidates,
  validateProposedSets,
  withoutKeyFigures,
} from "@/lib/pdfImport/extractCore";
import { locateCandidates, type PageSize, type QuestionAnchor } from "@/lib/pdfImport/regions";
import { normalizeProposalMath } from "@/lib/ai/mathNormalize";
import { PdfExtractRequest, type PdfExtractResult } from "@/lib/pdfImport/types";
import { runGuarded, type GuardedOutcome } from "@/lib/safeguarding/guard";
import { requireDraft } from "@/lib/api/requireDraft";
import { requireStaff } from "@/lib/api/requireSession";
import type { SessionPayload } from "@/lib/auth/session";
import { UUID_RE } from "@/lib/uuid";
import { authorizeAssessment } from "@/lib/api/access";
import { MAX_UPLOAD_BYTES, allowedUploadFor } from "@/lib/ai/documentUpload";
import { DocxReadError, DocxTooLargeError, readDocx } from "@/lib/docxImport/readDocx";
import type { WordDocument } from "@/lib/docxImport/document";
import { isNewAuthoringEnabled } from "@/lib/authoring/flag";
import { FORM_OVERHEAD_BYTES, readFormDataWithin } from "@/lib/api/jsonBody";
import {
  NDJSON_CONTENT_TYPE,
  encodeImportEvent,
  wantsImportStream,
  type ImportEvent,
  type ImportStepDetail,
  type ImportStepEvent,
  type ImportStepId,
  type ImportStepState,
} from "@/lib/pdfImport/progress";

interface RouteContext {
  params: Promise<{ id: string }>;
}

// 2026-09-01 (ERAS exam, prod): a provider throw used to escape the handler
// as an empty-body 500, and the panel rendered the resulting JSON-parse
// TypeError. Every extraction failure now maps to a structured body with a
// teacher-facing hint; `detail` carries the underlying message for staff.
// Phase 7 slice B: `noun` is "Word document" on the Word path; "PDF" keeps
// every PDF hint as it was.
function extractionFailure(err: unknown, noun = "PDF") {
  if (err instanceof PdfExtractError && err.code === "truncated") {
    return outcome(
      {
        ok: false,
        error: "pdf_extract_truncated",
        hint:
          "This document has more items than one extraction can return. " +
          (noun === "PDF"
            ? "Split the PDF into parts of about 6–8 pages and import each part."
            : `Split the ${noun} into smaller parts and import each part.`),
        detail: err.message,
      },
      { status: 422 },
    );
  }
  if (err instanceof PdfExtractError && err.code === "refused") {
    return outcome(
      {
        ok: false,
        error: "pdf_extract_refused",
        hint:
          `The AI extractor declined to read this ${noun}. Trying again will not ` +
          "change that; import the items by CSV or add them by hand.",
        detail: err.message,
      },
      { status: 422 },
    );
  }
  if (err instanceof PdfExtractError) {
    return outcome(
      {
        ok: false,
        error: "pdf_extract_invalid_output",
        hint:
          `The AI extractor did not return an item list for this ${noun}. Try ` +
          "again; if it repeats, split the document or import the items by CSV.",
        detail: err.message,
      },
      { status: 422 },
    );
  }
  console.error("pdf-import: extraction failed", err);
  if (err instanceof Error && err.message.startsWith("bedrock_timeout")) {
    return outcome(
      {
        ok: false,
        error: "pdf_extract_timeout",
        hint:
          `The AI extractor took more than ${IMPORT_AI_TIMEOUT_MS / 60_000} minutes on this ${noun}, so the ` +
          "import stopped. Try again; if it repeats, split the document.",
        detail: err.message,
      },
      { status: 504 },
    );
  }
  return outcome(
    {
      ok: false,
      error: "pdf_extract_failed",
      hint: `The AI extractor could not process this ${noun} right now. Try again in a minute.`,
      detail: err instanceof Error ? err.message : String(err),
    },
    { status: 502 },
  );
}

// Text-layer PDFs are small teacher documents; 25 MiB is generous.
const MAX_BYTES = 25 * 1024 * 1024;

// Slice 42: extract candidate items from an uploaded text-layer PDF. This
// endpoint WRITES NOTHING — it returns proposals the teacher reviews and
// edits, then adds via the normal item-create path (propose-then-edit,
// like AI item gen). Slice 44 (ADR 0015): scanned/image PDFs are no longer
// rejected — the raw PDF rides to the provider as a Converse document
// block and the model reads the pages visually (capped at MAX_OCR_PAGES /
// MAX_OCR_BYTES). The extraction is guardrail-wrapped (surface
// "pdf-import"): extracted text checked before the model runs (skipped on
// the scanned branch, where no pre-model text exists), proposed stems
// after.
export async function POST(req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }

  const ct = req.headers.get("content-type") ?? "";
  if (!ct.includes("multipart/form-data")) {
    return NextResponse.json(
      { ok: false, error: "expected_multipart" },
      { status: 400 },
    );
  }

  const db = getDb();
  const access = await authorizeAssessment(db, auth.session, id, "edit", "write");
  if (!access.ok) return access.response;
  const assessment = access.assessment;
  const draftGuard = requireDraft(assessment);
  if (draftGuard) return draftGuard;

  // Scan group 8b: a place is taken before the upload is read, and given
  // back when the import ends, however it ends.
  const place = takeImportPlace(auth.session.sub);
  if (!place.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: "import_busy",
        hint:
          place.reason === "yours"
            ? "You already have imports running. Wait for one to finish, then try again."
            : "Many documents are being imported right now. Try again in a minute.",
      },
      { status: 429, headers: { "retry-after": "60" } },
    );
  }
  let streaming = false;
  try {
    const res = await importUpload(req, auth.session, place.release);
    streaming = (res.headers.get("content-type") ?? "").includes(NDJSON_CONTENT_TYPE);
    return res;
  } finally {
    // A streamed import goes on after this returns and gives its place back.
    if (!streaming) place.release();
  }
}

/** The upload read and checked, then the import itself. */
async function importUpload(
  req: Request,
  session: SessionPayload,
  release: () => void,
): Promise<Response> {
  const db = getDb();
  let file: File;
  try {
    // SEC-08: capped while it is read, not after (readFormDataWithin).
    const form = await readFormDataWithin(req, MAX_BYTES + FORM_OVERHEAD_BYTES);
    if (!form) {
      return NextResponse.json(
        { ok: false, error: "file_too_large", limit: MAX_BYTES },
        { status: 413 },
      );
    }
    const candidate = form.get("file");
    if (!(candidate instanceof File)) {
      return NextResponse.json({ ok: false, error: "missing_file" }, { status: 400 });
    }
    file = candidate;
  } catch {
    return NextResponse.json({ ok: false, error: "form_parse_failed" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { ok: false, error: "file_too_large", limit: MAX_BYTES },
      { status: 413 },
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  // Editor redesign Phase 7 slice B (R-10): with the R-12 flag on, a Word
  // document (.docx, recognised by documentUpload's own type table) takes
  // the same pipeline. Its text is read here (lib/docxImport) and goes to the
  // model on the text path, so the guardrail's input stage screens it and
  // the numbers the model reports are the list numbers the review finds.
  // Flag off, a .docx falls through to the PDF reader and is refused as
  // before.
  const word =
    allowedUploadFor(file)?.ext === "docx" && (await isNewAuthoringEnabled(db, session));
  // The cap every other document upload has (rubric, batch generation).
  if (word && file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      {
        ok: false,
        error: "file_too_large",
        limit: MAX_UPLOAD_BYTES,
        hint:
          "Word documents are limited to 5 MB here. Pictures make a document " +
          "large: save a copy without them, or split the document.",
      },
      { status: 413 },
    );
  }

  // A1 (2026-11-17): everything above answers at once, as before. From here
  // the import runs in `runImport`; a request that sends
  // `Accept: application/x-ndjson` (the import panel) gets each step as it
  // happens and then the same body, and any other request gets the one JSON
  // body it always did.
  const job = { bytes, word, fileName: file.name, ownerSub: session.sub };
  if (!wantsImportStream(req.headers.get("accept"))) {
    const result = await runImport({ ...job, signal: req.signal }, () => {});
    return NextResponse.json(result.body, { status: result.status });
  }
  return streamImport(job, req.signal, release);
}

interface ImportJob {
  bytes: Uint8Array;
  word: boolean;
  fileName: string;
  ownerSub: string;
  /** Aborts when the teacher leaves: an import writes nothing, so there is
   * nothing to finish for. */
  signal: AbortSignal;
}

/** A finished import: the status and body the JSON form answers with. */
interface Outcome {
  status: number;
  body: Record<string, unknown>;
}

/** The same call shape as `NextResponse.json`, so every answer below reads
 * as it did before the import learned to stream. */
function outcome(body: Record<string, unknown>, init?: { status: number }): Outcome {
  return { status: init?.status ?? 200, body };
}

function step(
  id: ImportStepId,
  state: ImportStepState,
  detail?: ImportStepDetail,
): ImportStepEvent {
  return { type: "step", step: id, state, ...(detail ? { detail } : {}) };
}

/** The streamed form: one NDJSON line per step, then the result or error. */
function streamImport(
  upload: Omit<ImportJob, "signal">,
  requestSignal: AbortSignal,
  release: () => void,
): Response {
  // Either can be the one that says the teacher closed the page.
  const closed = new AbortController();
  const job: ImportJob = { ...upload, signal: AbortSignal.any([requestSignal, closed.signal]) };
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (event: ImportEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(encodeImportEvent(event)));
        } catch {
          // The teacher closed the page.
          open = false;
          closed.abort();
        }
      };
      try {
        const result = await runImport(job, send);
        send(
          result.status < 400
            ? { type: "result", ...result.body }
            : { type: "error", status: result.status, ...result.body },
        );
      } catch (err) {
        if (job.signal.aborted) {
          console.info("pdf-import: stopped, the page was closed");
          return;
        }
        console.error("pdf-import: import failed", err);
        send({
          type: "error",
          status: 500,
          ok: false,
          error: "import_failed",
          hint: "The import stopped unexpectedly. Try again in a minute.",
        });
      } finally {
        release();
        if (open) {
          open = false;
          try {
            controller.close();
          } catch {
            // Already closed by the client.
          }
        }
      }
    },
    cancel() {
      closed.abort();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": `${NDJSON_CONTENT_TYPE}; charset=utf-8`,
      // `no-transform` also keeps the server's gzip from holding the lines
      // back until the end (it skips no-transform responses).
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
    },
  });
}

async function runImport(
  job: ImportJob,
  emit: (event: ImportStepEvent) => void,
): Promise<Outcome> {
  emit(step("read", "active"));
  // One document is read at a time; the AI step is not part of the turn.
  const reading = await startReading(job.signal);
  try {
    return await importDocument(job, emit, reading);
  } catch (err) {
    if (!(err instanceof ImportReadTimeoutError)) throw err;
    console.warn("pdf-import: the document took too long to read");
    return outcome(
      {
        ok: false,
        error: "import_read_timeout",
        hint: "This document took too long to read. Split it into smaller parts and import each part.",
      },
      { status: 422 },
    );
  } finally {
    reading.end();
  }
}

/** Whether a reading step failed because the import was stopped, rather than
 * because of the document. */
function stopped(err: unknown, signal: AbortSignal): boolean {
  return signal.aborted || err instanceof ImportReadTimeoutError;
}

async function importDocument(
  job: ImportJob,
  emit: (event: ImportStepEvent) => void,
  reading: Reading,
): Promise<Outcome> {
  const { bytes, word, fileName, ownerSub, signal } = job;
  let wordDoc: WordDocument | null = null;
  let extracted;
  if (word) {
    try {
      wordDoc = readDocx(bytes);
    } catch (err) {
      if (err instanceof DocxTooLargeError) {
        return outcome(
          {
            ok: false,
            error: "docx_too_large",
            hint:
              "This Word document is longer than one import can read. Split it " +
              "into smaller documents and import each one.",
          },
          { status: 413 },
        );
      }
      if (!(err instanceof DocxReadError)) console.warn("pdf-import: docx read failed", err);
      return outcome(
        {
          ok: false,
          error: "docx_parse_failed",
          hint:
            "This Word document could not be read. Open it in Word or Google " +
            "Docs and save (or download) it again as .docx.",
        },
        { status: 400 },
      );
    }
    extracted = { text: wordDoc.text, pageCount: 1 };
  } else {
    try {
      extracted = await reading.read((s) => extractPdfText(bytes, s));
    } catch (err) {
      if (stopped(err, signal)) throw err;
      if (err instanceof PdfTooManyPagesError) {
        return outcome(
          {
            ok: false,
            error: "pdf_too_many_pages",
            limit: MAX_PDF_PAGES,
            hint:
              `This PDF has ${err.pageCount.toLocaleString("en-US")} pages. One import reads up to ` +
              `${MAX_PDF_PAGES} (${MAX_OCR_PAGES} for a scan). Split the document or import in parts.`,
          },
          { status: 422 },
        );
      }
      if (err instanceof PdfTooMuchTextError) {
        return outcome(
          {
            ok: false,
            error: "text_too_large_or_empty",
            hint: "This PDF has more text than one import can read. Split the document or import in parts.",
          },
          { status: 400 },
        );
      }
      return outcome(
        { ok: false, error: "pdf_parse_failed" },
        { status: 400 },
      );
    }
  }
  const noun = word ? "Word document" : "PDF";

  const scanned = !word && looksScanned(extracted.text, extracted.pageCount);
  emit(step("read", "done", word ? { word: true } : { pages: extracted.pageCount, scanned }));
  if (scanned) {
    if (extracted.pageCount > MAX_OCR_PAGES) {
      return outcome(
        {
          ok: false,
          error: "pdf_too_many_pages",
          limit: MAX_OCR_PAGES,
          hint:
            `Scanned PDFs are read by AI OCR, capped at ${MAX_OCR_PAGES} pages. ` +
            "Split the document or import in parts.",
        },
        { status: 422 },
      );
    }
    if (bytes.byteLength > MAX_OCR_BYTES) {
      return outcome(
        {
          ok: false,
          error: "pdf_too_large_for_ocr",
          limit: MAX_OCR_BYTES,
          hint:
            "Scanned PDFs are limited to 10 MB for AI OCR. Reduce the scan " +
            "resolution or split the document.",
        },
        { status: 413 },
      );
    }
  }

  // E5 slice 4: on the text path the model reads the page text with a
  // `[FIGURE n]` marker where each raster figure sits, and the figures ride
  // the response as data URLs (assets only when the teacher adds a set —
  // extraction writes nothing). Scanned PDFs have no text layer to walk.
  let figures: PdfFigure[] = [];
  let modelText = extracted.text;
  // Editor redesign Phase 7 slice A (R-8): page sizes and numbered lines,
  // for placing each proposal on its page in the import review.
  let pages: PageSize[] = [];
  let anchors: QuestionAnchor[] = [];
  if (wordDoc) {
    // A Word document has no pages: its blocks are measured on one
    // pseudo-page (lib/docxImport/document.ts WORD_BLOCK_UNIT), and its
    // pictures are not imported (the panel says how many).
    pages = wordDoc.pages;
    anchors = wordDoc.anchors;
  } else if (!scanned) {
    emit(step("figures", "active"));
    try {
      const layout = await reading.read((s) => extractPdfLayout(bytes, { ...DEFAULT_FIGURE_LIMITS, signal: s }));
      figures = layout.figures;
      pages = layout.pages;
      anchors = layout.anchors;
      if (layout.textWithMarkers.trim().length > 0) modelText = layout.textWithMarkers;
    } catch (err) {
      if (stopped(err, signal)) throw err;
      // A figure walk that fails must not cost the teacher the import:
      // fall back to the flat text, no figures.
      console.warn("pdf-import: figure extraction failed", err instanceof Error ? err.message : err);
    }
  }

  // PDF-import slice 3: the pages as images, so the model sees the layout.
  // On by default since slice 3c (James, 2026-10-25); PDF_IMPORT_PAGE_IMAGES=0
  // turns it off. A document over the page cap, or one that will not
  // render, goes as text alone.
  const pageImages =
    !word && pageImagesWanted(scanned)
      ? await reading.read((s) => renderPagesForModel(bytes, undefined, s))
      : null;
  reading.end();
  // A Word document's pictures are not imported and a scan has no figures
  // to walk, so for those the step does not apply.
  emit(
    word || scanned
      ? step("figures", "skipped")
      : step("figures", "done", { figures: figures.length }),
  );
  // E8: the document's own numbering, counted before the model runs so the
  // teacher sees what to expect. Counted on the text the model reads (after
  // the figure walk), so it is the same number the check at the end uses.
  // A scan has no text layer to count.
  const numberedItems = scanned ? null : countNumberedItems(modelText);
  emit(scanned ? step("numbering", "skipped") : step("numbering", "done", { expected: numberedItems }));
  const reqBody = PdfExtractRequest.safeParse({
    text: modelText,
    page_count: extracted.pageCount,
    ...(scanned ? { scanned_pdf: bytes, file_name: fileName } : {}),
    ...(pageImages ? { page_images: pageImages } : {}),
  });
  if (!reqBody.success) {
    return outcome(
      {
        ok: false,
        error: "text_too_large_or_empty",
        ...(word ? { hint: "This Word document has no text to import, or more than one import can read." } : {}),
      },
      { status: 400 },
    );
  }

  const provider = getPdfExtractorProvider();
  let guarded: GuardedOutcome<PdfExtractResult>;
  emit(step("ai", "active"));
  try {
    guarded = await runGuarded({
    surface: "pdf-import",
    ownerSub,
    // Scanned branch: no pre-model text exists to screen, so the input
    // stage is skipped (ADR 0015); the output stage below still runs.
    ...(scanned ? {} : { inputText: reqBody.data.text }),
    // 2026-10-25: the guardrail's PROMPT_ATTACK filter (HIGH / BLOCK) reads
    // ordinary test directions ("Answer all questions. Show your work.") as
    // injection, so an enforced input check refused real teacher PDFs. The
    // hit is recorded as "flag"; the output check below still blocks, the
    // prompt fences the text as data, and the teacher reviews every proposal.
    inputMode: "record",
    // A1: the model's part ends here; the output screen runs next.
    run: async () => {
      const r = await provider.extract(reqBody.data, ownerSub, signal);
      emit(step("ai", "done", { proposed: r.candidates.length }));
      emit(step("safety", "active"));
      return r;
    },
    // Every string the model proposed — stems, choices, pairs, blank
    // options and keys, answers, table labels, stimuli and sources. With
    // the input check record-only (above), this is the one enforced gate,
    // so it reads the whole proposal rather than stems alone (PR #108
    // review).
    outputText: (r) => proposalScreenText([r.candidates, r.proposed_sets ?? []]),
    });
  } catch (err) {
    signal.throwIfAborted();
    return extractionFailure(err, noun);
  }
  if (!guarded.ok) {
    return outcome(
      {
        ok: false,
        error: "blocked_by_guardrail",
        stage: guarded.stage,
        // The panel shows `hint` in place of the code. The input check only
        // records on this surface, so it is the AI's proposed questions
        // that were stopped, not the teacher's PDF.
        hint: `The AI safety filter stopped the questions proposed from this ${noun}. Add these items by hand, or try importing a smaller part of the document.`,
      },
      { status: 422 },
    );
  }
  emit(step("safety", "done"));
  emit(step("checks", "active"));

  // PDF-import fixes (2026-10-25): a form printed twice on one page comes
  // back twice; the repeat is dropped before anything else reads the list.
  const printCopies = dropPrintCopies(guarded.result.candidates, guarded.result.proposed_sets ?? []);
  // And a table's blank printed headings get a name (the write schema
  // refuses an empty label), reported on the card.
  const rawCandidates = fillBlankTableHeadings(printCopies.candidates);

  // E14: figures.length is 0 on every scan, which turns on the
  // `[FIGURE n]` strip — a marker there points at nothing.
  const { candidates, rejected, truncated } = validatePdfCandidates(
    rawCandidates,
    { figureCount: figures.length },
  );
  // E8 (2026-09-01): compare the document's own numbering with what came
  // back so a teacher learns which questions to author by hand. Scanned
  // PDFs have no text layer to count.
  // The list before print copies were dropped: a copy's printed numbers
  // were found, so they are not "missing".
  const numbering = numberingReport(
    numberedItems,
    guarded.result.candidates,
  );
  // E5 slice 3: the model's sets, remapped from raw to validated candidate
  // indexes (a rejected candidate just leaves its set), then the adjacency
  // rule for figures the model did not place — a set of one on the first
  // numbered question below the figure. The teacher confirms every pairing
  // in the panel before anything is written.
  const rejectedIdx = new Set(rejected.map((r) => r.index));
  const rawToValid = new Map<number, number>();
  let valid = 0;
  for (let i = 0; i < Math.min(rawCandidates.length, candidates.length + rejected.length); i++) {
    if (!rejectedIdx.has(i)) rawToValid.set(i, valid++);
  }
  const setValidation = validateProposedSets(printCopies.proposedSets, rawToValid, figures.length);
  const rawSourceNumbers = readSourceNumbers(rawCandidates);
  const validSourceNumbers = [...rawToValid.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([rawIndex]) => rawSourceNumbers[rawIndex] ?? []);
  // Beta feedback 2026-10-07: per validated candidate, what the model
  // changed from the printed text; the card flags it in blue.
  const rawChanges = readCandidateChanges(rawCandidates);
  const changes = [...rawToValid.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([rawIndex]) => rawChanges[rawIndex] ?? []);
  // Import fixes slice 2: the answer key's own drawings (a sample answer
  // under "Responses vary.") go in no set, so no student sees the answer.
  // A scan has no text to read the cue from (and no figures).
  const keyFigures = new Set(scanned ? [] : keyFiguresFromText(modelText));
  // And blank answer areas (an empty graph grid, a table to fill): where the
  // answer goes, never a picture above the question. And a drawing with two
  // prose lines inside (`text_inside`: an instructions box or a chart — the
  // import cannot tell): its text is already in the questions' text, so it
  // is not added as a picture unless the teacher chooses to.
  const neverShown = new Set([
    ...keyFigures,
    ...figures.filter((f) => f.answer_area || f.text_inside).map((f) => f.n),
  ]);
  const modelSets = withoutKeyFigures(setValidation.sets, neverShown);
  const proposed_sets = [
    ...modelSets,
    ...(scanned
      ? []
      : adjacencyFallback(
          figures.length,
          modelText,
          validSourceNumbers,
          modelSets,
          new Set(figures.filter((f) => f.beside).map((f) => f.n)),
          neverShown,
        )),
    // Multi-source stimulus slice 3: the model tends to abbreviate long
    // verbatim text, so compare each returned source with the document's own
    // span under the same heading. The scanned path has no text to compare.
  ].map((s) =>
    scanned || s.sources.length === 0
      ? s
      : { ...s, sources: flagShortenedSources(modelText, s.sources) },
  );
  // E9: several forms in one PDF, from the numbering restarting at 1 (any
  // path — the model reports printed numbers on a scan too) or, failing
  // that, "Form A / Form B" labels in the text layer.
  const forms = formsReport(validSourceNumbers, scanned ? null : modelText);

  // Editor redesign Phase 7 slice A (R-8): what the side-by-side review
  // needs. Placed over the raw list (document order), then split between
  // the validated candidates and the refused ones. A scan has no anchors,
  // so every region is null and the panel says so.
  const rawRegions = locateCandidates(rawSourceNumbers, anchors, pages);
  const validRaw = [...rawToValid.entries()].sort((a, b) => a[1] - b[1]).map(([rawIndex]) => rawIndex);
  const rawType = (i: number): string | null => {
    const t = (rawCandidates[i] as { type?: unknown } | null)?.type;
    return typeof t === "string" ? t : null;
  };
  // A proposal the item schema refused, as text the teacher can turn into
  // a question of a type they choose ("can't convert"). The same
  // normalisation the valid ones get; the whole raw proposal already passed
  // the output screen above.
  const unconverted = rejected.map((r) => {
    const norm = normalizeProposalMath(
      normalizePdfCandidate(rawCandidates[r.index], { figureCount: figures.length }),
    ) as { stem?: unknown; choices?: unknown } | null;
    const choices = Array.isArray(norm?.choices) ? norm.choices : [];
    return {
      index: r.index,
      type: rawType(r.index),
      stem: typeof norm?.stem === "string" ? norm.stem.slice(0, 5000) : "",
      choices: choices
        .slice(0, 26)
        .map((c) => (typeof c === "string" ? c : (c as { text?: unknown } | null)?.text))
        .filter((t): t is string => typeof t === "string")
        .map((t) => t.slice(0, 1000)),
      errors: r.errors,
      source_numbers: rawSourceNumbers[r.index] ?? [],
      region: rawRegions[r.index] ?? null,
    };
  });

  emit(
    step("checks", "done", {
      expected: numbering.numbered_items,
      found:
        numbering.missing_numbers && numbering.numbered_items
          ? numbering.numbered_items - numbering.missing_numbers.length
          : candidates.length,
      missing: numbering.missing_numbers,
    }),
  );
  return outcome({
    ok: true,
    page_count: extracted.pageCount,
    extracted_chars: extracted.text.length,
    ocr_used: scanned,
    candidates,
    // Review fix (2026-08-14): surface WHY candidates were rejected — a
    // keyless PDF rejects every MC/short_text candidate (the model is told
    // to omit answer keys it can't find, but items require them), and
    // without the per-candidate errors the teacher just saw "N skipped".
    rejected,
    rejected_count: rejected.length,
    // Aligned with `candidates`: [] for an item printed as is.
    changes,
    truncated,
    // Repeated questions (a form printed twice) left out of `candidates`.
    print_copies_dropped: printCopies.dropped,
    ...numbering,
    // E5 slice 4: every raster figure above MIN_FIGURE_PT, in document order,
    // with its page and (unless omitted for size) a PNG data URL.
    // Slice 2: `answer_key: true` on the key's own drawings; the panel
    // labels them and offers no way to put one with a question.
    figures: figures.map((f) => (keyFigures.has(f.n) ? { ...f, answer_key: true } : f)),
    figure_count: figures.length,
    // E5 slice 3: sets over validated candidate indexes; `source` says
    // whether the model paired them or the adjacency rule did.
    proposed_sets,
    rejected_sets: setValidation.rejected,
    // E9: null, or { count, groups (validated indexes per form) | null, source }.
    forms,
    // Editor redesign Phase 7 slice A (R-8), aligned with `candidates`: the
    // printed numbers each claims, where it sits on the PDF
    // (lib/pdfImport/regions.ts; null when not found), and the type the AI
    // proposed when the import's own rules changed it.
    source_numbers: validSourceNumbers,
    regions: validRaw.map((i) => rawRegions[i] ?? null),
    converted: validRaw.map((i, v) => {
      const from = rawType(i);
      return from && from !== candidates[v]!.type ? { from, to: candidates[v]!.type } : null;
    }),
    // A Word document's pseudo-page is internal: no page sizes go out.
    pages: wordDoc ? [] : pages,
    // Aligned with `rejected`.
    unconverted,
    // Phase 7 slice B (R-10): what was imported, and for a Word document the
    // blocks the review's left pane draws (data, never HTML) and how many
    // pictures were left out.
    source_kind: word ? "docx" : "pdf",
    ...(wordDoc ? { document: { blocks: wordDoc.blocks, pictures: wordDoc.pictures } } : {}),
  });
}
