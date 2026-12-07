---
type: Subsystem Reference
title: Answer history, restore and retention
description: How the design tool keeps earlier saved versions of a student's text answers, the capture rule, the teacher's Earlier versions list and restore flow, the 409 guard during an open sitting, the per-answer cap and the 30-day retention sweep. Also separates this from the editor's question-version history.
tags: [answer-history, responses, restore, retention]
openwiki:
  roles: [domain, workflow]
  change_kinds: [lifecycle, persistence]
  source_paths:
    - design-tool/lib/api/answerHistory.ts
    - design-tool/lib/api/restoreAnswer.ts
    - design-tool/lib/reporting/answerHistoryView.ts
    - design-tool/app/api/response-revisions/[revisionId]/restore/route.ts
    - design-tool/app/api/attempts/[attemptId]/responses/[itemId]/route.ts
    - design-tool/lib/retention/sweep.ts
    - design-tool/components/app/RestoreVersionControl.tsx
    - design-tool/app/dashboard/[id]/ItemHistoryDialog.tsx
  symbols: [captureBeforeWrite, captureReason, listAnswerHistory, restoreAnswerVersion, sweepAnswerHistory, sittingIsOpen, MAX_REVISIONS_PER_ANSWER]
  test_paths:
    - design-tool/test/answer-history.test.ts
    - design-tool/test/answer-restore-api.test.ts
  validation_commands:
    - cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/answer-history.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-8e01af1bbdb7ad68c1d1da04
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/items/%5BitemId%5D/history/route.ts
  - id: openwiki-source-d130a102db0bb4494668e98d
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/responses/%5BitemId%5D/route.ts
  - id: openwiki-source-15554d1bc571893a5afba29c
    resource: repo://design-tool/app/api/response-revisions/%5BrevisionId%5D/restore/route.ts
  - id: openwiki-source-c384cea88af06ef7c82f6988
    resource: repo://design-tool/app/dashboard/%5Bid%5D/ItemHistoryDialog.tsx
  - id: openwiki-source-36e7fd687a120138727ac782
    resource: repo://design-tool/app/dashboard/%5Bid%5D/results/%5BattemptId%5D/page.tsx
  - id: openwiki-source-e66b35aad01bf9b3e8cc2120
    resource: repo://design-tool/db/migrations/0058_answer_history.sql
  - id: openwiki-source-c5288c69a9b73d2b32a18ce9
    resource: repo://design-tool/db/migrations/0059_answer_restored_event.sql
  - id: openwiki-source-af9e0683fd3decdc986c229f
    resource: repo://design-tool/lib/api/answerHistory.ts
  - id: openwiki-source-c3b2c2c1c20ed12eaa24fc2d
    resource: repo://design-tool/lib/api/passBackAttempt.ts
  - id: openwiki-source-8cdb0f9e5a7e374080f1f69f
    resource: repo://design-tool/lib/api/restoreAnswer.ts
  - id: openwiki-source-69901822487e5ecf5a191665
    resource: repo://design-tool/lib/api/staffAttempt.ts
  - id: openwiki-source-a8c1aee318f956822e5972b7
    resource: repo://design-tool/lib/reporting/answerHistoryView.ts
  - id: openwiki-source-6e6c1177a6d57b48fd6ba766
    resource: repo://design-tool/lib/retention/sweep.ts
  - id: openwiki-source-9b210df4f17b35491fe697a2
    resource: repo://design-tool/lib/roster/syncHandler.ts
  - id: openwiki-source-2c4879a29b1dd506524fcb35
    resource: repo://design-tool/lib/scoring/changeScoreDialog.ts
  - id: openwiki-source-c2bba0b106dda5438f969fe6
    resource: repo://design-tool/lib/scoring/supersededScores.ts
  - id: openwiki-source-6ba5869f74836958dc8e47e3
    resource: repo://design-tool/test/answer-history.test.ts
  - id: openwiki-source-bf510484e641a8c0f7431799
    resource: repo://design-tool/test/answer-restore-api.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Answer history, restore and retention

A student's text answer lives in one `responses` row per (attempt, item), and every autosave overwrites it. Before this feature, an accidentally emptied essay could not be recovered from the app. Answer history keeps earlier saved values of text answers in `response_revisions` so a teacher can read and restore them. The design rationale is in `docs/answer-history-design.md` (decisions D-1 to D-9). Source and tests are the authority for the current behaviour. Where the design note sketches something differently (for example its restore route path, `/api/responses/[responseId]/restore`), the implemented route is the one described here: `POST /api/response-revisions/[revisionId]/restore`.

## Scope

