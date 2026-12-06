// Renders an assessment to a static HTML page matching PoC-B's
// LockedDownWebView layout. The preview is read-only: no script tag, no
// message handlers, no clipboard probes — those were PoC-B-specific
// instrumentation, not student UX.
//
// CSP set both as a meta http-equiv (here) and as a response header
// (preview/[id]/route.ts) so the iframe gets the same posture even if a
// caller bypasses the route handler.
//
// Slice 11: stem + choice text run through renderLatex first so $...$ /
// $$...$$ math renders as KaTeX HTML. The full KaTeX stylesheet is
// inlined into the <style> block so the iframe stays no-script.
//
// Slice 12: stem + choice text additionally accept markdown-flavored
// image refs `![alt](asset:<uuid>)`. The renderItemContent pipeline
// resolves them to <img src="/api/assets/<uuid>"> tags when the caller
// supplies an owner-scoped asset map; unresolved refs render as inline
// red placeholders. Math + images are interleaved in one pass.

import { isPageGroup } from "@/lib/authoring/pageGroup";
import { cellShowsLabel, pointsText, rubricMatrix } from "@/lib/rubric/matrix";
import {
  FILL_BLANK_MARKER_RE,
  type FillBlankBlank,
  type HotspotRegion,
  type MatchPair,
  type Rubric,
  type SequenceEntry,
  type StimulusGraph,
  type GraphBoard,
  type TableColumn,
  type TableRow,
} from "@secure-test/schema";
import type { ItemType } from "@/db/schema";
import { assertNever } from "@/lib/assertNever";
import { escapeHtml } from "@/lib/escapeHtml";
import { assetSrc, renderItemContent, type ResolvedAsset } from "@/lib/items/renderItemContent";
import { renderAroundBlanks } from "@/lib/items/renderAroundBlanks";
import { VISIBLE_ACCOMMODATION_CATALOG } from "@/lib/accommodations/catalog";
import { getKatexCss } from "./katexCss";
import { graphRowLabel, latexToText, renderBoardSvg, renderGraphSvg } from "@secure-test/graphing/server";

interface Choice {
  id: string;
  text: string;
}

export interface PreviewItem {
  id: string;
  position: number;
  type: ItemType;
  stem: string;
  choices: Choice[];
  correct_choice_ids: string[];
  correct_answer: string | null;
  // Essay-only authoring metadata (slice 32). The preview is no-script
  // (ADR 0009), so the word cap can't be enforced live here — it renders as
  // a visible hint, and `placeholder` fills the disabled textarea.
  max_word_count?: number | null;
  placeholder?: string | null;
  // Essay-only rubric (slice 33). Rendered read-only ONLY when the teacher
  // set student_visibility.during_test — mirroring what the student sees.
  rubric?: Rubric | null;
  // RT slice 4 (docs/rich-text-essay-design.md D-8): "Let students format
  // their answer" — the essay renders the formatting box and its toolbar.
  rich_text?: boolean | null;
  // U-22: a running word count with no maximum. The preview is no-script, so
  // it shows the counter's starting line, "0 words", on screen only.
  show_word_count?: boolean | null;
  // Stimulus graph (graphing calculator D-8): drawn here as SVG on the
  // server — the preview has no scripts — from the same engine the student's
  // page uses, with the teacher's alt text as its name and its caption.
  graph?: StimulusGraph | null;
  // Graph answer (D-9): the board only — never the key.
  board?: GraphBoard | null;
  // Match-only pair list (slice 47). Rights are displayed sorted so the
  // authored order (which IS the answer key) doesn't give matches away.
  pairs?: MatchPair[] | null;
  // Order-only sequence (slice 48), authored in correct order (the key).
  // Displayed deterministically shuffled, seeded from the item id.
  sequence?: SequenceEntry[] | null;
  // Hotspot-only (slice 49). Regions render as numbered outlines only —
  // the key (correct_region_ids) is deliberately NOT passed to the
  // renderer, so it can never leak into student-visible HTML.
  image_asset_id?: string | null;
  regions?: HotspotRegion[] | null;
  // Drawing/upload-only (slice 50, authoring-only): optional reference
  // image + canvas dimensions (shown as a hint; enforced by the client).
  // `background` (docs/drawing-background-design.md) names the paper the
  // client paints under the strokes; absent = blank.
  prompt_asset_id?: string | null;
  canvas?: { width: number; height: number; background?: "grid" | "axes" } | null;
  // Table-only (E3 slice 1): the grid. The key (cell_keys) is deliberately
  // NOT passed to the renderer, same posture as hotspot's correct_region_ids.
  columns?: TableColumn[] | null;
  rows?: TableRow[] | null;
  corner?: string | null;
  // Fill-in-the-blank-only (FB slice 1): the blanks the stem's `[[id]]`
  // markers name. The caller passes ONLY id, kind and a dropdown's options —
  // never `correct_option_id` / `keys` / `exact_form` — the hotspot / table
  // posture: the key cannot leak into student-visible HTML because it never
  // reaches the renderer.
  blanks?: PreviewBlank[] | null;
}

export type PreviewBlank =
  | { id: string; kind: "dropdown"; options: { id: string; text: string }[] }
  | { id: string; kind: "text" };

/** FB slice 1: strip a stored blank to what the preview may see. */
export function previewBlanks(blanks: readonly FillBlankBlank[] | null | undefined): PreviewBlank[] {
  return (blanks ?? []).map((b) =>
    b.kind === "dropdown"
      ? { id: b.id, kind: "dropdown", options: b.options.map((o) => ({ id: o.id, text: o.text })) }
      : { id: b.id, kind: "text" },
  );
}

