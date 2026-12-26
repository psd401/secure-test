// Container boot shim (ECS deploy slice 3, docs/ecs-deploy-plan.md).
//
// Assembles DATABASE_URL at boot from the Aurora credentials secret, then
// hands off to the Next standalone server. Same URL shape as the roster
// importer's databaseUrlFromSecret (lib/roster/syncHandler.ts:275) —
// encodeURIComponent on user/password, sslmode=require.
//
// The secret's JSON keys arrive as individual DB_* env vars via ECS-native
// secret injection (infra/lib/app-service.ts maps them with
// ecs.Secret.fromSecretsManager(secret, key)) rather than an SDK
// GetSecretValue call here: the standalone file trace doesn't carry
// @aws-sdk/client-secrets-manager, the read grant lands on the ECS
// execution role where ECS expects it, and there is no boot-time API call
// to retry. A pre-set DATABASE_URL (local docker runs) wins untouched.
//
// One-off modes (infra slice, 2026-09-01; extended by slice 4 of
// docs/scoring-corpus-design.md, 2026-09-14): a first argument names a
// bundled operator script to run INSTEAD of the server, then exits. Each is
// bundled by `bun build` in the Dockerfile's builder stage because the
// runtime image has no bun and the standalone trace does not carry
// drizzle-orm/postgres as resolvable modules.
//
//   migrate       → db/migrate.mjs     (infra/README.md "Migrating Aurora")
//   corpus        → score-corpus.mjs   (README "Corpus runs on Aurora")
//   compare       → compare-runs.mjs
//   seed-essays   → seed-essays.mjs    (README "Seeding pilot essays")
//   roster-health → roster-health.mjs
//   ps-reach      → ps-reach.mjs      (read-only PowerSchool check)
//   student-lookup → student-lookup.mjs (read-only; README "Student lookup")
//   payload-sizes → payload-sizes.mjs (read-only aggregates; README "Payload sizes")
//   rubric-shape  → rubric-shape.mjs  (read-only; README "Rubric shapes")
//   attempt-events → attempt-events.mjs (read-only; README "Attempt events")
//   seed-staging  → seed-staging.mjs  (STAGING only; README "Staging")
//   hold-open     → hold-open.mjs     (waits; infra/scripts/query-aurora.sh tunnels through it)
//
// A one-off ECS run-task on the service's own task definition is how any of
// these reaches Aurora now that the cluster SG has no laptop CIDR
// (infra/scripts/oneoff-aurora.sh; migrate-aurora.sh wraps it). Any other
// argument is refused rather than silently booting a stray web server with
// no load balancer in front.
//
// Everything after the mode is the script's own argv: process.argv is
// spliced so the mode disappears and each script's `process.argv.slice(2)`
// sees exactly the pass-through arguments. The scripts are unchanged and
// still run byte-identically under bun locally.

const MODES = {
  migrate: "../db/migrate.mjs",
  corpus: "./score-corpus.mjs",
  compare: "./compare-runs.mjs",
  // Pilot essay seeding (docs/scoring-corpus-design.md §Progress,
  // 2026-09-15). Unlike seed-attempts this one is MEANT to run against the
  // deployed database: every student is named explicitly on the command
  // line, so nothing is discovered and nothing is fabricated in bulk.
  "seed-essays": "./seed-essays.mjs",
  // Roster health, the SQL from the go-live checklist. Read-only, and the
  // only way to run it against Aurora now that the cluster SG has no laptop
  // CIDR.
  "roster-health": "./roster-health.mjs",
  // Read-only PowerSchool reachability check (docs/gradebook-push-design.md):
  // token + one category read through the task's own network path and
  // POWERSCHOOL_* values. Writes nothing.
  "ps-reach": "./ps-reach.mjs",
  // Why can't this student get in? (roadmap U-11, 2026-09-30): the join
  // routes' own resolution for one address or student number. Read-only.
  "student-lookup": "./student-lookup.mjs",
  // Stored payload sizes (2026-10-25): p50 / p99 / max bytes per category,
  // the evidence for the per-route JSON body caps. Read-only, aggregates
  // only — no id, no content.
  "payload-sizes": "./payload-sizes.mjs",
  // Rubric shapes behind failed AI scores: response ids from
  // `essay_score_failed` lines → each item's rubric ids, points and short
  // labels. Read-only; no descriptor, stem or student text.
  "rubric-shape": "./rubric-shape.mjs",
  // Attempt event history (2026-12-10): did the secure session begin, how
  // long were the focus gaps. Read-only; ids and event kinds only.
  "attempt-events": "./attempt-events.mjs",
  // Renderer slice 2 (D-7): the fictional demo roster plus the rehearsal's
  // real accounts, on the STAGING stack only — the script itself refuses
  // anywhere SECURE_TEST_DEPLOYMENT is not "staging" or the database name
  // does not end in _staging.
  "seed-staging": "./seed-staging.mjs",
  // Does nothing for a few minutes (2026-12-22): the task that
  // infra/scripts/query-aurora.sh forwards a laptop's psql through, now that
  // the cluster has no public address.
  "hold-open": "./hold-open.mjs",
};

const mode = process.argv[2];
if (mode !== undefined && !Object.hasOwn(MODES, mode)) {
  console.error(
    `docker-entrypoint: unknown mode "${mode}" — no argument boots the server; ` +
      `modes: ${Object.keys(MODES).join(", ")}.`,
  );
  process.exit(64);
}
// Drop the mode so the target script's process.argv.slice(2) is its own args.
if (mode !== undefined) process.argv.splice(2, 1);

if (!process.env.DATABASE_URL) {
  const missing = ["DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD"]
    .filter((k) => !process.env[k]);
  if (missing.length > 0) {
    console.error(
      `docker-entrypoint: no DATABASE_URL and missing ${missing.join(", ")} — ` +
        "set DATABASE_URL directly or inject the DB_* vars from the cluster secret.",
    );
    process.exit(64);
  }
  const user = encodeURIComponent(process.env.DB_USER);
  const pass = encodeURIComponent(process.env.DB_PASSWORD);
  const { DB_HOST, DB_PORT, DB_NAME } = process.env;
  process.env.DATABASE_URL = `postgres://${user}:${pass}@${DB_HOST}:${DB_PORT}/${DB_NAME}?sslmode=require`;
}

// DS-1 (docs/roadmap-2026-09.md "Deploy safety", 2026-09-25): the server boot
// applies pending migrations FIRST. The new task only starts listening — and
// so only passes the ALB health check — once they applied; a failing one
// throws here, the container exits non-zero, ECS's circuit breaker rolls the
// deploy back and the old task keeps serving. Drizzle applies all pending
// migrations in one transaction, so a failure leaves the schema untouched.
// SKIP_MIGRATE_ON_START=1 in the task environment turns this off without a
// new image (migrate-aurora.sh remains the manual path).
if (mode === undefined && process.env.SKIP_MIGRATE_ON_START !== "1") {
  console.log("docker-entrypoint: applying migrations before the server starts");
  await import(new URL("../db/migrate.mjs", import.meta.url).href);
}

await import(
  new URL(mode === undefined ? "../server.js" : MODES[mode], import.meta.url).href,
);
