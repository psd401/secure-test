# CBA page flow: unscored questions, page breaks, own answers as sources, instructions page

Design note, 2026-12-01. Follows the first U.S. History competency tests
(`docs/competency-assessment-design.md`, slice 9) and James's walk-through of
one on a student device the same day. Decisions marked **P-n** are James's.

## What the walk-through showed

Each option is one `side_by_side` item set, so the renderer puts the whole
option on ONE page: the source pane on the left, and on the right the
"Before you begin" text (carried in the planning question's stem), the
planning question, the source-notes question and the final response. The
planning and notes questions are essays with no rubric, so each counts 1
point and waits in the scoring queue, although nobody scores them.

James asked for:

1. the starter question and background as the first tab of the source pane,
   so the tabs sit at the top of the left column;
2. "Before you begin" on a page of its own, before the sources;
3. page 2 = sources + planning + source notes; page 3 = the final response;
4. the student's planning and notes shown as sources on page 3.

Item 1 is content only (each option's set gets a "Your option" source first;
done on production by editing the sets, and in the import builder). The rest
is below.

## Decisions (James, 2026-12-01)

- **P-1** "Before you begin" is a test-level instructions page, not a
  no-answer question type that can be placed anywhere.
- **P-2** The own-answer sources may be read-only or editable; editable is a
  slight preference.
- **P-3** Unscored questions count for no points and never enter the scoring
  queue.

## Design

### Unscored questions (P-3) — server only

An essay may be marked **unscored** (`config.unscored = true`, stored only
when true; jsonb, no migration). The flag rides the teacher bundle
(`EssayItemSchema.unscored`, export and import) but not the delivery bundle.

- Refused together with a rubric or an `ai` / `hybrid` scoring method
  (400), so the AI paths and the competency final-response rule (the set's
  item with a rubric) never see one.
- `itemMaxPoints` / `naturalMaxPoints` read 0; the totals, the per-student
  page, print, analytics, gradebook and feedback leave the question out
  instead of counting it as awaiting a score.
- The review queue skips it; the manual-score and change-score routes refuse
  it (`scores.max_points > 0` makes a score row impossible anyway).
- The answer is still saved, shown on the per-student page and in the work
  packet, and can be read by the scorer.
- Editor: an "Unscored (planning or notes)" checkbox on an essay, which hides
  the rubric, scoring method and Points controls.

### Page break inside a set (item 3) — renderer

A question may start a new page (`config.page_break_before = true`, carried
by both bundles as `page_break_before`). In paged mode, a member of an
`inline` or `side_by_side` set with the flag opens a new shared page for the
rest of the set; every page of the set shows the same source pane (the
pane's element travels to the page being shown, as the `own_page` path does
today). Labels follow ("Questions 1–2 of 3", "Question 3 of 3"). Scroll mode
ignores it. Editor: a "Start a new page" checkbox on a question in a set.

### The student's own answers as sources (item 4, P-2) — renderer

A set may list questions **of the same test** whose answers are shown as
extra tabs of its source pane: `answer_sources: [{ item_id, label }]` on the
set (both bundles; ≤ 4; each must be an essay or short text in the same
assessment; import remaps the ids). The tab shows the student's current
answer: the renderer reads the live value of that question's field when the
tab opens, so a page-2 edit shows on page 3 in the same sitting.

v1 is **read-only** (P-2 allows it): an editable copy needs a second view of
one answer kept in sync with two autosaves, which the renderer has no channel
for today. A tab that has nothing yet says "Nothing written yet."

This is not E12 (`docs/e12-per-student-stimulus-design.md`): E12 reads
another test's saved answer once, at join.

### Instructions page (item 2, P-1) — renderer + migration

`assessments.instructions` (text, default `''`; a migration numbered after
PR #282's 0077). Both bundles carry `instructions` when non-empty. In paged
mode the renderer's first page is "Before you begin" with the text (stem
content rules: bold, italics, line breaks); in scroll mode it sits above the
first question. Editor: a field on the Settings tab. Shown in the preview.

### Older renderers

Every new field is optional. A renderer that predates it ignores it: no
instructions page, no page break, no answer tabs; the test still works. So
no version floor and no refusal; the deploy re-signs the renderer.

## Slices

1. Unscored questions (server, editor, export/import). Tests first on the
   points and queue rules.
2. Page break + answer sources (schema, editor, export/import, delivery,
   preview bundle, renderer, JSC harness tests, manual-check rows).
3. Instructions page (migration, settings, bundles, renderer, tests).
4. Content: the four U.S. History tests re-cut to the new flow
   (instructions, planning and notes unscored on page 2, final on page 3
   with "My planning" and "My source notes" tabs).

## Progress

- Item 1 (content): applied on production 2026-12-01 (see slice 4 for the rest).
- Slice 1 BUILT 2026-12-01 (branch `feat/cba-page-flow`): `config.unscored`
  on essays (API refuses it with a rubric or ai / hybrid; the import drops
  the flag instead), worth 0 (`isUnscoredItem`, `itemMaxPoints`), a
  `no_points` results cell left out of totals, `unscored_count`, analytics,
  feedback, the evidence pack and the work packet's score boxes; skipped by
  the review queue; manual and change score refuse it (409 `item_unscored`);
  the editor's "Unscored" checkbox hides rubric, method and Points. Tests:
  `design-tool/test/unscored-items.test.ts`. Not hand-checked in a browser.
