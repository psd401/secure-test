---
type: Subsystem Reference
title: Teacher feedback and feedback release to students
description: How teachers write feedback on answers and handed-in attempts, how instant feedback is gated at a student's own hand-in, and how the Google Docs release and the printable student-work packet decide which teacher and AI scores and comments reach a student.
tags: [feedback, release, google-docs, work-packet, scoring, instant-feedback, ferpa]
openwiki:
  roles: [domain, workflow]
  change_kinds: [feedback, reporting, public-api]
  source_paths:
    - design-tool/lib/reporting/feedbackRelease.ts
    - design-tool/lib/feedback/buildFeedback.ts
    - design-tool/lib/feedback/attemptFeedback.ts
    - design-tool/app/api/attempts/[attemptId]/submit/route.ts
    - design-tool/app/api/assessments/[id]/release-answers/route.ts
    - design-tool/lib/teacherFeedback/write.ts
    - design-tool/lib/googleDocs/sendDialog.ts
    - design-tool/lib/reporting/feedbackReleasePrefs.ts
    - design-tool/app/api/responses/[responseId]/feedback/route.ts
    - design-tool/app/api/attempts/[attemptId]/feedback/route.ts
    - design-tool/components/app/TeacherFeedbackBox.tsx
  symbols: [buildFeedbackRelease, questionRubric, scoreLabel, CONTENT_OPTIONS, readReleaseContents, setResponseFeedback, clearResponseFeedback, loadFeedbackReleasePrefs, rememberFeedbackReleasePrefs, TeacherFeedbackBox, queueBodyState, buildFeedback, feedbackForAttempt, retryFeedbackSettings, answersShown, recordFeedbackShown]
  test_paths:
    - design-tool/test/feedback-release.test.ts
    - design-tool/test/instant-feedback-builder.test.ts
    - design-tool/test/instant-feedback-api.test.ts
    - design-tool/test/teacher-feedback-api.test.ts
    - design-tool/test/scoring-queue.test.tsx
    - design-tool/test/google-docs-release.test.ts
    - design-tool/test/work-packet-page.test.tsx
  invariants:
    - A student sees a score only when its box is ticked, and an AI score prints only when the final row is the AI's.
    - AI feedback comes from the AI's own row, so it survives a teacher override, but never from an AI row older than the answer's last edit.
    - Teacher feedback is never written to a log, an AI prompt or the event timeline text.
    - Instant feedback is built only on a student's own first hand-in with no pass back, and a retry never shows more than the first response recorded.
  validation_commands:
    - cd design-tool && bun test test/feedback-release.test.ts
    - cd design-tool && bun test test/instant-feedback-builder.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-28T08:03:23.201Z
sources:
  - id: openwiki-source-2c4bf6f699b641d48d9c7b18
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/release-answers/route.ts
  - id: openwiki-source-dafdf44a72a793960a76e1ef
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/submit/route.ts
  - id: openwiki-source-8b6a18332fbbcd11a1d49b1c
    resource: repo://design-tool/app/dashboard/%5Bid%5D/results/work/page.tsx
  - id: openwiki-source-8f31aca9dd6f315657e14763
    resource: repo://design-tool/db/schema.ts
  - id: openwiki-source-af99a3708adfe5c197ca26d9
    resource: repo://design-tool/lib/api/requireDraft.ts
  - id: openwiki-source-f42ef9bfc462dcef32f31aa4
    resource: repo://design-tool/lib/feedback/attemptFeedback.ts
  - id: openwiki-source-6ef300aacd2b5b181e0d665b
    resource: repo://design-tool/lib/feedback/buildFeedback.ts
  - id: openwiki-source-b2189b0c1413c9213fb1f1ed
    resource: repo://design-tool/lib/googleDocs/content.ts
  - id: openwiki-source-a2dadb1d281bccaa8f8f7b3d
    resource: repo://design-tool/lib/googleDocs/release.ts
  - id: openwiki-source-c56d51a90bf2fced176fca02
    resource: repo://design-tool/lib/googleDocs/sendDialog.ts
  - id: openwiki-source-d33aca63a522756e3f4b7851
    resource: repo://design-tool/lib/reporting/feedbackRelease.ts
  - id: openwiki-source-9f501b91e8764a1a33aa04b6
    resource: repo://design-tool/lib/teacherFeedback/write.ts
  - id: openwiki-source-e75e45a0bcb1e5646bdc73a4
    resource: repo://design-tool/test/feedback-release.test.ts
  - id: openwiki-source-9c258819bb55e0269c4e022a
    resource: repo://design-tool/test/instant-feedback-api.test.ts
  - id: openwiki-source-8db968805ab5ee2c1f90cb71
    resource: repo://design-tool/test/instant-feedback-builder.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-28T08:03:23.201Z" }
