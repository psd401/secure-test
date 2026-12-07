---
type: Data Model
title: Design tool database schema and migration rules
description: Drizzle/Postgres tables in design-tool/db/schema.ts grouped by domain (authoring, accommodations overlay, sittings/attempts/responses/scores, roster mirror, access, competency cases, teacher feedback, safeguarding/ops, integrations), their key invariants, retention sweeps, and how migrations are generated and applied (newest migration 0079).
tags: [database, drizzle, postgres, schema, migrations]
openwiki:
  roles: [architecture, domain]
  change_kinds: [persistence, schema]
  source_paths:
    - design-tool/db/schema.ts
    - design-tool/db/client.ts
    - design-tool/db/migrate.ts
    - design-tool/drizzle.config.ts
    - design-tool/db/migrations
    - design-tool/lib/retention/sweep.ts
  symbols: [getDb, closeDb, assessments, items, item_sets, attempts, test_sessions, responses, scores, competency_assignments, ATTEMPT_EVENT_KINDS, STAFF_ONLY_ATTEMPT_EVENT_KINDS, SCORE_STATUSES, ITEM_TYPES]
  test_paths:
    - design-tool/test/items-api.test.ts
    - design-tool/test/attempt-ingest-api.test.ts
    - design-tool/test/superseded-scores.test.ts
    - design-tool/test/retention-sweep.test.ts
    - design-tool/test/docker-entrypoint.test.ts
  invariants:
    - One attempt per (assessment, student); one live final score per response (partial unique index).
    - Scores are append-only; a pass back or change flips final to superseded rather than deleting.
    - An open sitting code is unique among open sittings only (partial unique index).
    - Roster mirror rows are deactivated, never hard-deleted, by sync.
  validation_commands: ["cd design-tool && bun run typecheck", "cd design-tool && bun run db:generate"]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-32ebd47d7f98eb03694c931e
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/item-sets/%5BsetId%5D/route.ts
  - id: openwiki-source-fd5f16083c4c4df9907f621f
    resource: repo://design-tool/db/client.ts
  - id: openwiki-source-53caf65ee071157194c69a71
    resource: repo://design-tool/db/migrations/0072_competency_assignments.sql
  - id: openwiki-source-945e277a87932cb9791af816
    resource: repo://design-tool/db/migrations/0073_item_points.sql
  - id: openwiki-source-5e20aeb277f72c2eff2e441b
    resource: repo://design-tool/db/migrations/0074_working_time_clock.sql
  - id: openwiki-source-ffd3459ef762591897145af5
    resource: repo://design-tool/db/migrations/0075_rejoin_approval.sql
  - id: openwiki-source-cd64377c42d050e1c4502f18
    resource: repo://design-tool/db/migrations/0076_rejoin_last_join_at.sql
  - id: openwiki-source-cf527c7010237dd08db9b8a9
    resource: repo://design-tool/db/migrations/0077_access_grant_accepted.sql
  - id: openwiki-source-6a4a58d7bbf4c8b384faa931
    resource: repo://design-tool/db/migrations/0078_item_set_answer_sources.sql
  - id: openwiki-source-ffb4c28381b6f7a067a2dbd7
    resource: repo://design-tool/db/migrations/0079_assessment_instructions.sql
  - id: openwiki-source-8f31aca9dd6f315657e14763
    resource: repo://design-tool/db/schema.ts
  - id: openwiki-source-c7e95a59c9d08a79ef4143c9
    resource: repo://design-tool/lib/accommodations/coTeacherRecords.ts
  - id: openwiki-source-cd6e83ac17f506480f3df658
    resource: repo://design-tool/lib/api/changeScore.ts
  - id: openwiki-source-a3748b7b9db0f06c6efae8dc
    resource: repo://design-tool/lib/api/grants.ts
  - id: openwiki-source-c3b2c2c1c20ed12eaa24fc2d
    resource: repo://design-tool/lib/api/passBackAttempt.ts
  - id: openwiki-source-6e6c1177a6d57b48fd6ba766
    resource: repo://design-tool/lib/retention/sweep.ts
  - id: openwiki-source-5edc16cd3884b6b0de5b9a3e
    resource: repo://design-tool/test/retention-sweep.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Database schema and migrations

