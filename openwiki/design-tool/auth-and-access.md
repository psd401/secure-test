---
type: Subsystem Reference
title: Authentication, roles and the access ladder
description: Google OIDC sign-in, domain-derived staff/student roles, the HS256 session JWT (cookie or bearer), proxy.ts edge gating, route guards, the view/run/score/edit/own access ladder with grants, proctor access, co-teacher acceptance, admin and impersonation.
tags: [auth, oidc, authorization, access-control, security]
openwiki:
  roles: [architecture, domain]
  change_kinds: [security, lifecycle, public-api]
  source_paths:
    - design-tool/proxy.ts
    - design-tool/lib/auth/roles.ts
    - design-tool/lib/auth/identity.ts
    - design-tool/lib/auth/session.ts
    - design-tool/lib/auth/verifyIdToken.ts
    - design-tool/lib/api/requireSession.ts
    - design-tool/lib/api/access.ts
    - design-tool/lib/api/accessLevels.ts
    - design-tool/lib/api/grants.ts
    - design-tool/lib/auth/admin.ts
    - design-tool/lib/api/impersonation.ts
    - design-tool/app/api/auth/exchange/route.ts
    - design-tool/app/api/auth/callback/route.ts
    - design-tool/app/api/grants/route.ts
    - design-tool/app/api/assessments/[id]/grants/route.ts
    - design-tool/app/api/assessments/[id]/grants/accept/route.ts
    - design-tool/app/api/admin/impersonate/route.ts
    - design-tool/app/api/admin/impersonate/stop/route.ts
  symbols: [roleForEmail, mapRole, sessionFromIdTokenClaims, isScannerProbe, refuseUnactionablePost, proxy, requireStaff, requireStudent, requireStudentOrPractice, authorizeAssessment, authorizeSitting, authorizeAttempt, authorizeProctorAssessment, levelSatisfies, AccessIntent, loadActiveGrants, grantedLevel, effectiveLevel, validateGrantRequest, acceptAssessmentGrant, isAdmin, isImpersonating, checkImpersonationTarget, resolveTargetSub, healAssessmentOwnerEmail]
  test_paths:
    - design-tool/test/auth-roles.test.ts
    - design-tool/test/auth-identity.test.ts
    - design-tool/test/auth-role-enforcement.test.ts
    - design-tool/test/auth-bearer.test.ts
    - design-tool/test/auth-exchange-route.test.ts
    - design-tool/test/oauth-flow.test.ts
    - design-tool/test/safe-next.test.ts
    - design-tool/test/access-enforcement.test.ts
    - design-tool/test/access-grants.test.ts
    - design-tool/test/grants-api.test.ts
    - design-tool/test/grants-suggestions-route.test.ts
    - design-tool/test/impersonation-api.test.ts
    - design-tool/test/admin.test.ts
    - design-tool/test/assessment-assets.test.ts
    - design-tool/test/practice-sitting.test.ts
    - design-tool/test/competency-proctor.test.ts
    - design-tool/test/coteach-accommodations.test.ts
    - design-tool/test/owner-email-heal.test.ts
    - design-tool/test/proxy-scanner-probe.test.ts
  invariants:
    - Role is derived from the verified email domain at login and read back from the signed session; no token role claim is trusted.
    - Every cross-owner refusal on an authorize* helper is a 404, never a 403; a malformed id is a 400.
    - A grant only counts while revoked_at is null, starts_at <= now and ends_at is null or in the future; school-scope grants are stored but never resolved.
    - An admin resolves own via "admin" on reads only; a write that resolved only through the admin list is refused with the same 404, and an impersonated session is never an admin.
    - proxy.ts gates pages under /dashboard and /admin only; API routes are not covered by the proxy and each route calls its own guard.
  validation_commands: ["cd design-tool && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_test bun test test/access-enforcement.test.ts test/auth-roles.test.ts"]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-4e38cb573dbcc971a6c901df
    resource: repo://design-tool/app/api/admin/impersonate/route.ts
  - id: openwiki-source-36aabbdee78f5b99cd987ba8
    resource: repo://design-tool/app/api/admin/impersonate/stop/route.ts
  - id: openwiki-source-52c72b58de5dc4104cd03390
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/grants/%5BgrantId%5D/route.ts
  - id: openwiki-source-0c8b5d196d745e1760d43a1c
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/grants/accept/route.ts
  - id: openwiki-source-1bb031b82393de830a830e1a
    resource: repo://design-tool/app/api/assessments/%5Bid%5D/grants/route.ts
  - id: openwiki-source-a3a5ef8b5afcd8636cdc28a4
    resource: repo://design-tool/app/api/auth/callback/route.ts
  - id: openwiki-source-1293fbd4c37fe1ba58fa491b
    resource: repo://design-tool/app/api/auth/exchange/route.ts
  - id: openwiki-source-0858f370a4a30b2fad8cc694
    resource: repo://design-tool/app/api/grants/route.ts
  - id: openwiki-source-c7e95a59c9d08a79ef4143c9
    resource: repo://design-tool/lib/accommodations/coTeacherRecords.ts
  - id: openwiki-source-247c2d776a1e062df6e23784
    resource: repo://design-tool/lib/api/access.ts
  - id: openwiki-source-dea397c1502828d6ac2573ee
    resource: repo://design-tool/lib/api/accessLevels.ts
  - id: openwiki-source-a3748b7b9db0f06c6efae8dc
    resource: repo://design-tool/lib/api/grants.ts
  - id: openwiki-source-5b085d3d2a276a0330ed8b98
    resource: repo://design-tool/lib/api/impersonation.ts
  - id: openwiki-source-57ece5d50d458a6d7181322b
    resource: repo://design-tool/lib/api/requireSession.ts
  - id: openwiki-source-db3b5f1fb2473e082a91dd2b
    resource: repo://design-tool/lib/auth/admin.ts
  - id: openwiki-source-54b7f98ccbad4dc0e842726e
    resource: repo://design-tool/lib/auth/identity.ts
  - id: openwiki-source-929501c97b23887035a3cf6c
    resource: repo://design-tool/lib/auth/roles.ts
  - id: openwiki-source-840a63c81ddb5ea73af33d98
    resource: repo://design-tool/lib/auth/session.ts
  - id: openwiki-source-b57d7a637fe17780ce4e2ba7
    resource: repo://design-tool/proxy.ts
  - id: openwiki-source-259cc77b410dbfb3a629914d
    resource: repo://design-tool/test/access-enforcement.test.ts
  - id: openwiki-source-e0a2075d3b5c85a832de06dd
    resource: repo://design-tool/test/access-grants.test.ts
  - id: openwiki-source-2ab6a3384b5ad50d5dbd1ba4
    resource: repo://design-tool/test/admin.test.ts
  - id: openwiki-source-63bd12265c5f154e7d732dbb
    resource: repo://design-tool/test/auth-exchange-route.test.ts
  - id: openwiki-source-3787c2de318db7bd5d8c764c
    resource: repo://design-tool/test/auth-role-enforcement.test.ts
  - id: openwiki-source-d308bf60d219f8a39b8f0387
    resource: repo://design-tool/test/competency-proctor.test.ts
  - id: openwiki-source-e0904c6648816d548079365a
    resource: repo://design-tool/test/coteach-accommodations.test.ts
  - id: openwiki-source-277b8ce316ce9a75fba93f25
    resource: repo://design-tool/test/impersonation-api.test.ts
  - id: openwiki-source-af8d473670db9550ccbbd288
    resource: repo://design-tool/test/owner-email-heal.test.ts
  - id: openwiki-source-f690d382fc771246cac693f9
    resource: repo://design-tool/test/proxy-scanner-probe.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# Authentication, roles and the access ladder