---

# Teacher feedback and feedback release to students

Teachers write their own feedback on each answer and on each handed-in attempt. A release then decides which teacher score, AI score, teacher feedback and AI feedback reach a student, either as a Google Doc or as a printed student-work packet. Decided (the system administrator, 2026-10-29) in `docs/feedback-release-design.md`, and the code in `lib/reporting/feedbackRelease.ts` is the one place that applies them.

Instant feedback is a separate, earlier release: the results a student sees right after their own hand-in, gated by the assessment's feedback level. It is described in [instant feedback at hand-in](#instant-feedback-at-hand-in) below, and its client side is in [instant feedback on the student client](../client/instant-feedback.md).

Consult this page before changing what a student can read: the instant feedback gates, the feedback boxes, the per-question rules, the Doc dialog, the packet toolbar's URL parameters, or the teacher feedback routes. The score rules themselves (which final counts) are in [scoring and results](scoring-and-results.md), and the outputs are described in [integrations](integrations.md#google-docs-release) and [reporting and packets](reporting-and-packets.md#the-class-work-packet).

## Writing teacher feedback

Feedback is stored apart from scores, because scores are an append-only audit trail (see [data model](data-model.md#invariants-worth-knowing-before-writing-queries)). There are two stores, each with at most one row:

- `response_feedback` holds one comment per answer (`response_id` is unique). `attempt_feedback` holds one overall comment per attempt. Both are 1 to 4000 characters, and `author_sub` records the last editor, so co-teachers share one comment.
- Each save or clear writes one `feedback_edited` attempt event in the same transaction. Its detail names the scope, the response and the item, and the action, never the text. The per-student timeline reads it as "Feedback edited" (`buildTimeline` in `lib/reporting/timeline.ts`).

The write path is `setResponseFeedback` and `clearResponseFeedback` in `lib/teacherFeedback/write.ts`. The routes are `PUT` and `DELETE` on `app/api/responses/[responseId]/feedback/route.ts` and `app/api/attempts/[attemptId]/feedback/route.ts`. They use the same access door as the score routes: edit level with write intent, a 404 for a response the caller cannot reach, and a refusal while the student is still working. An identical save writes nothing, and clearing a comment that is not there is a quiet 200.

```mermaid
sequenceDiagram
  participant T as Teacher feedback box
  participant R as feedback route
  participant A as loadResponseChain or authorizeAttempt
  participant W as lib/teacherFeedback/write.ts
  participant D as Database
  T->>R: PUT text (explicit Save)
  R->>A: authorize at edit level, write intent
  A-->>R: response chain or 404 or 400 attempt_not_submitted
  R->>W: setResponseFeedback(target, text, sub)
  W->>D: transaction: upsert response_feedback, insert feedback_edited
  W-->>R: saved row, unchanged flag
  R-->>T: ok with the saved feedback
```

Caption: the save path. A failed database write is rethrown as a bare error so the comment text cannot reach the error log (D-14).

The comment box appears on every scoring-queue card and beside each answer on the per-student results page, with an overall box on that page (`components/app/TeacherFeedbackBox.tsx`, used by the scoring queue in [scoring and results](scoring-and-results.md#teacher-review-queue-and-approval)). Under every box, `TEACHER_FEEDBACK_HINT` (`lib/teacherFeedback/limits.ts`) says that students see the comment only when it is sent to Google Docs or printed with the teacher feedback box ticked. A non-impersonating admin sees the box grayed out with `TEACHER_FEEDBACK_ADMIN_HINT` beneath it, because SEC-03 keeps admins read-only outside Act as (`readOnly` on `TeacherFeedbackBox`, set from the access result on the scoring page).

The scoring queue keeps its list mounted across refetches. `queueBodyState` (`app/dashboard/[id]/scoring/ScoringQueue.tsx`) shows "Loading…" only until the first fetch returns, so a card's unsaved comment draft survives scoring another card (FR-H2; `test/scoring-queue.test.tsx`, describe `queueBodyState`).

Teacher feedback is student-record content. It is never printed by the family results report, never sent to a model (not in class insights or the insights chat, D-14), and never written to a log.

## What a release can print

Both outputs offer the same boxes, defined once as `CONTENT_OPTIONS` in `lib/googleDocs/sendDialog.ts`: teacher score, AI score, teacher feedback, AI feedback and rubric table. The Doc also takes prompt and sources. Each box is independent, and none ticked is allowed (D-2). The Doc dialog and the packet toolbar both read this list (D-7), and `test/feedback-release-help-page.test.ts` fails if the help page omits one of its labels.

`buildFeedbackRelease` in `lib/reporting/feedbackRelease.ts` is the single content model (R-3). It takes the ticked boxes, each question's score rows, rubric and teacher comment, and returns labelled blocks. `lib/googleDocs/content.ts` renders those blocks to Doc HTML, and the packet renders them to JSX, so the two outputs cannot drift. The function is pure: it reads no database and needs no Drive or browser.

The rules it applies, per question:

| Block | Source | Prints when |
|---|---|---|
| Teacher score | the `final` row with `method = 'human'` | the teacher score box is ticked |
| AI score | the `final` row with `method = 'ai'` (approved, or a Hybrid final no teacher reviewed) | the AI score box is ticked and the AI's score still stands (D-3, D-17) |
| "Score" | the `final` row with `method = 'auto'` | either score box is ticked (D-13) |
| Teacher feedback | `response_feedback` for the question, and `attempt_feedback` once per student | the feedback box is ticked (D-4) |
| AI feedback | the latest non-research, non-superseded `ai` row, not older than the answer's last edit | the AI feedback box is ticked (D-10); a student copy of a short answer never gets it (see below) |
| Rubric table | the criteria, levels and points of the final row, plus the AI's per-criterion comments | the rubric box is ticked (R-2); levels can print with no score box ticked, accepted (the system administrator, 2026-10-29) |

Labels always name the source: "Teacher score", "AI score", "Teacher feedback", "AI feedback" or "Score" (D-1, D-9). No unlabelled "Feedback" reaches a student.

Three rules are easy to break:

- **An overridden AI score never prints.** A teacher override or change supersedes the AI's final, so the AI score box shows nothing for that question. The AI's comments still print under AI feedback, because they come from the AI's own row (D-10).
- **A change reason never prints.** The reason a teacher gives when changing a score is stored in `rationale.note` and is not feedback. Teacher feedback reads only `response_feedback` (R-1).
- **Stale AI comments are dropped.** An AI row written before the answer last changed is about the old answer, so `answer_updated_at` (`responses.updated_at`) excludes it. A pass back leaves proposals in place, which is why this check exists.

Short answers have one extra rule. `withhold_ai_feedback` is set on a release a student receives: the Doc sets it for every question that is not an essay (`lib/googleDocs/release.ts`, which covers short answers and, in a whole-test Doc, the other types), and the packet's student copy sets it for every `short_text` question. An AI short answer's level descriptors are seeded from its correct answer, so its comments on a wrong answer could state the expected answer. The AI score and its level label still print under their own boxes.

## The two outputs

- **Google Doc.** The Doc dialog (`components/app/SendToGoogleDocsControl.tsx`) sends through `POST /api/assessments/[id]/google-docs` (`releaseToGoogleDocs` in `lib/googleDocs/release.ts`). A release covers essays and short answers, one Doc per student, and the Doc is built from `buildFeedbackRelease`. With **Whole test** ticked, every question is included and the non-essay answers are key-free views; the same boxes apply, and AI comments on any type but an essay are withheld ([integrations](integrations.md#google-docs-release)). The send mechanics (Drive consent, skip reasons, folders) are in [integrations](integrations.md#google-docs-release).
- **Printed packet.** The work page (`app/dashboard/[id]/results/work/page.tsx`) prints each attempt the packet selects, from the same content model. Its URL carries one parameter per box: `teacher_score`, `ai_score`, `teacher_feedback`, `ai_feedback` and `rubric_table`, each off when absent, plus `teacher_copy`. `answers=0` hides the answers only when a box is ticked, because a sheet with no box would print question numbers and nothing else. The ✓ and ✗ key follows the teacher score box alone (W-1; see [reporting and packets](reporting-and-packets.md#the-class-work-packet)).

The packet has two copies. The **student copy** is the default and follows the rules above. The **teacher copy** (`teacher_copy=1`, D-16) keeps the older AI headings ("AI proposal", "AI score (not reviewed)", "AI score (approved)") for annotating, and prints "Teacher copy — not for students" under the handed-in line and in each page's footer, so a sheet handed back by mistake says what it is. A bookmark that uses only the old `scores=` parameter reads the two score boxes and prints the student copy, without the rubric table or comments that the old form carried.

Choices are remembered in one place only. `feedback_release_prefs` (migration `0067_feedback_release_prefs.sql`) stores the last Doc dialog choices per staff member and assessment (R-4). `loadFeedbackReleasePrefs` reads it on the results, per-student and work pages, and `rememberFeedbackReleasePrefs` writes it after each send. The write is best-effort: a failed write logs a warning and never fails the send. The packet keeps its choices in the URL, not in that table.

```mermaid
flowchart LR
  BOXES["Ticked boxes (CONTENT_OPTIONS)"] --> BUILD["buildFeedbackRelease"]
  SCORES["Final score rows per response"] --> BUILD
  AIROWS["Latest AI row not older than the answer"] --> BUILD
  TFB["response_feedback and attempt_feedback"] --> BUILD
  BUILD --> DOC["Google Doc via lib/googleDocs/content.ts"]
  BUILD --> PACKET["Student-work packet page"]
```

Caption: one content model feeds both outputs. Only the inputs differ by output (the Doc also has prompt and sources).

## Instant feedback at hand-in

Instant feedback is the results object returned in the response to a student's own hand-in, and shown by the client once the secure session ends. It has its own gates, separate from the teacher release above. Its settings are on the assessment row: `student_feedback` (`off`, `score`, `right_wrong` or `answers`; default `off`) and `answers_release` (`on_release`, the default, or `at_hand_in`). `answers_released_at` is stamped by the release route, not sent by a teacher's PATCH.

The levels grow in what they show. `score` gives totals only. `right_wrong` adds one line per question with the student's own answer and a result. `answers` does the same and may add the key for each missed question. A key is printed only when `answersShown` is true, which needs level `answers` and either `answers_release` set to `at_hand_in` or a release stamp. Before the release, an `answers` hand-in gets the note "Your teacher will go over the correct answers." instead of keys.

The rules that decide what a hand-in is shown:

- **Own hand-in only.** `POST /api/attempts/[attemptId]/submit` builds feedback only on the transition to `submitted`, and only when `pass_back_count` is 0. A teacher's hand-in (the hand-in route and the time-out paths) builds none, and neither does a passed-back re-hand-in or a corrections-mode re-hand-in.
- **Built after scoring.** The submit route runs `runAutoScoringPass` first, so the finals it reads are the ones just written. `feedbackForAttempt` then loads the items (narrowed to the student's option on a district assessment), the responses and the `final` score rows only. A proposed AI score is never counted, and research rows are never read.
- **Failure never fails the hand-in.** A failure in scoring or in building feedback is logged and the response has no feedback. A level of `off` yields no feedback field and no event.
- **One event per shown feedback.** `recordFeedbackShown` writes one `feedback_shown` attempt event with the level, `earned`, `max_auto` and `answers_shown`. That event is server-only: the client cannot post it (`feedback_shown` is not in the client-postable kinds), and the per-student timeline reads it from its detail.
- **A retry re-sends the snapshot.** A repeat submit of an already-submitted attempt rebuilds from the first `feedback_shown` event through `retryFeedbackSettings`. The level is the lower of the recorded level and the live level, so a raised level never reaches an earlier hand-in and a lowered level still applies. A key comes back only if the event recorded `answers_shown` and the live settings still show keys. A retry writes no second event, and a retry with no event returns no feedback.
- **Release comes after the hand-in.** `POST /api/assessments/[id]/release-answers` stamps `answers_released_at` once. It needs staff edit access, returns 409 `not_answers_level` unless the level is `answers`, and keeps the first stamp on a repeat press. It does not reach hand-ins already made, because a retry is capped at what was recorded. Changing `student_feedback` or `answers_release` is allowed while an assessment is Published (the settings-only PATCH in `lib/api/requireDraft.ts`).

Scoring for instant feedback counts auto-method items only. An auto item with a final counts its points and is `correct`, `partial` or `incorrect`. An auto item with a key but no response counts as 0 and `incorrect`. Essays, drawings, keyless items, human, AI and hybrid items, and an answered auto item without a final are `pending`. A pending row never shows points or a key. Unscored questions are left out, and the other lines keep their question numbers.

```mermaid
flowchart TD
  S["Student hands in own attempt"] --> P{"pass_back_count is 0"}
  P -- no --> N["No feedback and no event"]
  P -- yes --> Q["Auto-scoring writes finals"]
  Q --> L{"student_feedback level"}
  L -- off --> N
  L -- "score, right_wrong or answers" --> B["buildFeedback from finals"]
  B --> E["feedback_shown event with level and answers_shown"]
  E --> R["Submit response carries feedback"]
```

Caption: the gates on a student's first hand-in. Teacher release of the work is a separate path described in the sections above.

## Invariants

- Instant feedback is built only on a student's own first hand-in with no pass back, and a retry never shows more than the first response recorded.
- A score prints only when its box is ticked. A `final` row with method `ai` is the only AI score that can print, and a superseded or proposed AI row never does.
- AI feedback is read from the AI's own row, so an override does not remove it, and a row older than the answer's last edit is ignored.
- A short answer's AI comments never reach a student copy.
- Teacher feedback text reaches only a release with its box ticked, never a log line, an event detail or an AI prompt.
- The same boxes give the same blocks in the Doc and the packet.

## Known gaps and open decisions

These are recorded in `docs/feedback-release-design.md` (§Progress). Their status is what the code does now.

- A comment on a question is deleted with its response row (`response_feedback` cascades from `responses`). If a pass back leads a student to withdraw that answer, the comment goes with it. Accepted (the system administrator, 2026-10-29).
- A changed Hybrid final loses its AI feedback, because the AI's only row is superseded by the change. Accepted by the system administrator, since approval cannot split a score from its comments.
- An unreviewed proposal with no final still sends its comments as AI feedback, as D-10 is written (accepted).
- The teacher copy's "AI proposal" can disagree with its AI feedback after a pass back, until the AI re-scores. Accepted.
- Old Google Docs released before the labels and the short-answer rule keep what they were sent. Nothing reissues them.
- The Doc dialog is the only place that remembers choices (R-4); the packet does not.

## Change navigation

- **Changing which boxes exist or how they are labelled**: `CONTENT_OPTIONS` and `DEFAULT_CONTENTS` in `lib/googleDocs/sendDialog.ts`, then `readReleaseContents`, the packet's `parsePacketQuery` in `lib/reporting/workPacket.ts` (its box keys), and `/help.html`. Tests that must agree: `google-docs-send-dialog.test.ts`, `feedback-release-help-page.test.ts`, and `work-packet.test.ts`.
- **Changing what prints for a score or comment**: `buildFeedbackRelease`, `shownScore`, `questionBlocks` and the AI-row selection in `lib/reporting/feedbackRelease.ts`. Keep the pure rules there, because the tests in `feedback-release.test.ts` run without a database. The "every box combination × every score history" suite is the main regression net.
- **Changing the Doc rendering**: `lib/googleDocs/content.ts` only. Do not add rules there.
- **Changing the packet rendering**: `app/dashboard/[id]/results/work/page.tsx` and `lib/reporting/workPacket.ts`. Check `work-packet-page.test.tsx` ("work packet — feedback release boxes (FR)" and "work packet — scores").
- **Changing an instant feedback gate or level**: `buildFeedback`, `answersShown` and `retryFeedbackSettings` in `lib/feedback/buildFeedback.ts`, `feedbackForAttempt` and `recordFeedbackShown` in `lib/feedback/attemptFeedback.ts`, the submit route, and the release-answers route. Tests: `instant-feedback-builder.test.ts` (levels, retry snapshot) and `instant-feedback-api.test.ts` (submit by level, the event and retry, pass back, teacher hand-in, release). The client's decoding is in [instant feedback on the student client](../client/instant-feedback.md), and a wire change must be made on both sides.
- **Changing the teacher comment writes**: `lib/teacherFeedback/write.ts`, the two routes, and `components/app/TeacherFeedbackBox.tsx`. The routes' suite is `teacher-feedback-api.test.ts`, which needs the test database.
- **Adding a column or table**: follow [data model](data-model.md#migrations). Migrations 0066 and 0067 are the latest examples of this area.

Focused checks:

```bash
cd design-tool && bun test test/feedback-release.test.ts test/instant-feedback-builder.test.ts
cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/teacher-feedback-api.test.ts test/instant-feedback-api.test.ts test/google-docs-release.test.ts test/work-packet-page.test.tsx
```

The first command needs no database. The second needs the test database described in [testing and validation](../testing/testing-and-validation.md). Treat a Drive or browser check as a manual step, not an automated one. The hand-run rows are in `docs/design-tool-manual-checks.md` (rows 864 to 901). The 2026-10-30 local run passed rows 864, 865, 868–873 and 895, and the packet halves of 874–883, 893, 894, 896 and 899. Row 866 failed on the lost draft that `queueBodyState` now prevents, and it has not been re-run. Row 901 (help page and production health) passed on 2026-10-30. The Doc halves (884–892, 900) and the real Drive render still need a Google sign-in on production.
