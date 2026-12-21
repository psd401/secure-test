---
type: Operations Reference
title: Deployment and observability
description: How the design tool image is built and started (container entrypoint, boot-time migrations, health check, CDK and Fargate summary), and how it records request ids, structured logs, server error records, client error reports and feedback, including the rate limits on each.
tags: [deployment, aws, cdk, ecs, observability, retention]
openwiki:
  roles: [operations, delivery]
  change_kinds: [deployment, observability, lifecycle]
  source_paths:
    - .github/workflows/ci.yml
    - design-tool/Dockerfile
    - design-tool/scripts/docker-entrypoint.mjs
    - design-tool/infra/bin/design-tool.ts
    - design-tool/infra/lib/design-tool-stack.ts
    - design-tool/infra/lib/app-service.ts
    - design-tool/infra/lib/roster-sync.ts
    - design-tool/infra/lambda/roster-sync.ts
    - design-tool/infra/lambda/deleteStoredUpload.ts
    - design-tool/db/migrate.ts
    - design-tool/proxy.ts
    - design-tool/app/api/health/route.ts
    - design-tool/lib/observability/requestId.ts
    - design-tool/lib/observability/serverError.ts
    - design-tool/lib/roster/syncHandler.ts
    - design-tool/lib/retention/sweep.ts
    - design-tool/lib/log.ts
    - design-tool/lib/api/resolutionLog.ts
    - design-tool/lib/roster/lookup.ts
    - design-tool/instrumentation.ts
    - design-tool/lib/renderer/expiryWatch.ts
    - design-tool/lib/safeguarding/screening/retry.ts
  symbols: [DesignToolStack, AppService, RosterSync, handleS3Event, sweepEventTables, sweepPracticeSittings, sweepAnswerHistory, recordServerError, onRequestError, resolveRequestId, logResolutionFailure, emailRef, lookupStudent]
  test_paths:
    - design-tool/test/docker-entrypoint.test.ts
    - design-tool/test/retention-sweep.test.ts
    - design-tool/test/practice-sitting.test.ts
    - design-tool/test/practice-sweep-asset-delete.test.ts
    - design-tool/test/answer-history.test.ts
    - design-tool/test/roster-sync-handler.test.ts
    - design-tool/test/server-error-record.test.ts
    - design-tool/test/proxy-scanner-probe.test.ts
    - design-tool/test/health-route.test.ts
    - design-tool/test/log.test.ts
    - design-tool/test/resolution-log.test.ts
    - design-tool/test/student-lookup.test.ts
  invariants:
    - Logs never carry bodies, headers, tokens, student text, names or emails.
    - The roster Lambda has no route to Bedrock, so Bedrock-dependent background work runs in the web app.
    - A server boot applies pending migrations before it listens; a failed migration keeps the old task serving.
  validation_commands:
    - cd design-tool && bun test test/docker-entrypoint.test.ts test/log.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-3826f1cbc4ea253f7fc1d9fe
    resource: repo://design-tool/app/api/attempts/route.ts
  - id: openwiki-source-9749bfce20a94d17962a526d
    resource: repo://design-tool/app/api/client-errors/route.ts
  - id: openwiki-source-75520ea9b6b0444b9c56ed42
    resource: repo://design-tool/app/api/debug/throw/route.ts
  - id: openwiki-source-7357a3e23ca611873d6549ee
    resource: repo://design-tool/app/api/feedback/route.ts
  - id: openwiki-source-32549c8d286f9eae50c4e851
    resource: repo://design-tool/app/api/health/route.ts
  - id: openwiki-source-544c4d62b22ddf29df179821
    resource: repo://design-tool/app/api/me/sittings/route.ts
  - id: openwiki-source-9e5bc86a4791a4055ad81a79
    resource: repo://design-tool/app/api/test-sessions/redeem/route.ts
  - id: openwiki-source-bd8081e39aa174536d3abf1e
    resource: repo://design-tool/app/dashboard/debug/throw/page.tsx
  - id: openwiki-source-de8215f4a2b78d5591ea02df
    resource: repo://design-tool/db/migrate.ts
  - id: openwiki-source-8f31aca9dd6f315657e14763
    resource: repo://design-tool/db/schema.ts
  - id: openwiki-source-95a0a89dab6ceba7795f3a0e
    resource: repo://design-tool/Dockerfile
  - id: openwiki-source-70761fe0dff7cea2a1f18b44
    resource: repo://design-tool/infra/bin/design-tool.ts
  - id: openwiki-source-7a8f0df92a038342227a09e3
    resource: repo://design-tool/infra/lambda/deleteStoredUpload.ts
  - id: openwiki-source-1f4b28b358467f259cea6bc7
    resource: repo://design-tool/infra/lambda/roster-sync.ts
  - id: openwiki-source-44f51dee792fa2a3b5eecf90
    resource: repo://design-tool/infra/lib/app-service.ts
  - id: openwiki-source-06626dbe2459b353d1c089b1
    resource: repo://design-tool/infra/lib/design-tool-stack.ts
  - id: openwiki-source-69a001a831bec605f0bec756
    resource: repo://design-tool/infra/lib/roster-sync.ts
  - id: openwiki-source-853161697765d724c40a3831
    resource: repo://design-tool/instrumentation.ts
  - id: openwiki-source-4239e478a5cea5f711821382
    resource: repo://design-tool/lib/api/resolutionLog.ts
  - id: openwiki-source-d85f87b7bbc65735ddfed52b
    resource: repo://design-tool/lib/log.ts
  - id: openwiki-source-2e740d55c2dfd49a8fcbe244
    resource: repo://design-tool/lib/observability/requestId.ts
  - id: openwiki-source-e0cef6f09f18b93de59e7e8b
    resource: repo://design-tool/lib/observability/serverError.ts
  - id: openwiki-source-170fa738524122dd26b9d396
    resource: repo://design-tool/lib/renderer/expiryWatch.ts
  - id: openwiki-source-6e6c1177a6d57b48fd6ba766
    resource: repo://design-tool/lib/retention/sweep.ts
  - id: openwiki-source-9c998e7509e0ac2263e44719
    resource: repo://design-tool/lib/roster/lookup.ts
  - id: openwiki-source-9b210df4f17b35491fe697a2
    resource: repo://design-tool/lib/roster/syncHandler.ts
  - id: openwiki-source-411de0978f14b8265d39ac20
    resource: repo://design-tool/lib/safeguarding/screening/retry.ts
  - id: openwiki-source-b57d7a637fe17780ce4e2ba7
    resource: repo://design-tool/proxy.ts
  - id: openwiki-source-bf7d64c7db42584b2a8a251b
    resource: repo://design-tool/scripts/docker-entrypoint.mjs
  - id: openwiki-source-053d7fbcef26c636b2577c85
    resource: repo://design-tool/test/docker-entrypoint.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# Deployment and observability

