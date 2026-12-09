import type { Rubric } from "@secure-test/schema";
import { allOrNothingWarning } from "@/lib/rubric/allOrNothing";

/**
 * Under an essay's Scoring method: an all-or-nothing criterion leaves the AI
 * no level for partial credit (2026-12-09). A warning, not a block — the
 * teacher may mean it. Renders nothing when there is nothing to warn about.
 */
export function AllOrNothingNote({
  item,
}: {
  item: { type: string; scoring_method?: string | null; rubric?: Rubric | null };
}) {
  const warning = allOrNothingWarning(item);
  if (!warning) return null;
  return (
    <p
      role="note"
      className="mt-1 max-w-md rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
    >
      {warning}
    </p>
  );
}
