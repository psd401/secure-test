import { PdfExtractError } from "./extractCore";
import type {
  PdfExtractRequest,
  PdfExtractResult,
  PdfExtractorProvider,
} from "./types";

// Deterministic mock (default provider): parses a tiny token-delimited
// convention so tests and keyless dev get predictable candidates without
// AWS. Real extraction (bedrockProvider) uses an LLM. Segments are split on
// the leading token (NOT newlines — PDF text extraction joins lines with
// spaces, so the mock must tolerate a single-line blob):
//   MC: <stem> | a:<text> | b:<text> | *<correct letter>
//   ST: <stem> | <correct answer>
//   ES: <stem>
//   MA: <stem> | <left>=<right> | <left>=<right>      (E1 match; no pair ids —
//                                                      the normalizer assigns)
//   DR: <stem>                                        (E2/E4 drawing_upload)
//   TB: <stem> | cols=<a>,<b> | rows=<x>,<y> | corner=<z>  (E3 table; rows= and
//                                                      corner= may be omitted)
//   FB: <stem with [[b1]]> | b1:<opt>,*<correct>,<opt> | b2=<key>;<key>
//        (FB slice 4 fill_blank: "<id>:" a dropdown, options as text, "*"
//        marks the key; "<id>=" a typed blank, ";"-separated keys, empty =
//        keyless. Options and keys as text, the way the prompt asks the model
//        for them; the normalizer assigns option ids.)
//   SET: #<a>-<b> | figure=<n>[,<n>] | <stimulus text>  (E5 slice 3: a proposed
//        item set over the segments whose printed numbers fall in a..b;
//        "figure=" may be omitted for a passage-only set)
//        Multi-source stimulus slice 3: an optional trailing
//        "| sources=<label>::<text>;;<label>::<text>" carries the set's
//        labelled sources ("::" separates a label from its text, ";;"
//        separates sources — neither can occur in normal PDF prose). It must
//        come last; everything before it is still the stimulus text.
// A body may start with "#<n>" to claim a printed question number
// (E8 `source_number`), e.g. "MC: #3 What is ...", or "#<a>-<b>" to claim a
// range (`source_numbers`, a match set built from rows 1-5).
// Text that doesn't start a segment is ignored. This is a stand-in, not a
// parser teachers rely on — the Bedrock provider does the real work.

const SEGMENT_RE = /(MC|ST|ES|MA|DR|TB|FB|SET):\s*(.*?)(?=(?:MC|ST|ES|MA|DR|TB|FB|SET):|$)/gs;

// Beta feedback 2026-10-07: "{{changed:<original>::<changed_to>::<reason>}}"
// anywhere in a segment body becomes one entry of the candidate's `changes`
// and is removed from the text.
const CHANGED_RE = /\{\{changed:(.*?)::(.*?)::(.*?)\}\}/g;