Consult this page when changing how the design tool is built into an image, started in Fargate, migrated, monitored or pruned. The runtime pieces are small; most of the risk sits in three rules: what may reach logs, which paths bypass the web app, and which deploy-time settings decide whether production data is protected.

## Packaging (`design-tool/Dockerfile`)

- Build from the **repository root** (`docker build -f design-tool/Dockerfile .`) because the bun workspace needs `packages/` in the build context. The builder stage uses `node:22.23.2-slim` with bun 1.3.6 copied in as the package manager and script runner; it runs `bun install --frozen-lockfile`, then `bun run build` for the design tool. The runner stage is plain `node:22.23.2-slim` that copies the Next standalone output.
- The Dockerfile pins base versions deliberately rather than floating tags. `next build` runs without network access; fonts are vendored under `app/fonts/` (per the Dockerfile comments).
- The runtime image has no bun, and the standalone trace does not carry drizzle or postgres as resolvable modules. Operator scripts are therefore bundled in the builder stage with `bun build --target=node --format=esm`. The bundled set includes `db/migrate.mjs`, which the entrypoint uses at boot, and a number of one-off operator scripts. Each bundled file is copied into the runner. The operator scripts are described on the [one-off operator tasks](one-off-operator-tasks.md) page; the entrypoint test (below) checks that every mode target has a matching build and copy line.
- `ARG APP_COMMIT` is written to the `APP_COMMIT` environment variable. The CDK asset passes the checkout's HEAD as the build argument. The value is returned by `GET /api/health` and written into `feedback.app_commit`. It is empty when the image is built by hand without the argument.
- The runner runs as the `node` user, exposes port 3000 and starts `node design-tool/scripts/docker-entrypoint.mjs`.

