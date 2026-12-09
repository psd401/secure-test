import type { Rubric } from "@secure-test/schema";

/**
 * A criterion the AI scorer cannot score with partial credit: worth 2 or
 * more points, with exactly two levels — the full points and zero ("4 points
 * maximum" / "not evident"). When the AI judges the work worth something in
 * between, no level carries those points and its score fails the rubric
 * check on every retry. Analytic and holistic rubrics only: a single-point
 * rubric's one level is expanded into its own below / meets / exceeds ladder.
 */
export function allOrNothingCriteria(rubric: Rubric): Array<{ id: string; name: string; points: number }> {
  if (rubric.style === "single_point") return [];
  return rubric.criteria.flatMap((c) => {
    if (c.levels.length !== 2) return [];
    const pts = c.levels.map((l) => l.points);
    const max = Math.max(...pts);
    const min = Math.min(...pts);
    return min === 0 && max >= 2 ? [{ id: c.id, name: c.name, points: max }] : [];
  });
}
