"use client";

import type { Rubric } from "@secure-test/schema";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  addPartialLevel,
  creditLevels,
  removeLevel,
  shortAnswerMax,
  updateLevel,
} from "@/lib/authoring/shortAnswerAi";

/**
 * AI short answer (2026-10-27): what earns credit, level by level, with the
 * points for each (the teacher sets them; partial credit is a level below
 * full). Stored as the item's holistic rubric.
 */
export function ShortAnswerAiKey({
  rubric,
  onChange,
  disabled,
}: {
  rubric: Rubric;
  onChange: (rubric: Rubric) => void;
  disabled: boolean;
}) {
  // Stored lowest to highest already (addPartialLevel inserts before full
  // credit), so the columns read like every other rubric view without a sort
  // that would move a column while its points are being typed.
  const levels = creditLevels(rubric);
  return (
    // min-w-0: a fieldset defaults to min-inline-size: min-content, so the
    // credit table would widen it past the editor card instead of scrolling
    // inside its own box (hand-check 1015, 2026-12-06).
    <fieldset className="min-w-0 space-y-3" disabled={disabled}>
      <legend className="text-sm font-medium">
        What earns credit{" "}
        <span className="font-normal text-muted-foreground">
          (out of {shortAnswerMax(rubric)} {shortAnswerMax(rubric) === 1 ? "point" : "points"})
        </span>
      </legend>
      <p className="text-xs text-muted-foreground">
        The AI scores each answer against these. Say what an answer must contain; list the answers you would
        accept. Anything less earns no credit.
      </p>
      {/* Rubric matrix slice 5: one row, the credit levels across the top,
          in stored order, which is lowest points first. */}
      <div className="min-w-0 overflow-x-auto" data-short-answer-key-grid="">
        <table className="border-collapse text-sm">
          <thead>
            <tr>
              {levels.map((level) => (
                <th
                  key={level.id}
                  scope="col"
                  className="min-w-[14rem] border border-border p-1.5 text-left align-top text-sm font-medium"
                >
                  <div className="flex items-center gap-2">
                    <span>{level.label}</span>
                    {levels.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="ml-auto"
                        onClick={() => onChange(removeLevel(rubric, level.id))}
                        aria-label={`Remove this ${level.label.toLowerCase()} level`}
                      >
                        <X className="size-4" aria-hidden />
                      </Button>
                    ) : null}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {levels.map((level) => (
                <td key={level.id} className="border border-border p-1.5 align-top">
                  <label className="flex items-center gap-1 text-sm">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      step={1}
                      value={level.points}
                      onChange={(e) => {
                        const n = Math.round(Number(e.target.value));
                        if (Number.isFinite(n) && n >= 1 && n <= 100) onChange(updateLevel(rubric, level.id, { points: n }));
                      }}
                      className="w-16 rounded-md border border-border bg-transparent px-2 py-1 text-sm"
                      aria-label={`${level.label} points`}
                    />
                    <span>{level.points === 1 ? "point" : "points"}</span>
                  </label>
                  <textarea
                    value={level.descriptor ?? ""}
                    onChange={(e) => onChange(updateLevel(rubric, level.id, { descriptor: e.target.value }))}
                    maxLength={2000}
                    rows={3}
                    placeholder="e.g. The number of births per 1,000 people in a year."
                    className="mt-1 w-full rounded-md border border-border bg-transparent px-3 py-2 text-sm"
                    aria-label={`What earns ${level.label.toLowerCase()}`}
                  />
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => onChange(addPartialLevel(rubric))}>
        <Plus className="mr-1 size-4" aria-hidden />
        Add a partial-credit level
      </Button>
    </fieldset>
  );
}
