import type { Rubric } from "@secure-test/schema";

// Rubric matrix (James, 2026-12-06): every surface that shows a rubric draws
// it as a table — criteria down the side, performance levels across the top,
// the highest level on the right. This is the one place that decides the
// grid so the preview, the dialogs and (later) scoring and results agree.
// The client renderer (AssessmentPage.swift) carries a JavaScript port of the
// same rules; keep the two in step.
//
// The schema gives each criterion its own levels (packages/schema items.ts
// RubricCriterionSchema), so the grid is not guaranteed to be uniform:
//   - Each criterion's levels are ordered by points, lowest first (ties keep
//     the authored order), so the highest level sits on the right.
//   - A criterion with fewer levels than the widest one is padded on the
//     LEFT, so every criterion's top level lines up in the last column.
//   - A column whose cells all carry the same label gets that label as its
//     header; otherwise the header is empty and each cell shows its own label.
//   - single_point is the conventional three-column layout:
//     Concerns | Target | Advanced. Only Target holds the criterion's level;
//     the other two are blank space for the scorer's notes.

export interface RubricMatrixCell {
  levelId: string;
  label: string;
  points: number;
  descriptor: string;
}

export interface RubricMatrixColumn {
  /** The column's shared level label, or null when the cells disagree. */
  header: string | null;
}

export interface RubricMatrixRow {
  criterionId: string;
  name: string;
  /** One entry per column; null is an empty cell. */
  cells: (RubricMatrixCell | null)[];
}

export interface RubricMatrix {
  columns: RubricMatrixColumn[];
  rows: RubricMatrixRow[];
}

/** What the grid reads: a rubric, or a scoring view of one (the change-score
 * dialog's rubric carries no style; it is laid out as analytic). */
export interface RubricMatrixInput {
  style?: Rubric["style"];
  criteria: ReadonlyArray<{
    id: string;
    name: string;
    levels: ReadonlyArray<{ id: string; label: string; points: number; descriptor?: string }>;
  }>;
}

export const SINGLE_POINT_HEADERS = ["Concerns", "Target", "Advanced"] as const;

function toCell(level: RubricMatrixInput["criteria"][number]["levels"][number]): RubricMatrixCell {
  return {
    levelId: level.id,
    label: level.label,
    points: level.points,
    descriptor: level.descriptor ?? "",
  };
}

export function rubricMatrix(rubric: RubricMatrixInput): RubricMatrix {
  if (rubric.style === "single_point") {
    return {
      columns: SINGLE_POINT_HEADERS.map((header) => ({ header })),
      rows: rubric.criteria.map((c) => ({
        criterionId: c.id,
        name: c.name,
        cells: [null, c.levels[0] ? toCell(c.levels[0]) : null, null],
      })),
    };
  }

  const sorted = rubric.criteria.map((c) =>
    // Array.prototype.sort is stable, so equal points keep authored order.
    [...c.levels].sort((a, b) => a.points - b.points).map(toCell),
  );
  const width = Math.max(0, ...sorted.map((levels) => levels.length));
  const rows: RubricMatrixRow[] = rubric.criteria.map((c, i) => {
    const levels = sorted[i]!;
    const pad: null[] = Array.from({ length: width - levels.length }, () => null);
    return { criterionId: c.id, name: c.name, cells: [...pad, ...levels] };
  });

  const columns: RubricMatrixColumn[] = Array.from({ length: width }, (_, col) => {
    const labels = rows
      .map((r) => r.cells[col])
      .filter((cell): cell is RubricMatrixCell => cell !== null)
      .map((cell) => cell.label.trim());
    const first = labels[0];
    const shared = first !== undefined && labels.every((l) => l === first);
    return { header: shared ? first : null };
  });

  return { columns, rows };
}

/** Whether a cell should print its own label: only when its column has no
 * shared header. single_point's Target cell never does (the header says it). */
export function cellShowsLabel(matrix: RubricMatrix, col: number): boolean {
  return matrix.columns[col]?.header === null;
}

export function pointsText(points: number): string {
  return `${points} pt${points === 1 ? "" : "s"}`;
}
