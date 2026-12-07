---
type: Subsystem Reference
title: Storage providers, assets and upload bytes
description: The design tool's StorageProvider contract (local-fs for development, S3 with create-only presigned direct uploads in production), how the active provider is chosen by STORAGE_PROVIDER while each row keeps the provider that wrote it, the owner-scoped asset library and its safe serving headers, drawing-upload slots with their key layout, cap and settle rules, and the best-effort deletes that retention relies on.
tags: [storage, assets, uploads, s3, local-fs, presigned-urls, retention]
openwiki:
  roles: [architecture, integration, operations]
  change_kinds: [persistence, integration, extension-seam]
  source_paths:
    - design-tool/lib/storage/types.ts
    - design-tool/lib/storage/provider.ts
    - design-tool/lib/storage/localFsProvider.ts
    - design-tool/lib/storage/s3Provider.ts
    - design-tool/lib/api/responseUploads.ts
    - design-tool/lib/api/uploads.ts
    - design-tool/lib/api/deleteAttempt.ts
    - design-tool/app/api/assets/[id]/route.ts
    - design-tool/app/api/uploads/image/route.ts
    - design-tool/app/api/assessments/[id]/assets/[assetId]/route.ts
    - design-tool/app/api/attempts/[attemptId]/responses/[itemId]/route.ts
    - design-tool/app/api/attempts/[attemptId]/responses/[itemId]/upload-url/route.ts
    - design-tool/app/api/attempts/[attemptId]/responses/[itemId]/upload/route.ts
    - design-tool/lib/api/access.ts
    - design-tool/lib/assets/assessmentAssets.ts
    - design-tool/lib/items/extractAssetRefs.ts
    - design-tool/infra/lambda/deleteStoredUpload.ts
    - design-tool/db/schema.ts
  symbols: [StorageProvider, PresignedUpload, getStorageProvider, getStorageProviderById, localFsProvider, s3Provider, presignPutParams, registerUpload, settlePendingUpload, pruneSupersededUploads, reclaimExpiredSlots, MAX_OPEN_UPLOAD_SLOTS, ALLOWED_IMAGE_MIME_TYPES, sha256Hex, authorizeAssessmentAsset, extractAssetRefs, extractAssetRefsFromMany, assetRefsInContent, deleteAttemptRecord, createS3UploadDeleter]
  test_paths:
    - design-tool/test/storage-provider.test.ts
    - design-tool/test/s3-provider.test.ts
    - design-tool/test/s3-presign-create-only.test.ts
    - design-tool/test/uploads-api.test.ts
    - design-tool/test/response-uploads-api.test.ts
    - design-tool/test/delete-stored-upload.test.ts
    - design-tool/test/practice-sweep-asset-delete.test.ts
    - design-tool/test/extract-asset-refs.test.ts
    - design-tool/test/assessment-assets.test.ts
  invariants:
    - Reads and deletes route by the storage_provider persisted on each row, so changing STORAGE_PROVIDER never strands existing bytes.
    - A drawing upload slot is minted by the server with a key under responses/ scoped to one (attempt, item); the client never chooses the key.
    - The size cap is enforced before a presigned URL exists, because an S3 presigned PUT cannot enforce a maximum afterwards.
    - A presigned drawing PUT is create-only: If-None-Match is signed into the URL, so a second write to the same key is refused by S3.
    - Accepted asset uploads are raster images only (png, jpeg, gif, webp), so the inline-served asset bytes are never SVG.
    - Storage deletes are best-effort; the database row is authoritative for access.
  validation_commands:
    - cd design-tool && bun test test/storage-provider.test.ts test/s3-provider.test.ts test/s3-presign-create-only.test.ts
verified:
  - by: openwiki/0.9.0
    at: 2026-12-07T08:03:27.802Z
