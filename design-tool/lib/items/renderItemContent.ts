// Combined renderer for an item's stem / choice text. Walks the input
// in one pass, replacing `![alt](asset:<uuid>)` image refs with <img>
// tags and `$...$` / `$$...$$` math with KaTeX HTML; all other text is
// HTML-escaped. The image step is owner-scoped: a `resolved` Map of
// uuid → asset row is built by the caller via extractAssetRefs +
// extractAssetRefsFromMany + a single owner-filtered DB lookup. Anything
// not in the map renders as an inline-red `[image not found]`
// placeholder — that's the failure mode for refs to other users'
// assets or to deleted assets.

import katex from "katex";
import { escapeHtml } from "@/lib/escapeHtml";
import { findAssetImages } from "@/lib/items/extractAssetRefs";
import { maxExpandFor } from "@/lib/math/macroLimits";
import { K12_MACROS } from "@/lib/math/macros";

export interface ResolvedAsset {
  id: string;
  content_type: string;
  /**
   * G-1: where the `<img>` points. Staff readers set the assessment-scoped
   * URL (`lib/assets/assessmentAssets.ts`) so a co-teacher can load the
   * owner's image; absent means the owner's own `/api/assets/<id>`.
   */
  url?: string;
}

/** The `src` for a resolved asset (G-1). */
export function assetSrc(asset: ResolvedAsset): string {
  return asset.url ?? `/api/assets/${encodeURIComponent(asset.id.toLowerCase())}`;
}

function renderMath(tex: string, displayMode: boolean, textLength: number): string {
  // E16: fresh shallow copy per call — see the long note in
  // lib/math/renderLatex.ts. KaTeX mutates the macros object for user-defined
  // macros, so the frozen export throws on `\def` and a shared copy would leak
  // `\gdef` macros between stems.
  return katex.renderToString(tex, {
    displayMode,
    throwOnError: false,
    errorColor: "#cc0000",
    macros: { ...K12_MACROS },
    output: "html",
    strict: "ignore",
    // Explicit, not the default: KaTeX < 0.18.2 reads an inherited `trust`
    // from a polluted Object.prototype (GHSA-238p-pmpm-9mq7). An own
    // property closes that until the 0.18 upgrade rides v2.0.
    trust: false,
    maxExpand: maxExpandFor(tex, textLength),
  });
}

function renderImageRef(
  alt: string,
  id: string,
  resolved: Map<string, ResolvedAsset>,
): string {
  const lowerId = id.toLowerCase();
  const asset = resolved.get(lowerId);
  if (!asset) {
    return `<span class="image-missing">[image not found: ${escapeHtml(alt || lowerId)}]</span>`;
  }
  return (
    `<img class="item-image" src="${escapeHtml(assetSrc(asset))}" ` +
    `alt="${escapeHtml(alt)}" loading="lazy">`
  );
}

interface MathToken {
  kind: "math";
  value: string;
  displayMode: boolean;
}

interface TextToken {
  kind: "text";
  value: string;
}

type Token = MathToken | TextToken;

// C-2 (docs/multi-source-stimulus-design.md) as refined by M-1
// (docs/roadmap-2026-09.md, 2026-09-16) — the same rule as
// lib/math/renderLatex.ts, kept behaviourally identical: a single `$` whose
// next character is a digit opens math ONLY when a matching single `$` exists
// AND the run between the delimiters carries a math marker — a LaTeX command
// (`\` plus a letter), `^`, or `_`. Otherwise the `$` is a dollar sign and
// stays text, so "$57,600 to $30,000" is prose while `$6 \times 7$` and
// `$3.5 \times 10^{4}$` are math. `$$` and `\$` are unchanged.
const MATH_MARKER_RE = /\\[a-zA-Z]|[\^_]/;

function digitOpenerHasMathMarker(
  input: string,
  openAt: number,
  closeAt: number,
): boolean {
  return MATH_MARKER_RE.test(input.slice(openAt + 1, closeAt));
}