/**
 * FB slice 1 (docs/fill-in-blank-design.md): the stem with each `[[id]]`
 * marker replaced by its blank, inline. The text BETWEEN markers goes through
 * renderItemContent segment by segment (it escapes its own text, renders
 * KaTeX and emphasis), so no stem text is ever injected raw; the blanks are
 * markup this function builds from escaped ids and option text. A marker
 * that names no blank stays as literal text (the write boundary refuses one,
 * an imported bundle might carry one). FB-S1: the text is rendered whole
 * around the blanks (renderAroundBlanks), so emphasis spanning a marker
 * renders and the blank sits inside it.
 *
 * Screen: a dropdown is a closed "Choose… ▾" box, as the student's client
 * now draws it (FB-S2, an in-page pick-one control), and its options follow
 * the sentence as a rendered list in the teacher's order (D-6) — emphasis and
 * math render, which a native `<option>` never could; a typed blank is an
 * underlined gap. Paper: every blank is a numbered gap, and each dropdown's
 * options follow the sentence as a lettered list to circle.
 */
function renderFillBlankStem(
  stem: string,
  blanks: readonly PreviewBlank[],
  resolved: Map<string, ResolvedAsset>,
  printMode: boolean,
): { stemHtml: string; afterHtml: string } {
  const byId = new Map(blanks.map((b) => [b.id, b] as const));
  const numberOf = new Map<string, number>();
  const texts: string[] = [];
  const slots: string[] = [];
  let last = 0;
  for (const m of stem.matchAll(FILL_BLANK_MARKER_RE)) {
    const blank = byId.get(m[1]!);
    if (!blank || numberOf.has(blank.id)) continue;
    const n = numberOf.size + 1;
    numberOf.set(blank.id, n);
    texts.push(stem.slice(last, m.index));
    last = m.index! + m[0].length;
    if (printMode || blank.kind === "text") {
      slots.push(
        `<span class="fill-gap${printMode ? " fill-gap-print" : ""}" aria-label="Blank ${n}">` +
          `<span class="fill-gap-num">${n}</span></span>`,
      );
    } else {
      slots.push(
        `<span class="fill-select" aria-label="Blank ${n}">` +
          `<span class="fill-select-num">${n}</span>Choose…<span class="fill-select-caret" aria-hidden="true">▾</span></span>`,
      );
    }
  }
  texts.push(stem.slice(last));
  const html = renderAroundBlanks(texts, slots, resolved);

  let afterHtml = "";
  {
    const lists = blanks
      .filter((b): b is Extract<PreviewBlank, { kind: "dropdown" }> => b.kind === "dropdown" && numberOf.has(b.id))
      .sort((a, b) => numberOf.get(a.id)! - numberOf.get(b.id)!)
      .map(
        (b) =>
          `<div class="fill-options"><span class="fill-options-label">Blank ${numberOf.get(b.id)}:</span> ` +
          b.options
            .map(
              (o, i) =>
                `<span class="fill-option"><span class="choice-letter">${String.fromCharCode(65 + i)}.</span> ${renderItemContent(o.text, resolved)}</span>`,
            )
            .join("") +
          `</div>`,
      )
      .join("");
    afterHtml = lists && printMode
      ? `${lists}<p class="match-hint">Circle one choice for each numbered blank.</p>`
      : lists;
  }
  return { stemHtml: html, afterHtml };
}

// E5 slice 1: a stimulus shared by the items listed, rendered once above
// the first of them. `own_page` breaks the page before it in print.
export interface PreviewItemSet {
  id: string;
  stimulus: string;
  layout: "inline" | "own_page" | "side_by_side";
  /** Multi-source stimulus slice 2: the labelled sources under the
   * introduction, in order. Print has no side-by-side, so they simply
   * follow it as blocks. */
  sources?: { label: string; text: string }[];
  item_ids: string[];
  /** E12 slice 4: the stimulus is each student's own answer to this
   * question; the teacher's preview and print show a placeholder there. */
  source?: { stem: string; assessment_name: string } | null;
}

export interface PreviewAssessment {
  id: string;
  name: string;
  // Slice 22: catalog ids the teacher opted into. Drives the visual
  // Tier-1 toolbar above the items. Tier-2+ entries are ignored at
  // preview time — they need runtime work the iframe can't host.
  allowed_accommodations: string[];
  // CBA page flow (P-1): the "Before you begin" text, shown above the first
  // question. Absent or "" = none.
  instructions?: string;
}

// Slice 22: render a visual Tier-1 toolbar that mirrors what the
// student will see when the macOS client gains Path B runtime support.
// Purely demonstrative — the spans are styled like buttons but inert
// (no script-src in our CSP). Use aria-disabled on a span instead of
// <button disabled> so screen-reader users still hear the labels.
function renderAccommodationsToolbar(allowed: readonly string[]): string {
  if (allowed.length === 0) return "";
  const allowedSet = new Set(allowed);
  const tier1 = VISIBLE_ACCOMMODATION_CATALOG.filter(
    (e) => e.impl_tier === "T1" && allowedSet.has(e.id),
  );
  if (tier1.length === 0) return "";
  const buttons = tier1
    .map(
      (e) =>
        `<span class="tool-btn" role="button" aria-disabled="true">${escapeHtml(e.label)}</span>`,
    )
    .join("");
  return `<div class="accommodations-toolbar" aria-label="Tier 1 accommodations preview">${buttons}</div>`;
}

// Slice 33: a read-only, no-script rendering of a rubric for the student
// preview, shown only when the teacher opted into during-test visibility.
// Rubric matrix (2026-12-06): drawn as a criteria × levels table, highest
// level on the right — the grid rules live in lib/rubric/matrix.ts. A wide
// rubric scrolls sideways on screen; on paper the table wraps to the page.
function renderRubric(rubric: Rubric): string {
  const matrix = rubricMatrix(rubric);
  const head =
    `<th scope="col">Criterion</th>` +
    matrix.columns
      .map((c) => `<th scope="col">${c.header === null ? "" : escapeHtml(c.header)}</th>`)
      .join("");
  const body = matrix.rows
    .map((row) => {
      const cells = row.cells
        .map((cell, col) => {
          if (cell === null) return `<td class="rubric-empty"></td>`;
          const label = cellShowsLabel(matrix, col)
            ? `<span class="rubric-cell-label">${escapeHtml(cell.label)}</span> `
            : "";
          const desc = cell.descriptor
            ? `<div class="rubric-descriptor">${escapeHtml(cell.descriptor)}</div>`
            : "";
          return (
            `<td>${label}<span class="rubric-points">(${escapeHtml(pointsText(cell.points))})</span>` +
            `${desc}</td>`
          );
        })
        .join("");
      return `<tr><th scope="row">${escapeHtml(row.name)}</th>${cells}</tr>`;
    })
    .join("");
  return (
    `<div class="rubric" aria-label="Scoring rubric">` +
    `<p class="rubric-title">Scoring rubric</p>` +
    `<div class="rubric-scroll"><table class="rubric-matrix">` +
    `<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div></div>`
  );
}

