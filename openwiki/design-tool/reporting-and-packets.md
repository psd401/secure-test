---
type: Subsystem Reference
title: Reporting views, printable work packets and run comparison
description: How the design tool's teacher reporting pages are built - the results print report, the class work packet (printable per-student sheets, its URL contract, batch selection, anonymous labels and score-copy rules), the pure helpers under lib/reporting, and the scoring-corpus run comparison that measures AI scoring against teacher finals.
tags: [reporting, work-packet, printing, run-comparison, results, ferpa]
openwiki:
  roles: [domain, architecture]
  change_kinds: [reporting, public-api, extension-seam]
  source_paths:
    - design-tool/lib/reporting/workPacket.ts
    - design-tool/lib/reporting/workPacketLinks.ts
    - design-tool/lib/reporting/feedbackRelease.ts
    - design-tool/lib/reporting/runComparison.ts
    - design-tool/lib/reporting/answerView.ts
    - design-tool/lib/reporting/answerHistoryView.ts
    - design-tool/lib/reporting/printSummary.ts
    - design-tool/lib/reporting/printIntegrity.ts
    - design-tool/lib/reporting/printFeedback.ts
    - design-tool/lib/reporting/timeline.ts
    - design-tool/lib/reporting/analytics.ts
    - design-tool/app/dashboard/[id]/results/work/page.tsx
    - design-tool/app/dashboard/[id]/results/print/page.tsx
    - design-tool/app/dashboard/[id]/results/analyticsQuery.ts
    - design-tool/scripts/compare-runs.ts
  symbols: [parsePacketQuery, PacketQuery, PACKET_SCORE_MODES, selectPacket, sectionAnonymousLabels, studentChoices, PACKET_STUDENT_CHOICE_CAP, workPacketHref, anonymousLabels, selectPacketScores, packetOrdering, choiceCheckboxLines, stemExcerpt, compareRun, comparisonToCsv, RunComparisonInput, summarizeCohort, buildTimeline, buildItemAnalytics, selectPrintFeedback, loadItemAnalytics]
  test_paths:
    - design-tool/test/work-packet.test.ts
    - design-tool/test/work-packet-page.test.tsx
    - design-tool/test/run-comparison.test.ts
    - design-tool/test/superseded-scores.test.ts
    - design-tool/test/reporting-timeline.test.ts
    - design-tool/test/reporting-print-helpers.test.ts
    - design-tool/test/reporting-print.test.tsx
    - design-tool/test/reporting-print-feedback.test.ts
    - design-tool/test/reporting-analytics.test.ts
    - design-tool/test/answer-history.test.ts
  invariants:
    - The student copy of the work packet prints a score only from a `final` row; the teacher copy (`teacher_copy=1`) may also print the latest AI proposal, headed as a proposal. Superseded and research rows never print in either copy. AI comments come from the AI's own row ([feedback release](feedback-release.md)).
    - parsePacketQuery never throws; an unknown scores value falls back to none, and the last repeated query value wins.
    - compareRun reads only research rows and their human finals and is identifier-free; it never writes to the database.
    - The results print report never prints free-text responses; only the work packet prints what students wrote.
  validation_commands:
    - cd design-tool && bun test test/work-packet.test.ts test/run-comparison.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-cbb6e4942439d24ba37b358b
    resource: repo://design-tool/app/dashboard/%5Bid%5D/results/analyticsQuery.ts
  - id: openwiki-source-14118f0a6e352c76305cb64d
    resource: repo://design-tool/app/dashboard/%5Bid%5D/results/print/page.tsx
  - id: openwiki-source-8b6a18332fbbcd11a1d49b1c
    resource: repo://design-tool/app/dashboard/%5Bid%5D/results/work/page.tsx
  - id: openwiki-source-086d0e2bef3ee4cf8293605d
    resource: repo://design-tool/lib/reporting/analytics.ts
  - id: openwiki-source-d33aca63a522756e3f4b7851
    resource: repo://design-tool/lib/reporting/feedbackRelease.ts
  - id: openwiki-source-be86b9d9b1fa5d070f020b4b
    resource: repo://design-tool/lib/reporting/printFeedback.ts
  - id: openwiki-source-eaedf9a84623bf03432eaaa0
    resource: repo://design-tool/lib/reporting/runComparison.ts
  - id: openwiki-source-6dbfe4d526c698cc6f9ee50a
    resource: repo://design-tool/lib/reporting/workPacket.ts
  - id: openwiki-source-967846758c89fe28a4a30907
    resource: repo://design-tool/lib/reporting/workPacketLinks.ts
  - id: openwiki-source-1752d4166ec918d91d230698
    resource: repo://design-tool/scripts/compare-runs.ts
  - id: openwiki-source-eefa9dcc0134eae16ae2efc9
    resource: repo://design-tool/test/superseded-scores.test.ts
  - id: openwiki-source-76ca0a612c6101715e5c4f75
    resource: repo://design-tool/test/work-packet.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Reporting views, printable work packets and run comparison

