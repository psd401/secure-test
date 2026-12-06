import type { Rubric } from "@secure-test/schema";
import { cellShowsLabel, pointsText, rubricMatrix } from "@/lib/rubric/matrix";

/** A rubric as a read-only criteria × levels table, highest level on the
 * right (grid rules: lib/rubric/matrix.ts). A wide rubric scrolls sideways
 * inside its own box rather than stretching the page. */
export function RubricMatrixTable({ rubric }: { rubric: Rubric }) {
  const matrix = rubricMatrix(rubric);
  const cellClass = "border border-border p-1.5 text-left align-top";
  return (
    <div className="overflow-x-auto" data-rubric-matrix="">
      <table className="min-w-full border-collapse text-xs">
        <thead>
          <tr>
            <th scope="col" className={`${cellClass} font-medium`}>
              Criterion
            </th>
            {matrix.columns.map((c, i) => (
              <th key={i} scope="col" className={`${cellClass} font-medium whitespace-nowrap`}>
                {c.header ?? ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matrix.rows.map((row) => (
            <tr key={row.criterionId}>
              <th scope="row" className={`${cellClass} min-w-[8rem] font-medium`}>
                {row.name}
              </th>
              {row.cells.map((cell, col) => (
                <td key={col} className={`${cellClass} min-w-[10rem]`}>
                  {cell === null ? null : (
                    <>
                      {cellShowsLabel(matrix, col) ? (
                        <span className="font-medium">{cell.label} </span>
                      ) : null}
                      <span className="text-muted-foreground">({pointsText(cell.points)})</span>
                      {cell.descriptor ? (
                        <div className="mt-0.5 text-muted-foreground">{cell.descriptor}</div>
                      ) : null}
                    </>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
