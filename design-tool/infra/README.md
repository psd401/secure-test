# design-tool infra (Slices 24, 31, 76)

CDK stack `SecureTestDesignTool` provisioning an Aurora Postgres Serverless v2 cluster + an S3 asset bucket for the design tool, and (slice 76) the roster-extract bucket + importer Lambda.

## What it stands up

- VPC: 2 AZs, no NAT. Public subnets (the cluster) plus isolated subnets (the roster importer Lambda) with an S3 gateway endpoint (free) and a Secrets Manager interface endpoint (`privateDnsEnabled`) so the isolated side reaches both services without NAT.
- Aurora Postgres Serverless v2 (Postgres 16.6), min **0.5 ACU** / max **1 ACU** (min raised from 0 for the pilot to avoid the 15–90 s cold start — decision 1.2 in `docs/ecs-deploy-plan.md`).
- One writer instance, publicly accessible.
- Security group with **SG→SG ingress only** on 5432: the roster importer Lambda and the Fargate app service. No CIDR rules since 2026-09-01 — laptop access is a temporary hand-added rule (below), never a standing one; the district's egress IP is the WSIPC/K-20 NAT shared by the whole network.
- Master credentials in Secrets Manager (auto-generated 30-char password).
- Default database: `secure_test_design_tool`.
- S3 asset bucket `secure-test-design-tool-<env>` (Slice 31, ADR 0008): SSE-S3 encryption, public access blocked, abort-incomplete-multipart lifecycle, no versioning. Staging auto-deletes on `cdk destroy`; production (the `dev`-suffixed stack) retains.
- Managed policy `secure-test-design-tool-<env>-asset-access` granting object Put/Get/Delete on the bucket — attach to the app role or a local-testing IAM user (the S3 parallel to `secure-test-bedrock`).
- **Roster sync (Slice 76, ADR 0017)** — `lib/roster-sync.ts`:
  - Bucket `secure-test-roster-<env>` (SSE-S3, public-blocked, TLS-only). Objects under `roster/` expire after 30 days: a snapshot names every student, and the bucket is a mailbox, not an archive.
  - Managed policy `secure-test-roster-<env>-producer`: `s3:PutObject` on `roster/*` only. This is what the warehouse DAG's principal gets (hand to the data engineer with `docs/roster-extract.md`).
  - Lambda `secure-test-roster-sync-<env>` (Node 22, arm64, 10 min, 1024 MB, reserved concurrency 1) bundled by esbuild from `lambda/roster-sync.ts` → `design-tool/lib/roster/syncHandler.ts`. Triggered by `OBJECT_CREATED` on `roster/*/manifest.json` only; reads the five objects, validates, imports; CloudWatch log lines carry counts and reason codes, never rows. Connects to the cluster with `DB_SECRET_ARN` (read once per cold start). Runs **inside the VPC** in the isolated subnets with its own security group; the cluster SG admits that SG on 5432 (SG-to-SG, tighter than AI Studio's VPC-CIDR rule). It was originally placed outside the VPC on the theory that a public cluster is reachable from anywhere — it is not unless the SG is open to the world, and every S3-triggered import died with `connect ETIMEDOUT` (CloudWatch, snapshots 20260828T001140Z and 20260828T130051Z).
  - **Deployed 2026-08-26** (`secure-test-roster-dev`, `secure-test-roster-dev-producer`, `secure-test-roster-sync-dev`). **Updated 2026-08-27**: Object Ownership set to bucket-owner-enforced and the warehouse MWAA execution role granted put-only on `roster/*` through the bucket policy (slice 90); the importer carries the list-shaped manifest support (slice 88). Aurora is at migration 0020 (same evening), so the importer's first write (`roster_sync_runs`) has a table to land in.
  - **D-11 retention sweep (2026-09-15)**: after every import, the same Lambda invocation runs `sweepEventTables` (`design-tool/lib/retention/sweep.ts`) and deletes rows older than 90 days from `server_error_events`, `client_error_events` (aged off `received_at`, the server clock — not the client-stamped `occurred_at`) and `guardrail_events`; `feedback` is never touched. Best-effort — a sweep failure is logged as `retention_sweep_failed` and never fails the sync. No infra change: it runs inside the existing 10-minute timeout / 1024 MB Lambda, no new env var. Confirm in the log group (`secure-test-roster-sync-<env>` in the observability log group) by finding the `retention_sweep` line after a nightly run — it carries `retention_days` and the three tables' deleted counts.
  - **Practice-sitting sweep + asset delete (docs/practice-sitting-design.md, D-7, 2026-09-22)**: the same invocation also runs `sweepPracticeSittings` for overdue practice sittings — it deletes the practice attempts (and their DB rows) through the same path the Delete button uses, and archives the sitting. The importer's own S3 grant now goes further than reading `roster/*`: it also gets **`s3:DeleteObject` on `responses/*` of the design-tool asset bucket, and nothing else on that bucket** (no Put, no Get, no List) — passed in as `assetBucket` on `RosterSync` and exposed to the function as `ASSET_BUCKET`. The delete step itself (`infra/lambda/deleteStoredUpload.ts`) never imports `lib/storage` (that module's S3 provider pulls in `@aws-sdk/s3-request-presigner` for the client-upload flow, which this Lambda does not need and does not bundle); it duplicates just the storage-provider id string and refuses — rather than silently skipping — any ref whose provider isn't `s3` or whose key isn't under `responses/`. Best-effort per upload, logged as `practice_sweep` / `practice_sweep_failed`, same as the D-11 sweep.