// Slice 48: deterministic display order for sequence entries — FNV-1a over
// (itemId + entryId). Stable across renders (the preview must not shimmer)
// but decoupled from the authored order, which IS the answer key.
function fnv1a(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function displayOrder(itemId: string, entries: SequenceEntry[]): SequenceEntry[] {
  return entries
    .slice()
    .sort((a, b) => fnv1a(itemId + a.id) - fnv1a(itemId + b.id));
}

// docs/speech-tools-design.md slice 4: which speech controls the assessment
// ALLOWS. The preview has no student, so it shows what a granted student could
// see; the controls are inert like the Tier-1 toolbar (no script, strict CSP).
interface SpeechPreview {
  items: boolean; // tts_test_content: Speak above each question
  stimuli: boolean; // tts_test_content or tts_for_ela_reading: Speak on passages / sources
  responses: boolean; // tts_student_responses: Read my answer under typed fields
  dictation: boolean; // speech_to_text: Speak my answer under short text / essay
}

const NO_SPEECH: SpeechPreview = { items: false, stimuli: false, responses: false, dictation: false };

function speechFor(allowed: readonly string[]): SpeechPreview {
  const a = new Set(allowed);
  return {
    items: a.has("tts_test_content"),
    stimuli: a.has("tts_test_content") || a.has("tts_for_ela_reading"),
    responses: a.has("tts_student_responses"),
    dictation: a.has("speech_to_text"),
  };
}

function speechBar(...labels: string[]): string {
  if (labels.length === 0) return "";
  const buttons = labels
    .map((l) => `<span class="tool-btn speech-btn" role="button" aria-disabled="true">${l}</span>`)
    .join("");
  return `<div class="speech-bar">${buttons}</div>`;
}

// RT slice 4 (docs/rich-text-essay-design.md D-8): a formatted essay in the
// preview. The preview runs no script (strict CSP, ADR 0009), so the toolbar's
// buttons cannot run commands here: they are inert like the Tier-1 toolbar and
// a note says what they do. The box itself is a real `contenteditable` — typing
// needs no script, and the browser's own Cmd-B / Cmd-I / Cmd-U work in it — so
// a teacher can try formatting. Nothing typed here is saved or sent anywhere.
const RICH_PREVIEW_TOOLS = [
  ["B", "Bold", "tool-bold"],
  ["I", "Italic", "tool-italic"],
  ["U", "Underline", "tool-underline"],
  ["• List", "Bulleted list", ""],
  ["1. List", "Numbered list", ""],
  ["Indent", "Indent first line", ""],
  ["Undo", "Undo", ""],
  ["Redo", "Redo", ""],
] as const;

function renderRichEssayBox(placeholder: string | null | undefined): string {
  const buttons = RICH_PREVIEW_TOOLS.map(
    ([text, label, cls]) =>
      `<span class="tool-btn essay-tool${cls ? ` ${cls}` : ""}" role="button" aria-disabled="true" aria-label="${label}">${escapeHtml(text)}</span>`,
  ).join("");
  const hint = escapeHtml(placeholder || "(student response)");
  return (
    `<div class="essay-toolbar" role="toolbar" aria-label="Formatting">${buttons}</div>` +
    `<div class="essay essay-rich" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Your answer" aria-placeholder="${hint}" data-placeholder="${hint}" spellcheck="false"><p><br></p></div>` +
    `<p class="rich-note">Students can format their answer here with these buttons. In this preview, type in the box and try Cmd-B, Cmd-I or Cmd-U; nothing is saved.</p>`
  );
}

const GRAPH_TOOL_WORDS: Record<GraphBoard["tools"][number], string> = {
  point: "points",
  line: "lines",
  segment: "segments",
  ray: "rays",
  circle: "circles",
  parabola: "parabolas",
};

/** A stimulus graph as a figure: the SVG, then its legend and description. */
export function renderStimulusGraph(g: StimulusGraph): string {
  let svg: string;
  try {
    svg = renderGraphSvg(g, { title: g.alt });
  } catch {
    svg = `<p class="graph-missing">${escapeHtml("(This graph could not be drawn.)")}</p>`;
  }
  // Each entry carries the number drawn on its curve (D-11: not colour
  // alone); numbered by the row's original position, hidden rows included.
  const legend = g.rows
    .map((r, i) =>
      r.hidden || r.latex.trim() === ""
        ? ""
        : `<li><strong class="graph-legend-n">${escapeHtml(graphRowLabel(i))}</strong> ${escapeHtml(latexToText(r.latex))}</li>`,
    )
    .join("");
  return (
    `<figure class="graph-stimulus">${svg}` +
    `<figcaption>${legend ? `<ul class="graph-legend">${legend}</ul>` : ""}` +
    `<p class="graph-alt">${escapeHtml(g.alt)}</p></figcaption></figure>`
  );
}

function renderItem(
  item: PreviewItem,
  index: number,
  resolved: Map<string, ResolvedAsset>,
  printMode: boolean,
  speech: SpeechPreview = NO_SPEECH,
): string {
  // renderItemContent HTML-escapes its own non-math, non-image text, so
  // we can drop the result straight into innerHTML-equivalent positions
  // without double-escaping.
  // FB slice 1: a fill-in-the-blank stem carries its blanks inline.
  const fill =
    item.type === "fill_blank"
      ? renderFillBlankStem(item.stem, item.blanks ?? [], resolved, printMode)
      : null;
  const stemHtml = fill ? fill.stemHtml : renderItemContent(item.stem, resolved);
  const heading =
    (speech.items ? speechBar("Speak") : "") +
    `<p class="stem"><strong>${index + 1}.</strong> ${stemHtml}</p>` +
    (item.graph ? renderStimulusGraph(item.graph) : "");

  let body = "";
  if (
    item.type === "multiple_choice_single" ||
    item.type === "multiple_choice_multi"
  ) {
    const isMulti = item.type === "multiple_choice_multi";
    body = item.choices
      .map((c, ci) => {
        if (printMode) {
          // Slice 34: paper affordance — a visible empty mark box (round for
          // single-select, square for multi) plus a letter the student marks.
          // Disabled <input> radios print faintly and can't be filled in.
          const letter = String.fromCharCode(65 + ci);
          const mark = isMulti ? "mark-check" : "mark-radio";
          return (
            `<div class="choice print-choice">` +
            `<span class="mark ${mark}" aria-hidden="true"></span>` +
            `<span class="choice-letter">${letter}.</span> ` +
            `${renderItemContent(c.text, resolved)}` +
            `</div>`
          );
        }
        const inputType = isMulti ? "checkbox" : "radio";
        return (
          `<label class="choice">` +
          `<input type="${inputType}" name="q-${escapeHtml(item.id)}" value="${escapeHtml(c.id)}" disabled>` +
          ` ${renderItemContent(c.text, resolved)}` +
          `</label>`
        );
      })
      .join("");
  } else if (item.type === "short_text") {
    body = printMode
      ? `<div class="write-line" aria-hidden="true"></div>`
      : `<input class="short-text" type="text" placeholder="(student answer)" disabled>`;
  } else if (item.type === "match") {
    // Slice 47: static two-column layout. Lefts numbered with a blank slot
    // to write the letter of the matching right; rights lettered, displayed
    // sorted (NOT authored order — that order is the answer key). Same
    // markup on screen and paper: the preview is inert either way.
    const pairs = item.pairs ?? [];
    const rights = pairs
      .map((p) => p.right)
      .slice()
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const rows = pairs
      .map((p, i) => {
        const rightText = rights[i];
        const letter = String.fromCharCode(65 + i);
        return (
          `<tr>` +
          `<td class="match-slot" aria-hidden="true"></td>` +
          // E6 / E7(a) (2026-09-02): pair sides carry emphasis and KaTeX like
          // stems — same renderer (it escapes its own text).
          `<td class="match-left">${i + 1}. ${renderItemContent(p.left, resolved)}</td>` +
          `<td class="match-letter">${letter}.</td>` +
          `<td class="match-right">${rightText !== undefined ? renderItemContent(rightText, resolved) : ""}</td>` +
          `</tr>`
        );
      })
      .join("");
    body =
      `<table class="match-table" aria-label="Matching item">` +
      `<thead><tr><th></th><th>Column A</th><th></th><th>Column B</th></tr></thead>` +
      `<tbody>${rows}</tbody></table>` +
      `<p class="match-hint">Write the letter of the Column B match next to each Column A entry.</p>`;
  } else if (item.type === "order") {
    // Slice 48: entries lettered in a deterministic shuffled order, plus
    // numbered slots to write the sequence. Static on screen and paper.
    const entries = displayOrder(item.id, item.sequence ?? []);
    const list = entries
      .map(
        (e, i) =>
          `<li class="order-entry"><span class="order-letter">${String.fromCharCode(65 + i)}.</span> ${renderItemContent(e.label, resolved)}</li>`,
      )
      .join("");
    const slots = entries
      .map(
        (_, i) =>
          `<span class="order-slot"><span class="order-slot-num">${i + 1}</span><span class="match-slot" aria-hidden="true"></span></span>`,
      )
      .join("");
    body =
      `<ul class="order-list" aria-label="Ordering item">${list}</ul>` +
      `<div class="order-slots">${slots}</div>` +
      `<p class="match-hint">Write the letters in the correct order, first to last.</p>`;
  } else if (item.type === "hotspot") {
    // Slice 49: the image with numbered static region outlines. Regions are
    // absolutely positioned by percentage (normalized 0-1 coords), so they
    // track the image at any render width. Owner-scoped like stem refs: an
    // unresolved image renders the same red placeholder.
    const imageId = item.image_asset_id?.toLowerCase() ?? null;
    const image = imageId ? resolved.get(imageId) : null;
    if (!image) {
      body = `<span class="image-missing">[image not selected or not found]</span>`;
    } else {
      const overlays = (item.regions ?? [])
        .map((r, i) => {
          const pct = (n: number) => `${(n * 100).toFixed(2)}%`;
          return (
            `<span class="hotspot-region" style="left:${pct(r.x)};top:${pct(r.y)};width:${pct(r.w)};height:${pct(r.h)}">` +
            `<span class="hotspot-num">${i + 1}</span></span>`
          );
        })
        .join("");
      body =
        `<div class="hotspot-wrap">` +
        `<img class="hotspot-image" src="${escapeHtml(assetSrc(image))}" alt="">` +
        overlays +
        `</div>` +
        `<p class="match-hint">Mark the correct region(s) by number.</p>`;
    }
  } else if (item.type === "drawing_upload") {
    // Slice 50: a blank drawing area (reusing the print write-area box) +
    // the optional reference image. Static — the real canvas is the
    // student client's job; dimensions render as a hint only.
    const promptId = item.prompt_asset_id?.toLowerCase() ?? null;
    const ref = promptId ? resolved.get(promptId) : null;
    const refHtml = ref
      ? `<img class="item-image" src="${escapeHtml(assetSrc(ref))}" alt="">`
      : item.prompt_asset_id
        ? `<span class="image-missing">[reference image not found]</span>`
        : "";
    // docs/drawing-background-design.md: the background is named in the hint
    // and drawn as CSS graph paper in the box. Axes are NOT drawn here — a
    // printed form's axes belong to the post-MVP graphing suite (documented
    // limit), so `axes` shows the same paper as `grid`.
    const background = item.canvas?.background ?? null;
    const backgroundHint =
      background === "axes" ? " · grid with axes" : background === "grid" ? " · grid" : "";
    const dims = item.canvas
      ? `<p class="match-hint">Drawing canvas: ${item.canvas.width} × ${item.canvas.height}px${backgroundHint}</p>`
      : "";
    const areaClass = background ? "write-area write-area--grid" : "write-area";
    body = `${refHtml}<div class="${areaClass}" aria-hidden="true"></div>${dims}`;
  } else if (item.type === "table") {
    // E3 slice 1: the grid with blank body cells, screen and paper alike (the
    // preview is inert either way; print gets taller cells to write in). The
    // label column is shown only when some row has a label (D-5). Labels
    // carry KaTeX + emphasis like choices — same renderer, it escapes.
    const columns = item.columns ?? [];
    const rows = item.rows ?? [];
    const showLabels = rows.some((r) => r.label.trim().length > 0);
    const head =
      `<tr>` +
      (showLabels
        ? `<th scope="col" class="table-corner">${item.corner ? renderItemContent(item.corner, resolved) : ""}</th>`
        : "") +
      columns.map((c) => `<th scope="col">${renderItemContent(c.label, resolved)}</th>`).join("") +
      `</tr>`;
    const bodyRows = rows
      .map(
        (r) =>
          `<tr>` +
          (showLabels ? `<th scope="row">${renderItemContent(r.label, resolved)}</th>` : "") +
          columns.map(() => `<td class="table-cell" aria-hidden="true"></td>`).join("") +
          `</tr>`,
      )
      .join("");
    body =
      `<table class="fill-table${printMode ? " fill-table-print" : ""}" aria-label="Table to fill in">` +
      `<thead>${head}</thead><tbody>${bodyRows}</tbody></table>`;
  } else if (item.type === "fill_blank") {
    // FB slice 1: the blanks are already in the stem (renderFillBlankStem
    // above); each dropdown's options follow the sentence (screen and paper).
    body = fill?.afterHtml ?? "";
  } else if (item.type === "essay") {
    const limit =
      item.max_word_count != null
        ? `<p class="word-limit">Limit: ${item.max_word_count} words</p>`
        : item.show_word_count && !printMode
          ? `<p class="word-limit">0 words</p>`
          : "";
    // Show the rubric to students only when the teacher opted in for during
    // the assessment (slice 33). with_feedback visibility is Phase 3.
    const rubric =
      item.rubric && item.rubric.student_visibility?.during_test
        ? renderRubric(item.rubric)
        : "";
    if (printMode) {
      // Slice 34: a tall blank box to write the response on paper.
      body = `<div class="write-area" aria-hidden="true"></div>${limit}${rubric}`;
    } else if (item.rich_text) {
      body = `${renderRichEssayBox(item.placeholder)}${limit}${rubric}`;
    } else {
      const placeholder = item.placeholder
        ? escapeHtml(item.placeholder)
        : "(student response)";
      body = `<textarea class="essay" rows="6" placeholder="${placeholder}" disabled></textarea>${limit}${rubric}`;
    }
  } else if (item.type === "graph") {
    // Graphing calculator D-9: the empty board (and its fixed objects), and
    // what the student may place. On paper the student draws on the grid.
    if (item.board) {
      const tools = item.board.tools.map((t) => GRAPH_TOOL_WORDS[t]).join(", ");
      body =
        `<figure class="graph-stimulus">${renderBoardSvg(item.board, { title: "Graph your answer on this grid" })}` +
        `<figcaption><p class="graph-alt">${escapeHtml(
          printMode
            ? `Draw your answer on the grid (up to ${item.board.max_objects}).`
            : `Students place ${tools} (up to ${item.board.max_objects}), by clicking or with the arrow keys on the grid.`,
        )}</p></figcaption></figure>`;
    }
  } else {
    // Same posture as the export route (slice 46): a type nobody handled
    // fails loudly instead of printing a question with no answer area.
    assertNever(item.type, "renderItem: unhandled item type");
  }

  // Typed-response fields: Read my answer (also a table) / Speak my answer
  // (short text and essay only — no speech-to-text in tables).
  const typed = item.type === "short_text" || item.type === "essay";
  const answerBar =
    typed || item.type === "table"
      ? speechBar(
          ...(speech.responses ? ["Read my answer"] : []),
          ...(speech.dictation && typed ? ["Speak my answer"] : []),
        )
      : "";

  return `<div class="item">${heading}${body}${answerBar}</div>`;
}

export interface RenderOptions {
  // Slice 34: print/PDF rendering for paper accommodations. Drops the
  // teacher-only preview banner + Tier-1 toolbar (meaningless on paper) and
  // swaps disabled inputs for blank write-space. The teacher prints this view
  // from their own (non-headless) browser → Save as PDF; same-origin images
  // resolve via their session cookie, so no data-URI inlining is needed.
  printMode?: boolean;
  // E5 slice 1: item sets. Absent or empty = every item stands alone.
  itemSets?: PreviewItemSet[];
}

// The stimulus block that opens a set. Same renderer as a stem, so KaTeX and
// `![alt](asset:uuid)` refs behave identically; the "Questions N–M" line tells
// a reader on paper which items it belongs to.
function renderStimulus(
  set: PreviewItemSet,
  firstIndex: number,
  lastIndex: number,
  resolved: Map<string, ResolvedAsset>,
  speech: SpeechPreview = NO_SPEECH,
): string {
  // 2026-10-28: a page group draws nothing; its questions simply follow.
  if (isPageGroup(set, lastIndex - firstIndex + 1)) return "";
  const range =
    firstIndex === lastIndex
      ? `Question ${firstIndex + 1}`
      : `Questions ${firstIndex + 1}–${lastIndex + 1}`;
  const lead = set.stimulus.trim() ? renderItemContent(set.stimulus, resolved) : "";
  // Multi-source stimulus slice 2: each source is its own labelled section
  // after the introduction, in order. A set that HAS sources is not "no
  // stimulus text yet" — the introduction is optional once sources carry the
  // reading; an individual source with no text is what gets flagged.
  const sources = set.sources ?? [];
  const sourcesHtml = sources
    .map((src, i) => {
      const headingId = `src-${set.id}-${i}`;
      const text = src.text.trim()
        ? renderItemContent(src.text, resolved)
        : `<span class="stimulus-empty">(empty source)</span>`;
      return (
        `<section class="source" aria-labelledby="${escapeHtml(headingId)}">` +
        `<h3 id="${escapeHtml(headingId)}" class="source-label">${escapeHtml(src.label)}</h3>` +
        (speech.stimuli ? speechBar("Speak") : "") +
        `<div class="source-body">${text}</div>` +
        `</section>`
      );
    })
    .join("");
  const body = set.source
    ? `${lead}<div class="stimulus-source">Each student&#39;s own answer to &ldquo;${escapeHtml(set.source.stem)}&rdquo; (${escapeHtml(set.source.assessment_name)}) appears here.</div>`
    : lead ||
      (sources.length > 0 ? "" : `<span class="stimulus-empty">(no stimulus text yet)</span>`);
  return (
    `<section class="stimulus stimulus-${set.layout}" aria-label="Stimulus for ${escapeHtml(range)}">` +
    `<p class="stimulus-label">${escapeHtml(range)}</p>` +
    (speech.stimuli && (lead || set.source) ? speechBar("Speak") : "") +
    `<div class="stimulus-body">${body}</div>` +
    sourcesHtml +
    `</section>`
  );
}

export function renderAssessmentHtml(
  assessment: PreviewAssessment,
  items: PreviewItem[],
  resolvedAssets: Map<string, ResolvedAsset> = new Map(),
  options: RenderOptions = {},
): string {
  const printMode = options.printMode ?? false;
  const title = escapeHtml(assessment.name);
  const ordered = items.slice().sort((a, b) => a.position - b.position);
  // E5 slice 1: a set's stimulus renders once, before its first item. Sets
  // are contiguous by construction (the API refuses a split), so "first item
  // of the set" is where the block opens and the last member closes it.
  const setByFirstItem = new Map<string, PreviewItemSet>();
  const lastIndexOfSet = new Map<string, number>();
  for (const set of options.itemSets ?? []) {
    const indices = set.item_ids
      .map((id) => ordered.findIndex((it) => it.id === id))
      .filter((i) => i >= 0);
    if (indices.length === 0) continue;
    setByFirstItem.set(ordered[Math.min(...indices)]!.id, set);
    lastIndexOfSet.set(set.id, Math.max(...indices));
  }
  const speech = printMode ? NO_SPEECH : speechFor(assessment.allowed_accommodations);
  const itemsHtml = ordered
    .map((item, idx) => {
      const set = setByFirstItem.get(item.id);
      const opener = set
        ? renderStimulus(set, idx, lastIndexOfSet.get(set.id) ?? idx, resolvedAssets, speech)
        : "";
      return opener + renderItem(item, idx, resolvedAssets, printMode, speech);
    })
    .join("");
  // CBA page flow (P-1): the "Before you begin" text, rendered like a stem.
  const instructionsHtml = assessment.instructions?.trim()
    ? `<section class="instructions" aria-label="Before you begin">` +
      `<h2 class="instructions-title">Before you begin</h2>` +
      `<div class="instructions-body">${renderItemContent(assessment.instructions, resolvedAssets)}</div>` +
      `</section>`
    : "";
  // Banner + Tier-1 toolbar are teacher-facing; omit them on a paper test.
  const toolbarHtml = printMode
    ? ""
    : renderAccommodationsToolbar(assessment.allowed_accommodations);
  const bannerHtml = printMode
    ? ""
    : `<div class="preview-banner">Preview — students do not see this banner.</div>` +
      (speech.items || speech.stimuli || speech.responses || speech.dictation
        ? `<div class="preview-banner">Read-aloud / speech-to-text controls appear only for students granted them.</div>`
        : "");

  return `<!doctype html>
<html lang="en"><head>
  <meta charset="utf-8">
  <!--
    E17: img-src is REQUIRED here. CSP policies intersect — they never relax
    each other — so the route header's "img-src 'self' data:" cannot widen a
    meta policy that omits img-src and therefore falls back to default-src
    'none'. Without this, every stem image, hotspot image, and drawing
    reference is blocked in the preview AND in the print / Save-as-PDF path,
    so a print-accommodation student receives a paper test with the diagrams
    missing. Keep this string in sync with CSP in app/preview/[id]/route.ts.
  -->
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'">
  <title>${title}${printMode ? "" : " — preview"}</title>
  <style>
    body { font: 16px -apple-system, system-ui, sans-serif; margin: 32px; color: #222; background: #fff; }
    h1 { font-size: 22px; margin: 0 0 8px; }
    .preview-banner { background: #fffae6; border: 1px solid #c1a200; color: #6a5300; padding: 6px 10px; font-size: 12px; border-radius: 4px; margin-bottom: 16px; }
    .item { padding: 16px 0; border-bottom: 1px solid #eee; }
    /* E5 slice 1: the stimulus block above a set. */
    .stimulus { margin: 20px 0 4px; padding: 12px 14px; background: #f5f7fb; border: 1px solid #d6dce8; border-left: 4px solid #0b5cd6; border-radius: 4px; }
    .instructions { margin: 12px 0 20px; padding: 12px 14px; border: 1px solid #d6dce8; border-radius: 4px; }
    .instructions-title { margin: 0 0 6px; font-size: 16px; }
    .instructions-body { white-space: pre-wrap; }
    .stimulus-label { margin: 0 0 6px; font-size: 12px; font-weight: 600; letter-spacing: .02em; text-transform: uppercase; color: #3a4a6a; }
    /* Multi-source stimulus slice 1 (2026-09-09): keep authored line breaks —
       a poem or a paragraphed passage collapsed into prose before. */
    .stimulus-body { margin: 0; white-space: pre-line; }
    .stimulus-empty { color: #9b5400; font-size: 12px; font-style: italic; }
    /* Multi-source stimulus slice 2: one labelled block per source, under the
       introduction. pre-line for the same reason .stimulus-body has it — a
       poem or a paragraphed article is authored with its line breaks. */
    .source { margin: 12px 0 0; padding: 10px 12px; background: #fff; border: 1px solid #d6dce8; border-radius: 4px; }
    .source-label { margin: 0 0 6px; font-size: 13px; font-weight: 600; color: #3a4a6a; }
    .source-body { margin: 0; white-space: pre-line; }
    .stimulus-source { margin-top: 8px; padding: 10px 12px; border: 1px dashed #8a94a6; border-radius: 4px; color: #3a4a6a; font-size: 13px; font-style: italic; }
    .stem { margin: 0 0 8px; white-space: pre-line; }
    .graph-stimulus { margin: 8px 0 12px; max-width: 480px; }
    .graph-stimulus svg { display: block; width: 100%; height: auto; }
    .graph-legend { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 14px; }
    .graph-alt { margin: 4px 0 0; font-size: 13px; color: #555; }
    .choice { display: block; margin: 6px 0; }
    .short-text { width: 100%; padding: 6px 8px; font-size: 14px; border: 1px solid #ccc; border-radius: 4px; }
    .essay { width: 100%; padding: 6px 8px; font-size: 14px; border: 1px solid #ccc; border-radius: 4px; font-family: inherit; resize: vertical; }
    .word-limit { color: #666; font-size: 12px; margin: 4px 0 0; }
    /* RT slice 4 (D-8): the formatted essay box — the client's look (paragraphs
       without margin, MLA first-line indent, one-level lists). */
    .essay-toolbar { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 6px; }
    /* RT-3 (hand-run 2026-10-07): the buttons cannot run here, so they must
       not look pressable — dimmed, with the not-allowed cursor. */
    .essay-toolbar .essay-tool { opacity: 0.5; cursor: not-allowed; }
    .essay-tool.tool-bold { font-weight: 700; }
    .essay-tool.tool-italic { font-style: italic; }
    .essay-tool.tool-underline { text-decoration: underline; }
    .essay-rich { position: relative; min-height: 120px; line-height: 1.5; overflow-y: auto; resize: vertical; cursor: text; }
    .essay-rich p { margin: 0; }
    .essay-rich p[data-indent="first"] { text-indent: 2em; }
    .essay-rich ul, .essay-rich ol { margin: 0; padding-left: 1.75em; }
    .essay-rich:empty::before, .essay-rich:has(> p:only-child > br:only-child)::before { content: attr(data-placeholder); position: absolute; top: 6px; left: 8px; color: #999; pointer-events: none; }
    .rich-note { color: #666; font-size: 12px; margin: 4px 0 0; }
    .rubric { margin: 10px 0 0; padding: 10px; background: #f7f8fa; border: 1px solid #e0e3ea; border-radius: 4px; }
    .rubric-title { font-weight: 600; font-size: 13px; margin: 0 0 6px; }
    .rubric-scroll { overflow-x: auto; }
    .rubric-matrix { border-collapse: collapse; font-size: 13px; min-width: 100%; }
    .rubric-matrix th, .rubric-matrix td { border: 1px solid #d5d9e2; padding: 4px 6px; text-align: left; vertical-align: top; }
    .rubric-matrix thead th { font-weight: 600; white-space: nowrap; }
    .rubric-matrix tbody th { font-weight: 600; min-width: 8em; }
    .rubric-matrix td { min-width: 10em; color: #444; }
    .rubric-cell-label { font-weight: 600; }
    .rubric-descriptor { margin-top: 2px; }
    .rubric-points { font-weight: 400; color: #666; }
    .unsupported { color: #9b5400; font-size: 12px; font-style: italic; margin: 4px 0 8px; }
    .math-error { color: #cc0000; background: #ffeeee; padding: 0 4px; border-radius: 2px; font-family: monospace; }
    .image-missing { color: #cc0000; background: #ffeeee; padding: 0 4px; border-radius: 2px; font-family: monospace; font-size: 12px; }
    .item-image { max-width: 100%; max-height: 360px; height: auto; display: block; margin: 8px 0; border: 1px solid #eee; border-radius: 4px; }
    .speech-bar { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 6px; }
    .item > .speech-bar:not(:first-child) { margin: 8px 0 0; }
    .accommodations-toolbar { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 16px; padding: 8px 10px; background: #f5f7fb; border: 1px solid #d6dce8; border-radius: 4px; }
    .tool-btn { display: inline-block; padding: 4px 10px; font-size: 12px; line-height: 1.4; background: #ffffff; border: 1px solid #c2c8d4; border-radius: 3px; color: #3a3f4a; cursor: default; user-select: none; }
    /* Print/PDF affordances (slice 34) — blank space for paper answers. */
    .print-choice { display: flex; align-items: baseline; gap: 8px; margin: 6px 0; }
    .mark { display: inline-block; width: 14px; height: 14px; border: 1.5px solid #333; flex: 0 0 auto; }
    .mark-radio { border-radius: 50%; }
    .mark-check { border-radius: 2px; }
    .choice-letter { font-weight: 600; }
    .write-line { border-bottom: 1px solid #333; height: 28px; margin: 8px 0; }
    .write-area { border: 1px solid #333; border-radius: 4px; min-height: 160px; margin: 8px 0; }
    /* Drawing background (docs/drawing-background-design.md): CSS graph paper
       at the client's 40px cell, screen and paper alike. print-color-adjust
       keeps the lines when the browser strips backgrounds for printing. Axes
       are deliberately not drawn on paper — a documented v1 limit. */
    .write-area--grid { min-height: 240px; background-color: #fff; background-image: repeating-linear-gradient(to right, #dfe3ea 0 1px, transparent 1px 40px), repeating-linear-gradient(to bottom, #dfe3ea 0 1px, transparent 1px 40px); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    /* Match items (slice 47) — static two-column layout, screen and paper. */
    .match-table { border-collapse: collapse; margin: 4px 0; }
    .match-table th { text-align: left; font-size: 13px; padding: 2px 12px 4px 0; }
    .match-table td { padding: 3px 12px 3px 0; vertical-align: baseline; }
    .match-slot { min-width: 26px; }
    .match-slot::after { content: ""; display: inline-block; width: 22px; height: 16px; border-bottom: 1px solid #333; }
    .match-letter { font-weight: 600; padding-left: 18px; }
    .match-hint { color: #666; font-size: 12px; margin: 4px 0 0; }
    /* Order items (slice 48). */
    .order-list { list-style: none; margin: 4px 0; padding: 0; }
    .order-entry { margin: 4px 0; }
    .order-letter { font-weight: 600; }
    .order-slots { display: flex; gap: 16px; margin: 8px 0 0; }
    .order-slot { display: inline-flex; align-items: baseline; gap: 6px; }
    .order-slot-num { font-size: 12px; color: #666; }
    /* Table items (E3) — the grid the student fills; blank cells on screen and paper. */
    .fill-table { border-collapse: collapse; margin: 6px 0; font-size: 14px; }
    .fill-table th, .fill-table td { border: 1px solid #999; padding: 4px 8px; text-align: left; vertical-align: top; }
    .fill-table th { background: #f5f7fb; font-weight: 600; }
    .fill-table .table-corner { font-weight: 600; }
    .fill-table .table-cell { min-width: 72px; height: 24px; }
    .fill-table-print .table-cell { height: 32px; }
    .fill-gap { display: inline-block; min-width: 96px; border-bottom: 1px solid #333; height: 1.2em; vertical-align: baseline; position: relative; margin: 0 2px; }
    .fill-gap-num { position: absolute; left: 2px; bottom: -2px; font-size: 10px; color: #666; }
    .fill-gap-print { min-width: 120px; }
    .fill-select { display: inline-block; position: relative; font-size: 14px; margin: 0 2px; padding: 1px 6px 1px 18px; border: 1px solid #888; border-radius: 4px; color: #666; background: #fff; vertical-align: baseline; }
    .fill-select-num { position: absolute; left: 4px; top: 1px; font-size: 10px; color: #666; }
    .fill-select-caret { margin-left: 6px; }
    .fill-options { margin: 4px 0; font-size: 14px; }
    .fill-options-label { font-weight: 600; margin-right: 6px; }
    .fill-option { margin-right: 16px; }
    /* Hotspot items (slice 49) — static numbered region outlines. */
    .hotspot-wrap { position: relative; display: inline-block; max-width: 100%; margin: 4px 0; }
    .hotspot-image { display: block; max-width: 100%; height: auto; border: 1px solid #eee; border-radius: 4px; }
    .hotspot-region { position: absolute; border: 2px solid #0b5cd6; border-radius: 3px; background: rgba(11, 92, 214, 0.08); }
    .hotspot-num { position: absolute; top: -1px; left: -1px; padding: 0 4px; font-size: 11px; font-weight: 600; color: #fff; background: #0b5cd6; border-radius: 2px 0 3px 0; }
    @media (prefers-color-scheme: dark) {
      body { background: #1a1a1a; color: #ddd; }
      .item { border-bottom-color: #333; }
      .short-text, .essay { background: transparent; color: inherit; border-color: #444; }
      .word-limit { color: #aaa; }
      .rubric { background: #22252c; border-color: #3a3f4a; }
      .rubric-matrix td { color: #bbb; }
      .rubric-matrix th, .rubric-matrix td { border-color: #3a3f4a; }
      .rubric-points { color: #999; }
      .preview-banner { background: #3b2e00; border-color: #6a5300; color: #f0d77a; }
      .accommodations-toolbar { background: #242832; border-color: #3a3f4a; }
      .tool-btn { background: #2d323d; border-color: #3a3f4a; color: #c8cdd6; }
      .stimulus { background: #22252c; border-color: #3a3f4a; border-left-color: #4c8dff; }
      .stimulus-label { color: #a9b6d3; }
      .source { background: #1e2128; border-color: #3a3f4a; }
      .source-label { color: #a9b6d3; }
      .fill-table th { background: #22252c; }
      .fill-table th, .fill-table td { border-color: #555; }
    }
    /* Slice 34: force a legible light page on paper and keep each item whole,
       regardless of the printing browser's system theme. */
    @page { margin: 18mm; }
    @media print {
      body { margin: 0; background: #fff; color: #000; }
      .item { break-inside: avoid; page-break-inside: avoid; border-bottom-color: #ccc; }
      .stimulus { background: #fff; border-color: #999; border-left-color: #000; break-inside: avoid; page-break-inside: avoid; }
      /* own_page: the stimulus starts a fresh sheet (decision 4.2).
         Multi-source stimulus slice 2: paper has no side-by-side, so
         side_by_side prints exactly like own_page. */
      .stimulus-own_page, .stimulus-side_by_side { break-before: page; page-break-before: always; }
      .source { background: #fff; border-color: #999; break-inside: avoid; page-break-inside: avoid; }
      .mark, .write-line, .write-area { border-color: #000; }
      .fill-table th { background: #fff; }
      .fill-table th, .fill-table td { border-color: #000; }
      .rubric { background: #fff; border-color: #999; }
      .rubric-matrix td, .rubric-points, .word-limit { color: #333; }
      .rubric-matrix th, .rubric-matrix td { border-color: #999; min-width: 0; }
      .rubric-scroll { overflow: visible; }
      .rubric-matrix { width: 100%; table-layout: fixed; break-inside: avoid; page-break-inside: avoid; }
    }
    /* KaTeX (inlined for the no-script CSP — see ADR 0009) */
    ${getKatexCss()}
  </style>
</head><body>
  ${bannerHtml}
  ${toolbarHtml}
  <h1>${title}</h1>
  ${instructionsHtml}
  ${itemsHtml || '<p class="unsupported">No items yet.</p>'}
</body></html>`;
}
