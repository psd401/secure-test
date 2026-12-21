---
type: operations-guide
title: CI and automation workflows
description: Covers the three GitHub Actions workflows that automate the wiki update, Claude pull-request review and Dependabot auto-merge, including their triggers, permissions, concurrency and repository/actor guards, and the secrets they pass by name.
tags: [github-actions, ci, automation, openwiki, claude-review, dependabot, permissions, concurrency]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-21T08:03:23.532Z
sources:
  - id: openwiki-source-79b37831c9c81206da1d88ec
    resource: repo://.github/dependabot.yml
  - id: openwiki-source-a2f4abc06f837a45024baadd
    resource: repo://.github/workflows/claude-review.yml
  - id: openwiki-source-0767dcdcf3570ba72e794f9b
    resource: repo://.github/workflows/dependabot-auto-merge.yml
  - id: openwiki-source-6d4b4e707b8d60b6ccfa3425
    resource: repo://.github/workflows/openwiki-update.yml
  - id: openwiki-source-e119253b3c3737247dc63f2a
    resource: repo://.openwikiignore
generated: { by: "openwiki/0.9.0", at: "2026-12-21T08:03:23.532Z" }
---

# CI and automation workflows

This page describes the GitHub Actions workflows under `.github/workflows/` that are about automation rather than the main build: the weekly OpenWiki update, the Claude review of pull requests, and Dependabot auto-merge. The main CI pipeline (`ci.yml`) and the CodeQL workflows are covered in [Deployment and observability](deployment-and-observability.md) and [Testing and validation](../testing/testing-and-validation.md).

All three automation workflows call reusable workflows from the organization repository `PSD401/.github`. Each caller pins the reusable workflow to the same commit, `498efc8d277028669f871439e34e0a1998e8e61c`, and keeps the human-readable tag `# v1.25.0` beside it. The reusable workflow files are not in this repository, so the behavior described below for the reusable side comes only from the caller comments, not from reading the reusable source.

## Summary

| Workflow | Triggers | Repository guard | Job-level permissions requested | Secrets passed (names only) |
| --- | --- | --- | --- | --- |
| `openwiki-update.yml` (OpenWiki Update) | `workflow_dispatch`, weekly `schedule` (no `push`) | `github.repository == 'psd401/secure-test'` | `contents: write`, `pull-requests: write` | `BEDROCK_API_KEY`, `PSD_AUTOMATION_APP_PRIVATE_KEY` |
| `claude-review.yml` (Claude Review) | `pull_request` with types `opened`, `synchronize`, `ready_for_review`, `reopened` | Repository check and `github.actor != 'dependabot[bot]'` | `contents: read`, `pull-requests: read`, `issues: read`, `id-token: write` | `BEDROCK_API_KEY` |
| `dependabot-auto-merge.yml` (Dependabot auto-merge) | `pull_request` (default types) | Only `github.event.pull_request.user.login == 'dependabot[bot]'` | `contents: write`, `pull-requests: write` (workflow-level `permissions: {}`) | none |

## OpenWiki update (`openwiki-update.yml`)

This workflow regenerates the wiki in the repository by calling the reusable `reusable-openwiki.yml` with `base_branch: main`.

**Triggers and schedule.** The workflow runs on two triggers only:

- `workflow_dispatch`, for a manual run.
- `schedule` with cron `0 8 * * 1`, which is 08:00 UTC every Monday.

There is deliberately no `push` trigger. The comment in the file gives two reasons. First, since `reusable-openwiki` v1.2.2 a push-triggered run skips its job unless `run_on_push` is set, so a push trigger would not rebuild the wiki anyway. Second, the team chose a weekly rebuild (recorded in the comment as agreed on 2026-11-17) to save Actions minutes and to reduce the number of bot pull requests. A change merged to `main` therefore reaches the wiki at the next weekly run or at a manual dispatch.

**Concurrency.** The job uses the concurrency group `openwiki` with `cancel-in-progress: true`. When several merges happen in a row, a newer run cancels an older one that is still in progress. The comment explains that each full regeneration would otherwise be queued, and that only the output of the last one survives, so cancelling superseded runs wastes nothing.

**Repository guard.** The job runs only when `github.repository == 'psd401/secure-test'`. The comment says forks have neither access to the organization's reusable workflows nor its secrets, so without the guard the run would fail on a fork on every push. The comment says the comparison is case-insensitive.

**Permissions.** The caller requests `contents: write` and `pull-requests: write`. The comment notes that the caller must grant these explicitly because the organization default token is read-only, and that the reusable workflow cannot raise its own permissions.

**Secrets.** Two secrets are passed through to the reusable workflow: `BEDROCK_API_KEY` and `PSD_AUTOMATION_APP_PRIVATE_KEY`. Their values are stored in GitHub secrets and are not recorded in the repository.