The `lib/reporting/` directory holds the pure logic behind the teacher's results pages. Each module takes rows already loaded by a route or page and returns labels, orderings or selections; none of them reads the database. Routes and pages under `app/dashboard/[id]/results/` load those rows and draw what these return. Score rules themselves (which score counts, how a rescore supersedes) live in [scoring and results](scoring-and-results.md); this page covers how those finals are presented and compared.

## Modules and what they own

| Module | Owns | Consumed by |
|---|---|---|
| `workPacket.ts` | URL contract of the class packet, batch selection (`selectPacket`), anonymous labels, the toolbar's student list and cap (`studentChoices`), which score row the teacher copy prints, item selection and ordering, checkbox lines | `app/dashboard/[id]/results/work/page.tsx` |
| `workPacketLinks.ts` | The results page's link into the packet, carrying its section filter (`workPacketHref`) | `app/dashboard/[id]/results/page.tsx` |
| `feedbackRelease.ts` | The student copy's score and feedback blocks (`buildFeedbackRelease`) | the work packet and the Google Docs export; see [feedback release](feedback-release.md) |
| `runComparison.ts` | Agreement statistics between an AI run and teacher finals | `scripts/compare-runs.ts` |
| `answerView.ts`, `shortTextView.ts`, `fillBlankView.ts`, `rubricScoreView.ts` | Plain, printable rendering of each answer type and rubric | results pages, work packet |
| `answerHistoryView.ts` | Labels for an earlier saved answer version and why it was captured | per-student page history list; restore flow in [answer history](answer-history.md) |
| `printSummary.ts`, `printIntegrity.ts`, `printFeedback.ts` | Cohort summary, integrity wording, and the rubric feedback block for one essay item | the results print report |
| `timeline.ts` | Turns attempt events into readable timeline lines; `durationLabel`, `speechPreflightText` | per-student page |
| `analytics.ts` | Per-item statistics and mean formatting | `results/analyticsQuery.ts` (which loads the rows), the results print report, and the class-insights evidence pack in [integrations](integrations.md) |

