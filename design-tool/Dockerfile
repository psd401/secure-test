# Fargate image for the design tool (docs/ecs-deploy-plan.md slice 1).
# Build from the REPO ROOT — the bun workspace needs packages/ in context:
#   docker build -f design-tool/Dockerfile .
#
# Base pins (2026-08-31): node 22.23.2 = current LTS patch on Docker Hub;
# bun 1.3.6 = the root package.json packageManager pin. Bump both here
# deliberately, not by floating tags. No network egress during `next build`
# — fonts are vendored (app/fonts/, plan decision 1.4).

FROM node:22.23.2-slim AS builder
# next's CLI needs node; bun is only the package manager + script runner.
COPY --from=oven/bun:1.3.6 /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /repo

# Workspace manifests first so the install layer caches across src edits.
COPY package.json bun.lock ./
COPY packages/schema/package.json packages/schema/package.json
# Renderer slice 3: the design tool imports @secure-test/renderer (manifest
# verification, the compiled-in public keys), so the workspace link must
# exist at install time or the frozen install refuses.
COPY packages/renderer/package.json packages/renderer/package.json
# Graphing calculator (row DC): a workspace member, so the frozen install
# refuses without its manifest even before the design tool imports it.
COPY packages/graphing/package.json packages/graphing/package.json
# Editor redesign PR 1 (#118): packages/markup is a workspace member that the
# design tool imports as @secure-test/markup; without its manifest here the
# frozen install refuses ("Workspace dependency not found").
COPY packages/markup/package.json packages/markup/package.json
COPY design-tool/package.json design-tool/package.json
RUN bun install --frozen-lockfile

COPY packages packages
COPY design-tool design-tool
ENV NEXT_TELEMETRY_DISABLED=1
RUN cd design-tool && bun run build
# Migration runner (infra slice, 2026-09-01): the standalone trace carries
# neither bun nor drizzle-orm/postgres as resolvable modules (Next bundles
# them into the server chunks), so db/migrate.ts is bundled into one
# self-contained ESM file that plain node runs. Lives next to db/migrations
# because migrate.ts resolves the folder relative to its own location.
RUN cd design-tool && bun build db/migrate.ts --target=node --format=esm --outfile db/migrate.mjs
# Corpus runner + run comparison (slice 4 of docs/scoring-corpus-design.md),
# bundled the same way and for the same reason. `bun build` inlines
# @aws-sdk/client-bedrock-runtime along with drizzle/postgres, so the only
# imports left in either output are node builtins — no @napi-rs-style copy
# rule is needed. They sit in scripts/ next to the entrypoint, which imports
# them as siblings.
RUN cd design-tool && bun build scripts/score-corpus.ts --target=node --format=esm --outfile scripts/score-corpus.mjs \
 && bun build scripts/compare-runs.ts --target=node --format=esm --outfile scripts/compare-runs.mjs
# Pilot essay seeding + roster health (infra/README.md "Seeding pilot essays"
# and "Roster health on Aurora"), bundled the same way and for the same
# reason: the runtime image has no bun, and drizzle/postgres are not
# resolvable modules in the standalone trace.
RUN cd design-tool && bun build scripts/seed-essays.ts --target=node --format=esm --outfile scripts/seed-essays.mjs \
 && bun build scripts/roster-health.ts --target=node --format=esm --outfile scripts/roster-health.mjs \
 && bun build scripts/ps-reach.ts --target=node --format=esm --outfile scripts/ps-reach.mjs \
 && bun build scripts/student-lookup.ts --target=node --format=esm --outfile scripts/student-lookup.mjs \
 && bun build scripts/payload-sizes.ts --target=node --format=esm --outfile scripts/payload-sizes.mjs \
 && bun build scripts/rubric-shape.ts --target=node --format=esm --outfile scripts/rubric-shape.mjs \
 && bun build scripts/attempt-events.ts --target=node --format=esm --outfile scripts/attempt-events.mjs \
 && bun build scripts/seed-staging.ts --target=node --format=esm --outfile scripts/seed-staging.mjs \
 && bun build scripts/hold-open.ts --target=node --format=esm --outfile scripts/hold-open.mjs