Consult this page when touching sign-in, any `requireX` guard, ownership checks on a route, sharing and co-teaching, proctor assignments, admin or "act as" features. Student-plane identity (matching a login to a roster row) is a separate step documented in [sittings and attempts](sittings-and-attempts.md) and [accommodations and roster](accommodations-and-roster.md).

## Sign-in (ADR 0017: Google Workspace, not ClassLink)

Two entrances mint the **same** session JWT:

| Entrance | Route | Used by |
| --- | --- | --- |
| Browser OIDC + PKCE | `GET /api/auth/start` → IdP → `GET /api/auth/callback` | Teachers on the web. PKCE state lives in a signed `secure-test-pkce` cookie (ADR 0004; `lib/auth/pkce*.ts`), and `safeNext.ts` guards `?next=`. The callback mints a session only for a staff principal. A student account is sent to `/login?error=student_account` and gets no cookie (SEC-01, security audit 2026-10-24); students authenticate through the client's bearer exchange. |
| Token exchange | `POST /api/auth/exchange` (body `id_token`) | The macOS client, which runs its own Google PKCE flow (`GoogleSignIn.swift`) and sends the id_token. The response always includes `session_token` for any allowed principal. The route sets no browser cookie in normal operation (security scan F55); the only cookie path is the non-production `ALLOW_TEST_ISSUER` setup, which sets one for staff only. |

