---
type: Subsystem Reference
title: Sittings, attempts and the student plane
description: Teacher-created sittings with 6-character codes, student join and redeem, one attempt per student per assessment, delivery bundle fetch, answer writes, wall-clock and working-time deadlines, rejoin approval, Close session, peek, the attempt_events history with its teacher timeline and read-only diagnostic, hand-in and pass back.
tags: [sittings, attempts, student-plane, delivery, clocks, working-time, attempt-events, timeline]
openwiki:
  roles: [domain, workflow]
  change_kinds: [lifecycle, public-api]
  source_paths:
    - design-tool/lib/api/testSessions.ts
    - design-tool/app/api/test-sessions/redeem/route.ts
    - design-tool/app/api/attempts/route.ts
    - design-tool/lib/api/studentAttempt.ts
    - design-tool/lib/api/buildDeliveryBundle.ts
    - design-tool/lib/api/savedResponses.ts
    - design-tool/lib/api/attemptDeadline.ts
    - design-tool/lib/api/sittingOver.ts
    - design-tool/lib/api/extendAttempt.ts
    - design-tool/app/dashboard/[id]/attendanceView.ts
    - design-tool/lib/api/sittingAttendance.ts
    - design-tool/lib/api/workingClock.ts
    - design-tool/lib/api/rejoinApproval.ts
    - design-tool/lib/api/extendAttempt.ts
    - design-tool/lib/api/handInAttempt.ts
    - design-tool/lib/api/sittingOver.ts
    - design-tool/lib/api/staffAttempt.ts
    - design-tool/app/api/attempts/[attemptId]/let-back-in/route.ts
    - design-tool/app/api/test-sessions/[sessionId]/extend/route.ts
    - design-tool/components/app/HandInAllControl.tsx
    - design-tool/components/app/ContinueInNewSessionControl.tsx
    - design-tool/app/api/test-sessions/route.ts
    - design-tool/app/api/roster/sections/route.ts
    - design-tool/app/api/roster/students/route.ts
    - design-tool/lib/roster/queries.ts
  symbols: [createSessionWithCode, normalizeCode, loadOwnAttempt, loadJoinableSitting, buildDeliveryBundle, collectSavedAnswers, deadlineFor, refuseIfPastDeadline, sittingIsOver, refuseIfSittingOver, opaqueId, extendAttempt, applySittingNoLimit, sectionsCurrentlyTaughtBy, studentsInTeachersSections, studentIsInTeachersSection]
  test_paths:
    - design-tool/test/test-sessions-api.test.ts
    - design-tool/test/roster-queries.test.ts
    - design-tool/test/attempt-ingest-api.test.ts
    - design-tool/test/delivery-api.test.ts
    - design-tool/test/attempt-deadline.test.ts
    - design-tool/test/sitting-closed.test.ts
    - design-tool/test/attempt-extend-api.test.ts
    - design-tool/test/session-extend-api.test.ts
    - design-tool/test/continue-session.test.ts
    - design-tool/test/working-time-clock.test.ts
    - design-tool/test/working-time-clock-teacher.test.ts
    - design-tool/test/working-time-lockdown.test.ts
    - design-tool/test/rejoin-approval.test.ts
    - client/SecureTestCore/Tests/SecureTestCoreTests/RendererPrefillTests.swift
  invariants:
    - A code alone never admits a student; roster scope is checked too, and misses collapse to session_unavailable.
    - There is one attempt per (assessment, student); rejoining through a new sitting rebinds the attempt.
    - Deadlines are per attempt, not per sitting.
    - A working-time test's clock counts only time spent in the test; rejoining the same sitting after leaving it waits for the teacher's "Let back in".
    - An ended sitting is never reopened; "Continue in a new session" creates a new sitting with a new code and the same scope.
  validation_commands:
    - cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/attempt-ingest-api.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-14T08:03:58.388Z
sources:
  - id: openwiki-source-3158f27726ddb6ef794da512
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/delivery/route.ts
  - id: openwiki-source-63c871b44bd1459932ce3845
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/events/route.ts
  - id: openwiki-source-7e5572eaaaa661e7a5ec19e8
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/extend/route.ts
  - id: openwiki-source-6509cf425ae329770c78b468
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/hand-in/route.ts
  - id: openwiki-source-9089fb2ce69d3db044bf0f77
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/let-back-in/route.ts
  - id: openwiki-source-35b6b06abb78bde85e6a4e98
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/peek/pending/route.ts
  - id: openwiki-source-d130a102db0bb4494668e98d
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/responses/%5BitemId%5D/route.ts
  - id: openwiki-source-f3471274147dde8cf96d8940
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/route.ts
  - id: openwiki-source-dafdf44a72a793960a76e1ef
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/submit/route.ts
  - id: openwiki-source-15554d1bc571893a5afba29c
    resource: repo://design-tool/app/api/response-revisions/%5BrevisionId%5D/restore/route.ts
  - id: openwiki-source-b91c2df9701d0752106e6afd
    resource: repo://design-tool/app/api/test-sessions/%5BsessionId%5D/extend/route.ts
  - id: openwiki-source-be7fb92fef7843a8b0c4e1da
    resource: repo://design-tool/app/api/test-sessions/%5BsessionId%5D/hand-in-all/route.ts
  - id: openwiki-source-9e5bc86a4791a4055ad81a79
    resource: repo://design-tool/app/api/test-sessions/redeem/route.ts
  - id: openwiki-source-36e7fd687a120138727ac782
    resource: repo://design-tool/app/dashboard/%5Bid%5D/results/%5BattemptId%5D/page.tsx
  - id: openwiki-source-5e20aeb277f72c2eff2e441b
    resource: repo://design-tool/db/migrations/0074_working_time_clock.sql
  - id: openwiki-source-ffd3459ef762591897145af5
    resource: repo://design-tool/db/migrations/0075_rejoin_approval.sql
  - id: openwiki-source-8f31aca9dd6f315657e14763
    resource: repo://design-tool/db/schema.ts
  - id: openwiki-source-7a4b638dbf3049897629f68a
    resource: repo://design-tool/lib/api/attemptDeadline.ts
  - id: openwiki-source-22f07f75131e32baf7918740
    resource: repo://design-tool/lib/api/deleteAttempt.ts
  - id: openwiki-source-5ecddd902fe18b7b96942f8d
    resource: repo://design-tool/lib/api/extendAttempt.ts
  - id: openwiki-source-966c55a94898c62e459e1a64
    resource: repo://design-tool/lib/api/handInAttempt.ts
  - id: openwiki-source-4829283d4be7305572cba89c
    resource: repo://design-tool/lib/api/rejoinApproval.ts
  - id: openwiki-source-a7c58728b70c92f9a7b8b5d1
    resource: repo://design-tool/lib/api/resolveStudent.ts
  - id: openwiki-source-86c7983e9bc5e2502646860c
    resource: repo://design-tool/lib/api/sittingAttendance.ts
  - id: openwiki-source-e56e3e725d9de6124a7c42b1
    resource: repo://design-tool/lib/api/sittingOver.ts
  - id: openwiki-source-69901822487e5ecf5a191665
    resource: repo://design-tool/lib/api/staffAttempt.ts
  - id: openwiki-source-600623a27a3dd152c264bc88
    resource: repo://design-tool/lib/api/workingClock.ts
  - id: openwiki-source-4eb30e9b8c88295d6a27f513
    resource: repo://design-tool/lib/observability/attemptEvents.ts
  - id: openwiki-source-a05f56822659db2eba66fc2d
    resource: repo://design-tool/lib/reporting/timeline.ts
  - id: openwiki-source-66b6b5ce6b0a75ad04d4e391
    resource: repo://design-tool/scripts/attempt-events.ts
  - id: openwiki-source-c34234d845ce668053ed96b6
    resource: repo://design-tool/test/attempt-events.test.ts
  - id: openwiki-source-08b98aea04a03412963e6400
    resource: repo://docs/working-time-clock-design.md
