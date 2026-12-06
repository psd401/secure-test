import { cellShowsLabel, pointsText, rubricMatrix, type RubricMatrixInput } from "@/lib/rubric/matrix";

/** The rubric as a criteria × levels table where scoring is a click on a
 * cell (rubric matrix slice 3). One pick per criterion; the picked cell is
 * filled. Descriptors are always visible — they used to hide in a hover
 * tooltip on a row of level buttons.
 *
 * `rubric` is the SCORING view (`scoringView`): single-point rubrics arrive
 * already expanded to Below / Meets / Exceeds target, so they draw as three
 * ordinary columns. The grid rules are lib/rubric/matrix.ts. */
export function RubricMatrixPicker({
  rubric,
  selection,
  onPick,
  disabled,
}: {
  rubric: RubricMatrixInput;
  /** criterion id → picked level id. */
  selection: Record<string, string | undefined>;
  onPick: (criterionId: string, levelId: string) => void;
  disabled?: boolean;
}) {
  const matrix = rubricMatrix(rubric);
  const cellClass = "border border-border text-left align-top";
  return (
    <div className="overflow-x-auto" data-rubric-picker="">
      <table className="min-w-full border-collapse text-xs">
        <thead>
          <tr>
            <th scope="col" className={`${cellClass} p-1.5 font-medium`}>
              Criterion
            </th>
            {matrix.columns.map((c, i) => (
              <th key={i} scope="col" className={`${cellClass} p-1.5 font-medium whitespace-nowrap`}>
                {c.header ?? ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matrix.rows.map((row) => (
            <tr key={row.criterionId}>
              <th scope="row" className={`${cellClass} min-w-[7rem] p-1.5 font-medium`}>
                {row.name}
              </th>
              {row.cells.map((cell, col) => {
                if (cell === null) return <td key={col} className={cellClass} />;
                const picked = selection[row.criterionId] === cell.levelId;
                const showLabel = cellShowsLabel(matrix, col);
                return (
                  <td key={col} className={`${cellClass} min-w-[9rem] p-0`}>
                    <button
                      type="button"
                      disabled={disabled}
                      aria-pressed={picked}
                      data-level-id={cell.levelId}
                      onClick={() => onPick(row.criterionId, cell.levelId)}
                      className={`block h-full w-full p-1.5 text-left disabled:opacity-60 ${
                        picked
                          ? "bg-primary text-primary-foreground"
                          : "hover:bg-accent"
                      }`}
                    >
                      {/* Screen readers get the criterion and level with the
                          cell's own text; sighted scorers read the headers. */}
                      <span className="sr-only">
                        {row.name}: {showLabel ? "" : `${cell.label}, `}
                      </span>
                      {showLabel ? <span className="font-medium">{cell.label} </span> : null}
                      <span className={picked ? "" : "text-muted-foreground"}>
                        ({pointsText(cell.points)})
                      </span>
                      {cell.descriptor ? <span className="mt-0.5 block">{cell.descriptor}</span> : null}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
