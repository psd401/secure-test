---
type: Workflow
title: End-to-end sitting lifecycle across teacher, server and student client
description: Cross-system workflow tracing one sitting from assessment publish and sitting creation through code redeem, attempt start, bundle delivery, answer writes, hand-in, scoring, feedback release and gradebook push, with the ordering guarantees, the failure branches and the page that owns each step.
tags: [workflow, sittings, attempts, lifecycle, client, delivery, hand-in, gradebook]
openwiki:
  roles: [workflow, architecture]
  change_kinds: [cross-system, lifecycle]
  source_paths:
    - client/SecureTest/AppDelegate.swift
    - client/SecureTest/AssessmentViewController.swift
    - client/SecureTestCore/Sources/SecureTestCore/APIClient.swift
    - client/SecureTestCore/Sources/SecureTestCore/ResponseSpool.swift
    - design-tool/app/api/test-sessions/route.ts
    - design-tool/app/api/test-sessions/redeem/route.ts
    - design-tool/app/api/attempts/route.ts
    - design-tool/app/api/assessments/[id]/delivery/route.ts
    - design-tool/app/api/attempts/[attemptId]/responses/[itemId]/route.ts
    - design-tool/app/api/attempts/[attemptId]/submit/route.ts
    - design-tool/app/api/attempts/[attemptId]/hand-in/route.ts
    - design-tool/app/api/attempts/[attemptId]/peek/pending/route.ts
    - design-tool/app/api/test-sessions/[sessionId]/close/route.ts
    - design-tool/app/api/assessments/[id]/gradebook-send/route.ts
    - design-tool/lib/api/attemptDeadline.ts
    - design-tool/lib/api/buildDeliveryBundle.ts
    - design-tool/lib/api/handInAttempt.ts
    - design-tool/lib/api/passBackAttempt.ts
    - design-tool/lib/api/sittingOver.ts
    - design-tool/lib/api/workingClock.ts
    - design-tool/lib/api/studentAttempt.ts
    - design-tool/lib/feedback/attemptFeedback.ts
    - design-tool/lib/gradebook/mapping.ts
    - design-tool/lib/scoring/runAutoScoring.ts
    - packages/schema/src/delivery.ts
  symbols: [ResponseSpool, APIClient, AssessmentViewController, AppDelegate, deadlineFor, refuseIfPastDeadline, refuseIfSittingOver, sittingIsOver, tickForWrite, buildDeliveryBundle, DeliveryBundleSchema, handInAttempt, passBackAttempt, runAutoScoringPass, feedbackForAttempt, candidateScore, sendToPowerSchool]
  test_paths:
    - design-tool/test/test-sessions-api.test.ts
    - design-tool/test/delivery-api.test.ts
    - design-tool/test/attempt-ingest-api.test.ts
    - design-tool/test/sitting-closed.test.ts
    - design-tool/test/sitting-over.test.ts
    - design-tool/test/attempt-deadline.test.ts
    - design-tool/test/attempt-hand-in-api.test.ts
    - design-tool/test/session-hand-in-all-api.test.ts
    - design-tool/test/attempt-pass-back-api.test.ts
    - client/SecureTestCore/Tests/SecureTestCoreTests/ResponseSpoolTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/ResponseSpoolMidSendTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/AnswerWriteTimeoutTests.swift
    - client/SecureTestCore/Tests/SecureTestCoreTests/RejoinWaitTests.swift
  invariants:
    - Answers are written to the local spool before they are sent, and submit runs only after the spool has flushed completely.
    - The delivery bundle is parsed through a schema with no answer-key field, and it is refused before any secure session begins when the attempt is handed in, closed or out of time.
    - Deadlines and sitting closure are enforced by the server on every student write, with grace periods, whatever the client believes.
    - A scoring or feedback failure never fails the student's hand-in.
  validation_commands:
    - cd client/SecureTestCore && swift test --filter ResponseSpoolMidSendTests
    - cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/sitting-closed.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-88873ae0cbe00f92562f5ecc
    resource: repo://client/SecureTest/AppDelegate.swift
  - id: openwiki-source-c7316b98bce6a62cb555c9d3
    resource: repo://client/SecureTest/AssessmentViewController.swift
  - id: openwiki-source-0181cea933dda169b1bc9deb
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/APIClient.swift
  - id: openwiki-source-51a823b9ec6fc642580453f0
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/ResponseSpool.swift
  - id: openwiki-source-3158f27726ddb6ef794da512
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/delivery/route.ts
  - id: openwiki-source-7a4b5ce9859750bd8b404120
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/gradebook-send/route.ts
  - id: openwiki-source-6509cf425ae329770c78b468
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/hand-in/route.ts
  - id: openwiki-source-35b6b06abb78bde85e6a4e98
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/peek/pending/route.ts
  - id: openwiki-source-d130a102db0bb4494668e98d
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/responses/%5BitemId%5D/route.ts
  - id: openwiki-source-dafdf44a72a793960a76e1ef
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/submit/route.ts
  - id: openwiki-source-3826f1cbc4ea253f7fc1d9fe
    resource: repo://design-tool/app/api/attempts/route.ts
  - id: openwiki-source-c50d91fc8b6ad7faa4b99c80
    resource: repo://design-tool/app/api/test-sessions/%5BsessionId%5D/close/route.ts
  - id: openwiki-source-9e5bc86a4791a4055ad81a79
    resource: repo://design-tool/app/api/test-sessions/redeem/route.ts
  - id: openwiki-source-0200c893d7cee9c85690fa56
    resource: repo://design-tool/app/api/test-sessions/route.ts
  - id: openwiki-source-7a4b638dbf3049897629f68a
    resource: repo://design-tool/lib/api/attemptDeadline.ts
  - id: openwiki-source-a66e140714d7bb300233728b
    resource: repo://design-tool/lib/api/buildDeliveryBundle.ts
  - id: openwiki-source-966c55a94898c62e459e1a64
    resource: repo://design-tool/lib/api/handInAttempt.ts
  - id: openwiki-source-c3b2c2c1c20ed12eaa24fc2d
    resource: repo://design-tool/lib/api/passBackAttempt.ts
  - id: openwiki-source-e56e3e725d9de6124a7c42b1
    resource: repo://design-tool/lib/api/sittingOver.ts
  - id: openwiki-source-600623a27a3dd152c264bc88
    resource: repo://design-tool/lib/api/workingClock.ts
  - id: openwiki-source-f42ef9bfc462dcef32f31aa4
    resource: repo://design-tool/lib/feedback/attemptFeedback.ts
  - id: openwiki-source-c7506c4bc391f1b8e7db50d0
    resource: repo://design-tool/lib/gradebook/mapping.ts
  - id: openwiki-source-55a8cfe376f74aff68f48699
    resource: repo://design-tool/lib/scoring/runAutoScoring.ts
  - id: openwiki-source-2b7e0da1a6cf3001fe2535a2
    resource: repo://packages/schema/src/delivery.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# End-to-end sitting lifecycle

