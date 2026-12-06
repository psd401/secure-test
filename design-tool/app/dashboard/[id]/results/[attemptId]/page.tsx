import Link from "next/link";
import { DeleteAttemptAndReturn } from "./DeleteAttemptAndReturn";
import { notFound, redirect } from "next/navigation";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  attempt_events,
  attempt_feedback,
  attempts,
  google_doc_releases,
  items,
  response_feedback,
  responses,
  scores,
  students,
  type ItemRow,
  type ScoreRow,
} from "@/db/schema";
import { readStaffSessionFromCookies } from "@/lib/auth/session";
import { extractAssetRefsFromMany } from "@/lib/items/extractAssetRefs";
import { resolveAssessmentAssets } from "@/lib/assets/assessmentAssets";
import { renderItemContent } from "@/lib/items/renderItemContent";
import { describeAnswer, type AnswerLine } from "@/lib/reporting/answerView";
import { renderFillBlankAnswerHtml } from "@/lib/reporting/fillBlankView";
import { renderShortTextAnswer } from "@/lib/reporting/shortTextView";
import { renderEssayAnswerHtml } from "@/lib/richText/renderEssayAnswer";
import {
  overallRationale,
  rubricScaleLine,
  rubricScoreRows,
  type RubricScoreRow,
} from "@/lib/reporting/rubricScoreView";
import { scoredRubricMatrix, type ScoredRubricMatrix } from "@/lib/rubric/scoredMatrix";
import { ScoredRubricTable } from "@/components/app/ScoredRubricTable";
import { buildTimeline } from "@/lib/reporting/timeline";
import { noScoreLabel } from "@/lib/scoring/competencyResult";
import { inStudentOption, optionByStudent } from "@/lib/competency/studentItems";
import { tableCellMatches, fillBlankHandScored } from "@/lib/scoring/auto";
import { attemptOneDisplay, buildResults, isUnscoredItem, itemMaxPoints } from "@/lib/scoring/results";
import { listSupersededScores } from "@/lib/scoring/supersededScores";
import { formatWhen } from "@/lib/ui/format";
import { UUID_RE } from "@/lib/uuid";
import { authorizeAssessment, levelSatisfies } from "@/lib/api/access";
import { SendToGoogleDocsControl } from "@/components/app/SendToGoogleDocsControl";
import { canSendToGoogleDocs, hasDocTextItems } from "@/lib/googleDocs/sendDialog";
import { loadFeedbackReleasePrefs } from "@/lib/reporting/feedbackReleasePrefs";
import { docUrl } from "@/lib/googleDocs/drive";
import { reopenNeedsEndTime } from "@/lib/api/attemptDeadline";
import { practiceAttemptIsCallers } from "@/lib/api/staffAttempt";
import { deadlineNote } from "../../attendanceView";
import { ExtendTimeAndReload } from "../ExtendTimeAndReload";
import { HandInAttemptAndReload } from "../HandInAttemptAndReload";
import { PassBackAndReload } from "../PassBackAndReload";
import { ChangeScoreAndReload } from "../ChangeScoreAndReload";
import { scoringView } from "@/lib/ai/essayScorer/scoreCore";
import { canChange, causeLine } from "@/lib/scoring/changeScoreDialog";
import { finalMethodWord } from "@/lib/scoring/methodLabel";
import { alertsForAttempt } from "@/lib/safeguarding/alertQueries";
import { SafeguardingPanel, type PanelAlert } from "@/components/app/SafeguardingPanel";
import { CopyTextButton } from "@/components/app/CopyTextButton";
import { RestoreVersionControl } from "@/components/app/RestoreVersionControl";
import { TeacherFeedbackBox } from "@/components/app/TeacherFeedbackBox";
import { listAnswerHistory, type AnswerRevisionView } from "@/lib/api/answerHistory";
import {
  revisionMeasure,
  revisionReasonNote,
  revisionText,
} from "@/lib/reporting/answerHistoryView";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string; attemptId: string }>;
}

/**
 * The one final score per response, and the newest proposal, split out.
 *
 * Pass back (docs/pass-back-design.md): a `superseded` row is deliberately
 * NOT a candidate for `proposed` — before this fix, the "newest non-final
 * row" test picked up a just-superseded score as if it were an unapproved AI
 * proposal, which would have shown "AI proposal: … (not counted)" for a
 * number that was in fact once the student's real final score. Superseded
 * rows appear only in the "Earlier scores" section below, via
 * `listSupersededScores`.
 */
function splitScores(rows: ScoreRow[]): {
  final: ScoreRow | null;
  proposed: ScoreRow | null;
} {
  let final: ScoreRow | null = null;
  let proposed: ScoreRow | null = null;
  for (const row of rows) {
    if (row.status === "final") final = row;
    else if (
      row.status === "proposed" &&
      (!proposed || row.created_at >= proposed.created_at)
    ) {
      proposed = row;
    }
  }
  return { final, proposed };
}

