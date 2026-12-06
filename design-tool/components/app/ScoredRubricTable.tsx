import { cellShowsLabel, pointsText } from "@/lib/rubric/matrix";
import { hasComments, type ScoredRubricMatrix } from "@/lib/rubric/scoredMatrix";

/** A scored rubric as the whole criteria × levels table with the chosen
 * cell marked (rubric matrix slice 4; model: lib/rubric/scoredMatrix.ts).
 *
 * `variant="screen"` styles with the app's classes and scrolls sideways when
 * wide. `variant="paper"` emits plain markup (`table.rubric-matrix`,
 * `td.picked`) for the print and work-packet pages to style in their own
 * stylesheets. Either way the chosen cell also carries a ✓ and a screen-reader
 * "Chosen:", so it reads without colour (decision 4.4). */
export function ScoredRubricTable({
  matrix,
  showPoints = true,
  commentsHeading = "Why",
  variant = "screen",
}: {
  matrix: ScoredRubricMatrix;
  showPoints?: boolean;
  commentsHeading?: string;
  variant?: "screen" | "paper";
}) {
  const comments = hasComments(matrix);
  const screen = variant === "screen";
  const cell = screen ? "border border-border px-2 py-1 text-left align-top text-xs" : undefined;
  const head = screen ? `${cell} bg-muted font-medium` : undefined;
  const table = (
    <table className={screen ? "min-w-max border-collapse" : "rubric-matrix"} data-scored-rubric="">
      <thead>
        <tr>
          <th scope="col" className={head}>
            Criterion
          </th>
          {matrix.columns.map((c, i) => (
            <th key={i} scope="col" className={head}>
              {c.header ?? ""}
            </th>
          ))}
          {comments ? (
            <th scope="col" className={head}>
              {commentsHeading}
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {matrix.rows.map((row) => (
          <tr key={row.criterionId}>
            <th scope="row" className={screen ? `${cell} font-medium` : undefined}>
              {row.name}
            </th>
            {row.cells.map((c, col) => {
              if (c === null) return <td key={col} className={cell} />;
              const picked = matrix.picks[row.criterionId] === c.levelId;
              const pickedClass = screen
                ? `${cell} max-w-[14rem] ${picked ? "bg-primary font-medium text-primary-foreground" : ""}`
                : picked
                  ? "picked"
                  : undefined;
              return (
                <td key={col} className={pickedClass} data-picked={picked ? "" : undefined}>
                  {picked ? (
                    <>
                      <span aria-hidden="true">✓ </span>
                      <span className="sr-only">Chosen: </span>
                    </>
                  ) : null}
                  {cellShowsLabel(matrix, col) ? <span className={screen ? "font-medium" : "level"}>{c.label} </span> : null}
                  {showPoints ? <span>({pointsText(c.points)})</span> : null}
                  {c.descriptor ? (
                    <span className={screen ? "mt-0.5 block" : "descriptor"}>{c.descriptor}</span>
                  ) : null}
                </td>
              );
            })}
            {comments ? (
              <td className={screen ? `${cell} max-w-[18rem] text-muted-foreground` : "comment"}>
                {matrix.comments[row.criterionId] ?? "—"}
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
  return screen ? <div className="min-w-0 overflow-x-auto">{table}</div> : table;
}
