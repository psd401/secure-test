import type { Rubric, RubricCriterion, RubricLevel } from "@secure-test/schema";

// Rubric matrix slice 5 (James, 2026-12-06): the rubric editor is a grid —
// criteria down the side, levels across the top — laid out by the same rules
// as every other rubric view (lib/rubric/matrix.ts): each criterion's levels
// lowest points first, a shorter criterion padded on the LEFT so top levels
// line up, a column whose labels agree carrying that label as its header.
//
// Decisions 5.1 / 5.2: each cell still edits its own level (labels, points
// and level counts may differ per criterion — weighting and uploaded rubrics
// keep working); a shared label is edited once, in the header, for the whole
// column. While a points box has focus its criterion keeps the order it had
// (`frozen`), so a column does not jump under the teacher's cursor; the
// level settles into place when the box loses focus. Display only: nothing
// here reorders the stored levels.

export interface EditorGridColumn {
  /** The column's shared (trimmed) label, or null when the cells disagree. */
  header: string | null;
}

export interface EditorGridRow {
  criterionIndex: number;
  /** One entry per column: the index into `criteria[ci].levels`, or null (padding). */
  cells: (number | null)[];
}

export interface EditorGrid {
  columns: EditorGridColumn[];
  rows: EditorGridRow[];
}

/** A criterion whose level order is held while one of its points boxes has focus. */
export interface FrozenOrder {
  criterionId: string;
  levelIds: string[];
}

/** Level indexes lowest points first, ties in stored order. */
function sortedIndexes(levels: readonly RubricLevel[]): number[] {
  return levels
    .map((l, i) => ({ points: l.points, i }))
    .sort((a, b) => a.points - b.points || a.i - b.i)
    .map((e) => e.i);
}

function orderFor(levels: readonly RubricLevel[], criterionId: string, frozen: FrozenOrder | null): number[] {
  if (!frozen || frozen.criterionId !== criterionId) return sortedIndexes(levels);
  // The held order, then anything added since (a level cannot be added while
  // a points box has focus, but stay total rather than drop a level).
  const byId = new Map(levels.map((l, i) => [l.id, i] as const));
  const held = frozen.levelIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  const rest = sortedIndexes(levels).filter((i) => !held.includes(i));
  return [...held, ...rest];
}

export function editorGrid(rubric: Rubric, frozen: FrozenOrder | null = null): EditorGrid {
  const orders = rubric.criteria.map((c) => orderFor(c.levels, c.id, frozen));
  const width = Math.max(0, ...orders.map((o) => o.length));
  const rows: EditorGridRow[] = orders.map((order, ci) => ({
    criterionIndex: ci,
    cells: [...Array.from({ length: width - order.length }, () => null), ...order],
  }));
  const columns: EditorGridColumn[] = Array.from({ length: width }, (_, col) => {
    const labels = rows.flatMap((r) => {
      const li = r.cells[col];
      return li === null || li === undefined ? [] : [rubric.criteria[r.criterionIndex]!.levels[li]!.label.trim()];
    });
    const first = labels[0];
    return { header: first !== undefined && labels.every((l) => l === first) ? first : null };
  });
  return { columns, rows };
}

/** The current display order of one criterion's levels, as level ids — what
 * a points box holds while it has focus. */
export function displayOrder(rubric: Rubric, criterionIndex: number, frozen: FrozenOrder | null = null): string[] {
  const c = rubric.criteria[criterionIndex];
  if (!c) return [];
  return orderFor(c.levels, c.id, frozen).map((i) => c.levels[i]!.id);
}

/** Rename every level in a shared-label column at once. */
export function renameColumn(rubric: Rubric, grid: EditorGrid, col: number, label: string): Rubric {
  const targets = new Map<number, number>();
  for (const r of grid.rows) {
    const li = r.cells[col];
    if (li !== null && li !== undefined) targets.set(r.criterionIndex, li);
  }
  return {
    ...rubric,
    criteria: rubric.criteria.map((c, ci) =>
      targets.has(ci)
        ? { ...c, levels: c.levels.map((l, li) => (li === targets.get(ci) ? { ...l, label } : l)) }
        : c,
    ),
  };
}

/**
 * "+ Add level": a new highest level on every criterion — the new right-hand
 * column. Each criterion's new level is worth one more than its own top
 * level, so it lands on the right without disturbing any weighting.
 */
export function addLevelColumn(rubric: Rubric, newId: () => string): Rubric {
  const width = Math.max(0, ...rubric.criteria.map((c) => c.levels.length));
  const label = `Level ${width + 1}`;
  return {
    ...rubric,
    criteria: rubric.criteria.map((c) => {
      const top = Math.max(0, ...c.levels.map((l) => l.points));
      return { ...c, levels: [...c.levels, { id: newId(), label, points: top + 1 }] };
    }),
  };
}

/**
 * "+ Add criterion" in a grid: a new row on the rubric's existing scale —
 * the widest criterion's level labels and points, fresh ids, no descriptors —
 * so it lines up under the headers instead of padding a default two-level
 * scale into the right-hand columns. Null when there is no criterion to copy
 * (the caller seeds its own default).
 */
export function criterionOnScale(rubric: Rubric, name: string, newId: () => string): RubricCriterion | null {
  const widest = rubric.criteria.reduce<RubricCriterion | null>(
    (best, c) => (best === null || c.levels.length > best.levels.length ? c : best),
    null,
  );
  if (!widest) return null;
  return {
    id: newId(),
    name,
    levels: widest.levels.map((l) => ({ id: newId(), label: l.label, points: l.points })),
  };
}