Essay answers are rendered by `renderEssayAnswerHtml` in `lib/richText/`, not by this directory; see [rich-text essays](authoring.md#rich-text-essays).

## The results print report

`app/dashboard/[id]/results/print/page.tsx` is the family-facing and teacher-facing print of marks. It is a server component: a staff session is required (otherwise the request redirects to login), the assessment must pass `pageAssessment(..., "view", "read")` from `lib/api/access.ts`, and every failure is `notFound()` so the URL cannot be used to probe for an assessment. The page is `force-dynamic`, so Next answers it with `no-store`.

There is no headless browser and no PDF library here (the design decision in `docs/reporting-design.md`). "PDF" is a print-CSS page: the single script on the page wires the "Print / Save as PDF" button to `window.print()`, and the teacher saves from their own browser.

URL contract:

- `?section=<label>` keeps only students whose resolved section label matches exactly. The summary page is kept.
- `?attempt=<uuid>` prints one student's page alone, with no summary, the family-facing report.

What it prints, in order:

- **Summary** (not on the single-student view): the assessment name, section, handed-in date range, handed-in count, mean total and mean percent from `summarizeCohort`, and a note when some students still have unscored items.
- **Per-question table**: from `loadItemAnalytics`. These numbers are assessment-wide, not narrowed by `?section=`, and the page says so. The loader counts only submitted attempts that are not practice attempts, and joins only each response's final score row, so a proposed AI score never enters a mean or p-value.
- **Per-student pages**: name, student number and section, the hand-in time (with "Handed in by teacher" when a teacher forced it), the total line, marks per question (`points/max_points`, `AI ⏳` for a proposal awaiting review, `—` for no response, `✓` for an unscored question), and the integrity line built from `attempt_events` by `formatIntegrityLine`.
- **Rubric feedback, single student only**: when `?attempt=` isolates one student, the page reads that student's essay responses for items whose rubric sets `student_visibility.with_feedback`, and `selectPrintFeedback` returns the rubric block only for a final score row (never research or proposed rows). Without the opt-in, the page prints the mark alone.

The page never prints what a student wrote. The results print report's header rule, "NEVER a free-text response", is the difference from the work packet described below.

## The class work packet

The packet is a printable PDF-ready page: one sheet per student, an inch of margin for annotation, checkboxes on each multiple-choice option, and the score and feedback boxes defined in [feedback release](feedback-release.md) (teacher score, AI score, teacher feedback, AI feedback and the rubric table). Its design notes are `docs/student-work-export-design.md` (the original export) and `docs/batch-print-design.md` (several sections and chosen students). The page header records the FERPA posture: unlike the results print report, this page deliberately prints student names, numbers and written answers, and only on an explicit teacher action. The page checks `view` access on the assessment (`pageAssessment` in `lib/api/access.ts`), so the owner, a grant holder or an admin can print it. Failures are `notFound()` so the URL cannot probe for other assessments.

URL contract (`parsePacketQuery`, `PacketQuery`):

- `section` is repeatable and names the sections to print. With no section and no student, the page shows a screen-only chooser of sections with handed-in work and prints nothing. Several sections make a batch: one run per section, in alphabetical order, each with its own divider, labels and key page.
- `attempt=<uuid>` is repeatable and names chosen students. One chosen student with no section is "one student's work" and may be in progress. Several print grouped by their own sections. With a `section`, chosen students outside those sections are ignored, and with none left the sections print in full. A chosen student prints whatever their status.
- `in_progress=1` adds work not yet handed in to section runs, with the in-progress mark. It is off by default and chosen students ignore it.
- `items` is a comma list or repeated values from the toolbar checklist; `questions=0` prints answers only; `answers=0` leaves out what the student wrote or chose and keeps the question and the score and feedback blocks, a feedback sheet to hand back (only when a box is ticked, so the answers still print otherwise: `packetHidesAnswers` in `lib/reporting/workPacket.ts`). The boxes are `teacher_score`, `ai_score`, `teacher_feedback`, `ai_feedback` and `rubric_table`, plus `teacher_copy=1` for the annotated teacher copy ([feedback release](feedback-release.md#the-two-outputs)). The older `scores=none | teacher | ai | both` is read only when no box is in the URL. `anon` switches to labels with a teacher key page last, and `spacing=double` double-spaces essay answers.
- The last repeated value wins, and every malformed value falls back to a default. The parser never returns a 400.

Behaviour that matters for changes:

- **Score selection, student copy**: the student copy's score and comment blocks come from `buildFeedbackRelease` (`lib/reporting/feedbackRelease.ts`). A score prints only from the final row, an AI score only while it is the response's final score, and an answer key's score once as "Score". Superseded and research rows are excluded there too.
- **Score selection, teacher copy** (`selectPacketScores`, used by `packetScoreBlocks`): the teacher side is the one final `human` or `auto` row; the AI side is the latest `ai` row by `created_at` whatever its status, so an unreviewed proposal prints, headed by `packetScoreHeading` as "AI proposal", "AI score (not reviewed)" or "AI score (approved)". Rows with status `research` or `superseded` are skipped. The test `superseded-scores.test.ts` ("the work packet never prints a superseded row") pins this, including the case of a superseded AI final.
- **Anonymity** (`anonymousLabels`, D-1): labels are numbered over the sorted attempt ids of the handed-in attempts. The name-to-label mapping appears only on the teacher key page, which closes each section's run, so a packet can leave the teacher's hands.
- **Selection** (`selectPacket`, batch print D-1 to D-4, 8.1, 8.2): returns `chooser`, `not_found`, `single` or `batch`. A chosen attempt that does not belong to this assessment is `not_found`, the same answer as a missing assessment. Each batch run holds one section's rows; a section's run is its handed-in work, plus in-progress work when `in_progress=1`.
- **Anonymity across a batch** (`sectionAnonymousLabels`, D-2): labels are numbered per section, so each section's stack can be torn off with its own key page. A section run's handed-in labels are `Student NN`, and in-progress work is `In progress n`.
- **Ordering** (`packetOrdering`) sorts by last name then first name, or by attempt id in anonymous mode, so labels read in stack order. Item selection is pure; `stemExcerpt` makes the toolbar's item labels short.
- **Checkmarks and the key**: the ✓ / ✗ marks and the "expected" key print only with the teacher's score box (`packetShowsKey`), so a sheet printed without the teacher's score does not reveal the key.
- **Toolbar** (batch print slice 2): the Section and Student menus are checkboxes that write `section` and `attempt`, and "Include work not yet handed in" writes `in_progress`. The student list is built by `studentChoices` for the ticked sections; above `PACKET_STUDENT_CHOICE_CAP` (200 students) it returns `tooMany` and the toolbar asks for sections instead, because the form is a plain GET with no client JavaScript. The chooser's **Print selected** submits the ticks. A ticked student still prints when another section is ticked too, and the ticked box shows why (slice 1's rule).
- **Entry from results**: the results page's "Print student work" button is built by `workPacketHref` (`lib/reporting/workPacketLinks.ts`). It keeps the results section filter; "All sections" and "No section" go to the chooser.

```mermaid
flowchart LR
  URL["work page URL"] --> PQ["parsePacketQuery"]
  PQ --> SEL["selectPacket: chooser, not found, single or batch runs"]
  SEL --> SCORE{"teacher_copy?"}
  SCORE -- "no: student copy" --> FR["buildFeedbackRelease: final rows only"]
  SCORE -- "yes: teacher copy" --> SPS["selectPacketScores: final teacher row, latest AI row"]
  FR --> ANON["sectionAnonymousLabels if anon"]
  SPS --> ANON
  ANON --> RENDER["answer and score rendering"]
  RENDER --> PRINT["print run per section or student"]
```

Caption: the packet is a pure pipeline after the page loads its rows; the only database reads happen in the page.

## Run comparison (scoring corpus)

`compareRun` (`lib/reporting/runComparison.ts`) answers "is this prompt or model good enough" by comparing one scoring run's `research` rows to teacher finals on the same responses. `comparisonToCsv` writes several runs side by side. `scripts/compare-runs.ts` loads the rows (the run's `research` scores, and the human finals for the same responses) and calls these functions; the corpus that creates the runs is described in [scoring and results](scoring-and-results.md).

Reported statistics:

- `n` (research rows), `with_human_final`, `exact_agreement` and `mean_abs_points_diff` over pairs with a final, and `mean_abs_diff_fraction`, the scale-free version (gap divided by the human row's maximum, so rubrics of different sizes compare).
- `criterion`: per-criterion level agreement, counted only where both the AI and the human rationale carry `criterion_scores`, because a teacher may override with bare points.
- `hybrid_auto_finalize_rate`: the share of rows whose confidence would have auto-finalised on a hybrid item at `HYBRID_AUTO_FINALIZE_CONFIDENCE` (from `lib/ai/essayScorer/scoreCore.ts`), which measures how much work a teacher would never see.

The module is deliberately identifier-free: a pair carries response and item ids only, and nothing in it reaches the database. Its inputs must match the `criterion_scores` shape both the AI and human paths write; the header comment in `runComparison.ts` documents that contract.

## Change navigation

- **Changing the packet URL or flags**: edit `parsePacketQuery` and `PacketQuery` first, then `selectPacket` if the selection rules change, then `work/page.tsx`. Keep the never-throw rule; the test file `work-packet.test.ts` has `parsePacketQuery` and `selectPacket` suites (the batch cases sit in the `selectPacket` describe block).
- **Changing batch selection or the toolbar**: `selectPacket` decides the runs, `studentChoices` builds the student checkboxes and enforces the cap, and `workPacketHref` builds the results-page link. Tests: `work-packet.test.ts` (`selectPacket`, `studentChoices`, `workPacketHref` describes) and `work-packet-page.test.tsx` (`work packet — slice 2's toolbar` and `work packet — batch print (several sections, chosen students)`). A new section or cap value must change `PACKET_STUDENT_CHOICE_CAP` and its test together.
- **Changing what prints for a score or comment**: the student copy's per-question rules live in `buildFeedbackRelease` (`lib/reporting/feedbackRelease.ts`, see [feedback release](feedback-release.md#what-a-release-can-print)). The teacher copy's choices are `selectPacketScores` and the headings from `packetScoreHeading`. A student-copy reader must use finals only; the teacher copy deliberately reads the latest AI row of any status, so it must still skip `research` and `superseded` rows. A final AI score heads the row "AI score (not reviewed)" or "AI score (approved)" (the `reviewed_by_sub` rule in `packetScoreHeading`, which is separate from the per-student wording in `lib/scoring/methodLabel.ts`; see [Hybrid and unreviewed AI scores](scoring-and-results.md#hybrid-and-unreviewed-ai-scores)).
- **Changing the results print report**: `results/print/page.tsx` for layout and URL, `printFeedback.ts` for the essay rubric block (opt-in and final-only), `printSummary.ts` and `printIntegrity.ts` for the summary and integrity wording, and `analyticsQuery.ts` with `analytics.ts` for the per-question table. Keep the no-free-text rule. Its test is `reporting-print.test.tsx`, with `reporting-print-feedback.test.ts` for the essay block.
- **Changing an answer's printed form**: the `*View.ts` renderer for that type, plus `renderEssayAnswerHtml` for essays. Escape all text; the renderers feed HTML.
- **Changing run statistics**: `runComparison.ts`, with `run-comparison.test.ts` (`compareRun`, `comparisonToCsv`). It needs no database.
- **Focused checks**: `cd design-tool && bun test test/work-packet.test.ts test/run-comparison.test.ts`. For print helpers and timeline, add `test/reporting-print-helpers.test.ts` and `test/reporting-timeline.test.ts`. The per-criterion rubric rows that `rubricScoreView.ts` builds are covered by `test/rubric-score-view.test.ts` (`rubricScoreRows`, `overallRationale`). The packet page's markup is in `test/work-packet-page.test.tsx`.
- **Scope boundary**: this is a read-only area. A change here should not need a migration or a route change unless the URL contract changes. Checks against the test database are needed only for DB-backed suites such as `superseded-scores.test.ts`, which can be run per [testing](../testing/testing-and-validation.md).

Related: [scoring and results](scoring-and-results.md) (which finals exist), [feedback release](feedback-release.md) (which boxes print, and for whom), [integrations](integrations.md) (Google Docs and gradebook consume the same finals), [sittings and attempts](sittings-and-attempts.md) (the events the timeline reads).