## Cost posture

List prices, us-west-2. The stack never idles to zero: roughly **$105/month** before any AI use.

- Aurora: never pauses — 0.5 ACU floor at ~$0.12/ACU-hour ≈ $44/mo, up to ≈ $88/mo if it sat at the 1 ACU cap all month; storage ~$0.10/GB-month, I/O a dollar or two.
- App tier, always on: ALB ≈ $16.50/mo + LCUs (a few dollars); one Fargate task (0.5 vCPU / 1 GB, ARM64) ≈ $14.50/mo, a second for minutes during each deploy.
- Public IPv4: four addresses (ALB ×2, the Fargate task, the publicly accessible writer) at $0.005/hour each ≈ $15/mo.
- No NAT (~$32/mo saved). S3 gateway endpoint is free. The Secrets Manager interface endpoint is the one paid endpoint: **one AZ** since follow-up 9.4 (2026-08-28), ~$0.01/hour ≈ $7.30/mo plus data processed, needed because the importer has no other path to Secrets Manager. Two secrets add $0.80/mo.
- CloudWatch (30-day logs, four alarms, one custom metric), ECR image storage, S3, SNS, SES and the once-a-day Lambda: single dollars combined.
- Bedrock is per use (no floor): Sonnet 4.6 $3.30 / $16.50 and Haiku 4.5 $1.10 / $5.50 per million input / output tokens (the `us.` cross-region rate, 10% above AWS's global rate), plus ApplyGuardrail per text unit. The `ai_usage` log line records tokens per call; **`scripts/ai-usage.sh`** (read-only Logs Insights, `--days 1–30`, `--exclude-sub <sub>` or `AI_USAGE_EXCLUDE_SUBS` to drop test accounts, `--by-owner`) prints calls, average tokens and estimated cost per surface. Its price table is in the script — update it when a model or price changes.

`cdk destroy` removes everything on **staging**. On production the stack has termination protection, the Aurora cluster has deletion protection plus a final snapshot, and both buckets are retained (security audit 2026-10-24, SEC-06/07) — see Tear down.

## Deploy

```bash
# Required: AWS creds for the playground account loaded.
# Required: bootstrap CDK in us-west-2 once per account (skip if done previously for PoC-B/C).
bunx cdk bootstrap aws://<account-id>/us-west-2

# Required: colima running (the app image is built + pushed by the deploy).
# Required: cdk.context.json filled in (copy cdk.context.json.example and
# fill in real values — it is gitignored, never committed). The two OAuth
# client ids, the MWAA producer role ARN and the public domainName all come
# from there (public identifiers, not secrets, but kept out of tracked
# source per the public-release scrub); --context oidcWebClientId=… /
# oidcNativeClientId=… / domainName=… overrides them for a one-off, e.g. a
# prod pair.
# No `env` context = production (the stack SecureTestDesignTool, whose
# resources carry the historical "dev" suffix). `--context env=staging`
# builds the separate SecureTestDesignToolStaging stack instead; any other
# env value is refused (renderer slice 2, docs/server-delivered-renderer-design.md D-7).
bunx cdk deploy

# Migrations need no separate step since DS-1 (2026-09-25): the new task
# applies pending migrations at boot, before the server listens (see
# "Migrating Aurora" below).
```

Or the whole recipe as one command — pre-flight (clean tree, HEAD =
origin/main, AWS creds, colima, context file), the live commit from
`/api/health` and the migration files it would ship, `cdk diff`,
`cdk deploy --require-approval never`, then a wait (up to 10 min) for the
health stamp to reach HEAD + the rollout state. A health stamp = HEAD also
proves the boot-time migrations applied.

DS-2 (2026-09-25): a deploy that carries new migration files is refused
on weekdays 07:00–15:30 America/Los_Angeles — the old task keeps serving
while the new one migrates, and a non-additive migration would break it
mid-class. `--during-school` overrides it when every migration is
additive.

```bash
scripts/deploy.sh                  # everything
scripts/deploy.sh --diff           # pre-flight + diff, no deploy
scripts/deploy.sh --during-school  # override the school-hours guard
```

`aws sso login` stays a human step (it opens a browser).

Image cleanup (2026-10-03): after a healthy deploy the script runs
`cdk gc --type ecr --rollback-buffer-days 30 --unstable=gc` against this
account + region. The app image goes into CDK's shared bootstrap ECR
repository, whose only lifecycle rule expires *untagged* images — ours are
tagged by asset hash, so none ever expired (32 images, 4.5 GB on
2026-10-03, ~140 MB per deploy). `cdk gc` tags images no CloudFormation
stack references and deletes them after 30 days tagged; the running image
and anything another stack uses are never touched, and re-bootstrapping
does not undo it. A rollback to a task definition whose image was deleted
fails — 30 days is the window. Best-effort: a gc failure is printed and
the deploy still succeeds. Preview without changing anything:
`bunx cdk gc aws://<account-id>/us-west-2 --unstable=gc --type ecr --action print`.

### Context file (`cdk.context.json`)

`cdk.context.json` is gitignored — it carries the account id (in CDK's own
availability-zones lookup cache), the two Google OAuth client ids, the MWAA
producer role ARN, the public `domainName` and the Bedrock `guardrailId`, none of which are tracked in
source. Copy `cdk.context.json.example` to `cdk.context.json` and fill in
real values before deploying; `bunx cdk synth` also works against the
example's placeholder values as long as no AWS lookup needs to resolve
(e.g. a real account's availability zones). `DesignToolStack` throws a
clear error at synth/deploy time if `domainName` or `guardrailId` is
missing — there is no hardcoded fallback for either.

Context keys:

| Key | Required | What it is |
|---|---|---|
| `availability-zones:account=…` | CDK's own | Lookup cache; carries the account id |
| `oidcWebClientId` | yes in practice | Google OAuth web client id → `OIDC_CLIENT_ID` |
| `oidcNativeClientId` | yes in practice | The macOS client's id → second `OIDC_AUDIENCE` entry |
| `mwaaProducerRoleArn` | for the roster feed | The warehouse DAG's role, allowed to put snapshots |
| `domainName` | **yes, throws** | Public origin host → cert, `OIDC_REDIRECT_URI` |
| `guardrailId` | **yes, throws** | Bedrock guardrail id (ADR 0011) |
| `notifyEmail` | **yes, throws** | Address subscribed to the alarm/feedback topic |
| `adminEmails` | no, defaults `""` | Access slice 2 (docs/access-model-design.md, D-1): comma-separated staff addresses that get system-admin access → `ADMIN_EMAILS`. Empty = nobody, which is a correct deployment, so the stack does NOT throw without it |
| `competencyAdminEmails` | no, defaults `""` | Competency assessments (docs/competency-assessment-design.md, D-14): comma-separated Assessment-staff addresses → `COMPETENCY_ADMIN_EMAILS`. Empty = nobody is Assessment staff — every competency page and route answers 404 — so, like `adminEmails`, the stack does not throw without it |

Outputs printed:

- `ClusterEndpoint` — hostname:port of the writer.
- `DatabaseName` — `secure_test_design_tool`.
- `CredentialsSecretArn` — Secrets Manager ARN holding the JSON `{username, password, host, port, dbname}`.
- `AssetBucketName` — S3 bucket for image assets (set as `S3_BUCKET` in `.env.local`).
- `AssetBucketAccessPolicyArn` — managed policy to attach for Put/Get/Delete on the bucket.

## Staging (renderer slice 2, `docs/server-delivered-renderer-design.md` D-7)

A second, separate stack — `SecureTestDesignToolStaging` — for rehearsing a
change on the exact signed client before production. Its own VPC, Aurora,
buckets, app secret, log group and SNS topic; a **fictional roster only**.
Built from the same code with `--context env=staging`; production (no `env`)
is unchanged.

What staging leaves out, and why:

| | Production | Staging |
|---|---|---|
| Aurora min capacity | 0.5 ACU | 0 (pauses; a cold first request may fail) |
| Task count | 1, set by the template | set only by `staging.sh up \| down` |
| Alarms (app + importer) | on | none — a scaled-down service would page |
| Gradebook (PowerSchool) | `live` + its secrets | unset — never the live PowerSchool |
| Email (SES) | `ses` | unset — no identity, no DKIM records |
| Warehouse roster feed | the MWAA producer role | none — `seed-staging` loads the demo roster |
| Database | `secure_test_design_tool` | `secure_test_design_tool_staging` |

### Before the first staging deploy

1. `cdk.context.json` gains `"staging": {"domainName": "staging.<origin>"}`
   (see the `.example`); `notifyEmail` / `adminEmails` /
   `competencyAdminEmails` fall back to the
   top-level values unless the block sets them.
2. The app secret `secure-test-design-tool/staging/app-env` exists with
   `DESIGN_TOOL_SESSION_SECRET`, `DESIGN_TOOL_PKCE_SECRET`,
   `DESIGN_TOOL_DELIVERY_SECRET` (fresh values — never production's) and
   `OIDC_CLIENT_SECRET` (the same web client's). No `POWERSCHOOL_*` keys.
3. The web OAuth client in Google Cloud lists
   `https://staging.<origin>/api/auth/callback` as a redirect URI.
4. IT adds two CNAMEs in the zone: the ACM validation record (the first
   deploy waits in `CREATE_IN_PROGRESS` on the certificate until it exists)
   and `staging.<origin>` → the `AlbDnsName` output.

### Day to day

```sh
design-tool/infra/scripts/deploy.sh --staging        # renderer (signed only when due, Touch ID), deploy HEAD, start a task, wait for health = HEAD
design-tool/infra/scripts/deploy.sh --staging --no-renderer  # the same without the renderer step (infra-only changes)
design-tool/infra/scripts/staging.sh status          # counts + /api/health
design-tool/infra/scripts/staging.sh up | down       # start / stop the one task
```

`deploy.sh --staging` is the production recipe (clean tree, HEAD pushed,
schema rebuilt, diff, deploy, health stamp = HEAD) without the school-hours
guard (the renderer step, "The signed renderer" below, runs on both).
Deploys never change the
staging task count; stop it with `staging.sh down` when finished. Idle cost
is roughly the ALB, the Secrets Manager endpoint, public IPv4 and storage.

### Seeding the roster

```sh
STACK=SecureTestDesignToolStaging design-tool/infra/scripts/oneoff-aurora.sh \
  seed-staging --teacher <your staff email> \
  --student <demo student email>=<student number> [--student …]
```

Loads the help page's fictional roster (`lib/dev/demoRoster.ts`) through the
real importer, plus: each `--teacher` as Lead Teacher on every demo section,
each `--student` enrolled in the first one under a fictional name. The real
addresses and numbers are typed at run time — never put them in a tracked
file. Re-run with the **same** flags (each run is the whole roster). The
script refuses unless the task carries `SECURE_TEST_DEPLOYMENT=staging`
(only the staging stack sets it) AND the database name ends in `_staging`.

### Pointing a client at staging

- Daily work: a Debug build launched with `--server https://staging.<origin>`.
- The release-candidate run: the signed build on the staging test Mac, whose
  managed profile names the staging origin **instead of** production's (IT
  scopes it; two profiles for the same domain on one Mac give an undefined
  `ServerURL`).

## The signed renderer (staging and production; renderer slices 3 / 4e, `docs/server-delivered-renderer-design.md`)

Both stacks' tasks carry `RENDERER_DELIVERY=on`, so delivery bundles name
the current signed renderer as `renderer: {version, sha256}` (D-11: a v2.0
client refuses a bundle without it; v1.x clients ignore it). Until a stack's
first signed renderer is uploaded, its bundles simply omit the field.

**Bridge mode (D-9).** `packages/renderer`'s build extracts `renderer.js` and
`renderer.css` from the client's Swift literals (`AssessmentPage.rendererScript`,
`itemStyles` + `richTextStyles`), byte-identical to the page a v1.x client
builds; page edits keep landing in Swift until slice 5. See
`packages/renderer/README.md`.

Every `deploy.sh` (staging, or production with no flag) runs the renderer
step between the diff and `cdk deploy`:

1. **Build** — `bun run build` in `packages/renderer` (dist/ holds
   `renderer.js`, `renderer.css`, `manifest.json`); builds
   `tools/renderer-sign` (`swift build -c release`) if it is missing.
2. **Is a signature due? (D-12)** — read `renderers/current.json` and the
   manifest + signature it names from the stack's asset bucket (output
   `AssetBucketName`), check the manifest hashes to the pointer and verifies
   against `keys/working.pub.pem`. When the new `renderer.js` and
   `renderer.css` have the same sha256 as that manifest's files, `requires`
   is the same, and `not_after` is more than **14 days** away
   (`RENDERER_RESIGN_MARGIN_DAYS`, James) → *"renderer unchanged — keeping
   <sha> (valid until …)"*: nothing signed or uploaded, no Touch ID, no ci
   gate. Anything missing or unreadable means a signature is due. A deploy
   every ~46 days is enough to keep a renderer named; one that sits longer
   expires after 60 days and the next deploy re-signs it.
3. **CI gate** — `gh run list --workflow ci --commit HEAD` must show a
   completed, successful run. Still running → "wait for ci"; failed →
   refused. When HEAD has no run at all and is only OpenWiki bot commits
   (`openwiki/` only) past the last person's commit, that commit's green run
   is used instead (the bot's commits change nothing the renderer build or
   the tests read). Needs `gh auth login` (checked in pre-flight).
4. **Extraction check** — `packages/renderer/scripts/check-extraction.sh`
   compiles SecureTestCore and confirms, with Swift itself, that
   `dist/renderer.{js,css}` equal the page's strings; a mismatch stops the
   deploy.
5. **Sign — Touch ID.** The script prints a line first, then
   `renderer-sign sign` asks for a fingerprint: the working key lives in this
   Mac's Secure Enclave, so signing works only here, unlocked, at the
   keyboard. Then `renderer-sign verify` against
   `packages/renderer/keys/working.pub.pem`; any failure stops the deploy.
6. **Upload** to the stack's asset bucket, then the pointer last.

Staging and production sign separately (each bucket has its own pointer), so
the first production deploy after slice 4e signs once even when staging
already carries the same files. D-13: v2.0's compiled-in minimum renderer
version is the first production-signed renderer's version. DS-2 (the
school-hours rule for migrations) is unchanged.