Both end in `sessionFromIdTokenClaims` (`lib/auth/identity.ts`). It requires `sub`, lowercases `email`, requires `email_verified` (a boolean `true` or the string `"true"`), then calls `roleForEmail` (`lib/auth/roles.ts`). `STAFF_DOMAINS = ["psd401.net"]` and `STUDENT_DOMAINS = ["edtools.psd401.net"]`; anything else, or an unverified address, results in `account_not_allowed` and no session. The `hd` claim is only compared and logged when it disagrees with the email domain; it is not used for the decision. `emailDomain` rejects strings with more than one `@`, which blocks allow-list smuggling.

Token verification (`verifyIdToken.ts`) requires an explicit audience (`resolveExpectedAudience`: `OIDC_AUDIENCE` or `OIDC_CLIENT_ID`, comma-separated so both web and native client ids work). On the exchange route, a student token minted for the web client id is refused with 403 `student_account` when the audience list also names another (native) client (security scan F22).

The `ALLOW_TEST_ISSUER=1` escape hatch on `/api/auth/exchange` (caller names its own issuer and JWKS) is server-only, ignored when `NODE_ENV=production`, and the route returns 500 if the variable is set in production. Never weaken this.

**Session**: HS256 JWT, issuer `secure-test/design-tool`, 8-hour TTL, signed with `DESIGN_TOOL_SESSION_SECRET` (`lib/auth/session.ts`). Payload: `sub`, `role`, `email`, `hd`, and, for impersonation only, `actor_sub` and `actor_email`. The cookie `secure-test-session` is httpOnly, lax and secure in production, and it is used by the web dashboard. The native client sends the same token as `Authorization: Bearer`. `readSession()` in `lib/api/requireSession.ts` checks the bearer first and does **not** fall through to the cookie when a bearer is present but invalid.

On each request the role is read back through `mapRole`, which accepts only the exact strings `staff` and `student`. Pre-slice-77 sessions that carry ClassLink titles are denied and must sign in again.

## Edge gate: `proxy.ts`

`proxy.ts` runs before any page. Its matcher covers every path except `/api/…`, Next's static output, the public icons and fonts.

- **Request id.** Every matched request gets an `x-request-id`, which is set on the request and echoed on the response.
- **Scanner probes.** WordPress and PHP paths (`/wp-admin`, `/wp-content`, `/wp-includes`, `/wp-json`, any `*.php`) get an empty 404 before Next's route handling. This app has no such routes, so no real request changes.
- **Unactionable multipart POSTs.** A multipart POST with no `next-action` header and no `$ACTION_ID_` or `$ACTION_REF_` field gets a 400 before the renderer (F29).
- **Protected prefixes.** `/dashboard` and `/admin` (and their sub-paths) require a verified session cookie with the staff role. No cookie redirects to `/login?next=…`. A valid student session redirects to `/login?error=student_account`, which is outside the matcher so it does not loop. An invalid or expired token redirects to login.
- **Missing secret.** If `DESIGN_TOOL_SESSION_SECRET` is unset, the proxy answers with a hand-written 500 page (`misconfiguredPage`), which deliberately does not depend on the React tree.

The proxy checks only the principal's kind at the edge. It never checks ownership. Because `/api/…` is outside its matcher, every API route calls its own guard.

## Route guards

`lib/api/requireSession.ts` provides the guards that every API route uses:

- `requireStaff()` for teacher surfaces.
- `requireStudent()` for student-plane routes that take only students.
- `requireStudentOrPractice()` for the student plane, which also admits a staff principal. A staff principal can reach only a practice sitting that names their own sub (see [sittings](sittings-and-attempts.md)).
- `requireSession()` for any principal. Prefer the role-specific guards; reaching for this one by default is how the role check gets skipped.
- `readStaffSessionFromCookies()` in `lib/auth/session.ts` is the second layer for server components and server actions, which do not reliably inherit the proxy matcher.

A missing or invalid session returns 401 `unauthenticated`. A valid session of the wrong kind returns 403 `forbidden`. A 403 is used instead of 401 so a client does not loop trying to re-authenticate.

`requireStudentOrPractice()` also checks the `X-SecureTest-Version` header against `MIN_STUDENT_PLANE_CLIENT_VERSION` (2.0.0) and answers 409 `client_update_required` when the header is missing or older. The header is not proof of client identity, since anyone holding a session can send it; it closes the plain-browser path. The one request a shipped client sends without the header, the local drawing-upload PUT, passes `versionHeaderOptional`.

Guards answer only whether the principal is the right kind. Every teacher route then calls an `authorize*` helper for the row.

```mermaid
flowchart TD
  R[Route handler] --> G{requireX: session and role}
  G -- no session --> U["401 unauthenticated"]
  G -- wrong kind --> F["403 forbidden"]
  G -- ok --> A{authorize helper: resolve level}
  A -- owner --> L1["own via owner"]
  A -- admin list --> L2["own via admin"]
  A -- live grant --> L3["highest grant level"]
  A -- none --> N["404 not_found"]
  L1 --> C{level satisfies need and not admin write}
  L2 --> C
  L3 --> C
  C -- yes --> OK[Route proceeds]
  C -- no --> N
```

## The access ladder

`AccessLevel` is `view < run < score < edit < own` (`lib/api/accessLevels.ts`, re-exported from `lib/api/access.ts`; the split avoids an import cycle with `grants.ts`):

| Level | Allows |
| --- | --- |
| `view` | Results, monitor and print in read-only form, the work packet, the assessment page, export and preview. Every level above `view` also includes it, so a `run` or `score` grantee also reads results. |
| `run` | Sittings, monitor actions, hand in, extend and let back in. |
| `score` | `run`, plus the review queue and every scoring action (manual, per-criterion and AI scores, feedback). Not items or settings. A `score` grant must carry a future end date, or it is refused. |
| `edit` | Items, settings, publish, pass back and release. |
| `own` | Share, archive, delete and grant. Only an owner or an admin can hold `own` through a grant, and only an admin can create an `own` grant. |

`authorizeAssessment(db, session, id, need, intent)` is the entry point for an assessment. `authorizeSitting` and `authorizeAttempt` authorize **through their assessment**; `test_sessions.owner_sub` is provenance, not permission. The student, rubric and asset variants resolve only the owner or an admin, because per-teacher tables are not reachable through assessment grants.

Resolution order in `grants.effectiveLevel`: owner → `own` via `"owner"`; admin → `own` via `"admin"`; otherwise the highest live grant. Each success carries `via` (`owner`, `grant`, `admin` or `proctor`) and the grant `scope`. Every refusal is `404 not_found`, and a malformed id is `400 invalid_id`, so ids cannot be probed.

**Read and write intent (SEC-03, security audit 2026-10-24).** Every `authorize*` and `page*` helper takes a required `intent: "read" | "write"` (`AccessIntent` in `lib/api/accessLevels.ts`). An admin resolves `own` via `"admin"` on every row, which is right for reads. A `write` that resolved only through `"admin"` is refused with the same 404 (`admitted()` in `lib/api/access.ts`). An admin therefore changes another teacher's row only by acting as that teacher, where the resolution is `"owner"` and the act is recorded in `impersonation_sessions`. Adding a route means passing the intent explicitly, because the compiler checks every call site.

## Grants and co-teacher access

Grants live in `access_grants` (`lib/api/grants.ts`). They are keyed on **email**, because a substitute may not have signed in yet.