function parseSegment(kind: string, bodyWithChanges: string): unknown | null {
  const changes = [...bodyWithChanges.matchAll(CHANGED_RE)].map((m) => ({
    original: m[1]!,
    changed_to: m[2]!,
    reason: m[3]!,
  }));
  const bodyRaw = bodyWithChanges.replace(CHANGED_RE, "");
  const numbered = /^#(\d+)(?:-(\d+))?\s*/.exec(bodyRaw.trim());
  const body = numbered ? bodyRaw.trim().slice(numbered[0].length) : bodyRaw.trim();
  const withNumber = (candIn: Record<string, unknown>) => {
    const cand = changes.length > 0 ? { ...candIn, changes } : candIn;
    if (!numbered) return cand;
    const from = Number(numbered[1]);
    if (numbered[2] === undefined) return { ...cand, source_number: from };
    const to = Number(numbered[2]);
    const source_numbers = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    return { ...cand, source_numbers };
  };
  if (kind === "MA") {
    const parts = body.split("|").map((p) => p.trim());
    const stem = parts.shift() ?? "";
    const pairs = parts
      .map((p) => {
        const idx = p.indexOf("=");
        return idx > 0 ? { left: p.slice(0, idx).trim(), right: p.slice(idx + 1).trim() } : null;
      })
      .filter((p): p is { left: string; right: string } => p !== null);
    return withNumber({ type: "match", stem, pairs });
  }
  if (kind === "DR") {
    return withNumber({ type: "drawing_upload", stem: body });
  }
  if (kind === "TB") {
    // Labels as bare strings, the way the prompt asks the model for them;
    // the normalizer assigns ids.
    const parts = body.split("|").map((p) => p.trim());
    const stem = parts.shift() ?? "";
    const list = (key: string): string[] | undefined => {
      const part = parts.find((p) => p.startsWith(`${key}=`));
      return part === undefined ? undefined : part.slice(key.length + 1).split(",").map((x) => x.trim());
    };
    const cornerPart = parts.find((p) => p.startsWith("corner="));
    return withNumber({
      type: "table",
      stem,
      columns: list("cols") ?? [],
      rows: list("rows") ?? [""],
      ...(cornerPart ? { corner: cornerPart.slice("corner=".length).trim() } : {}),
    });
  }
  if (kind === "FB") {
    const parts = body.split("|").map((p) => p.trim());
    const stem = parts.shift() ?? "";
    const blanks = parts
      .map((p) => {
        const dd = /^([A-Za-z0-9_-]+):(.*)$/.exec(p);
        if (dd) {
          const opts = dd[2]!.split(",").map((o) => o.trim()).filter((o) => o.length > 0);
          const correct = opts.find((o) => o.startsWith("*"));
          return {
            id: dd[1]!,
            kind: "dropdown",
            options: opts.map((o) => o.replace(/^\*/, "")),
            ...(correct ? { correct_option: correct.slice(1) } : {}),
          };
        }
        const tx = /^([A-Za-z0-9_-]+)=(.*)$/.exec(p);
        if (tx) {
          const keys = tx[2]!.split(";").map((k) => k.trim()).filter((k) => k.length > 0);
          return { id: tx[1]!, kind: "text", ...(keys.length > 0 ? { keys } : {}) };
        }
        return null;
      })
      .filter((b) => b !== null);
    return withNumber({ type: "fill_blank", stem, blanks });
  }
  if (kind === "MC") {
    const parts = body.split("|").map((p) => p.trim());
    const stem = parts.shift() ?? "";
    let correct = "";
    const choices: { id: string; text: string }[] = [];
    for (const p of parts) {
      if (p.startsWith("*")) {
        correct = p.slice(1).trim();
        continue;
      }
      const idx = p.indexOf(":");
      if (idx > 0) {
        choices.push({ id: p.slice(0, idx).trim(), text: p.slice(idx + 1).trim() });
      }
    }
    return withNumber({
      type: "multiple_choice_single",
      stem,
      choices,
      correct_choice_ids: correct ? [correct] : [],
    });
  }
  if (kind === "ST") {
    const [stem, answer] = body.split("|").map((p) => p.trim());
    return withNumber({ type: "short_text", stem: stem ?? "", correct_answer: answer ?? "" });
  }
  return withNumber({ type: "essay", stem: body });
}

