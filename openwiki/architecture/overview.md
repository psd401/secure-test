---
type: Architecture Overview
title: secure-test system architecture and end-to-end flow
description: How the Next.js design tool, the shared Zod schema and renderer packages, and the macOS secure-testing client fit together, with trust boundaries, the sitting lifecycle from teacher authoring to student hand-in, and the signed-renderer delivery path.
tags: [architecture, monorepo, overview]
openwiki:
  roles: [architecture, repository]
  change_kinds: [cross-system, public-api]
  source_paths: [README.md, package.json, packages/schema/src/index.ts, design-tool/proxy.ts, client/SecureTestCore/Package.swift]
  symbols: [DeliveryBundleSchema, ItemBundleSchema, requireStudentOrPractice, AssessmentLockdown]
  invariants:
    - The student delivery bundle has no field that can hold an answer key.
    - Every teacher-facing read resolves through lib/api/access.ts and every student-facing write through loadOwnAttempt.
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-c7316b98bce6a62cb555c9d3
    resource: repo://client/SecureTest/AssessmentViewController.swift
  - id: openwiki-source-c373b757c206f3b7a01c8bbd
    resource: repo://client/SecureTest/RealLockdownSession.swift
  - id: openwiki-source-8f069d60cb6d184d723fd572
    resource: repo://client/SecureTestCore/Package.swift
  - id: openwiki-source-dd4d0d90150c6105022ba500
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/AssessmentLockdown.swift
  - id: openwiki-source-a67f8ed3baa55e28f5eb63ba
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/PageShell.swift
  - id: openwiki-source-a2b09652141797a839723e8f
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/RendererStart.swift
  - id: openwiki-source-51a823b9ec6fc642580453f0
    resource: repo://client/SecureTestCore/Sources/SecureTestCore/ResponseSpool.swift
  - id: openwiki-source-3158f27726ddb6ef794da512
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/delivery/route.ts
  - id: openwiki-source-d130a102db0bb4494668e98d
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/responses/%5BitemId%5D/route.ts
  - id: openwiki-source-dafdf44a72a793960a76e1ef
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/submit/route.ts
  - id: openwiki-source-8f31aca9dd6f315657e14763
    resource: repo://design-tool/db/schema.ts
  - id: openwiki-source-247c2d776a1e062df6e23784
    resource: repo://design-tool/lib/api/access.ts
  - id: openwiki-source-966c55a94898c62e459e1a64
    resource: repo://design-tool/lib/api/handInAttempt.ts
  - id: openwiki-source-04428ac1842f15ccb2087724
    resource: repo://design-tool/lib/api/jsonBody.ts
  - id: openwiki-source-57ece5d50d458a6d7181322b
    resource: repo://design-tool/lib/api/requireSession.ts
  - id: openwiki-source-906e92e31c56d04ba906bff5
    resource: repo://design-tool/lib/api/studentAttempt.ts
  - id: openwiki-source-929501c97b23887035a3cf6c
    resource: repo://design-tool/lib/auth/roles.ts
  - id: openwiki-source-058604f9ab4c0a24b7c380b1
    resource: repo://design-tool/lib/authoring/markupDoc.ts
  - id: openwiki-source-50f162b6a27b8e5830b1b146
    resource: repo://design-tool/lib/items/clientSupport.ts
  - id: openwiki-source-c26f47548cecda97e67e2680
    resource: repo://design-tool/lib/renderer/current.ts
  - id: openwiki-source-b57d7a637fe17780ce4e2ba7
    resource: repo://design-tool/proxy.ts
  - id: openwiki-source-077159b82ecd875b61a989e5
    resource: repo://design-tool/README.md
  - id: openwiki-source-5d0c6a3914851e1627815449
    resource: repo://design-tool/test/markup-golden.test.ts
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-f49bb8280fd2c3b123956bc3
    resource: repo://packages/markup/README.md
  - id: openwiki-source-6498f7660496fa0ab7a55b09
    resource: repo://packages/renderer/src/manifest.ts
  - id: openwiki-source-7a16525164283488edc75071
    resource: repo://packages/schema/README.md
  - id: openwiki-source-2b7e0da1a6cf3001fe2535a2
    resource: repo://packages/schema/src/delivery.ts
  - id: openwiki-source-5ae56aca726867530f882ed3
    resource: repo://packages/schema/src/items.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# System architecture

secure-test is one school district's in-house secure assessment stack. It is published under the MIT license as-is and is not a supported product. The repository has two build systems. The JavaScript side is a bun workspace (`package.json` workspaces: `packages/*` and `design-tool`). The student client is a Swift package, `client/SecureTestCore`, which sits outside the JS workspace.

