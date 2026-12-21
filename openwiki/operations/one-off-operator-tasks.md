---
type: Operations Reference
title: One-off operator tasks in the container
description: The container entrypoint's bundled one-off modes (migrate, corpus, seed-essays, roster-health, read-only diagnostics such as attempt-events, rubric-shape and payload-sizes, and seed-staging), how each runs as an ECS one-off task against Aurora, and the privacy and read-only rules for what they print.
tags: [operations, one-off, ecs, entrypoint, diagnostics, privacy, cloudwatch, aurora, read-only]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-95a0a89dab6ceba7795f3a0e
    resource: repo://design-tool/Dockerfile
  - id: openwiki-source-44f51dee792fa2a3b5eecf90
    resource: repo://design-tool/infra/lib/app-service.ts
  - id: openwiki-source-06626dbe2459b353d1c089b1
    resource: repo://design-tool/infra/lib/design-tool-stack.ts
  - id: openwiki-source-4eb30e9b8c88295d6a27f513
    resource: repo://design-tool/lib/observability/attemptEvents.ts
  - id: openwiki-source-950e2fb214a00a5b50ed62cf
    resource: repo://design-tool/lib/observability/payloadSizes.ts
  - id: openwiki-source-a2b6b944162a0d4717c1982e
    resource: repo://design-tool/lib/observability/rubricShape.ts
  - id: openwiki-source-66b6b5ce6b0a75ad04d4e391
    resource: repo://design-tool/scripts/attempt-events.ts
  - id: openwiki-source-1752d4166ec918d91d230698
    resource: repo://design-tool/scripts/compare-runs.ts
  - id: openwiki-source-bf7d64c7db42584b2a8a251b
    resource: repo://design-tool/scripts/docker-entrypoint.mjs
  - id: openwiki-source-4dcc8c5be9d169ffbd11c056
    resource: repo://design-tool/scripts/payload-sizes.ts
  - id: openwiki-source-09e8902ae5eecb84e9c30b5a
    resource: repo://design-tool/scripts/rubric-shape.ts
  - id: openwiki-source-833c7d21ba1ed93bebd725a7
    resource: repo://design-tool/scripts/score-corpus.ts
  - id: openwiki-source-c34234d845ce668053ed96b6
    resource: repo://design-tool/test/attempt-events.test.ts
  - id: openwiki-source-053d7fbcef26c636b2577c85
    resource: repo://design-tool/test/docker-entrypoint.test.ts
  - id: openwiki-source-f1ced6b7680b098a29138fe4
    resource: repo://design-tool/test/rubric-shape.test.ts
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# One-off operator tasks in the container

The design tool image starts one of two things. With no argument it boots the Next standalone web server. With a first argument it runs one bundled operator script instead, then exits. This page covers the second path: which modes exist, what each one touches, how an operator runs one against Aurora, and what the diagnostic modes are allowed to print.

For how the image is built, how Fargate and the ALB are configured, and how boot-time migrations gate a deploy, see [Deployment and observability](deployment-and-observability.md). The rest of this page does not repeat that material.

## How a one-off runs

A one-off is an ECS run-task on the service's own task definition, with the service's own security group. The cluster security group admits no laptop CIDR. Its only ingress on port 5432 comes from the app service's security group and the roster importer's, so an operator cannot reach Aurora from a laptop, and a one-off task is the supported way in. The app service's construct says that a run-task on the same task definition and security group is how migrations reach the cluster.

```mermaid
flowchart LR
  OP["Operator shell"] --> RT["ECS run-task on the service's task definition"]
  RT --> EP["docker-entrypoint.mjs"]
  EP -- "unknown first argument" --> X["Exit 64, no server"]
  EP -- "known mode" --> SC["Bundled script, argv without the mode"]
  SC --> TX["READ ONLY transaction with statement timeout"]
  TX --> DB[("Aurora")]
  SC --> OUT["stdout: ids and aggregates only"]
  OUT --> CW["Task log group in CloudWatch"]
```

The entrypoint runs in a fixed order:

1. It needs a database connection. A pre-set `DATABASE_URL` is used as it is. Otherwise all of `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD` must be present, or the process exits 64. ECS injects the `DB_*` values from the cluster secret.
2. It checks the first argument against its mode table. An unknown name exits 64 with the list of modes. Only a mode name or no argument at all is accepted, so a stray invocation can never start a web server with no load balancer in front of it.
3. It removes the mode from `process.argv`. The target script then sees only its own arguments in `process.argv.slice(2)`. The scripts are unchanged and still run under bun on a laptop.