Storage layout (the asset bucket; `STORAGE_LOCAL_ROOT` in dev):

```text
renderers/<manifest sha256>/manifest.json   canonical, signed bytes
renderers/<manifest sha256>/manifest.sig    DER ECDSA P-256 / SHA-256
renderers/<manifest sha256>/renderer.js
renderers/<manifest sha256>/renderer.css
renderers/current.json                      {"sha256":"<manifest sha256>","version":<int>}
```

Files under a hash are immutable and kept forever (a hash already stored is
not uploaded again), so a shell holding an older bundle can still fetch what
it names; a resume gets whatever `current.json` names now. The app re-checks
the pointer before naming it (manifest hash, signature against the
compiled-in public keys, validity window, file hashes), caches the answer
60 s, and logs `renderer_current_invalid` at WARN when a pointer fails. The
shell fetches `GET /api/renderer/<sha256>/<file>` (any student or staff
session, JWT only, no database — it must answer while Aurora is paused).

`deploy.sh --no-renderer` (either stack) skips the whole step — for an
infra-only deploy, or a deploy from anywhere but the signing Mac; the pointer
keeps naming the last signed renderer. `--diff` never signs.

## Migrations

Run from inside the VPC — see "Migrating Aurora" below. There is no laptop
path by default.

## Ad-hoc psql from a laptop (temporary rule)