generated: { by: "openwiki/0.9.0", at: "2026-12-14T08:03:58.388Z" }
---

# Sittings, attempts and the student plane

The student plane is the set of routes a signed-in student (or a staff member practising) uses once a teacher has started a test. It is gated by `requireStudentOrPractice()` and by roster scope, as described in [auth and access](auth-and-access.md); the client side of every call is in [client overview](../client/overview.md).

## Vocabulary

- **Sitting** (`test_sessions`): one teacher-started run of one assessment. It owns a 6-character join code, a scope (all the owner's current sections, one `section_ps_id`, or an explicit `student_ps_ids` list) and an `expires_at`. Status is `open` or `closed`. `kind` is `class` or `practice`.
- **Attempt** (`attempts`): one student's work on one assessment. There is a unique constraint on `(assessment_id, student_id)`, so joining a second sitting of the same assessment resumes the same attempt and rebinds `test_session_id` to the new sitting.
- **Practice sitting**: a staff member sitting their own test on their own Mac. The attempt has `practice = true`, the student row is a `practice_for_sub` overlay, and every class reader (results, CSV, print, review queue, analytics, hand-in-all, corpus) filters practice attempts out. The design note is `docs/practice-sitting-design.md`. `POST /api/test-sessions` answers `409 sitting_already_open` (with the existing `code` and `test_session_id`) when the caller already has an open practice sitting on the assessment, found by `findOpenPracticeSitting` in `lib/api/testSessions.ts`. The "Practice on my Mac" control treats that answer as success and reloads. No migration backs this check (G-4 in [co-teacher gaps](auth-and-access.md#co-teacher-gaps)).

## Starting a sitting: scope and roster pickers

The teacher starts a sitting with `POST /api/test-sessions` (`app/api/test-sessions/route.ts`). The route needs `run` access on the assessment, and refuses a draft (`not_published`, 409) or an archived assessment (`archived`, 409), because items must be frozen before students sit them.

Scope is chosen from two staff-only picker routes, both reading the signed-in teacher's current roster:

- `GET /api/roster/sections` (`app/api/roster/sections/route.ts`) lists the sections the teacher currently teaches, each with a live student count. It uses `sectionsCurrentlyTaughtBy` (`lib/roster/queries.ts`), which applies the current-assignment date window to `roster_section_teachers`.
- `GET /api/roster/students` (`app/api/roster/students/route.ts`) lists one row per student with the sections they share, from `studentsInTeachersSections`, optionally narrowed with `?section_ps_id=`.

The POST body then picks one of three scopes. Omitting `section_ps_id` and `student_ps_ids` means "all my sections". A named `section_ps_id` must be a section the owner currently teaches (`section_not_taught`, 400). A `student_ps_ids` list must be made only of students enrolled in a section the owner teaches (`students_not_taught`, 400). Sending both is `scope_conflict` (400). A practice sitting takes no scope at all. A scope narrows the roster and never widens it.

Before inserting, the route sweeps the owner's expired sittings to free join codes (`sweepExpired`). It refuses a second identical open sitting with `sitting_already_open` (409) and returns the existing code, so pressing Start twice does not open a duplicate. A substitute's sitting, covered by a teacher-scoped grant, is created under the granting teacher's identity, as the route comments explain.

Invariant: scope is checked when the sitting is created and again when a student redeems, because redemption re-reads current enrolment through `studentIsInTeachersSection` ([join and answer flow](#join-and-answer-flow)). A child who has left the section cannot join through an older code.

On a district competency assessment the scope rule has one exception: a proctor (a staff member named as `proctor_email` on a live assignment) has no section and no "all my sections", and may list only the students whose assignment names them (`proctoredStudentPsIds`, `app/api/test-sessions/route.ts`). The rules are in [competency assessments](competency-assessments.md#proctored-sittings). A district delivery also carries only the student's assigned option, so a sitting's bundle is not the whole assessment there.

Focused tests: `roster-queries.test.ts` (the picker queries and current-enrolment rules) and `test-sessions-api.test.ts` (codes, scope and the 409 guards). Both need the test database. Competency scope cases are in `competency-proctor.test.ts`.

## Join and answer flow

```mermaid
sequenceDiagram
    participant C as macOS client
    participant R as redeem route
    participant A as attempts route
    participant D as delivery route
    participant W as responses route
    participant S as submit route
    C->>R: POST code
    R-->>C: sitting id, assessment id (or session_unavailable)
    C->>A: POST test_session_id
    A-->>C: attempt (created or resumed, rebound)
    C->>D: GET bundle (x-securetest-version)
    D-->>C: DeliveryBundle with accommodations and saved answers
    loop each autosave
        C->>W: PUT response for item
        W-->>C: ok, or 409 sitting_closed / time_expired
    end
    C->>S: POST hand in
    S-->>C: attempt, optional instant feedback
```

Join, bundle fetch, answer writes and hand-in. The server runs auto-scoring and safeguarding screening inside the submit request.

1. **Redeem** (`app/api/test-sessions/redeem/route.ts`). The code is normalised (`normalizeCode`: trim, uppercase, drop spaces and dashes) and must be well formed against `CODE_ALPHABET`, which omits `0/O`, `1/I/L` and lowercase. The sitting must be `open` and `expires_at > now`. Then `resolveStudentForOwner` (`lib/api/resolveStudent.ts`) decides identity and scope. `not_on_roster` and `not_in_sitting` are both answered as `404 session_unavailable`, the same as an unknown code, so a student cannot probe which codes are live. `no_email` and `identity_conflict` are returned as-is because they are facts about the caller's own account. A failed student resolution is also written to the server log as `student_resolution_failed` (unknown or closed codes are not logged), and the operator lookup applies the same rules ([admission refusals and student lookup](../operations/deployment-and-observability.md#admission-refusals-and-student-lookup)).
2. **Start or resume** (`app/api/attempts/route.ts`). It repeats the scope check against the sitting, inserts or finds the attempt, rebinds it to the new sitting (`rebindIfMoved`) and applies the sitting-wide "No time limit" flag (`applySittingNoLimit`).
3. **Bundle** (`app/api/assessments/[id]/delivery/route.ts`, `lib/api/buildDeliveryBundle.ts`). Authorised by the existence of the caller's own attempt. The join is refused with `time_expired` once the attempt's time is up (judged without the stretch since the last tick), then passes the rejoin gate (`admitJoin`, [rejoin approval](#rejoin-approval)) and starts the working-time clock ([clocks](#working-time-clock)). Once that attempt is handed in, the route answers 409 `attempt_submitted`, and when its sitting is over, 409 `sitting_closed` (SEC-01, security audit 2026-10-24). The client never asks for a bundle in either state, so a leftover student credential cannot re-read the content. The per-item mapping is an exhaustive switch over `ITEM_TYPES` with an `assertNever` default in `lib/api/deliveryItem.ts` (`mapItemForDelivery`, also used by the [interactive preview](interactive-preview.md)), and the bundle is parsed through `DeliveryBundleSchema` as a last backstop ([wire formats](../architecture/wire-formats.md)). Match and order options get per-attempt ids from `opaqueId` (`lib/api/opaqueIds.ts`, HMAC keyed by `DESIGN_TOOL_DELIVERY_SECRET`), and the write routes translate them back before storing. `requiredClientUpgrade` (`lib/items/clientSupport.ts`) refuses a bundle the client's `X-SecureTest-Version` cannot render, before any lockdown begins. Effective accommodations are resolved here ([accommodations and roster](accommodations-and-roster.md)). The bundle also carries the attempt's saved answers and uploads ([resume prefill](#resume-prefill)), `time_limit_ends_at` plus `server_now`, `allow_clipboard` only when true, and `allow_highlighting` only when true and the client is 2.0.0 or later ([passage highlighting](passage-highlighting.md#delivery-gate)). When `RENDERER_DELIVERY=on` and a stored signed renderer verifies, the bundle also names it under `renderer` ([signed renderer delivery](../client/signed-renderer.md)).
4. **Write** (`app/api/attempts/[attemptId]/responses/[itemId]/route.ts`). `PUT` is an upsert on `(attempt_id, item_id)`. Order of checks: `loadOwnAttempt` (404 for another student's attempt, never 403), `attemptAcceptsWrites`, `refuseIfSittingOver`, `tickForWrite` (counts the time since the last tick, or refuses `rejoin_needs_approval` while a rejoin waits), `refuseIfPastDeadline` on the row `tickForWrite` returns for judging, `refuseIfLocked`, item lookup, then `response.type` must equal `item.type`. `DELETE` on the same path follows the same guard order. Text answers are copied into `response_revisions` first (`captureBeforeWrite`; the rule is in [answer history](answer-history.md#capture-rule)). Drawings reference an upload slot the server minted for that exact attempt and item (`response_uploads`, presigned S3 upload where available).
5. **Submit** (`app/api/attempts/[attemptId]/submit/route.ts`). Idempotent: a repeat returns the attempt with `already_submitted`. A first submit is refused with `sitting_closed` (no grace) when the sitting is over, and with `time_expired` when the time is up, after the same `tickForWrite` step the writes use. After the guards it sets `status = submitted`, schedules safeguarding screening, runs the auto-scoring pass and builds instant feedback; failures in those three never fail the hand-in ([scoring](scoring-and-results.md), [AI and safeguarding](ai-and-safeguarding.md)).

## Clocks

Two independent clocks refuse student writes, and each has a grace period for the autosave already in flight.

| Clock | Decider | Grace | Meaning |
|---|---|---|---|
| Time limit | `deadlineFor(attempt, assessment, now)` in `lib/api/attemptDeadline.ts` | `DEADLINE_GRACE_SECONDS` = 30 | Per attempt. Order of precedence: `time_limit_removed` (null); a positive limit on the working-time clock (`time_limit_mode = working`, the default), which uses the working-time rule and ignores `deadline_override_at`; then `deadline_override_at`; then `started_at + time_limit_seconds`. A non-positive limit means no limit. |
| Sitting over | `sittingIsOver` in `lib/api/sittingOver.ts` | `SITTING_CLOSE_GRACE_SECONDS` = 10 for writes, none for the peek poll and submit | The teacher pressed Close, or `expires_at` passed. Expiry is read lazily, with no timer. The design note is `docs/close-session-ends-attempts-design.md`. |

Times that teachers type or read are in the district's zone, not the device's. `DISPLAY_TIME_ZONE` (`America/Los_Angeles`, `design-tool/lib/timeZone.ts`) is the one constant. `zonedWallTimeToIso` turns a typed `datetime-local` value into an instant, and `todayInZone` and `addDays` give the day a picker starts from. Adjust time's "tonight" uses them, and the pass-back pickers read their value through the same `toIsoInstant` (`components/app/ExtendTimeControl.tsx`). The scorers' access-until date (`components/app/ScorersSection.tsx`), the switch-option "last day" prompt (`app/dashboard/[id]/assignments/AssignmentsPanel.tsx`) and the gradebook send dialog's default day (`lib/gradebook/sendDialog.ts`, see [integrations](integrations.md#gradebook-push-powerschool)) use them too. Shared display formatting (`lib/ui/format.ts`) and the attendance view (`app/dashboard/[id]/attendanceView.ts`) format in the same zone. A deadline a teacher types is therefore the same instant on any Mac. Impossible dates such as February 31 are refused, not rolled forward. Changing the constant changes every typed and displayed time together, so a deployment in another zone edits this one file. Focused test: `test/time-zone.test.ts`, which must pass under any `TZ`.

The design note for this behaviour is `docs/time-limit-and-unfinished-attempts-design.md`. Neither clock hands the attempt in. The client ends the secure session, the attempt stays `in_progress` and resumable through a later sitting, and finalising is the teacher's hand-in (`app/api/attempts/[attemptId]/hand-in`, `app/api/test-sessions/[sessionId]/hand-in-all`) or the student's Finish later. A student's own submit after the deadline is refused (409), so only the teacher's route stays open.

### Working-time clock

Each timed assessment chooses a clock with `assessments.time_limit_mode`: `working` (the default, time spent in the test across sessions) or `wall` (the original `started_at + limit` rule). The working-time rule applies only when `time_limit_seconds` is positive. The design note is `docs/working-time-clock-design.md`.

- **Deadline.** With `working_seconds` as time spent and `extension_seconds` as the teacher's added time, the deadline is `now + (limit + extension_seconds − spent)`, recomputed on each read. While the attempt is live it stays steady; between sessions the clock is paused, so the deadline moves later with `now`. A used-up attempt that is not live gets a fixed instant just past the grace, so it cannot be rejoined through the 30 s grace.
- **Tick.** `lib/api/workingClock.ts` ticks one of three ways, under a row lock on the attempt. A `join` (the delivery request) only moves `last_tick_at` to now, and never counts the gap since the last tick. A `poll` (the 5 s peek poll) adds the gap when it is at most `CLOCK_GAP_CAP_SECONDS` = 120 s; a longer gap is left for whatever comes next. A `write` (answer `PUT` and `DELETE`, the drawing upload-url and upload routes, and the student's submit) counts the whole gap since the last tick, and logs a `clock_gap` event with `counted: true` when the gap is over the cap. Only an in-progress attempt on a working-time limit is written.
- **Writes after a gap.** For `GAP_FLUSH_SECONDS` = 60 after a counted gap, the write is judged against the time left before the gap, so answers queued while the app was offline are not refused. The gap stays charged, so later writes are judged on the full total.
- **Extend and pass back.** On a working-time test, "+N minutes" (`add_minutes`, 1 to 600) adds to `extension_seconds` in one update, so two presses add twice. An end time is converted to extra seconds (`extensionForEndTime`). "+N minutes" is refused with `add_minutes_needs_working_time` on wall-clock and untimed tests. A pass back on a working-time test asks for no end time (`reopenNeedsEndTime` is false), so the clock resumes where it stopped.
- **Monitor.** `workingTimeLeft` gives minutes used and left for each in-progress row (`working_time` on the attendance row).

### Rejoin approval

On a working-time test the clock pauses while a student is out of the test, so coming back into the same sitting must not be the student's own call. `needsRejoinApproval` in `lib/api/rejoinApproval.ts` asks for approval only when all of these hold:

- the attempt is not practice and is on the working-time clock;
- it has joined before, and the join is to the sitting it last joined through, or to another sitting while the one it last joined through is still open (the first join to a new sitting after that one is over is free);
- the join is not a repeat fetch within `MID_SESSION_SECONDS` = 60 of the join that started the current run;
- no approval is still live.

`admitJoin` runs in the delivery route after every other refusal and before the working-time tick. A join that needs approval answers 409 `rejoin_needs_approval`, and the first refusal writes one `rejoin_requested` event. An admitted join clears the request, uses up any approval, and records the sitting and time joined.

The teacher's "Let back in" is `POST /api/attempts/[attemptId]/let-back-in` (`run` + `write`). It refuses with 409 `not_in_progress` or `not_working_time`. On success `approveRejoin` sets `rejoin_approved_until` to 10 minutes later (`REJOIN_APPROVAL_SECONDS` = 600) and clears `rejoin_requested_at`, which ends the wait. The approval is used up by the join it admits. While a rejoin is waiting, `tickForWrite` refuses the student's writes with 409 `rejoin_needs_approval`, so a device that kept the test open cannot keep spending time. The rejoin design note is `docs/working-time-clock-design.md` (D2, slice 3). The Monitor shows these rows as "Asks to continue" and offers Let back in.

## Ending a sitting and continuing it

A sitting ends when the teacher presses Close, which sets `status = closed`, or when `expires_at` passes. Nothing flips the status at expiry: redemption and the Monitor read the clock. Once ended, the code no longer admits anyone, so students still mid-test and students who were absent both need a new sitting.

```mermaid
stateDiagram-v2
    [*] --> open: Start session
    open --> closed: teacher Close
    open --> expired: expires_at passes, read lazily
    closed --> continued: Continue in a new session
    expired --> continued: Continue in a new session
    continued --> [*]: a new sitting with its own code
```

Caption: an ended sitting stays ended. Continuing creates a separate sitting; it does not reopen the old one.

**Continue in a new session** is offered by `ContinueInNewSessionControl` (`components/app/ContinueInNewSessionControl.tsx`) on the Monitor header and on the sitting's row in the Test sessions tab. `canContinueInNewSession` (`app/dashboard/[id]/attendanceView.ts`) offers it for a class sitting that is closed or past `expires_at`, and never for a practice sitting. The control posts `POST /api/test-sessions` with the body from `continueSessionBody`: the ended sitting's scope (one section, its student list, or all sections when neither is set) plus the length the teacher picks. The route re-checks that scope against the teacher's current roster and sweeps expired sittings before it allocates a code, so the new sitting is an ordinary sitting. The browser then opens the new Monitor on `?code=1`. If the same scope is already open, the 409 `sitting_already_open` answer sends the teacher to that sitting instead.

**Adjust time does not reopen anything.** On an ended sitting, every Adjust time dialog shows `ENDED_SITTING_NOTE` ("students need a new session to get back in"). A deadline set there still applies to the attempt once the student joins a new sitting. The Monitor shows `endedSessionBanner(...)` while any attempt is still `in_progress` on an ended class sitting. The banner says Adjust time alone does not let anyone back in, and it offers the new-session control. The design note is `docs/ended-session-rejoin-design.md`. The rejected option, pushing the old `expires_at` forward, would have reversed the rule that a closed sitting stays closed.

Invariants:

- The old code stays dead. The new sitting has its own code, and the scope is copied, not the code.
- Students who were mid-test resume in the new sitting through the same rebind rule as any rejoin: the one attempt for that assessment and student moves to the new sitting with its saved answers ([resume prefill](#resume-prefill)).
- Scope is still checked on join. A student who is in the copied scope is admitted; a student who has left it is refused as usual, and a student who already handed in sees the handed-in state.

Focused tests: `design-tool/test/continue-session.test.ts` covers the pure helpers (`canContinueInNewSession` cases for open-past-end, closed, live, practice and rows without `kind`; `continueSessionBody` for section, student list and all sections; `endedSessionBanner`; `continuedMonitorHref`). The route's general scope and 409 rules are covered by `test-sessions-api.test.ts`, which needs the test database. Validate the pure helpers with `cd design-tool && bun test test/continue-session.test.ts`, which needs no database.

## Attempt lifecycle

```mermaid
stateDiagram-v2
    [*] --> in_progress: start or resume
    in_progress --> submitted: student submit
    in_progress --> submitted: teacher hand in
    submitted --> in_progress: teacher pass back
    in_progress --> in_progress: extend, no limit, rebind
```

Attempt status. Extending, removing the limit and rebinding to a new sitting change deadline columns, not status. Pass back supersedes final scores in the same transaction ([scoring](scoring-and-results.md#score-status-lifecycle)).

Teacher actions on a live sitting live under `app/api/test-sessions/[sessionId]/*` (`close`, `extend`, `attendance`, `hand-in-all`) and `app/api/attempts/[attemptId]/*` (`extend`, `hand-in`, `pass-back`). Pass back everyone (U-25, `docs/bulk-pass-back-and-corrections-design.md`) is `POST app/api/assessments/[id]/pass-back` with either the `attempt_ids` the caller shows or a `section`: Results sends its section-filtered handed-in rows, Monitor and each Test sessions row send a sitting's (`passBackAllTargets` in `app/dashboard/[id]/attendanceView.ts`, via `components/app/PassBackAllControl.tsx`), and the Test sessions header's "Pass back a class…" (`components/app/PassBackSectionControl.tsx`) lists sections from `GET` on the same route and sends one. Sections resolve through `buildResults` (`lib/api/passBackSections.ts`), so they match the Results filter. The single-attempt Pass back button on the results attempt page (`app/dashboard/[id]/results/[attemptId]/page.tsx`) is rendered only when `levelSatisfies(access.level, "edit")` holds, matching the route, so a scorer (`score`) or substitute (`run`) never sees a button the route would refuse (U-25 hand-run, row 936). Every pass back (single or bulk) also takes `show_marks` and `lock_correct` (U-25 slice 3, corrections mode); `passBackAttempt` stores them in `attempts.corrections` (migration 0069) with the round's `passed_back_at` and `locks_delivered: false`, or null when neither is asked for, so a later plain pass back clears an earlier choice. The dialogs share `components/app/CorrectionsOptions.tsx`. Slice 3b: on delivery, `loadCorrections` (`lib/feedback/correctionMarks.ts`) turns the round that `passed_back_at` closes into a `corrections: { marks, locked }` bundle field — correct / partial / incorrect words per item and the full-credit item ids, never points or keys. It is added only when `correctionsDeliverable` (`lib/items/clientSupport.ts`) passes: a 2.0+ client and a served renderer at or above `MIN_RENDERER_VERSION_FOR_CORRECTIONS` (null until the renderer that draws it is signed, so nothing is delivered yet; it also needs `RENDERER_DELIVERY=on`). The first bundle with locks writes `locks_delivered` and `locked_item_ids`; the student response PUT/DELETE and upload routes then answer 409 `item_locked` for those items (`refuseIfLocked`, `lib/api/correctionLocks.ts`). Tests: `correction-marks.test.ts`, `delivery-api.test.ts` (corrections), `instant-feedback-api.test.ts` (D-26). The page half (slice 3c) is in the served renderer's source, `client/SecureTestCore/Sources/SecureTestCore/AssessmentPage.swift`: `correctionNote` puts the note above the stem and `lockAnswer` disables a locked answer's controls without hiding it from VoiceOver; `post`, `withdraw` and `postDrawing` send nothing for a locked item. Both live in `itemBlock`, which the paged strip also uses, so the paged layout shows them too; the "Review and hand in" page lists answers without marks or locks. Tests: `RendererCorrectionsTests.swift`. It requires `edit`, skips ids that are not submitted, practice or on another assessment, needs one `ends_at` when any selected attempt is timed and writes it only to the timed ones, and calls `passBackAttempt` once per attempt. Each authorizes through `authorizeSitting` or `authorizeAttempt` at `run` level. Deleting a class attempt additionally requires `own` (SEC-04, security audit 2026-10-24: an edit- or run-level grantee cannot erase handed-in work); a practice attempt stays at `run` and is deletable only by the staff member whose practice row it is (`practiceAttemptIsCallers` in `lib/api/staffAttempt.ts`). The delete writes an `attempt_deletions` audit row (`lib/api/deleteAttempt.ts`). Delete, hand-in and answer restore share one guard, `sittingIsOpen` in `lib/api/staffAttempt.ts`, which asks whether the student may be mid-answer in an open sitting and answers `session_open` (409) when so. Hand-in is exempt once the time limit has passed. The practice exemption applies to delete only (`DELETE` on the attempt route); hand-in and answer restore refuse a practice attempt in an open sitting too. The UI enables Hand in on the same rule the route applies (T-2): once the sitting is over, or, while it is open, once that attempt's own deadline has passed. The row's `deadline_passed` field carries that second condition to the Monitor, the Test sessions attendance and the results page. Hand in everyone now (`components/app/HandInAllControl.tsx`, which uses `canHandInAll` in `app/dashboard/[id]/attendanceView.ts`) follows the same split: on an open sitting with no attempt past its deadline the route answers 409 `session_open`, and the button stays disabled. Both extend routes call `extendAttempt` in `lib/api/extendAttempt.ts`, which takes exactly one target: a new end instant, "no limit", or "+N minutes" on a working-time test (`toExtendTarget` builds it from the request body, and a body with anything other than exactly one of `ends_at`, `no_limit` or `add_minutes` is `invalid_body`). The sitting-wide route (`app/api/test-sessions/[sessionId]/extend`) without `attempt_ids` also sets the sitting's `time_limit_removed` flag on "No time limit" and clears it on an end time; a student who later joins or resumes that sitting gets the same no-limit state through `applySittingNoLimit`. With `attempt_ids` it touches only those in-progress attempts on this sitting.

## Events and the monitor

- Clients post telemetry to `POST /api/attempts/[attemptId]/events`. The accepted kinds are the closed set `CLIENT_ATTEMPT_EVENT_KINDS` in `db/schema.ts`; the Swift mirror is `AttemptEventKind` in the client ([lockdown and security](../client/lockdown-and-security.md)). The route's size ceilings (4 KiB detail, 1,000 rows per attempt, and the 15-minute grace after hand-in or sitting end, SEC-09) are described in [request size ceilings](../architecture/input-limits.md). Kinds recording staff actions (`teacher_hand_in`, `deadline_extended`, `passed_back`, `gradebook_sent`, `score_changed`, `feedback_shown`, `answer_restored`, `feedback_edited`) and the clock kinds `clock_gap`, `rejoin_requested` and `rejoin_approved` are server-written only (`STAFF_ONLY_ATTEMPT_EVENT_KINDS` in `db/schema.ts`).
- `ALERT_EVENT_KINDS` (`quit`, `emergency_exit`, `focus_loss`, `lockdown_failed`, `lockdown_interrupted`, `client_error`) light "Needs attention"; `focus_regained` clears only `focus_loss`.
- Attendance (`lib/api/sittingAttendance.ts`) resolves the sitting's expected students from the roster live and joins them to attempts. A joined student who left the scope stays visible. `submitted_earlier` (finding H-1) is an attendance status, not an attempt state: the student has no attempt on this sitting but has already handed the assessment in through an earlier sitting. The join route would return that submitted attempt rather than a fresh one, so the [teacher dashboard](teacher-dashboard.md) Monitor and the Test sessions attendance list show "Handed in (earlier session)" and count it apart from this sitting's own hand-ins (`counts.submitted_earlier`, built by `attendanceView.ts`). Tests: `attendance-view.test.ts` (describe "submitted_earlier (H-1)") and `sittings-attendance-api.test.ts`. Each row also carries `deadline_at` and `deadline_passed` (the Hand in button's condition), `working_time` (minutes used and left), `rejoin` (`asked` or `approved`) and `time_limit_removed`.
- **Peek**: a teacher requests a screenshot (`POST attempts/[attemptId]/peek`, `peek_requests`); the client polls `GET .../peek/pending` every 5 seconds, shows the student a notice first, renders itself and uploads a JPEG to `POST .../peek/upload`. The teacher collects it from `GET .../peek/image`, which deletes the image on read (`app/api/attempts/[attemptId]/peek/*`). The same poll (`peek/pending/route.ts`) is the client's channel for sitting state: it returns `sitting: open | closed` (a closed sitting ends the secure session, see [lockdown](../client/lockdown-and-security.md#lifecycle-and-exit-guarantees)), and the attempt's deadline as `time_limit_ends_at` + `server_now` (EX-1), so an Extend time or pass back reaches a client that is already counting down. The same poll is the working-time clock's tick during a session (`tickWorkingClock` with `join: false`); a gap over the cap is not counted here. A removed time limit comes back as `time_limit_removed: true`. Windows in `lib/api/peek.ts`: 10 s rate limit per attempt, 30 s pending TTL, 60 s image TTL (delete-on-read, lazily swept), 2 MB base64 cap. The client renders its own view instead of capturing the window because system window capture returns a blank box inside an assessment session; the measured basis is in `docs/on-demand-peek-design.md`.

## Attempt event history and the teacher timeline

Every secure-session, focus, clock and staff-action fact about an attempt is kept as an append-only row in `attempt_events` (`db/schema.ts`). Each row has an `attempt_id` that cascades on delete, a `kind`, an `at` instant stamped by the server on insert, and an optional `detail` JSON bag. The application only inserts these rows; the client's clock is never trusted for ordering, which matters because a `focus_loss` is still an active alert until a later `focus_regained` clears it. When an attempt is deleted, its rows are first copied into `attempt_deletions` in the same transaction (`lib/api/deleteAttempt.ts`).

`ATTEMPT_EVENT_KINDS` in `db/schema.ts` is the closed list of kinds, and a database check constraint on `kind` must carry the same list (the migrations that extend it are the `attempt_events_kind_check` replacements, most recently `0074_working_time_clock.sql` and `0075_rejoin_approval.sql`). The kinds fall into four groups:

- **Secure session and focus:** `lockdown_begin`, `lockdown_end`, `lockdown_failed`, `lockdown_interrupted`, `focus_loss`, `focus_regained`, `quit`, `emergency_exit`, `sitting_closed`, `time_expired`, `speech_preflight`.
- **In-attempt error:** `client_error`.
- **Working-time clock:** `clock_gap`, `rejoin_requested`, `rejoin_approved`.
- **Staff and server actions:** `teacher_hand_in`, `deadline_extended`, `passed_back`, `gradebook_sent`, `score_changed`, `feedback_shown`, `answer_restored`, `feedback_edited`.

Clients may post only the subset `CLIENT_ATTEMPT_EVENT_KINDS`; the staff, clock and server-written kinds are refused at the events route. The route also normalises `detail` before it is stored. `client_error` keeps only a `kind` (up to 120 characters) and a truncated `message`. `speech_preflight` keeps only `outcome` and, when it is not `ready`, `step`, each from a closed list. Any other kind keeps its bag if it is at most 4 KiB and holds no NUL character. Otherwise the stored `detail` is replaced by `{ "dropped": "detail_too_large" }` or `{ "dropped": "detail_invalid" }`. The attempt ceilings and the post-hand-in grace are described under [events and the monitor](#events-and-the-monitor).

### How teachers read the history

- **Per-student results page.** `app/dashboard/[id]/results/[attemptId]/page.tsx` loads the attempt's rows in time order and renders them with `buildTimeline` under the heading "Test session history", beside the attempt's scores and safeguarding panel. An attempt with no events reads "Nothing to report". The Monitor is the live view: each attendance row carries the newest event as `last_event` and any active alert, next to the attempt's status and the sitting's open or closed state (`lib/api/sittingAttendance.ts`).
- **Alerts.** `ALERT_EVENT_KINDS` (`quit`, `emergency_exit`, `focus_loss`, `lockdown_failed`, `lockdown_interrupted`, `client_error`) raise "Needs attention". `focus_regained` clears only `focus_loss`.
- **Raw read.** `GET /api/attempts/[attemptId]/events` is staff-only and uses the same `view` authorisation as the results page. A teacher without access, or an unknown attempt, gets the same 404. The response is `private, no-store`.

The timeline is pure: `buildTimeline` in `lib/reporting/timeline.ts` takes rows and returns lines, with no database or request context, so the print view can reuse it. Its rules:

- Events are sorted by `at` first. A `focus_loss` pairs with the next unpaired `focus_regained` and becomes one line, "Left the test window … back … (gap)". A loss with no later return reads "did not return before handing in". A regain with no loss before it reads "Back in the test".
- `deadline_extended` and `passed_back` add "new deadline" and the instant the deadline falls on. The date is included when it is not the event's own day. `deadline_extended` with `no_limit` reads "Time limit removed by teacher". A missing or invalid deadline adds nothing.
- `clock_gap` reads "Offline N min — not counted as test time", or "counted as test time; add time if needed" when `counted` is `true`.
- Free text never reaches a line. A `client_error` shows only "The app hit a problem: <kind>", and `feedback_edited` shows its scope and action, never the feedback text. Unknown kinds fall back to the Monitor's label.

### Read-only attempt-events diagnostic

`scripts/attempt-events.ts` is a read-only operator diagnostic for questions such as whether a secure session really ran and how often a student left the test window. It takes `--attempt <uuid>[,<uuid>…]` and/or `--session <code>[,<code>…]`, with at least one required. Session codes are trimmed and upper-cased. A malformed id or code, or an unknown argument, exits with code 2. The logic is `loadAttemptEvents` in `lib/observability/attemptEvents.ts`. It runs in one `READ ONLY` transaction with `statement_timeout` set to 30 seconds, binds ids and codes as parameters, and reports any requested id or code that matched nothing as "not found".

For each attempt the output gives the id, session code, status, start and submit instants, a summary, and then the timeline lines with exact UTC instants. The summary says whether `lockdown_begin` occurred ("secure session began" or "NO lockdown_begin"), the number, total and longest focus gaps, and a count per kind.

Privacy rules are strict. The diagnostic prints no name, student number, SSID, answer or client-error message, and identifies attempts by id only. Detail is printed only for an allowlist of keys and shapes (`DETAIL_KEYS`):

- `lockdown_failed` prints `reason`, `os_version` and `model`; `lockdown_interrupted` prints `reason`. A reason is reduced to its system error domain and numeric code, and anything else prints as "(not printed)".
- `clock_gap` prints `seconds` and `counted`.
- `quit`, `emergency_exit` and `sitting_closed` print `via`, from a closed list.
- `client_error` prints its `kind` only when it is on the closed list of app error kinds.

Any other key, or a value that does not match its check, prints as "(not printed)". The test suite asserts that sentinel names, SSIDs and messages never appear in the output. For how the diagnostic is run as a one-off task and where its output goes, see [one-off operator tasks](../operations/one-off-operator-tasks.md).

Focused tests: `test/attempt-events.test.ts` covers the diagnostic's session-code handling, summary, detail allowlist, selection of attempts and the read-only transaction. It needs the `_test` database. `test/attempt-events-api.test.ts` covers the write rules, and `test/reporting-timeline.test.ts` covers the timeline's pairing and wording.

## Drawing uploads

The student's canvas, its idle auto-save and its flush points are described in [drawing canvas](../client/drawing-canvas.md). Drawing-upload items (photo or scan of paper work) take bytes through a three-step slot, so the answer can only point at a file the server registered for that exact attempt and item (the object store behind the slot is described in [storage and assets](storage-and-assets.md)):

1. `POST .../responses/[itemId]/upload-url` (`registerUpload` in `lib/api/responseUploads.ts`) checks the content type against `ALLOWED_UPLOAD_TYPES` (PNG, JPEG, HEIC, PDF) and the declared `content_length` against `UPLOAD_MAX_BYTES` (20 MB), then inserts a `response_uploads` row and returns its id plus a target. The target is a presigned S3 URL where the storage backend supports one; otherwise it is the app's own `PUT .../upload?upload_id=` route. The size cap is applied here, before a URL exists, because a presigned PUT cannot enforce a maximum afterwards.
2. The client sends the bytes. The fallback `PUT` route re-checks ownership of the slot, the size cap and the closed-sitting and deadline guards, because there is no signature to rely on.
3. `markUploadComplete` marks the row settled. The response write then references that upload, and a resumed bundle returns the stored image bytes as `saved_uploads`, which the wire schema caps at 2 MB per drawing ([wire formats](../architecture/wire-formats.md)).

Invariant: a slot is bound to one (attempt, item) and cannot be redeemed by another student. A refused completion after the grace period leaves the canvas unsaved, the same as a late text write. Focused test: `response-uploads-api.test.ts`; the delivery side is covered by `delivery-api.test.ts` ("a drawing answer carries its stored bytes").

## Resume prefill

A student who quits, or whose client restarts, rejoins the same attempt and must see the earlier answers in the fields, not blank boxes under a green "answered" mark. The delivery bundle carries that state, so the page is refilled from the first bundle fetch with no extra request. The design rationale is in `docs/resume-prefill-design.md` (slice P-1).

`collectSavedAnswers(db, attemptId, itemRows)` in `lib/api/savedResponses.ts` runs one `responses` query for the attempt and returns three things from that single pass:

- `answeredItemIds`: this assessment's items that have a row, in item order. An E12 outline written in place is keyed by another assessment's question and is excluded.
- `savedResponses`: each stored value parsed with `ItemResponseSchema`, then re-sealed with `sealResponseIds` (`lib/api/studentAttempt.ts`) so match and order answers name the per-attempt ids the page shows.
- `savedUploads`: the bytes of drawing answers, read by `readSavedUpload`.

```mermaid
flowchart TD
    Q["One query: responses rows for this attempt"] --> A{"Item has a row?"}
    A -- no --> N["Not answered: no mark, no value"]
    A -- yes --> M["Mark in answered_item_ids"]
    M --> P{"Value parses and re-seals?"}
    P -- no --> X["Mark kept, value omitted"]
    P -- yes --> V["Value in saved_responses"]
    V --> D{"drawing_upload?"}
    D -- yes --> U["readSavedUpload: complete slot, PNG or JPEG, at most SAVED_UPLOAD_MAX_BYTES"]
    D -- no --> E["Done"]
```

Caption: how the server collector derives the three resume keys from one query.

Invariants:

- **One query, one pass** (D-4): a mark can never arrive without its value, or a value without its mark.
- **Per field, not per bundle**: a stored row that no longer parses still counts as answered, but only its value is dropped, so one legacy row cannot stop the test from opening.
- **Inline bytes are capped**: only PNG and JPEG drawings with a complete upload slot are inlined, and only up to `SAVED_UPLOAD_MAX_BYTES` (2 MB, D-5). Other types and oversized objects are listed without bytes.
- **Read-only**: a still-pending upload slot is not settled from the GET; settling belongs to the write path that accepts the response.
- **Additive keys**: `answered_item_ids`, `saved_responses` and `saved_uploads` are emitted by `buildDeliveryBundle` only when non-empty, so a fresh attempt's bundle is unchanged.

The wire fields are defined in `DeliveryBundleSchema` (`packages/schema/src/delivery.ts`, see [wire formats](../architecture/wire-formats.md)). The macOS client reads `saved_responses` through its `DeliveryBundle` decoding, and the page script in `AssessmentPage.swift` uses it to fill fields under the answered marks ([client overview](../client/overview.md#the-page)). On a paged test, the same `answered_item_ids` seed the page strip and review list ([paged delivery](../client/paged-delivery.md#navigation-and-answered-marks)).

Focused tests: `delivery-api.test.ts`, describe "GET /api/assessments/:id/delivery — saved_responses / saved_uploads (P-1)" (includes "a drawing answer carries its stored bytes"); `packages/schema/test/delivery.test.ts`, describe "DeliveryBundleSchema answered_item_ids"; the Swift `RendererPrefillTests` injects `saved_responses` and `saved_uploads` into the fixture to exercise the page's restore path.

## Change navigation

- Start at the route for the verb you are changing, then `lib/api/studentAttempt.ts` (`loadOwnAttempt`, `loadItemForAttempt`, `loadJoinableSitting`) for shared student-side loading.
- Any new student write door must ask the clocks in this order: `refuseIfSittingOver`, then `tickForWrite` (working-time clock and rejoin wait), then `refuseIfPastDeadline` on the row `tickForWrite` returns as `judge`. The four existing doors are the response `PUT` and `DELETE`, the drawing upload-url and upload routes, and submit.
- A change to the `POST /api/test-sessions` body also changes `continueSessionBody` in `attendanceView.ts`, which builds the Continue in a new session request. Keep the two in step.
- New bundle fields must be additive and emitted only when meaningful, so older bundles stay byte-identical; add the field to `DeliveryBundleSchema` first.
- A new response type must parse under `ItemResponseSchema`, or its saved value is silently dropped on resume ([resume prefill](#resume-prefill)); if its ids are sealed per attempt, `sealResponseIds` must map them too.
- Focused tests: `test-sessions-api.test.ts` (codes, scope), `my-sittings-api.test.ts` (the "Your tests" list: admission, one row per assessment, `time_ran_out`), `resolve-student.test.ts`, `attempt-ingest-api.test.ts` (write guards, 42 KB), `delivery-api.test.ts` (no answer key anywhere in the body; sealing round trips), `attempt-deadline.test.ts`, `working-time-clock.test.ts`, `working-time-clock-teacher.test.ts`, `working-time-lockdown.test.ts`, `rejoin-approval.test.ts`, `sitting-closed.test.ts`, `sitting-over.test.ts`, `attempt-events-api.test.ts`, `peek-api.test.ts`, `attempt-pass-back-api.test.ts`, `assessment-pass-back-api.test.ts`, `attempt-extend-api.test.ts`, `session-extend-api.test.ts`, `session-hand-in-all-api.test.ts`, `attempt-hand-in-api.test.ts`, `practice-sitting.test.ts`, `practice-invisibility.test.ts`, `sittings-attendance-api.test.ts`, `attempt-delete-api.test.ts` (`DELETE /api/attempts/[attemptId]`).
- These are DB-backed and require the `_test` database; see [testing](../testing/testing-and-validation.md). For roster scope see [accommodations and roster](accommodations-and-roster.md); for the persisted columns see [data model](data-model.md).
ted columns see [data model](data-model.md).