sources:
  - id: openwiki-source-2ae59889752973ecda27f031
    resource: repo://design-tool/app/api/assets/%5Bid%5D/route.ts
  - id: openwiki-source-d130a102db0bb4494668e98d
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/responses/%5BitemId%5D/route.ts
  - id: openwiki-source-f62b676f227ae5d742f604a4
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/responses/%5BitemId%5D/upload-url/route.ts
  - id: openwiki-source-2be376d88bbde66a0def1c36
    resource: repo://design-tool/app/api/attempts/%5BattemptId%5D/responses/%5BitemId%5D/upload/route.ts
  - id: openwiki-source-6c945776e3cc2d2fe2d8200e
    resource: repo://design-tool/app/api/uploads/image/route.ts
  - id: openwiki-source-8f31aca9dd6f315657e14763
    resource: repo://design-tool/db/schema.ts
  - id: openwiki-source-7a8f0df92a038342227a09e3
    resource: repo://design-tool/infra/lambda/deleteStoredUpload.ts
  - id: openwiki-source-44f51dee792fa2a3b5eecf90
    resource: repo://design-tool/infra/lib/app-service.ts
  - id: openwiki-source-247c2d776a1e062df6e23784
    resource: repo://design-tool/lib/api/access.ts
  - id: openwiki-source-22f07f75131e32baf7918740
    resource: repo://design-tool/lib/api/deleteAttempt.ts
  - id: openwiki-source-dea663ff0788dd327816db57
    resource: repo://design-tool/lib/api/responseUploads.ts
  - id: openwiki-source-c41f68349d24b9954d6b869b
    resource: repo://design-tool/lib/api/uploads.ts
  - id: openwiki-source-9359d7540d8b3f07f21a6e67
    resource: repo://design-tool/lib/assets/assessmentAssets.ts
  - id: openwiki-source-e7eca8b960b3989837098d8c
    resource: repo://design-tool/lib/assets/assetResponse.ts
  - id: openwiki-source-bbb8e99eeee088b4b33808bd
    resource: repo://design-tool/lib/items/extractAssetRefs.ts
  - id: openwiki-source-7f25e9105ce8f1ce8ffa6698
    resource: repo://design-tool/lib/storage/provider.ts
  - id: openwiki-source-07075f4968bc5d0d70af2b66
    resource: repo://design-tool/lib/storage/s3Provider.ts
  - id: openwiki-source-54daa7d51cad0026df241cf1
    resource: repo://design-tool/lib/storage/types.ts
  - id: openwiki-source-b7f6327c0b13745a79f2a047
    resource: repo://design-tool/test/response-uploads-api.test.ts
  - id: openwiki-source-f1e4dcff25ab89fc144c5872
    resource: repo://design-tool/test/s3-presign-create-only.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-07T08:03:27.802Z" }
---

# Storage providers, assets and upload bytes

The design tool keeps binary content in an object store behind one small interface. Three kinds of content use it: the image and PDF assets that teachers attach to items, the bundled asset bytes in an export, and the photos or scans a student submits for a drawing item. Postgres holds the metadata and the access rules; the provider holds only bytes.