A **sitting** is one teacher-started run of one published assessment. This page follows one sitting through the three parts that carry it: the teacher's browser and the design tool API (with Postgres behind it), and the macOS student client. It gives the order in which the steps happen, the guarantees that hold across them, and what each failure branch does. The detail of each step lives on the page that owns it; the step table links to those pages instead of repeating them.

For the parts in isolation, read [sittings and attempts](../design-tool/sittings-and-attempts.md) for the server's student plane and [client overview](../client/overview.md) for the student app. The system-wide picture is in [architecture overview](../architecture/overview.md).

## Sequence

```mermaid
sequenceDiagram
    participant T as Teacher browser
    participant D as Design tool API
    participant DB as Postgres
    participant C as macOS client
    participant S as Student
    participant G as PowerSchool
    T->>D: Start sitting for a published assessment
    D->>DB: Insert sitting with 6-character code
    S->>C: Enter code or pick sitting
    C->>D: POST redeem code
    D->>DB: Check open sitting and roster scope
    D-->>C: Sitting id or session_unavailable
    C->>D: POST attempts with sitting id
    D->>DB: Create or resume the one attempt
    D-->>C: Attempt
    C->>D: GET delivery bundle
    D-->>C: Bundle with no answer keys
    C->>C: Begin lockdown then render page
    loop Each answer
        C->>C: Spool the row locally first
        C->>D: PUT response
        D->>DB: Upsert after the guards
        D-->>C: ok or 409 sitting_closed or time_expired
    end
    S->>C: Finish
    C->>D: Flush spool then POST submit
    D->>DB: Set submitted then auto-score
    D-->>C: Attempt and optional instant feedback
    C->>C: Clear spool then end lockdown
    T->>D: Score answers and release feedback
    T->>D: Send scores to gradebook
    D->>G: Write scores for fully scored attempts
```

Caption: one normal sitting from the teacher starting it to the gradebook push. The refusal branches are in the failure table below.

### Guard order on student writes

