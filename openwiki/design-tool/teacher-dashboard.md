---
type: Reference
title: Teacher dashboard
description: Route map, page guards, teacher header with Help, Roadmap and Send feedback, assessment editor tabs, live sitting monitor, competency (CBA) assignments and proctor "Run sittings" pages, results and scoring entry points, the system-admin console (/admin, district-wide open sittings and safeguarding alerts), and shared components of the staff-facing teacher UI under design-tool/app.
tags: [teacher-ui, dashboard, navigation, design-tool, competency-assessment, proctoring]
openwiki:
  roles: [domain, architecture]
  change_kinds: [ui, access]
  source_paths:
    - design-tool/app/dashboard/layout.tsx
    - design-tool/app/dashboard/page.tsx
    - design-tool/lib/ui/allTeachersList.ts
    - design-tool/lib/api/teacherSummary.ts
    - design-tool/app/dashboard/[id]/page.tsx
    - design-tool/app/dashboard/[id]/AssessmentEditor.tsx
    - design-tool/app/dashboard/[id]/monitor/[sittingId]/page.tsx
    - design-tool/app/dashboard/[id]/monitor/[sittingId]/MonitorView.tsx
    - design-tool/app/dashboard/[id]/assignments/page.tsx
    - design-tool/app/dashboard/[id]/assignments/AssignmentsPanel.tsx
    - design-tool/app/dashboard/proctoring/page.tsx
    - design-tool/app/dashboard/proctoring/ProctoringList.tsx
    - design-tool/app/dashboard/competency/page.tsx
    - design-tool/app/dashboard/competency-assign/page.tsx
    - design-tool/app/dashboard/competency-counselors/page.tsx
    - design-tool/app/dashboard/competency-results/page.tsx
    - design-tool/lib/competency/assignments.ts
    - design-tool/lib/competency/proctoring.ts
    - design-tool/lib/api/access.ts
    - design-tool/app/dashboard/[id]/results/page.tsx
    - design-tool/app/dashboard/[id]/scoring/page.tsx
    - design-tool/app/dashboard/accommodations/page.tsx
    - design-tool/components/app/AppChrome.tsx
    - design-tool/components/app/AppHeader.tsx
    - design-tool/components/app/FeedbackDialog.tsx
    - design-tool/app/api/feedback/route.ts
    - design-tool/public/help.html
    - design-tool/public/roadmap.html
    - design-tool/app/admin/page.tsx
    - design-tool/app/admin/safeguarding/page.tsx
    - design-tool/app/admin/usage/page.tsx
    - design-tool/lib/admin/teacherUsage.ts
  symbols: [DashboardPage, AssessmentEditorPage, MonitorPage, showAllTeachersToggle, homeListMode, ownerCell, EDITOR_TABS, parseTab, MonitorView, LIVE_INTERVAL_MS, AppChrome, AppHeader, FeedbackDialog, AdminPage, AdminSafeguardingPage, adminAlertMode, parseAllListParams, filterAndSortAllList, attemptStatsByAssessment, AdminUsagePage, teacherUsage, parseUsageParams, AssignmentsPage, AssignmentsPanel, assignmentErrorCopy, ProctoringPage, ProctoringList, startErrorCopy, CompetencyHubPage, CompetencyAssignPage, CompetencyResultsPage, authorizeCompetency, ASSIGNMENT_TRANSITIONS, loadProctorCases, authorizeProctorAssessment]
  test_paths:
    - design-tool/test/competency-proctor.test.ts
    - design-tool/test/competency-assignments.test.ts
    - design-tool/test/competency-switch.test.ts
    - design-tool/test/competency-release.test.ts
    - design-tool/test/competency-hub.test.ts
    - design-tool/test/competency-counselor-assign.test.ts
    - design-tool/test/competency-hand-run-ui.test.tsx
    - design-tool/test/admin-teacher-usage.test.ts
    - design-tool/test/admin-usage-page.test.tsx
    - design-tool/test/admin.test.ts
    - design-tool/test/safeguarding-alerts-ui.test.tsx
    - design-tool/test/all-teachers-ui.test.ts
    - design-tool/test/all-teachers-list.test.ts
    - design-tool/test/teacher-summary.test.ts
    - design-tool/test/reporting-views.test.tsx
    - design-tool/test/co-teach-ui.test.tsx
    - design-tool/test/attendance-view.test.ts
    - design-tool/test/access-enforcement.test.ts
    - design-tool/test/feedback-api.test.ts
  invariants:
    - A visitor without a staff session is redirected to login; an assessment or sitting the caller cannot reach renders 404, not a forbidden panel.
    - A competency proctor reaches only the students assigned to them and, for sittings, only the class sittings they started while they proctor every student listed on them; the assessment's editor, results and scoring stay closed to them.
    - The All-teachers view is admin-only; a non-admin ?all=1 is ignored.
    - The monitor polls every LIVE_INTERVAL_MS only while the sitting is open or a student is still in progress, and not while the document is hidden.
  validation_commands:
    - cd design-tool && bun test test/all-teachers-ui.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-a6d24e118ae8d40286e05b0d
    resource: repo://design-tool/app/admin/usage/page.tsx
  - id: openwiki-source-78ece4962e26202457dd1efa
    resource: repo://design-tool/app/dashboard/%5Bid%5D/AssessmentEditor.tsx
  - id: openwiki-source-5983ead172f5360f609e5367
    resource: repo://design-tool/app/dashboard/%5Bid%5D/assignments/AssignmentsPanel.tsx
  - id: openwiki-source-e29919ab0c721f07a4181df8
    resource: repo://design-tool/app/dashboard/%5Bid%5D/assignments/page.tsx
  - id: openwiki-source-63bf69c310623e1811e7db11
    resource: repo://design-tool/app/dashboard/%5Bid%5D/attendanceView.ts
  - id: openwiki-source-ebb0a9ebf93f9f7854988d54
    resource: repo://design-tool/app/dashboard/%5Bid%5D/editorModel.ts
  - id: openwiki-source-d29548b5ed4d02e6f5009193
    resource: repo://design-tool/app/dashboard/%5Bid%5D/monitor/%5BsittingId%5D/MonitorView.tsx
  - id: openwiki-source-700a3da0d7fcc9b031aecc35
    resource: repo://design-tool/app/dashboard/%5Bid%5D/monitor/%5BsittingId%5D/page.tsx
  - id: openwiki-source-5546ad9d38c588c77cc8aa61
    resource: repo://design-tool/app/dashboard/%5Bid%5D/page.tsx
  - id: openwiki-source-cf7e048ba5c7d9dd1e740331
    resource: repo://design-tool/app/dashboard/competency-counselors/page.tsx
  - id: openwiki-source-531e34742e25dc6252adfc82
    resource: repo://design-tool/app/dashboard/competency/page.tsx
  - id: openwiki-source-bd8081e39aa174536d3abf1e
    resource: repo://design-tool/app/dashboard/debug/throw/page.tsx
  - id: openwiki-source-938e7564e1ea08b4bc03db4c
    resource: repo://design-tool/app/dashboard/page.tsx
  - id: openwiki-source-8729d52b534220cbdb79dc28
    resource: repo://design-tool/app/dashboard/proctoring/page.tsx
  - id: openwiki-source-b98bd6cdd45e2be42f15fb9a
    resource: repo://design-tool/app/dashboard/proctoring/ProctoringList.tsx
  - id: openwiki-source-d1c0b5750e5755643af0551c
    resource: repo://design-tool/components/app/ViewScreenDialog.tsx
  - id: openwiki-source-247c2d776a1e062df6e23784
    resource: repo://design-tool/lib/api/access.ts
  - id: openwiki-source-db3b5f1fb2473e082a91dd2b
    resource: repo://design-tool/lib/auth/admin.ts
  - id: openwiki-source-cb80c9da4a14dc2ed0b7d40c
    resource: repo://design-tool/lib/competency/assignments.ts
  - id: openwiki-source-3a87061bd8b4ed98be9f5c70
    resource: repo://design-tool/lib/competency/proctoring.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# Teacher dashboard