Consult this page when changing where bytes are stored, how uploads are signed or served, or any delete path. The attempt-side drawing flow (slot, PUT, completion) is described in [sittings and attempts](sittings-and-attempts.md#drawing-uploads); this page owns the provider contract, the upload-slot rules and the object layout beneath it.

## The provider contract

`StorageProvider` (`lib/storage/types.ts`) has a stable `id` that is persisted in a row, plus `put`, `get` and `delete` by storage key. Two methods are optional:

- `presignPut`: returns a `PresignedUpload` (`url`, `headers`, `direct`, `expires_at`). Only S3 implements it. A provider without it makes the upload-URL route hand back a URL on the app's own upload route instead (`direct: false`).
- `head`: reports the stored size, or `null` if nothing is there. It lets the server settle a slot whose bytes went straight to S3 and that the app never saw.

Selection happens in two places, and the difference matters:

```mermaid
flowchart TD
    A[New write] --> B{STORAGE_PROVIDER}
    B -->|unset or local-fs| C[localFsProvider]
    B -->|s3| D[s3Provider]
    E[Read or delete of an existing row] --> F[row.storage_provider]
    F --> G[getStorageProviderById]
    G --> C
    G --> D
    G -->|unknown id| H[throws, points at ADR 0008]
```

`getStorageProvider()` (`lib/storage/provider.ts`) picks the provider for **new** writes from `STORAGE_PROVIDER`, defaulting to `local-fs`. `getStorageProviderById()` resolves **existing** rows from the id stored in `assets.storage_provider` or `response_uploads.storage_provider`. This is what lets a deployment move from local-fs to S3 with legacy rows still readable and deletable, without a backfill. Adding a backend means one provider file, registered in `getStorageProviderById`; the design rationale is in `docs/adr/0008-storage-abstraction-local-fs-first.md`.

## Implementations

| Provider | Id | Configuration | Behaviour |
|---|---|---|---|
| `localFsProvider` (`lib/storage/localFsProvider.ts`) | `local-fs` | `STORAGE_LOCAL_ROOT`, default `./storage` | Writes files under the root, keyed by the storage key. No `presignPut`, so uploads route through the app. `head` is a `stat`. There is no per-owner directory; the `assets` table is the access control. |
| `s3Provider` (`lib/storage/s3Provider.ts`) | `s3` | `S3_BUCKET` (required, throws if unset), `S3_REGION` or `AWS_REGION` (default `us-west-2`), optional `S3_KMS_KEY_ID` | Writes with SSE-KMS when a key id is set. `presignPut` binds the exact `Content-Type` and `Content-Length` into the signature and makes the write create-only (see below). `head` asks S3 whether the object landed; a 404 is "not there", other failures surface as errors. |

The production choice (`STORAGE_PROVIDER=s3`) is set in the ECS service definition (`infra/lib/app-service.ts`); see [deployment and observability](../operations/deployment-and-observability.md).

## Assets

`assets` rows are the teacher's library and the item-image store. Each row has an owner, `storage_provider`, `storage_key`, `content_type`, `size_bytes` and a `sha256`.

- **Upload**: `POST /api/uploads/image` (`app/api/uploads/image/route.ts`) accepts only `ALLOWED_IMAGE_MIME_TYPES` (png, jpeg, gif, webp). The server re-checks the type because the browser `accept` attribute can be bypassed. The file is read with a cap of `MAX_UPLOAD_BYTES` (5 MB) plus form overhead, so an oversized body is refused while it is read, and an empty file is refused.
- **Dedupe**: the route hashes the bytes with `sha256Hex` (`lib/api/uploads.ts`). If the owner already has the same hash, it returns the existing row with `deduped: true` and writes nothing. The `(owner_sub, sha256)` uniqueness is also enforced by the database (`assets_owner_sub_sha256_unq`). If the storage write succeeds but the row insert fails, the route best-effort deletes the new object so it is not leaked.
- **Excluded on purpose**: SVG. The asset route serves stored bytes inline on the app origin, so an SVG upload would be a stored-XSS vector. The phase-1-2 review finding that set this rule is cited in the code comment. Because the upload allowlist is the only gate, the raster-only rule is what keeps inline-served asset bytes from being active documents.
- **Serving**: two staff routes stream the same bytes through `assetResponse` (`lib/assets/assetResponse.ts`) with `cache-control: private, max-age=31536000, immutable`, `x-content-type-options: nosniff` and `referrer-policy: no-referrer`:
  - `GET /api/assets/[id]` (the Images page and the Image picker) requires `requireStaff()` and `authorizeAsset(..., "own", "read")`. A non-owner gets the same 404 as a missing row.
  - `GET /api/assessments/[id]/assets/[assetId]` (every staff surface that renders assessment content, such as the preview, work packet, per-student page, review queue and editor previews) uses `authorizeAssessmentAsset` in `lib/api/access.ts`. A grant holder with `view` on the assessment sees the owner's asset only when that assessment references it. This is what lets co-teachers see the owner's pictures in a shared assessment ([auth and access](auth-and-access.md#co-teacher-gaps), G-1; test `assessment-assets.test.ts`).
- **Listing**: `GET /api/assets` returns only the caller's rows, newest first.
- **Deleting**: `DELETE /api/assets/[id]` removes the row first, then deletes the bytes best-effort. An orphaned object is tolerated; the row is the source of truth.

Bundle import re-uploads referenced assets and rewrites `asset:` ids, as described in [authoring](authoring.md#getting-content-in-and-out).

### Asset references in content

Authors embed images as `![alt](asset:<uuid>)` in stems, choices, stimuli and sources ([authoring content syntax](authoring.md)). `lib/items/extractAssetRefs.ts` is the one scanner for that syntax. `extractAssetRefs` returns the lower-cased UUIDs of matching references, and `extractAssetRefsFromMany` returns the deduplicated set across several strings. `assetIdsFromItemConfig` adds the image ids held in `items.config` (`image_asset_id`, `prompt_asset_id`), dropping any value that is not UUID-shaped.

The scanner's rules are strict on purpose. The `![...]` form is required, so a plain link to `asset:<uuid>` is not a reference. A non-UUID id is ignored, since an unchecked value would fail a Postgres `uuid` comparison and break the preview or export.

Every reader that must find the referenced assets uses this one scanner, so they agree on what an assessment references:

- `assetRefsInContent` and `referencedAssetIds` (`lib/assets/assessmentAssets.ts`) build the set that `authorizeAssessmentAsset` checks for co-teachers. An image outside that set is refused to a grantee ([co-teacher gaps](auth-and-access.md#co-teacher-gaps), G-1). Resolution is always under the assessment's owner, so a grantee never resolves an asset from their own shelf through an assessment.
- Bundle export (`lib/api/bundleAssets.ts`) bundles the referenced bytes, and the preview route (`app/preview/[id]/route.ts`) and the review queue (`app/api/assessments/[id]/review-queue/route.ts`) resolve the same references.

Change guidance: a new place where content can hold an image must be scanned here, or that content will not be exported, previewed or visible to co-teachers. Focused check: `cd design-tool && bun test test/extract-asset-refs.test.ts`.

## Drawing uploads

A student's drawing answer is stored as a `drawing_upload` response that names an **upload slot** (`response_uploads` row), never a storage key. The slot lifecycle and the storage calls are owned here; the attempt-side flow is in [sittings and attempts](sittings-and-attempts.md#drawing-uploads).

```mermaid
sequenceDiagram
    participant C as Student client
    participant U as upload-url route
    participant DB as response_uploads
    participant S as Object store
    participant R as responses PUT route
    C->>U: POST content_type, content_length
    U->>U: allowlist, deadline, lock and sitting checks
    U->>DB: reclaim expired slots, advisory lock, count below cap, insert pending
    U-->>C: upload_id and upload target (direct true on S3)
    C->>S: PUT bytes with signed headers (direct) or app upload route (local-fs)
    C->>R: PUT response naming upload_id
    R->>DB: scoped lookup by attempt and item
    R->>S: settlePendingUpload asks head when still pending
    R->>DB: prune other slots and their bytes, upsert response
```

### Minting a slot

`registerUpload` (`lib/api/responseUploads.ts`) is the only place a slot is created. The upload-url route runs its checks first: the caller must be the student, the content type must be in `ALLOWED_UPLOAD_TYPES` (png, jpeg, heic, pdf), the attempt must accept writes, the sitting must be open, the deadline and any correction lock must allow it, and the item must be `drawing_upload`.

- The declared size must be a positive integer no larger than `UPLOAD_MAX_BYTES` (20 MB). The route's body schema refuses an oversized or nonsensical declaration with a 400 before any slot row or URL exists.
- The key is `responses/<attemptId>/<itemId>/<uuid>`, minted on the server. The row records the same attempt and item, and every later read is scoped to that pair.
- Each URL is valid for `UPLOAD_URL_TTL_SECONDS` (15 minutes).
- An answer may hold at most `MAX_OPEN_UPLOAD_SLOTS` (10) slots, counting pending and complete rows together. The count and the insert run under a per-answer advisory lock, so a burst of concurrent mints cannot all pass the count; the route answers 429 `too_many_uploads` past the cap.
- Before counting, `reclaimExpiredSlots` deletes this answer's slots whose URL has expired (bytes first, best-effort), except the slot the saved answer already names. This runs only when the student mints a new slot. A client that keeps failing therefore recovers within one TTL instead of being locked out by abandoned slots.

### Direct upload versus app upload

On S3 the response carries a presigned PUT with `direct: true`. On the local-fs provider there is nothing to presign, so the response carries a URL on `PUT /api/attempts/[attemptId]/responses/[itemId]/upload?upload_id=…` with `direct: false`. The client treats both the same.

- **Presigned (S3)**: `presignPutParams` (`lib/storage/s3Provider.ts`) binds `Content-Type` and `Content-Length` into the signature, and sets `IfNoneMatch: "*"`. Together with the matching `if-none-match` header the client sends, S3 refuses a second write to the key, so a replayed URL cannot replace a drawing after hand-in, Close or the deadline. The declared size is an exact value, not a ceiling; the cap is enforced before the URL exists. Because the bytes never pass through this app, the signature is the only enforcement. The test `s3-presign-create-only.test.ts` checks that the header is signed; it cannot prove that S3 itself refuses the second PUT, which is a post-deploy manual check.
- **App upload (local-fs)**: `PUT …/upload` enforces by hand what the signature would have enforced. It checks the slot belongs to this attempt and item (`loadUploadForItem`), refuses a slot already `complete` with 409 `upload_already_complete` (write-once), reads the body with a hard cap of `UPLOAD_MAX_BYTES` while it arrives (413 `upload_too_large`), refuses an empty body, writes the object through the slot's provider and marks the slot complete. The stored type is the one declared at mint time.

### Handing in a slot

The responses `PUT` route (`app/api/attempts/[attemptId]/responses/[itemId]/route.ts`) accepts a `drawing_upload` response only when the slot is one the server minted for this attempt and item:

- An unknown id, or one minted for another student's attempt, returns 404.
- `settlePendingUpload` settles a direct upload the app never saw. If the slot is still `pending`, it asks the provider's `head`; a stored object with a positive size marks the slot `complete`. A provider without `head` leaves the slot pending, and the response is refused as 409 `upload_incomplete`. A slot with no bytes is refused the same way, so a student cannot name an upload that never happened.
- Once the response is accepted, `pruneSupersededUploads` removes the other slots for the (attempt, item) and their bytes. Storage errors are logged and the row is still removed.

Withdrawing a drawing (`DELETE` on the same route) takes the slots and bytes with it, using the same prune with no slot kept. Abandoned or superseded student work therefore does not accumulate, and nothing outside the student's own attempt is touched.

## Deletes and the database as authority

Every storage delete in this area is best-effort, and the database row decides access:

- Asset delete removes the row, then the bytes (above).
- Slot prune and reclaim delete the bytes, log a failure, and still remove the row. A registry row pointing at bytes that may not exist is a worse state than an orphaned object, which a lifecycle rule can find.
- Attempt deletion (`deleteAttemptRecord`, `lib/api/deleteAttempt.ts`) deletes the attempt's rows in one transaction, with an `attempt_deletions` audit row; the database cascades cover responses, uploads and events. Stored upload bytes do not cascade, so the function reads their `storage_provider` and `storage_key` first and returns them for the caller to delete after commit.
- The practice-sitting sweep runs in the roster-sync Lambda, which cannot import this storage module. Its delete callback (`createS3UploadDeleter`, `infra/lambda/deleteStoredUpload.ts`) issues one `DeleteObjectCommand` for an `s3` ref under `responses/`. It rejects, without calling S3, any ref from another provider or with a key outside that prefix, so the sweep counts such a ref as not deleted rather than reporting success. The [deployment and observability](../operations/deployment-and-observability.md) page describes the Lambda.

## Change guidance

- **Adding a provider**: implement `StorageProvider`, return a stable `id`, and register it in `getStorageProviderById`. Existing rows keep their id, so never rename one. Check that `getStorageProvider` still defaults to `local-fs` for development.
- **Changing upload limits or types**: `responseUploads.ts` owns the drawing limits (size, TTL, slot cap, types) and `uploads.ts` owns the image limits. The 2 MB saved-drawing cap in the delivery bundle is a separate limit ([wire formats](../architecture/wire-formats.md)). Check the request-size guards in [input limits](../architecture/input-limits.md) too. Change all of them deliberately.
- **Changing presigning**: keep `IfNoneMatch` and the signed `Content-Type` and `Content-Length`. Dropping the create-only header reopens the post-hand-in replay the F11 review closed, and the client sends the header only because it sends every entry of `headers`.
- **Changing serving headers**: edit `lib/assets/assetResponse.ts` and keep the nosniff, no-referrer and private-cache headers. The SVG exclusion is a security invariant, not a preference.
- **Deletes**: keep the database row as the authority. Do not make a storage failure roll back a row delete, or the registry can point at bytes that never existed.
- Focused checks: `cd design-tool && bun test test/storage-provider.test.ts test/s3-provider.test.ts test/s3-presign-create-only.test.ts` (provider selection, the S3 client and the signed create-only header). For upload routes, run `uploads-api.test.ts` and `response-uploads-api.test.ts`, which cover the slot cap, expiry reclaim, settle, write-once and cross-student refusals. The response-uploads suite refuses to run unless `DATABASE_URL` names the test database; check [testing](../testing/testing-and-validation.md).
- Escalate to a full review when `s3Provider.ts` or the presign binding changes, since the signature is what enforces the declared size and type and the create-only write.