**Read-only queries: use `scripts/query-aurora.sh <file.sql>`** (2026-09-22).
It runs the manual recipe below in one shell — opens the cluster SG to your
public /32, reads the cluster secret, runs the file in a session with
`default_transaction_read_only = on` (writes fail at the database; a file
that touches that setting is refused), and revokes the rule on any exit,
including a rule an earlier interrupted run left behind. Pager off, so no
"(END)" prompt. Writes still go through the migration path or
`oneoff-aurora.sh`.

For anything else (`roster:health`, the go-live checklist SQL), open the
cluster SG to your current IP by hand and revoke it in the same session.
Never make the district address a standing rule — it is the WSIPC/K-20 NAT
for the whole network. The stack never re-adds a CIDR rule, so a rule left
behind by mistake does not collide with the next deploy; it just stays open
until someone notices.

```bash
export AWS_REGION=us-west-2
SG=$(aws ec2 describe-security-groups --filters Name=group-name,Values='SecureTestDesignTool-ClusterSg*' --query 'SecurityGroups[0].GroupId' --output text)
ME=$(curl -s https://checkip.amazonaws.com)/32
aws ec2 authorize-security-group-ingress --group-id "$SG" --protocol tcp --port 5432 --cidr "$ME"

SECRET=$(aws secretsmanager get-secret-value \
  --secret-id arn:aws:secretsmanager:us-west-2:<account-id>:secret:SecureTestDesignToolCluster-<suffix> \
  --query SecretString --output text)
export DATABASE_URL=$(echo "$SECRET" | jq -r '"postgres://\(.username):\(.password)@\(.host):\(.port)/\(.dbname)?sslmode=require"')
psql "$DATABASE_URL" -Atc "select version();"
# … cd .. && bun run roster:health …

aws ec2 revoke-security-group-ingress --group-id "$SG" --protocol tcp --port 5432 --cidr "$ME"
unset DATABASE_URL SECRET
```