Consult when adding a column/table, changing a status vocabulary, or reasoning about cascade/retention. The single schema file is `design-tool/db/schema.ts` (Drizzle, `postgres` driver; `getDb()` in `db/client.ts` caches one pool of 5 from `DATABASE_URL`). Closed vocabularies are exported as `as const` arrays (e.g. `ITEM_TYPES`, `ATTEMPT_EVENT_KINDS`) and mirrored in SQL `CHECK` constraints and route-level Zod enums — add to all three.

## Entity map

```mermaid
erDiagram
  assessments ||--o{ items : contains
  assessments ||--o{ item_sets : groups
  item_sets ||--o{ items : shares_stimulus
  assessments ||--o{ test_sessions : run_as
  assessments ||--o{ attempts : taken_as
  students ||--o{ attempts : owns
  test_sessions ||--o{ attempts : last_joined
  students ||--o{ student_accommodations : entitled
  assessments ||--o{ assessment_student_overrides : overrides
  attempts ||--o{ responses : answers
  items ||--o{ responses : answered
  responses ||--o{ scores : scored_by
  responses ||--o| response_feedback : commented
  attempts ||--o| attempt_feedback : overall
  attempts ||--o{ attempt_events : timeline
  attempts ||--o{ response_uploads : drawings
  attempts ||--o{ response_revisions : history
  attempts ||--o{ peek_requests : peeks
  assessments ||--o{ access_grants : granted
  assessments ||--o{ assessment_shares : offered
  assessments ||--o{ gradebook_pushes : pushed
  assessments ||--o{ competency_assignments : assigned
  item_sets ||--o{ competency_assignments : option_taken
  roster_students ||--o{ competency_assignments : assigned_to
  roster_sections ||--o{ roster_enrollments : enrols
  roster_students ||--o{ roster_enrollments : enrolled
  roster_sections ||--o{ roster_section_teachers : taught_by
```

Diagram: core relationships only. `students.roster_ps_id` is a plain text bridge to `roster_students.ps_id` (deliberately no FK); `competency_assignments.student_ps_id` *is* a real foreign key to `roster_students.ps_id`; `access_grants` is keyed on email, not an FK to a user table; `rubrics` is linked to items by provenance id only.

## Tables by domain

