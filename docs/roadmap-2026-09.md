# Roadmap, September 2026 — what comes after the client-fixes batch

Written 2026-09-03 from James's four adds (a client UI and branding pass; a
feedback button that logs and emails; error tracking on both sides;
reporting with in-app views, PDF / CSV exports and gradebook integration)
set against what the roadmap docs, the code and the deployed stack actually
show. Decisions marked **D-n** are James's (2026-09-03). Each batch below
has, or will have, its own design page; this page is the order and the why.

## What is more pressing than any of the four (found, not previously tracked)

- **Verification debt.** 29 rows from the 2026-09-03 batch are deployed
  and unrun (`docs/design-tool-manual-checks.md` rows 57–58; 27 client
  rows in `client/MANUAL-CHECKS.md`), plus ~10 E6 / E7(b) client rows.
  One student sitting closes them. Nothing to design.
- **The client has never been packaged.** No git tag, no GitHub release,
  no `.pkg`, no Installomator label; the `psd-sign` recipe has never run
  for it; the build is development-signed only (`client/README.md`). The
  App ID changed 2026-09-03 and the real-session lockdown row has not been
  re-run on it. Every student Mac, and the batched IT afternoon (the
  shipping identity's grants, Jamf scope, the dictation profile), depends
  on this — the IT request itself says "before the client is packaged for
  Installomator" (internal — see the ops repository).
- **Scoring hygiene.** Auto-scoring runs only when a teacher triggers the
  score pass — `submit` flips status and nothing else
  (`app/api/attempts/[attemptId]/submit/route.ts`); F-1: a saved drawing
  cannot be viewed or scored (the queue renders it blank, nothing reads
  `response_uploads` back); the results path carries `ssid` (usually blank)
  and a name, no student number or section, though the roster joins exist
  (`lib/roster/queries.ts`, the attendance view). Size S, high value, and a
  prerequisite for every reporting feature.
- **Also on the books:** row 19 (the colleague run — the one explicit
  pre-pilot gate), row 29 (needs a second staff account), no pilot date or
  population decided (`docs/plan.md` 6.13 — D-0 below: "soon").
- **Structural gaps with no ticket:** the live stack has no CloudWatch
  alarms, no log retention and no error alerting (the health check is a
  liveness probe and stays green while every DB page 500s); the student
  client has never had a UX or accessibility pass although it is the
  surface DOJ Title II binds (`docs/ux-pass-1.md` §a11y); the
  `color_contrast` / `optional_font` / `zoom` accommodations the catalog
  offers teachers are not implemented in the client at all.

## The order (D-1, James: OK; "we can change these later" — yes)

| # | Batch | Design page | Why here | Line |
|---|---|---|---|---|
| 0 | Run the 29 rows + row 19 | — | students hit unverified code otherwise | James + Chrome |
| 0b | **Client fixes from the 2026-09-03 sitting**: hotspot regions overlaid on the image (the renderer has never had CSS — four grey buttons under the picture), the math preview on every short-text answer, match marked answered only when every pair is set | this page, "Findings from the 2026-09-03 sitting" | a shipped defect plus two one-line fixes; one rebuild, ahead of the first package | client, ∥ with 1 |
| **S** | **Multi-source stimulus** (2026-09-09, from the first pilot assessment: one essay prompt followed by four labelled sources and three vector charts — the import returned the essay alone): `sources: [{label, text}]` on a set, a `side_by_side` layout, source tabs in the client, the prompt rewritten for single-question sets with sources after the prompt, vector charts rasterised on the server (spike S4) | `docs/multi-source-stimulus-design.md` | **NOW, ahead of everything queued (D-5 there)** — it is the initial pilot assessment; slice 1 (line breaks) built 2026-09-09 | both sides |
| **S-f** | **Multi-source follow-ups from the 2026-09-09 sitting** (`docs/multi-source-stimulus-design.md` §Progress "Findings"; decisions D-7…D-9 there — James 2026-09-09: both zoom parts, autosave, fullscreen stays the launch default). In build order: **C-2** `$` directly before a digit never opens KaTeX — design-tool `renderLatex` / `renderItemContent` AND the client's auto-render pass, importer prompt writes currency as `\$`, tests both sides; **C-1** the client evaluates `WIDE` on the first layout pass after the session is active (not at script start) and gains a student toggle "Sources beside / above the question" (in-memory per set; the passage page + collapsed pane presentation stays); **C-4** `WKWebView.allowsMagnification` on, 1×–3×, Session menu "Actual size" Cmd-0, AND click-to-enlarge on any image in a stem or source (overlay, Esc / click closes); **C-6** the Accommodations tab autosaves (debounced PATCH per change, saving / saved indicator, Save button goes); **C-7** the dev launcher forwards `SECURE_TEST_NO_FULLSCREEN` (dev only — fullscreen remains the default); then re-run the two VoiceOver rows (Quick Start dismissed outside a session first). Ships as **client v1.2.0** (slice 4 + C-1 + C-2 + C-4) and one deploy (C-2 server + C-6). **ALL FIVE BUILT 2026-09-09** (`508d7d6` C-2, `8f9f09a` C-1, `e61d95b` C-6, `9c7d28c` C-7, `f6bfaa6` C-4; note §Progress "Row S-f progress" is the record); rows written, NOT run; nothing deployed, no release yet | `docs/multi-source-stimulus-design.md` | the pilot document shows C-2 on its own Source B; C-1 is what the student sees first in a real session | **fresh session — start here.** Main session Fable / medium orchestrates, one commit per slice, diffs reviewed + checks re-run in the main session before each commit. C-2: two **Opus 5 / medium** agents in parallel (design-tool renderer + tests ∥ client auto-render pre-pass + JSC tests — disjoint files, same checkout). C-1: **Opus 5 / medium** agent (client; the note's C-1 entry is the spec), M. C-4: **Opus 5 / medium** agent (client), S. C-6: **Sonnet 5 / medium** agent (design-tool), S. C-7: main session, XS. Rows: **Sonnet 5 / medium** per client slice into `client/MANUAL-CHECKS.md`; teacher rows for C-2 / C-6 into `docs/design-tool-manual-checks.md`. Release + deploy: James by hand (`client/RELEASING.md`, the deploy script pattern) |
| 1 | **Scoring hygiene** — BUILT 2026-09-03 (`eb2c969` / `df899b2` / `7d9a3e0`, rows 59–61 unrun): auto-score on submit, F-1 drawing viewer, student number + section on results and CSV | `docs/reporting-design.md` R0 | unblocks scoring and everything in 5 | design tool |
| 2 | **Package + sign the client** — **v1.0.0 2026-09-07, v1.1.0 PUBLISHED 2026-09-08** (hand-install row ✅ 2026-09-14 through Jamf — **batch 2 COMPLETE**): v1.0.0 published on `psd401/secure-test` (notarized app + pkg), real AAC session on the notarized build, D-R4 no PPPC, IT handoff drafted (ops repo); fleet scope pending; with the AppKit half of branding (icon, accent, one name, About / version, build stamp), and fix the `psd-sign` skill; its real-session hand-run re-checks predictive text in the essay (finding 8.4) | `docs/client-release-plan.md` (+ `docs/client-ui-pass-design.md` slice C) | gates the pilot and the IT afternoon; the first package is what IT and students see | client + release |
| 2b | **Public repository**: sweep, squash, move development there; archive this repo; a private ops repo for what stays internal | `docs/public-release-plan.md` | the release's `gh release` needs a public home; runs beside 2 and must finish before 2's release slice | docs + infra config, ∥ with 2 |
| 3 | **Observability** — **BUILT + DEPLOYED rev 12 2026-09-07** (Aurora 0028); teacher rows 62–68 ✅ incl. feedback email + synthetic alarm; client rows + row 67 open | `docs/observability-design.md` | shared SNS → email plumbing, events-table pattern, version stamp, one deploy; hear from classrooms you are not in | both sides |
| 4 | **Client UI pass** — **BUILT 2026-09-07, HAND-RUN 2026-09-08** (three real-session passes; drag → pointer tracking after the HTML5 drop failed under LockedDownWebView; S-0…S-9 fixed the same day; fullscreen by default); open: VoiceOver pass, per-pair contrast screenshots; SHIPPED in v1.1.0 | `docs/client-ui-pass-design.md` slices A, B, D | largest hand-run burden, better with error signal in place; the accommodations half is equity work and may move ahead if a sitting with accommodated students comes first | client |
| 5 | **Reporting R1–R2** — **R1 + print report BUILT + merged 2026-09-07 evening**, deploy started (rev 13 expected); gradebook CSV WAITS for sample exports (D-R3); rows 69–74 / R2-P1…P6 unrun | `docs/reporting-design.md` | shape it with the first real sittings; E11 waits for the same teacher input | design tool, ∥ with 4 |
| 6 | **Reporting R3**: gradebook integration — **researched + designed 2026-09-22**: "Send to gradebook" into PowerTeacher Pro (PSD plugin on the `/ws/xte/` API, IT writes it; DCIDs join the extract) or Schoology (three-legged OAuth per teacher, REST v1); one destination per send | `docs/gradebook-integration-research.md` (survey + IT's findings) → `docs/gradebook-push-design.md` (D-1…D-7, slices 0–5, nothing built) | waits on IT: plugin on a test instance + OAuth pair, three extract columns, a Schoology app | design tool; slice 1 Sonnet 5, 2 ∥ 3 Opus 5, 4 Sonnet 5 |
| 4b | **Math entry** — **design note + slices 1a / 1b BUILT 2026-09-08 evening** (`docs/math-entry-design.md` §Progress; rows in `client/MANUAL-CHECKS.md` unrun; 1a needs a deploy, 1b the next client release; spike post-pilot) — (James, 2026-09-08, S-6): a calculator-style keypad for short-text math (fractions, exponents, roots, Greek, ±, ×, ÷ — inserts KaTeX-safe text and re-renders the preview), plus a **spike** on handwriting recognition from the touchpad (Vision `VNRecognizeTextRequest` over a stroke image; PencilKit is iOS-only) | `docs/client-ui-pass-design.md` findings table; design note first | asked for after the first sitting; the keypad closes the `\mathrm{…` confusion for good, handwriting is a maybe | client — **fresh session**; design note Fable / high; keypad Opus 5 / medium (one slice, M); handwriting spike Opus 5 / high (half a day, go / no-go), post-pilot unless the spike is cheap |
| 4b-f | **Math entry follow-ups** (from `docs/math-entry-design.md` §Follow-ups, 2026-09-08; unscheduled): a per-item teacher flag `math_input` so the keypad opens without a `$` in the stem (schema + editor + both bundles + migration); the editor's key field gets the same symbol keys and a hint naming the equivalence rules, and the review queue / results / print render a student's short-text answer through KaTeX as the client does; numeric equivalence for short text (`1/2` ≡ `0.5`, tolerance — adjacent to E11, James's policy); Greek case kept in the fold if a teacher needs `Δ` ≠ `δ`; a "next slot" key if the rows show students lost between `}` and `{`; the drawing toolbar onto the same roving tabindex (BUILT 2026-09-16, v1.3.4); the handwriting spike (post-pilot, §Handwriting of that page) | `docs/math-entry-design.md` | recorded when 4b was designed; none blocks the keypad | unscheduled |
| **R** | **Rubric upload + AI feedback for the pilot** (James, 2026-09-11): upload a rubric (PDF / DOCX / Markdown / paste; PDF and DOCX as Converse document blocks) → proposed `RubricSchema` with warnings, missing points auto-assigned; a per-teacher rubric library with copy-on-apply; single-point rubrics AI-scorable through a derived below / meets / exceeds ladder; `with_feedback` finally consumed — per-criterion rationale on the family-facing print page (final scores only); `ai_usage` token log line on every Converse call | `docs/rubric-upload-design.md` (D-1…D-7 decided 2026-09-11; slices 0–7, nothing built) | the pilot is the chance to test AI scoring and feedback, and no rubric can enter the tool except by typing | design tool — slice 1 Opus 5, 2 Sonnet 5, 3 ∥ 4 Opus 5, 5 + 6 Sonnet 5, rows Sonnet 5; migration 0032 |
| **T** | **Time limit enforced + unfinished attempts** (James, 2026-09-11: "does the teacher have a way to see what they have done so far?" — no): the client counts down `started_at + time_limit_seconds` on a dismissable banner with notices at 5 / 1 min and ENDS the session at zero without handing in; the server refuses late answers (409 `time_expired`); teachers review in-progress attempts (matrix, per-student page) and can **Hand in** for a student (`POST …/hand-in`, `submitted_by_sub`, auto-score); **migration 0034** | `docs/time-limit-and-unfinished-attempts-design.md` (D-1…D-4 decided 2026-09-11; slices 0–4, nothing built) | the time-limit setting has been a no-op since slice 1; an expired attempt is invisible to the teacher | server Opus 5 → client Opus 5 ∥ teacher UI Sonnet 5 → rows Sonnet 5; client half ships in v1.3.0 |
| 4c | **Drawing tools** (James, 2026-09-08, S-7): pen size, colour, eraser, undo on the drawing item; the PNG contract with the paper background stays (tools paint into the same canvas) | design note first, then one slice | asked for after the first sitting; equity for graph-heavy math | client — **fresh session**; design note Fable / medium; build Opus 5 / medium (M); Sonnet 5 / medium for the rows |
| **X** | **Student work export — printable class packets** (pilot teachers, 2026-09-14): one printable page per handed-in attempt per section, every item type, `☑`/`☐` for every choice, questions on / off, teacher / AI / both / no scores, anonymous labels + a tear-off key page, 1-inch margins; a new `/results/work` page beside the print report (which keeps its no-free-text rule) | `docs/student-work-export-design.md` (D-1 labels + key, D-2 every item type — James 2026-09-14; slices 0–3, nothing built) | the first feature the pilot teachers asked for; the packet is how they annotate | design tool — slice 1 Opus 5 / medium, 2 Sonnet 5 / medium, 3 hand-run Sonnet 5 / low; after corpus slice 1 |
| **Y** | **Essay scoring corpus** (James, 2026-09-14): re-run scored essays against other models / prompts over time — `scoring_runs` + `run_id` / `prompt_version` / `rubric_snapshot` on `scores`, a `research` status invisible to every teacher surface, a prompt-version constant with a drift test, `scripts/score-corpus.ts` + `compare-runs.ts` (agreement with the human final); **migration 0035** | `docs/scoring-corpus-design.md` (D-3 third status, D-4 loss on attempt delete accepted — James 2026-09-14; slices 0–4, nothing built) | the pilot's teacher-scored essays are the data set; without run identity two runs are indistinguishable | design tool — slices 1 + 2 Opus 5 / medium, 3 Sonnet 5 / low, 4 (in-VPC Aurora runs) Sonnet 5 / medium later; **slice 1 first, X after it** |

Parallel lines as in the 2026-09-03 batch: design-tool batches (1, 5) can
run in a second terminal beside client batches (2, 4); batch 3 touches both
sides and should own the tree while it runs. One owner for
`packages/schema`, migrations, the Swift bundle model and the fixture.

## Pilot feedback — questions to put to the pilot teachers and students

Things deliberately NOT built until the pilot says they are wanted. Each is
a question for the feedback round, not a backlog item.

- **A digit pad on the math keys** (`docs/math-entry-design.md` D-2.4,
  James 2026-09-08): the keypad ships with structure, operator and Greek
  keys only; digits, letters and `+ − = /` come from the keyboard. Ask
  students whether they reached for on-screen digits (touch / motor needs)
  and teachers whether any student needed them.
- **E11 rescoring after a key change** — teacher input arrived 2026-10-08 (open beta: a wrong MC key fixed after hand-in); SCOPED as a per-item "Rescore with the current key" button, D-1…D-3 decided; **BUILT 2026-10-08, DEPLOYED 2026-10-09** (`0112ed4`, `docs/rescore-after-key-change-design.md` §Progress; updated 2026-11-25) — `docs/rescore-after-key-change-design.md`.
- **Handing in an essay over its word limit** (James, 2026-10-24, the
  v2.0.0 RC sitting): a student can hand in with "52 / 50 words". Today
  that is the design — the counter shows red and nothing is cut (the
  renderer's own comment defers any submit-time gate to submission,
  slice 64, never built). Ask beta teachers whether the maximum should be
  a warning (as now), a confirm at hand-in, or a hard stop.
- **Gradebook CSV shape** (D-R3) — waits for sample PowerTeacher Pro /
  Schoology exports.

## Unscoped — needs decisions (James, 2026-09-17)

Six items James raised on 2026-09-17 (U-7 / U-8 the same evening). None
has a slot in the order; each row records what exists today, the
constraint that shapes it, and the open questions. Answers James gave the
same day are marked **decided**.

**Every roadmap row carries a best-guess "Side"** (James, 2026-09-17): the
order table's Line column, this table's Side column, and any row added
later. The reason is the release path — a design-tool change is live
within the hour of a deploy, while a client change reaches students only
through a release + IT's next-day AutoPkg run, and a client release is a
disruption to every Mac mid-pilot. **Rule for the pilot week: design-tool
work proceeds beside the pilot; no client release before 2026-09-18 14:00
PT at the earliest.** A "both" row is sequenced so the server half ships
first and the client half rides the next release.

**Cross-cutting:** U-1, U-2, U-3 and U-6 all want a third role or a grants
table — today the role is two-valued (`staff` / `student` from the verified
email domain, ADR 0017) and every assessment, sitting and attempt is
owner-only. The first design page should be the **access model**, with
those four as its cases, before any of them is built on its own.

| Row | Item | Side | What exists / shapes it | Open questions |
|---|---|---|---|---|
| U-1 | **Co-teachers on the same class** | design tool (grants + Share dialog; the client authorizes by sitting + roster) | Staff sharing is copy semantics (2026-09-01); roster sections carry one `teacher_email`; sittings and attempts are owner-only | **Decided: shared ownership is the goal** (one assessment + its sittings, both teachers see the section's attempts) — not a second copy. Roster: YES — `section_teachers.role_name` = `Co-teacher` (measured 2026-09-17, 243 multi-teacher sections); co-teachers already see the section. Design: `docs/access-model-design.md` (D-1…D-8) |
| U-2 | **Substitute visibility + access** | design tool — **DEFERRED until more feedback (James, 2026-11-26)**; an admin's Act as covers a class meanwhile; review of the design against the code in `docs/access-model-design.md` D-5. First deferred 2026-09-18 with U-3 / U-6 (the access-model note's slice 4 + D-5 refinements hold the design: Monitor only, teacher self-delegation ≤ 31 d or admin) | No delegation; a sub's `psd401.net` email gets `staff` but owns nothing | Time-boxed grant by the teacher, or IT / admin-assigned? Monitor-only, or open / close sittings too? Source of "who is the sub today"? |
| U-3 | **Principal visibility + access** | design tool (deferred) | No hierarchy; nothing knows a building | Results only, or live Monitor? Scope = building from the warehouse? Read-only? |
| U-4 | **Teacher self-assign for practice** — **design note written 2026-09-22: `docs/practice-sitting-design.md`** (D-1…D-8 recommended: a `practice` sitting kind naming one staff sub, the student routes admit a practice principal through one resolver branch, invisibility enforced by one test, "Practice on my Mac" + Practice again on the Test sessions tab, lockdown ALWAYS real — the on/off option dropped; slices 1–4, nothing built) | **both** — server M, teacher UI S, client copy XS (rides v1.3.5) | Attempts need a roster student in a section; every student route is `requireStudent`; lockdown is always real in Release; **teacher Macs need the client + profile — the Jamf scope ask went to IT 2026-09-22** | **Decided: in the client app itself** (not a browser preview); **practice attempts excluded from results**. The note's decisions await James |
| U-5 | **Placeholder account for not-yet-enrolled students** | design tool if the placeholder is a real Google account; **both** if not (the client refuses a non-roster student) | Roster is the nightly extract; the `students` overlay is keyed on `roster_ps_id`; nothing creates a student | Placeholder = a real Google account IT provisions, or a staff-created local row merged on enrollment? Who merges, and how are attempts reattached? |
| U-6 | **System admin: see in-progress attempts, impersonate staff** | design tool — **split 2026-09-21 (James)**: the SYSTEM admin (maintainer) is wanted now → access-model slice 5a "All teachers" view (BUILDING in progress); impersonation + grants console (5b) stay deferred with U-2 / U-3 (building admin = principal) | No admin role; audit tables exist (`attempt_deletions`, the error-event tables) | Admin list = a context / env allowlist or a DB table? Impersonation = act-as with an audit row and a visible banner? Read-only view first? |
| U-7 | **Pass back a handed-in attempt** (pilot teachers, 2026-09-17) | **both** — server: the status flip; client: H-1's "already handed in" join refusal must admit a passed-back attempt | `submitted` is terminal: the only exit is delete attempt (loses everything); H-1's join refusal names the earlier session; scores hang off the attempt | **Decided: existing scores are KEPT as a record** — design `docs/pass-back-design.md` (D-1…D-4 decided 2026-09-18: `superseded` score status, `edit`-level route, deadline required when timed, no client change). Open: teacher-only? audit row + event kind (`teacher_pass_back`)? does the student rejoin the same sitting or need a new one? does the timer (U-8) resume or restart? |
| U-8 | **Timer across sittings — working-time clock + teacher extension** (James, 2026-09-17). **(a) working-time clock built and deployed 2026-11-26** (live at `a8f309e1`; production backfill check and real-session hand-run open; client slice 4 in the next release — `docs/working-time-clock-design.md`). **Extension (b) BUILT 2026-09-17 the same evening** as an absolute override (`attempts.deadline_override_at`, migration 0037, `889cf38` + `621e1d8`; time-limit note §"Teacher: extend time") for the pilot class that timed out on day 1 — the working-time clock (a) stays open; **the live mid-session re-arm (c) BUILT 2026-09-23 as EX-1** (the peek poll carries the deadline, live rev 49; the client re-arm rides v1.3.5) | server for a later-sitting join (built); **client** for a live mid-session re-arm | Today the deadline is wall-clock: `started_at + time_limit_seconds` per attempt, never reset (`lib/api/attemptDeadline.ts`) — a 60-minute test started Monday is expired Tuesday however long the student worked. The client reads `time_limit_ends_at` + `server_now` ONCE from the bundle at join and counts to that instant (`TimeLimitCountdown`); the peek poll carries no deadline | **Decided direction: working-time clock with teacher extension.** How much is server-only: (a) **working time** — the server computes remaining = limit − time spent in earlier sessions (from `lockdown_begin` / `lockdown_end` / `sitting_closed` / `time_expired` events, with the last peek poll as the fallback for a session that never posted its end) and emits `time_limit_ends_at = now + remaining` on the bundle; `refuseIfPastDeadline` uses the same helper — **no client change** for a student who joins a later sitting. (b) **Extension** — an `extension_seconds` column on the attempt folded into the same helper, a Monitor / per-student control — **no client change** for a student who joins AFTER it is granted; a student MID-session still ends at the old zero and continues on rejoin. (c) **Mid-session extension live** needs the peek poll to carry the deadline and the client to re-arm the countdown — a client release (v1.3.5). Open: the clock's granularity (event-based vs heartbeat), whether the Monitor shows working time, and whether U-7 pass-back restarts or resumes it |
| U-9 | **Batch print chosen students and/or sections** (James, 2026-09-23) **DONE 2026-10-18** (slices 1–3 `7ed7ef39` / `40b91518` / `f492cd14`, live by the v2.0 deploy `27824b88`; hand-run rows 615–626 ran except 617, Print / Save as PDF, still open, and 623, retired to a test). Design note 2026-10-15: `docs/batch-print-design.md` | design tool | "Print student work" prints one section per URL (handed-in only) or, since 2026-09-23, one student via `?attempt=` / the toolbar Student picker (in-progress included) — `docs/student-work-export-design.md` | A checkbox menu: pick several students and/or several sections and print them as one packet. Open: one PDF vs one per section; mixing handed-in and in-progress; anonymous labels across sections (numbering is per section today); ordering (section, then name?) |
| U-11 | **Admin student-lookup page** (James, 2026-09-30; consider ONLY if "student can't get in" reports become persistent) | design tool | Trigger: a pilot teacher's report that a student was told their account did not exist. Today the answer comes from the Monitor's attendance (listed but not joined = roster fine), `query-aurora.sh`, and the `oneoff-aurora.sh student-lookup` mode + server-side `student_resolution_failed` log line (built 2026-09-30, not yet deployed). | If built: read-only; one audit row per lookup (who, when, which student); shows only the resolution result + reason (on roster? current sections? admitted to which open sittings? why not), never a browsable roster; admin-only, 404 for everyone else and while impersonating. Risks recorded 2026-09-30: a larger payoff for an attacker who steals an admin session (district-wide student PII); `ADMIN_EMAILS` is a config list, not a scoped role; a lookup must leave a trail (FERPA access expectations); invites edits to warehouse-owned data that the 06:00 import overwrites; reachable with a Google session alone, where the CLI needs AWS credentials. |
| U-10 | **Change a final score** (found 2026-09-28 running the gradebook rows: no path but delete-attempt to correct a final; `final_exists` on the score route) | design tool | `docs/change-score-design.md` — D-1 correct in place with `superseded` (pass-back pattern), D-2 any final, D-3 per-student page + queue card; no migration; nothing built | 4.1 reason optional? 4.2 re-run AI feedback? |
| BG | **Batch item generation + standards tags** (open-beta teacher, 2026-10-02): up to 10 items per batch tied to a standard, objective or uploaded resource; optional `standards` tags on items; AI suggests tags for untagged items, teacher accepts | design tool | `docs/batch-item-generation-design.md` — extends the single-item `generate-item`, reuses the PDF-import proposal cards + rubric-upload document blocks; **partly reverses D-7** (tags now, optional); D-1…D-3 + 9.1–9.3 decided 2026-10-02 (shipped WA picker — CCSS-M, ELA, NGSS — plus custom; plain tag list; four types, match next); nothing built 9.4 researched: WA REVISED math + ELA in 2026 (required 2027–28) — catalog from OSPI's CC BY xlsx + NGSS, WestEd notice in project docs only ; 6.1 → both schemes linked via the crosswalk; 9.5 → other subjects custom for now, catalog later | none open |
| CI | **Class insights — AI class feedback + chat** (open-beta teacher, 2026-10-02): strengths, areas for growth, celebrations naming students, next steps for whole-class instruction; a persisted chat grounded in the results | design tool | `docs/class-insights-design.md` — reads R1 analytics + row R essay rationale + BG tags; model sees pseudonyms only (D-1 decided), numbers filled from the server's evidence pack, every claim cited; D-4…D-8 decided 2026-10-02 (persisted chat per teacher, student words only on demand, one section per report, copy-to-clipboard only); build after BG tags; nothing built | none open |
| IF | **Instant feedback at hand-in** (open-beta teacher, 2026-10-02): per-assessment `off / score / right_wrong / answers`, shown after `DID END` | **both** — server + teacher UI, client page → release | `docs/instant-feedback-design.md` — builds on D-6 auto-score on submit; ADR 0016 holds (post-submit only); pass back turns it off (D-3); D-4 teacher releases answers; no "See my results" and no feedback after teacher / time-out hand-ins in v1 (decided 2026-10-02); nothing built | none open (9.4 accepted for now: late-released answers reach only later hand-ins; "See my results" is the follow-up) |
| EV | **Essay scoring quality by model** (James, 2026-10-03, after the AWS cost work): a broad evaluation of Sonnet 4.6 vs Sonnet 5.5, Haiku 4.5, Nova 2 Pro / Lite, Mistral Large 3, Llama 4 Maverick and DeepSeek v3.2 against blind teacher scores before any switch | design tool + infra | `docs/scoring-model-eval-design.md` — builds on the scoring corpus (`score-corpus.ts` / `compare-runs.ts`); D-1…D-7 decided 2026-10-03 (no Opus / Fable; err slightly low when wrong; no vendor limit; one rater per essay; teachers score their own; pass bar confirmed; approved-as-is excluded); only 8 independent teacher scores exist today — slice 3 (teacher scoring) is the bottleneck; nothing built | none open |
| GD | **Release essays to Google Docs** (James, 2026-10-05): a teacher sends handed-in essays per section or per student into Docs in their own Drive (`secure-test / <assessment> / <section>`), shared with the student as editor for revision drafts + hand-shared peer review; content checkbox menu (prompt, sources, essay, score, teacher / AI feedback); skip-or-new on re-send; unacknowledged safeguarding alerts held back; optional ownership transfer | design tool | `docs/google-docs-release-design.md` — D-1…D-13 decided 2026-10-05 (one Doc per student per assessment, teacher may include drafts, approved scores only); `drive.file` by incremental auth with no stored token (R-1); slices 0–6; needs the Drive API + scope + redirect URI on the OAuth project (James, console); nothing built | none open |
| U-12 | **One row per test on "Your tests"** (open-beta teacher, 2026-10-05: "students have too many options to join") **DECIDED 2026-10-05 (James):** collapse per assessment across teachers, server only; the row joins the sitting holding the in-progress attempt, else the newest. **BUILT 2026-10-05 (server):** `onePerAssessment` in `lib/api/mySittings.ts` (class + practice lists); the row carries the attempt whichever sitting it names; rows 451–452 + client rows NOT RUN; not deployed. | **both** — server (`GET /api/me/sittings` collapses per assessment) or client (dedupe in `SittingRowModel` list) | One row per open, unexpired sitting a student is admitted to (`MySittings.swift`). Read-only Aurora 2026-10-05: one teacher had 7 class sittings open at once across two assessments (5 on one, two of them created 2 s apart) — every eligible student saw the same test several times | Which sitting wins (newest? the one already holding the attempt?) — the attempt rebinds on join either way; server-side keeps older clients consistent |
| U-13 | **Guard Start session against a double press** (same report) **DECIDED + BUILT 2026-10-05:** button guarded by a ref (React's `busy` disables only after the next render); `POST /api/test-sessions` answers 409 `sitting_already_open` with the open sitting's code for the same owner + assessment + scope (overlapping scopes allowed — U-12 dedupes); rows 447–450 NOT RUN; not deployed. | design tool | Two sittings for the same assessment + scope created 2 s apart (`MZ9VM5` / `F67QX4`, 2026-10-05) | Disable the button while the POST is in flight (XS); also refuse / warn on an identical open sitting server-side? |
| U-14 | **Hand in everyone across the whole assessment** (same report, from checking the route) — **BUILT 2026-10-05** (James: "build u-14 now"): "Hand in all in progress (N)" on the Results page, scoped by the section filter, `POST /api/assessments/[id]/hand-in` with the shown attempt ids, re-checked with the per-attempt rules (skips other-assessment / practice / submitted ids, holds rows on an open sitting unless past deadline, 409 `session_open` if all held); level `run`; rows 424–429 NOT RUN; not deployed | design tool | `hand-in-all` is per SITTING by design (2026-09-16: never finalise another period's attempts) and selects attempts by `test_session_id`, which a resume rebinds to the LAST sitting joined. The same teacher had 75 in-progress attempts on one assessment, most from 2026-10-01 sittings — no single press reaches them; per-row Hand in on Results does | A Results-page "Hand in all in-progress" scoped by the section filter? Or keep per-sitting and list "still in progress from earlier sessions" in the dialog? |
| U-15 | **"Time ran out — ask your teacher" on Your tests** (deferred from EX-2, 2026-10-05) **DECIDED 2026-10-05:** keep the row, disable Resume, note "Time ran out — ask your teacher"; server field with U-12, client copy in the next release. **BUILT 2026-10-05:** server `time_ran_out` on each Your tests row (`deadlineFor` + `isPastDeadline`, the 30 s grace); client `SittingRowModel.State.timeRanOut` — disabled Resume + note, rides the next client release; row 453 + client rows NOT RUN; not deployed. | **both** — a `/api/me/sittings` field + client row copy | The client refuses before `begin()` from v1.5.0 (`c42dc98`); the row still says Resume | none beyond EX-2's |
| U-16 | **Accommodations: clearer labels + "who gets what" preview** (open-beta teacher, 2026-10-05: read the assessment's Accommodations tab as "for all students" and built sample tests to see the difference) — **NEXT** **DECIDED 2026-10-05 (James):** tabs "Allowed on this test" / "Exceptions for this test" (`?tab=` values unchanged); preview on the Allowed tab under the checklist, refreshed after each autosave; listed = students who get ≥1 tool, then "N other students get none"; each row = tools with values, an Exception tag, a Changes-what's-measured tag, a muted "On their record, not allowed here" line; no section filter until U-18; docs + pictures a separate slice. **Slice 1 BUILT 2026-10-05 (server):** `explainAccommodations` in `lib/accommodations/effective.ts` is the pure rule (delivery's `resolveEffectiveAccommodations` now calls it, behaviour unchanged); `lib/accommodations/preview.ts` + `GET /api/assessments/[id]/accommodations-preview` (edit level, like the overrides list; a fixed number of queries; owner's overlay rows with a live record or an exception; `others_count` from the owner's class lists, null without an owner email; co-teacher fallback not modelled — U-17 replaces it); not deployed. **Slice 2 BUILT 2026-10-05 (UI):** tab labels + the carries-over line; `WhoGetsWhat` under the checklist, re-fetched when the saved allowed / construct-altering lists change; words in `lib/accommodations/previewView.ts` ("not allowed here" names only tools the Allowed tab can show; students who get none but have a reason ARE listed — James); Exceptions tab says exception, not override; rows 454–457 ✅ on local `_demo`, 458 at deploy; not deployed. **Slice 3 BUILT 2026-10-05 (docs):** help topic 5 + topic 11 + FAQ and `docs/pilot-quick-start.md` use the new tab names and point at Who gets what; new still `public/help/who-gets-what.png` from the `_demo` fixture `Cell Structure Quiz B` (recipe in `docs/help-capture.md`); the U-12 / U-13 wording (one row per test, "a session for this class is already open") replaces the "listed more than once" FAQ — ships with the held deploy. **U-16 COMPLETE** bar row 458. | design tool | Model (`lib/accommodations/effective.ts`): Students-page record ∩ assessment `allowed_accommodations`, then per-assessment overrides; an empty allowed list gives nothing, overrides included (`OverridesPanel` says so). Help topic 5 "Three places, one rule" written 2026-10-05. Proposal: rename the tabs "Allowed on this test" / "Exceptions for this test" + one line that Students-page records carry over; a per-student preview on the assessment listing the tools each student will actually get (reuses the resolver; display only) | Preview placement (Accommodations tab vs its own tab); per section when the class is large? |
| U-17 | **Co-teacher accommodation records** (same report) — **SOON** **DECIDED 2026-10-05:** union the owner's and co-teachers' live rows, On wins (a per-assessment exception Off still withdraws); co-teachers = roster `Co-teacher` role AND access-grant holders; owner's Students page shows co-teachers' records read-only; one design note with U-18, after U-16. **Design note 2026-10-05:** `docs/coteach-and-section-accommodations-design.md` (open questions 13.x). Finding **F-1** there: a co-teacher's exceptions attach to their own student row, which delivery never reads. **13.1–13.11 DECIDED 2026-10-05 (all recommendations). Slice 1 BUILT 2026-10-05** (server + F-1 fix, migration 0056; not deployed). **Slice 2 BUILT 2026-10-05** (Exceptions tab lists the owner's students, "Also on X's record", preview source tag; rows 459–461 ✅ local, 462–465 open). **Deploy next (13.11), with migration 0056.** | design tool | `students` is a per-teacher overlay; delivery resolves the ASSESSMENT OWNER's row and falls back to the co-teacher's only when the owner's has NO live rows (`b7b29b4`, 2026-09-22) — a co-teacher's Students-page entry silently does nothing once the owner has any record for that student | Union both teachers' live rows (a co-teacher's Off vs the owner's On — who wins?), or one shared record per student across co-teachers of a section, or a warning on the co-teacher's Students page? Interacts with U-1 / the access model |
| U-18 | **Accommodations by class period** (same report) — **SOON** **DECIDED 2026-10-05:** both a per-section allowed list (REPLACES the assessment-wide list for that section) and a per-section grant (below per-student exceptions — Off removes it), on the Accommodations tab with a section picker; a student in two sections resolves by the sitting's section, else the union. **Design note 2026-10-05:** `docs/coteach-and-section-accommodations-design.md` (open questions 13.x). **Slice 3 BUILT 2026-10-05** (server: migration 0057, rule + PATCH + delivery + preview `?section=`; not deployed). **Slice 4 BUILT 2026-10-05** (period picker, own list, whole-period tools, preview filter; 17.2 exceptions for period-only tools; rows 466–468 ✅ local, 469–474 open). **Deploy next (13.11), with migration 0057; then slice 5 docs.** **DEPLOYED 2026-10-05 rev 91 (Aurora 0057). Slice 5 docs BUILT. U-17 + U-18 COMPLETE** bar rows 462–464, 469–474. | design tool (+ delivery) | `allowed_accommodations` is per assessment; common assessments shared across on-level / honors / co-taught sections get one allowed list. The teacher wants per-section allowed lists, and per-section grants to save assigning a co-taught class student by student | Per-section ALLOWED list (narrow on honors) vs per-section GRANT (everyone in a period gets a tool) — likely both; where it lives (assessment Accommodations tab with a section picker vs the sitting); how it composes with Students-page records and exceptions; does U-16's preview make the grant half unnecessary? |
| U-19 | **Answer history — earlier versions of a text answer** (beta teacher, 2026-10-06: a student emptied his essay by accident and handed in; recovered only by a manual Aurora point-in-time restore) **DECIDED 2026-10-06 (James):** keep history in the app (D-1), previous value once a minute + always before a large deletion or a clear (D-2), 30 days after hand-in (D-3), edit level (D-4), unscreened text accepted (D-5), backups stay 1 day (D-6); slice 1 capture + view, slice 2 restore + pass back. `docs/answer-history-design.md` is the record. **Slices 1 + 2 BUILT 2026-10-06** (migrations 0058 + 0059), not deployed; deploy after school (James); then the morning's essay is backfilled as one kept version for the teacher to restore. | design tool | `responses` is one row per (attempt, item), overwritten on every autosave | — (D-8: left for the teacher) |
| U-20 | **Give a tool to every student on a test, all periods at once** (open-beta teacher, 2026-10-06: ticked Spell Check on "Allowed on this test" for a freshman test and found no student had it; asked how to turn it on for all students without adding it one by one) — **DECIDED 2026-10-06 (James):** an "Apply to all my periods" button on By class period copying the whole period (list + grants); copies keep period settings (reverses U-18's 13.10): Duplicate whole, Share only the recipient's own periods, backup file none. **BUILT 2026-10-06** (slice 1 `ed32068` button, slice 2 `1875b76` copies, slice 3 docs + rows 486–491); not deployed. Record: `docs/coteach-and-section-accommodations-design.md` §Progress. | design tool (+ delivery) | U-18's "Give everyone in this period" is per period: a teacher with five periods ticks it five times, and Duplicate / Share drop period settings, so it is redone per copy. Help topic 5 + FAQ already explain the per-period path | A test-wide "Give everyone" grant (below per-student exceptions like the period grant) vs an "apply to all my periods" button on the period picker; does a test-wide grant survive Duplicate / Share (it is not teacher-specific like periods)? |
| U-21 | **Students highlight text in stimulus passages** (beta teachers, 2026-10-13) — **BUILT 2026-10-14 on `main`, ships with v2.0 (deploy held; `docs/passage-highlighting-design.md` is the record: slices 1–4 + H-2…H-5, sentence cursor for keyboard / VoiceOver, server sends the setting only to 2.0+ clients, never refuses older ones). Original status: DEFERRED to after v2.0, decisions made** (James 2026-10-13: 5.2 this sitting only — no storage, no bridge message, so page-only work; 5.3 a per-assessment checkbox "Let students highlight passages"; 5.4 one colour plus "remove highlight"; 5.5 not shown to the teacher for now; 5.6 build it as served-renderer work after v2.0, not in v1.x. Needs a short design note first: its own select-and-mark tool, since lockdown turns off text selection outside answer fields, plus keyboard reach and VoiceOver). A teacher-set option per assessment (or per set) letting a student mark passage / source text while reading. | client page (+ a design-tool setting) | Nothing: the test page disables text selection outside answer fields by design (lockdown), so highlighting needs its own tool, not the browser's selection; the read-aloud word highlight is display-only | Option per assessment, per set, or an accommodation? One colour or several? Kept on resume (stored per attempt) or session-only? Shown to the teacher? Sequencing: page-only work, so cheaper after v2.0's served renderer (`docs/server-delivered-renderer-design.md` "After v2.0") — build before only if teachers need it this term |
| U-22 | **Word count on essay answers without a limit** (beta teachers, 2026-10-13) — **BUILT 2026-10-13, not deployed, client unreleased** (decisions James 2026-10-13: 2.1 a per-essay "Show students a word count" checkbox, `show_word_count` in the item config / both bundles, stored only when on, publish-locked like `rich_text`; 2.2 a maximum always shows "n / max", so the box reads ticked and greyed with one; 2.3 essays only; 2.4 the no-script preview shows "0 words" on screen; 2.5 the client half ("n words", both counters) rides the next v1.x release — no version gate, an older client shows no counter; 2.6 the help page and quick start name the version. Rows 575–580 + `client/MANUAL-CHECKS.md` "Word count without a limit"). A per-essay option to show the student a running word count. | both (design-tool setting + client page) | The client already counts words (RT D-7: the derived text, list markers never count) but shows the counter ONLY when the item has `max_word_count` ("n / max words"); a teacher can get a count today only by setting a large maximum | A checkbox "Show word count" beside the maximum, or always on for every essay? Does it also show on short text? Old clients ignore a new delivery field (counter hidden until the next release / v2.0) — no version gate needed |
| U-23 | **Print the feedback without the student's essay** (beta teachers, 2026-10-13) — **BUILT 2026-10-13, not deployed** (decisions James 2026-10-13: 1.1 an `answers=0` option on the work packet toolbar, not a third print path; 1.2 every item type loses its answer, the score stays; 1.3 the question stays, `questions=0` still drops it; 1.4 one page per student; 1.5 ignored with `scores=none` — a GET form with no client JS cannot disable the box, so the page prints the answers and says why; 1.6 anonymous mode unchanged. MC choices print without ticks, a fill-in-the-blank sentence with numbered empty gaps; rows 568–574 in `docs/design-tool-manual-checks.md`). A print option that leaves out the essay text and keeps the score + rubric / AI feedback. | design tool | The work packet (`/dashboard/[id]/results/work`) has `questions=0` (answers only), `scores=none\|teacher\|ai\|both` and `anon`, but no way to drop the answer itself; the per-student print summary carries feedback (`f3be13e`) | A new packet option (e.g. `answers=0`) on the same toolbar, or a separate "Feedback only" print? Keep the question / prompt text for context? One page per student or several per page? |
| U-25 | **Pass back a whole class; corrections; full test to Google Docs** (open-beta teacher, 2026-11-02: pass back every test at once "to have kids take another shot or do work with the questions they miss") — **DECIDED 2026-11-02 (James):** D-1…D-27 in `docs/bulk-pass-back-and-corrections-design.md`. Slice 1 bulk pass back (by sitting on Monitor / Test sessions rows, by section on Results and the Test sessions list); slice 2 attempt 1 vs latest on Results + a gradebook choice; slice 3 corrections mode (show right/wrong, lock full-credit answers; client release); slice 4 whole test to Google Docs (answers + scores, no keys). **Slices 1–3c merged 2026-11-02 (PR #169, `bbd1b58f`) and 3d (renderer floor, #172), not deployed; slice 4 built 2026-11-02 on its own branch (record `docs/google-docs-whole-test-design.md`; rows 921–931 PASS locally on real Drive), in review (#174).** | design tool (slice 3 + client) | Per-attempt pass back only (U-7, `passBackAttempt`); GD release sends essays only; gradebook sends the latest finals | None open for slices 1–2 |
| U-26 | **Folders for assessments** (James, 2026-12-02, after the Civics CBAs went live): group assessments into folders on the home page and the Competency page — e.g. one folder per CBA course (U.S. History, World History, Civics), and for teachers one per unit or course — instead of one long list. Idea only; nothing built. | design tool | Today the home list is flat and sorted by update time, with the Archived and All views (D-2/D-3, `docs/archive-and-delete-design.md`); the Competency hub lists every district task in one list. With six CBA tests live and four World History ones next, the hub list grows to ten. | Folders per teacher, or shared ones a co-teacher also sees? Can one test sit in several folders (tags) or one only? Do district CBAs get fixed folders by course, set by Assessment staff? Does a folder carry anything (sharing, defaults), or is it only for finding things? Nesting? |

## Findings from the 2026-09-03 sitting (James: place them in the sequence — done above; nothing built)

The client-fixes batch's student sitting (2026-09-03 afternoon, James at
the client, the rows in `client/MANUAL-CHECKS.md`) surfaced five things.
Where each one lands:

| Finding | What | Where | Size |
|---|---|---|---|
| **Hotspot unusable** (defect) | The client's hotspot renderer builds the `<img>` and one `<button class="hotspot-region">` per region with inline percent offsets, but no CSS for `.hotspot-frame` / `.hotspot-region` has ever existed (slice 57 onward), so the frame is not positioned and the regions are default buttons. Seen: no picture at all, four short grey buttons in a 2 × 2 grid under the stem; the five region posts still went through. The missing picture turned out to be the fixture, not the app — the hand-pasted base64 lost part of the PNG (stored 2741 of 3356 bytes), WebKit refuses a corrupt PNG outright while Chrome's preview drew the rows it had. Fix for the CSS: `position: relative` frame, absolutely positioned transparent regions with a visible `selected` state, the image `display: block; max-width: 100%`. | **0b** | S |
| **Math preview always on** | The short-text formula preview renders only when the typed text contains `_`, `^`, `$` or `\` (`FORMULA_CHARS_RE`, `AssessmentPage.swift`). James: render it for every non-empty answer. One regex line plus the harness test. | **0b** | XS |
| **Match marked answered too early** | The strip mark turns green on the first posted response for every type; for match that is the first pair. Mark match answered only when every left has a right (partial responses still post). Order (posts per move) and table (posts per cell) keep today's rule unless James says otherwise. | **0b** | XS |
| **Order as drag-and-drop** | The order item is Move up / Move down buttons today. Add pointer drag (HTML drag events work in WKWebView); the buttons stay as the keyboard and VoiceOver path. Needs a short design note (drop indicator, touchpad, the answered mark). | **4** (client UI pass) | M |
| **Predictive text in the essay** | Auto-completion appeared in the essay box under simulated lockdown. Expected there: the lockdown plan says `predictiveKeyboard=false` but the simulator applies nothing. Under a real session this is open finding 8.4 (word completion survived both knobs on 2026-08-28), so the first signed build's real-session hand-run re-checks it; if it still shows, the fix is a client slice in 2. | **2** (real-session row) | check first |

Not a finding but recorded here: `client/MANUAL-CHECKS.md` Clear-answer row
"Clear on a never-answered item" cannot be exercised — the button is
disabled until a choice is made, by design.

## Finding from the 2026-09-09 hand-run (James: "add the delete-draft slice to the roadmap") — **widened 2026-09-09 to delete draft + archive assessments and test sessions; `docs/archive-and-delete-design.md` is the record (D-1…D-4, slices 0–4)**

| Finding | What | Where | Size |
|---|---|---|---|
| **No way to delete an assessment from the UI** | `DELETE /api/assessments/[id]` exists (owner-only; `requireDraft` 409s on a Published row, so "Unpublish, then delete" is the path), but neither the Assessments list nor the editor offers it — every hand-run cleanup so far has gone through the route from the browser console. Slice: a **"Delete draft"** action on the editor's Settings tab (Draft only; hidden or disabled with a note on a Published row; a confirm dialog naming the assessment and its question count; on 204 route to the list). No route change, no migration; one editor test for the disabled state. | design tool — `AssessmentEditor.tsx` Settings tab; the route already carries the guard | XS — Sonnet 5 / medium, rides the next design-tool deploy |

## Finding from the 2026-09-07 signed-build run (James: "put a delete path on our roadmap") — **BUILT 2026-09-08** (see `docs/reporting-design.md` §Progress; rows 75–78 in `docs/design-tool-manual-checks.md` unrun)

| Finding | What | Where | Size |
|---|---|---|---|
| **No way to delete an attempt** | Attempts are unique per (assessment, student) (`attempts_assessment_student_unq`), and `POST /api/attempts` resumes the existing one — a submitted attempt included — for any later sitting of the same assessment (finding 10.1). Nothing under `app/api/attempts/` deletes, so a student who has handed in can never sit the same assessment again, and a hand-run has to move to an assessment the student has never attempted (or import a copy). Needed: a teacher-facing "Delete attempt" on the results / monitor row, owner-only, confirm first, that removes the attempt, its responses, uploads (S3 objects too), events and scores, and writes an audit row; the next join then creates a fresh attempt. The same path is what a teacher reaches for on a wrong-student join or a retake. | **5** (reporting R1, per-student view; may move ahead as a small design-tool slice since every hand-run on a reused fixture needs it) | S |

## Decisions (James, 2026-09-03)

- **D-0 pilot timing.** No date; "soon is the hope." Consequence: nothing
  here waits on a date, and the accommodations half of batch 4 moves ahead
  of batch 3 the moment a sitting with accommodated students is scheduled.
- **D-1 order** as in the table. Changeable later — yes: the only
  one-way doors are the bundle id and signing identity (TCC grants key on
  them); display name, icon and everything visual change freely.
- **D-2 feedback transport: simple** → an SNS topic with an email
  subscription (sender "AWS Notifications"), not SES. Recorded in the
  observability page.
- **D-3 error tracking: in-house** (CloudWatch + Postgres tables + the same
  SNS topic), not a vendor. Data stays in the account; grouping and
  releases can come later if triage volume demands.
- **D-4 in-attempt client errors also as an `attempt_events` kind**, so the
  teacher monitor shows "Needs attention" live.
- **D-5 gradebook of record is PowerSchool; the export should cover both
  PowerTeacher Pro and Schoology for teachers.** Sample import files and
  the integration path (CSV vs LTI 1.3 AGS vs Schoology REST) are an
  exploration, not yet a decision — the reporting page carries the
  publicly documented shapes and what remains to confirm.
- **D-6 auto-score on submit: yes.**
- **D-7 standards / learning-target tags: later** (not in reporting v1). **Partly reversed 2026-10-02 (James): optional item tags now — row BG, `docs/batch-item-generation-design.md`.**
- **D-8 (James, 2026-09-03) one development repo, public.** The swept
  public repository is where development moves, and where the client's
  releases publish; this private repo is archived read-only as the
  record; a small private ops repository holds what stays internal. Two
  mirrored repos were rejected (every commit twice, diverging histories).
  Details and the ongoing hygiene rules: `docs/public-release-plan.md`.
- **D-9 (James, 2026-09-03) fix the `psd-sign` skill**, not only document
  around it — the entitlement-stripping re-sign affects every PSD app with
  an entitlement.

## Model and effort (recommendations)

| Batch | Design | Build |
|---|---|---|
| 1 scoring hygiene | this page + reporting R0 | Sonnet 5 / medium |
| 2 package + sign | `client-release-plan.md` | Opus 5 / high; James at the keyboard for Developer ID, notarytool, GitHub; Sonnet 5 / medium for the skill bump |
| 2b public repo | `public-release-plan.md` | Sonnet 5 / high for the scan + scrub (wide and mechanical; a miss is public), a Fable or Opus review of the final tree before the first public push |
| 3 observability | Fable (main session) / high | Opus 5 / high for server + client; Sonnet 5 / medium for the CDK topic, alarms and the feedback dialog |
| 4 client UI pass | Fable / high (a11y + theme decisions) | Opus 5 / high (theme layer, accommodations, AppKit layout — untestable headlessly, so review weight matters) |
| 5 reporting R1–R2 | Fable / high (scoring semantics, FERPA) | Opus 5 / medium; Sonnet 5 for the CSV variants once shapes are confirmed |
| 6 reporting R3 | later | later |
| 4b math entry | Fable / high (keypad layout is a11y + a11y-of-math question) | Opus 5 / medium keypad; Opus 5 / high handwriting spike (Vision) — fresh session |
| 4c drawing tools | Fable / medium | Opus 5 / medium — fresh session; rows Sonnet 5 / medium |

Facts that hold (checked 2026-09-03): effort is per session (`/effort`);
a subagent inherits the parent's effort unless its agent definition sets
one; the Agent tool's `model` override does not set effort.

## Progress

2026-09-03: this page and the design pages for batches 2, 2b, 3, 4, 5/6
written. Nothing built. Batch 0 (the rows) waits on a student sitting.

2026-09-03 afternoon: the client-fixes sitting ran (`docs/client-fixes-batch-2026-09.md`
§Progress) — batch 0's 29 rows are closed except row 58 (local dev) and a
few not-exercised cells; its findings became batch 0b and the additions to
2 and 4 above. Row 19 still open.

2026-09-03 evening: **batch 0b BUILT** in the main session (Fable), three
slices, one commit each — hotspot CSS (regions invisible until hovered or
focused, filled when selected), the math preview on every short-text answer
(spaces kept as `\ `), match marked answered only when every pair is set
(partial pairings still post; a restored partial starts unmarked). `swift
test` 365, `xcodebuild` green; 14 rows in `client/MANUAL-CHECKS.md` ("Batch
0b slice 1–3"), NOT run — they need a rebuild on the student Mac and a
hotspot with a real PNG. Not deployed: client only, no design-tool change.

2026-09-08 evening: **roadmap 4b math entry BUILT** — design note
(`docs/math-entry-design.md`, `8aae6fb`, all decisions 1.1–6.1 accepted by
James), slice 1a the scorer fold (`182cfb9`, design-tool 1255 → 1327 tests,
no migration, NOT deployed — safe to deploy ahead of the client because it
can only add matches), slice 1b the 22-key keypad on short-text items
(`ae86af8`, `swift test` 489 → 514, `xcodebuild` green, client only). Both
built by Opus 5 agents from the note, diffs reviewed and checks re-run in the
main session; one review tightening on 1a (parentheses dropped only beside `/`
or `√`). Rows (slice 2) written to `client/MANUAL-CHECKS.md`, NOT run; the
digit pad sits in §Pilot feedback; follow-ups in row 4b-f; the handwriting
spike stays post-pilot. Nothing pushed at the time of writing.

2026-09-08 ~20:25 PT: **DEPLOYED rev 15** — delete-attempt (migration 0029
via `migrate-aurora.sh`) + math-entry slice 1a; health 200. Colima had to be
started by hand first (`colima start`; it stays stopped after a reboot and
`cdk deploy` then fails at the Docker build). CDK CLI 2.1140.0 is available —
the bump stays a separate step after a deploy.

2026-09-09: **row S opened** — the first pilot assessment (an AP Seminar-style
free-response: one essay, four labelled sources, three vector charts) imported
as the essay alone. `docs/multi-source-stimulus-design.md` has the measured
causes, the shape (D-1…D-5 decided the same day) and six slices; slice 1
(`white-space: pre-line` on stems and stimulus bodies, client + preview +
editor live preview) built the same session. Everything else on this page
queues behind it.

2026-09-09 evening: **row S rows RUN** — teacher rows 79–92 (13 ✅, one
half) and the client sitting (two passes, 18 of 22 ✅, VoiceOver rows
deferred). Findings C-1…C-7 in `docs/multi-source-stimulus-design.md`
§Progress; **C-1 (real-session build reads a narrow viewport → falls back
to the passage page; add a student toggle) and C-2 (dollar amounts in
prose render as KaTeX) are HIGH and go before anything else queued**; C-4
(pinch-zoom + click-to-enlarge on charts) is James's decision; C-6 (the
Accommodations tab's checkboxes look saved without Save) is a small
design-tool fix.

2026-09-14: **first sitting on a district Mac — v1.3.0 installed through
Jamf, a real student, real sessions; batch 2 COMPLETE.** IT's install
(pkg policy + the managed-preferences profile) worked without incident; a
Finder launch showed Sign in with Google, so the profile reaches the
sandboxed app. Two sittings, James at the student Mac, Claude on the
teacher side: `2026 AP Seminar EOC B` (mid-test teacher rows 155–157 /
161 / 77 / 113 ✅, hand-in, essay on the per-student page, section filter
row 70 ✅; the session was closed and the attempt deleted afterwards so the
pilot teachers see the assessment fresh) and `Time limit hand-run
2026-09-11` (the session ended on its own at zero with the "Time is up."
sheet; the teacher hand-in ran through the route while the session was
still open). The one-day teacher-row script had been lost and was rebuilt
the same morning (`~/secure-test-hand-teacher-row.sh`, student number as
its argument). **Findings (T-1 / T-2 / R-4 BUILT 2026-09-14 — `acf8eb4`
/ `56c9964` / `8539c15`, not yet deployed or released; T-3 / C-8 open):**
- **T-1 (client, v1.3.1):** the countdown banner's × freezes the strip at
  its last value instead of hiding it — `.time-limit { display: flex }`
  outranks the UA `[hidden]` rule and the page has no `.time-limit[hidden]`
  rule (every other hideable does). One CSS line + a test. BUILT → v1.3.1.
- **T-2 (design-tool):** Hand in stays disabled after the attempt's deadline
  while the sitting is open — the route relaxes `session_open` (D-4/A) but
  the matrix, per-student and Monitor controls enable on `sitting_open`
  alone. The rows need a deadline-passed flag; S. BUILT (`deadline_passed`
  on the results + monitor rows, the route's own helpers).
- **T-3 (client, unverified):** no 1-minute notice was seen after the
  banner was hidden at 2:11; the notice is host-driven and should be
  independent of the strip — re-check with a Terminal launch so the log
  is readable.
- **R-4 (design-tool, pilot-relevant):** an `ai` / `hybrid` essay has no UI
  path to its FIRST AI proposal — the queue card offers only the manual
  picker, "Re-run AI" appears once a proposal exists, and the attempt-wide
  `score-ai` route has no caller. A "Score with AI" button on the
  needs-manual card (the `rescore-ai` route already accepts a response with
  no prior proposal); S. BUILT (row 144 re-runnable on a Bedrock sitting).
- **C-8 (design decision):** an `own_page` set shows no Beside / Above
  toggle — James expected the student to be able to choose. Options: offer
  the toggle on `own_page` sets too, or make `side_by_side` the default
  layout for a set with sources.

### 2026-09-14 evening — pilot teachers' export request + the corpus question

Two design notes written (X and Y in the table): `docs/student-work-export-design.md`
and `docs/scoring-corpus-design.md`. Nothing built at the time of writing;
corpus slice 1 (migration 0035 + the reader sweep) starts next.

### 2026-09-15 evening — row CS sitting + one finding

Row CS proven on the Debug build with simulated lockdown against the origin
(rev 34): Close → `sitting_closed {via: peek}` 0.4 s later and the D-4
sheet; a 2-minute sitting expired → same; Resume restores everything; rows
195 / 196 / 198 / 199 + 6 client rows ✅. **Real session 2026-09-16 on the
released v1.3.3 — it reached the student device through Jamf / AutoPkg
overnight (no hand install needed):** Close → `sitting_closed` 0.4 s →
`lockdown_end` 3 s (AAC teardown) → sheet; row 197 Hand in ✅. The words
typed in the still-focused essay at the instant of Close were refused (D-3).

- **CS-2 → BUILT 2026-09-16 (server only):** the essay flush the client
  sends on its way home after Close was refused (D-3) — now a 10 s write
  grace (`SITTING_CLOSE_GRACE_SECONDS`), poll and submit ungraced. Client
  follow-up for **v1.3.4 (post-pilot)**: essay / short-text autosave while
  typing (5 s idle, the drawings pattern — also bounds a crash or Wi-Fi
  loss mid-essay, which today loses everything since the last blur) and the
  spool keeping a `sitting_closed` write for the next Resume. **Design
  note drafted 2026-09-16:** `docs/client-autosave-and-deferred-spool-design.md`
  (D-1…D-7 DECIDED 2026-09-16: table cells included, 30 s ceiling,
  offline autosave posts; three slices → v1.3.4, post-pilot). **Slices 1–2
  BUILT 2026-09-16** (`6cdcf42` autosave, `550836e` deferred spool; rows
  written, NOT RUN; version bumped to 1.3.4); **release HELD until after
  Thu 2026-09-17 14:00 PT at the earliest** (James — not during the
  pilot's first day).
- **CS-1 (design-tool, cosmetic):** on Resume the Monitor row read "Idle
  1231 min · Last activity 21 h ago" while the student was inside the test
  — `lockdown_begin` does not count as activity, only a response write
  does. A resumed student who reads before answering looks idle for the
  whole gap. Fix = treat the latest attempt event as activity too (S).
  **BUILT 2026-09-16:** the newest `lockdown_begin` is an activity
  candidate in `sittingAttendance.ts` (server only). The related pilot
  reading — a student writing an essay for > 10 min shows Idle because an
  essay saves only on leaving the field — is documented in the quick-start;
  the idle threshold stays at 10 min (James); v1.3.4's autosave fixes it.

- **M-1 (design-tool + client, usability trap):** a stem written
  `$6 \times 7$` renders as raw text because rule C-2 (2026-09-09, James
  1.2) makes a single `$` followed by a digit plain text so `$57,600`
  stops opening math. Math that STARTS with a digit is common in teacher
  authoring and the editor gives no warning; the escapes (`$ 6 \times 7$`,
  `${6}\times 7$`) are undiscoverable. Options: (a) editor + importer
  warning when a `$`+digit run has a matching `$` and contains a `\`
  command, `^` or `_`; (b) refine the rule — `$`+digit opens math only when
  a closing `$` exists AND the run contains a LaTeX command / `^` / `_`,
  otherwise text (passes both `$57,600 to $30,000` and `$6 \times 7$`);
  both renderers + the importer's `\$` writer. James's decision; (b) is S
  in both renderers with the existing tokenizer tests.
  **BUILT 2026-09-16 (option b):** in all three tokenizers
  (`design-tool/lib/math/renderLatex.ts`,
  `design-tool/lib/items/renderItemContent.ts`, the client's math pass in
  `AssessmentPage.swift`) a single `$` followed by a digit now opens math only
  when a matching single `$` exists AND the run between the delimiters carries
  a math marker — a LaTeX command (`\` plus a letter), `^`, or `_` — via one
  `digitOpenerHasMathMarker` helper per file, so `$57,600 to $30,000` and
  `$5x$` stay text while `$6 \times 7$`, `$3.5 \times 10^{4}$`, `$45\degree$`
  and `$2^3$` are math (`$$` openers, `\$` escapes and the `${…}$` / `$ …$`
  hatches unchanged); the importer prompt's second money line was reworded to
  keep `\$57,600` while allowing digit-opening math. Tests: design-tool 1869
  (was 1855), client 647 (was 645), typecheck clean, Debug `xcodebuild` green.
  The client half reaches the fleet with the next client release.

### 2026-09-15 — client end-state audit, and security slice 1

An audit of what actually removes the test from the screen when a session
ends. The finding: nothing did. Only a screen change (`showEntry` /
`showAssessment` replacing the window's content view) ever took assessment
content down; the lockdown state handler swapped titlebar accessories and put
up a sheet, and that was all. Five consequences, all verified in the code:

1. **Emergency end (Cmd-E / the titlebar button) offered "Stay here."** The
   session ended, the Mac unlocked, and the whole test stayed rendered and
   still saving answers behind a second button that invited exactly that.
   Escape on the sheet mapped to it too.
2. **A failed `begin()` delivered the test unlocked.** The page-load gate
   opened on every state except `.starting`, so `.idle` after a
   `failedToBegin` or an interruption released the build — the test was handed
   over precisely because the lockdown had refused to start. The oldest
   hand-run row for `SECURE_TEST_SIMULATE_LOCKDOWN=refuses` recorded this as
   the expected behaviour.
3. **The gate's backstop built the page anyway.** Five seconds, then "building
   anyway" — a hung session cost the test's protection rather than the
   student's time.
4. **Time-limit expiry** left the page loaded behind its one-button sheet.
5. **Watchdog expiry** ended like (1), with the same aftermath.

**Slice 1 (built 2026-09-15, client only):** the test page is on screen only
while the session is active. The gate (Core, `PageLoadGate`) gained an
outcome — opened / refused / timed out — and opens on `.active` alone; a
`.idle` reached before it ever opened refuses it; the backstop is 20 s (a real
`begin()` answers in about two) and neither a refusal nor a timeout builds
anything. A refusal or timeout instead ends whatever is up, returns to "Your
tests" and shows a one-button "Couldn't start a secure session" sheet. Every
end that is not a hand-in — emergency exit, watchdog, interruption, the time
limit — now calls `showEntry()` FIRST and presents its one-button sheet there
("Time is up." or "Secure session ended"); "Stay here" and the copy inviting
it are gone. Hand-in and the Cmd-Q path are untouched by design. Cooperative
simulated sessions stay active-synchronously, so
`SECURE_TEST_SIMULATE_LOCKDOWN`, the dev launcher and the whole suite still
work. Rows: `client/MANUAL-CHECKS.md` "Content only while locked
(2026-09-15)", NOT RUN; the four rows this contradicts are marked superseded
in place.

**Slice 2 (BUILT 2026-09-15, client only):** nothing a student can set from
Terminal weakens a Release build. The client had **no `#if DEBUG` anywhere**, so
every development knob shipped live in the notarized app. A new `BuildPosture`
enum in the app target (the only place `#if DEBUG` appears — `SecureTestCore`
stays configuration-agnostic and takes explicit parameters, because SwiftPM
builds it in debug for `swift test`) gates all of them:

1. **The watchdog is off in Release** (James's decision). `Timings.watchdog` is
   now optional and `fromEnvironment(_:allowOverride:)` returns nil for
   Release, where `SECURE_TEST_WATCHDOG_SECONDS` is not read at all. It counted
   600 s of wall clock from `begin()` with no reset, so **every fleet session
   was ending itself at ten minutes**. Nothing is armed, nothing counts down,
   and `end()`, the escalation and the teardown grace backstop are unchanged.
2. **`SECURE_TEST_SIMULATE_LOCKDOWN` is Debug only** — and it was checked
   BEFORE the entitlement, so a Terminal launch turned a real session into a
   cooperative fake.
3. **A Release build with no AAC entitlement refuses** rather than falling back
   to a cooperative simulation: `RefusedLockdownSession` (Core) fails to begin
   immediately, which takes slice 1's refused-gate path — "Couldn't start a
   secure session", no test rendered. Debug keeps the fallback for unsigned dev
   builds and CI.
4. **`SECURE_TEST_NO_FULLSCREEN`**, **`SECURE_TEST_DEBUG_CRASH`** and
   **`--token` / `SECURE_TEST_TOKEN`** are Debug only.
5. **Managed preferences outrank the launch argument and the environment in
   Release** (`ClientConfiguration(… managedPreferenceWins:)`), so a Jamf-forced
   `ServerURL` / `GoogleClientID` cannot be overridden from Terminal. They stay
   the fallback where no profile is installed, so an unmanaged Release build is
   still configurable; Debug is unchanged.
6. **The offline bundle path is Debug only** — `--bundle` ignored, no File menu
   and no Cmd-O, because it renders assessment content with no attempt, no
   session and no reporting.

The app logs `build posture: RELEASE — development overrides ignored` at
launch. `swift test` 626 (611 + the nil-watchdog, refused-session and
managed-preference-precedence tests); `xcodebuild` green in **both** Debug and
Release — the first build where the two configurations differ. Records:
`client/MANUAL-CHECKS.md` "Release hardening (2026-09-15) — security slice 2"
(14 rows, NOT RUN, including a 15-minute real session and an
entitlement-stripped re-sign), a "Release vs Debug behaviour" list in
`client/RELEASING.md`, and the env knobs marked Debug-only in
`client/README.md`. Ships in the next client release (**v1.3.2**) — the
watchdog fix does not reach the fleet until then.

**Medium items built (v1.3.3 candidate, release held) — 2026-09-15, client
only.** Three of the audit's Medium findings, built as one "client hygiene"
slice. James decided to HOLD the release: this is built and tested, not cut.

- **#17 `responses.sqlite` purge.** The spool keeps answer text in plaintext,
  and rows only ever left it two ways — deleted when the server takes one,
  cleared wholesale after a confirmed submit. An attempt that was abandoned,
  crashed out of, or ended by the clock therefore left the previous student's
  answers on a shared lab Mac for the next person who sat down. New:
  `ResponseSpool.purge(keeping:olderThan:now:)`, called from
  `applicationDidFinishLaunching` and from `showEntry()`, both with
  `keeping: nil` — at neither moment is an attempt on screen. **No schema
  migration was needed**: the table has carried `queued_at` since slice 67.
  The policy the spool supports, and the judgement call: because a row is
  deleted the instant it is sent, everything still spooled is UNSENT, which is
  the offline case finding 10.7 exists for — the spool is the only copy of that
  work. So the rule is not "delete other attempts" but "delete other attempts
  that are stale": rows of the attempt on screen are never touched, and any
  other attempt's rows go once they are past `ResponseSpool.staleAfter` (24 h).
  A student who lost Wi-Fi yesterday afternoon still hands in this morning; a
  row from last week is a leak with no owner left to claim it. One `[security]`
  line with the count.
- **#19 assessment web view on a non-persistent store.**
  `configuration.websiteDataStore = .nonPersistent()`, matching
  `WebViewAuthPresenter`. Nothing relied on persistence: the page is loaded
  from a string with `baseURL: nil` (a no-origin document WebKit denies
  localStorage and cookies outright), under `default-src 'none'` with
  `img-src data:`, so no cache entry or site data was carrying anything.
  Noted in a comment at the call site.
- **#18 `errors.log` capped.** Newest 500 lines / 512 KB, enforced on append
  against in-memory counters (so the ordinary line costs no read) and seeded
  from the file at init, so a file an earlier launch left oversize is trimmed
  on the first write rather than the five-hundredth. The oldest lines are what
  goes — the drain sends oldest-first, so anything still present at the cap has
  been undeliverable for a long time. **Not** cleared on hand-in: the drain
  already sends after sign-in and prunes only what the server accepted, and
  that path (`removeFirstLines`) is unchanged, now sharing one locked rewrite
  core with the cap.

**Fullscreen** and the hand-in end-state were left alone (decided).

`swift test` 635 (626 + five spool-purge tests and four cap tests);
`xcodebuild` green in **both** Debug and Release. Records:
`client/MANUAL-CHECKS.md` "Client hygiene (2026-09-15) — v1.3.3 candidate"
(6 rows, NOT RUN — they need two attempts and a `sqlite3` row-ageing step).
`MARKETING_VERSION` deliberately NOT bumped.

### 2026-11-26 — working-time clock live (row U-8 (a))

Slices 1–3 of `docs/working-time-clock-design.md` merged and deployed
together on 2026-11-26 (server `a8f309e1`); slice 4, the client's copy and
auto-retry for `rejoin_needs_approval`, merged as #260 and rides the next
client release. The public roadmap moves it from Ahead to the journey; the
Ahead order now starts with Schoology (waiting on its app setup), then
substitute and principal access. (Corrected the same day: this first said
"then printing chosen students or sections together", which had shipped as
U-9 on 2026-10-18; the public roadmap had kept it under Ahead, and it moves
to the journey.) Later the same day James deferred substitute access
until more feedback (an admin's Act as covers a class meanwhile; record in
`docs/access-model-design.md` D-5), so it moved to the end of Ahead with
"waits on teacher feedback", and Ahead runs Schoology, then students not
yet enrolled.

### 2026-11-25 — past the open beta: district-wide, soft release

James, 2026-11-25: "We are either deep in beta or early in a soft release at
this point." The open beta (one school, from 2026-10-01) and the
district-wide rollout are both DONE (James, answering the public roadmap's
first two Ahead items: "1 and 2 are done"). The rollout's exact date is not
recorded here. Deploys staying on James's laptop (`deploy.sh`) is fine for
now, so "staging environment and automated deploys" came off the public
roadmap's Ahead list (staging already exists, see "Environments" below).
The Ahead order now starts with the working-time clock (row U-8 (a)).
Record: PR #248.

### 2026-10-05 — EX-2 in the field: "Time is up." on every Resume (design-tool + client)

A beta teacher reported a student who got "Time is up." on every Resume
although the session was open all day. Read-only Aurora showed the cause:
the assessment has NO time limit, but on Fri 2026-10-02 the teacher used
Adjust time, whose default is "today 23:59". `deadlineFor` lets an override
win on an untimed assessment, so Friday 23:59 became a permanent deadline;
on Monday the student tried eleven times in eight minutes, each one
`time_expired` → `lockdown_begin` → `lockdown_end` inside ~3 s (reading
EX-2). The Monitor row did say "Time expired", in muted text. Fixed live the
same morning through Act as → Adjust time → No time limit.

Built the same day (decisions James 2026-10-05: warn, note only, server 409
yes, "Your tests" flag deferred, client honours the 30 s grace):
- `4fba81e` design-tool: Adjust time opens on "No time limit" on an untimed
  assessment and warns on a deadline (all five render sites); the passed
  note reads "Time ran out — use Adjust time to let them continue" in
  warning colour; the results matrix and the Test sessions attendance table
  show it too. DEPLOYED 2026-10-05 ~09:50 PT: task def rev 84, health
  stamp = `4863c63`, no migration.
- `c42dc98` client (v1.5.0, held): an attempt past deadline + 30 s on
  arrival, or a delivery 409 `time_expired`, never reaches `begin()`;
  back to Your tests with "Your time for this test has run out…". Seven
  rows in `client/MANUAL-CHECKS.md` "EX-2", NOT RUN.
- `5ec701c` (and the commit before it) server: the delivery route's 409 `time_expired`,
  sent ONLY to a request carrying `X-SecureTest-Version` — which v1.5.0+
  sends (`06a09cf`) — because a v1.4.0 client shown it lands on "This test
  could not be opened" with no way home but Cmd-Q. Older clients keep the
  old 200, so the server half ships ahead of the fleet. The header also
  makes a server-side client-version count possible (not built).
- `79e8266`: checked on the origin, the dialog defaults to No time limit
  and warns on a deadline; its subtitle now says "will have no time limit"
  (it read as the student's current state). DEPLOYED with the gate: task
  def rev 85, health stamp = `2487b95`; subtitle checked on the origin.
- Deferred: "Your tests" showing "Time ran out — ask your teacher" instead
  of Resume (needs a `/api/me/sittings` field + client work).

### 2026-10-01 — MIN-1: minimize during a test strands the student (client, v1.4.0)

- **Pilot report:** a student previewing with a teacher clicked the yellow
  minimize button and was left on a grey screen until the Mac was restarted.
  Cause (read from code): the main window was `.miniaturizable`, nothing
  handled a minimize, and under a real AAC session the Dock is suppressed —
  a minimized window has no way back, leaving AAC's grey backdrop. Full
  screen hides the button, but leaving full screen is never blocked. No
  check row had ever exercised minimize.
- **BUILT (not released):** the window is built without `.miniaturizable`;
  a `didMiniaturizeNotification` observer deminiaturizes it as a backstop
  (stderr `window minimized — restoring (MIN-1)`). Debug `xcodebuild`
  green; Core unchanged. Rides the next client release (v1.4.0 — renamed from 1.3.6 on 2026-10-01;
  `MARKETING_VERSION` not bumped yet).
- **Rows:** `client/MANUAL-CHECKS.md` "MIN-1 — no minimize during a test",
  4 rows NOT RUN — row 4 checks Cmd-Q / Cmd-E as the workaround on v1.3.5
  before that advice goes to teachers; until then, "don't minimize".

### 2026-09-29 — PowerSchool send live on production; share notifications (row SN)

- **Gradebook push (PowerSchool) LIVE for every teacher with edit access**
  (rev 61, `5e496d6`): test-server check passed in the morning (rows
  314–316, GB-1 + GB-2 fixed), IT issued the production plugin
  credentials the same day, `GRADEBOOK_PROVIDER=live`, in-VPC `ps-reach`
  PASS. No production write yet — one pilot teacher asked to send and
  verify in PowerTeacher Pro. Record: `docs/gradebook-push-design.md`
  §Progress. Schoology (slice 3) still held.
  **Update 2026-10-01 (James):** the pilot teacher's first production
  send landed and was verified in PowerTeacher Pro; IT confirmed outside
  collab.
- **Row SN — share notifications** (pilot-teacher request): New badge on
  share offers + unopened co-teach rows (migration 0048) live; the email
  is built behind `lib/email/` and dark until SES. IT ask sent
  (`~/it-ses-email-ask.md`, combined with safeguarding email). Record:
  `docs/share-notifications-design.md`.
- **Teacher pages** (rev 62, `4f9fa83`): `/help.html` Results topic + three
  "looks wrong" entries for Send to gradebook, `/roadmap.html` milestone +
  Ahead reorder (Email from the app; Send scores to Schoology),
  `docs/pilot-quick-start.md`. No new help screenshot yet.

### 2026-09-24 — v1.3.5 real-session rows closed; gradebook push slice 1 live

- **v1.3.5:** every row closed (`client/MANUAL-CHECKS.md` "v1.3.5 — EX-1
  client, keyboard reach, ME-3" + the three real-AAC rows of "v1.3.5 —
  teardown grace…"), Release build of `26f4824` on a fleet Mac, real
  sessions. One false alarm on the way: an EX-1 "miss" was the sitting's
  close time read as the student's deadline. Reading **EX-2** (proposal): a
  join on an attempt already past its deadline still calls `begin()` and ends
  at once — the client could refuse before `begin()` (v1.3.6 candidate).
  Next: psd-sign + release.
- **Gradebook push slice 1** (`docs/gradebook-push-design.md`): DCID columns
  imported as optional columns, migration 0042, deployed with the
  roster-health DCID block (`7b33384`, `89fcf6e`). Schoology credentials in
  `app-env`. Slice 3 waits on 8.3 / 8.4 / 8.5 + the callback setting;
  slice 2 on IT's PowerSchool test instance.

### 2026-09-23 — v1.3.4 client sitting on the district Mac (real sessions)

James at the Jamf-installed v1.3.4 Release on the student Mac (a demo
student, real `AEAssessmentSession`s), Claude on the teacher side in Chrome
(origin rev 48). Two passes: `F3RP99` on `Client rows hand-run 2026-09-08
(copy)` and `A9ZRVN` on `Math entry + drawing tools hand-run 2026-09-22`.
Results in `client/MANUAL-CHECKS.md` (math entry, drawing tools, batch 0b,
security slices 1 + 2) and `docs/design-tool-manual-checks.md` (217, 232,
234). Math entry 33 ✅ (2 ❌, 1 accepted, 1 superseded), drawing tools 22 ✅,
batch 0b 12 ✅ (1 ❌, 1 not exercisable),
the real-session Cmd-E / Cmd-Q / Release hand-in / no-watchdog rows ✅
(first launch's stderr; the second launch was from Finder, so the
drawing-save rows are judged on the status line + the teacher side).
Contrast / zoom / font rows (math + drawing) deferred to another day
(James).

- **EX-1 DECIDED (James): the peek poll carries the deadline when it
  changes.** Row 217 showed a running client keeps the deadline it read at
  join; the Extend dialog also accepts an EARLIER deadline, so the screen
  can say 11:59 PM while the server refuses writes from 10:00:30 PM.
  Client + server slice, unbuilt — v1.3.6 candidate.
- **ME-1** (client) — Shift-Tab from a math key skips the "Math keys"
  toggle and lands in the field (forward Tab is right). Proposal only.
- **ME-2 ACCEPTED (James)** — Cmd-Z in a text field beeps: the Edit menu
  has no Undo by design. Code comment + `docs/math-entry-design.md` + the
  row corrected; the canvas Cmd-Z (own handler) works.
- **ME-3** (client) — VoiceOver reads the preview as literal `\frac{1}{2}`
  instead of "one half". Proposal only; check whether the preview carries
  a MathML twin or VoiceOver is reading the field.
- **HS-1** (client) — hotspot regions are unreachable by Tab (plain
  `<button>`s; WebKit skips buttons on Tab unless the Mac's keyboard
  navigation is on). Fix shape: `tabindex="0"` (or the keypad's roving
  tabindex). Proposal only; likely affects other plain buttons in the page.
- **Readings:** the hotspot hover box is the theme accent (dashed yellow),
  not the blue the 2026-09-03 row assumed; `a {b` shows the S-4 "Can't read
  that as math yet" note, not red raw text (4b replaced it) — both rows
  marked superseded. The per-student page renders short-text answers as
  KaTeX, so `10^{}` reads as an empty superscript, not raw text.
- **BUILT the same afternoon (James: fold into v1.3.5):** `542842930822b6d2` EX-1
  server (the poll carries `time_limit_ends_at` + `server_now`; the Extend
  dialog hints "it shortens their time" for an earlier pick) — **DEPLOYED,
  task def rev 49, health stamp = HEAD, no migration**; `ab7df2e` EX-1
  client (a moved deadline restarts the countdown, change notice, hidden
  timer stays hidden, an untimed page grows a strip); `db26100` keyboard
  reach (HS-1 / ME-1 turned out to be one cause — with macOS Keyboard
  navigation OFF, the fleet default, WebKit's Tab skipped every button,
  radio and checkbox; every such control now carries tabindex, single-
  choice radios are one stop with page-handled arrows, one focus-ring
  rule); `dc223c2` ME-3 (KaTeX's TeX `annotation` stripped from the
  preview and the stem pass). swift test 716, design-tool 2184. Rows:
  `client/MANUAL-CHECKS.md` "v1.3.5 — EX-1 client, keyboard reach, ME-3",
  design-tool rows 268–270 — NOT RUN. The three client commits are on
  `main`, unpushed, held with v1.3.5.
- **Working rules:** VoiceOver must be ON (and its welcome screen
  dismissed once) BEFORE lockdown — inside a session its start dialog
  cannot be clicked. The teacher-row script's row expired mid-morning the
  day after it was made (section listed at 10:25, gone by ~12:20) — run the
  script on every sitting day before starting sessions. `F3RP99` / `A9ZRVN`
  stay open (expire 16:00 PT); the `(copy)` attempt is passed back until
  Sep 24 23:59 and handed in again; the math fixture's attempt is handed
  in (9/13, three drawings unscored).

### 2026-09-22 evening — v1.3.5 simulated hand-run (Claude via computer use)

Debug client from `5b5bf41` (1.3.5), `SECURE_TEST_SIMULATE_LOCKDOWN`, against
the origin (rev 48), practice sittings on `Math entry + drawing tools hand-run
2026-09-22`; Claude drove the client through computer use (background capture
cannot see WKWebView content — full-screen control needed for the page) and
the teacher side in Chrome; James signed in (staff + a demo student). Results
in `client/MANUAL-CHECKS.md` ("v1.3.5" and "Content only while locked").

- **v1.3.5 rows ✅:** version, cancelled + failed sign-in, -999 (six full-chain
  sign-ins), AS-1 (short_text + essay), practice label / staff empty state /
  staff + student wrong code / practice join by code, security-slice-1 re-run.
- **Content only while locked ✅:** Cmd-E, titlebar end, rejoin prefill,
  flush-on-end, slow, cooperative, watchdog 30 s, hand-in unchanged, Cmd-Q
  (via the Quit menu item).
- **F-A FIXED (`5b26889`):** a refused / interrupted secure start stacked two
  sheets — the `.idle` return-home path waited on its async input flush while
  `couldNotStartSecurely` went home; `goHome` now returns unless the attempt
  screen is still up. Re-run: one sheet.
- **F-B ACCEPTED (James):** Escape does not dismiss the one-button sheets
  (NSAlert binds Escape only to "Cancel"); comment + row corrected.
- **Sign-in log trim BUILT (`19a4d8b`):** a failed sign-in logged the whole
  NSError, authorize URL included, into `errors.log` and the drained
  `client_error_events` row; `signInFailureSummary` keeps domain / code /
  description. Both sign-in rows re-run on it ✅.
- **Still open before the v1.3.5 release:** the three real-AAC rows (Close on
  the slowest Mac, every exit, time is up) and the v1.3.4 sitting on the
  district Mac. **Build the release from `db56551` or later.**
- Working rules: the automation tool blocks raw Cmd-Q (use the menu item);
  reading the client's container from the Bash tool triggers a macOS "access
  data from other apps" prompt for Claude — read stderr instead; the dev
  launcher does not forward `SECURE_TEST_WATCHDOG_SECONDS` (a scratchpad copy
  did).

### 2026-09-22 — UX pass 3 research + practice-sitting note

Two roadmap questions from James answered the same morning. **Practice
sittings** ("assign to self"): agreed — the client is the only preview that
cannot drift; `docs/practice-sitting-design.md` written (row U-4, D-1…D-8
recommended, lockdown always real, teacher-Mac Jamf scope asked of IT).
**A Forms-like design pass**: yes for the teacher side, interaction before
visuals — `docs/ux-pass-3-research.md` measures the same ten-item MC quiz
in both tools (~112 actions and ten explicit saves vs ~90 and none) and
lists findings UX3-1…UX3-8 (real default text instead of placeholders, two
clicks per extra choice, per-card Save vs autosave, the Add control above a
growing list, toolbar buttons in the Tab order; keep the inline correct
radio). The pilot week's logs: 26 client-error drain batches, no server
500 since 2026-09-15, no feedback publish failure; the per-row kinds and
the feedback text came from an Aurora read the same day: zero feedback
rows, twelve sign-in cancels on pilot day 1, three `session_unavailable`
joins, and ONE `lockdown_unrecoverable` exit(70) on a pilot Mac on
2026-09-18 11:27 PT (readings L-1…L-4 in the research note). **L-2
resolved the same day:** the exit happened on pilot day 1 at ~13:02 — the
sitting closed, `end()` was called, `DID END` did not confirm within the
5 s teardown grace, the backstop exited the process (the drain stamped the
line at the student's next sign-in a day later; the line carries no time
of its own). Nothing lost — the teacher had handed the attempt in a minute
earlier. v1.3.5 candidates, now in `docs/client-v1-3-5-design.md` (D-1…D-4 with
SI-1 and AS-1): a longer teardown grace — **measured 2026-09-22 with the
new read-only `query-aurora.sh`: 5 of 48 pilot session ends never
confirmed, the rest p50 3.4 s / p90 3.8 s / max 5.4 s against a 5 s
grace; recommend 20 s** — and a real `occurred_at` + macOS version on the
unrecoverable line. Sequencing: practice
note now → UX pass 3 decisions after two weeks of pilot feedback → the
client side as an accessibility audit.

### 2026-09-22 — verification rows, Chrome half

Teacher rows run on the origin (rev 47, Aurora 0040) without a student:
216 / 218 / 219 / 221 / 229 / 231 / 233 / 236 ✅, 222 half (no roster
co-teacher on a current section that day); then, after James ran the
teacher-row script, **235 ✅** on a fresh sitting. Still open and what each
needs: 217 an in-progress student on an open sitting; 232 / 234 the student
on the client (the Row S-f attempt is left passed back with a Sep 23 23:59
override for them); 223 / 228 / 230 a live co-teach grant (a real colleague
or a second account — James: HOLD); 224–227 / 237 / 238 / 252 a second staff
account; 251's table half an open sitting district-wide (`/admin` showed 0
at 08:35 and 08:50 PT). Readings, proposals only, in
`docs/design-tool-manual-checks.md`: E-1 (extension timeline prints time-only
for a next-day deadline), CT-1 ("Or enter a staff email" with no suggestions
above it), PB-1 ("Their 1 score are kept"), PB-2 ("auto-scored by auto"),
PB-3 ("This test has a time limit" hint on an untimed test with an override),
PB-4 (after a Monitor pass back the row reads plain "Not joined" — no
"waiting to rejoin" hint).

**Client sitting prepared, NOT run** — the student device sits on v1.3.3
waiting for the AutoPkg move to v1.3.4 (James: the district Mac is the
better test environment; this Mac cannot host a real session while Claude
drives Chrome on it). On the origin, unarchived and Published: `Client rows
hand-run 2026-09-08 (copy)` (attempt passed back, override Sep 23 23:59 — rows
217 / 232 / 234 + batch 0b) and the new **`Math entry + drawing tools
hand-run 2026-09-22`** (13 items, paged; imported from a file built by the
gitignored `design-tool/samples/_build-math-drawing-fixture.ts` — eight
`$`-stem short-text items with the plain keys the math-entry rows list, one
prose short text, blank / grid / axes drawings, one essay). Rest-of-day
sittings `8V5EBF` and `V8GCYB` were opened on the demo student's section on
2026-09-22 and expire at 16:01 PT; a later day needs the teacher-row script
and new sittings. Order for the sitting (Release build from Terminal so
stderr is readable): pass A on the (copy) fixture — prefilled answers + the
countdown (232 half, 234), batch 0b rows, one changed answer + hand-in; pass
B on the math fixture — the math-entry rows, the drawing-tools rows, security
slice 1 (Cmd-E / Escape / rejoin / Cmd-Q / real-session Cmd-E) and slice 2
(the Release knobs, the 15-minute watchdog row, hand-in), then a pass back
and rejoin for the restored-picture rows. Out of that sitting: client
hygiene and every Debug-only / simulator row, the entitlement-stripped
re-sign, C-8 (needs `Multi-source hand-run 2026-09-09` passed back).
Off-fleet Release launches take the two values on the command line
(`SECURE_TEST_SERVER` + `SECURE_TEST_GOOGLE_CLIENT_ID`, the "Unmanaged
Release still configurable" row) or a locally installed copy of
`client/config-profile.example.mobileconfig` with the real values.

### 2026-09-21 — v1.3.4 client sitting before the release

14 of 17 v1.3.4 rows ✅ (real AAC sessions for the deferred-spool pair;
`docs/client-autosave-and-deferred-spool-design.md` §Progress is the
record). Readings, proposals only, none blocking the release:

- **SI-1** (client) — the first sign-in of the day failed silently with
  `NSURLErrorDomain -999` (cancelled) on the SSO ACS post
  (`accounts.google.com/a/<student-domain>/acs`) with the network up; the
  second attempt succeeded. Same silent-return path as the 2026-09-14 Wi-Fi
  case. Proposal: retry the ACS navigation once, or show "Sign-in didn't
  complete — try again" instead of the bare sign-in card. Watch the pilot's
  `signin_failed` client-error rows for the rate.
- **AS-1** (client) — leaving a field after an autosave posts the same text
  again (one extra POST per focus). One-line guard; v1.3.5 candidate.
- **AS-2** (client) — a deferred row for a since-handed-in attempt lingers
  until the next join drops it. Inert; no change proposed.
- **Working rule** (client dev) — an up-to-date `xcodebuild` re-runs only the
  `PSDBuildCommit` stamp phase, which rewrites Info.plist AFTER codesign, so
  the sandboxed Debug app is SIGKILLed at exec with nothing logged
  (`codesign --verify` says "invalid Info.plist"). `clean build` fixes it;
  `client/RELEASING.md` carries the rule.

## Row CS — Close session ends every attempt (scoped 2026-09-15, BEFORE the pilot)

Pilot teachers' first feedback: closing a session (and the session running
out) must end the test for everyone still working; today only the
per-attempt time limit does (`docs/pilot-quick-start.md` "Three clocks").
`docs/close-session-ends-attempts-design.md` is the note — D-1…D-6 with
recommendations, mechanism (Close and expiry END THE SITTING, NOT THE ATTEMPT — the attempt
stays in_progress and resumable in a later session, the server refuses
writes, no grace; the client learns through the 5 s peek poll and the
write 409 and returns to Your tests; Hand in stays the teacher's), three slices
(server → deploy Wednesday; client → v1.3.3 with the hygiene slice; docs).
**BUILT 2026-09-15, all three slices** (the note's §Progress is the record:
migration 0036, design-tool 1855 / client 645 tests, rows 195–200 + 11 client
rows NOT RUN). Remaining: deploy + migrate 0036, cut v1.3.3, the IT AutoPkg
ask, then the rows on the pilot day. "Hand in everyone now" — **BUILT
2026-09-16** (James: per sitting, its own button beside Close on the Monitor
and on Test sessions rows; `lib/api/handInAttempt.ts` shared with the
per-attempt route; rows 206–214). **Duplicate assessment BUILT the same
evening** (list row + Settings tab; export → import + the four settings the
bundle drops; rows 201–205). Both DEPLOYED rev 37, no migration; no design
note — the commit messages and the checks file are the record. **Rows
201–205 ✅ 2026-09-16** (Chrome on the origin; finding **D-1** cosmetic: the
list row's inline duplicate error squeezes the name column — A-1's shape; BUILT the same night: the error is out of the flow under the button, Duplicate + Archive);
**rows 206–214 ✅ 2026-09-17** (one demo student, Debug client, simulated lockdown; 212's two-student half not exercisable). **Finding H-1:** a student whose earlier attempt on the same assessment was handed in cannot join a new sitting — the client says "already handed in", the Monitor says Not joined with no hint; **ACCEPTED by James 2026-09-17, not built:** the Monitor / attendance row for a student whose only attempt on the assessment belongs to an earlier sitting reads "Handed in (earlier session)" (design-tool, S — `attendanceForSitting` looks up the student's attempt on the assessment, not only on this sitting), and the client's join refusal names it ("You already handed this test in during an earlier session. Ask your teacher if you need to take it again." — client, XS). **BUILT 2026-09-17 morning**: `2c8cfbc` design-tool (`submitted_earlier` status, badge + note, Handed in tile, header "· O already handed in"; joined / handed in stay this sitting's own — James), `39778810` client (rides v1.3.4). **DEPLOYED rev 39, row 215 ✅ live**; the client row is NOT RUN.

## Row SG — safeguarding alerts (scoped 2026-09-25) — `docs/safeguarding-alerts-design.md` is the record

Trigger: a pilot teacher's AP Lit essay blocked by the guardrail (fixed and
live the same morning, `8b2e266`, rev 55, Aurora 0044 — essay-score input
hits are recorded as `flag`). James then asked for alerts on suicidal
ideation / self-harm / abuse disclosures and on prompt-injection attempts:
teacher of the class in-app + email, maintainer CC'd for tuning. D-1…D-9
decided; nothing built. Next: spike S-2 (Haiku 4.5 vs Nova Micro / Lite on a
hand-built fixture set, recall on disclosures first), then S-1 (Guardrails
`PROMPT_ATTACK` in detect mode), then slices 1–3. Email (slice 4) waits on
SES, HELD for the next IT/AWS batch. Side: design-tool.

## Environments — staging stack trigger (James, 2026-09-25)

Decision: no long-lived dev / prod branches. `main` stays the one
deployable branch; multi-slice work that must not ship half-done uses a
short-lived feature branch + PR or an off-by-default setting. Local dev
points at the PowerSchool test instance (base URL + credentials are
settings). **Trigger for a second, scale-to-zero CDK stack (staging):** the
first gradebook slice that writes to PowerSchool from the deployed app, or
the first change that needs real Aurora / ECS / S3 / importer behaviour
before production — whichever comes first. Side: infra.

**Status 2026-10-01 (James): still a potential, not scheduled.** The
PowerSchool write shipped to production on 2026-09-29 without it (checked
against the test server from local dev instead). **Cost note (September
2026 bill):** the live stack runs at ~$98 / month, nearly all fixed —
Aurora at its 0.5 ACU floor (~$45), ALB ($16), one Fargate task ($14),
public IPv4 (~$12), the Secrets Manager endpoint ($7); Bedrock was ~$1.50.
A straight copy of the stack would roughly double that. If staging is
built, build it scale-to-zero: Aurora min 0 ACU (auto-pause), ECS desired
count 0 when idle, and no second interface endpoint unless the importer
must run there — a few dollars a month instead of ~$95.

**2026-10-08 (James): staging is now triggered by the v2.0 server-delivered
renderer** — a must before the first served renderer
(`docs/server-delivered-renderer-design.md` §Sequencing).

## Row AC — Aurora capacity schedule (possible change, 2026-10-01) — nothing built

September's bill: 221 students, 28 sittings, and the production cluster
sat at its 0.5 ACU minimum every day of the month (daily max 1.0) — ~$45
of a ~$98 Secure Test month, the largest single line. Possible change: an
EventBridge Scheduler pair that sets the cluster's
`ServerlessV2ScalingConfiguration.MinCapacity` to 0 (auto-pause) in the
evening and on weekends, and back to 0.5 before the school day (e.g.
06:00–17:00 PT weekdays, so the 06:00 roster import and the first period
both meet a warm cluster). Estimated saving ~$25 / month.
Risks / open: the cold start after a pause (the first connection has
exceeded 60 s — follow-up 9.1 is why the floor became 0.5); evening teacher
work (scoring, results, editing) would meet the cold start once per idle
spell; the roster import and its sweeps run at 06:00, inside the warm
window; holidays and breaks stay on the weekday schedule unless
a calendar is added. Cost per student at September's usage: ~$0.44 fully
loaded, ~1–2¢ marginal — the schedule lowers the fixed part only.
Side: infra.

## Deploy safety + scheduled deploys (James, 2026-09-25)

Found while planning the row SG deploy: `deploy.sh` deploys first and runs
`migrate-aurora.sh` after, so between the new task going live and the
migration finishing, new code runs against the old schema — every Drizzle
read of a table with a new column fails (answer saves, resume, hand-in,
Monitor). Earlier additive migrations (0041, 0043…) had the same gap; it
just never landed in a sitting.

- **DS-1 (decided, build right after the row SG deploy): migrate on start.** **BUILT 2026-09-25 evening, not yet deployed** — entrypoint migrates before `server.js` under an advisory lock, health-check grace 120 s, `deploy.sh` drops its migrate step and waits for the health stamp; proven on a local image-like layout (fresh boot, no-op re-boot, `SKIP_MIGRATE_ON_START=1`, a broken migration → exit 1, no server, schema rolled back), the real proof is the next deploy carrying a migration.
  The container's server mode runs `db/migrate.mjs` before starting Next;
  the new task goes healthy only after its migrations applied while the old
  task keeps serving (old code tolerates an added column / table).
  `migrate-aurora.sh` stays as the fallback. Watch: a slow migration vs the
  health-check grace period (circuit-breaker rollback); a NON-additive
  migration still breaks the old task during the overlap.
- **DS-2 (decided, same slice): deploy-hours guard.** **BUILT 2026-09-25 evening** with DS-1. `deploy.sh` refuses a
  deploy carrying new migration files on weekdays 07:00–15:30 PT unless
  `--during-school` is passed — the backstop for the rare non-additive one.
- **DS-3 (scoped, later — pairs with the staging-stack trigger in
  "Environments"): GitHub Actions deploys.** OIDC-assumed deploy role (no
  SSO session, no colima, no laptop), an ARM64 image build on the public
  repo's ARM runners, the `cdk.context.json` values as repository
  variables, a `production` environment with a required reviewer; triggers
  = manual dispatch and optionally a weekday 15:45 PT cron that still waits
  for approval. Not a local scheduled task: SSO expiry, colima after a
  reboot, a sleeping Mac and no one watching a failed rollout make an
  unattended laptop deploy fragile. Side: infra.

## Findings from the help-page capture (2026-09-25) — proposals, nothing built

Found while capturing the help page (`design-tool/public/help.html`,
`docs/help-capture.md`) on the demo database. James: roadmap, not now.
Side: design tool, both XS.

- **HC-1 — the Hybrid label promises a review that may not happen.** The
  editor's scoring-method select reads "Hybrid (AI + human review)", but
  `lib/scoring/aiScoreResponse.ts` finalizes a hybrid AI score on its own at
  confidence ≥ `HYBRID_AUTO_FINALIZE_CONFIDENCE` (0.85); only below that
  does it wait for the teacher. Proposal: relabel (e.g. "Hybrid (AI scores
  confident answers; you review the rest)") and match the help page's
  scoring step, which already says this.
  **Design note 2026-10-15: `docs/hybrid-scoring-transparency-design.md`** —
  bigger than the label: an auto-finalized Hybrid score is shown as "AI,
  approved by you" (per-student page) and "AI score (accepted)" (work
  packet); a forced score on an injection-flagged answer still
  auto-finalizes. Open questions 1.1–1.5, nothing built.
- **HC-2 — PDF import proposals show raw type ids.** The proposal cards
  print `multiple_choice_single`, `short_text`, `essay` where the rest of
  the editor says Multiple choice / Short answer / Essay. Proposal: reuse
  the editor's type labels on the proposal cards.
  **BUILT 2026-10-07** (beta feedback batch A slice 2): `lib/items/typeLabel.ts`
  is the editor's label table, shared by the editor and the proposal cards.

## Co-teacher gaps (2026-10-15) — design-tool, nothing built

The 2026-09-22 co-teacher follow-ups (Students page "unlinked", results
section label, work-packet enrolment) were built the same evening in
`dfa0e56`; the repo ledger never recorded it. A re-read found five other
gaps — G-1 co-teachers cannot load the owner's images (`/api/assets/[id]`
requires own; four readers resolve under the viewer), G-2 a no-section
co-teacher sitting loses the section label, G-3 the work packet's
"owner-only" wording, G-4 no guard on duplicate open practice sittings,
G-5 case-sensitive teacher-email lookups. **Design note:
`docs/coteacher-gaps-2026-10-design.md`** (open questions 3.1–3.5).

## Finding WP-1 — work-packet stem excerpts show raw LaTeX (2026-10-01) — design-tool, nothing built

Found on row 343: Print student work's question list shortens each stem
to an excerpt, and the excerpt shows `x^2` raw and `\frac{1}{2}` as "12"
(the earlier excerpt fix covered symbols, not `^` or `\frac`). The page
body renders the math correctly. Cosmetic; fix where the excerpt is built
(read math the way MathSpeech-style plain text does, e.g. "1/2", "x²").
The excerpt is `stemExcerpt` (`lib/reporting/workPacket.ts`), and
`test/work-packet.test.ts` asserts today's "x^2" / "12" output, so the fix
updates those two assertions. **James 2026-10-23:** keep it on the roadmap,
not urgent (the 2026-10-22 hand-check triage kept row 343 open for it).

## Finding OE-1 — New assessment never recorded the owner's email (2026-10-22) — design-tool, FIXED (hotfix `5279931b`, 2026-10-23)

Found on the 2026-10-22 `_demo` hand-run (rows 222/223: no "From your
roster" suggestions). The New assessment form's server action inserted
assessments without `owner_email`, so roster co-teacher suggestions,
teacher-scope grants, a covering sitting's owner email and a grantee's
shared accommodation records found nothing for them. Production: 62 of 101
assessments NULL, 36 owners. Fix live 2026-10-23 (rev 114): the form
writes it, and the owner opening such an assessment fills it. Migration
0062 on `main` backfills the rest with v2.0. Record: `docs/ledger.md`
2026-10-23; checks in `docs/design-tool-manual-checks.md` "New assessment
records its owner".

## Speech tools — open considerations (James, 2026-10-01) — not decisions, nothing built

Raised after the Release-build sitting of the read-aloud / speech-to-text
work (`docs/speech-tools-design.md`). To weigh with beta feedback, not to
solve now:

- **Speed and voice controls could be better.** Today: one page-wide Slow /
  Normal / Fast group and the Mac's default en-US voice (compact quality
  only on the fleet). A finer speed control and a choice of voice (which
  may need enhanced voices pushed to the fleet) are candidates.
- **Change speed without starting over.** A speed change applies from the
  next Speak; the student has to Stop and Speak again. Applying it to the
  rest of the current reading (re-queue from the current word) is a
  candidate.
- **Start reading from a chosen point in a passage.** Speak always reads a
  block from its start; a student cannot begin mid-passage (the page
  disables text selection outside inputs by design). Click-a-word-to-start
  or per-paragraph Speak controls are candidates.


## Row FB — fill in the blank (scoped 2026-10-07) — `docs/fill-in-blank-design.md` is the record

Open-beta teacher request (a Schoology dropdown fill-in-the-blank for
reference). Side: both (a new item type, so a client release). D-1
dropdown and typed blanks, D-2 one point per blank, D-3 the PDF import
proposes it, D-4 older clients are refused at delivery with a "update
Secure Test in Self Service" message (no IT work), D-5 several accepted
answers per typed blank, D-6 teacher's option order, D-7 no alternate
answer sets, D-8 per blank only, D-9 Generate questions offers it in the
same release, D-10 named "Fill in the blank". All decided; nothing built.

**v2.0 discussion item (James, 2026-10-07): server-delivered renderer.**
Ship the item-rendering page JS from the server so new item types need
no client release; the native shell stays signed. Trade-off: the server
controls code inside the locked web view (a bridge-hardening ADR). Not
decided. `docs/fill-in-blank-design.md` §Release gating has the framing.
**2026-10-08:** scoped in `docs/server-delivered-renderer-design.md` +
ADR 0018 (Proposed); staging decided as a must; nothing built.

## Beta feedback batch A — PDF import (2026-10-07) — design-tool, BUILT

Same report: the PDF import's file control was easy to miss, and a
teacher read the proposal cards' raw LaTeX as a broken import. Built
on `main`, one commit each: a shared `FilePicker` ("Choose a PDF…"
button) on all seven file inputs; proposal cards render math and use
the editor's type labels (HC-2); the import rewrites instructions a
student cannot do on screen (underline, circle) and reports every
change, guessed symbols included, as a blue "Changed from the PDF"
disclosure on the card. Bedrock evidence in the third commit's message.

## Row RT — formatting in a student's essay (scoped 2026-10-07) — `docs/rich-text-essay-design.md` is the record

Open-beta teacher request. Side: both (client v1.6.0 with row FB; v1.5.1
is skipped). D-1 a per-essay "Let students format their answer"
checkbox, D-2 bold / italic / underline / undo / indents only, D-3 in
v1.6.0, D-4 MLA-style first-line indent, D-5 Tab keeps moving focus,
D-6 undo / redo in every student text field (closes ME-2), D-7 word count
reads plain text, D-8 the teacher preview has the toolbar. D-9 one-level bulleted / numbered lists, D-10 double-spacing as a teacher-side print / Google Docs option (default off). No version gate
needed (older clients ignore the flag and show the plain box). Nothing
built.

## Beta field report 2026-10-08 — secure start on a slow Mac (SS-1) + writes after hand-in (RD-1)

Open-beta teacher: a student "kept getting loading errors" and the Monitor
showed "The app hit a problem". Read-only Aurora (`query-aurora.sh`, no
names or answer text read).

- **SS-1 — BUILT for v1.6.1 (James 2026-10-08: option A, release now).**
  Six tries on v1.6.0 all ended `secure_start_refused` / `session_timeout`.
  On one of them `lockdown_begin` (DID BEGIN) arrived ~36 s after the try
  began — 16 s after the 20 s page-load backstop had sent the student
  home — and the lock ended 0.7 s later. The Mac is slow to begin, not
  hung; security slice 1's "a real begin() answers in about two seconds"
  held for 587 other attempts that week but not this one. A deadline
  adjustment did not help (one more refusal after it). The only
  `session_timeout` on record; the other refusals since 2026-10-02 are
  `session_refused` (failedToBegin). Fix: `PageLoadGate.wait(timeout:
  slowAfter:onSlow:)` — 60 s backstop, and after 20 s the notice reads
  "Still starting the secure session…"; only `.opened` builds the test, as
  before. Rows in `client/MANUAL-CHECKS.md` "SS-1". Open: the Mac's model /
  macOS version (ask IT if it recurs); a begin() slower than 60 s still
  sends the student home.
- **RD-1 — cause found + BUILT for v1.6.1 2026-10-08 (client).** Another
  student's attempt (v1.6.0) was handed in by the student at 9:28:58 PT,
  one second after its last essay save, and the secure session ended three
  seconds later. For the next 25 minutes the client posted a NEW essay
  save every 8–60 s (each drop removes its spool entry), each refused 409
  and reported as `responses_dropped` — 56 rows, "Needs attention" on the
  Monitor throughout. **Cause:** with instant feedback Off, a successful
  hand-in leaves the TEST PAGE on screen. `__secureTestSubmitResult(true)`
  (`AssessmentPage.swift`) only writes "Handed in. You can close the app."
  under the Finish button and adds "Back to your tests"; every field stays
  editable and autosave keeps running, and the host's response channel
  still spools and posts. With feedback On the results page replaces the
  test page, which is why every one of the 10 attempts with post-hand-in
  drops in the last 30 days (v1.3.5 → v1.6.0, 1–56 drops each) is on an
  assessment with feedback Off. **Consequences:** (1) whatever the student
  typed after hand-in was lost — the server never had it (here the
  student kept writing ~25 min and the teacher passed the attempt back an
  hour later); (2) the test stays visible and editable on an UNLOCKED Mac
  after `DID END` until the student leaves; (3) a false "Needs attention".
  **Fix (James: in v1.6.1 with SS-1):** (a) with no feedback, the test
  page is replaced at `DID END` by a "Handed in" page
  (`InstantFeedbackPage.handedInHTML`, same shell, Done → Your tests);
  (b) once the submit is confirmed the host ignores the page's response,
  drawing and withdraw messages; (c) the spool counts 409
  `attempt_submitted` refusals apart (`droppedAfterHandIn`) and the host
  logs them without a `responses_dropped` report. Side effect of (c): a
  student still writing when the TEACHER hands the attempt in no longer
  lights "Needs attention" — the teacher did it, so it is expected. Rows in
  `client/MANUAL-CHECKS.md` "RD-1".

## Row NM — one product name: SecureTest (James, 2026-10-09)

The name had drifted: the website said "Secure-Test" (header, title, login,
import / error copy, `proxy.ts`) and "Secure Test" (most other UI, help,
emails); the client's display name was "Secure Test" while the app, pkg and
bundle are `SecureTest`. Decisions (James): the product name is
**SecureTest** at least through the 2026–27 school year, held in a brand
constant so a later district decision is a two-line change; identifiers are
never renamed (convention in `CLAUDE.md` "Naming").

- Slice 0 — the convention (`CLAUDE.md`) + this row.
- Slice 1 — `design-tool/lib/brand.ts` + every TS / TSX string + a drift
  test over `app/`, `components/`, `lib/`, `public/`; the Google Drive root
  folder becomes `SecureTest` for a teacher's FIRST send (3.1 — existing
  folders are found by stored id and keep their name); the SNS alerts
  display name in infra as a literal.
- Slice 2 — `help.html` / `roadmap.html` text; the drift test covers
  `public/`. Pictures (3.2): all 14 checked — 13 are cropped below the
  header; `build-add-question.gif`'s first frame shows only a cut-off
  "…Test", which still reads right, so NOT recaptured (James, 6.1). No
  roadmap milestone for the rename (6.2). Deploy 1 + 2 together, no
  migration.
- Slice 3 — client `Brand.productName` + `PRODUCT_DISPLAY_NAME` build
  setting (display name + both permission prompts) + a Core drift test;
  rides the NEXT client release (3.3). Until AutoPkg delivers it, the
  website says SecureTest and installed clients say "Secure Test".
  BUILT 2026-10-09: `Brand.swift`, `PRODUCT_DISPLAY_NAME = SecureTest` in
  both app configs (display name + both usage descriptions read it; built
  Info.plist checked for Debug + Release), `BrandTests` (setting = constant;
  no old form in `SecureTest/`, Core `Sources/`, the pbxproj, the example
  profile). Rows in `client/MANUAL-CHECKS.md` "One product name" NOT RUN.
  The update-required copy now says "update SecureTest" in Self Service —
  matches only once IT renames the listing.
- Slice 4 — living docs only (quick start, RELEASING, client-release plan,
  README) + the psd-sign release-notes template; dated records untouched
  (3.4). BUILT 2026-10-09: the quick start (12), RELEASING's release title
  `SecureTest v<v>` and its not-set-up quote; the client-release plan's
  mention is a dated slice record and stays; the repo has no README naming
  it. The psd-sign skill takes the release title from RELEASING; its one
  present-tense mention was edited (the skill lives outside the repo).
- Outside the repo, for a batched IT ask: the Self Service listing name and
  the real configuration profile's display name.


## Findings from the v1.6.3 hand-run (2026-10-13) — client, proposals only

- **WC-1 — FIXED in v1.6.3.** Past an essay's maximum the counter carried
  class `word-count over` since v1.0.0 but no stylesheet rule existed; now
  `--danger`, bold (`b8e06aa`).
- **WC-2 — VoiceOver does not read an essay's word count. SCOPED
  2026-10-14 (decisions James: 9.1 announce crossing the limit, 9.2 ship
  as client v1.6.4, 9.3 recorded here); nothing built.** Side: client.
  - *Found:* in the v1.6.3 real-session smoke, VoiceOver skipped the count
    arriving in the formatted box. Reading the code: the formatted box is
    `aria-label="Your answer"` + `aria-describedby` → the counter (RT slice
    4, v1.6.0); the **plain** essay's textarea is named only by its
    placeholder and is linked to its counter by nothing, so WC-2 covers
    both essay kinds. No `aria-describedby` in the client has ever been
    confirmed by ear (the order list's hint row is also unrun). Likely
    cause, unconfirmed: WebKit hands the description to VoiceOver as a
    delayed hint, spoken only after a pause and only with hints on. And
    since WC-1, colour alone says "over the limit" (WCAG 1.4.1).
  - *Fix:* put the count in the box's NAME, worded for listening. Both
    boxes get `aria-labelledby` = a "Your answer" label + a visually hidden
    span reading "12 of 50 words" / "12 of 50 words, over the limit" /
    "12 words" (no maximum). A name is read on every arrival, hints or not.
    The visible counter is unchanged ("12 / 50 words", red past the max).
    `aria-describedby` is removed so the count is not heard twice. Plus
    (9.1) ONE polite announcement when the count crosses the maximum
    ("Over the 50-word limit") and when it drops back ("Back within the
    limit") — never word by word.
  - *Slices:* (1) spike on a Debug build without lockdown: Accessibility
    Inspector on both boxes — which attribute carries the count today, and
    that the labelledby name reads as intended; (2) build: one shared helper
    for both essay kinds + JSC harness tests (name text in all three states,
    plain and formatted, the crossing announcement fires once each way);
    (3) rows in `client/MANUAL-CHECKS.md`: VoiceOver on BEFORE joining
    (VO-1), arrive in each box, cross the limit both ways, a contrast set
    and zoom, one real AAC session on the signed build. Then v1.6.4 via
    psd-sign (`MARKETING_VERSION` 1.6.4).
- **WC-2 status 2026-10-14:** built on `main` (`89efeef`), rides v2.0 (no
  v1.6.4, James). Heard by ear 2026-10-14 on the v2.0.0 RC in a real AAC
  session against production, AFTER the production deploy at `3e1ecc58`
  signed a renderer carrying it (v1792017314): passes. The first try failed
  because production's renderer then predated WC-2 — on v2.0 a page fix
  reaches students only through a deploy that re-signs.
- **WC-3 — the count is read as part of the essay box's name. DECIDED
  2026-10-14 (James: option b; no key for now), BUILT the same evening on
  `main` (renderer page in `AssessmentPage.swift`, `essayFieldA11y`; swift
  test 999); ships with the v2.0 merge (James); rows in
  `client/MANUAL-CHECKS.md` "Word count heard on request" NOT RUN.** Side: renderer (v2.0 —
  ships with a production deploy, no client release).
  - *Hand-run 2026-10-23* (Debug build of `main`, bundled renderer, local
    `_demo`, simulated lockdown, James): all eight rows ✅ after two fixes
    built the same afternoon. **WC-4** — crossing the maximum was never
    heard while typing (a polite live region under VoiceOver's typing
    echo); now assertive, said once typing pauses for 1 s, nothing said
    for a crossing undone within that second, the text emptied after 5 s
    so VO-moving past it never reads a stale "Over". **WC-5** — VO-Right
    outlined an invisible 1 px box (the `sr-only` spoken twin) below,
    then beside, the counter; the spoken form now lies over the visible
    one in a `.word-count-box` (transparent text), so the outline sits
    on the counter.
  - *Found:* WC-2 passes, but James does not like the count in the intro
    VoiceOver reads on arriving in the box ("Your answer, 12 of 50 words").
  - *Options weighed:* (a) the count after the name as a description —
    exactly what VoiceOver skipped in v1.6.3 (WC-2's cause); (b) the name
    stays "Your answer" and the count is heard only on request — the
    student moves to the counter or presses a key; (c) leave it.
  - *Decision (b):* name = "Your answer"; the visible counter becomes
    reachable by VoiceOver again (no `aria-hidden`), read in its spoken
    form; WC-2's one-per-crossing "Over the 50-word limit" / "Back within
    the limit" announcements stay, so going over is never silent. Open for
    the design pass: whether a key (and which, inside a locked session)
    speaks the count, and whether the counter sits before or after the box
    in reading order.
  - *Rows:* the WC-2 VoiceOver rows re-worded (arrival speaks "Your
    answer" only; the count is found by VO-arrows or the key; crossing
    still announced once each way), run on a v2.0 client after the deploy
    that signs the renderer.
- **VO-1 — Cmd-F5 during a real secure session restarted the Mac.** v1.6.3
  smoke, 16:03 → 16:05 PT: the attempt logged `lockdown_begin` with no
  end; the Mac booted at 16:05:28. No SecureTest crash report; the panic
  report needs admin and was not read (James: no IT ask now). Not
  version-specific; the existing rule "VoiceOver on BEFORE lockdown" now
  has a reason, and the release notes say so. If it recurs on a student
  Mac: the panic report from IT, then Apple Feedback against Automatic
  Assessment Configuration.

## Row ES — Continue an ended test session (beta report 2026-10-19) — `docs/ended-session-rejoin-design.md` is the record

A teacher pressed Adjust time eleven times on a sitting that had ended the
Friday before; no student could get back in. **DECIDED 2026-10-19 (James):**
"Continue in a new session" on every ended class sitting (same scope, new
code), a banner on an ended Monitor, one line in the Adjust time dialog, and
a `deploy.sh --hotfix` mode so it ships from `hotfix/es-ended-session` (off
the live commit) before the v2.0 deploy. Side: design tool. **BUILT
2026-10-19 on the hotfix branch** (slices 1–3 + help / roadmap pages), rows
650–657 in `docs/design-tool-manual-checks.md`; cherry-picked onto `main`
after the hotfix deploy.


## Row DC — a Desmos calculator inside SecureTest tests (teacher request, 2026-10-19) — INVESTIGATE, nothing built

A high-school teacher using Amplify Desmos Math asked to use SecureTest
with the curriculum. Of three readings (A: lock down Amplify's own online
assessments — out of scope, the client is not a general kiosk browser;
B: import Amplify's printed assessments — possible for the item types we
have, licensing to confirm with the district; C: a Desmos calculator
available inside SecureTest tests), James chose **C** as worth
investigating. Side: both (a per-test / per-question tool setting in the
design tool; the calculator panel in the client page, likely shippable
through the v2.0 served renderer). Investigate before any design note:
- Desmos API terms for an embedded calculator in a secure-test product,
  a production API key, and whether the script may be self-hosted inside
  the signed renderer (it normally loads from Desmos's CDN) —
  `assessments@desmos.com`.
- Whether a CDN load works inside a real AAC session (finding 10.7 broke
  DNS for OTHER processes; the client's own traffic was unaffected).
- Which calculators (scientific / graphing / four-function) and which
  Desmos "test mode" restrictions teachers expect; per test or per
  question; an accommodation or a test setting.
- Not in scope for the row: graph-entry answers (students plotting as a
  response) — a separate, larger item type if teachers ask.
Open with the teacher: which courses (one Amplify page lists digital
assessments through Algebra 1), and whether a calculator alone covers
her need.

**Investigated 2026-10-19 (desk research only; nothing built, nothing
signed).** Findings:
- **Licensing is the gate.** The Desmos API Terms (v1.0, July 2025) limit
  the free tier to personal non-commercial use or a 90-day internal trial;
  "commercial" covers any application end users use in production, so a
  district tool needs a paid plan. Starter (Desmos-hosted only, up to
  5,000 users a year, listed at $100/month) or Enterprise (by quote; the
  ONLY plan that allows self-hosting / offline). Four-function, scientific
  and geometry are enabled per API key. The calculator API belongs to
  Desmos Studio, not Amplify (Amplify bought the curriculum, 2022).
  Contact: Desmos partnerships (the address the terms and API docs name),
  not the assessments address above. Pricing came from search excerpts;
  the live pages render client-side and were not read in full.
- **Fit with the client.** The test page's CSP is `default-src 'none'`
  and navigation is refused except `about:` (`PageShell.swift`,
  `AssessmentViewController.swift`) — the page has no network path by
  design. A Desmos-hosted load would have to open `script-src` /
  `connect-src` to Desmos and depend on the network mid-test; a
  self-hosted `calculator.js` inside the signed renderer keeps the CSP
  closed and works offline. The CDN question above is moot either way:
  10.7 never affected the client's own traffic.
- **Configuration.** The API's options (`expressions`, `keypad`,
  `settingsMenu`, `restrictedFunctions`, `lockViewport`, `images`,
  `notes`, …) are enough for state-test-style variants; basic
  integration includes the SAT / ACT / AP configurations.
- **Alternatives.** macOS Grapher (`com.apple.grapher`) or Calculator as
  an AAC participant app (the finding #15 mechanism; Calculator proven,
  Grapher not yet run in a session) — free, not Desmos-like. GeoGebra —
  free for school non-commercial use, commercial needs a licence; whether
  a district tool counts is unconfirmed. Desmos Test Mode (iPad app,
  installs on Apple Silicon) as a participant app — Apple lists it as
  AAC-compatible on iPad only; long odds. Build our own on open-source
  parts.

**Decisions (James, 2026-10-19):**
- A Desmos contract is unlikely; James pursues it separately.
- Both scientific and graphing are wanted; graphing matters more, as a
  **stimulus and as an answer type** — graph-entry answers are now IN
  scope for this row (supersedes the exclusion above).
- The calculator is both a per-test setting and an accommodation
  (`desmos_calculator` in the catalog).
- Next: explore building our own embedded graphing calculator with a
  Desmos-like look and feel on a long-lived branch,
  `graphing-calculator`, kept off `main` so it holds up no other work.

## Finding SG-1 — the safeguarding retry re-picks a blank answer every hour (2026-10-22) — design-tool, nothing built

Found while reading the AppServerErrors alarm of 2026-10-22 (three
`safeguarding_check_failed` lines, a Bedrock 503 on the screener at
hand-in; the hourly retry covers those). Every hourly `safeguarding_retry`
line over the scanned window reads `candidates: 1, screened: 0, failed: 0`.
Cause: `screenPending` (`lib/safeguarding/screening/retry.ts`) selects any
unscreened essay / short-text response, but `screenCandidates`
(`screen.ts`) skips an answer whose text is empty or does not parse —
neither screened nor failed, and never stamped `safeguarding_screened_at` —
so the same answer (almost certainly a blank one) returns every hour until
it leaves the 14-day window. Cost is ~$0 (the skip precedes any Bedrock or
guardrail call); the stuck answers take slots in the 200-per-run batch and
the info line reads as activity. Fix: stamp a skipped empty answer as
screened, or exclude empty text in the retry query; a test either way.
Also discussed, no change: no advisory lock across tasks while production
runs one task (a rolling deploy's overlap costs pennies at worst).


## Row HW — warn about unanswered questions at hand-in (James, 2026-10-24) — LATER, nothing built

Found in the Row DC client hand-run: a student who cleared a Graph it
answer could hand in with no warning — and the same is true of every
question type. The only signals today are the paged strip's marks and the
review page's "N of M answered". James: roadmap it for later. Shape to
decide then: one plain-language line in the hand-in confirmation naming
the unanswered questions (paged and scroll layouts), read by VoiceOver;
nothing that blocks the hand-in. Client-only; applies to all types.

## Row DC-Z — a calculator that works at high zoom (James, 2026-10-24) — LATER, nothing built

From the Row DC client hand-run (findings Z-1 / Z-2 in
`client/MANUAL-CHECKS.md`): at 2.5X zoom the calculator panel covers most
of the screen and the question is hard to work with, and Tab can move out
of the panel to a field hidden behind it. James (2026-10-24): merge the
calculator with these as documented findings — the in-app help tells
students "Tab can move you out of the calculator … press Esc", and the
teacher help page asks for a low-stakes try with zoom, contrast and
VoiceOver first. Revisit once students have used it: candidates are a
panel that caps its size (or docks) at high zoom and graph-off by default
there; keeping Tab inside the open panel costs keyboard users their way
back to the question, so it needs care.

## Row DC-A — the calculator accommodation and no-calculator questions (D-7 deferred items; James, 2026-10-24) — LATER, nothing built

Decided for v1 (2026-10-24): (1) the `desmos_calculator` accommodation
stays hidden and grants nothing on a test that has no calculator; (2)
`calculator_non_calc_items` is not used — a question marked "No calculator
on this question" stays that way for every student. Revisit together:
which calculator the accommodation would grant (the scientific is the
candidate) and whether it overrides the per-question mark, likely with the
TIDE accommodation mapping.

## Row DC-R — Graph it: a setting to hide the answer-in-words list (James, 2026-11-13) — LATER, nothing built

From the keyboard-only design (`docs/graph-keyboard-entry-design.md`, Q4):
the list under a Graph it board reads each object back in words ("y = 2x +
1"), visible to every student. On a "graph this equation" question a
student can place points by trial and read the list until it shows the
target equation — a route around slope and intercept. Candidate: a
per-question "Show answers in words" setting; when off, the list names
objects "Line 1", "Point 2" (still enough for Remove and for a screen
reader). Needs a decision on what VoiceOver hears on placing in that mode
(the coordinates per move stay, Q1).

## Row CB — competency-based assessments (CBAs) in SecureTest (James, 2026-11-02) — BUILT on `feat/competency-assessments` (slices 1–8 + No Score), hand-run, not merged — `docs/competency-assessment-design.md` is the record

A new use case, not a teacher feature: the district's Social Studies
competency assessments (credit recovery, or freeing a schedule) move from
handwritten, paper-proctored work to typed and scored in SecureTest. Ten
district-owned assessments (one per task per course), each curated option an
item set with its sources built in; a student receives only their assigned
option. Assessment staff (a fixed config list) assign the student, the
option and a proctor; the proctor runs that one student's sittings in place
of the roster-section check. Human scoring with a new `score` access level,
a per-row pass rule (Pass / Needs Revision / No Score), Assessment release,
and Needs Revision feedback shown in the client after a pass back (client
release). Counselors assign later through a school-scoped grant. No
PowerSchool push. Decisions D-1…D-21 and nine slices are in the note; the
task content itself stays out of this repo.

**Status 2026-11-02:** slices 1–8 and the No Score write path built; the
hand-run of rows 939–975 passed after fixes F-1…F-10 (one Switch option
action, own-option counting, proctor and counselor UI). Left: merge, then
set the revision-feedback renderer floor and re-sign; slice 9 (content, by
Assessment in the app); the VoiceOver rows.