FROM node:22.23.2-slim AS runner
# Build stamp (docs/observability-design.md slice 3 follow-up): the git
# commit the image was built from, passed by the CDK image asset as a build
# arg. Surfaced on /api/health and written into feedback.app_commit. Empty
# when built by hand without --build-arg.
ARG APP_COMMIT=""
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    APP_COMMIT=$APP_COMMIT
WORKDIR /app

# Standalone layout mirrors the workspace (outputFileTracingRoot = repo
# root): server.js sits under design-tool/. Next 16 copies public/ into
# the standalone output but NOT .next/static — that one is manual.
COPY --from=builder /repo/design-tool/.next/standalone ./
COPY --from=builder /repo/design-tool/.next/static ./design-tool/.next/static
COPY --from=builder /repo/design-tool/public ./design-tool/public
# Multi-source stimulus slice 5 (docs/multi-source-stimulus-design.md, spike
# S4): @napi-rs/canvas is a serverExternalPackage, so the route requires it
# at runtime by name. The trace copies the package's real files into
# node_modules/.bun/… but writes no `design-tool/node_modules/@napi-rs/canvas`
# link (only `next` gets one), and the require then fails — the extractor's
# guard hides that as "no vector figures". Copying bun's own symlink from the
# builder restores the resolution path; it points at the traced store.
COPY --from=builder /repo/design-tool/node_modules/@napi-rs ./design-tool/node_modules/@napi-rs
# Boot shim (slice 3): assembles DATABASE_URL from the ECS-injected DB_*
# secret vars, then imports server.js — or, with a mode as its argument, one
# of the bundled operator scripts (`migrate`, `corpus`, `compare`,
# `seed-essays`, `roster-health`, `ps-reach`, `student-lookup`, `payload-sizes`,
# `rubric-shape`, `attempt-events`, `seed-staging` — the last refuses anywhere
# but the staging stack; a one-off ECS run-task, infra/README.md "Migrating
# Aurora" and "Corpus runs on Aurora"). Local runs that set DATABASE_URL
# directly pass straight through.
COPY --from=builder /repo/design-tool/scripts/docker-entrypoint.mjs ./design-tool/scripts/docker-entrypoint.mjs
COPY --from=builder /repo/design-tool/scripts/score-corpus.mjs ./design-tool/scripts/score-corpus.mjs
COPY --from=builder /repo/design-tool/scripts/compare-runs.mjs ./design-tool/scripts/compare-runs.mjs
COPY --from=builder /repo/design-tool/scripts/seed-essays.mjs ./design-tool/scripts/seed-essays.mjs
COPY --from=builder /repo/design-tool/scripts/roster-health.mjs ./design-tool/scripts/roster-health.mjs
COPY --from=builder /repo/design-tool/scripts/ps-reach.mjs ./design-tool/scripts/ps-reach.mjs
COPY --from=builder /repo/design-tool/scripts/student-lookup.mjs ./design-tool/scripts/student-lookup.mjs
COPY --from=builder /repo/design-tool/scripts/payload-sizes.mjs ./design-tool/scripts/payload-sizes.mjs
COPY --from=builder /repo/design-tool/scripts/rubric-shape.mjs ./design-tool/scripts/rubric-shape.mjs
COPY --from=builder /repo/design-tool/scripts/attempt-events.mjs ./design-tool/scripts/attempt-events.mjs
COPY --from=builder /repo/design-tool/scripts/seed-staging.mjs ./design-tool/scripts/seed-staging.mjs
COPY --from=builder /repo/design-tool/scripts/hold-open.mjs ./design-tool/scripts/hold-open.mjs
COPY --from=builder /repo/design-tool/db/migrate.mjs ./design-tool/db/migrate.mjs
COPY --from=builder /repo/design-tool/db/migrations ./design-tool/db/migrations

USER node
EXPOSE 3000
CMD ["node", "design-tool/scripts/docker-entrypoint.mjs"]