**Scope of what is generated.** The wiki generator reads the repository except for paths listed in `.openwikiignore`. That file uses gitignore syntax and excludes operational material, such as leak-prevention configuration (`.gitleaks.toml`, `.githooks/`), environment templates (`**/.env*`, `**/*.example*`), operator scripts that reach production systems (`design-tool/scripts/ps-*.ts`, `design-tool/scripts/student-lookup.ts`), and student-data-shaped fixtures (`**/*.csv`, `**/*.xlsx`). The file states that the repository is public and that the exclusions keep operational and lockdown detail out of the organization wiki. Changes to `.openwikiignore` change what future update runs can read.

## Claude review (`claude-review.yml`)

This workflow calls `reusable-claude-review.yml` on pull requests.

**Triggers.** The workflow runs on `pull_request` events of types `opened`, `synchronize`, `ready_for_review` and `reopened`. It has no branch filter, so every pull request in the repository that matches those event types starts a review.

**Guards.** The job runs only when both conditions hold:

- `github.repository == 'psd401/secure-test'`, for the same fork reason as the wiki update.
- `github.actor != 'dependabot[bot]'`. The comment says that Dependabot-triggered callers cannot grant `id-token: write` to a reusable workflow, which makes the run end in `startup_failure`. The reusable workflow also guards itself, and the comment says both checks are needed.

**Permissions.** The caller requests `contents: read`, `pull-requests: read`, `issues: read` and `id-token: write`. The `id-token: write` permission is the one the organization default token does not provide, and the comment notes that the caller must grant it.

**Secrets.** Only `BEDROCK_API_KEY` is passed to the reusable workflow.

## Dependabot auto-merge (`dependabot-auto-merge.yml`)

This workflow turns on auto-merge for qualifying Dependabot pull requests. The header comment states the policy: it applies only when every update in the pull request is a patch to a development dependency, or a patch or minor bump of the shared workflows in `PSD401/.github`. The header cites `standards/04-security.md` rule 4 as the source of this policy. GitHub merges the pull request once its required checks pass, and every other pull request waits for a person.

**Triggers and guard.** The workflow runs on `pull_request`, with the default event types. The job runs only when `github.event.pull_request.user.login == 'dependabot[bot]'`. Unlike the other two workflows, this one has no repository-name guard.

**Permissions.** The workflow sets `permissions: {}` at the top level, so the default token has no permissions. The job then requests `contents: write` and `pull-requests: write`.

**Inputs.** The caller passes `merge_method: squash` and `psd_reusable_pins: true`. The header comment says that `merge_method` must be a method the repository allows, which is `merge`, `squash` or `rebase`. No secrets are passed.

**Related configuration.** `.github/dependabot.yml` is what produces the pull requests this workflow handles. It tracks the `github-actions` ecosystem weekly, applies a 7-day cooldown by default, and groups `github/codeql-action*` updates into one pull request so that the CodeQL init and analyze steps move to the same version together. The cooldown excludes `PSD401/.github/*`, so updates to the organization's own reusable workflows are proposed without waiting; the file's comment cites `standards/04` rule 4 for this exemption and notes that Dependabot matches the pattern case-sensitively, so it is written the way the `uses:` lines write the owner. The file's comment explains that `standards/06` section 4 requires SHA-pinned `uses:` references, which Dependabot keeps current.

## Control flow

```mermaid
flowchart TD
  A[pull_request event] --> B{actor is dependabot?}
  B -- yes --> C[dependabot-auto-merge job]
  C --> D[reusable auto-merge, squash]
  B -- no --> E{repository is psd401/secure-test?}
  E -- yes --> F[claude-review job, id-token write]
  E -- no --> G[skipped]
  H[weekly cron or workflow_dispatch] --> I{repository is psd401/secure-test?}
  I -- yes --> J[openwiki job, group openwiki, cancel in progress]
  I -- no --> K[skipped]
```

The diagram shows the job-level `if` conditions. Dependabot pull requests reach only the auto-merge job, because the review job excludes the Dependabot actor. The wiki job runs on the schedule and on manual dispatch only.

## Operational notes

- **Changing a reusable pin.** Each caller pins the same SHA. All three callers currently reference the same commit. Moving to a new reusable version means updating the SHA and the `# v1.24.0` tag comment in each caller that should move; the repository's Dependabot `github-actions` updates (see above) are the mechanism that proposes such bumps.
- **Forks.** The OpenWiki and Claude review jobs skip on forks by repository name. The Dependabot auto-merge job has no repository guard, but it runs only for pull requests opened by `dependabot[bot]`.
- **Missing reusable sources.** Because the reusable workflows live outside this repository, the steps and failure modes inside them are not visible in this repository's files. Check the run in the `PSD401/.github` source for the pinned version.
- **Stale ignore entries.** `.openwikiignore` lists `.github/workflows/scan.yml` and `.github/workflows/security-scan.yml`, but those files are not present in `.github/workflows/` at the time of writing. The entries remain harmless; they only matter if those files are added.