| Part | What it is | Wiki home |
| --- | --- | --- |
| `design-tool/` | Next.js 16 / React 19 app and REST API. Teachers author, run sittings, monitor, score and export. Drizzle on Postgres. | [design-tool pages](#design-tool-pages) |
| `packages/schema/` | `@secure-test/schema`: the Zod wire formats shared by the server and, by mirror, the client. | [Wire formats](wire-formats.md) |
| `packages/markup/` | `@secure-test/markup`: a parser and serializer for the stored authored-text markup, with a byte-exact round trip. The design tool's rich-text editor reads and writes stored markup through it. The runtime renderers do not depend on it; they are checked against its golden fixtures. | [Markup grammar](markup-grammar.md) |
| `packages/graphing/` | `@secure-test/graphing`: the graphing calculator engine, graph-item answer scoring and stimulus graph rendering. The design tool imports its `server` entry; the client page runs a vendored build. Graph items, stimulus graphs and the calculator are gated to client 2.0.0. | [Graphing overview](../graphing/overview.md) |
| `client/` | macOS AppKit shell around a locked-down `WKWebView`, run inside an Apple `AEAssessmentSession`. Logic lives in the `SecureTestCore` SwiftPM package. | [Client overview](../client/overview.md) |
| `packages/renderer/`, `tools/renderer-sign/` | The signed renderer manifest and its signature verification (TypeScript), and a Secure Enclave signing CLI (Swift). The design tool names a signed renderer in delivery bundles when `RENDERER_DELIVERY=on` and serves its files. The macOS client fetches, verifies and caches it before a secure session starts. | [Signed renderer delivery](../client/signed-renderer.md) |
| `docs/` | Plan, ADRs (`docs/adr/`), one design document per feature (`docs/*-design.md`) and slice trackers. Code comments cite these as "docs/x-design.md, D-n". | Read for rationale, not for current behaviour |
| `poc-b-test-loop/`, `poc-c-classlink-sso/` | Feasibility spikes kept as an empirical record. They are **not maintained**, although `poc-b`'s `items.json` is still parsed by a schema test. | Out of scope |

## Design-tool pages

- [Auth and access](../design-tool/auth-and-access.md): Google OIDC, domain-derived roles, session JWT, the `view < run < edit < own` access ladder, grants, admin and impersonation.
- [Data model](../design-tool/data-model.md): tables, invariants, migrations.
- [Authoring](../design-tool/authoring.md): assessments, items, item sets, import and export, PDF import, static preview and the [interactive student preview](../design-tool/interactive-preview.md).
- [Assessment lifecycle](../design-tool/assessment-lifecycle.md): draft and published status, the publish lock, archive, delete-draft guard and duplicate.
- [Standards alignment](../design-tool/standards-alignment.md): the generated standards catalog, `scheme:code` item tags, the picker API and AI standards suggestion.
- [Storage and assets](../design-tool/storage-and-assets.md): the object-store provider contract, the asset library and drawing-upload object keys.
- [Sittings and attempts](../design-tool/sittings-and-attempts.md): the student plane, covering codes, redeem, attempts, delivery, writes, deadlines, close, peek and events.
- [Scoring and results](../design-tool/scoring-and-results.md): auto, AI and human scoring, score statuses, results and instant feedback.
- [Reporting and packets](../design-tool/reporting-and-packets.md): teacher report views, the printable class work packet and the scoring-corpus run comparison.
- [Feedback release](../design-tool/feedback-release.md): teacher comments on answers and attempts, and the rules that decide which scores and comments reach a student.
- [Integrations](../design-tool/integrations.md): PowerSchool and Schoology gradebook push, Google Docs release, class insights and email or SNS.
- [Accommodations and roster](../design-tool/accommodations-and-roster.md): TIDE and OSPI accommodations, the effective-accommodation rule and the warehouse roster mirror.
- [AI and safeguarding](../design-tool/ai-and-safeguarding.md): provider abstraction, guardrails and hand-in screening.
- [Deployment and observability](../operations/deployment-and-observability.md): Docker, CDK, retention and error capture.
- [Testing](../testing/testing-and-validation.md).

## Trust boundaries

These are the ideas that shape most of the code.

1. **Two wire formats, on purpose** (ADR 0016). `ItemBundleSchema` is the teacher export and share format, and it carries answer keys. `DeliveryBundleSchema` is the student format, and none of its item variants has a field that can hold a key. Match and order options are shuffled and carry per-attempt opaque ids. See [wire formats](wire-formats.md).
2. **Role comes from the verified email domain**, never from a token claim (`lib/auth/roles.ts`, ADR 0017). Login refuses an address that the issuer has not verified, and every later request reads the role back from the session JWT with an exact match. Staff and student sessions are different principals: `requireStaff` and `requireStudent` for their own surfaces, and `requireStudentOrPractice` for the student plane, which staff also reach for practice sittings only. See [auth and access](../design-tool/auth-and-access.md).
3. **Ownership is a ladder, and refusals hide rows.** Teacher routes call `authorizeAssessment`, `authorizeSitting` or `authorizeAttempt` in `lib/api/access.ts`. A row the caller cannot reach answers 404, and so does a missing one. A malformed id answers 400. An admin's implicit ownership reads every row but never satisfies a write. A student route resolves the attempt through `loadOwnAttempt`, which answers 404 unless the attempt belongs to the caller's own student overlay, and a staff principal may act only on practice attempts. See [auth and access](../design-tool/auth-and-access.md).
4. **The client page is a no-origin, fetch-blocked document.** Data leaves only through named `WKScriptMessage` handlers. The client starts a secure session only after the delivery bundle is fetched, the deadline is checked and the served renderer has been verified. A Debug build may fall back to the copy compiled into the app. The served-renderer path is set up by ADR 0018, which is still *Proposed* in the repository. See [client lockdown](../client/lockdown-and-security.md).
5. **Identity data is district-sourced.** Roster rows come from a nightly warehouse extract, and accommodations come from TIDE exports. Neither is edited in the app. See [accommodations and roster](../design-tool/accommodations-and-roster.md).
6. **Request size is bounded before parsing.** API routes do not call `request.json()` directly. They read bodies through `readJsonBody` and related helpers in `lib/api/jsonBody.ts`, each with a named ceiling, and the edge proxy's matcher excludes `/api/` so that bodies are not buffered there. See [request size ceilings](input-limits.md).

## End-to-end lifecycle

```mermaid
sequenceDiagram
    participant T as Teacher browser
    participant D as Design tool API
    participant DB as Postgres
    participant C as macOS client
    participant S as Student
    T->>D: author items, publish, POST /api/test-sessions
    D->>DB: insert test_sessions with 6-char code
    S->>C: sign in with Google, pick sitting or type code
    C->>D: POST /api/auth/exchange, then POST /api/test-sessions/redeem
    D->>DB: resolve roster student and sitting scope
    C->>D: POST /api/attempts, then GET /api/assessments/id/delivery
    D-->>C: DeliveryBundle with effective accommodations and no keys
    C->>D: GET /api/renderer/sha256/file for each signed file
    C->>C: verify renderer, then begin locked session and render page
    loop each answer
        C->>C: write to SQLite spool first
        C->>D: PUT /api/attempts/id/responses/itemId
    end
    C->>D: POST /api/attempts/id/events and GET peek/pending
    S->>C: Finish
    C->>D: POST /api/attempts/id/submit
    D->>DB: status submitted, auto-score, schedule safeguarding screen
    T->>D: results, score with AI, push to gradebook
```

Caption: the normal sitting from authoring to hand-in. The routes named are real handlers under `design-tool/app/api/`. The renderer fetch happens after the bundle arrives and before the secure session begins.

## Where each concern lives

- **HTTP surface.** Route handlers are in `design-tool/app/api/**/route.ts`. They are thin, and policy lives in `lib/api/*`. The teacher UI is in `design-tool/app/dashboard/**`, `app/admin/**` and `components/`. Server actions are in `app/actions/` (`renderContent`, `translateMath`).
- **Edge gate.** `design-tool/proxy.ts` (the Next 16 name for middleware) mints an `x-request-id` for each request its matcher covers and redirects signed-in non-staff users away from `/dashboard` and `/admin`. Its matcher excludes `/api/`, so API routes authenticate themselves and read the request id where they need it.
- **Database.** `design-tool/db/schema.ts` is a single file that defines about 45 tables. Migrations are `db/migrations/*.sql` (drizzle-kit, numbered `00NN_*`), applied by `db/migrate.ts`.
- **Cross-cutting provider seams.** Each has a mock default and a real provider selected by environment: AI (`lib/ai`), storage (`lib/storage`), guardrail (`lib/safeguarding`), email (`lib/email`), notify (`lib/notify`) and the roster source (`lib/roster/syncHandler.ts`).
- **Client structure.** `SecureTestCore` holds the lockdown lifecycle behind a `Session` protocol, so the state machine can be tested with `swift test` without a district-provisioned Mac. `AssessmentLockdown.swift` holds the protocol and state machine, and `client/SecureTest/RealLockdownSession.swift` adapts the real `AEAssessmentSession` to it. The offline answer spool is `ResponseSpool.swift`.

## Focused tests

- `design-tool/test/delivery-api.test.ts` covers the student delivery route, including the renderer field and the `RENDERER_DELIVERY` gate.
- `design-tool/test/markup-golden.test.ts` runs the markup golden fixtures against the server renderer and the client's `renderer.js`.
- `packages/schema/test/delivery.test.ts` checks the student wire format. `packages/renderer/test/manifest.test.ts` and `verify.test.ts` cover the signed manifest.

## Stale or misleading existing docs

- `design-tool/README.md` describes "Current state (through Slice 34)" and "Seven tables". The schema now defines about 45 tables, and the feature set goes well beyond slice 34. Treat that README as history and prefer source and this wiki.
- `packages/schema/README.md` says only single-select multiple choice exists. `ItemSchema` is a discriminated union of eleven item types, and `DeliveryItemSchema` covers the same eleven.
- `docs/design-tool-plan.md` describes an AWS Lambda, API Gateway and ClassLink target architecture. The build is Next.js on ECS Fargate (ADR 0014) with Google identity (ADR 0017). It has no live-thumbnail capture: AAC redacts the assessment window, so peek renders in-process instead.