Because the boot-time migration runs only when there is no argument, a one-off never migrates implicitly. Only the `migrate` mode, or a web boot, applies migrations.

## Modes

Every mode the entrypoint accepts is listed below. "Read-only" means the mode only selects data and prints it. Its target is the file bundled into the image by the Dockerfile's builder stage.

| Mode | Target script | Read-only | Purpose |
|---|---|---|---|
| `migrate` | `db/migrate.mjs` | No | Applies pending Drizzle migrations on demand. |
| `corpus` | `score-corpus.mjs` | No | Runs the essay scoring corpus. It records scoring runs, so it is not read-only. |
| `compare` | `compare-runs.mjs` | Yes | Reads corpus runs and reports how each compares with the teacher's finals. |
| `seed-essays` | `seed-essays.mjs` | No | Seeds pilot essays for the named students. Every student is given explicitly on the command line, so nothing is discovered or fabricated in bulk. |
| `roster-health` | `roster-health.mjs` | Yes | Runs the roster health SQL from the go-live checklist. |
| `ps-reach` | `ps-reach.mjs` | Yes | Checks PowerSchool reachability from the task's network path (token and one category read). It writes nothing. |
| `student-lookup` | `student-lookup.mjs` | Yes | Explains how the join routes resolve one address or student number. |
| `payload-sizes` | `payload-sizes.mjs` | Yes | Prints stored payload size aggregates per category, the evidence for the per-route JSON body caps. |
| `rubric-shape` | `rubric-shape.mjs` | Yes | Prints the rubric structure behind failed AI scores, or lists all-or-nothing criteria. |
| `attempt-events` | `attempt-events.mjs` | Yes | Prints an attempt's event history and whether the secure session began. |
| `seed-staging` | `seed-staging.mjs` | No | Seeds the fictional demo roster and rehearsal accounts. Staging only. |

Notes on specific modes:

- `seed-staging` is documented as refusing to run anywhere except the staging stack. The entrypoint comment says the script itself checks that `SECURE_TEST_DEPLOYMENT` is `staging` and that the database name ends in `_staging`.
- The `attempt-events`, `rubric-shape` and `payload-sizes` modes are the only ones that open an explicit read-only transaction (see below). `roster-health`, `ps-reach` and `student-lookup` are described as read-only in the entrypoint comments.

## Arguments and exit codes

- Anything after the mode name belongs to the target script. Arguments are never read as modes, so `compare --all --csv` reaches the compare script as `["--all","--csv"]`. A label with spaces is passed through intact.
- An unknown first argument exits 64. A mode run with neither `DATABASE_URL` nor the complete `DB_*` set also exits 64.
- `attempt-events` and `rubric-shape` validate their arguments before they open a database connection. They exit 2 on a bad argument, on a value that is not a UUID or session code, or on a missing required flag.

## Read-only diagnostics

The three diagnostic modes share one set of rules. Each reads inside a single transaction that begins with `set transaction read only`, and sets a statement timeout with `set local statement_timeout`. Ids and codes are bound as query parameters, never spliced into SQL.

| Mode | Statement timeout | What the transaction covers |
|---|---|---|
| `attempt-events` | 30 seconds | Attempt rows and their `attempt_events` rows. With `--saves`, also the response rows and revisions of text answers, read only to measure their length. |
| `rubric-shape` | 30 seconds | Response rows joined to items, or the all-or-nothing scan. |
| `payload-sizes` | 60 seconds | One size query per category, because percentiles sort every row of the table. |

The timeout is there so that a table which has grown too large for a one-off fails the task instead of loading the live writer. Because the transaction is read-only, nothing a diagnostic does can change data.

## What the diagnostics print

The one-off task's stdout lands in CloudWatch, so the print rules are the privacy boundary for these modes. The rules are the same in each diagnostic:

- **Attempts and responses are printed by id only.** No name, student number, account id, answer text or client-error message is printed. The `attempt-events` header states this directly.
- **Event detail is printed through an allow-list.** `attempt-events` prints only the known detail keys for each event kind, and each value must pass a check for that key. A value that fails its check prints as `(not printed)`. The events route caps a client's detail only by size, so any key could hold any text, and nothing is printed on the client's word. Lockdown error reasons are reduced to the error domain and code. The `client_error` kind is printed only if it appears on a closed list of kinds the app sends. A kind added to the client prints as `(not printed)` until someone adds it to the list.
- **Rubric output is structure only.** `rubric-shape` prints criterion and level ids, points, and labels cut to 40 characters. It never prints a descriptor, a stem or response text. Its flags (duplicate ids, numbers in labels that disagree with points, numbered parts inside one criterion, and similar) are heuristics. They point to things to check and are not verdicts.
- **Payload output is aggregates only.** `payload-sizes` prints, per category, a row count and p50, p99 and max sizes in KiB. The size expressions are fixed in the script, and nothing from argv reaches the SQL. It prints no id and no per-row line.

### attempt-events

`attempt-events` takes `--attempt` (one or more UUIDs) and `--session` (one or more session codes). Codes are trimmed and upper-cased, and must be 4 to 12 letters or digits. At least one of the two flags is required. For each attempt it prints the status, start and hand-in instants, and a summary. The summary says whether `lockdown_begin` occurred (otherwise it reads `NO lockdown_begin`). It also gives the number of focus gaps, measured from each `focus_loss` to the next `focus_regained` (a loss followed by another loss before any return has no closed gap and is counted as having no return logged), with the total and the longest gap, plus a count per event kind. The timeline lines follow, each with its exact UTC instant. A requested id or code that matches nothing is listed under `not found`.

With `--saves` the report adds one line per kept text answer: its save instant, question number, length in characters, the change from the previous save of that question, whether it is the latest version, and whether the save fell inside a departure or shortly after a return. Answer text is read only to measure it and never printed.

### rubric-shape

`rubric-shape` has two forms. `--response` takes response ids, usually copied from `essay_score_failed` log lines, and maps each to its item and rubric as the scorer sees it. `--all-or-nothing` lists every AI or hybrid item whose rubric has a criterion worth two or more points with only full and zero levels. It prints the item ids, type, method and status, and a tally by type, method and status. That scan is the same one the blocking save rule uses.

### payload-sizes

`payload-sizes` takes no arguments. It measures seven categories: items, rubrics, assessments, item sets, the stored answer text, event detail, and peek image uploads. Each category's `octet_length` is taken over the JSON text its route would send. The results inform the per-route body caps described in [Input limits](../architecture/input-limits.md).

## Modes that write

`migrate`, `corpus`, `seed-essays` and `seed-staging` change the database, and so does a web boot's migration step. Before running one, check that the target database is the one intended. Two modes have their own guards: `seed-staging` is staging-only, and `seed-essays` is meant for the deployed database but only for the students named on its command line. Schema changes apply inside a single transaction, so a failed migration leaves the schema unchanged, as the deployment page explains.

## Tests

- `design-tool/test/docker-entrypoint.test.ts` runs the entrypoint with node against stub targets copied beside it, the same way the container's command runs it. It checks that a web boot migrates before serving, that `SKIP_MIGRATE_ON_START=1` skips the migration, that a failed boot migration exits non-zero without starting the server, that each named mode runs its own target, that arguments pass through intact, that an unknown mode exits 64, and that the `DB_*` values assemble `DATABASE_URL` for a mode too. It also checks that the Dockerfile has a `bun build` line and a COPY line for every mode target, so a mode cannot point at a script the image does not contain.
- `design-tool/test/attempt-events.test.ts` and `design-tool/test/rubric-shape.test.ts` use sentinel strings (names, student numbers, messages, descriptors) and assert that they never appear in the printed output. They also cover the summary and flag logic. A change that lets free text reach stdout should fail these tests.

## Caveats

- The `oneoff-aurora.sh` wrapper that the script headers name exists in the repository's infra scripts, but it could not be read while this page was researched. The run-task description above therefore comes from the entrypoint, the app service's construct comments and the script headers.
- The scripts for `seed-essays`, `roster-health`, `ps-reach`, `student-lookup` and `seed-staging` are present in `design-tool/scripts/` and the Dockerfile's builder stage bundles each of them, but their source could not be read while this page was researched. Their behavior is described from the entrypoint's comments only. Read the script itself before relying on a detail of any of them.

## Related pages

- [Deployment and observability](deployment-and-observability.md): image build, Fargate service, boot migrations and the health check.
- [CI and automation workflows](ci-and-automation.md): the scheduled and pull-request automation that surrounds these modes.
- [Testing and validation](../testing/testing-and-validation.md): the wider test suite.
- [Sittings and attempts](../design-tool/sittings-and-attempts.md): the attempt and session model that `attempt-events` reads.
