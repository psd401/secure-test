import type { Rubric } from "@secure-test/schema";
import { scoringView } from "@/lib/ai/essayScorer/scoreCore";
import { rubricMatrix, type RubricMatrix } from "@/lib/rubric/matrix";

// Rubric matrix slice 4 (James, 2026-12-06): a scored rubric reads as the
// whole criteria × levels table with the chosen cell marked, wherever a
// score is shown — results, the queue's AI reasoning, print, the work packet
// and the Google Doc.
//
// It lays out the SCORING view (`scoringView`), because that is what a score
// picks from: a single-point criterion reads Below / Meets / Exceeds target.
//
// Null — and the caller keeps its chosen-level table (decision 4.6) — when
// there is no rubric, no criterion score, or a stored pick that no longer
// lands on a cell, or lands on one now worth different points (the rubric was
// edited after the score was written). A table with a missing mark would read
// as "no level chosen", and a mark beside other points would contradict the
// score — the chosen-level table prints the stored points instead.

export interface ScoredRubricMatrix extends RubricMatrix {
  /** criterion id → the chosen level id. Criteria with no score are absent. */
  picks: Record<string, string>;
  /** criterion id → the score's comment on that criterion, when it wrote one. */
  comments: Record<string, string>;
}

interface StoredCriterionScore {
  criterion_id?: unknown;
  level_id?: unknown;
  points?: unknown;
  rationale?: unknown;
}

/** The stored criterion scores as id pairs and comments; skips malformed entries. */
function readCriterionScores(
  rationale: unknown,
): Array<{ criterion: string; level: string; points: number | null; comment: string | null }> {
  if (!rationale || typeof rationale !== "object") return [];
  const raw = (rationale as { criterion_scores?: unknown }).criterion_scores;
  if (!Array.isArray(raw)) return [];
  const out: Array<{ criterion: string; level: string; points: number | null; comment: string | null }> = [];
  for (const entry of raw as StoredCriterionScore[]) {
    if (!entry || typeof entry !== "object") continue;
    if (typeof entry.criterion_id !== "string" || typeof entry.level_id !== "string") continue;
    const text = typeof entry.rationale === "string" ? entry.rationale.trim() : "";
    out.push({
      criterion: entry.criterion_id,
      level: entry.level_id,
      points: typeof entry.points === "number" ? entry.points : null,
      comment: text || null,
    });
  }
  return out;
}

/**
 * The rubric as a table with a score's picks marked.
 *
 * `commentsFrom` (optional) is a second rationale whose per-criterion
 * comments fill the comment column — the feedback release shows the FINAL
 * score's levels beside the AI row's comments (D-3 / D-10). Without it the
 * comments come from `rationale` itself.
 */
export function scoredRubricMatrix(
  rubric: Rubric | null | undefined,
  rationale: unknown,
  commentsFrom?: unknown,
): ScoredRubricMatrix | null {
  if (!rubric) return null;
  const scored = readCriterionScores(rationale);
  if (scored.length === 0) return null;
  const matrix = rubricMatrix(scoringView(rubric));
  const rows = new Map(matrix.rows.map((r) => [r.criterionId, r] as const));
  const picks: Record<string, string> = {};
  for (const s of scored) {
    const row = rows.get(s.criterion);
    const cell = row?.cells.find((c) => c?.levelId === s.level);
    if (!cell || (s.points !== null && s.points !== cell.points)) return null;
    picks[s.criterion] = s.level;
  }
  const comments: Record<string, string> = {};
  const source = commentsFrom === undefined ? scored : readCriterionScores(commentsFrom);
  for (const s of source) {
    if (s.comment && rows.has(s.criterion)) comments[s.criterion] = s.comment;
  }
  return { ...matrix, picks, comments };
}

/** The rubric as a table with nothing marked, for comments that come with no
 * levels (an AI row's feedback on a question whose levels are not shown). */
export function unscoredRubricMatrix(
  rubric: Rubric | null | undefined,
  commentsFrom: unknown,
): ScoredRubricMatrix | null {
  if (!rubric) return null;
  const matrix = rubricMatrix(scoringView(rubric));
  const rows = new Set(matrix.rows.map((r) => r.criterionId));
  const comments: Record<string, string> = {};
  for (const s of readCriterionScores(commentsFrom)) {
    if (s.comment && rows.has(s.criterion)) comments[s.criterion] = s.comment;
  }
  return { ...matrix, picks: {}, comments };
}

export function hasComments(m: ScoredRubricMatrix): boolean {
  return Object.keys(m.comments).length > 0;
}