(The `!` shell in Claude Code runs each line in a fresh shell, so exported
variables do not survive between lines there — use a normal terminal.)

### Speech-to-text pre-flight outcomes (read-only)

How often the client's speech-to-text pre-flight comes back ready, per day
(`docs/speech-tools-design.md` §Progress, 2026-10-01). Counts only — no
attempt, student or sitting column is selected. Write it to a file (change
`14` for a longer window) and run `scripts/query-aurora.sh <file.sql>`:

```sql
select (at at time zone 'America/Los_Angeles')::date as day,
       coalesce(detail->>'outcome', '(none)') as outcome,
       coalesce(detail->>'step', '') as step,
       count(*) as events
from attempt_events
where kind = 'speech_preflight'
  and at >= now() - interval '14 days'
group by 1, 2, 3
order by 1 desc, 2, 3;
```

Each join by a student granted `speech_to_text` posts one row, so a student
who rejoins counts twice; `denied` + `microphone` is the one a teacher can
fix (System Settings → Privacy & Security → Microphone, before the test).

## Tear down

Staging:

```bash
bunx cdk destroy --context env=staging
```

Production (no `env` context) refuses to tear down by design (security audit
2026-10-24, SEC-06/07): the stack has termination protection, the Aurora
cluster has `deletionProtection` and a `SNAPSHOT` removal policy, and the
asset and roster buckets are `RETAIN`. Removing it on purpose means lifting
termination protection and the cluster's deletion protection in the console
first, then `bunx cdk destroy`; the final snapshot and both buckets survive
and are deleted by hand.

## Observability (slice 1, `docs/observability-design.md`)

- Context key **`notifyEmail`** (see `cdk.context.json.example`) — the
  address subscribed to the alarm topic. Required, same shape as
  `domainName` / `guardrailId`: the stack throws a clear error at
  synth/deploy time if it's missing.
- One SNS topic, `secure-test-notify-<env>`, with an email subscription to
  `notifyEmail`. **AWS emails that address a confirmation link on first
  deploy — click it once or the subscription never delivers.**
  **Do NOT confirm by clicking the link (2026-09-07 lesson):** every SNS
  email carries a one-click Unsubscribe link, and the district mail path's
  link scanner follows it — the first confirmed subscription was
  unsubscribed within a minute of the first alarm email, twice. Confirm
  from the CLI instead, with authenticated unsubscribe, so the link needs
  an AWS-signed request:
  `aws sns confirm-subscription --topic-arn <arn> --token <Token= from the
  confirmation URL> --authenticate-on-unsubscribe true`. The CLI-made
  subscription is outside CloudFormation's control (the stack's own
  `AWS::SNS::Subscription` was deleted by the unsubscribe); a future
  `cdk deploy` recreates the stack's pending one beside it — harmless,
  leave the pending one unconfirmed or delete it. The
  `taskRole` gets `sns:Publish` scoped to this one topic (nothing
  broader); the topic ARN is injected into the container as
  `NOTIFY_TOPIC_ARN`, with `NOTIFY_PROVIDER=sns`, for slice 3's feedback
  publish (`POST /api/feedback`; dev and tests default to `mock`).
