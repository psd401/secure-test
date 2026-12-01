import Link from "next/link";
import { unreviewedCountLine, unreviewedQueueHref } from "@/lib/scoring/methodLabel";
import { workPacketHref } from "@/lib/reporting/workPacketLinks";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { attempts } from "@/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { readStaffSessionFromCookies } from "@/lib/auth/session";
import {
  buildResults,
  matchesSectionFilter,
  NO_SECTION,
  sectionFilterOptions,
  attemptOneDisplay,
  type ResultsCell,
} from "@/lib/scoring/results";
import { formatMean } from "@/lib/reporting/analytics";
import { UUID_RE } from "@/lib/uuid";
import { authorizeAssessment, levelSatisfies } from "@/lib/api/access";
import { canSendToGradebook, gradebookSendConfigured } from "@/lib/gradebook/sendDialog";
import { loadSendDialogSections } from "@/lib/gradebook/sendDialogData";
import { loadItemAnalytics } from "./analyticsQuery";
import { extractAssetRefsFromMany } from "@/lib/items/extractAssetRefs";
import { renderItemContent } from "@/lib/items/renderItemContent";
import { resolveAssessmentAssets } from "@/lib/assets/assessmentAssets";
import { HandInAttemptAndReload } from "./HandInAttemptAndReload";
import { HandInInProgressAndReload } from "./HandInInProgressAndReload";
import { PassBackAllAndReload } from "./PassBackAllAndReload";
import { reopenNeedsEndTime } from "@/lib/api/attemptDeadline";
import { ScoreEssaysWithAiAndReload } from "./ScoreEssaysWithAiAndReload";
import { aiBatchCounts } from "@/lib/scoring/aiBatch";
import { SendToGradebookAndReload } from "./SendToGradebookAndReload";
import { SendToGoogleDocsControl } from "@/components/app/SendToGoogleDocsControl";
import { canSendToGoogleDocs, hasDocTextItems } from "@/lib/googleDocs/sendDialog";
import { loadFeedbackReleasePrefs } from "@/lib/reporting/feedbackReleasePrefs";
import { ReleaseAnswersAndReload } from "./ReleaseAnswersAndReload";
import { RescoreAndReload } from "./RescoreAndReload";
import { canReleaseAnswers, showsReleasedLine } from "@/lib/feedback/settingsUi";
import { ClassInsightsPanel } from "@/components/app/ClassInsightsPanel";
import { questionAnchor } from "@/lib/insights/panelCopy";
import { SafeguardingBadge } from "@/components/app/SafeguardingBadge";
import { openAlertCountsByAttempt } from "@/lib/safeguarding/alertQueries";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}


function cellText(cell: ResultsCell): string {
  switch (cell.status) {
    case "final":
      // Hybrid transparency slice 2 (D-3, 5.1): a dot marks a final AI score
      // no teacher reviewed; the cell's title says what it means.
      return `${cell.points}/${cell.max_points}${cell.ai_unreviewed ? " •" : ""}`;
    case "proposed_pending":
      return "AI ⏳";
    case "unscored":
      return "—";
    case "no_response":
      return "·";
    case "not_assigned":
      return "";
    case "no_points":
      // P-3: answered, but the question is unscored (planning or notes).
      return "✓";
  }
}

const CELL_TITLE: Record<ResultsCell["status"], string> = {
  final: "Final score",
  proposed_pending: "AI proposal awaiting review (not counted)",
  unscored: "Awaiting scoring",
  no_response: "No response",
  not_assigned: "Another option — not given to this student",
  no_points: "Answered — unscored question, no points",
};

