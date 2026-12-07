---
type: Integration Reference
title: Outbound integrations - gradebook push, Google Docs release, class insights, email and SNS
description: PowerSchool/PowerTeacher Pro gradebook push, Google Docs release of essays, short answers and whole tests through a Drive token cookie, evidence-pack class insights with checked AI claims, and the SNS and email notification providers, with their failure handling.
tags: [integrations, powerschool, gradebook, google-docs, insights, notifications]
openwiki:
  roles: [integration, workflow]
  change_kinds: [integration, persistence]
  source_paths:
    - design-tool/lib/gradebook/sendPowerSchool.ts
    - design-tool/lib/gradebook/authorizeSend.ts
    - design-tool/lib/gradebook/powerschool.ts
    - design-tool/lib/gradebook/mapping.ts
    - design-tool/lib/googleDocs/release.ts
    - design-tool/lib/googleDocs/driveAuth.ts
    - design-tool/lib/googleDocs/drive.ts
    - design-tool/lib/googleDocs/pictures.ts
    - design-tool/lib/insights/evidencePack.ts
    - design-tool/lib/insights/report.ts
    - design-tool/lib/notify/provider.ts
    - design-tool/lib/email/provider.ts
    - design-tool/app/api/assessments/[id]/gradebook-send/route.ts
    - design-tool/app/api/assessments/[id]/google-docs/route.ts
    - design-tool/app/api/google/drive/start/route.ts
    - design-tool/app/api/google/drive/callback/route.ts
  symbols: [sendToPowerSchool, authorizeSend, getPowerSchoolClient, listSectionAssignments, turnOnPublishScores, buildPublishScoresUpdateBody, gradebookSendConfigured, planSend, releaseToGoogleDocs, buildEvidencePack, fillReport, getNotifyPublisher, getEmailSender]
  test_paths:
    - design-tool/test/gradebook-send.test.ts
    - design-tool/test/gradebook-powerschool.test.ts
    - design-tool/test/google-docs-release.test.ts
    - design-tool/test/google-drive-auth.test.ts
    - design-tool/test/insights-evidence-pack.test.ts
    - design-tool/test/insights-report.test.ts
  invariants:
    - A gradebook send writes only fully scored attempts and points only, and the acting teacher's users_dcid comes from the roster row never from the request.
    - A re-send first confirms the stored PowerSchool assignment still exists; a missing one archives the push and fails each student as assignment_missing.
    - A new PowerSchool assignment carries the category's Publish Scores value, and a create refused over that field is retried once without it.
    - A Send again turns Publish Scores on for an existing assignment only when the category defaults it on; it never turns it off, and a failed update never blocks the score write.
    - The Send to gradebook button appears only when GRADEBOOK_PROVIDER is explicitly live or mock.
    - The insights model sees an evidence pack with no names or ids and every number in a claim is filled server-side from a keyed figure.
    - The Drive token is a one-hour encrypted cookie limited to the drive.file scope and is never stored in the database.
    - A whole-test Doc never carries a key: the answer view type has no key field and the config is cut to its declared fields before mapping.
  validation_commands:
    - cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/gradebook-send.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-ba5e65922765893e973d0890
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/google-docs/route.ts
  - id: openwiki-source-7a4b5ce9859750bd8b404120
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/gradebook-send/route.ts
  - id: openwiki-source-7357a3e23ca611873d6549ee
    resource: repo://design-tool/app/api/feedback/route.ts
  - id: openwiki-source-6416632ec2e1f57eea90d015
    resource: repo://design-tool/app/api/google/drive/callback/route.ts
  - id: openwiki-source-79ecf23c789176b7c2b275ab
    resource: repo://design-tool/app/api/google/drive/start/route.ts
  - id: openwiki-source-0429cca6f4f08a506945f966
    resource: repo://design-tool/app/dashboard/%5Bid%5D/results/page.tsx
  - id: openwiki-source-c3435954080c2c4e2b802a77
    resource: repo://design-tool/lib/email/provider.ts
  - id: openwiki-source-c2baa21dcb4f4bc894de0ec8
    resource: repo://design-tool/lib/email/safeguardingNotifications.ts
  - id: openwiki-source-9360633ac837141ab2ebb080
    resource: repo://design-tool/lib/email/shareNotifications.ts
  - id: openwiki-source-68bae0339625089f727de8fb
    resource: repo://design-tool/lib/googleDocs/drive.ts
  - id: openwiki-source-6fcfe297dc22eab8d5df86c4
    resource: repo://design-tool/lib/googleDocs/driveAuth.ts
  - id: openwiki-source-69d7881742be99adfa132e5a
    resource: repo://design-tool/lib/googleDocs/pictures.ts
  - id: openwiki-source-a2dadb1d281bccaa8f8f7b3d
    resource: repo://design-tool/lib/googleDocs/release.ts
  - id: openwiki-source-af2f828164b59fee1074609f
    resource: repo://design-tool/lib/gradebook/authorizeSend.ts
  - id: openwiki-source-c7506c4bc391f1b8e7db50d0
    resource: repo://design-tool/lib/gradebook/mapping.ts
  - id: openwiki-source-c8ee51f05e273a3b39e484fb
    resource: repo://design-tool/lib/gradebook/powerschool.ts
  - id: openwiki-source-ec661a4f551527cd3b8b117b
    resource: repo://design-tool/lib/gradebook/powerschoolPayloads.ts
  - id: openwiki-source-f30919ec7df347c1f4a25f62
    resource: repo://design-tool/lib/gradebook/sendDialog.ts
  - id: openwiki-source-c13c7d735fd79ab97860b83d
    resource: repo://design-tool/lib/gradebook/sendPowerSchool.ts
  - id: openwiki-source-c21d88c9a7d92f5ecd97390c
    resource: repo://design-tool/lib/gradebook/types.ts
  - id: openwiki-source-877e1e9f7870a417479dfbb6
    resource: repo://design-tool/lib/insights/evidencePack.ts
  - id: openwiki-source-e253511899f1906196112c73
    resource: repo://design-tool/lib/insights/report.ts
  - id: openwiki-source-6ed5e5cae1c1cad82f89f914
    resource: repo://design-tool/lib/notify/provider.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Outbound integrations