| Domain | Tables | Notes |
| --- | --- | --- |
| Authoring | `assessments` (including `calculator_mode` / `calculator_preset`, migration `0063_calculator_setting.sql`, see [test calculator](../graphing/calculator.md)), `items` (a graph item's `graph_board` / `graph_key` live in `config`, see [graph items](../graphing/graph-items.md)), `item_sets`, `assets`, `rubrics` | `items.config` is a jsonb bag (`ItemConfig` type) holding per-type extras **and the answer key** (pairs, sequence, regions, `cell_keys`, `blanks`, rubric, `scoring_method`); write-boundary validation is in `lib/api/items.ts`, not the column. `items.points` (migration `0073_item_points.sql`) is the teacher's point value, `NULL` meaning the natural maximum, CHECKed to `> 0` and `<= 100`. `assessments.status` is `draft`/`published` (publish locks edits — `requireDraft`). `archived_at` is soft-hide, not a status (see [assessment lifecycle](assessment-lifecycle.md#archive)). `assessments.allow_highlighting` (migration `0060_allow_highlighting.sql`) is the passage-highlighting flag described in [passage highlighting](passage-highlighting.md). `assessments.instructions` (migration `0079_assessment_instructions.sql`, default `''`) is the student-facing "Before you begin" text, locked once published like other student-facing content. `items.standards` is a jsonb tag array (default `[]`) described in [standards alignment](standards-alignment.md). `item_sets.answer_sources` (migration `0078_item_set_answer_sources.sql`) is an ordered jsonb list of `{item_id, label}` entries (at most 4) that shows other questions' saved answers as extra source tabs; it has no foreign key, so a deleted or retyped question is dropped when the bundles are built. See [authoring](authoring.md). |
| Accommodations overlay | `students`, `student_accommodations`, `assessment_student_overrides` | `students` is a **per-teacher** overlay (`owner_sub`), not the roster; unique on (`owner_sub`, `ssid`), (`owner_sub`, `roster_ps_id`) and practice (`owner_sub`, `practice_for_sub`). See [accommodations and roster](accommodations-and-roster.md). |
| Sittings and attempts | `test_sessions`, `attempts`, `attempt_events`, `peek_requests`, `attempt_deletions` | `test_sessions` kinds `class`/`practice` (CHECK ties `practice_for_sub` to kind); status `open`/`closed`; partial unique index on `code` where open. `attempts` status `in_progress`/`submitted`, unique (assessment, student), `test_session_id` SET NULL, per-attempt `deadline_override_at`, `time_limit_removed`, `pass_back_count`, `practice`, and `corrections` (the current pass back's corrections-mode choice, migration `0069`, null when none was asked). Working-time clock (migration `0074`): `attempts.working_seconds`, `last_tick_at` and `extension_seconds`, with `assessments.time_limit_mode` `working` (default) or `wall`. Rejoin approval (migrations `0075`/`0076`): `attempts.last_join_session_id`, `last_join_at`, `rejoin_approved_until` and `rejoin_requested_at`. See [sittings and attempts](sittings-and-attempts.md#attempt-lifecycle). |
| Responses and scoring | `responses`, `response_revisions`, `response_uploads`, `scores`, `scoring_runs` | `responses.response` jsonb is the `ItemResponse` union; unique (attempt, item). `responses` also carries `safeguarding_screened_at` and an `ai_scoring_claimed_at` claim used to stop two concurrent AI scoring calls. `scores` statuses `proposed`/`final`/`research`/`superseded`, methods `auto`/`ai`/`human`, CHECK `0 <= points <= max_points`. `response_revisions` holds kept earlier text answers ([answer history](answer-history.md)). See [scoring and results](scoring-and-results.md). |
| Roster mirror | `roster_students`, `roster_sections`, `roster_section_teachers`, `roster_enrollments`, `roster_sync_runs` | Written only by `lib/roster/importSnapshot.ts`; every row has `is_active`, `last_seen_snapshot_id`. Date columns decide "current", the importer does not. PowerSchool ids added by migration `0042_roster_dcids.sql`: `roster_students.dcid`, `roster_sections.dcid` and `year_id`, `roster_section_teachers.users_dcid`; the gradebook push reads them (see [integrations](integrations.md#gradebook-push-powerschool)). |
| Access | `access_grants`, `assessment_shares`, `impersonation_sessions` | `access_grants.accepted_at` (migration `0077_access_grant_accepted.sql`) separates a pending grant from an accepted one: a pending `assessment` grant still opens the assessment at its level, but its holder is not a co-teacher and their class records stay out of the granter's view until they accept. See [auth and access](auth-and-access.md). |
| Competency cases | `competency_assignments` | The case record for a district competency assessment: which student takes which option (an item set) and the proctor who runs their sittings. See [competency assessments](competency-assessments.md#lifecycle-of-one-case). Detailed under [competency assignments](#competency-assignments) below. |
| Teacher feedback and preferences | `response_feedback`, `attempt_feedback`, `feedback_release_prefs`, `item_snapshots`, `staff_preferences` | Teacher-written comments live apart from scores so an edit or score change does not rewrite them; see [feedback release](feedback-release.md). `item_snapshots` is the authoring version history; `staff_preferences` holds per-staff flags such as the new authoring experience. |
| Safeguarding and ops | `guardrail_events`, `safeguarding_alerts`, `server_error_events`, `client_error_events`, `feedback` | `guardrail_events`, `server_error_events` and `client_error_events` are swept after 90 days by `sweepEventTables` (`lib/retention/sweep.ts`, run inside the nightly roster-sync Lambda); `feedback` is never swept. `safeguarding_alerts` are welfare records kept indefinitely and are outside the sweep; their references to responses, attempts, assessments and students are `ON DELETE SET NULL`. See [AI and safeguarding](ai-and-safeguarding.md), [operations](../operations/deployment-and-observability.md). |
| Integrations | `gradebook_pushes` (including `basis` `latest`/`attempt_one`, migration `0068`), `gradebook_push_scores`, `gradebook_section_prefs`, `class_insight_reports`/`threads`/`turns`, `google_doc_folders`, `google_doc_releases` | See [integrations](integrations.md#gradebook-push-powerschool). |

### Competency assignments

`competency_assignments` (migration `0072`) replaces the spreadsheet row of a district competency assessment. Its status moves through `assigned`, `in_progress`, `handed_in`, `scored`, `released` and `withdrawn`, and `result` is `pass`, `needs_revision` or `no_score` once scored. A switch of option is a withdrawal plus a new row, so a withdrawn row survives as the record of the old option. A partial unique index allows one non-withdrawn row per (assessment, student).

`item_set_id` is a foreign key with no `ON DELETE` action. The item-set DELETE route checks for assignments first and answers 409 `option_assigned` while a live one exists, or 409 `option_in_record` when only withdrawn rows point at the option. Deleting the whole assessment still works, because the assessment cascade removes its assignments in the same statement.

## Invariants worth knowing before writing queries

- **Practice isolation**: `attempts.practice = true` and `students.practice_for_sub` rows must be filtered out of every class reader (results, CSV, print, work packet, review queue, analytics, hand-in-all, corpus, attendance). Tests: `practice-invisibility.test.ts`, `practice-sweep-asset-delete.test.ts`.
- **Event kinds**: `ATTEMPT_EVENT_KINDS` is a closed set shared with the events route's Zod enum and the Swift `AttemptEventKind`. `STAFF_ONLY_ATTEMPT_EVENT_KINDS` (`teacher_hand_in`, `deadline_extended`, `passed_back`, `gradebook_sent`, `score_changed`, `feedback_shown`, `answer_restored`, `feedback_edited`, `clock_gap`, `rejoin_requested`, `rejoin_approved`) are server-written only; a client can only post `CLIENT_ATTEMPT_EVENT_KINDS`. `ALERT_EVENT_KINDS` drive the monitor's "needs attention".
- **Scores are an audit trail**: nothing updates a score row's points; replacement = flip `final`→`superseded` then insert a new row. Readers that mean "the score" filter `status = 'final'`. A partial unique index allows only one `final` score per response.
- **Cascades**: deleting an assessment cascades to items, sittings, attempts, responses, scores and competency assignments; deleting a sitting only nulls `attempts.test_session_id` so student work survives.
- **Retention**: `response_revisions` are kept for 30 days after hand-in (`sweepAnswerHistory`). Practice sittings and their practice attempts are deleted 7 days after they close or expire (`sweepPracticeSittings`). The 90-day sweep covers only the three event tables; `feedback` and `safeguarding_alerts` are never swept. Test: `retention-sweep.test.ts`.

## Migrations

- Edit `db/schema.ts`, then `cd design-tool && bun run db:generate` (drizzle-kit) to emit `db/migrations/00NN_*.sql` plus `db/migrations/meta/*` (generated; do not hand-edit). At this revision the newest migration is `0079_assessment_instructions.sql`.
- `0079_assessment_instructions.sql` adds `assessments.instructions` (text, default `''`, not null). `0078_item_set_answer_sources.sql` adds `item_sets.answer_sources` (jsonb, default `'[]'`, not null). `0077_access_grant_accepted.sql` adds `access_grants.accepted_at` with no backfill, so every existing grant starts pending ([auth and access](auth-and-access.md)). `0076_rejoin_last_join_at.sql` adds `attempts.last_join_at`. `0075_rejoin_approval.sql` adds the rejoin columns on `attempts` and widens the `attempt_events` kind CHECK with `rejoin_requested` and `rejoin_approved`. `0074_working_time_clock.sql` adds `assessments.time_limit_mode` and the working-clock columns on `attempts`, widens the kind CHECK with `clock_gap`, and backfills `working_seconds` and `extension_seconds` from existing attempts. `0073_item_points.sql` adds `items.points` with its range CHECK. `0072_competency_assignments.sql` creates `competency_assignments` ([competency assessments](competency-assessments.md#lifecycle-of-one-case)). `0071_access_grant_score_level.sql` widens the `access_grants` level CHECK to include `score`, and `0070_competency_pass_rule.sql` adds `assessments.competency_pass_min_points`. `0069_attempt_corrections.sql` adds `attempts.corrections` (the pass back's corrections-mode record; see [sittings and attempts](sittings-and-attempts.md#attempt-lifecycle)). `0068_gradebook_push_basis.sql` adds `gradebook_pushes.basis` with a CHECK limited to `latest` / `attempt_one` ([integrations](integrations.md#gradebook-push-powerschool)). `0067_feedback_release_prefs.sql` is an additive `CREATE TABLE` for `feedback_release_prefs` keyed on (`staff_sub`, `assessment_id`) ([feedback release](feedback-release.md#the-two-outputs)). `0066_teacher_feedback.sql` adds `response_feedback` and `attempt_feedback` (unique per response and per attempt) and the `feedback_edited` event kind ([feedback release](feedback-release.md#writing-teacher-feedback)). `0065_item_snapshots.sql` is an additive `CREATE TABLE` for `item_snapshots` with a cascade foreign key to `items` ([authoring editor](new-authoring-editor.md#saving-history-and-the-item-patch)). `0064_staff_preferences.sql` is an additive `CREATE TABLE` for `staff_preferences` ([authoring editor](new-authoring-editor.md)). `0063_calculator_setting.sql` adds `assessments.calculator_mode` and `calculator_preset` ([test calculator](../graphing/calculator.md)); `0062_owner_email_backfill.sql` is a data-only backfill of `assessments.owner_email` (see [auth and access](auth-and-access.md#co-teacher-gaps)); check `db/migrations/` for the current highest number before adding one.
- Apply with `bun run db:migrate` (`db/migrate.ts`) against `DATABASE_URL`. It takes a Postgres advisory lock (`secure-test:migrate`) so two ECS tasks booting together serialise. In Fargate the same file is bundled to `db/migrate.mjs` and run by `scripts/docker-entrypoint.mjs migrate` (container also migrates at boot) — see [operations](../operations/deployment-and-observability.md).
- Tests run against a database whose URL contains `secure_test_design_tool_test`; many suites throw if it does not and `truncate … cascade` tables in `afterEach`. Create and migrate both dev and test databases (see [testing](../testing/testing-and-validation.md)).

## Change recipe: add a column or table

1. Edit `db/schema.ts` (types, CHECKs, indexes) and any exported vocabulary array.
2. `bun run db:generate`; review the SQL for backfills/defaults (existing rows!).
3. Update the owning `lib/api/*` module and route Zod schema; if it crosses to students or teachers' bundles, update [wire formats](../architecture/wire-formats.md).
4. Add retention handling if it holds personal data (`lib/retention/sweep.ts`, `lib/api/deleteAttempt.ts`).
5. Validate: `bun run typecheck` and the one API test file for the owning route.
