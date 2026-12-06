"use client";

import { useState } from "react";
import type { Rubric, RubricCriterion, RubricLevel } from "@secure-test/schema";
import {
  addLevelColumn,
  displayOrder,
  editorGrid,
  renameColumn,
  type FrozenOrder,
} from "@/lib/rubric/editorGrid";

/**
 * Rubric matrix slice 5: the rubric's criteria and levels as one editable
 * grid (layout rules: lib/rubric/editorGrid.ts). Each cell edits its own
 * level — points and descriptor, plus its label when the column's labels
 * differ; a label every criterion shares is edited once, in the header.
 * single_point is one "Target" column (the scorer's Below / Exceeds columns
 * hold no authored text). Scrolls sideways inside its box when wide.
 */
export function RubricGridEditor({
  rubric,
  onChange,
  onAddCriterion,
  disabled,
}: {
  rubric: Rubric;
  onChange: (rubric: Rubric) => void;
  /** A fresh criterion shaped for the current style (RubricEditor owns the defaults). */
  onAddCriterion: () => void;
  disabled?: boolean;
}) {
  // The criterion whose points box has focus keeps its column order until blur.
  const [frozen, setFrozen] = useState<FrozenOrder | null>(null);
  const isHolistic = rubric.style === "holistic";
  const isSinglePoint = rubric.style === "single_point";
  const grid = editorGrid(rubric, frozen);

  function patchCriterion(ci: number, next: Partial<RubricCriterion>) {
    onChange({ ...rubric, criteria: rubric.criteria.map((c, i) => (i === ci ? { ...c, ...next } : c)) });
  }
  function patchLevel(ci: number, li: number, next: Partial<RubricLevel>) {
    patchCriterion(ci, { levels: rubric.criteria[ci]!.levels.map((l, i) => (i === li ? { ...l, ...next } : l)) });
  }

  const input = "w-full rounded-md border border-border bg-transparent px-2 py-1 text-sm";
  const cellClass = "border border-border p-1.5 align-top";

  return (
    <div className="space-y-2">
      <div className="min-w-0 overflow-x-auto" data-rubric-grid-editor="">
        <table className="border-collapse text-sm">
          <thead>
            <tr>
              <th scope="col" className={`${cellClass} min-w-[9rem] text-left text-xs font-medium`}>
                Criterion
              </th>
              {grid.columns.map((c, col) => (
                <th key={col} scope="col" className={`${cellClass} min-w-[12rem] text-left text-xs font-medium`}>
                  {isSinglePoint ? (
                    "Target"
                  ) : c.header !== null ? (
                    <input
                      value={c.header}
                      onChange={(e) => onChange(renameColumn(rubric, grid, col, e.target.value))}
                      disabled={disabled}
                      className={input}
                      aria-label={`Level name for column ${col + 1}`}
                    />
                  ) : (
                    <span className="text-muted-foreground">Level names differ — set in each cell</span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((row) => {
              const ci = row.criterionIndex;
              const c = rubric.criteria[ci]!;
              return (
                <tr key={c.id}>
                  <th scope="row" className={`${cellClass} text-left font-normal`}>
                    <div className="flex items-start gap-1">
                      <input
                        value={c.name}
                        placeholder={isHolistic ? "Overall" : `Criterion ${ci + 1}`}
                        onChange={(e) => patchCriterion(ci, { name: e.target.value })}
                        disabled={disabled}
                        className={`${input} font-medium`}
                        aria-label={`Criterion ${ci + 1} name`}
                      />
                      {!isHolistic ? (
                        <button
                          type="button"
                          onClick={() =>
                            onChange({ ...rubric, criteria: rubric.criteria.filter((_, i) => i !== ci) })
                          }
                          disabled={disabled || rubric.criteria.length <= 1}
                          className="rounded border border-border px-1.5 py-0.5 text-sm disabled:opacity-30"
                          aria-label={`Remove criterion ${c.name || ci + 1}`}
                        >
                          ✕
                        </button>
                      ) : null}
                    </div>
                  </th>
                  {row.cells.map((li, col) => {
                    if (li === null) return <td key={col} className={`${cellClass} bg-muted/40`} />;
                    const l = c.levels[li]!;
                    // Named as the teacher sees the column ("Target" on single point).
                    const levelName = isSinglePoint ? "Target" : l.label || `level ${col + 1}`;
                    const where = `${c.name || `criterion ${ci + 1}`}, ${levelName}`;
                    return (
                      <td key={l.id} className={cellClass}>
                        <div className="space-y-1">
                          {!isSinglePoint && grid.columns[col]!.header === null ? (
                            <input
                              value={l.label}
                              placeholder="Level name"
                              onChange={(e) => patchLevel(ci, li, { label: e.target.value })}
                              disabled={disabled}
                              className={input}
                              aria-label={`Level name, ${c.name || `criterion ${ci + 1}`}`}
                            />
                          ) : null}
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={l.points}
                              onFocus={() =>
                                setFrozen({ criterionId: c.id, levelIds: displayOrder(rubric, ci, frozen) })
                              }
                              onBlur={() => setFrozen(null)}
                              onChange={(e) =>
                                patchLevel(ci, li, { points: Math.max(0, Number(e.target.value) || 0) })
                              }
                              disabled={disabled}
                              className="w-20 rounded-md border border-border bg-transparent px-2 py-1 text-sm"
                              aria-label={`Points, ${where}`}
                            />
                            <span className="text-xs text-muted-foreground">pts</span>
                            {!isSinglePoint ? (
                              <button
                                type="button"
                                onClick={() =>
                                  patchCriterion(ci, { levels: c.levels.filter((_, i) => i !== li) })
                                }
                                disabled={disabled || c.levels.length <= 2}
                                className="ml-auto rounded border border-border px-1.5 py-0.5 text-sm disabled:opacity-30"
                                aria-label={`Remove level, ${where}`}
                              >
                                ✕
                              </button>
                            ) : null}
                          </div>
                          <textarea
                            value={l.descriptor ?? ""}
                            placeholder="Descriptor (optional)"
                            rows={2}
                            maxLength={2000}
                            onChange={(e) =>
                              patchLevel(ci, li, {
                                descriptor: e.target.value === "" ? undefined : e.target.value,
                              })
                            }
                            disabled={disabled}
                            className={input}
                            aria-label={`Descriptor, ${where}`}
                          />
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        {!isSinglePoint ? (
          <button
            type="button"
            onClick={() => onChange(addLevelColumn(rubric, () => crypto.randomUUID()))}
            disabled={disabled}
            className="rounded-md border border-border px-3 py-1 text-sm hover:bg-accent disabled:opacity-30"
          >
            + Add level
          </button>
        ) : null}
        {!isHolistic ? (
          <button
            type="button"
            onClick={onAddCriterion}
            disabled={disabled}
            className="rounded-md border border-border px-3 py-1 text-sm hover:bg-accent disabled:opacity-30"
          >
            + Add criterion
          </button>
        ) : null}
      </div>
    </div>
  );
}