Consult this page for anything that sends data out of the design tool: scores to a gradebook, essays, short answers and whole tests to Google Docs, evidence to a model for class insights, and notifications by SNS or email. All of them consume finals produced by [scoring and results](scoring-and-results.md) and scope teacher access through [auth and access](auth-and-access.md). Each one uses a provider or client selected by an environment variable with a safe default (`mock`, or off), the same pattern as [AI and safeguarding](ai-and-safeguarding.md).

## Gradebook push (PowerSchool)

Design page: `docs/gradebook-push-design.md`. Route: `POST /api/assessments/[id]/gradebook-send` (`gradebook-categories` supplies the destination category list).

1. **Authorization, twice.** `authorizeSend` (`lib/gradebook/authorizeSend.ts`) first runs `authorizeAssessment(id, "edit")`, so a `run`-level substitute is refused. It then requires the sender's own address to be a current teacher of the target section on the roster (an active row inside its date window, any role). Both refusals are the access model's 404. PowerSchool does not restrict the plugin by user, so the `users_dcid` sent with each call comes from that roster row, never from the request body. An admin acting as a teacher is recorded as `actor_sub` for the audit trail.
2. The Zod body accepts `target: "powerschool" | "schoology"`, but only `powerschool` is implemented. After authorization, any other target returns 400 `unsupported_target`.
3. `sendToPowerSchool` (`lib/gradebook/sendPowerSchool.ts`) selects attempts, creates or reuses the external assignment, writes scores and records the push. Rules: one destination and one section per send; only fully scored attempts are sent, and held-back ones are counted with a reason from `HELD_BACK_REASONS` (`unscored`, `not_on_roster`, `no_dcid`); points only, against the assessment's maximum; a re-send reuses the stored assignment and skips unchanged rows (`skipped_unchanged`); the destination is remembered per (teacher, section) in `gradebook_section_prefs`.
4. **Concurrency.** A first send writes a claim row (`gradebook_pushes` with no external id) before anything is created externally, so two concurrent first sends cannot both create an assignment. A claim younger than `CLAIM_STALE_MS` (two minutes) answers 409 `send_in_progress`. An older claim with no external id is treated as a crashed send and replaced.
5. **Client selection.** `getPowerSchoolClient` (`lib/gradebook/powerschool.ts`) chooses by `GRADEBOOK_PROVIDER`: unset or `mock` gives the in-memory client that records every call; `live` gives the district plugin's `/ws/xte/` endpoints with an OAuth client-credentials token. An unknown provider, or `live` without all three `POWERSCHOOL_*` variables, throws `GradebookConfigError`, which the route answers as 503 `gradebook_not_configured`. The module never logs tokens or bodies. The score-write body shape is in a file named `powerschoolScoreBodyUnconfirmed.ts` because it has not been confirmed against the live API; treat it as the least certain part.
6. **Button visibility.** The Send button is shown only when `GRADEBOOK_PROVIDER` is set explicitly to `live` or `mock` (`gradebookSendConfigured` in `lib/gradebook/sendDialog.ts`; the results page passes the env value). Without that, an unconfigured origin would report "Sent to PowerSchool" while the in-memory mock received it. The infrastructure sets `live` outside staging.
7. **Re-send existence check (GB-2).** A re-send whose scores are all unchanged writes nothing, so a deleted assignment would otherwise go unnoticed. Before the write, `sendToPowerSchool` calls `listSectionAssignments` for the section. If the stored assignment is missing, the push is archived (`archived_at`), every student in the send is reported as `assignment_missing`, nothing is written to PowerSchool, and the next send creates a new assignment. An unreadable list answers 502 `gradebook_unavailable` and keeps the push. A score write that PowerTeacher Pro refuses with a missing-assignment body (`isAssignmentSectionMissing`: 404, or the 500 "Unable to find … AssignmentSection" message) takes the same archive path.
8. **Partial refusal.** PowerTeacher Pro refuses a whole score batch when one student has no association with the assignment. `parseUnassociatedStudents` reads the named students from the 409 body; they are reported as `not_in_powerschool_section` and the rest of the batch is written once more.
9. **Publish Scores on create.** `buildAssignmentCreateBody` (`lib/gradebook/powerschoolPayloads.ts`) sends the category's `defaultpublishoption` as `publishoption` and its `isdefaultpublishscores` as `isscorespublish`; a null value omits the field. An API-created assignment without `isscorespublish` leaves Publish Scores off, so students saw "not scored" in PowerTeacher Pro (beta report, 2026-10-20). If a create carrying the field is refused with any 4xx (the code cannot tell which field the refusal names), `sendToPowerSchool` logs `create_publish_scores`, retries the create once without the field, and, when the category default was on, adds a note telling the teacher to turn on Publish Scores on the assignment's Publish tab. A 5xx or transport failure is not retried, and a category whose default is null sends no field and is not retried. Assignments created before that fix can still have Publish Scores off.
10. **Turning Publish Scores on for existing assignments.** After the GB-2 check, if the stored assignment's section row reports `isScoresPublish === false`, `turnOnPublishScores` (`lib/gradebook/sendPowerSchool.ts`) reads the category, and only when the push's category has `isdefaultpublishscores` on does it read the assignment (`getAssignment`). It then PUTs the assignment back whole with only our section row's `isscorespublish` set (`buildPublishScoresUpdateBody` in `lib/gradebook/powerschoolPayloads.ts`) and reads it again. `changedAssignmentFields` logs the names (never the values) of any other field the PUT changed (`gradebook_assignment_fields_changed`). Success adds a note that Publish Scores is now on, and `gradebook_publish_scores_turned_on` is logged. Any failure, including a refused PUT (`publish_scores_update`), leaves the assignment as it was, still writes the scores, and adds the manual-turn-on note. Publish Scores is never turned off. The PUT has not yet been run against live PowerSchool; treat the wire shape as unconfirmed. Tests: `gradebook-powerschool.test.ts` (body shape) and `gradebook-send.test.ts` (the refused-create retry, "a create refused with isscorespublish is retried once without it", and the `slice 2: …` cases covering the turn-on, a category that holds scores back, a refused update, and a PUT that changes another field).
11. **Score basis.** The send body's `basis` (`latest` default, or `attempt_one`) is stored on `gradebook_pushes.basis` by every send, and the dialog starts on it. `candidateScore` (`lib/gradebook/mapping.ts`) decides what each results row sends: under `attempt_one` a row with an attempt 1 (`lib/scoring/attemptOne.ts`) sends it even while the student works again, and one not fully scored is held back as `unscored`; a row without one sends its latest. A section is listed when it has an attempt 1, even with no handed-in work yet, so a class passed back and still working can be sent its attempt-1 scores. The rescore note's list of sections to Send again (`sectionsSentBefore` in `lib/scoring/rescore.ts`) leaves out an attempt-1 push's attempts that have an attempt 1, because a rescore never touches the rows attempt 1 is built from. Tests: `gradebook-send.test.ts` (`candidateScore`, `gradebook-send basis (U-25 slice 2c)`).
12. **Summary and failures.** Every failure that concerns one student is recorded as a `SendFailure` reason rather than thrown. Errors from the gradebook surface as the HTTP status the route returns: 409 bodies are passed through verbatim in the summary, other statuses are summarised as `http_<status>`, and transport errors as `network_error`. The log line carries the status and a body with every run of four or more digits masked (`maskIdsForLog`), so student identifiers stay out of logs.
13. **Persistence.** `gradebook_pushes`, `gradebook_push_scores` and `gradebook_section_prefs` ([data model](data-model.md)). The remembered destination is written only when a send reached the gradebook (at least one score sent, updated or unchanged). Each written attempt also gets a server-only `gradebook_sent` attempt event ([sittings and attempts](sittings-and-attempts.md#events-and-the-monitor)). `lib/scoring/rescore.ts` reads `gradebook_pushes` and `gradebook_push_scores` to find sections whose already-sent points a rescore would make stale, and a later send re-writes rows whose points changed ([scoring](scoring-and-results.md)).

```mermaid
sequenceDiagram
  participant T as Teacher page
  participant R as gradebook-send route
  participant S as sendToPowerSchool
  participant D as Database
  participant P as PowerTeacher Pro client
  T->>R: POST gradebook-send (section, category, name, due date, basis)
  R->>R: authorizeSend (edit access and the sender teaches the section)
  R->>S: send input
  S->>D: livePush for the assessment and section
  alt first send
    S->>D: claim push row (send_in_progress if fresh)
    S->>P: listCategories, then createAssignment (only when rows are to be written)
    S->>D: store external_assignment_id
  else re-send
    S->>P: listSectionAssignments (GB-2)
    alt assignment missing
      S->>D: archive push and record the summary
      S-->>R: SendSummary, every student failed as assignment_missing, no score written
    end
  end
  S->>P: writeScores (changed rows only, skipped when none)
  alt 409 names students not on the assignment
    S->>P: writeScores again without them
  end
  S->>D: upsert gradebook_push_scores, gradebook_sent events, recordSend
  S-->>R: SendSummary (sent, updated, unchanged, held back, failed)
```

Caption: the send path in `sendToPowerSchool`. Every branch that fails a student records a `SendFailure` reason rather than throwing, except an unreadable assignment list, which refuses the send. The missing-assignment branch returns before any score is written.

Read-only operator checks (`ps-reach`, `student-lookup`) run as one-off ECS tasks ([deployment](../operations/deployment-and-observability.md)).

## Google Docs release

Design page: `docs/google-docs-release-design.md`. Routes: `GET /api/google/drive/start` and `/api/google/drive/callback` (Drive consent) and `POST /api/assessments/[id]/google-docs` (the send).

- **Consent.** `GET /api/google/drive/start` runs a PKCE authorization for the single scope `drive.file`, with the teacher's address as `login_hint`. It uses the `OIDC_CLIENT_ID` of the app's sign-in client. The state cookie (`secure-test-gdrive-pkce`, path `/api/google/drive`) carries the verifier, the state, the session subject and the return path. An act-as session is refused with 403 `not_while_acting_as`, because the consent would otherwise grant Drive as the teacher.
- **Callback.** `GET /api/google/drive/callback` redirects to the page that asked with `?gdrive=<outcome>`. Outcomes: `denied`, `expired` (no state cookie), `state_mismatch` (a different session, or a wrong state), `exchange_failed`, `scope_mismatch` (any granted scope other than exactly `drive.file`, finding GD-P1), and `wrong_account` (the Google account that granted the token is not the signed-in address). Only `ok` sets the token cookie.
- **Token.** `lib/googleDocs/driveAuth.ts` keeps the access token in an encrypted, httpOnly cookie (`secure-test-gdrive`, path `/api/assessments`). Its lifetime is the token's `expires_in`, capped at one hour, minus a minute. Nothing is stored in the database; no refresh token exists. `readDriveToken` returns the token only when the cookie decrypts and its subject matches the signed-in session; otherwise the send answers 401 `drive_auth_needed` and the page runs the authorization again.
- **Release.** `releaseToGoogleDocs` (`lib/googleDocs/release.ts`) writes one Google Doc per student per assessment holding every essay and short answer. The boxes (teacher and AI score, teacher and AI feedback, rubric table, prompt, sources) and the per-question rules are those of [feedback release](feedback-release.md); the Doc is rendered from the same `buildFeedbackRelease` blocks as the packet, and AI comments on a short answer are withheld. The Doc is created in the sender's Drive under `<product> / <assessment> / <section>` and shared with the student as editor; optional ownership transfer, double spacing and "include drafts". `mode: "skip" | "new"` decides what happens to students who already have a Doc from this sender.
- **Skips before Drive.** Every student is decided before anything touches Drive. `SkipReason` values are `not_handed_in`, `already_released`, `safeguarding_alert` (any open alert on the attempt holds the whole Doc), `no_email`, `no_essay` (or `no_answers` for a whole-test send), and `drive_auth_expired`. A send where everyone is skipped creates no folders. Concurrency is 3.
- **Failure handling.** The Drive client (`lib/googleDocs/drive.ts`) retries 429, 5xx and rate-limit 403 responses up to three times with back-off, then raises `DriveError` with a safe code. A 401 raises `DriveAuthError`. A `DriveAuthError` during folder creation or a student's upload stops the send: the remaining students are reported `drive_auth_expired`, and the answer carries `drive_auth_needed: true`, so the dialog asks for Google access again and a second send skips students who already have a Doc. A `DriveError` for one student is reported as `failed` with its code and does not stop the others. A failed ownership transfer leaves the Doc shared as editor and is reported as `not_transferred`; it never fails the send. A release row is written only after a successful upload and share.
- **Whole-test Doc** (`docs/google-docs-whole-test-design.md`): the dialog's **Whole test** box (`SendToGoogleDocsControl.tsx`, `sendDialog.ts` `wholeTest`) and the route's `whole_test` flag make `releaseToGoogleDocs` read every item in position order instead of only essays and short answers. The box is forced on, and disabled, when the test has no essay or short answer. The choice is not remembered between sends: the route's remembered prefs store only the boxes. Each question is a heading with its stem and the student's answer, and the score and feedback boxes apply as in any Doc. `wholeTestAnswer` (`lib/googleDocs/wholeTest.ts`) maps the answer per type: every option with the chosen ones marked, match pairs as `left → right` or `(none)`, order numbered, fill-in blanks as the student's words, a table grid with `—` for an empty cell, a hotspot as a count of areas, and a drawing as its picture. Graph answers are written in words; no graph is drawn.
- **Keys never reach a whole-test Doc (D-11).** The rule is enforced by type, not by a filter: `DocAnswer` has no key field, and `keyFreeConfig` cuts the item config to its declared fields before any mapping, so correct answers, cell keys, blank keys and region keys never reach the mapper. A match's pairing and an order's sequence are shown only as the student's own arrangement. An all-blank student is skipped as `no_answers`; a test with no questions fails as `no_items` (HTTP 409). A release row records `contents.whole_test: true`.
- **Pictures in a whole-test Doc** (`lib/googleDocs/pictures.ts`): Google cannot fetch the app's signed image URLs, so each picture is embedded as a `data:` URI. Only PNG, JPEG and GIF are embedded. `fitPictures` adds pictures in document order until the HTML would pass `DOC_HTML_BUDGET` (4.5 MiB, under Drive's 5 MB multipart limit); later ones become a text line marking the picture as too large. An unreadable picture falls back to the text placeholder with its alt text. Asset pictures are read as the assessment owner; drawings are read through the response they belong to, and only completed uploads are embedded.

```mermaid
flowchart LR
  Dialog["SendToGoogleDocsControl: Whole test box"] --> Route["POST /api/assessments/[id]/google-docs"]
  Route --> Release["releaseToGoogleDocs (release.ts)"]
  Release --> Answers["wholeTestAnswer per item (key-free)"]
  Release --> Pics["createPictureLoader and fitPictures"]
  Answers --> Content["content.ts Doc HTML"]
  Pics --> Content
  Content --> Drive["Drive upload under drive.file"]
```

Caption: a whole-test send maps each item key-free, embeds pictures within the budget, and uploads one HTML Doc per student.

- Persistence: `google_doc_folders`, `google_doc_releases`, and the last dialog choices in `feedback_release_prefs`. The content builders (`content.ts`) reuse the results and rubric views, and essay HTML goes through the same sanitiser as the reporting views.

## Class insights

Design page: `docs/class-insights-design.md`. Routes: `POST /api/assessments/[id]/class-insights` (report) and `/class-insights/chat`.

- `buildEvidencePack` (`lib/insights/evidencePack.ts`) is the only thing a model sees. The pure half `buildEvidencePackFromData` holds every exclusion rule: no names, emails, student numbers, SSIDs or internal ids, and no student-written text except anonymous short-text answer clusters (and anonymous fill-in-blank counts), with answers on responses that have an open safeguarding alert excluded. The server keeps the pseudonym `names` map and swaps names back in at render time.
- The model writes claims in four sections (strengths, growth, celebrations, next steps). `fillReport` (`lib/insights/report.ts`) refuses or drops any claim it cannot check: it never repairs one. A number must be a `{key}` reference into `pack.figures`; labels (`Q3`, `S4`) and tags must exist in the pack; and the digit rule says that, after references, labels and allowed strings are removed, the text contains no digit at all, with one exception: a number of two or more digits that the assessment's own question text, keys, choices, answers or top answers contain (`contentNumbers` in `report.ts`). That lets a claim say "births per 1000 people" when the question is about that rate; a lone digit such as "level 3" and any number not in the content are still refused. Chat replies pass through the same `fillClaim` rule (`fillSingleClaim`), so a chat reply is subject to it too. The prompts still tell the model to write no digits; the server check, not the prompt, is the enforcement. Celebrations must cite a student and have evidence behind them. Stored rows hold `[[S4]]`/`[[Q3]]` markers, not names.
- Both routes call `runGuarded` ([AI and safeguarding](ai-and-safeguarding.md)). Tables: `class_insight_reports`, `class_insight_threads`, `class_insight_turns`.

## Notifications

- `lib/notify/provider.ts` selects the publisher by `NOTIFY_PROVIDER` (`mock` default, `sns`). Its one caller is `POST /api/feedback` (`app/api/feedback/route.ts`), which publishes a feedback submission unless the request is marked `quiet`. A publish failure is logged as `feedback_publish_failed` and swallowed, so filing feedback never returns a 500 because SNS failed. The SNS publisher (`lib/notify/snsProvider.ts`) reads its topic from `NOTIFY_TOPIC_ARN` and truncates the subject to 100 characters without newlines.
- `lib/email/provider.ts` selects the sender by `EMAIL_PROVIDER` (`mock` default, `ses` via `sesProvider.ts`, which needs `EMAIL_FROM`). Share notifications (`shareNotifications.ts`, see `docs/share-notifications-design.md`) go through `sendShareEmail`, which is best effort: a failure is logged as `share_email_failed` and never thrown. Safeguarding alert emails (`safeguardingNotifications.ts`) log `safeguarding_email_failed` on error, and log `safeguarding_email_no_recipient` when there is no one to send to.

## Change navigation

| Change | Start at | Tests |
| --- | --- | --- |
| Gradebook rules or payloads | `lib/gradebook/mapping.ts` (`planSend`), `sendPowerSchool.ts`, `powerschoolPayloads.ts` | `gradebook-send.test.ts`, `gradebook-powerschool.test.ts`, `gradebook-send-dialog.test.ts` |
| Publish Scores on a PowerSchool assignment (create field, create retry, turn on for an existing assignment) | `sendPowerSchool.ts` (`turnOnPublishScores`, the create retry in `sendToPowerSchool`), `powerschoolPayloads.ts` (`buildAssignmentCreateBody`, `buildPublishScoresUpdateBody`, `changedAssignmentFields`) | `gradebook-send.test.ts` (`slice 2: …` and the `isscorespublish` cases), `gradebook-powerschool.test.ts` |
| Add a gradebook target | add a client beside `powerschool.ts`, branch in `gradebook-send/route.ts`, extend `GradebookTarget` in `db/schema.ts` | same files |
| Drive consent, token or release behaviour | `driveAuth.ts`, `drive.ts`, `release.ts`, `content.ts`; the per-question rules are in `lib/reporting/feedbackRelease.ts` ([feedback release](feedback-release.md)) | `google-drive-auth.test.ts`, `google-docs-release.test.ts`, `google-docs-send-dialog.test.ts`, `feedback-release.test.ts` |
| Insights exclusions or claim checks (the digit rule and its `contentNumbers` exception live in `report.ts`) | `evidencePack.ts`, `report.ts` (`fillClaim`, `contentNumbers`), `reportPrompt.ts`, `chat.ts` | `insights-evidence-pack.test.ts`, `insights-report.test.ts`, `insights-chat.test.ts`, `insights-*-route.test.ts` |
| Notification providers | `lib/notify/provider.ts`, `lib/email/provider.ts` and their callers (`app/api/feedback/route.ts`, `shareNotifications.ts`, `safeguardingNotifications.ts`) | the matching tests under `design-tool/test/` |

Do not exercise `live` gradebook or Drive paths in automated checks; the mock client and injected `DriveClient` exist for that. Related: [scoring and results](scoring-and-results.md), [accommodations and roster](accommodations-and-roster.md) (section and `dcid` data used for the send), [storage and assets](storage-and-assets.md) (the pictures a whole-test Doc embeds).