- **Scopes.** `assessment` (by assessment id) and `teacher` (by the assessment owner's email, through the denormalised `assessments.owner_email`). An assessment whose `owner_email` is NULL resolves no teacher-scope grant; see the OE-1 entry under [co-teacher gaps](#co-teacher-gaps). `school` is stored but never resolved, and a test pins that it confers nothing (D-7).
- **Liveness.** A grant counts only while `revoked_at` is null, `starts_at <= now()` and `ends_at` is null or later than now. This is evaluated in SQL inside `loadActiveGrants`, so application code cannot forget it. `ends_at` is exclusive.
- **Resolution.** `loadActiveGrants` is one query per request and folds the live grants into two maps. `grantedLevel` is pure, so a list page resolves fifty rows with one query (`visibleAssessments.ts`). When both scopes match, the higher level wins, and on a tie the `assessment` scope is reported.
- **Substitute meaning.** A `teacher`-scoped grant means a substitute. Sittings the grantee starts stay the granting teacher's (`created_by_sub` records the caller).

Creation paths:

- **Owner, on one assessment.** `POST /api/assessments/[id]/grants` requires `own` with `intent: "write"`, so an admin acting through the admin list cannot use it. The scope is fixed to the assessment and the body cannot change it. `validateGrantRequest` refuses a grantee that is not a staff address, a self-grant, an `own` grant from a non-admin, and a `score` grant without a future end. A second live grant on the same scope returns 409 `already_granted`, because the partial unique index is the arbiter under concurrent requests. Share email is sent afterwards on a best-effort basis.
- **Admin, any scope.** `/api/grants` returns 404 to a non-admin so its existence is not leaked. It can list grants by grantee or by scope, and create them. `POST` refuses `teacher` scope with 400 `teacher_scope_disabled` (added 2026-11-26): a `run` grant on a teacher would open that teacher's results, and the covering path is not built. Grants already in the table still resolve. `school` grants can be stored but confer nothing.
- **Revoke.** `DELETE /api/assessments/[id]/grants/[grantId]` requires `own` with write intent. It is a soft revoke, and it is scoped to the assessment inside the update, so an owner cannot revoke another assessment's grant by id. Revoking a grant that is not live returns 404.
- **Suggestions.** `GET /api/assessments/[id]/grants/suggestions` requires `own`, because the list describes the owner's roster, not the caller's (test: `grants-suggestions-route.test.ts`).

`assessment_shares` (`lib/api/shares.ts`) is different: it uses **copy semantics**. The recipient accepts and gets an independent import of a lossless export, and no access is shared afterwards. `lib/roster/coTeachers.ts` (`coTeachersOf`) only *suggests* co-teachers from current roster sections, read-only. Writing an `access_grants` row is always an explicit owner act.

**Acceptance (design note D-2 acceptance, migration 0077 `accepted_at`).** An `assessment` grant opens the test at its level as soon as it is made. It makes the grantee a **co-teacher**, with their class periods, class lists and records shared with the owner, only once the grantee accepts it. `POST /api/assessments/[id]/grants/accept` acts on the caller's own email only. It is refused with 403 `not_while_acting_as` during an act-as session, because consent belongs to the grantee. It returns 404 when the caller has no live grant on that assessment, and it is idempotent: accepting twice keeps the first time. `coTeacherRecords.ts` and `sharedRecords.ts` count only accepted grants. There is no backfill, so existing co-teach grants stayed pending until their grantee pressed Accept (`test/coteach-accommodations.test.ts`).

A roster co-teacher (`coTeachersOf`) needs no grant to be a co-teacher, and their records still apply at delivery. The "New" mark for grantees is a separate thing: each grant has a `seen_at` column (migration `0048_access_grant_seen`), and the grantee's home list shows "New" for live assessment-scope grants whose `seen_at` is still null (`unseenAssessmentGrantIds`). Opening the assessment clears it (`markAssessmentGrantSeen`). The share and notification side is in [authoring](authoring.md).

## Admin, impersonation and assessment staff

**System admin is a configuration list, not a role.** `ADMIN_EMAILS` (comma-separated, `lib/auth/admin.ts`) is parsed once and memoised on the raw value. `isAdmin(session)` checks the session's verified email against it. An admin is still staff for `requireStaff()`; the admin list widens only the ownership check, as described above. A session with no email is never an admin.

**An impersonated session is never an admin.** `isAdmin` returns false while `actor_sub` is set. An act-as session therefore sees what the target teacher sees, cannot reach admin surfaces, and cannot chain a second impersonation.

**Assessment staff is a second list.** `COMPETENCY_ADMIN_EMAILS` gates the competency surfaces through `isCompetencyAdmin`. It is not an extension of `ADMIN_EMAILS` and grants no admin reads.

**Start an act-as.** `POST /api/admin/impersonate` requires staff. A non-admin, or an already-impersonated session, gets 404 with no body hint, so the surface's existence is not revealed. The body's email is normalised and checked with `checkImpersonationTarget`:

- It must be a staff address by the same domain rule that decides logins.
- It must not be the caller's own address (`self`).
- Anything else that is not a valid address is a 404 `not_staff`, and a missing or non-string email is a 400.

`resolveTargetSub` maps the address to a Google `sub` through the target's newest assessment `owner_email`, falling back to their newest sitting. If neither exists the route answers 404 `no_account_rows`. The route then writes one `impersonation_sessions` row and mints a session for the target's `sub`, `email` and `role: "staff"`, with `actor_sub` and `actor_email` set to the admin. The TTL is the normal 8 hours.

**Stop an act-as.** `POST /api/admin/impersonate/stop` is gated on the session carrying `actor_*`, not on `isAdmin`, because the principal there is the target. A session with no actor gets 404. The route closes the newest open audit row for that actor and target pair (`closeImpersonation`), mints a fresh admin session from the actor claims, and answers with a 303 redirect to `/dashboard`. A Stop with no open row still restores the admin's session.

**Admin writes.** Outside impersonation, an admin's writes are limited to the admin surface. Anything that changes a teacher's row must go through act-as, so the audit trail names one path.

**Proctor access (competency assignments).** A live competency assignment that names the caller as proctor acts as `run` for that one student, but only on district-scope assessments. The `"proctor"` via value reaches three doors: sitting creation (`authorizeProctorAssessment`, where the caller must still check each listed student), a sitting the proctor started while they still proctor someone on it (`authorizeSitting`), and an attempt whose student they currently proctor (`authorizeAttempt`). It never reaches `authorizeAssessment`, so results, the review queue, the editor and assessment-wide lists stay closed (`test/competency-proctor.test.ts`).

## Co-teacher gaps

The co-teacher follow-ups from 2026-09-22 were tracked in `docs/coteacher-gaps-2026-10-design.md` (2026-10-15). Its Progress section records what is now built. The items below are the current state of each finding, from source. Hand-run rows with a second staff account were not written, so the behaviour is verified by tests and code reading only.

- **Owner images for co-teachers (G-1, built 2026-10-16).** `GET /api/assessments/[id]/assets/[assetId]` is authorised by `authorizeAssessmentAsset` (`lib/api/access.ts`). A caller with `view` on the assessment sees an asset only when it belongs to the assessment's owner and the assessment references it. The owner, or an admin, is admitted without the reference check so the editor's live preview works. The owner's `GET /api/assets/[id]` is unchanged and still requires `own` ([storage and assets](storage-and-assets.md#assets)). Test: `test/assessment-assets.test.ts`.
- **Work packet admits any `view` principal (G-3, wording fixed 2026-10-18).** `/dashboard/[id]/results/work` checks `pageAssessment(…, "view", "read")`, so a co-teacher or admin can print student work. The access model allows this, and the page comments and the FERPA note were corrected to say so ([reporting and packets](reporting-and-packets.md)).
- **Co-teacher sittings with no section (G-2, built 2026-10-18).** `buildResults` in `lib/scoring/results.ts` looks an unscoped sitting's student up in that sitting owner's current sections (`coTeacherSittingOwners`) before the assessment owner's. Section labels, the section filter, the work packet and the queue then agree. Regression case: `test/co-teacher-tenant.test.ts`.
- **One open practice sitting per teacher (G-4, built 2026-10-18).** `POST /api/test-sessions` with `kind: practice` answers 409 `sitting_already_open` (with the existing `code` and `test_session_id`) when the caller already has one open on the assessment. `findOpenPracticeSitting` in `lib/api/testSessions.ts` does the lookup. No migration was needed. Test: `test/practice-sitting.test.ts`. See [sittings and attempts](sittings-and-attempts.md#vocabulary).
- **Email case in section lookups (G-5, closed without change).** The importer lower-cases and trims `roster_students.email` and `roster_section_teachers.teacher_email` (`optionalEmail` in `lib/roster/extract.ts`), so the exact comparisons in `sectionsCurrentlyTaughtBy` and `studentsInTeachersSections` are safe for normalised callers. Pinned by `test/roster-extract.test.ts`.
- **Owner email on assessments (OE-1, hotfix 2026-10-23).** `assessments.owner_email` is what teacher-scope grants and the roster co-teacher suggestions resolve through. Before the fix, the New assessment server action (`app/dashboard/new/actions.ts`) did not write it, so those assessments resolved nothing. The action now writes the creator's normalised email. `healAssessmentOwnerEmail` (`lib/api/grants.ts`, called from `app/dashboard/[id]/page.tsx`) fills a NULL value only when the owner opens the assessment from their own session. It never runs for an act-as session, never overwrites a value, and never runs for anyone else. Migration `0062_owner_email_backfill.sql` fills the remaining rows from the owner's own other assessments, or else from sittings they started (never a co-teacher's sitting). Test: `test/owner-email-heal.test.ts`.
- **Open: a co-teacher's inserted image belongs to the co-teacher (G-6, recorded only).** The editor's Image picker lists the caller's own images. An edit-level co-teacher who inserts a picture therefore references an asset the owner does not own. Students, the owner and the preview then see "[image not found]". Fixing it is an access decision (list the owner's images for grantees, or land uploads under the owner), so it is not built.
- **Open: a `run` grant reads results (design gap 1, 2026-11-26).** The design note's planned "Monitor only" refinement for substitutes is not enforced. Results and the work packet ask only for `view`, which every level includes, so any assessment-scope grant above `view` also reaches results. This is one reason `teacher` scope creation is refused at the API.

## Change recipes

- **New teacher route**: call `requireStaff()`, then `authorizeAssessment(db, session, id, level, intent)` with the *lowest* level that fits the table above. Return its `response` unchanged. Never compare `owner_sub` inline; `test/access-enforcement.test.ts` enumerates every route on disk and fails on an inline owner comparison or an unclassified route.
- **New student route**: `requireStudentOrPractice()` → `loadOwnAttempt` (404 on mismatch). Add the closed-sitting and deadline guards if it writes ([sittings](sittings-and-attempts.md)).
- **New access level or scope**: touch `accessLevels.ts`, `grants.ts` (`RESOLVED_SCOPES`, `GrantLevelSchema`, `validateGrantRequest`), the `access_grants` CHECK constraints in `db/schema.ts` with a migration, and `visibleAssessments.ts`. Add a stored-but-inert test if the arm is not live.
- **New allowed email domain**: `STAFF_DOMAINS` or `STUDENT_DOMAINS` only; update `auth-roles.test.ts`.

## Escalate / don't do

- Do not read `.env*` for secrets. The required environment names are `DATABASE_URL`, `DESIGN_TOOL_SESSION_SECRET`, `OIDC_ISSUER` and `OIDC_CLIENT_ID`, with optional `DESIGN_TOOL_PKCE_SECRET`, `DESIGN_TOOL_DELIVERY_SECRET`, `OIDC_CLIENT_SECRET`, `OIDC_AUDIENCE`, `ADMIN_EMAILS` and `COMPETENCY_ADMIN_EMAILS`.
- Role or ownership model changes warrant the broader `access-enforcement` and `auth-role-enforcement` suites, not just unit tests.
- Do not widen `teacher` grant creation through `/api/grants` without building the covering path the design note describes.

Related: [data model](data-model.md) (`access_grants`, `impersonation_sessions`), [architecture overview](../architecture/overview.md), [deployment](../operations/deployment-and-observability.md) for secrets in ECS.
