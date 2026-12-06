import { escapeHtml } from "@/lib/escapeHtml";
import { cellShowsLabel, pointsText } from "@/lib/rubric/matrix";
import { hasComments, type ScoredRubricMatrix } from "@/lib/rubric/scoredMatrix";

// The scored rubric table as HTML, for the Google Doc (Drive converts the
// HTML on upload). The chosen cell is marked three ways so it survives any
// rendering, including black-and-white print (decision 4.4): a ✓, bold text
// and a shaded, thick-bordered cell. Inline styles only — Drive's importer
// ignores stylesheets.

export interface ScoredMatrixHtmlOptions {
  /** Points in each cell; false when no score is shown (decision 4.2). */
  showPoints: boolean;
  /** Heading of the comments column, shown only when a comment exists. */
  commentsHeading: string;
}

const PICKED_STYLE = "background-color:#d9e7dd;border:3px solid #000000;font-weight:bold";

export function scoredMatrixHtml(m: ScoredRubricMatrix, opts: ScoredMatrixHtmlOptions): string {
  const comments = hasComments(m);
  const head =
    `<tr><th>Criterion</th>` +
    m.columns.map((c) => `<th>${c.header === null ? "" : escapeHtml(c.header)}</th>`).join("") +
    (comments ? `<th>${escapeHtml(opts.commentsHeading)}</th>` : "") +
    `</tr>`;
  const body = m.rows
    .map((row) => {
      const cells = row.cells
        .map((cell, col) => {
          if (cell === null) return "<td></td>";
          const picked = m.picks[row.criterionId] === cell.levelId;
          const parts: string[] = [];
          if (picked) parts.push("✓ ");
          if (cellShowsLabel(m, col)) parts.push(`${escapeHtml(cell.label)} `);
          if (opts.showPoints) parts.push(`(${escapeHtml(pointsText(cell.points))})`);
          if (cell.descriptor) parts.push(`<br>${escapeHtml(cell.descriptor)}`);
          return picked ? `<td style="${PICKED_STYLE}">${parts.join("")}</td>` : `<td>${parts.join("")}</td>`;
        })
        .join("");
      const comment = comments ? `<td>${escapeHtml(m.comments[row.criterionId] ?? "")}</td>` : "";
      return `<tr><td><b>${escapeHtml(row.name)}</b></td>${cells}${comment}</tr>`;
    })
    .join("");
  return `<table border="1">${head}${body}</table>`;
}