## Container entrypoint (`scripts/docker-entrypoint.mjs`)

The entrypoint is the only process the image starts. It does three things in order.

1. **Assembles `DATABASE_URL`.** A pre-set `DATABASE_URL` wins untouched (local docker runs). Otherwise it needs all of `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD`; a missing one exits 64. User and password are URI-encoded and the URL uses `sslmode=require`. ECS injects the `DB_*` values from the Aurora credentials secret through native secret injection, so no SDK call happens at boot.
2. **Selects a mode.** With no argument it boots the web server. The first argument must name one of the bundled one-off modes. Any other argument exits 64 with the list of modes, so a stray invocation cannot start a web server with no load balancer in front. Everything after the mode is passed to the bundled script as its own `process.argv.slice(2)`.
3. **Migrates, then serves.** Only in the no-argument web mode, and unless `SKIP_MIGRATE_ON_START=1`, the entrypoint imports `db/migrate.mjs` before it imports `server.js`. If the migration throws, the process exits non-zero and never starts the server. The ECS service then fails the deploy and its circuit breaker rolls back, so the previous task keeps serving (see the Fargate notes below).

The `migrate` mode runs `db/migrate.mjs` to apply Drizzle migrations on demand. The other modes are one-off operator tools; their list, arguments and runbooks are on the [one-off operator tasks](one-off-operator-tasks.md) page.