/**
 * D-6: the per-criterion reading of a rubric score — the chosen level and
 * its rationale — above the overall rationale, for FINAL and PROPOSED
 * scores alike (the teacher is reviewing, not publishing). Rows come from
 * `rubricScoreRows` so slice 5's print page renders the same reading.
 */
function RubricScoreDetail({
  rows,
  overall,
  scale = null,
  matrix = null,
}: {
  rows: RubricScoreRow[];
  overall: string | null;
  /** B1: "Rubric 6 of 8, scaled to 3 of 4 points" on a weighted question. */
  scale?: string | null;
  /** Rubric matrix slice 4: the whole rubric with the picks marked; null
   * keeps the chosen-level table (no rubric, or picks that no longer land). */
  matrix?: ScoredRubricMatrix | null;
}) {
  const scaleLine = scale ? <p className="mt-1 text-xs text-muted-foreground">{scale}</p> : null;
  if (rows.length === 0) {
    return overall || scaleLine ? (
      <>
        {scaleLine}
        {overall ? <p className="mt-1 text-xs text-muted-foreground">{overall}</p> : null}
      </>
    ) : null;
  }
  if (matrix) {
    return (
      <div className="mt-2">
        {scaleLine}
        <ScoredRubricTable matrix={matrix} />
        {overall ? <p className="mt-1 text-xs text-muted-foreground">{overall}</p> : null}
      </div>
    );
  }
  const cell = "border border-border px-2 py-1 align-top text-xs";
  return (
    <div className="mt-2">
      {scaleLine}
      <div className="overflow-x-auto">
        <table className="min-w-max border-collapse">
          <thead>
            <tr>
              <th className={`${cell} bg-muted text-left font-medium`}>
                Criterion
              </th>
              <th className={`${cell} bg-muted text-left font-medium`}>
                Level
              </th>
              <th className={`${cell} bg-muted text-left font-medium`}>
                Points
              </th>
              <th className={`${cell} bg-muted text-left font-medium`}>Why</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.criterion_id}>
                <td className={cell}>{r.criterion_name}</td>
                <td className={cell}>{r.level_label}</td>
                <td className={cell}>{r.points}</td>
                <td className={`${cell} text-muted-foreground`}>
                  {r.rationale ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {overall ? (
        <p className="mt-1 text-xs text-muted-foreground">{overall}</p>
      ) : null}
    </div>
  );
}

/**
 * Teacher feedback (docs/feedback-release-design.md, D-1 / D-4), read-only:
 * what a reader below edit level (or an admin not acting as the teacher) sees
 * in place of the box. Labelled by source like the box.
 */
function TeacherFeedbackText({ label, text }: { label: string; text: string }) {
  return (
    <div className="mt-3 border-t border-border pt-3" data-teacher-feedback>
      <p className="text-sm font-medium">{label}</p>
      <p className="mt-1 whitespace-pre-line text-sm">{text}</p>
    </div>
  );
}

function AnswerLines({ lines }: { lines: AnswerLine[] }) {
  if (lines.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing selected.</p>;
  }
  return (
    <ul className="space-y-1">
      {lines.map((line, i) => (
        <li key={i} className="text-sm">
          {line.correct === null ? null : (
            <span
              className={
                line.correct ? "text-success-foreground" : "text-destructive"
              }
              title={
                line.correct ? "Matches the key" : "Does not match the key"
              }
            >
              {line.correct ? "✓" : "✗"}{" "}
            </span>
          )}
          {line.text}
        </li>
      ))}
    </ul>
  );
}