- The app's log group (`AppService`'s `AppLogGroup`, `/ecs/secure-test-design-tool-<env>`)
  is now explicit, with **30-day retention** and `RemovalPolicy.DESTROY` —
  it replaced the CDK-generated group, which had no retention and grew
  forever.
- Four alarms, all publishing to the topic above:
  - **ServerErrorsAlarm** — a CloudWatch metric filter on the log group
    matching `{ $.level = "error" }` (namespace `SecureTest`, metric
    `ServerErrors`); sum ≥ 1 over one 5-minute period. Nothing emits this
    shape of log line yet (slice 2 does); the alarm is in place first so
    slice 2 lights it up rather than building it.
  - **TargetGroup5xxAlarm** — the ALB target group's
    `HTTPCode_Target_5XX_Count`, sum ≥ 5 over 5 minutes.
  - **HealthyHostCountAlarm** — the ALB target group's `HealthyHostCount`
    (minimum) < 1 for two consecutive 1-minute periods, missing data
    treated as breaching. Chosen over ECS `RunningTaskCount`, which lives
    under `ECS/ContainerInsights` and would have meant enabling Container
    Insights on the cluster (a paid, cluster-wide change) for one metric;
    Container Insights stays `DISABLED`.
  - **ImporterErrorsAlarm** (on `RosterSync`) — the roster importer
    Lambda's `Errors` metric, sum ≥ 1 over 5 minutes. The roster stack and
    the app stack are the same CDK stack (`RosterSync` and `AppService`
    are both constructs inside `DesignToolStack`), so the topic is passed
    to both as a construct prop — no cross-stack export/import needed.
- The circuit breaker (`circuitBreaker: { rollback: true }`) is unchanged.

## Open questions (carried from the slice plan)

- 24.1 Aurora vs RDS vs DynamoDB long-term cost — measure idle + active spend over the first month before committing.
- Whether to keep public-access posture for prod, or move to private + RDS Proxy + in-VPC app deployment (folds into the future Next.js deployment slice).

## Migrating Aurora

**Since DS-1 (2026-09-25) every deploy migrates on its own:**
`scripts/docker-entrypoint.mjs` imports `db/migrate.mjs` before
`server.js` when it boots the server, under a Postgres advisory lock
(`hashtext('secure-test:migrate')`) so two tasks — or a task and a manual
run — never migrate at once. Drizzle applies all pending migrations in one
transaction; a failure exits the container, the task never passes the ALB
health check (120 s grace), the circuit breaker rolls back, and the old
task keeps serving on the untouched schema. `SKIP_MIGRATE_ON_START=1` in
the task environment turns it off without a new image. `migrate-aurora.sh`
below stays as the manual path (a re-run is a no-op) and as the way to
read the migration count.

REWRITTEN 2026-09-01 (infra slice): migrations run **inside the VPC** as a
one-off ECS `run-task`, and the laptop CIDR rule is gone from the stack.
History: the 2026-07 → 08 shape was "open the SG to my IP, `bun run
db:migrate` from the laptop, close it"; the 2026-08-31 Fargate deploy
folded the CIDR into the stack; both are retired.

How it works:

- `scripts/migrate-aurora.sh` runs a task on the **app service's own task
  definition** — same image, same ECS-injected `DB_*` secrets, same
  security group (so the existing SG→SG rule admits it), same public
  subnets with a public IP (ECR pull, no NAT) — with the container command
  overridden to `node design-tool/scripts/docker-entrypoint.mjs migrate`.
  The entrypoint assembles `DATABASE_URL` exactly as it does for the
  server, then imports `db/migrate.mjs` instead of `server.js`.
- `db/migrate.mjs` is `db/migrate.ts` bundled by `bun build` in the
  Dockerfile's builder stage: the runtime image has no bun, and Next's
  standalone trace does not carry `drizzle-orm`/`postgres` as resolvable
  modules (they are bundled into the server chunks), so the migrator is
  shipped as one self-contained file that plain node runs.
- The script waits for the task to stop, prints the container's CloudWatch
  lines and exits with the container's exit code. The verification line is
  the migrator's own: `migrations applied — N in drizzle.__drizzle_migrations
  (journal has N), latest <timestamp>`. N must equal the journal count;
  `latest` is the journal `when` of the newest applied migration (drizzle
  stores that, not the apply time), so it identifies the migration.
- Idempotent: drizzle applies only what the table lacks. Order matters:
  **deploy first, then migrate** — the image carries the migrations it was
  built with, and a task started from the old task definition would run the
  old set. Schema-ahead-of-app is the safe direction, so the window between
  the two is fine.

```bash
# From design-tool/infra/, AWS creds loaded. Nothing to pass.
scripts/migrate-aurora.sh
```

Failure modes seen or expected: task fails to start (image pull, secrets)
→ `stoppedReason` on the FAILED line, exit code empty; migrator throws
(bad SQL, connection) → node exit 1 and the stack trace in the log lines.
A stray task cannot be left running: the entrypoint refuses any argument
that is not one of its modes, and each one exits when done.

Since slice 4 of `docs/scoring-corpus-design.md` the run-task machinery lives
in **`scripts/oneoff-aurora.sh <mode> [args…]`**; `migrate-aurora.sh` is a
one-line wrapper that execs it with `migrate`, so the command above and the
deploy recipe are unchanged. The generalized script takes any entrypoint mode
and passes every argument after it through to the bundled script (the
container-command JSON is built with `jq` when present, by hand otherwise, so
an argument with spaces survives), waits with its own poll loop —
`aws ecs wait tasks-stopped` gives up after 10 minutes, too short for a
Bedrock run, so the ceiling is `TIMEOUT_MINUTES` (default 30) — and exits
with the container's own code.

The importer Lambda and the app service are unaffected by any of this: they
reach the cluster through their own SG→SG rules. Record: Aurora was brought
to 0020 on 2026-08-26 (laptop), 0023 on 2026-08-31 (laptop, count 24), 0024
on 2026-09-01 16:35 PT (laptop, count 25); the first run-task migration was
the no-op proof on 2026-09-01 evening (task `5062e5832a01…`, 45 s from
start to stop, exit 0, `25 … (journal has 25)`).

## Corpus runs on Aurora

The essay-scoring corpus runner (`docs/scoring-corpus-design.md`) is an
operator script, and Aurora is in-VPC, so it runs the same way migrations do
— as a one-off task on the service's task definition, which also means it
scores with the **task role's** Bedrock access and the same guardrail the
service uses.

```bash
# From design-tool/infra/, AWS creds loaded.
# 1. Count what matches, create nothing:
scripts/oneoff-aurora.sh corpus --label "sonnet-4-6 prompt 2026-09-14 vs pilot finals" \
  --with-human-final --dry-run
