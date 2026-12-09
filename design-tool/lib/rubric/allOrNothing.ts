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

/**
 * The editor's warning for an AI- or hybrid-scored essay whose rubric has an
 * all-or-nothing criterion (James 2026-12-09: warn, not block — a teacher may
 * mean it). Shown before publishing, because once a test is published its
 * rubric is locked and the failures only appear after students hand in.
 * null when there is nothing to warn about.
 */
export function allOrNothingWarning(item: {
  type: string;
  scoring_method?: string | null;
  rubric?: Rubric | null;
}): string | null {
  if (item.type !== "essay" || !item.rubric) return null;
  if (item.scoring_method !== "ai" && item.scoring_method !== "hybrid") return null;
  const hits = allOrNothingCriteria(item.rubric);
  if (hits.length === 0) return null;
  const which =
    hits.length === 1
      ? `${hits[0]!.points} or 0 for “${hits[0]!.name}”`
      : `full points or 0 for ${hits.map((h) => `“${h.name}” (${h.points})`).join(", ")}`;
  return (
    `The AI can only give ${which}. If an answer can earn partial credit, the AI's score ` +
    `won't fit the rubric and that answer goes unscored — add a level for each point value. ` +
    `If all-or-nothing is what you mean, keep it as it is.`
  );
}