/** The queue's grid, server-rendered: the student's cells with the key beside them. */
function TableGrid({
  item,
  cells,
}: {
  item: ItemRow;
  cells: Record<string, Record<string, string>>;
}) {
  const columns = item.config.columns ?? [];
  const rows = item.config.rows ?? [];
  const keys = item.config.cell_keys ?? {};
  const showLabels = rows.some((r) => r.label.trim().length > 0);
  const th =
    "border border-border bg-muted px-2 py-1 text-left text-xs font-medium";
  return (
    <div className="overflow-x-auto">
      <table className="min-w-max border-collapse text-sm">
        <thead>
          <tr>
            {showLabels ? (
              <th className={th}>{item.config.corner ?? ""}</th>
            ) : null}
            {columns.map((c) => (
              <th key={c.id} className={th}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              {showLabels ? <th className={th}>{r.label}</th> : null}
              {columns.map((c) => {
                const answer = cells[r.id]?.[c.id];
                const key = keys[r.id]?.[c.id];
                const ok =
                  key !== undefined
                    ? tableCellMatches(answer ?? "", key)
                    : null;
                return (
                  <td
                    key={c.id}
                    className="border border-border px-2 py-1 align-top"
                  >
                    <div>
                      {answer !== undefined && answer !== "" ? (
                        answer
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>
                    {key !== undefined ? (
                      <div
                        className={`text-xs ${ok ? "text-success-foreground" : "text-destructive"}`}
                      >
                        {ok ? "✓" : "✗"} expected {key}
                      </div>
                    ) : null}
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

/**
 * Answer history (docs/answer-history-design.md): earlier versions of one text
 * answer, newest saved first, collapsed. Each shows when the student saved it,
 * its size, why it was kept when that matters, the text, and Copy.
 */
function AnswerHistory({
  item,
  revisions,
  handedIn,
  restoreDisabledReason,
}: {
  item: ItemRow;
  revisions: AnswerRevisionView[];
  handedIn: boolean;
  /** Set while an open sitting holds the attempt (the route's `session_open`). */
  restoreDisabledReason?: string;
}) {
  return (
    <details className="mt-2 rounded border border-border p-2">
      <summary className="cursor-pointer text-xs font-medium">
        Earlier versions ({revisions.length})
      </summary>
      <ol className="mt-2 space-y-3">
        {revisions.map((rev) => {
          const text = revisionText(rev.response, item.config);
          const note = revisionReasonNote(rev.reason);
          return (
            <li key={rev.id}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>Saved {formatWhen(rev.saved_at)}</span>
                <span>· {revisionMeasure(rev.response)}</span>
                {note ? <span>· {note}</span> : null}
                <CopyTextButton text={text} />
                <RestoreVersionControl
                  revisionId={rev.id}
                  savedLabel={formatWhen(rev.saved_at)}
                  handedIn={handedIn}
                  disabledReason={restoreDisabledReason}
                />
              </div>
              {/* RT slice 2: a formatted essay version shows its formatting
                  through the one sanitising renderer (re-cleaned at render);
                  Copy above still copies the plain `text` (D-7). */}
              {item.type === "essay" && text !== "" ? (
                <blockquote
                  className="mt-1 max-h-64 overflow-y-auto whitespace-pre-wrap rounded bg-muted p-2 text-sm"
                  dangerouslySetInnerHTML={{ __html: renderEssayAnswerHtml(rev.response) }}
                />
              ) : (
                <blockquote className="mt-1 max-h-64 overflow-y-auto whitespace-pre-wrap rounded bg-muted p-2 text-sm">
                  {text === "" ? "(blank)" : text}
                </blockquote>
              )}
            </li>
          );
        })}
      </ol>
    </details>
  );
}

/** The page anchor of one answer — the safeguarding panel links to it. */
function answerAnchor(itemId: string): string {
  return `answer-${itemId}`;
}

/**
 * R1 (docs/reporting-design.md): one student's whole attempt on one page —
 * every item in order with what they answered, what it scored and who
 * scored it, plus the integrity timeline built from `attempt_events`.
 *
 * D-R5: owner-only, and the only door to it is the results matrix. An
 * attempt that is not this assessment's, or an assessment that is not this
 * teacher's, is `notFound()` — a report about a named child does not get a
 * distinguishing error.
 *
 * Identity, totals and the section label are `buildResults`' — the same
 * numbers the matrix shows, from one code path, so a per-student page can
 * never disagree with the row it was opened from.
 *
 * Time limit / unfinished attempts (D-1/B): `include_in_progress` means an
 * IN-PROGRESS attempt no longer 404s here — it renders with a "Not handed
 * in" badge, the answered count, every saved answer (no score section, since
 * nothing has been scored), and a Hand-in control beside Delete.
 */
export default async function AttemptResultPage({ params }: PageProps) {
  const session = await readStaffSessionFromCookies();
  if (!session) {
    redirect("/login?next=/dashboard");
  }
  const { id, attemptId } = await params;
  if (!UUID_RE.test(id) || !UUID_RE.test(attemptId)) {
    notFound();
  }

  const db = getDb();
  const access = await authorizeAssessment(db, session, id, "view", "read");
  if (!access.ok) {
    notFound();
  }
  const assessment = access.assessment;
  // Safeguarding alerts slice 2: an admin reading a teacher's page (D-7) sees
  // the alerts but does not acknowledge them — Acknowledge clears the
  // teacher's badge, and access-model D-6 keeps admin writes outside the admin surface to
  // Act as. The route refuses the same way.
  const canAcknowledge = access.via !== "admin";

  const [attempt] = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.id, attemptId), eq(attempts.assessment_id, id)))
    .limit(1);
  if (!attempt) {
    notFound();
  }

  const canDelete = attempt.practice
    ? await practiceAttemptIsCallers(db, attempt, session.sub)
    : levelSatisfies(access.level, "own");

  const results = await buildResults(id, {
    include_in_progress: true,
    // Practice (docs/practice-sitting-design.md, D-4): the one reader that
    // DOES show a practice attempt — reached only from the practice row, so
    // a teacher can read back their own answers and the integrity timeline.
    include_practice: true,
  });
  const row = results.rows.find((r) => r.attempt_id === attemptId);
  if (!row) {
    notFound();
  }

  const allItemRows = await db
    .select()
    .from(items)
    .where(eq(items.assessment_id, id))
    .orderBy(asc(items.position));
  // F-2 (CBA): a district assessment shows only this student's option (and
  // questions in no set) — the other options were never given to them.
  let studentOption: string | undefined;
  if (assessment.assigned_scope === "district") {
    const [owner] = await db
      .select({ ps: students.roster_ps_id })
      .from(students)
      .where(eq(students.id, attempt.student_id))
      .limit(1);
    if (owner?.ps) studentOption = (await optionByStudent(db, id, [owner.ps])).get(owner.ps);
  }
  const itemRows = allItemRows.filter((i) => inStudentOption(i, studentOption));

  // Row GD slice 4 (docs/google-docs-release-design.md): this teacher's own
  // Docs for this attempt (a co-teacher's are in their Drive, not linkable
  // here). Practice attempts are never released, so none is offered.
  const showGoogleDocs =
    !attempt.practice &&
    canSendToGoogleDocs({
      editLevel: levelSatisfies(access.level, "edit"),
      actingAs: Boolean(session.actor_sub),
      itemTypes: itemRows.map((i) => i.type),
    });
  // FR R-4: the dialog starts from this teacher's last send here.
  const docPrefs = showGoogleDocs ? await loadFeedbackReleasePrefs(db, session.sub, id) : null;
  const myReleases = showGoogleDocs
    ? await db
        .select()
        .from(google_doc_releases)
        .where(
          and(
            eq(google_doc_releases.attempt_id, attemptId),
            eq(google_doc_releases.sender_sub, session.sub),
          ),
        )
        .orderBy(desc(google_doc_releases.created_at))
    : [];

  // Stems reach this page rendered — math as KaTeX, image refs owner-scoped —
  // the same resolution the review queue does, for the same reason: a teacher
  // reading a student's answer should see the question as the student saw it.
  const stemRefs = extractAssetRefsFromMany(itemRows.map((i) => i.stem));
  // G-1: under the assessment's owner, with the assessment-scoped URL, so
  // a co-teacher sees the owner's pictures.
  const resolvedAssets = await resolveAssessmentAssets(db, access.assessment, stemRefs);

  const responseRows = await db
    .select()
    .from(responses)
    .where(eq(responses.attempt_id, attemptId));
  const responseByItem = new Map(responseRows.map((r) => [r.item_id, r]));

  // Teacher feedback (docs/feedback-release-design.md, D-4 / D-12): one
  // comment per answer and one overall, on a handed-in, non-practice attempt.
  // Written at score level and never by a non-impersonating admin (the routes
  // refuse that write the same way, SEC-03); everyone else who can read the
  // page reads the comments. Students see them only through a release (FR
  // slices 3–4) with Teacher feedback ticked.
  const showFeedback = row.status === "submitted" && !attempt.practice;
  const canWriteFeedback = levelSatisfies(access.level, "score") && access.via !== "admin";
  const feedbackByResponse = new Map<string, string>();
  let overallFeedback = "";
  if (showFeedback) {
    if (responseRows.length > 0) {
      const fbRows = await db
        .select({ response_id: response_feedback.response_id, text: response_feedback.text })
        .from(response_feedback)
        .where(
          inArray(
            response_feedback.response_id,
            responseRows.map((r) => r.id),
          ),
        );
      for (const f of fbRows) feedbackByResponse.set(f.response_id, f.text);
    }
    const [overall] = await db
      .select({ text: attempt_feedback.text })
      .from(attempt_feedback)
      .where(eq(attempt_feedback.attempt_id, attemptId))
      .limit(1);
    overallFeedback = overall?.text ?? "";
  }

  // Answer history (docs/answer-history-design.md, D-4): edit level and above.
  const historyByItem = levelSatisfies(access.level, "edit")
    ? await listAnswerHistory(db, attemptId)
    : new Map<string, AnswerRevisionView[]>();

  const scoreRows =
    responseRows.length > 0
      ? await db
          .select()
          .from(scores)
          .where(
            // This page lists every score row per response; research rows
            // are excluded (docs/scoring-corpus-design.md slice 1).
            and(
              inArray(
                scores.response_id,
                responseRows.map((r) => r.id),
              ),
              ne(scores.status, "research"),
            ),
          )
      : [];
  const scoresByResponse = new Map<string, ScoreRow[]>();
  for (const s of scoreRows) {
    const list = scoresByResponse.get(s.response_id);
    if (list) list.push(s);
    else scoresByResponse.set(s.response_id, [s]);
  }

  // Pass back (docs/pass-back-design.md): k in "Their k scores are kept as a
  // record…" — the CURRENT final scores, i.e. the ones a pass back right now
  // would supersede. `listSupersededScores` is a separate read of the same
  // table, scoped to `status = 'superseded'` — the history of every earlier
  // pass back, oldest first, for the collapsed section below.
  const finalScoreCount = scoreRows.filter((s) => s.status === "final").length;
  const supersededScores = await listSupersededScores(db, attemptId);
  const itemLabelById = new Map(
    itemRows.map((item) => [item.id, `Q${item.position + 1}`] as const),
  );

  const eventRows = await db
    .select()
    .from(attempt_events)
    .where(eq(attempt_events.attempt_id, attemptId))
    .orderBy(asc(attempt_events.at));
  const timeline = buildTimeline(
    eventRows.map((e) => ({
      at: e.at.toISOString(),
      kind: e.kind,
      detail: e.detail,
    })),
  );

  // Safeguarding alerts slice 2 (docs/safeguarding-alerts-design.md): every
  // alert on this attempt, open and acknowledged, newest first — the panel
  // at the top. Each links to its answer below by the article's anchor; an
  // item removed since has no anchor and the card names no question.
  const positionByItem = new Map(itemRows.map((i) => [i.id, i.position] as const));
  const panelAlerts: PanelAlert[] = (await alertsForAttempt(db, attemptId)).map((a) => {
    const position = a.item_id ? (positionByItem.get(a.item_id) ?? null) : null;
    return {
      id: a.id,
      category: a.category,
      evidence: a.evidence,
      created_at: a.created_at,
      acknowledged_at: a.acknowledged_at,
      acknowledged_by_email: a.acknowledged_by_email,
      item_position: position,
      answer_anchor: position === null ? null : answerAnchor(a.item_id!),
    };
  });

  const identity = [row.student.student_number, row.student.section]
    .filter(Boolean)
    .join(" · ");

  // Pass back (docs/pass-back-design.md): the same "does a deadline exist at
  // all" test the route applies, asked here so the dialog knows up front
  // whether to ask for a new one.
  const timed = reopenNeedsEndTime(attempt, assessment);

  return (
    <main className="mx-auto max-w-3xl space-y-8 px-6 py-10">
      <div>
        <Link
          href={`/dashboard/${id}/results`}
          className="text-sm text-muted-foreground underline"
        >
          ← Back to results
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">
          {row.student.name || row.student.ssid || "(unknown)"}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {identity ? `${identity} · ` : ""}
          {assessment.name}
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          {row.status === "in_progress" ? (
            <p className="text-sm">
              <span className="font-medium text-warning-foreground">
                Not handed in
              </span>{" "}
              · Started{" "}
              {attempt.started_at ? formatWhen(attempt.started_at) : "—"} ·{" "}
              {row.answered_count} of {results.items.length} answered
              {/* Pass back (docs/pass-back-design.md): the header names how
                  many times this attempt has been passed back, so the
                  "in progress" status doesn't read as a plain, never-touched
                  first sitting. */}
              {attempt.pass_back_count > 0 ? (
                <>
                  {" "}
                  · passed back {attempt.pass_back_count} time
                  {attempt.pass_back_count === 1 ? "" : "s"}
                </>
              ) : null}
              {deadlineNote(row.deadline_at, row.deadline_passed, undefined, attempt.time_limit_removed, row.working_time) ? (
                <span
                  className={
                    row.deadline_passed && !attempt.time_limit_removed
                      ? "ml-2 text-xs text-warning-foreground"
                      : "ml-2 text-xs text-muted-foreground"
                  }
                >
                  {deadlineNote(row.deadline_at, row.deadline_passed, undefined, attempt.time_limit_removed, row.working_time)}
                </span>
              ) : null}
            </p>
          ) : (
            <p className="text-sm">
              Handed in {row.submitted_at ? formatWhen(row.submitted_at) : "—"}{" "}
              ·{" "}
              <strong>
                {row.total_points} / {row.max_points}
              </strong>{" "}
              ·{" "}
              {row.unscored_count === 0
                ? `${row.percent ?? 0}%`
                : `${row.unscored_count} unscored`}
              {/* Time limit / unfinished attempts (D-1/A): who ended this
                  attempt, next to when. */}
              {row.submitted_by_sub ? (
                <span className="ml-2 text-xs text-muted-foreground">
                  Handed in by teacher
                </span>
              ) : null}
            </p>
          )}
          {/* U-25 slice 2 (D-6, D-19): the score before the pass back and
              the change since — also while the student is working again. */}
          {row.attempt_one ? (
            <p className="text-sm">
              Attempt 1: <strong>{attemptOneDisplay(row).attempt}</strong>
              {attemptOneDisplay(row).change ? (
                <> · Change {attemptOneDisplay(row).change}</>
              ) : null}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {/* Print one student's work (docs/student-work-export-design.md
                §Progress, 2026-09-23): the packet page for this attempt alone,
                handed in or not. Practice attempts are invisible to the packet
                (docs/practice-sitting-design.md, D-4), so none is offered. */}
            {attempt.practice ? null : (
              <a
                href={`/dashboard/${id}/results/work?attempt=${attemptId}`}
                className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent"
              >
                Print this student&apos;s work
              </a>
            )}
            {showGoogleDocs ? (
              <SendToGoogleDocsControl
                assessmentId={id}
                attemptId={attemptId}
                studentName={row.student.name || row.student.ssid || "this student"}
                returnPath={`/dashboard/${id}/results/${attemptId}`}
                initialContents={docPrefs ?? undefined}
                textItems={hasDocTextItems(itemRows.map((i) => i.type))}
              />
            ) : null}
            {row.status === "in_progress" ? (
              <HandInAttemptAndReload
                attemptId={attemptId}
                studentName={
                  row.student.name || row.student.ssid || "this student"
                }
                answeredCount={row.answered_count}
                disabledReason={
                  row.sitting_open && !row.deadline_passed
                    ? "End the test session first, then hand in."
                    : undefined
                }
              />
            ) : null}
            {row.status === "in_progress" ? (
              <ExtendTimeAndReload
                attemptId={attemptId}
                deadlineAt={row.deadline_at}
                assessmentUntimed={(assessment.time_limit_seconds ?? 0) <= 0}
                workingTime={(assessment.time_limit_seconds ?? 0) > 0 && assessment.time_limit_mode === "working"}
              />
            ) : null}
            {/* Pass back is `edit` (D-1, D-15), as the route requires and as
                the results page's Pass back all already shows it: a scorer
                (`score`) or a substitute (`run`) never sees a button the route
                would refuse (U-25 hand-run, row 936). */}
            {row.status === "submitted" && levelSatisfies(access.level, "edit") ? (
              <PassBackAndReload
                attemptId={attemptId}
                studentName={
                  row.student.name || row.student.ssid || "this student"
                }
                scoreCount={finalScoreCount}
                timed={timed}
                workingTime={(assessment.time_limit_seconds ?? 0) > 0 && assessment.time_limit_mode === "working"}
              />
            ) : null}
            {/* SEC-04: Delete attempt is `own` (D-R5), or the practiser's own
            practice attempt; the route applies the same rule. */}
            {canDelete ? (
              <DeleteAttemptAndReturn
                attemptId={attemptId}
                assessmentId={id}
                studentName={
                  row.student.name || row.student.ssid || "this student"
                }
                disabledReason={
                  row.status === "in_progress" && row.sitting_open
                    ? "End the test session first, then delete."
                    : undefined
                }
              />
            ) : null}
          </div>
        </div>
      </div>

      {myReleases.length > 0 ? (
        <p className="mb-4 text-sm text-muted-foreground">
          Released to Google Docs:{" "}
          {myReleases.map((r, i) => (
            <span key={r.id}>
              {i > 0 ? " · " : null}
              <a href={docUrl(r.drive_file_id)} target="_blank" rel="noreferrer" className="underline">
                {formatWhen(r.created_at)}
              </a>
              {r.was_draft ? " (draft)" : null}
              {r.ownership_transferred_at ? " (owned by the student)" : null}
            </span>
          ))}
        </p>
      ) : null}

      <SafeguardingPanel alerts={panelAlerts} canAcknowledge={canAcknowledge} />

      {showFeedback && (canWriteFeedback || overallFeedback) ? (
        <section aria-label="Overall teacher feedback" className="mb-4">
          {canWriteFeedback ? (
            <TeacherFeedbackBox
              endpoint={`/api/attempts/${attemptId}/feedback`}
              initialText={overallFeedback}
              label="Teacher feedback (overall)"
            />
          ) : (
            <TeacherFeedbackText label="Teacher feedback (overall)" text={overallFeedback} />
          )}
        </section>
      ) : null}

      <section aria-labelledby="answers" className="space-y-4">
        <h2 id="answers" className="text-lg font-semibold">
          Answers
        </h2>
        {itemRows.map((item) => {
          const response = responseByItem.get(item.id);
          const view = describeAnswer(
            {
              type: item.type,
              stem: item.stem,
              choices: item.choices as Array<{ id: string; text: string }>,
              correct_choice_ids: item.correct_choice_ids as string[],
              correct_answer: item.correct_answer,
              config: item.config,
            },
            response
              ? (response.response as unknown as Record<string, unknown>)
              : null,
          );
          const { final, proposed } = splitScores(
            response ? (scoresByResponse.get(response.id) ?? []) : [],
          );
          const rubric = item.config.rubric ?? null;
          const finalDetail = {
            rows: rubricScoreRows(rubric, final?.rationale),
            // Competency assessments: a No Score carries its OSPI condition
            // and no rubric rows — say which, where the rows would be.
            overall: noScoreLabel(final?.rationale) ?? overallRationale(final?.rationale),
            scale: rubricScaleLine(rubric, final, final?.rationale),
            matrix: scoredRubricMatrix(rubric, final?.rationale),
          };
          const proposedDetail = {
            rows: rubricScoreRows(rubric, proposed?.rationale),
            overall: overallRationale(proposed?.rationale),
            scale: rubricScaleLine(rubric, proposed, proposed?.rationale),
            matrix: scoredRubricMatrix(rubric, proposed?.rationale),
          };
          return (
            <article
              key={item.id}
              id={answerAnchor(item.id)}
              className="scroll-mt-4 rounded-lg border border-border p-4"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-medium">
                  Q{item.position + 1}
                </span>
                <span className="text-xs text-muted-foreground">
                  {item.type}
                </span>
              </div>
              {/* stem_html is server-rendered by renderItemContent: text is
                  HTML-escaped, math is KaTeX, image refs resolve owner-scoped
                  or come back as inline-red placeholders — no injection vector.
                  FB slice 3: a fill-in-the-blank stem IS the answer — the
                  sentence with the student's answers in place, marked against
                  the key (renderFillBlankAnswerHtml: stem segments through
                  renderItemContent, answers escaped), so it replaces the stem. */}
              <div
                className="mt-1 whitespace-pre-line text-sm"
                dangerouslySetInnerHTML={{
                  __html:
                    item.type === "fill_blank"
                      ? renderFillBlankAnswerHtml(
                          item.stem,
                          item.config.blanks,
                          response
                            ? (response.response as unknown as Record<string, unknown>)
                            : null,
                          resolvedAssets,
                          { showKey: true, summary: response != null, handScored: fillBlankHandScored(item.config) },
                        )
                      : renderItemContent(item.stem, resolvedAssets),
                }}
              />

              <div className="mt-3">
                {view.kind === "none" ? (
                  <p className="text-sm text-muted-foreground">No answer.</p>
                ) : view.kind === "text" ? (
                  <>
                    {/* Roadmap 4b-f (2026-09-14): a short-text answer is math
                        on the student's screen (the client's formulaTex
                        preview), so it is math here too — same tex, KaTeX
                        server-side, escaped plain text when it doesn't parse.
                        Essays stay prose. */}
                    {item.type === "short_text" && view.text !== "" ? (
                      <blockquote
                        className="whitespace-pre-wrap rounded bg-muted p-2 text-sm"
                        dangerouslySetInnerHTML={{
                          __html: renderShortTextAnswer(view.text),
                        }}
                      />
                    ) : item.type === "essay" && view.text !== "" ? (
                      // RT slice 2 (docs/rich-text-essay-design.md): a
                      // formatted essay shows its bold / italic / underline,
                      // lists and first-line indents. renderEssayAnswerHtml
                      // re-cleans the stored html to the fixed subset, and a
                      // plain essay comes back as its escaped text — the
                      // container's pre-wrap keeps its line breaks.
                      <blockquote
                        className="whitespace-pre-wrap rounded bg-muted p-2 text-sm"
                        dangerouslySetInnerHTML={{
                          __html: renderEssayAnswerHtml(response?.response),
                        }}
                      />
                    ) : (
                      <blockquote className="whitespace-pre-wrap rounded bg-muted p-2 text-sm">
                        {view.text === "" ? "(blank)" : view.text}
                      </blockquote>
                    )}
                    {view.expected ? (
                      item.type === "short_text" ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Expected:{" "}
                          <span
                            dangerouslySetInnerHTML={{
                              __html: renderShortTextAnswer(view.expected),
                            }}
                          />
                        </p>
                      ) : (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Expected: {view.expected}
                        </p>
                      )
                    ) : null}
                  </>
                ) : view.kind === "drawing" && response ? (
                  // R0.2 / F-1: the bytes come from the owner-scoped upload
                  // route. Full size here — the queue caps its height, this
                  // page is where the teacher actually reads the drawing.
                  <img
                    src={`/api/responses/${response.id}/upload`}
                    alt={`Drawing for question ${item.position + 1}`}
                    className="max-w-full rounded border border-border"
                  />
                ) : view.kind === "table" && response ? (
                  <TableGrid
                    item={item}
                    cells={
                      (
                        response.response as unknown as {
                          cells?: Record<string, Record<string, string>>;
                        }
                      ).cells ?? {}
                    }
                  />
                ) : view.kind === "lines" ? (
                  <AnswerLines lines={view.lines} />
                ) : null}
                {/* view.kind === "fill_blank": drawn above, in the sentence. */}
                {historyByItem.get(item.id)?.length ? (
                  <AnswerHistory
                    item={item}
                    revisions={historyByItem.get(item.id)!}
                    handedIn={row.status === "submitted"}
                    restoreDisabledReason={
                      row.status === "in_progress" && row.sitting_open
                        ? "End the test session first, then restore."
                        : undefined
                    }
                  />
                ) : null}
              </div>

              {/* Time limit / unfinished attempts (D-1/B): an in-progress
                  attempt has nothing scored — auto-scoring runs on hand-in —
                  so this whole section is a no-op noise floor until then. */}
              {row.status === "in_progress" ? null : (
                <div className="mt-3 border-t border-border pt-2 text-sm">
                  {isUnscoredItem(item) ? (
                    // P-3 (docs/cba-page-flow-design.md): a planning or notes
                    // question — the answer is above; there is no score to
                    // show or give.
                    <p className="text-muted-foreground">Unscored question — no points.</p>
                  ) : final ? (
                    <p className="flex flex-wrap items-center gap-2">
                      <span>
                        <strong>
                          {final.points} / {final.max_points}
                        </strong>{" "}
                        <span className="text-muted-foreground">
                          ({finalMethodWord(final, session.sub)})
                        </span>
                      </span>
                      {/* Change a final score (docs/change-score-design.md,
                          D-1/D-2): any final, whatever its method. */}
                      {response && canChange(final) ? (
                        <ChangeScoreAndReload
                          responseId={response.id}
                          questionLabel={`Q${item.position + 1}`}
                          score={{
                            points: final.points,
                            max_points: final.max_points,
                            method: final.method,
                            reviewed_by_sub: final.reviewed_by_sub,
                          }}
                          maxPoints={itemMaxPoints(item)}
                          rubric={rubric ? scoringView(rubric) : null}
                          initialPicks={Object.fromEntries(
                            (
                              (final.rationale as {
                                criterion_scores?: Array<{
                                  criterion_id: string;
                                  level_id: string;
                                }>;
                              } | null)?.criterion_scores ?? []
                            ).map((c) => [c.criterion_id, c.level_id]),
                          )}
                        />
                      ) : null}
                    </p>
                  ) : (
                    <p className="text-muted-foreground">
                      Not scored yet ({itemMaxPoints(item)} point
                      {itemMaxPoints(item) === 1 ? "" : "s"} available)
                    </p>
                  )}
                  {final ? (
                    <RubricScoreDetail
                      rows={finalDetail.rows}
                      overall={finalDetail.overall}
                      scale={finalDetail.scale}
                      matrix={finalDetail.matrix}
                    />
                  ) : null}
                  {proposed && !final ? (
                    // Never counted, and the page says so in the same breath
                    // as the number so it cannot be read as a score.
                    <p className="mt-1 text-xs">
                      AI proposal: {proposed.points} / {proposed.max_points}{" "}
                      (not counted)
                    </p>
                  ) : null}
                  {proposed && !final ? (
                    <RubricScoreDetail
                      rows={proposedDetail.rows}
                      overall={proposedDetail.overall}
                      scale={proposedDetail.scale}
                      matrix={proposedDetail.matrix}
                    />
                  ) : null}
                  {/* Teacher feedback (docs/feedback-release-design.md, D-4):
                      only on an answer — a question left blank has no
                      response row to hang a comment on. */}
                  {response && showFeedback ? (
                    canWriteFeedback ? (
                      <TeacherFeedbackBox
                        endpoint={`/api/responses/${response.id}/feedback`}
                        initialText={feedbackByResponse.get(response.id) ?? ""}
                      />
                    ) : feedbackByResponse.has(response.id) ? (
                      <TeacherFeedbackText
                        label="Teacher feedback"
                        text={feedbackByResponse.get(response.id)!}
                      />
                    ) : null
                  ) : null}
                </div>
              )}
            </article>
          );
        })}
      </section>

      {/* Pass back (docs/pass-back-design.md, D-2): the scores this attempt
          was given before it was passed back — kept as a record, out of the
          main answers list so they can never be mistaken for the current
          score. Collapsed by default; only rendered once there is history. */}
      {supersededScores.length > 0 ? (
        <details className="rounded-lg border border-border p-4">
          <summary className="cursor-pointer text-sm font-semibold">
            Earlier scores
          </summary>
          <ul className="mt-3 space-y-1 text-sm">
            {supersededScores.map((s, i) => (
              <li key={i} className="text-muted-foreground">
                {itemLabelById.get(s.item_id) ?? "—"}:{" "}
                <span className="text-foreground">
                  {s.points} / {s.max}
                </span>{" "}
                ({finalMethodWord(s, session.sub)}) ·{" "}
                {formatWhen(s.created_at)} · {causeLine(s)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <section aria-labelledby="timeline" className="space-y-2">
        <h2 id="timeline" className="text-lg font-semibold">
          Test session history
        </h2>
        {timeline.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing to report — this attempt sent no session events.
          </p>
        ) : (
          <ol className="space-y-1">
            {timeline.map((line, i) => (
              <li key={i} className="text-sm">
                {line.text}
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