export const mockPdfExtractor: PdfExtractorProvider = {
  id: "mock",

  async extract(
    req: PdfExtractRequest,
    _ownerSub?: string,
    signal?: AbortSignal,
  ): Promise<PdfExtractResult> {
    // Failure steering for route tests (same idea as "BLOCKME.pdf" for the
    // guardrail): a marker in the text makes the mock fail the way the real
    // provider does, so the route's error mapping is covered without module
    // mocking (which leaks across files in bun).
    if (req.text.includes("THROW_TRUNCATED")) {
      throw new PdfExtractError(
        "truncated",
        "mock: model did not return valid JSON (output hit the token cap)",
      );
    }
    if (req.text.includes("THROW_INVALID_JSON")) {
      throw new PdfExtractError("invalid_json", "mock: model did not return valid JSON");
    }
    if (req.text.includes("THROW_TIMEOUT")) {
      throw new Error("bedrock_timeout: no reply within 600000 ms");
    }
    // A call that never answers: only the signal ends it.
    if (req.text.includes("HANG_PROVIDER")) {
      await new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
    }
    if (req.text.includes("THROW_PROVIDER")) {
      throw new Error("mock_api_error_503: simulated provider outage");
    }
    // Scanned path (slice 44): a mock can't OCR, so it returns a fixed,
    // deterministic fixture. The first stem echoes the file name so route
    // tests can steer the output-stage guardrail (e.g. "BLOCKME.pdf").
    // The second stem and the sets model what the real model did on the
    // 2026-09-02 Graphing Skills scan (E14 + row 31 + E13): a `[FIGURE 1]`
    // marker for a figure that was never extracted, a figure-only set with
    // nothing usable in it, and a set that says its question depends on a
    // figure it could not attach. The route strips the first, drops the
    // second and keeps the third with its flag; this fixture keeps all
    // three shapes under test.
    if (req.scanned_pdf) {
      const name = req.file_name ?? "document";
      return {
        candidates: [
          {
            type: "multiple_choice_single",
            stem: `OCR mock from ${name}: What is 2 + 2?`,
            choices: [
              { id: "a", text: "3" },
              { id: "b", text: "4" },
            ],
            correct_choice_ids: ["b"],
          },
          {
            type: "short_text",
            stem: "OCR mock: What is the capital of Washington State? [FIGURE 1]",
            correct_answer: "Olympia",
          },
        ],
        proposed_sets: [
          { stimulus: "", figures: [1], item_indexes: [1] },
          { stimulus: "", figures: [], item_indexes: [0], needs_figure: true },
        ],
      };
    }
    const candidates: unknown[] = [];
    const setSpecs: {
      from: number;
      to: number;
      figures: number[];
      stimulus: string;
      sources: { label: string; text: string }[];
    }[] = [];
    for (const m of req.text.matchAll(SEGMENT_RE)) {
      if (m[1] === "SET") {
        // Multi-source stimulus slice 3: split the sources tail off first —
        // the stimulus part is free text and would otherwise swallow it.
        const whole = m[2]!.trim();
        const at = whole.search(/\|\s*sources=/);
        const head = at < 0 ? whole : whole.slice(0, at).trim();
        const sources =
          at < 0
            ? []
            : whole
                .slice(whole.indexOf("sources=", at) + "sources=".length)
                .split(";;")
                .map((part) => {
                  const sep = part.indexOf("::");
                  return sep < 0
                    ? { label: part.trim(), text: "" }
                    : { label: part.slice(0, sep).trim(), text: part.slice(sep + 2).trim() };
                })
                .filter((s) => s.label.length > 0 || s.text.length > 0);
        const spec = /^#(\d+)(?:-(\d+))?\s*(?:\|\s*figure=([\d,\s]+))?\s*(?:\|\s*(.*))?$/s.exec(head);
        if (spec) {
          setSpecs.push({
            from: Number(spec[1]),
            to: Number(spec[2] ?? spec[1]),
            figures: (spec[3] ?? "").split(",").map((x) => Number(x.trim())).filter((n) => n > 0),
            stimulus: (spec[4] ?? "").trim(),
            sources,
          });
        }
        continue;
      }
      const parsed = parseSegment(m[1]!, m[2]!);
      if (parsed) candidates.push(parsed);
    }
    // Resolve each SET to the raw indexes of the candidates whose printed
    // number falls in its range — the same 0-based item_indexes the real
    // model is asked for.
    const proposed_sets = setSpecs.map((spec) => ({
      stimulus: spec.stimulus,
      figures: spec.figures,
      // Omitted when the segment carried none, so the raw shape stays what a
      // pre-slice-3 model returns.
      ...(spec.sources.length > 0 ? { sources: spec.sources } : {}),
      item_indexes: candidates
        .map((c, i) => {
          const n = (c as { source_number?: number }).source_number;
          return typeof n === "number" && n >= spec.from && n <= spec.to ? i : -1;
        })
        .filter((i) => i >= 0),
    }));
    return { candidates, ...(proposed_sets.length > 0 ? { proposed_sets } : {}) };
  },
};