# 2. The real run (same arguments, minus --dry-run):
scripts/oneoff-aurora.sh corpus --label "sonnet-4-6 prompt 2026-09-14 vs pilot finals" \
  --with-human-final
# 3. Read the numbers:
scripts/oneoff-aurora.sh compare --all --csv
```

- **Always `--dry-run` first.** A filter typo that matches nothing exits 1
  without creating a run; a filter that matches more than you meant spends
  Bedrock tokens on every essay it found.
- The task's `ESSAY_SCORER_PROVIDER` is already `bedrock`, so **`--provider`
  can be omitted** — the runner's default is that env var, then `mock`. Pass
  `--provider mock` deliberately if what you want is a shape check against
  production data with no Bedrock spend.
- **`--model <bedrock model id>`** overrides `BEDROCK_ESSAY_SCORE_MODEL` for
  that run only (the env var on the task definition is untouched); the model
  lands in the run's `provider_id`, which is what tells two runs apart.
- Exit codes come from the script: 0 scored something, 1 nothing matched or
  the label is already used, 2 a bad flag, 64 a bad mode. Progress and the
  final tally are in the printed CloudWatch lines; the tally is also written
  to `scoring_runs.notes`.
- The run writes `research` score rows only — invisible to teachers by
  construction (slice 1) — so a corpus run against production is safe to do
  during the school day. It is not free: it is Bedrock spend attributed to
  the assessment owner in the `ai_usage` log lines, like any other scoring.
- Raise `TIMEOUT_MINUTES` if a run is bigger than half an hour. Hitting the
  ceiling exits 3 and does **not** stop the task — it keeps scoring, and the
  run's rows and notes still land; re-read them with `compare`.

## Seeding pilot essays

Getting AI scoring in front of a teacher needs several submitted essays of
different quality, and producing those through the macOS client means several
real sittings. `seed-essays` writes them straight into the attempt tables
instead, mirroring the join / answer / hand-in routes
(`design-tool/lib/dev/seedEssays.ts`; the essays themselves are in
`lib/dev/sampleEssays.ts`, written against the AP Seminar-style four-source
prompt). Unlike `scripts/seed-attempts.ts` it is **meant** to run against the
deployed database — which is why it discovers nothing: every student is named
explicitly, the assessment must be published, and the sitting must be open and
named by its code.

Pre-steps in the app, in this order:

1. **Publish** the assessment.
2. **Start session** with *Picked students* = exactly the students you are
   about to seed (this script does not check section admission — that
   decision is yours, made here).
3. Copy the **Session code** off the Test sessions tab.

```bash
# From design-tool/infra/, AWS creds loaded.
# 1. Validate everything, write nothing:
scripts/oneoff-aurora.sh seed-essays \
  --assessment <assessment-uuid> --session-code <SESSION-CODE> \
  --student <student-number>=high --student <student-number>=mid \
  --student <student-number>=low --student <student-number>=brief \
  --student <student-number>=offtopic --dry-run
# 2. The real run (same arguments, minus --dry-run):
scripts/oneoff-aurora.sh seed-essays \
  --assessment <assessment-uuid> --session-code <SESSION-CODE> \
  --student <student-number>=high --student <student-number>=mid \
  --student <student-number>=low --student <student-number>=brief \
  --student <student-number>=offtopic
