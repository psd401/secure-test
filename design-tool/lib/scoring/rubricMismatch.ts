// What a teacher is told when the AI's score did not fit the rubric
// (2026-12-09). Most often the AI wanted points that no level of a criterion
// offers — partial credit on an all-or-nothing criterion ("4 or 0") — and
// retrying gives the same answer, so the copy points at the rubric, not at
// the button.

function criteriaToFix(named: number): string {
  if (named === 1) return "that criterion";
  if (named > 1) return "those criteria";
  return "each criterion";
}

/** The scoring queue's detail for one answer (the rescore route). */
export function rubricMismatchDetail(criterion: string | null): string {
  const where = criterion ? ` at “${criterion}”` : "";
  return (
    `The AI's score didn't fit the rubric${where}: it chose points that no level there offers. ` +
    `Retrying won't help. Give ${criteriaToFix(criterion ? 1 : 0)} a level for each point value, or score this answer by hand.`
  );
}

/** The Score with AI summary line for a batch. */
export function rubricMismatchSummary(count: number, criteria: readonly string[]): string {
  const them = count === 1 ? "it" : "them";
  const where =
    criteria.length === 0
      ? ""
      : ` at ${criteria.map((c) => `“${c}”`).join(", ")}`;
  return (
    `${count} couldn't be scored: the AI's score didn't fit the rubric${where} ` +
    "(it chose points no level offers). Retrying won't help. Give " +
    `${criteriaToFix(criteria.length)} a level for each point value, ` +
    `or score ${them} by hand.`
  );
}