// Math tokenizer (copied logic from renderLatex.ts) — pulled in here so
// the whole content pipeline can be one pass without going through the
// public renderLatex API.
function tokenizeMath(input: string): Token[] {
  const tokens: Token[] = [];
  let cursor = 0;
  let textStart = 0;
  const len = input.length;

  function pushText(end: number) {
    if (end > textStart) {
      const raw = input.slice(textStart, end);
      tokens.push({ kind: "text", value: raw.replace(/\\\$/g, "$") });
    }
  }

  while (cursor < len) {
    const ch = input[cursor];
    if (ch === "\\" && input[cursor + 1] === "$") {
      cursor += 2;
      continue;
    }
    if (ch === "$") {
      const isDisplay = input[cursor + 1] === "$";
      const next = input[cursor + 1];
      const digitOpener =
        !isDisplay && next !== undefined && next >= "0" && next <= "9";
      const openLen = isDisplay ? 2 : 1;
      let scan = cursor + openLen;
      let closeAt = -1;
      while (scan < len) {
        if (input[scan] === "\\" && input[scan + 1] === "$") {
          scan += 2;
          continue;
        }
        if (input[scan] === "$") {
          if (isDisplay) {
            if (input[scan + 1] === "$") {
              closeAt = scan;
              break;
            }
            scan += 1;
            continue;
          }
          closeAt = scan;
          break;
        }
        scan += 1;
      }
      if (closeAt === -1) {
        cursor += 1;
        continue;
      }
      // C-2 / M-1: a digit opener needs a math marker inside the run, or the
      // `$` is a dollar sign (see digitOpenerHasMathMarker above).
      if (digitOpener && !digitOpenerHasMathMarker(input, cursor, closeAt)) {
        cursor += 1;
        continue;
      }
      pushText(cursor);
      const inner = input.slice(cursor + openLen, closeAt);
      tokens.push({ kind: "math", value: inner, displayMode: isDisplay });
      cursor = closeAt + openLen;
      textStart = cursor;
      continue;
    }
    cursor += 1;
  }
  pushText(len);
  return tokens;
}

// E6 (decision James 2026-09-02): `**bold**` and `_italic_` in authored
// text — stems, choices, pairs, stimulus — rendered here for the editor
// preview, the print view and the scoring surfaces, and by the same rules
// in the client's page script (AssessmentPage.swift). Only ever applied to
// a text token, so math (`$a_b$`) and image refs are never touched. Guards
// keep ordinary text literal: an italic run opens at a word boundary and
// closes before one (snake_case and H_2O outside math stay as typed), a
// run is never empty, never starts or ends with whitespace, never crosses
// a newline, and a blank line of underscores or asterisks is not a run.
// Bold is parsed first with italic inside it; nothing else nests. No
// escape syntax yet — a literal `**` in prose is a known limitation.
const BOLD_RE = /\*\*([^*\s](?:[^*\n]*?[^*\s])?)\*\*/g;
const ITALIC_RE = /(^|[\s(\[{"'\u201c\u2018])_([^_\s](?:[^_\n]*?[^_\s])?)_(?=$|[\s.,;:!?)\]}"'\u201d\u2019])/g;

function renderItalic(text: string): string {
  let out = "";
  let last = 0;
  ITALIC_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ITALIC_RE.exec(text)) !== null) {
    out += escapeHtml(text.slice(last, m.index)) + escapeHtml(m[1]!) + "<em>" + escapeHtml(m[2]!) + "</em>";
    last = m.index + m[0].length;
  }
  return out + escapeHtml(text.slice(last));
}

/** HTML-escaped text with `**bold**` → <strong> and `_italic_` → <em>. */
export function renderEmphasis(text: string): string {
  let out = "";
  let last = 0;
  BOLD_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = BOLD_RE.exec(text)) !== null) {
    out += renderItalic(text.slice(last, m.index)) + "<strong>" + renderItalic(m[1]!) + "</strong>";
    last = m.index + m[0].length;
  }
  return out + renderItalic(text.slice(last));
}

/** `textLength`: the whole item text's, which `text` may be one segment of. */
function renderMathTokens(text: string, textLength: number): string {
  const tokens = tokenizeMath(text);
  return tokens
    .map((t) => {
      if (t.kind === "text") return renderEmphasis(t.value);
      try {
        return renderMath(t.value, t.displayMode, textLength);
      } catch {
        return `<span class="math-error">[${escapeHtml(t.value)}]</span>`;
      }
    })
    .join("");
}

export function renderItemContent(
  input: string,
  resolved: Map<string, ResolvedAsset>,
): string {
  if (typeof input !== "string" || input.length === 0) return "";

  // Single-pass: outer split on image refs, then math+text renderer on
  // each non-image segment. Image alt-text is rendered as HTML-escaped
  // (no math inside alt — keeps the substitution rules predictable).
  const parts: string[] = [];
  let cursor = 0;
  for (const image of findAssetImages(input)) {
    if (image.start > cursor) {
      parts.push(renderMathTokens(input.slice(cursor, image.start), input.length));
    }
    parts.push(renderImageRef(image.alt, image.id, resolved));
    cursor = image.end;
  }
  if (cursor < input.length) {
    parts.push(renderMathTokens(input.slice(cursor), input.length));
  }
  return parts.join("");
}