```

- Qualities: `high | mid | low | brief | offtopic`. `brief` is a two-sentence
  non-answer and `offtopic` is fluent prose about something else — both exist
  so the AI's low end can be seen, not just its high end.
- **One attempt per student per assessment.** A re-run refuses and names the
  attempt id; delete that attempt on the student's results page first, then
  re-run. Nothing partial is ever written — a refusal on the fourth student
  means the first three were not seeded either.
- Locally, the same script runs directly:
  `bun --env-file=.env.local scripts/seed-essays.ts …`.
- Exit codes: 0 seeded (or dry-ran), 1 refused with the reason on stderr,
  2 a bad flag.
- Then score them from the **Scoring queue** — this is the path finding R-4
  added the "Score with AI" button to.

## Roster health on Aurora

`scripts/roster-health.ts` is the go-live checklist's SQL in one command, and
the one-off task is the only way to point it at Aurora now that the cluster
security group has no laptop CIDR:

```bash
scripts/oneoff-aurora.sh roster-health                     # counts + last 5 sync runs
scripts/oneoff-aurora.sh roster-health <teacher@psd401.net> # plus that teacher's roster
```

Read-only. Exit 1 means the latest sync run did not succeed.

## Payload sizes — evidence for the JSON body caps

`scripts/payload-sizes.ts` prints, per category, the row count and the
p50 / p99 / max size of the JSON text the API routes have stored — the
nearest measure of the request bodies that wrote them, and the evidence for
the per-route JSON body caps (the zod advisory GHSA-mrhx-c7xc-m3w5
stopgap, 2026-10-25):

```bash
scripts/oneoff-aurora.sh payload-sizes
```

Read-only, aggregates only: no id, no content and no per-row line reach
stdout (it lands in CloudWatch). Locally:
`bun --env-file=.env.local scripts/payload-sizes.ts`.

## Rubric shapes — which rubric did an AI score fail against?

An `essay_score_failed` log line names the response, not the item or its
rubric. `scripts/rubric-shape.ts` maps response ids to their items and prints
each rubric as the scorer sees it (the scoring view): criterion and level
ids, points, labels and criterion names cut to 40 characters, and flags for
shapes that confuse the model — duplicate ids, a number in a label that
differs from the level's points, levels sharing points, points out of order,
a criterion name holding several numbered parts (2026-12-09):

```bash
scripts/oneoff-aurora.sh rubric-shape --response <uuid>,<uuid>
```

`--all-or-nothing` instead lists every AI- or hybrid-scored item whose rubric
has a criterion worth 2 or more points with only full and zero levels — the
shape that makes the AI's partial-credit score fail the rubric check on every
retry (`lib/rubric/allOrNothing.ts`) — with ids, type, method and status, and
a tally:

```bash
scripts/oneoff-aurora.sh rubric-shape --all-or-nothing
```

Read-only (a READ ONLY transaction). Prints no descriptor, stem or student
text — stdout lands in CloudWatch.

## Attempt events — "the student left the test window"

When a teacher asks what happened during a sitting, `scripts/attempt-events.ts`
prints each attempt's event history: status, start and hand-in instants, a
summary (did the secure session begin; how many focus gaps, their total and
longest; a count per event kind), then the teacher's timeline lines
(`lib/reporting/timeline.ts`) with exact UTC instants. Lockdown, quit and
clock-gap lines carry their short detail (2026-12-10):

```bash
scripts/oneoff-aurora.sh attempt-events --attempt <uuid>
scripts/oneoff-aurora.sh attempt-events --session <code>,<code>
```

`--saves` adds one line per kept version of each text answer — when it was
saved, how long it was, the change in length, and whether that fell inside a
departure or within two minutes of a return. Versions are kept at most about
once a minute and for 30 days after hand-in, so it is not every save.

The attempt id is the last segment of a results URL
(`/dashboard/<assessment>/results/<attempt>`). Read-only (a READ ONLY
transaction). Attempts appear by id only — no name, student number, answer
or client-error message, and event detail only by known key and checked
value — since stdout lands in CloudWatch. Sitting codes are printed too: they
are join codes, so keep the output to staff.

## Student lookup — "my student can't get in"

`scripts/student-lookup.ts` answers one student at a time with the join
routes' own rules (`lib/roster/lookup.ts` calls the same
`isAdmittedToSitting` the routes do):

```bash
scripts/oneoff-aurora.sh student-lookup <student@edtools.psd401.net>
scripts/oneoff-aurora.sh student-lookup <student-number>
```

It prints the verdict the routes would reach (`ok`, `not_on_roster`,
`identity_conflict`, `no_email`), the student's enrollments with each
section's teachers and whether each is current on the app's UTC date, and
the open sittings that admit the student or belong to one of those teachers.
No student name and no stored address are printed — the task's stdout lands
in CloudWatch. Looking up by student number and seeing `ok` while the
student is refused by email means the Google address and the warehouse
address differ; the resolution log line (`student_resolution_failed`) shows
the refusal itself — the lookup prints the `email_ref` to search for:

```
filter event = "student_resolution_failed" and email_ref = "<ref>"
```

(CloudWatch Logs Insights, the app's log group). Exit 0 on `ok`, 1 otherwise. Locally:
`bun --env-file=.env.local scripts/student-lookup.ts <email | number>`.

## Roster sync — local / manual run

The same importer the Lambda runs, pointed at a directory:

```bash
cd .. && DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_dev \
  bun scripts/roster-import-local.ts /path/to/snapshot-dir
```

Exit 0 = imported, 1 = refused (reason on the JSON line and in `roster_sync_runs`), 2 = usage. Run it on `design-tool/test/fixtures/roster/complete` to see the shape, and on the data engineer's first real extract before any bucket exists.