`db/migrate.ts` takes a session-level Postgres advisory lock (`secure-test:migrate`) so concurrent boots serialise, and it prints the applied migration count against the journal length ([data model](../design-tool/data-model.md#migrations)).

```mermaid
flowchart TD
  A["Container start"] --> B{"DATABASE_URL set?"}
  B -- "no, DB_* complete" --> C["Build DATABASE_URL (sslmode=require)"]
  B -- "no, DB_* missing" --> X1["Exit 64"]
  B -- yes --> D
  C --> D{"First argument?"}
  D -- "unknown" --> X2["Exit 64, list modes"]
  D -- "mode name" --> M["Import bundled operator script"]
  D -- "none" --> E{"SKIP_MIGRATE_ON_START=1?"}
  E -- no --> F["Apply migrations"]
  F -- "throws" --> X3["Exit non-zero, no listener"]
  F -- ok --> S["Import server.js and listen"]
  E -- yes --> S
```

Tests: `design-tool/test/docker-entrypoint.test.ts` runs the entrypoint with node against stub targets. It covers the boot order, the skip flag, a failing boot migration, argument pass-through, unknown-mode exit 64, the `DB_*` URL assembly, and a check that the Dockerfile builds and copies every `MODES` target.

## Infrastructure as code (`design-tool/infra`, CDK)

| File | Owns |
|---|---|
| `bin/design-tool.ts` | App entry. Builds one stack from the `env` context: none or `dev` gives production (`SecureTestDesignTool`, resources carry the historical `dev` suffix), `env=staging` gives `SecureTestDesignToolStaging`, and any other value throws. It requires `domainName`, `guardrailId` and `notifyEmail` (the stack throws without them) and reads admin and competency-admin lists, OAuth client ids and the warehouse producer role from context. Staging must use its own domain. |
| `lib/design-tool-stack.ts` | `DesignToolStack`: the VPC, Aurora cluster, asset bucket, SNS topic and the two constructs below. |
| `lib/app-service.ts` | `AppService`: the image asset, task role, log group, Fargate service and ALB, environment and secret wiring, and the alarms. |
| `lib/roster-sync.ts` and `lambda/roster-sync.ts` | `RosterSync`: the roster extract bucket, the in-VPC importer Lambda, its error alarm and the producer policy. |
| `lambda/deleteStoredUpload.ts` | Builds the stored-upload deleter that the practice sweep uses; it refuses keys outside `responses/`. |

**Network and database (`design-tool-stack.ts`).** The VPC has two AZs and no NAT gateway: a public subnet tier for the app, and a `PRIVATE_ISOLATED` tier for the importer. An S3 gateway endpoint and a single-AZ Secrets Manager interface endpoint serve the isolated tier. The Aurora Postgres cluster is `publiclyAccessible` but only its security group admits traffic; the group has no CIDR ingress and admits only the importer's and the app service's security groups on 5432.

**Database sizing and protection.** Production runs Aurora Postgres 16.6 (the version the cluster was created on) with a minimum of 0.5 ACU and a maximum of 1 ACU. Staging uses 16.11 with a minimum of 0 ACU, so it can pause; the first request after a pause can fail while it wakes. Production has deletion protection, a `SNAPSHOT` removal policy and seven days of automated backups. Staging is `DESTROY` with one day of backups. The bin file refuses `cdk destroy` of production through termination protection.

**Asset bucket.** One bucket per environment, `secure-test-design-tool-<envName>`, with S3-managed encryption, all public access blocked, TLS enforced and a seven-day abort rule for incomplete multipart uploads. Production retains the bucket on stack deletion; non-production stacks auto-delete it. A managed policy grants put, get and delete on objects only; the app attaches it to its task role.

**Fargate service (`app-service.ts`).** One ARM64 task (512 CPU units, 1024 MiB) behind a public HTTPS ALB with HTTP-to-HTTPS redirect, running in public subnets with public IPs and no NAT. The deployment rules are `desiredCount` 1, minimum healthy 100 percent, maximum 200 percent, circuit breaker with rollback, a 120-second health-check grace period and a 120-second ALB idle timeout (for long AI requests). The target group checks `/api/health`. The task role grants the asset bucket policy, Bedrock `InvokeModel` for the Claude model ids in use and `ApplyGuardrail` on the configured guardrail, `sns:Publish` on the notify topic and, in production only, `ses:SendEmail` on the app domain identity.

The container environment pins the production provider choices: `STORAGE_PROVIDER=s3`; `AI_PROVIDER`, `MATH_TRANSLATOR_PROVIDER`, `ESSAY_SCORER_PROVIDER`, `PDF_EXTRACTOR_PROVIDER`, `RUBRIC_EXTRACTOR_PROVIDER`, `GUARDRAIL_PROVIDER` and `SAFEGUARDING_SCREENER_PROVIDER` set to `bedrock`; `NOTIFY_PROVIDER=sns`; `RENDERER_DELIVERY=on`. Production alone adds `GRADEBOOK_PROVIDER=live` (the PowerSchool plugin), `EMAIL_PROVIDER=ses` and `EMAIL_FROM` on the app domain. `ADMIN_EMAILS` and `COMPETENCY_ADMIN_EMAILS` are always set, even empty, so each deploy states who holds those roles. An empty competency list makes the competency pages and routes answer 404, a degraded rather than broken deploy ([competency assessments](../design-tool/competency-assessments.md)). Database and application secrets are injected through ECS secret references. The gradebook secrets are injected only in production.

**Roster importer (`roster-sync.ts`).** The bucket is the warehouse's mailbox, not an archive. It has a 30-day expiry on the `roster/` prefix, bucket-owner-enforced object ownership, and an S3 notification on the `manifest.json` key only. A cross-account principal may put objects under `roster/` through the bucket policy, and a managed producer policy grants put-only access under that prefix. The importer Lambda runs in the isolated subnets on Node 22 (ARM64) with 1024 MB, a ten-minute timeout and reserved concurrency of 1, so two snapshots never race. Its security group reaches the cluster SG-to-SG. It receives read access to `roster/*` and the database secret, and delete-only access to `responses/*` on the asset bucket for the practice sweep. Its errors alarm (one or more errors in five minutes) publishes to the notify topic. The isolated subnets have no internet route, so the importer cannot reach Bedrock.

**Staging stack.** `env=staging` builds an isolated stack with its own VPC, cluster, buckets, secret, log group and topic, and a fictional roster. Relative to production: the task count is left to the operator scripts rather than deploys, the service has no alarms, the importer has no warehouse producer role and no alarms, the gradebook and email providers are omitted, and `SECURE_TEST_DEPLOYMENT=staging` is set. Staging is the rehearsal target for the signed renderer ([signed renderer delivery](../client/signed-renderer.md)).

```mermaid
flowchart LR
  WH["Warehouse DAG"] -->|"put snapshot, manifest last"| RB["Roster S3 bucket"]
  RB -->|"S3 event on manifest.json"| RL["Roster-sync Lambda"]
  RL -->|"import then sweeps"| DB[("Aurora Postgres")]
  ALB["ALB"] --> FG["Fargate: Next standalone"]
  FG --> DB
  FG --> AB["Asset S3 bucket"]
  FG --> BR["Bedrock"]
  FG --> SNS["SNS topic"]
  RL --> SNS
```

The roster path is a push from the warehouse. The web app and the Lambda share Aurora, but only the app has a route to Bedrock.

Why Fargate and not Amplify: the code comment in `app-service.ts` cites ADR 0014 (Amplify supports only some Next versions, has a 30-second response timeout and cannot join the VPC).

## Retention sweeps

Retention runs in two places. The roster-sync Lambda runs the nightly-style sweeps; the web app runs timers for background jobs that need Bedrock or the renderer.

**Roster-sync sweeps (`lib/roster/syncHandler.ts`, `lib/retention/sweep.ts`).** `handleS3Event` imports each manifest record in order (a refused snapshot does not stop later records), counts and skips any other key, and then runs three sweeps. Each sweep has its own try block; a failure is logged as a `*_failed` line and never fails the import. The sweeps run once per invocation, so they follow each manifest arrival rather than a separate schedule.

- `retention_sweep` (`sweepEventTables`) deletes `server_error_events` and `guardrail_events` older than 90 days by `created_at`, and `client_error_events` by `received_at`, the server-stamped clock. `feedback` is never swept.
- `practice_sweep` (`sweepPracticeSittings`) finds un-archived practice sittings that closed or expired more than seven days ago. For each bound practice attempt it calls `deleteAttemptRecord`, the same path the Delete button uses, so upload rows and the audit row match a manual delete. It then archives the sitting. Stored bytes are deleted only when the Lambda was given the asset bucket (`ASSET_BUCKET`); otherwise the sweep is database-only. Only `kind = 'practice'` sittings and `practice = true` attempts can be reached.
- `answer_history_sweep` (`sweepAnswerHistory`) prunes `response_revisions` for attempts submitted more than 30 days ago ([answer history](../design-tool/answer-history.md#retention)).

Peek images are not on this path. They expire lazily from the peek routes after a 60-second TTL ([sittings and attempts](../design-tool/sittings-and-attempts.md#events-and-the-monitor)).

**Web-app timers (`instrumentation.ts` `register`).** On the Node runtime only, `register` starts the hourly safeguarding screening retry when screening is enabled ([AI and safeguarding](../design-tool/ai-and-safeguarding.md)). When `RENDERER_DELIVERY=on`, it also starts the renderer expiry watch: the first check runs two minutes after boot and then hourly, so an approaching renderer expiry alarms even with no student traffic ([signed renderer delivery](../client/signed-renderer.md#expiry-watch)). Both timers are unref'd.

## Request ids, logs and error capture

**Request ids (`proxy.ts`, `lib/observability/requestId.ts`).** The proxy matcher covers every page request except `/api/` paths, Next's static output, the image optimiser, favicon, icon and woff2 font assets. For each matched request it reuses an inbound `x-request-id` or `x-amzn-trace-id` if the value matches a bounded safe alphabet (1 to 128 characters of letters, digits and `=_.:-`), and otherwise mints a UUID. The id is set on the forwarded request and echoed as the `x-request-id` response header. Error screens show it as the "ref" a teacher hands to IT. Before any other work, the proxy answers WordPress and PHP scanner paths with an empty 404 that still carries the id, which keeps them out of the 5xx alarm ([auth and access](../design-tool/auth-and-access.md#route-guards)). A multipart POST that carries no `next-action` header and no server-action field is answered 400 before the renderer, because Next would otherwise throw on it.

API routes do not pass through the proxy. They read an existing id with `requestIdOf`, which returns the inbound id only when it matches the safe alphabet (behind the ALB that is the trace id) and null otherwise, so a local API call may have no id at all.

**Structured log (`lib/log.ts`).** `log.error`, `log.warn` and `log.info` write one JSON object per line to stdout. The `awslogs` driver ships these to CloudWatch, and metric filters match on `level`. The redaction contract is enforced by review, not by types: a line may carry opaque ids such as `sub`, attempt or item ids, route paths without query strings, methods, status codes, digests, counts, durations, and messages and stacks truncated to 2000 characters. It must never carry a request or response body, a query string, a header or cookie, a token, item text, a student answer, a name or an email. The roster importer logs counts and codes only.

**Error capture (`instrumentation.ts`, `lib/observability/serverError.ts`).** Next's `onRequestError` hook calls `recordServerError` for any captured route, server-component or action error (Node runtime only). The recorder first checks whether the error is a client abort, meaning the client closed the stream: either a message match such as "destination stream closed early" or "premature close", or a request body cut off mid-read (an Error with message "aborted" and code `ECONNRESET`, matched exactly). An abort writes a `request_aborted` warn line and no row, so quick navigation does not trip the 5xx alarm. Any other error is subject to a process-local throttle (F29): per stack hash, or per message when there is no stack, at most five errors are recorded in each one-minute window, and at most 30 across all keys. A recorded error writes one `request_error` error line and one `server_error_events` row, joined by `request_id`. Both carry the route without query, the method, status 500, the Next digest, the truncated message, a 16-character stack hash, and the `sub` from the session cookie or bearer token. The log line also carries `actor_sub` when an admin is acting as a teacher; the row has no `actor_sub` column. Errors dropped by the throttle write no row and no `request_error` line; the first drop per key in a window logs a `request_error_throttled` warn line, and the next recorded error for that key carries `suppressed_before`. The recorder reads `x-request-id` or `x-amzn-trace-id` straight from the request headers without the safe-pattern check, so on an `/api` route the stored id is the raw inbound header value. If the row write fails, the recorder logs `request_error_not_recorded` and resolves, so the error path itself never throws.

```mermaid
sequenceDiagram
  participant B as Browser
  participant P as proxy.ts
  participant R as Route or page
  participant H as onRequestError
  participant L as Structured log
  participant D as server_error_events
  B->>P: request (x-request-id minted or reused)
  P->>R: forward with x-request-id
  R-->>H: throws
  H->>H: client abort?
  alt client abort
    H->>L: warn request_aborted
  else over F29 throttle
    H->>L: warn request_error_throttled (first drop per key)
  else recorded error
    H->>L: error request_error (level error)
    H->>D: insert row by request_id
  end
  R-->>B: 500 with ref = request id
```

**Alarms.** Each alarm publishes to the one notify topic, which has an email subscription on `notifyEmail`. In production only, `AppService` creates: `ServerErrorsAlarm`, a metric filter `$.level = "error"` summed over five minutes with a threshold of one (this is the one that pages on server errors); `TargetGroup5xxAlarm`, at least five target 5xx responses in five minutes; and `HealthyHostCountAlarm`, fewer than one healthy target for two consecutive one-minute periods, with missing data treated as breaching. The roster importer has its own errors alarm. The app log group keeps logs for 30 days.

**Health and probes.** `GET /api/health` has no auth, reads no session and touches no database, and returns `{ ok: true, commit }`. It exists so an Aurora wake-up cannot recycle the task. Staff can trigger a deliberate error to prove the capture path: `GET /api/debug/throw` and the page `/dashboard/debug/throw` both throw for a signed-in staff member only, and write nothing except the error record.

**Client and teacher reports.** The student client reports errors outside an attempt to `POST /api/client-errors`, which writes `client_error_events` ([lockdown and security](../client/lockdown-and-security.md#telemetry-and-diagnostics)). The route accepts at most 50 entries per request (more is a 413, so the client splits rather than discards), truncates each message to 2000 characters and drops a context object larger than 4 KB. It also caps each account at 1000 rows in a rolling hour: the count and the insert share a per-account advisory lock, and a batch over the cap gets a 429 with nothing written, so the client keeps the lines for the next sign-in. Each accepted batch logs one `client_errors_received` warn line with the `sub` and counts only. Teacher feedback goes to `POST /api/feedback`. The row is the record; the SNS publish is only the notification, and a publish failure is logged as `feedback_publish_failed` without failing the request. A `quiet` flag stores the row without publishing ([teacher dashboard](../design-tool/teacher-dashboard.md#header-help-roadmap-and-feedback)).

## Admission refusals and student lookup

Two read-only paths answer "why can't this student get in?" without a name or a stored address reaching a log line or the output.

- `logResolutionFailure` (`lib/api/resolutionLog.ts`) writes one `student_resolution_failed` line when a student's resolution fails in `GET /api/me/sittings`, `POST /api/test-sessions/redeem` or `POST /api/attempts`. Its fields are the route, the reason, the `sub`, `email_ref`, `email_domain` and the sitting id when there is one. `email_ref` is 16 hex characters of an HMAC-SHA256 over the normalised address, keyed by `DESIGN_TOOL_SESSION_SECRET` and versioned in its input. An operator can match a refusal to a lookup through that hash. `not_in_sitting` logs at info because a wrong or foreign code is routine; every other refusal logs at warn. The alarm matches level error only, so neither level pages.
- `lookupStudent` (`lib/roster/lookup.ts`) runs the same admission rules as the join routes, reusing `isAdmittedToSitting` from `lib/api/resolveStudent.ts`, for an email or a student number. It returns a verdict (`ok`, `no_email`, `not_on_roster` or `identity_conflict`), the roster rows with only the address domain and whether it has student shape, the enrollments with a current flag computed from the app's date rules, the open unexpired sittings that admit the student or belong to one of the student's teachers (practice sittings are excluded), and the `email_ref` to match against logs.

The verdict is only as good as the shared rules, so a change to admission in [sittings and attempts](../design-tool/sittings-and-attempts.md#join-and-answer-flow) must also be checked against the lookup. Tests: `design-tool/test/resolution-log.test.ts` covers log levels and redaction; `design-tool/test/student-lookup.test.ts` covers verdicts against seeded roster rows and refuses to run unless `DATABASE_URL` names the test database.

## Continuous integration

The GitHub workflows, including the `ci.yml` pipeline, are documented on the [CI and automation workflows](ci-and-automation.md) page. This page covers only what the image and the running task do.

## Secrets and configuration

Names only; values never belong in the repository. `DATABASE_URL` (or the `DB_*` set in ECS), `DESIGN_TOOL_SESSION_SECRET`, `DESIGN_TOOL_PKCE_SECRET`, `DESIGN_TOOL_DELIVERY_SECRET`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_AUDIENCE` and `OIDC_REDIRECT_URI`, `ADMIN_EMAILS`, `COMPETENCY_ADMIN_EMAILS`, `GUARDRAIL_ID` and `GUARDRAIL_VERSION`, `NOTIFY_TOPIC_ARN`, `SAFEGUARDING_CC_EMAILS`, `APP_COMMIT`, `S3_BUCKET`, the provider selectors (`AI_PROVIDER`, `MATH_TRANSLATOR_PROVIDER`, `PDF_EXTRACTOR_PROVIDER`, `ESSAY_SCORER_PROVIDER`, `RUBRIC_EXTRACTOR_PROVIDER`, `GUARDRAIL_PROVIDER`, `SAFEGUARDING_SCREENER_PROVIDER`, `STORAGE_PROVIDER`, `EMAIL_PROVIDER`, `NOTIFY_PROVIDER`, `GRADEBOOK_PROVIDER`), `RENDERER_DELIVERY`, the PowerSchool credentials, and the boot flag `SKIP_MIGRATE_ON_START`. Auth variables are explained in [auth and access](../design-tool/auth-and-access.md); AI and guardrail variables in [AI and safeguarding](../design-tool/ai-and-safeguarding.md); the storage selector and bucket settings in [storage and assets](../design-tool/storage-and-assets.md).

## Tests and change navigation

| Intent | Start at | Check |
|---|---|---|
| New env var or provider | the owning `lib/**/provider.ts`, then `infra/lib/app-service.ts` so the task receives it | `bun run typecheck` |
| New operator one-off | a `bun build` line and a copy line in `Dockerfile`, plus a `MODES` entry in `docker-entrypoint.mjs` | `test/docker-entrypoint.test.ts` |
| Change roster Lambda or sweeps | `lib/roster/syncHandler.ts`, `lib/retention/sweep.ts`, `infra/lambda/deleteStoredUpload.ts` | `roster-sync-handler.test.ts`, `retention-sweep.test.ts`, `practice-sitting.test.ts`, `practice-sweep-asset-delete.test.ts`, `answer-history.test.ts` |
| Change logging or error capture | `lib/log.ts`, `lib/observability/serverError.ts`, `proxy.ts` | `log.test.ts`, `server-error-record.test.ts`, `proxy-scanner-probe.test.ts`, `health-route.test.ts` |
| Change refusal logging or the student lookup | `lib/api/resolutionLog.ts`, `lib/roster/lookup.ts` | `resolution-log.test.ts`, `student-lookup.test.ts` |
| Change the migration boot | `scripts/docker-entrypoint.mjs`, `db/migrate.ts` | `test/docker-entrypoint.test.ts` |
| Add or change a one-off operator mode | the [one-off operator tasks](one-off-operator-tasks.md) page, then the `Dockerfile` and `MODES` | `test/docker-entrypoint.test.ts` |
| Change GitHub workflows | the [CI and automation workflows](ci-and-automation.md) page | the workflow file's own checks |

The full validation matrix is on the [testing and validation](../testing/testing-and-validation.md) page. Do not run a full image build to check an app-only change.

## Related pages

- [AI and safeguarding](../design-tool/ai-and-safeguarding.md) for the Bedrock and screening paths that run only in the web app.
- [Auth and access](../design-tool/auth-and-access.md) for the proxy guards and session cookie.
- [Storage and assets](../design-tool/storage-and-assets.md) for the asset bucket and provider selection.
- [Testing and validation](../testing/testing-and-validation.md) for the wider test suite.
- [One-off operator tasks](one-off-operator-tasks.md) for the operator modes the entrypoint can run.
- [CI and automation workflows](ci-and-automation.md) for the GitHub Actions workflows.