The teacher dashboard is the staff-facing Next.js UI under `design-tool/app/dashboard/`. Most pages are server components that load data and then hand it to client panels. Every route sits behind the staff session gate described in [auth and access](auth-and-access.md). Panels call existing API routes and hold few rules of their own; the rules live in the `lib/api` and `lib/*` modules that those routes call.

## Route map

| Route | Page source | What it is for |
|---|---|---|
| `/dashboard` | `app/dashboard/page.tsx` (`DashboardPage`) | Assessment list, "Open now" sittings strip, shares offered to you, and the admin "All teachers" view. |
| `/dashboard/new`, `/dashboard/import`, `/dashboard/uploads` | `app/dashboard/new/`, `import/page.tsx`, `uploads/page.tsx` | Create an assessment, import an exported assessment file, and manage uploaded images. With the R-12 flag on, `/dashboard/new` (and the empty `/dashboard`) shows the start screen: see [the start screen](new-authoring-editor.md#the-start-screen). |
| `/dashboard/[id]` | `app/dashboard/[id]/page.tsx` (`AssessmentEditorPage`) | Editor for one assessment, with the tabs listed below. |
| `/dashboard/[id]/monitor/[sittingId]` | `monitor/[sittingId]/page.tsx` (`MonitorPage`) | Live proctoring view for one sitting. |
| `/dashboard/[id]/results` | `results/page.tsx`, `results/[attemptId]/page.tsx`, `results/print/page.tsx`, `results/work/page.tsx` | Results matrix, one student's attempt, the printable report, and the work packet. |
| `/dashboard/[id]/scoring` | `scoring/page.tsx` (`ScoringPage`) | Teacher review queue; rules are in [scoring and results](scoring-and-results.md). |
| `/dashboard/accommodations` | `accommodations/page.tsx`, `accommodations/[studentId]/`, `accommodations/roster/[psId]/`, `accommodations/import/` | Student accommodation records, TIDE import, and review of changed imports. |
| `/dashboard/[id]/assignments` | `assignments/page.tsx` (`AssignmentsPage`), `assignments/AssignmentsPanel.tsx` | Competency assignments for one district assessment: assign a student an option and a proctor, switch option, change proctor, withdraw, and release a scored case (Assessment staff only). See [competency assessments](#competency-assessments-cba). |
| `/dashboard/proctoring` | `proctoring/page.tsx` (`ProctoringPage`), `proctoring/ProctoringList.tsx` | "Run sittings": the students assigned to the caller as proctor, with Start session and Monitor. |
| `/dashboard/competency`, `/dashboard/competency-counselors` | `competency/page.tsx` (`CompetencyHubPage`), `competency-counselors/page.tsx`, `CounselorsPanel.tsx` | Assessment staff's competency hub (cases ready to release, tasks) and the counselor list. Both 404 for anyone not on `COMPETENCY_ADMIN_EMAILS`. |
| `/dashboard/competency-assign`, `/dashboard/competency-results` | `competency-assign/page.tsx` (`CompetencyAssignPage`), `competency-results/page.tsx` (`CompetencyResultsPage`) | A counselor's entry to assignments for their school, and the released results for their school. |
| `/dashboard/beta` | `beta/page.tsx` | "Choose your editor": switch between the new and previous question editor by a plain form POST to `/api/me/preferences`. |
| `/dashboard/debug/throw` | `debug/throw/page.tsx` | Staff-only page that throws on purpose, to exercise the dashboard error boundary. It is not a teacher workflow. |

Page guards follow one pattern. A missing staff session redirects to `/login?next=...`. A malformed UUID, or an assessment or sitting the caller cannot reach, calls `notFound()`, so a guessed id learns nothing. `AssessmentEditorPage` and `ScoringPage` resolve the assessment with `authorizeAssessment` or `pageAssessment` at the `edit` level. `AssignmentsPage` uses `authorizeCompetency` at `read`, which admits Assessment staff and counselors but nobody else. `MonitorPage` checks with `authorizeSitting` at `run`, so it admits the sitting's owner, a grantee, and a competency proctor of one of its students; it also checks that the sitting belongs to the assessment named in the URL, not only that the caller may monitor it.

## Header, help, roadmap and feedback

`AppHeader` (`components/app/AppHeader.tsx`, rendered by `AppChrome`) is the persistent header on every `/dashboard` and `/admin` page. It holds the Assessments and Students nav nouns, an **Admin** link for admins (`isAdmin(session)`, hidden while impersonating), a **Help** link, a **Send feedback** button, the signed-in identity and Sign out.

- **Help** opens the static page `design-tool/public/help.html` in a new tab. It is not a Next route. `proxy.ts` guards only `/dashboard` and `/admin` (`PROTECTED_PREFIXES`), so the help page is served without a session and must never carry real student, staff or assessment data. Its topics are written to match the app's button labels, and its own upkeep comment requires updating a topic's steps when a UI change touches it. Screenshots come from the help-capture tooling, which is in the [backlog](../quickstart.md#backlog).
- **Roadmap** (`design-tool/public/roadmap.html`) is a second public static page, linked from the help page. Its feedback form posts to the same `/api/feedback` route, with the view name in the message and `path` set to `/roadmap.html#<view>`. A signed-out submission (401) keeps the draft in `localStorage` and offers a sign-in link whose `next` is `/roadmap.html?resume=1#<view>`.
- **Send feedback** opens `FeedbackDialog` (`components/app/FeedbackDialog.tsx`). It posts `{ message, path }` with the current pathname to `POST /api/feedback`. The message is limited to 2000 characters, and the button shows "Could not send. Try again." on failure.

`POST /api/feedback` (`app/api/feedback/route.ts`) is staff-only through `requireStaff()`, so students get 403 and have no button. It validates the body with Zod (`message` 1 to 2000 trimmed characters, `path` up to 500, optional `quiet`), then inserts a `feedback` row carrying the session's sub, email and role, the path, user agent and `APP_COMMIT`. Unless `quiet` is set, it publishes a `[SecureTest] Feedback from <role>` notification through `getNotifyPublisher()`. A failed publish is logged as `feedback_publish_failed` and the request still returns 200 with the row id, because the row is the record and the notification is only a signal. The notification path and retention are in [integrations](integrations.md#notifications) and [deployment and observability](../operations/deployment-and-observability.md).

```mermaid
sequenceDiagram
  participant D as FeedbackDialog
  participant R as POST /api/feedback
  participant DB as feedback table
  participant N as notify publisher
  D->>R: message and path
  R->>R: requireStaff, then Zod body check
  R->>DB: insert feedback row
  alt quiet is not set
    R->>N: publish subject and body
    Note over R,N: a failed publish is logged, not returned
  end
  R-->>D: 200 with row id
```

Caption: the staff feedback write. The row is the record; the notification is best-effort.

Invariants:
- Only staff can write feedback, and the row is written before any notification is attempted.
- Help and roadmap are static, public and content-only. Changing them does not touch authorization.

Change guidance: when a UI label changes, update the matching help topic in the same edit. Focused check: `cd design-tool && bun test test/feedback-api.test.ts`, which covers the stored row, `quiet`, validation, the student 403, the 401, and a throwing publisher. `test/auth-role-enforcement.test.ts` enumerates routes from disk and is the suite to run when adding an API route. No test covers `FeedbackDialog` or the static pages' copy, so check those in a browser.

## Assessment list (`/dashboard`)

`DashboardPage` builds every query on one scope fragment, `visibleAssessmentScope(db, session, { all })`, so the list, the counts, and the "Open now" strip cannot disagree about what the caller may see. The list shows live assessments by default; `?archived=1` shows archived ones instead.

- **Open now** lists sittings whose assessment is visible, whose status is `open`, and whose `expires_at` is still in the future. Each row links to the monitor.
- **Shared with you** lists pending offers from colleagues. Accepting one creates your own copy.
- **All teachers** is an admin-only view. `showAllTeachersToggle` gates the link, and `homeListMode` ignores a hand-typed `?all=1` for non-admins. `ownerCell` renders "you" for rows the caller owns. Its search, filters and sort are described in [the admin all-teachers section](#admin-all-teachers-list).
- A co-teacher grant that has not been opened yet shows a "New" mark, which is cleared when the editor is opened (`markAssessmentGrantSeen`).

Row actions (`DuplicateAssessmentButton`, `ArchiveAssessmentButton`, `DeleteDraftButton`, `ActAsButton`) call existing API routes. Their rules are in [assessment lifecycle](assessment-lifecycle.md) and [auth and access](auth-and-access.md).

## Admin: all-teachers list

The admin all view is `/dashboard?all=1`. `DashboardPage` derives `showAll` from the URL and reads it only for admins (`showAllTeachersToggle`), so a non-admin never reaches the data.

- **List and filters (`?all=1`).** `parseAllListParams` (`design-tool/lib/ui/allTeachersList.ts`) reads `q` (search over assessment name and owner email), `owner`, `status` (`draft` or `published`), `attempts` (`yes` or `no`, meaning at least one student attempt), `sort` and `dir`. Unknown or malformed values fall back to the defaults and never throw. `filterAndSortAllList` runs on the server, so a filtered view is a bookmarkable URL.
- **Participation columns.** Students and Submitted come from `attemptStatsByAssessment` (`design-tool/lib/api/teacherSummary.ts`), which leaves out practice attempts (`students.practice_for_sub`). The Delete gate still counts every attempt on the same query.
- **Row actions.** The all view shows only Results and Act as. `ActAsButton` appears only on rows the admin does not own. An admin's own Duplicate, Archive and Delete stay in My assessments, which is where those actions appear for owned rows.
- **Per-owner summary moved to `/admin/usage`.** The By teacher view that #188 added (`?all=1&view=teachers`) was removed on 2026-11-09 (#196). Its per-owner counts now live on [teacher usage](#teacher-usage-adminusage), and the old URL shows the all-assessments list. `attemptStatsByAssessment` is the only export left in `lib/api/teacherSummary.ts`.

Invariant: the practice exclusion for Students and Submitted uses the `students.practice_for_sub` rule, so the list and the per-row counts agree.

Change guidance: sort and filter rules are pure functions in `allTeachersList.ts`, so most edits are checked without a database. Focused checks: `cd design-tool && bun test test/all-teachers-list.test.ts` (pure, no database) and `cd design-tool && bun test test/all-teachers-ui.test.ts`. `test/teacher-summary.test.ts` runs against the test database (`$TESTDB`, see [testing](../testing/testing-and-validation.md)).

## Assessment editor (`/dashboard/[id]`)

`AssessmentEditor` is one large client component. With the per-staff R-12 flag on, its Questions tab autosaves each question card, shows an outline rail and an insert menu, and offers a per-question History dialog; see [authoring editor](new-authoring-editor.md). Its tabs are fixed in `EDITOR_TABS`, and the active tab is kept in `?tab=`, so reload and deep links land on the same panel. `parseTab` falls back to Questions for an unknown value.

| Tab (`?tab=`) | Teacher label | Owns |
|---|---|---|
| `questions` | Questions | Items, item sets, imports, AI generation, and standards tags. See [authoring](authoring.md) and [batch item generation](batch-item-generation.md). |
| `settings` | Settings | Name, time limit, layout, feedback and answer-release settings, the passage-highlighting checkbox ([passage highlighting](passage-highlighting.md)), archive and delete. |
| `accommodations` | Allowed on this test | Assessment-wide allowed list, construct-altering flags, and class-period grants. See [accommodations and roster](accommodations-and-roster.md). |
| `students` | Exceptions for this test | Per-student overrides on this assessment. See [accommodations and roster](accommodations-and-roster.md). |
| `sessions` | Test sessions | `SittingsPanel`: create sittings, show codes, close early, continue an ended class sitting in a new session, and see who has joined or submitted. Extend and hand-in controls are on the monitor. See [sittings and attempts](sittings-and-attempts.md). |

The header of an editor for a district assessment also links to **Assignments** (`/dashboard/[id]/assignments`), but only when the viewer is on the Assessment-staff list (`showAssignments`). That link is not a tab; `EDITOR_TABS` is unchanged.

The editor receives `access.level`, `access.via`, and `owner_email` from the server. Owner-only actions in the header and Settings tab use them, and a co-teacher's editor is labelled as such. A published assessment shows a lock banner; answer keys and standards stay editable while it is locked, as described in [assessment lifecycle](assessment-lifecycle.md).

## Monitor (`/dashboard/[id]/monitor/[sittingId]`)

`MonitorView` is the proctoring screen for one sitting: one row per student, with the join code large enough for a projector. It starts from server props (`code`, `status`, `expiresAt`, `kind`, and whether the assessment is untimed), then replaces them with the live payload. A competency proctor reaches the same view with `proctor` set: the back link goes to `/dashboard/proctoring`, and Pass back, the results link and the safeguarding link are not offered to them.

Polling is the core behaviour. A tick runs every `LIVE_INTERVAL_MS` (5 seconds, from `attendanceView.ts`) while the sitting is open or any student is still `in_progress`. Ticks are skipped while the document is hidden, and a `visibilitychange` handler stops the timer and refreshes once on return. Controls on the page are `ExtendTimeControl`, `HandInAllControl`, `ShowCodeDialog`, and a confirmed Close. The server rules those controls call are owned by [sittings and attempts](sittings-and-attempts.md).

```mermaid
flowchart TD
    A["Dashboard Open now strip"] --> B["Monitor page: pageSitting run"]
    B --> C["MonitorView server props"]
    C --> D{"open or any in_progress?"}
    D -->|yes| E["Poll every LIVE_INTERVAL_MS while visible"]
    D -->|no| F["Static view"]
    E --> G["Extend, hand in all, close"]
```

The monitor polls only while there is something left to watch, and each control calls an existing sitting route.

The header holds **Show code**, **Refresh**, a confirmed **Close session** (its dialog counts students still working), and, for a class sitting, **Hand in everyone**, **Pass back everyone** (not for a proctor), and **Extend time** for the whole sitting. Practice sittings (`kind === "practice"`) have one row and omit the bulk controls and the checkboxes. Each row adds the controls its status allows: **Pass back** for a submitted or earlier-session attempt, **Let back in** when a student has asked to rejoin, **View screen** (below), **Hand in** and **Extend time** for an in-progress attempt, and **Delete attempt** where the teacher holds `own` on the assessment. A ticked selection drives **Adjust time for selected**.

Each student row also has a **View screen** control (`ViewScreenControl` in `MonitorView.tsx`), enabled only while that attempt is `in_progress`. Clicking it posts `POST /api/attempts/[attemptId]/peek`, then polls `GET /api/attempts/[attemptId]/peek/image` every 2.5 seconds for up to 40 seconds. The GET deletes the image as it returns it, so this row is the only reader and polls only while it waits. The frame opens in `ViewScreenDialog` (`components/app/ViewScreenDialog.tsx`), which holds it in component state only, so closing the dialog discards it. The student's side of the cycle and the server windows are in [events and the monitor](sittings-and-attempts.md#events-and-the-monitor).

On an ended class sitting, the header offers **Continue in a new session**, and a banner appears while any student is still `in_progress` to explain that Adjust time alone does not let anyone back in. The rules are in [sittings and attempts](sittings-and-attempts.md#ending-a-sitting-and-continuing-it).

## Results, scoring, and reports

`results/page.tsx` renders `buildResults` with a `sectionFilterOptions` filter; a `NO_SECTION` value covers rows that resolve to no section. Per-attempt actions are small client components that call a route and reload: `ChangeScoreAndReload`, `RescoreAndReload`, `PassBackAndReload`, `ReleaseAnswersAndReload`, `SendToGradebookAndReload`, `HandInAttemptAndReload`, `HandInInProgressAndReload`, `ExtendTimeAndReload`, and `DeleteAttemptAndReload`. Item analytics come from `results/analyticsQuery.ts`, and the class-insights panel is `components/app/ClassInsightsPanel.tsx`.

`scoring/ScoringQueue.tsx` is the review queue for human-method items and AI proposals, with a Section select kept in the address bar and a last list, "Finalized by AI — not reviewed", for Hybrid scores no teacher has reviewed. Its rules are in [scoring and results](scoring-and-results.md#teacher-review-queue-and-approval) and [Hybrid and unreviewed AI scores](scoring-and-results.md#hybrid-and-unreviewed-ai-scores). The printable pages are described in [reporting and work packets](reporting-and-packets.md).

## Accommodations pages

`accommodations/page.tsx` loads the teacher's student records together with `pendingTideDiffs` and `otherTeachersRecords`, and shows the count of changes to review. The TIDE import flow is `accommodations/import/ImportTidePanel.tsx`, and review is `import/review/DiffReviewPanel.tsx`. The student editor is `[studentId]/StudentEditor.tsx`. The rules and data behind these pages are in [accommodations and roster](accommodations-and-roster.md).

## Competency assessments (CBA)

Competency assessments are district-scope assessments (`assigned_scope === "district"`). Assessment staff (the `COMPETENCY_ADMIN_EMAILS` list, `isCompetencyAdmin`) assign each student one option and one proctor; the proctor starts the sitting; Assessment staff release the result; counselors see released results for their school. The rules are in `lib/competency/`, and the page-level behaviour is described here.

- **Hub (`/dashboard/competency`).** Assessment staff only. It lists the cases ready to release across all tasks, one task per row with links to Assignments, Scoring queue and Results, and a link to Counselors.
- **Counselors (`/dashboard/competency-counselors`).** Assessment staff only. `CounselorsPanel` names the counselors who see each school's released results, and whether they may also assign.
- **Counselor entry (`/dashboard/competency-assign`).** Shown only to a counselor, meaning a live `school` grant at `run` (`schoolGrantSchools`). It lists the district assessments that are not archived, each linking to its Assignments page.
- **Counselor results (`/dashboard/competency-results`).** Released results for the caller's school grants. It shows the result only; the student's response stays in SecureTest.
- **Assignments (`/dashboard/[id]/assignments`).** `AssignmentsPage` calls `authorizeCompetency(..., "read")` and returns 404 to anyone it refuses. Assessment staff get every case on a district assessment they can edit. A counselor gets only their school's students, and only on a district assessment that is not archived. The panel assigns by student search, option and proctor email; its table offers Switch option, Change proctor and Withdraw. Release appears only for scored rows and only to Assessment staff, because the panel passes no `onRelease` to a counselor. Withdrawn rows sit behind a toggle. Refusals are mapped to teacher sentences by `assignmentErrorCopy`.
- **Run sittings (`/dashboard/proctoring`).** `ProctoringPage` loads `loadProctorCases`, keyed on the caller's own email. Cases are grouped by district assessment, with withdrawn and archived assessments left out. Each group lists the proctor's open class sittings, with a Monitor link. Start session posts the chosen student ids to `POST /api/test-sessions` and opens the new sitting's monitor with `?code=1`. A repeated start on a sitting that is already open returns that sitting, not an error. Refusals are mapped by `startErrorCopy`.

```mermaid
flowchart LR
  A["Assignments: assign student, option, proctor"] --> B["Run sittings: proctor's list"]
  B --> C["Start session, POST /api/test-sessions"]
  C --> D["Monitor with ?code=1"]
  D --> E["Scored case"]
  E --> F["Release by Assessment staff"]
  F --> G["Counselor results for the school"]
```

Caption: the competency path from assignment to released result. Each step is a separate page or route; the proctor's access is granted only by the live assignment.

Invariants:
- A proctor's access is per student and at `run` level only. It is not an assessment level, so `authorizeAssessment` never returns it, and the editor, results, review queue and assessment-wide lists stay closed. It reaches sitting creation through `authorizeProctorAssessment`, which still requires the caller to proctor the students listed on the new sitting. It reaches a sitting only when the proctor started it and currently proctors every student listed on it, and it reaches an attempt only when that attempt's student is one they currently proctor (`lib/api/access.ts`).
- Stored assignment status moves only along `ASSIGNMENT_TRANSITIONS`: `assigned` to `in_progress`, `released` or `withdrawn`; `in_progress` to `released` or `withdrawn`; `released` may be released again after a rescore. `withdrawn` is final. `handed_in` and `scored` are read from the attempt and score, not stored.
- A counselor's refusals are 404, not 403, the same posture as the other dashboard pages.

Focused tests: `test/competency-proctor.test.ts` (proctor reach, both ways), `test/competency-assignments.test.ts`, `test/competency-switch.test.ts`, `test/competency-release.test.ts`, `test/competency-hub.test.ts`, `test/competency-counselor-assign.test.ts`, and `test/competency-hand-run-ui.test.tsx` (the panel's copy and rows). These need the test database for the route-level cases.

## System admin pages

`/admin` is the one deliberately unscoped page in the staff UI. `AdminPage` lists every test session whose status is `open` and whose `expires_at` is in the future, across all teachers, newest first. Each row shows the code, assessment, owning teacher, section (or "Practice" for a practice sitting) and start time. Its actions are a **Monitor** link to the sitting's monitor and an **Act as** button for a sitting owned by someone else. Its header line counts open safeguarding alerts district-wide and links to `/admin/safeguarding`, where the list is open alerts by default (`adminAlertMode`, `?show=all` for every alert). Acknowledging an alert is a teacher action, not an admin one.

Admin status comes from `ADMIN_EMAILS` through `isAdmin` (`lib/auth/admin.ts`), as described in [auth and access](auth-and-access.md). All three admin pages return 404 to a non-admin, and an impersonated session is never admin, so the act-as banner hides the admin surface until the session ends. The grants console is not on these pages; the page source records that the `/api/grants` route has no UI yet. Safeguarding alert rules are in [AI and safeguarding](ai-and-safeguarding.md#hand-in-screening-and-alerts).

`/admin` links to **Teacher usage** (`/admin/usage`, `app/admin/usage/page.tsx`).

### Teacher usage (`/admin/usage`)

`AdminUsagePage` lists one row per staff member with activity, so an admin can spot who uses SecureTest most. It has the same gate as `/admin`: a signed-out visitor is sent to `/login?next=/admin/usage`, and a non-admin gets 404. The rows are built in `lib/admin/teacherUsage.ts` from existing tables, with no tracking table. Each row is keyed by the staff `sub`, and the email is only a label.

- **Windows and sort.** `parseUsageParams` reads `window` (`30d`, `year` for the school year from September 1 in `DISPLAY_TIME_ZONE`, the default, or `all`), `sort` and `q` (a search over the teacher email). Unknown values fall back to the defaults. Sorting and windows are plain links, so the page needs no client JS.
- **Volume columns.** Students tested (distinct students with a submitted attempt in a class sitting), attempts submitted, class sittings run, and assessments created. Practice sittings are excluded, and a sitting is credited to its `owner_sub`, not to `created_by_sub`, so a substitute who presses the button does not get the credit.
- **Breadth columns.** Gradebook pushes (`created_by_sub`, so an act-as push credits the teacher), shares sent, class insight reports, competency assignments and feedback sent. `featuresUsed` counts how many of these five are non-zero. It is a breadth measure to sort by, not a weighted score.
- **Assessments link.** The email links to `/dashboard?all=1&owner=<email>`, the admin all-assessments list filtered to that teacher.

Focused tests: `test/admin-teacher-usage.test.ts` (the per-teacher counts in the database) and `test/admin-usage-page.test.tsx` (the gate and the sort and window links).

A signed-in browser check on 2026-11-09 found the windows, search, numeric sorts and the email link working as built. A layout fix (#201) then removed the email clipping at a 1470 px window, and the page is now `max-w-7xl`. Narrower windows still scroll inside the table, and the page is wider than the top navigation. Two findings remain open (recorded in `docs/ledger.md`): 18 of 41 rows have no recorded owner email, so they show the raw staff `sub`, cannot be searched and have no link; and "Assessments created" counts archived assessments too (`teacherUsage` does not filter `archived_at`), while the linked list shows live ones, so the two differ for 6 of 23 teachers. Both are listed in the [backlog](../quickstart.md#backlog).

Focused tests for the admin pages in general: `test/admin.test.ts` (the admin and impersonation predicate) and `test/safeguarding-alerts-ui.test.tsx` (`adminAlertMode` and the admin alert page). The page itself needs the test database for the render test.

## Shared components

`components/app/` holds the dialogs and controls used across these pages, for example `PublishDialog`, `ShareDialog`, `GenerateQuestionsDialog`, `SuggestStandardsDialog`, `SafeguardingPanel`, and `SendToGoogleDocsControl`. `components/ui/` holds the shared UI primitives. `AppChrome` resolves the header from the session and is shared with `/admin`; it shows the act-as banner when the session is an impersonation.

### Teacher-facing error copy

Routes answer with machine codes (for example `already_granted`, `ends_at_past`). `lib/ui/errorCopy.ts` turns a code into one sentence a teacher can act on, and each panel calls the helper for its own surface: `itemErrorCopy` in the assessment editor, `sessionErrorCopy` and `attemptDeleteErrorCopy` on sittings and the monitor, `attemptHandInErrorCopy`, `extendErrorCopy` and `passBackErrorCopy` on attempt controls, `accommodationErrorCopy` and `tideImportErrorCopy` on accommodations, `coTeachErrorCopy` in the share dialog, `importErrorCopy` and `uploadErrorCopy` on import and uploads, and `authErrorCopy` on the login page. Each helper returns `{ message, showCode }`. `showCode` is true when the fix belongs to IT rather than the teacher, so the raw code stays visible for search. An unknown code falls back to a generic message that still shows the code. A new route code therefore needs a case in the matching helper, or the teacher sees the fallback. Tests `co-teach-ui.test.tsx` and `pass-back-control.test.tsx` pin the exact wording for their helpers. Copy rules are not enforced by the routes, so a wording change is a UI-only change.

## Change navigation

- **Where to start.** Find the route in the route map, then read its page source. Rules usually live behind `lib/api/*`, not in the page.
- **Invariants.** Visitors without a staff session are redirected to login. An assessment or sitting the caller cannot reach is a 404, not a forbidden panel. The All-teachers view is admin-only. The monitor polls only while a sitting is open or a student is still working.
- **Focused tests.** `test/all-teachers-ui.test.ts` (toggle and list-mode helpers), `test/reporting-views.test.tsx` (the assessments list and results matrix), `test/co-teach-ui.test.tsx` (owner and co-teacher labels), `test/attendance-view.test.ts` (monitor state), `test/extend-time-control.test.tsx`, `test/hand-in-all-control.test.tsx`, and `test/access-enforcement.test.ts` (route-level 404s).
- **Minimal validation.** `cd design-tool && bun test test/all-teachers-ui.test.ts` for the list helpers. Database-backed suites need `DATABASE_URL`, as set out in [testing and validation](../testing/testing-and-validation.md).
- **Scope boundary.** Changing a button's behaviour usually means changing the route or `lib/api` helper, not the component.

Related pages: the [architecture overview](../architecture/overview.md) gives the system context, and the [data model](data-model.md) covers the tables behind these pages.