- Only text answers have history: `essay`, `short_text` and `table` (`HISTORY_ITEM_TYPES` in `lib/api/answerHistory.ts`). A table's length is the sum of its cell texts.
- Choice, match, order and hotspot answers have none. Drawing uploads are not kept either: `pruneSupersededUploads` deletes superseded files, as in [sittings and attempts](sittings-and-attempts.md#drawing-uploads).
- **Not this feature:** `app/dashboard/[id]/ItemHistoryDialog.tsx` shows the history of an assessment's *question* (the item as the editor saved it), served by `GET /api/assessments/[id]/items/[itemId]/history` and restored through the editor's own PATCH. It is an authoring feature with its own snapshots, not a record of student answers. Changes to student answer history do not touch it, and vice versa.

## Capture rule

Capture runs inside the student write routes, before the new value is written. `captureBeforeWrite` (called from the `PUT` and `DELETE` handlers in `app/api/attempts/[attemptId]/responses/[itemId]/route.ts`) copies the value being replaced into `response_revisions` when `captureReason` says so. In `PUT` it runs in the same transaction as the upsert, after the essay's stored form has been computed, so the kept value is the value as it was stored. In `DELETE` it runs in a transaction just before the delete.

```mermaid
flowchart TD
    A["Student writes or withdraws a text answer"] --> B{"Old value blank?"}
    B -- yes --> N["Nothing kept"]
    B -- no --> C{"Withdrawal, DELETE?"}
    C -- yes --> W["Keep as withdrawn"]
    C -- no --> D{"Value unchanged?"}
    D -- yes --> N
    D -- no --> E{"New length under half of old?"}
    E -- yes --> S["Keep as shrink"]
    E -- no --> F{"No copy or last copy 60 s or more ago?"}
    F -- yes --> I["Keep as interval"]
    F -- no --> N
```

Caption: the D-2 rule as implemented by the pure function `captureReason`.

- **Reasons** (`ResponseRevisionReason`, CHECK constraint in migration `0058_answer_history.sql`): `interval`, `shrink`, `withdrawn` and `restored`. `interval` is the routine once-a-minute copy. `shrink` and `withdrawn` protect against accidental deletion, and they ignore the minute floor.
- **Atomicity.** The read and insert run in a SAVEPOINT (a nested `tx.transaction`) inside the write's own transaction. A failure in capture rolls back only the history step; the student's save still commits, and `captureBeforeWrite` logs `answer_history_capture_failed` at error level, which alarms (D-9). The log carries only attempt id, item id and an error code, never the message, because Drizzle's error text lists the query's parameters, which include the student's answer.
- **Stored fields.** Each revision keeps the old `response`, `saved_at` (that value's `updated_at`, when the student last saved it) and `captured_at`.
- **Per-answer cap (F18).** At most `MAX_REVISIONS_PER_ANSWER` (100) versions are kept for one (attempt, item). The insert is followed, in the same savepoint, by deletion of the oldest rows beyond that count. `withdrawn` and `shrink` have no minute floor, so without the cap a script alternating a long essay with DELETE requests would grow the table without limit. A real sitting stays well under the cap (about one `interval` copy a minute).

## Viewing

`listAnswerHistory` groups every kept version of an attempt by item, newest saved first. The per-student results page (`app/dashboard/[id]/results/[attemptId]/page.tsx`) calls it only when the viewer has edit level, and shows an **Earlier versions (n)** list under each text answer that has history. Each entry shows the saved time, a measure from `revisionMeasure` (words, or cells filled for a table), a reason note from `revisionReasonNote` (for example "kept before a large deletion"), the text from `revisionText`, and a Copy button (`CopyTextButton`). The wording lives in `lib/reporting/answerHistoryView.ts`, which is pure so it can be tested without rendering.

Access follows the assessment's edit level, not the viewer's sitting (D-4). Admins reading through the All teachers view also have it, because admin is above edit.

## Restore

`POST /api/response-revisions/[revisionId]/restore` is the route. `RestoreVersionControl` (`components/app/RestoreVersionControl.tsx`) renders the **Restore this version** button and dialog; `restoreVersionCopy` and `restoreErrorCopy` provide its words. The dialog says whether the attempt is handed in (the score is set aside and waits for the teacher) or still open (the student sees the restored answer when they next open the test), and offers Pass back for a handed-in attempt.

Guards, in order:

1. Staff session (`requireStaff`), then a UUID check (400 `invalid_id`).
2. The revision is loaded; a missing one is 404. `authorizeAttempt(..., "edit", "write")` on the revision's attempt. Refusals are 404, so the revision id does not reveal existence.
3. `sittingIsOpen` (`lib/api/staffAttempt.ts`): while an open sitting holds an in-progress attempt, the route answers 409 `session_open`. The student's next autosave would overwrite the restored text. A submitted attempt is never blocked, and an attempt with no sitting is not blocked either.

On success the route returns `unchanged`, `superseded_scores` and the attempt's status.

`restoreAnswerVersion` (`lib/api/restoreAnswer.ts`) then runs one transaction:

1. Lock the current `responses` row (`FOR UPDATE`). If it already equals the revision, return `unchanged`.
2. Keep the current non-blank value with reason `restored`, so a restore can itself be undone from the same list.
3. Upsert the revision's value as the answer, with `updated_at` moved forward to now (never backwards, as in the student write route). A later hand-in therefore screens the restored text again for safeguarding.
4. On a handed-in attempt (`status = submitted`), set the answer's `final` and `proposed` scores to `superseded`. They scored the replaced text. The restored answer is left for the teacher to score; there is no automatic re-score (D-8).
5. Write an `answer_restored` attempt event with `response_id`, `item_id`, `revision_id`, `saved_at` and `superseded_score_ids`. It is a staff-facing event kind, labelled "Answer restored by teacher" on the timeline.

Any failure inside the transaction is rethrown as a bare `answer restore write failed`, so the query parameters (the student's answer) are not logged.

After a restore on a handed-in attempt, the teacher can use Pass back ([sittings and attempts](sittings-and-attempts.md)) so the student can keep working. Superseded scores are listed under "Earlier scores" with the cause "set aside when an earlier answer was restored" (see [score status lifecycle](scoring-and-results.md#score-status-lifecycle)).

## Retention

`sweepAnswerHistory` (`lib/retention/sweep.ts`) deletes revisions of attempts that are `submitted` with `submitted_at` older than `ANSWER_HISTORY_RETENTION_DAYS` (30). It runs from the roster-sync handler (`lib/roster/syncHandler.ts`) after the import, through its own best-effort wrapper: a failure logs `answer_history_sweep_failed` and never fails the sync, and success logs `answer_history_sweep` with the count. See [deployment and observability](../operations/deployment-and-observability.md).

In-progress attempts keep their history. A pass back clears `submitted_at` and returns the attempt to `in_progress` (`lib/api/passBackAttempt.ts`), so a passed-back attempt is not swept. Deleting an attempt removes its revisions through the foreign-key cascade (`ON DELETE cascade` in migration `0058`).

## Invariants

- Capture never blocks a student's save. A capture failure is logged, not thrown.
- A blank old value and an unchanged value are never copied.
- Capture happens in the same transaction as the write it precedes, so a failed write keeps no phantom version.
- No more than `MAX_REVISIONS_PER_ANSWER` versions are kept for one answer; the oldest go first.
- Restore on an open sitting's in-progress attempt is refused with `session_open`; restore on a submitted attempt is allowed.
- Restore never changes a score automatically; it only sets aside the scores of the replaced text on a handed-in attempt.
- The `HISTORY_ITEM_TYPES` set, the `ResponseRevisionReason` CHECK constraint, and the `revisionReasonNote` switch must agree when a reason or type is added.

## Change guidance

- **Start** at `lib/api/answerHistory.ts` for capture and `lib/api/restoreAnswer.ts` for restore. The routes that call them are the write route above and the restore route.
- **Adding a text-like item type**: add it to `HISTORY_ITEM_TYPES`, check `answerLength` and `revisionText` handle its shape, and confirm the per-student page renders its revisions.
- **Changing the rule**: update `captureReason` and its tests together. The thresholds (half length, 60 seconds) are pinned by tests.
- **Changing the cap**: `MAX_REVISIONS_PER_ANSWER` is pinned by the F18 test; the no-floor decision for `withdrawn` and `shrink` is deliberate and recorded in the code comment.
- **Schema changes** go through the migration flow in [data model](data-model.md#migrations). Migrations 0058 and 0059 added the table and the `answer_restored` event kind.
- **Not normally needed**: the sweep, the Lambda handler and the teacher UI are not affected by most answer-scoring changes. Keep [scoring and results](scoring-and-results.md) changes separate unless restore behaviour changes.

## Tests

- `design-tool/test/answer-history.test.ts`: the pure `captureReason` rule (describe "captureReason (D-2)": a withdrawal always keeps, a blank or unchanged value is never kept, a shrink ignores the minute, the once-a-minute floor, table length), the F18 cap (one answer keeps at most `MAX_REVISIONS_PER_ANSWER` versions), the per-student page's words (describe "the per-student page's words"), the failed capture's log line (describe "a failed capture's log line"), and `sweepAnswerHistory` (describe "sweepAnswerHistory (D-3)"). The file imports the database client, so run it with the test database.
- `design-tool/test/answer-restore-api.test.ts`: `POST /api/response-revisions/[revisionId]/restore` (describe "POST /api/response-revisions/[revisionId]/restore", including the handed-in emptied essay case that checks the superseded score's cause and the `answer_restored` event) and the dialog's words (describe "the restore dialog's words"). Needs the test database.
- `design-tool/test/attempt-ingest-api.test.ts`, describe "answer history on the student write routes": history on the student `PUT` and `DELETE` routes.
- `design-tool/test/reporting-views.test.tsx`: the "Earlier versions (1)" heading on the per-student page.

Validation: `cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/answer-history.test.ts`. Typecheck with `cd design-tool && bun run typecheck` only after schema or type changes.