Every student-plane write (answer PUT, answer DELETE, drawing upload and the student's own submit) asks the same questions, in this order, before anything is stored. The answer routes are shown below; submit differs in the two noted places.

```mermaid
flowchart TD
    A["Answer PUT or DELETE from the student"] --> B{"Caller owns the attempt"}
    B -- no --> B1["404 not_found"]
    B -- yes --> C{"Attempt is in progress"}
    C -- no --> C1["409 attempt_submitted"]
    C -- yes --> D{"Sitting open within 10 s grace"}
    D -- no --> D1["409 sitting_closed"]
    D -- yes --> E{"Rejoin waiting for teacher"}
    E -- yes --> E1["409 rejoin_needs_approval"]
    E -- no --> F{"Past deadline plus 30 s grace"}
    F -- yes --> F1["409 time_expired"]
    F -- no --> G{"Item locked by corrections"}
    G -- yes --> G1["Refused by refuseIfLocked"]
    G -- no --> H["Check item and type then store answer"]
```

Caption: the write guards in the order the answer routes apply them. The student's own submit has no 10 s grace on the sitting check and no lock check; it returns the already-submitted attempt, rather than an error, when the attempt is already `submitted`.

## Steps and owning pages

| # | Step | What happens | Owning page |
|---|---|---|---|
| 1 | Publish and start | Only a published, non-archived assessment can be sat. The teacher picks a scope and the server issues a 6-character code. | [Assessment lifecycle](../design-tool/assessment-lifecycle.md), [sittings and attempts](../design-tool/sittings-and-attempts.md#starting-a-sitting-scope-and-roster-pickers) |
| 2 | Redeem code | The code must match an open, unexpired sitting. The student must be on the roster and inside the sitting's scope. Any roster miss looks the same as an unknown code. | [Sittings and attempts](../design-tool/sittings-and-attempts.md#join-and-answer-flow), [auth and access](../design-tool/auth-and-access.md) |
| 3 | Start or resume attempt | There is one attempt per assessment and student. Joining a second sitting rebinds the same attempt to it. | [Sittings and attempts](../design-tool/sittings-and-attempts.md#join-and-answer-flow) |
| 4 | Fetch bundle and begin lockdown | The bundle is checked before any secure session begins. Lockdown begins only once the bundle has been accepted and any renderer verified. | [Client overview](../client/overview.md), [lockdown and security](../client/lockdown-and-security.md), [signed renderer](../client/signed-renderer.md) |
| 5 | Answer writes | Each answer is spooled on the Mac, then sent. The server applies its guards in a fixed order before storing. | [Client overview](../client/overview.md#durability-the-spool), [sittings and attempts](../design-tool/sittings-and-attempts.md#join-and-answer-flow) |
| 6 | Close or expiry | A closed or expired sitting stops writes. The attempt stays in progress and can resume through a later sitting. | [Sittings and attempts](../design-tool/sittings-and-attempts.md#ending-a-sitting-and-continuing-it) |
| 7 | Student hand-in | The client flushes its spool, then submits. The server records the hand-in, screens it and auto-scores it. | [Sittings and attempts](../design-tool/sittings-and-attempts.md#join-and-answer-flow), [scoring and results](../design-tool/scoring-and-results.md), [AI and safeguarding](../design-tool/ai-and-safeguarding.md) |
| 8 | Teacher hand-in | A teacher can finish an attempt the student never submitted, for one student or for the whole sitting. | [Sittings and attempts](../design-tool/sittings-and-attempts.md#attempt-lifecycle) |
| 9 | Scoring | Auto scoring runs at hand-in. Teachers can run AI scoring or score by hand. | [Scoring and results](../design-tool/scoring-and-results.md) |
| 10 | Instant feedback | Built only on the student's own hand-in, and only when the assessment's feedback setting is not off. | [Instant feedback, client](../client/instant-feedback.md), [feedback release](../design-tool/feedback-release.md) |
| 11 | Pass back | Reopens a handed-in attempt, sets its earlier final scores aside, and can give a new deadline or extra time. | [Sittings and attempts](../design-tool/sittings-and-attempts.md#attempt-lifecycle) |
| 12 | Feedback release | Decides which scores and teacher comments reach the student. | [Feedback release](../design-tool/feedback-release.md) |
| 13 | Gradebook push | Sends submitted, fully scored attempts for one section to PowerSchool. | [Integrations](../design-tool/integrations.md#gradebook-push-powerschool) |

## Ordering guarantees

The order is enforced by the server and the client together. Neither side relies on the other to keep it.

- **Publish before sitting, sitting before attempt, attempt before bundle.** Sitting creation refuses a draft with `not_published` and an archived assessment with `archived` (both 409), so items cannot change under a student mid-test ([test-sessions route](../design-tool/sittings-and-attempts.md#starting-a-sitting-scope-and-roster-pickers)). Redeem admits a student only to an open, unexpired sitting, and the attempt-start route repeats the scope check against that sitting, so naming a sitting directly does not bypass the roster rule. The bundle and write routes then require the caller's own existing attempt. The owning step is [sittings and attempts](../design-tool/sittings-and-attempts.md#join-and-answer-flow).
- **Bundle before lockdown.** The client's bundle callback runs only after the bundle has decoded and the time and hand-in pre-checks have passed. Lockdown is begun from that callback, so no secure session starts for an attempt the server has already refused ([AssessmentViewController](../client/overview.md#the-page), [lockdown and security](../client/lockdown-and-security.md)).
- **Answers spooled before they are sent.** The client writes each answer to its local SQLite spool first, and sends it from there. A row is removed only after the server accepts it, and only if it still holds the payload that was sent ([client durability](../client/overview.md#durability-the-spool)). Deferred rows from an earlier sitting are flushed before the next bundle is fetched, so the prefill does not overwrite a newer local answer with an older server copy.
- **Bundle carries no answer keys.** The student bundle is parsed through `DeliveryBundleSchema`, which has no field able to hold an answer key, so the server refuses to emit one. The per-item mapping is in `buildDeliveryBundle` ([wire formats](../architecture/wire-formats.md), [sittings and attempts](../design-tool/sittings-and-attempts.md#join-and-answer-flow)).
- **Deadlines and closure are enforced on the server.** The client's countdown is advisory. Every student write is checked against the attempt's own deadline and the sitting's state, with grace periods for the autosave already in flight ([clocks](../design-tool/sittings-and-attempts.md#clocks)). On a working-time test, each write first counts the time since the last tick, so a client that never polls still uses up its time (`tickForWrite`, `lib/api/workingClock.ts`).
- **Submit flushes first and clears last.** The client waits for uploads, flushes the spool completely, and only then submits. It clears the local queue after the server confirms the hand-in, because until then the spool is the only durable copy of the student's work ([client hand-in](../client/overview.md#durability-the-spool)).
- **Hand-in ends the session only after confirmation.** The secure session ends in response to the server's confirmed hand-in, not to the button press. Instant feedback is held until the session has ended.
- **Post-hand-in work never fails the hand-in.** Auto scoring, safeguarding screening and instant feedback are all run after the state change, and their failures are logged, not returned ([sittings and attempts](../design-tool/sittings-and-attempts.md#join-and-answer-flow)).

## Failure branches

Each branch names the server answer, what the client does, and what is left behind. The attempt is never deleted by any of these branches.

| Branch | Where it is decided | Client behaviour | Attempt and data afterwards |
|---|---|---|---|
| Sitting closed or expired during writes | Write routes refuse with 409 `sitting_closed` after a 10 s grace; submit refuses with no grace ([sittings over](../design-tool/sittings-and-attempts.md#clocks)) | The spool holds the refused row (`deferred_at`) rather than dropping it. The session ends with "Your teacher ended the test session" and the student goes home. | Stays `in_progress`. The held answers are sent when the same attempt is resumed through a later open sitting. |
| Sitting closed before the bundle | Bundle route refuses with 409 `sitting_closed` before building anything | No secure session begins. The student is sent home. | Unchanged. |
| Handed in before the bundle | Bundle route refuses with 409 `attempt_submitted` ([SEC-01](../design-tool/sittings-and-attempts.md#join-and-answer-flow)) | No secure session begins. The host sends the student home. | Already `submitted`. |
| Handed in during the session | Write routes answer 409 `attempt_submitted` | The client marks the attempt handed in and stops sending writes, so these refusals are not reported as lost answers. | Already `submitted`. |
| Time ran out before start | Bundle route refuses an in-progress attempt past its deadline and the 30 s grace, for every caller; the old exemption for clients without the version header is gone. The client also checks the bundle's own deadline. | No secure session begins. The student is told the time for the test has run out. | Stays `in_progress` until a teacher hand-in. |
| Rejoin waiting for the teacher | While a rejoin request is pending, the join is refused by the rejoin approval check and every answer write is refused with 409 `rejoin_needs_approval` | No secure session begins. The client waits for "Let back in" and gives up with a notice if none comes. | Stays `in_progress`; the working-time clock does not count the wait. |
| Time ran out during the session | Write routes refuse with 409 `time_expired` after the 30 s grace ([deadlines](../design-tool/sittings-and-attempts.md#clocks)) | The session ends with "Time is up." Refusals after that are logged, not reported as client errors. | Stays `in_progress`. The student's own submit is refused after the deadline; the teacher's hand-in stays open. |
| Renderer refused | The bundle names a signed renderer only when delivery is on and the renderer verifies. The client refuses to start when the renderer cannot be fetched or verified, or when a Release bundle names none. | No lockdown begins. The student returns to the entry screen with an alert. | Unchanged. |
| Network failure or timeout on an answer | The answer write has a 20 s timeout. The spool stops the flush at the first network, timeout, 408, 429 or 5xx failure. | The row stays queued and is retried on the next flush. | Unchanged on the server. |
| Network failure or timeout on hand-in | The client submit fails. Submit is refused locally while uploads are in flight after a 20 s wait, or while any answer is still unsent. | The student stays in the session and the submit is retried. The spool is not cleared. | Still `in_progress`. |
| Permanent refusal of an answer | Other 4xx responses are permanent | The row is dropped and reported as a client error, unless the refusal follows the time limit or the hand-in. | Stays as the server has it. |
| Scoring or feedback failure at hand-in | Auto scoring and instant feedback run after the state change and log failures | The hand-in still succeeds. Feedback is simply absent. | `submitted`; scoring can be re-run by a teacher. |

## After hand-in

- **Student hand-in.** The server sets the attempt to `submitted`, schedules safeguarding screening, runs auto scoring and, for a first hand-in only, builds instant feedback from the finals ([sittings and attempts](../design-tool/sittings-and-attempts.md#join-and-answer-flow), [scoring and results](../design-tool/scoring-and-results.md), [instant feedback, client](../client/instant-feedback.md)). A repeated submit returns the attempt as it stands, marked already submitted, and sends the first instant feedback again when that feedback was shown.
- **Teacher hand-in.** The teacher's routes finish an attempt the student has left in progress. They refuse with `session_open` while the sitting is open and the attempt is still inside its deadline, so a half-written answer is not frozen. They write a `teacher_hand_in` event, schedule screening and run auto scoring. They never build instant feedback ([sittings and attempts](../design-tool/sittings-and-attempts.md#attempt-lifecycle)).
- **Scoring.** Only finals count toward a score. The auto scoring pass is idempotent, and it skips any response that already has a final score ([scoring and results](../design-tool/scoring-and-results.md)).
- **Pass back.** One transaction sets the attempt back to `in_progress`, clears its submitted fields, marks its final scores `superseded`, records a `passed_back` event, and applies any new deadline or extension. The next join then needs no rejoin approval ([sittings and attempts](../design-tool/sittings-and-attempts.md#attempt-lifecycle)). Pass back is the reason an attempt can go through the whole lifecycle more than once.
- **Gradebook push.** The send is authorised for one section and one destination. Only submitted attempts become candidates, and an attempt that is not fully scored is held back rather than sent with a partial total. A re-send updates changed scores and skips unchanged ones ([integrations](../design-tool/integrations.md#gradebook-push-powerschool)).

## Tests that cover the seams

These are the focused tests that exercise the cross-system ordering and the failure branches. The design-tool tests need the `_test` database ([testing](../testing/testing-and-validation.md)).

- Redeem, start and the scope rules: `design-tool/test/test-sessions-api.test.ts`.
- Bundle contents, the no-answer-key check and the refusals before start: `design-tool/test/delivery-api.test.ts`.
- Write guards and the order of checks: `design-tool/test/attempt-ingest-api.test.ts`.
- Closed sittings, grace periods and the lazy expiry read: `design-tool/test/sitting-closed.test.ts` and `design-tool/test/sitting-over.test.ts`.
- Deadlines and the time-expired refusal: `design-tool/test/attempt-deadline.test.ts`.
- Teacher hand-in, hand-in all and pass back: `design-tool/test/attempt-hand-in-api.test.ts`, `design-tool/test/session-hand-in-all-api.test.ts` and `design-tool/test/attempt-pass-back-api.test.ts`.
- Client spool ordering, the 409 hold rule and the mid-send rule: `client/SecureTestCore/Tests/SecureTestCoreTests/ResponseSpoolTests.swift` and `ResponseSpoolMidSendTests.swift`.
- Client answer-write timeout and the rejoin wait before the bundle: `AnswerWriteTimeoutTests.swift` and `RejoinWaitTests.swift` in the same directory.

Run the Swift tests with `cd client/SecureTestCore && swift test --filter <TestClass>`. The app shell itself cannot be driven headlessly, so the lockdown hand-checks listed in [lockdown and security](../client/lockdown-and-security.md) remain manual.