// Slice 40 + R1 (docs/reporting-design.md): teacher-facing results matrix.
// Server-rendered — the only interactivity is the CSV link and the section
// filter, which is a plain GET form rather than a client component so the
// page needs no JavaScript at all. Finals only; pending AI proposals are
// visible as state, never counted.
export default async function ResultsPage({ params, searchParams }: PageProps) {
  const session = await readStaffSessionFromCookies();
  if (!session) {
    redirect("/login?next=/dashboard");
  }
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    notFound();
  }

  const db = getDb();
  // Access slice 1 (D-3): the Forbidden panel this used to render told a
  // stranger the assessment exists. A row the caller cannot reach is a 404,
  // the posture every other surface already had.
  const access = await authorizeAssessment(db, session, id, "view", "read");
  if (!access.ok) {
    notFound();
  }
  const assessment = access.assessment;

  // Time limit / unfinished attempts (D-1/B): in-progress rows join the
  // matrix so a teacher can see and hand in an unfinished attempt, not just
  // ones already handed in. The Complete marker and the analytics footer
  // below stay submitted-only (loadItemAnalytics queries `submitted` attempts
  // directly, and the Complete check below is guarded on `row.status`).
  const results = await buildResults(id, {
    include_in_progress: true,
  });
  const { analytics, submitted_count } = await loadItemAnalytics(id);
  // WP-2b: choice text in the footer follows the stem's content rules
  // (KaTeX, emphasis, `![alt](asset:…)`), under the assessment's owner with
  // the assessment-scoped address (G-1). It printed raw until 2026-10-18.
  const choiceAssets = await resolveAssessmentAssets(
    db,
    assessment,
    extractAssetRefsFromMany(analytics.flatMap((a) => (a.choices ?? []).map((c) => c.text))),
  );
  // Safeguarding alerts slice 2: the "Needs attention" badge on each row
  // with an OPEN alert; the per-student page carries the detail.
  const openAlerts = await openAlertCountsByAttempt(
    db,
    results.rows.map((r) => r.attempt_id),
  );

  // Gradebook push slice 4: the button is edit-level only (8.4 — a co-teacher
  // at edit sees it) and only when the sender teaches a section with work to
  // send; the send route refuses anything else. Last push per section is read
  // by a small server-side query here (`loadSendDialogSections`), not the
  // categories GET, which is per-section and only runs once the dialog opens.
  // Hidden unless GRADEBOOK_PROVIDER is set explicitly (unset = the mock).
  const sendSections =
    canSendToGradebook(access.level) &&
    gradebookSendConfigured(process.env.GRADEBOOK_PROVIDER)
    ? await loadSendDialogSections(db, assessment.id, session.email, results)
    : [];

  // Instant feedback (docs/instant-feedback-design.md, D-4): the key is held
  // back for a teacher release only at the answers level + on_release. The
  // button is edit-level; the released line is quiet and shown to any viewer.
  const releasedAtIso = assessment.answers_released_at
    ? assessment.answers_released_at.toISOString()
    : null;
  const showReleaseButton =
    levelSatisfies(access.level, "edit") &&
    canReleaseAnswers(assessment.student_feedback, assessment.answers_release, releasedAtIso);
  const showReleasedLine = showsReleasedLine(assessment.student_feedback, releasedAtIso);

  const raw = (await searchParams).section;
  const selectedSection = Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
  // Co-teacher follow-ups, 2026-09-22: the options also carry every section a
  // class sitting named (a co-teacher's included), not only labels on rows.
  const { labels, hasBlank } = sectionFilterOptions(results);
  const filtered = results.rows.filter((r) =>
    matchesSectionFilter(r.student.section, selectedSection),
  );
  // Roadmap U-14 (2026-10-05): hand in every unfinished row the page shows,
  // whichever session each last joined. Same enable rule as the row's Hand in.
  const inProgressRows = filtered.filter((r) => r.status === "in_progress");
  const readyAttemptIds = inProgressRows
    .filter((r) => !r.sitting_open || r.deadline_passed)
    .map((r) => r.attempt_id);
  // Row GD slice 4 (docs/google-docs-release-design.md): a section send needs
  // a section label, so the button offers the labelled sections only; an
  // unsectioned student is sent from their own page.
  const showGoogleDocs =
    labels.length > 0 &&
    canSendToGoogleDocs({
      editLevel: levelSatisfies(access.level, "edit"),
      actingAs: Boolean(session.actor_sub),
      itemTypes: results.items.map((i) => i.type),
    });
  // FR R-4: the dialog starts from this teacher's last send here.
  const docPrefs = showGoogleDocs
    ? await loadFeedbackReleasePrefs(db, session.sub, assessment.id)
    : null;
  const resultsPath = `/dashboard/${assessment.id}/results${
    selectedSection ? `?section=${encodeURIComponent(selectedSection)}` : ""
  }`;
  // E11 (docs/rescore-after-key-change-design.md, D-1 / D-4): edit level, once
  // anything is handed in; the count (0 = disabled) is what the saved keys
  // would change. The section filter does not narrow it — a key is the same
  // for every section.
  const showRescore =
    levelSatisfies(access.level, "edit") &&
    results.rows.some((r) => r.status === "submitted");
  const showHandInInProgress =
    inProgressRows.length > 0 && levelSatisfies(access.level, "run");
  const sectionLabel =
    selectedSection === ""
      ? null
      : selectedSection === NO_SECTION
        ? "No section"
        : selectedSection;
  // Roadmap U-24 (docs/batch-ai-scoring-design.md): edit level, handed-in
  // rows the page shows, only when the test has an essay the AI scorer takes.
  // The count is the essays a press would send; with no section chosen the
  // button shows it but stays disabled (D-2).
  const submittedShown = filtered.filter((r) => r.status === "submitted");
  // U-25 slice 1 (docs/bulk-pass-back-and-corrections-design.md, D-1 by
  // section): "Pass back all handed in" over the rows shown, edit level like
  // the per-attempt Pass back. `timed` asks the route's own question per
  // attempt, so the dialog shows the deadline picker exactly when the route
  // would require one.
  const showPassBackAll = levelSatisfies(access.level, "edit") && submittedShown.length > 0;
  const passBackTimed = showPassBackAll
    ? (
        await db
          .select()
          .from(attempts)
          .where(
            and(
              eq(attempts.assessment_id, assessment.id),
              inArray(
                attempts.id,
                submittedShown.map((r) => r.attempt_id),
              ),
            ),
          )
      ).some((a) => reopenNeedsEndTime(a, assessment))
    : false;
  const aiBatch = levelSatisfies(access.level, "score") && submittedShown.length > 0
    ? await aiBatchCounts(
        db,
        assessment.id,
        submittedShown.map((r) => r.attempt_id),
      )
    : null;
  const aiBatchAttemptIds = aiBatch ? [...aiBatch.counts.keys()] : [];
  const aiBatchEssays = aiBatch
    ? [...aiBatch.counts.values()].reduce((sum, n) => sum + n, 0)
    : 0;
  const showScoreEssays = aiBatch?.has_ai_items ?? false;
  // Hybrid transparency slice 2 (D-3): final AI scores Hybrid settled on its
  // own, over the rows shown (the section filter applies, 5.4).
  // U-25 slice 2 (D-6/D-7): attempt 1 and the change, as two columns, only
  // when someone shown has an attempt 1.
  const showAttemptOne = filtered.some((r) => r.attempt_one !== null);
  const unreviewedLine = unreviewedCountLine(
    filtered.reduce((sum, r) => sum + r.ai_unreviewed_count, 0),
  );

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <Link
            href={`/dashboard/${assessment.id}`}
            className="text-sm text-muted-foreground underline"
          >
            ← Back to editor
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">
            Results — {assessment.name}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/assessments/${assessment.id}/results?format=csv`}
            className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent"
          >
            Download CSV
          </a>
          {/* R2 print report (docs/reporting-design.md): a print-CSS page the
              teacher Save-as-PDFs — summary page then one page per student. */}
          <a
            href={`/dashboard/${assessment.id}/results/print`}
            className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent"
          >
            Print report
          </a>
          {/* Student work export slice 2 (docs/student-work-export-design.md):
              lands on the section chooser — unless a section is filtered
              here, which the link carries (batch print 9.3). */}
          <a
            href={workPacketHref(assessment.id, selectedSection)}
            className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent"
          >
            Print student work
          </a>
          {showGoogleDocs ? (
            <SendToGoogleDocsControl
              assessmentId={assessment.id}
              sections={labels}
              defaultSection={selectedSection}
              returnPath={resultsPath}
              initialContents={docPrefs ?? undefined}
              textItems={hasDocTextItems(results.items.map((i) => i.type))}
            />
          ) : null}
          {showReleaseButton || showReleasedLine ? (
            <ReleaseAnswersAndReload assessmentId={assessment.id} releasedAt={releasedAtIso} />
          ) : null}
          {showRescore ? (
            <RescoreAndReload
              assessmentId={assessment.id}
              studentsChanged={results.rescore_students}
            />
          ) : null}
          {sendSections.length > 0 ? (
            <SendToGradebookAndReload
              assessmentId={assessment.id}
              assessmentName={assessment.name}
              sections={sendSections}
            />
          ) : null}
        </div>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        Final scores only. &ldquo;AI ⏳&rdquo; marks proposals still awaiting
        review in the{" "}
        <Link href={`/dashboard/${assessment.id}/scoring`} className="underline">
          scoring queue
        </Link>
        ; they are not counted in totals. A &ldquo;•&rdquo; after a score marks
        an AI score that counted without review. Open a student&rsquo;s name
        for their answers and their test-session history.
      </p>
      {unreviewedLine ? (
        <p className="mt-2 text-sm">
          {unreviewedLine}
          {levelSatisfies(access.level, "score") ? (
            <>
              {" — "}
              <Link
                href={unreviewedQueueHref(assessment.id, selectedSection)}
                className="underline"
              >
                Review them
              </Link>
            </>
          ) : null}
        </p>
      ) : null}

      {labels.length > 0 || hasBlank ? (
        <form method="get" className="mt-6 flex flex-wrap items-center gap-2">
          <label htmlFor="section" className="text-sm">
            Section
          </label>
          <select
            id="section"
            name="section"
            defaultValue={selectedSection}
            className="rounded-md border border-border bg-transparent px-2 py-1 text-sm"
          >
            <option value="">All sections</option>
            {labels.map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
            {hasBlank ? <option value={NO_SECTION}>No section</option> : null}
          </select>
          <button
            type="submit"
            className="rounded-md border border-border px-3 py-1 text-sm hover:bg-accent"
          >
            Show
          </button>
          {selectedSection !== "" ? (
            <Link
              href={`/dashboard/${assessment.id}/results`}
              className="text-sm text-muted-foreground underline"
            >
              Clear
            </Link>
          ) : null}
        </form>
      ) : null}

      {showHandInInProgress ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <HandInInProgressAndReload
            assessmentId={assessment.id}
            readyAttemptIds={readyAttemptIds}
            heldCount={inProgressRows.length - readyAttemptIds.length}
            sectionLabel={sectionLabel}
          />
          <span className="text-xs text-muted-foreground">
            Unfinished work from every session{selectedSection === "" ? "" : " in this section"} — only handed-in work reaches the scoring queue.
          </span>
        </div>
      ) : null}

      {showPassBackAll ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <PassBackAllAndReload
            assessmentId={assessment.id}
            attemptIds={submittedShown.map((r) => r.attempt_id)}
            timed={passBackTimed}
            workingTime={(assessment.time_limit_seconds ?? 0) > 0 && assessment.time_limit_mode === "working"}
            sectionLabel={sectionLabel}
          />
          <span className="text-xs text-muted-foreground">
            Reopens every handed-in test{selectedSection === "" ? "" : " in this section"} so students can change their answers and hand in again.
          </span>
        </div>
      ) : null}

      {showScoreEssays ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <ScoreEssaysWithAiAndReload
            attemptIds={aiBatchAttemptIds}
            essayCount={aiBatchEssays}
            sectionLabel={sectionLabel}
          />
          <span className="text-xs text-muted-foreground">
            {sectionLabel === null
              ? "Choose a section to score its handed-in written answers with AI."
              : "Handed-in essays in this section that have no score yet."}
          </span>
        </div>
      ) : null}

      {results.rows.length === 0 ? (
        <p className="mt-8 text-sm text-muted-foreground">
          No submitted attempts yet.
        </p>
      ) : filtered.length === 0 ? (
        <p className="mt-8 text-sm text-muted-foreground">
          No handed-in work in that section.
        </p>
      ) : (
        // Narrow windows (2026-09-24): cells may wrap (no `min-w-max`), and
        // the Scoring column — where Hand in lives — is pinned to the right
        // edge, so a long question run scrolls under it instead of pushing
        // the one action off-screen behind a scrollbar macOS hides.
        <div className="mt-6 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="py-2 pr-4 font-medium">Student</th>
                {results.items.map((item) => (
                  <th
                    key={item.id}
                    className="px-2 py-2 text-center font-medium"
                    title={item.stem}
                    id={questionAnchor(`Q${item.position + 1}`)}
                  >
                    Q{item.position + 1}
                  </th>
                ))}
                <th className="px-2 py-2 text-right font-medium">Total</th>
                <th className="px-2 py-2 text-right font-medium">%</th>
                {showAttemptOne ? (
                  <>
                    <th
                      className="px-2 py-2 text-right font-medium"
                      title="The score before the test was passed back for another try"
                    >
                      Attempt 1
                    </th>
                    <th className="px-2 py-2 text-right font-medium">Change</th>
                  </>
                ) : null}
                <th className="sticky right-0 bg-background px-2 py-2 text-right font-medium">
                  Scoring
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr
                  key={row.attempt_id}
                  className="border-b border-border"
                >
                  <td className="py-2 pr-4">
                    <Link
                      href={`/dashboard/${assessment.id}/results/${row.attempt_id}`}
                      className="font-medium hover:underline"
                    >
                      {row.student.name || row.student.ssid}
                    </Link>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {[row.student.student_number, row.student.section]
                        .filter(Boolean)
                        .join(" · ") || row.student.ssid}
                    </span>
                    {openAlerts.get(row.attempt_id) ? (
                      <span className="ml-2 align-middle">
                        <SafeguardingBadge count={openAlerts.get(row.attempt_id) ?? 0} />
                      </span>
                    ) : null}
                  </td>
                  {row.cells.map((cell, i) => (
                    <td
                      key={i}
                      className="px-2 py-2 text-center"
                      title={
                        cell.ai_unreviewed
                          ? "AI score, not reviewed (counted)"
                          : CELL_TITLE[cell.status]
                      }
                    >
                      {cellText(cell)}
                    </td>
                  ))}
                  {row.status === "in_progress" ? (
                    <>
                      {/* No totals for unfinished work (D-1/B) — the "k of N
                          answered" line replaces both the Total and %
                          columns; nothing has been scored. */}
                      <td
                        className="px-2 py-2 text-right text-muted-foreground"
                        colSpan={2}
                      >
                        {/* D-19: a reopened test is "working again", not
                            "not handed in" — attempt 1 is in. */}
                        {row.attempt_one ? "Working again" : "Not handed in"} —{" "}
                        {row.answered_count} of {results.items.length} answered
                        {/* 2026-10-05: an in-progress attempt past its deadline
                            cannot be resumed — the fix (Adjust time) is on the
                            student's own page, one click away on the name. */}
                        {row.deadline_passed ? (
                          <span className="text-warning-foreground"> · Time ran out</span>
                        ) : null}
                      </td>
                      {showAttemptOne ? (
                        <>
                          <td className="px-2 py-2 text-right">{attemptOneDisplay(row).attempt}</td>
                          <td className="px-2 py-2 text-right text-muted-foreground" />
                        </>
                      ) : null}
                      <td className="sticky right-0 bg-background px-2 py-2 text-right whitespace-nowrap">
                        <HandInAttemptAndReload
                          attemptId={row.attempt_id}
                          studentName={row.student.name || row.student.ssid || "this student"}
                          answeredCount={row.answered_count}
                          disabledReason={
                            row.sitting_open && !row.deadline_passed
                              ? "End the test session first, then hand in."
                              : undefined
                          }
                        />
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-2 py-2 text-right font-medium">
                        {row.total_points}/{row.max_points}
                      </td>
                      <td className="px-2 py-2 text-right text-muted-foreground">
                        {row.percent === null ? "" : `${row.percent}%`}
                      </td>
                      {showAttemptOne ? (
                        <>
                          <td className="px-2 py-2 text-right">{attemptOneDisplay(row).attempt}</td>
                          <td className="px-2 py-2 text-right text-muted-foreground">
                            {attemptOneDisplay(row).change}
                          </td>
                        </>
                      ) : null}
                      {/* Text + a glyph, never colour alone: this cell is the
                          answer to "is this one finished?" and has to survive
                          a greyscale print and a colour-blind reader. */}
                      <td className="sticky right-0 bg-background px-2 py-2 text-right whitespace-nowrap">
                        {row.unscored_count === 0 ? (
                          <span className="text-success-foreground">✓ Complete</span>
                        ) : (
                          <span className="text-muted-foreground">
                            {row.unscored_count} to score
                          </span>
                        )}
                        {/* Time limit / unfinished attempts (D-1/A): the
                            row's only trace, on the matrix, that a teacher
                            (not the student) ended this attempt. */}
                        {row.submitted_by_sub ? (
                          <div className="text-xs font-normal text-muted-foreground">
                            Handed in by teacher
                          </div>
                        ) : null}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {results.rows.length > 0 ? (
        <ClassInsightsPanel
          assessmentId={assessment.id}
          section={selectedSection}
          canGenerate={levelSatisfies(access.level, "edit")}
        />
      ) : null}

      {results.rows.length > 0 ? (
        <section className="mt-12" aria-labelledby="item-analytics">
          <h2 id="item-analytics" className="text-lg font-semibold">
            How the class did, question by question
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Across all {submitted_count} handed-in attempt
            {submitted_count === 1 ? "" : "s"} — the section filter above does
            not narrow these numbers. Mean is over the answers that carry a
            final score; an AI proposal is not one.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-max border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className="py-2 pr-4 font-medium">Question</th>
                  <th className="px-2 py-2 text-right font-medium">Mean</th>
                  <th className="px-2 py-2 text-right font-medium">p</th>
                  <th className="px-2 py-2 text-right font-medium">Answered</th>
                  <th className="px-2 py-2 text-left font-medium">Choices</th>
                </tr>
              </thead>
              <tbody>
                {analytics.map((a) => (
                  <tr key={a.item_id} className="border-b border-border align-top">
                    <td className="py-2 pr-4 whitespace-nowrap">
                      Q{a.position + 1}
                      <span className="ml-2 text-xs text-muted-foreground">{a.type}</span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {formatMean(a.mean_points)} / {a.max_points}
                      {a.unscored_count > 0 ? (
                        <span className="ml-1 text-xs text-muted-foreground">
                          ({a.unscored_count} unscored)
                        </span>
                      ) : null}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {a.p_value === null ? "—" : `${a.p_value}%`}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {a.answered_percent === null ? "—" : `${a.answered_percent}%`}
                      <span className="ml-1 text-xs text-muted-foreground">
                        ({a.answered_count} of {submitted_count})
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      {a.choices ? (
                        <ul className="space-y-0.5">
                          {a.choices.map((c) => (
                            <li key={c.id} className="text-xs">
                              <span className="tabular-nums">{c.count}</span>
                              {" · "}
                              {/* WP-2b: pictures shrink to a thumbnail so the
                                  row stays one line high. */}
                              <span
                                className="analytics-choice [&_img]:inline-block [&_img]:max-h-12 [&_img]:w-auto [&_img]:align-middle"
                                dangerouslySetInnerHTML={{
                                  __html: renderItemContent(c.text, choiceAssets),
                                }}
                              />
                              {c.is_key ? (
                                <span className="ml-1 font-medium" title="The answer key">
                                  ✓
                                </span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </main>
  );
}
