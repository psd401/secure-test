import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import type {
  DrawingCanvas,
  FillBlankBlank,
  HotspotRegion,
  ItemResponse,
  MatchPair,
  Rubric,
  ScoringMethod,
  SequenceEntry,
  StimulusGraph,
  GraphBoard,
  GraphKey,
  TableCellKeys,
  TableColumn,
  TableRow,
} from "@secure-test/schema";

export const assessments = pgTable(
  "assessments",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    owner_sub: text("owner_sub").notNull(),
    // Access slice 2 (docs/access-model-design.md, D-2): the owner's verified
    // email, lowercased — the key a `teacher`-scoped grant resolves through.
    // `access_grants` is keyed on EMAIL on purpose (a substitute may never have
    // signed in when the grant is made, and the roster's own key is email), but
    // an assessment carried only `owner_sub`, and there is no staff table to
    // map one to the other. So the owner's email is denormalised here, exactly
    // as `test_sessions.owner_email` already denormalises it for the roster
    // join. Written on create / import / duplicate / share-accept from the
    // session; backfilled from `test_sessions.owner_email` where a sitting
    // existed. NULL on a row whose owner has not touched it since, which means
    // a teacher-scope grant does not resolve for it — stated in the note.
    owner_email: text("owner_email"),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    time_limit_seconds: integer("time_limit_seconds"),
    // Working-time clock (docs/working-time-clock-design.md, D1): how a timed
    // test's limit is counted. `working` = time spent in the test, across
    // sessions (paused between them); `wall` = the original clock-time rule,
    // `started_at + time_limit_seconds`. Read only when the limit is > 0.
    // Q1: existing timed tests moved to `working` at the migration.
    time_limit_mode: text("time_limit_mode").notNull().default("working"),
    allow_llm_authoring: boolean("allow_llm_authoring").notNull().default(false),
    // Slice 69: may a student cut, copy or paste during this assessment?
    //
    // ONE flag, not separate copy and paste. The two are asked about together
    // in practice — a teacher deciding whether this test is a closed exercise
    // decides it for both — and two switches would mostly generate a
    // combination nobody wants (paste allowed, copy forbidden) plus a support
    // question about which one they set.
    //
    // Defaults to false: a secure-testing browser that permits the clipboard
    // unless told otherwise has the default backwards.
    allow_clipboard: boolean("allow_clipboard").notNull().default(false),
    allowed_accommodations: jsonb("allowed_accommodations")
      .notNull()
      .default(sql`'[]'::jsonb`),
    // construct_altering is always a SUBSET of allowed_accommodations.
    // Postgres jsonb-array subset CHECKs are clunky; the invariant is
    // enforced in the API layer (lib/api/assessments.ts).
    construct_altering: jsonb("construct_altering")
      .notNull()
      .default(sql`'[]'::jsonb`),
    // U-18 (docs/coteach-and-section-accommodations-design.md): per class
    // period — `{ "<section_ps_id>": { allowed: string[] | null, grants:
    // [{ tool_id, value }] } }`. `allowed: null` = use the list above.
    // Shape and invariants in lib/accommodations/sections.ts. Not carried by
    // the export bundle; Duplicate copies it whole and a Share copy keeps the
    // recipient's own periods (U-20 slice 2, reversing 13.10).
    section_accommodations: jsonb("section_accommodations")
      .$type<Record<string, { allowed: string[] | null; grants: { tool_id: string; value: string }[] }>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("draft"),
    // Slice 63: who assigned this assessment, which decides whether a teacher's
    // per-student accommodation override may exceed the assessment's allowed
    // list. A teacher owns the construct decision on their own assessment; on
    // one handed down by the school or district they do not.
    //
    // Defaults to "teacher" because that is what every assessment is today —
    // nothing sets school or district yet, since no assignment flow exists.
    // Deliberately NOT settable through the authoring API: a teacher marking a
    // district assessment as their own would be marking away the very
    // constraint this column exists to impose.
    assigned_scope: text("assigned_scope").notNull().default("teacher"),
    // Competency assessments (docs/competency-assessment-design.md, slice 1):
    // the pass rule — the minimum points every rubric criterion of the final
    // response must reach for a Pass (3 on every OSPI task). Null = not a
    // competency assessment. Set only by Assessment staff through
    // `PUT /api/assessments/:id/competency`, which also sets `assigned_scope`
    // to "district"; like that column, not settable through the authoring API.
    competency_pass_min_points: doublePrecision("competency_pass_min_points"),
    // Client paging (docs/client-paging-design.md, D-1): how students move
    // through the test — "scroll" (one page, the default and what every
    // assessment authored before this column was) or "paged" (one question
    // at a time in the client). Rides the delivery bundle only as "paged".
    student_layout: text("student_layout").notNull().default("scroll"),
    // Archive (docs/archive-and-delete-design.md, D-2/D-3): null = live.
    // A timestamp rather than a boolean so a list can say "Archived 12 Sep"
    // and a later retention sweep has something to sort on. Archiving is NOT
    // a status change — a published assessment stays published while
    // archived, so unarchiving restores it exactly.
    archived_at: timestamp("archived_at", { withTimezone: true }),
    // Instant feedback at hand-in (docs/instant-feedback-design.md, D-1): what
    // a student sees right after THEIR OWN hand-in — nothing (`off`, the
    // default and every assessment authored before the column), the
    // auto-scored total (`score`), the total plus a per-question right / wrong
    // list (`right_wrong`), or that plus the key for each missed question
    // (`answers`). Changeable while Published (a settings-only PATCH).
    student_feedback: text("student_feedback").notNull().default("off"),
    // D-4: at the `answers` level, when the key may reach a student —
    // `on_release` (the default: only after the teacher presses Release
    // answers) or `at_hand_in`. Ignored at every other level.
    answers_release: text("answers_release").notNull().default("on_release"),
    // D-4: stamped once by `POST /api/assessments/[id]/release-answers`; null
    // = not released. Never carried by export / duplicate (a copy starts
    // unreleased).
    answers_released_at: timestamp("answers_released_at", { withTimezone: true }),
    // Passage highlighting (docs/passage-highlighting-design.md): may students
    // mark text in stimulus passages and sources? Page memory only on the
    // client — nothing is stored or shown to the teacher. Reaches the delivery
    // bundle only for a client reporting 2.0+ (lib/items/clientSupport.ts).
    // Changeable while Published (requireDraft.ts, isFeedbackSettingsOnlyPatch).
    allow_highlighting: boolean("allow_highlighting").notNull().default(false),
    // Graphing calculator (docs/graphing-calculator-design.md D-6 / D-7): the
    // calculator every student gets on this test — "none" (the default and
    // every test before the column), "four_function", "scientific" or
    // "graphing" — and its configuration ("full" or the Washington
    // state-test "state_wa"). Part of what the test measures, so locked once
    // Published like the layout; reaches the delivery bundle only when not
    // "none", and the delivery route refuses it to a client older than 2.0.
    calculator_mode: text("calculator_mode").notNull().default("none"),
    calculator_preset: text("calculator_preset").notNull().default("full"),
    // CBA page flow (P-1): the test-level "Before you begin" text a student
    // reads before the first question — paged mode's first page, scroll
    // mode's opening section. Stem content rules (bold, italics, line breaks,
    // KaTeX). "" = none, and every test before the column. Student-facing, so
    // locked once Published like every other piece of content; rides both
    // bundles only when non-empty.
    instructions: text("instructions").notNull().default(""),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    ownerSubIdx: index("assessments_owner_sub_idx").on(t.owner_sub),
    // Access slice 2: the list query's teacher-scope arm is
    // `owner_email IN (<granting teachers>)`.
    ownerEmailIdx: index("assessments_owner_email_idx").on(t.owner_email),
    assignedScopeCheck: check(
      "assessments_assigned_scope_check",
      sql`assigned_scope IN ('teacher', 'school', 'district')`,
    ),
    competencyPassMinCheck: check(
      "assessments_competency_pass_min_check",
      sql`competency_pass_min_points IS NULL OR competency_pass_min_points >= 0`,
    ),
    timeLimitModeCheck: check(
      "assessments_time_limit_mode_check",
      sql`time_limit_mode IN ('working', 'wall')`,
    ),
    studentLayoutCheck: check(
      "assessments_student_layout_check",
      sql`student_layout IN ('scroll', 'paged')`,
    ),
    calculatorModeCheck: check(
      "assessments_calculator_mode_check",
      sql`calculator_mode IN ('none', 'four_function', 'scientific', 'graphing')`,
    ),
    calculatorPresetCheck: check(
      "assessments_calculator_preset_check",
      sql`calculator_preset IN ('full', 'state_wa')`,
    ),
    studentFeedbackCheck: check(
      "assessments_student_feedback_check",
      sql`student_feedback IN ('off', 'score', 'right_wrong', 'answers')`,
    ),
    answersReleaseCheck: check(
      "assessments_answers_release_check",
      sql`answers_release IN ('at_hand_in', 'on_release')`,
    ),
  }),
);

// Instant feedback (docs/instant-feedback-design.md): the closed sets the two
// columns above CHECK against, shared with the PATCH body's Zod enums.
export const STUDENT_FEEDBACK_LEVELS = ["off", "score", "right_wrong", "answers"] as const;
export type StudentFeedbackLevel = (typeof STUDENT_FEEDBACK_LEVELS)[number];
export const ANSWERS_RELEASE_MODES = ["at_hand_in", "on_release"] as const;

/** Working-time clock (D1): `assessments.time_limit_mode`'s values. */
export const TIME_LIMIT_MODES = ["working", "wall"] as const;
export type TimeLimitMode = (typeof TIME_LIMIT_MODES)[number];
export type AnswersReleaseMode = (typeof ANSWERS_RELEASE_MODES)[number];

export const ASSIGNED_SCOPES = ["teacher", "school", "district"] as const;
export type AssignedScope = (typeof ASSIGNED_SCOPES)[number];

export const ITEM_TYPES = [
  "multiple_choice_single",
  "multiple_choice_multi",
  "short_text",
  "essay",
  "match",
  "order",
  "hotspot",
  "drawing_upload",
  "table",
  "fill_blank",
  // Graphing calculator D-9: objects placed on a snapped grid, auto-scored.
  "graph",
] as const;

export type ItemType = (typeof ITEM_TYPES)[number];

// Slice 32: per-item type-specific extras, stored in the items.config jsonb
// bag. Sparse and evolving — essay's authoring metadata + slice 33's rubric.
// Integrity is enforced at the write boundary (lib/api/items.ts validates
// which keys may be persisted), not by the column itself. The jsonb column
// needs no migration to gain `rubric` — only this TS shape changes.
export type ItemConfig = {
  max_word_count?: number;
  placeholder?: string;
  // RT slice 1 (docs/rich-text-essay-design.md, D-1): essay only — students
  // may format their answer. Stored only when true.
  rich_text?: boolean;
  // U-22: essay only — show a running word count without a maximum. Stored
  // only when true.
  show_word_count?: boolean;
  // P-3 (docs/cba-page-flow-design.md): essay only — a planning or notes
  // question worth no points that never enters the scoring queue
  // (isUnscoredItem in lib/scoring/maxPoints.ts). Stored only when true;
  // never alongside a rubric or an ai / hybrid scoring method.
  unscored?: boolean;
  // Graphing calculator (D-7): any type — the test's calculator is hidden on
  // this question's page (paged layout). Stored only when true.
  no_calculator?: boolean;
  // CBA page flow: any type — in paged mode this question starts a new page
  // inside its inline / side_by_side set. Stored only when true; ignored on
  // a set's first question and on a question in no set.
  page_break_before?: boolean;
  // Stimulus graph (graphing calculator D-8): any type, a teacher-authored
  // graph shown with the question. Validated at the write boundary by
  // StimulusGraphSchema; stored only when present.
  graph?: StimulusGraph;
  // Graph answer (D-9), graph items only: the board the student places
  // objects on, and the key (stored only when set — an answer key, so it
  // never reaches the delivery bundle).
  graph_board?: GraphBoard;
  graph_key?: GraphKey;
  rubric?: Rubric;
  // Rubric library slice 3 (D-4): the `rubrics` row this item's rubric was
  // COPIED from, if any. Editor metadata only — `rubric` above stays the
  // authoritative copy, and nothing downstream (scoring, delivery bundle,
  // export) reads this. Cleared when the teacher edits the rubric by hand
  // (detach) or when the library row is deleted.
  rubric_id?: string;
  // Slice 47: match items — the pair list IS the answer key (left belongs
  // with its own right; pair ids unique, enforced at the write boundary).
  pairs?: MatchPair[];
  // Slice 48: order items — entries in their correct order (the answer
  // key); entry ids unique, enforced at the write boundary.
  sequence?: SequenceEntry[];
  // Slice 49: hotspot items — image asset + normalized 0-1 regions;
  // correct_region_ids is the key. All optional: a hotspot may be a draft
  // (unconfigured = unscorable) while the teacher draws regions.
  image_asset_id?: string | null;
  regions?: HotspotRegion[];
  correct_region_ids?: string[];
  // Slice 50: drawing_upload (authoring-only) — optional reference image
  // + optional canvas dimensions the student client will enforce.
  prompt_asset_id?: string | null;
  canvas?: DrawingCanvas | null;
  // E3 slice 1: table items — the header row, the labelled rows, an optional
  // caption for the label column, and the expected text per keyed cell
  // (row id → column id → text). cell_keys IS the answer key and is the one
  // field the delivery bundle drops; absent = keyless draft (unscorable).
  columns?: TableColumn[];
  rows?: TableRow[];
  corner?: string;
  cell_keys?: TableCellKeys;
  // FB slice 1 (docs/fill-in-blank-design.md): fill_blank items — one entry
  // per `[[<id>]]` marker in the stem. A dropdown's `correct_option_id` and a
  // typed blank's `keys` / `exact_form` ARE the answer key and are what the
  // delivery bundle drops; a blank without them is a keyless draft blank.
  blanks?: FillBlankBlank[];
  // Numeric equivalence (2026-09-15, docs/math-entry-design.md §Follow-ups):
  // short_text only. Absent / false = a numeric answer is compared to a
  // numeric key BY VALUE (`1/2` ≡ `0.5`); true = the old exact folded
  // comparison, for tasks where the form IS the answer ("in lowest terms").
  // Stored only when true, so every existing row and export stays byte-stable.
  exact_form?: boolean;
  // Slice 36: how the item is scored. Absent = type default (MC/short_text
  // → auto, essay → human; see effectiveScoringMethod in lib/api/items.ts).
  // Stored only when the teacher picked explicitly, so older rows/bundles
  // stay byte-stable.
  scoring_method?: ScoringMethod;
};

// E5 slice 1 (docs/stimulus-design.md, decisions 2026-09-01): an item set is
// one stimulus — a passage, a figure, a data table — shared by one or more
// items. "Sets of one" are the per-item case, so there is no separate
// per-item stimulus field. The set has NO position of its own: its items
// must be contiguous in `items.position` order and the set sits where its
// first item sits (the reorder route refuses an order that splits a set).
// An empty set is deleted by whichever route removed its last item.
// `stimulus_text` follows the stem's content rules — KaTeX (ADR 0009) and
// `![alt](asset:uuid)` refs (ADR 0010) — and is student-facing by definition
// (it ships in the delivery bundle). `layout`: 'inline' renders the stimulus
// once above its group; 'own_page' gives it a page of its own on the client
// and a page break in print.
// Multi-source stimulus slice 2 (docs/multi-source-stimulus-design.md, D-2):
// 'side_by_side' shows the sources beside the question on the client and
// prints like 'own_page'. The teacher picks it; it is never inferred.
export const ITEM_SET_LAYOUTS = ["inline", "own_page", "side_by_side"] as const;
export type ItemSetLayout = (typeof ITEM_SET_LAYOUTS)[number];

// Multi-source stimulus slice 2 (D-1): the labelled sources of a set, in
// order, as a JSON column rather than a child table — a source has no
// identity outside its set and nothing ever references one. `stimulus_text`
// stays and reads as the introduction above them.
export type StimulusSourceRow = { label: string; text: string };
// CBA page flow: a question of the same assessment (essay or short text)
// whose answer the student sees as an extra tab of the set's source pane.
export type AnswerSourceRow = { item_id: string; label: string };

export const item_sets = pgTable(
  "item_sets",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    assessment_id: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    stimulus_text: text("stimulus_text").notNull().default(""),
    // Multi-source stimulus slice 2: ordered {label, text} entries; bounds
    // (label 1–80, text 20 000, at most 12) live at the write boundary in
    // lib/api/itemSets.ts, same posture as stimulus_text's own bound.
    sources: jsonb("sources").$type<StimulusSourceRow[]>().notNull().default(sql`'[]'::jsonb`),
    // CBA page flow (migration 0078): ordered {item_id, label} entries, at
    // most 4. Validated at the write boundary (lib/api/itemSets.ts: same
    // assessment, essay or short text). No foreign key — a deleted or retyped
    // question is dropped when the bundles are built (itemSetsBundle.ts).
    answer_sources: jsonb("answer_sources").$type<AnswerSourceRow[]>().notNull().default(sql`'[]'::jsonb`),
    layout: text("layout").notNull().default("inline"),
    // E12 slice 1 (docs/e12-per-student-stimulus-design.md): an essay or
    // short-text question in ANOTHER assessment of the same owner whose
    // saved answer each student sees as this stimulus. Resolved per student
    // at delivery; nothing per student is stored here. Null = a plain
    // stimulus. Set null when the source question is deleted.
    // `AnyPgColumn` breaks the items ⇄ item_sets type cycle (items already
    // references item_sets.id) — drizzle's documented remedy.
    source_item_id: uuid("source_item_id").references((): AnyPgColumn => items.id, { onDelete: "set null" }),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    assessmentIdIdx: index("item_sets_assessment_id_idx").on(t.assessment_id),
    layoutCheck: check(
      "item_sets_layout_check",
      sql`${t.layout} in ('inline', 'own_page', 'side_by_side')`,
    ),
  }),
);

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    assessment_id: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    // E5 slice 1: the set this item belongs to, if any. SET NULL on delete
    // so deleting a set frees its items rather than deleting them.
    item_set_id: uuid("item_set_id").references(() => item_sets.id, {
      onDelete: "set null",
    }),
    position: integer("position").notNull(),
    type: text("type").notNull(),
    stem: text("stem").notNull(),
    choices: jsonb("choices").notNull().default(sql`'[]'::jsonb`),
    correct_choice_ids: jsonb("correct_choice_ids")
      .notNull()
      .default(sql`'[]'::jsonb`),
    correct_answer: text("correct_answer"),
    // Type-specific extras (slice 32). Empty {} for MC/short_text; essay
    // stores { max_word_count?, placeholder? }. Typed so app code can't read
    // it as untyped `any`.
    config: jsonb("config")
      .$type<ItemConfig>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    // BG slice 2 (docs/batch-item-generation-design.md, D-1): optional
    // standards tags — `scheme:code` for a catalog pick, anything else is a
    // teacher's own designation. ≤ 10, ≤ 80 chars each (lib/api/items.ts).
    // Teacher bundle only; the delivery bundle never carries them.
    standards: jsonb("standards")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    // B1 (docs/point-weighting-design.md): what the teacher says this
    // question is worth. NULL = its natural maximum (lib/scoring/weight.ts),
    // so every item written before B1 keeps its numbers. D5: > 0, <= 100,
    // up to 2 decimals (the 2-decimal rule is the API's).
    points: doublePrecision("points"),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    assessmentIdIdx: index("items_assessment_id_idx").on(t.assessment_id),
    pointsRange: check(
      "items_points_range",
      sql`points IS NULL OR (points > 0 AND points <= 100)`,
    ),
    positionUnq: unique("items_assessment_position_unq").on(
      t.assessment_id,
      t.position,
    ),
  }),
);

export const assets = pgTable(
  "assets",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    owner_sub: text("owner_sub").notNull(),
    content_type: text("content_type").notNull(),
    size_bytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    storage_provider: text("storage_provider").notNull(),
    storage_key: text("storage_key").notNull(),
    original_filename: text("original_filename"),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    assetsOwnerSubIdx: index("assets_owner_sub_idx").on(t.owner_sub),
    assetsOwnerSha256Unq: unique("assets_owner_sub_sha256_unq").on(
      t.owner_sub,
      t.sha256,
    ),
  }),
);

// Slice 23a: per-teacher student roster + per-(student, subject)
// accommodation rows. Imported from TIDE xlsx (canonical for its own
// bundle) and editable by the teacher; manual rows are a separate
// origin. See `lib/accommodations/tideCatalog.ts` for the TIDE→catalog
// mapping and `lib/api/students.ts` for the merge semantics.

export const TIDE_SUBJECTS = [
  "ELA-CAT",
  "ELA-PT",
  "Mathematics",
  "Science",
] as const;
export type TideSubject = (typeof TIDE_SUBJECTS)[number];

export const ACCOMMODATION_SOURCES = [
  "tide_import",
  "tide_then_edited",
  "manual",
] as const;
export type AccommodationSource = (typeof ACCOMMODATION_SOURCES)[number];

export const students = pgTable(
  "students",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    owner_sub: text("owner_sub").notNull(),
    // Slice 78: nullable. A student who joins from the warehouse roster
    // before the SSID column exists there (ADR 0017 "Depends on" #1) still
    // needs an accommodations row to sit the test; it is keyed by
    // roster_ps_id until TIDE and the roster can be joined on SSID.
    ssid: text("ssid"),
    // Slice 78: the bridge from this per-teacher accommodations overlay to
    // roster_students.ps_id. Bound on the student's first admitted join —
    // by SSID when the row came from TIDE, or created outright when it did
    // not exist. Plain text, no FK: a roster row being deactivated must not
    // touch a teacher's accommodations.
    roster_ps_id: text("roster_ps_id"),
    name: text("name").notNull().default(""),
    grade: text("grade"),
    school: text("school"),
    // Practice sittings (docs/practice-sitting-design.md, D-1/D-3): set only
    // on the overlay row a STAFF member sits a practice attempt under — the
    // practising teacher's sub. No roster binding, no SSID: the row exists so
    // `attempts.student_id` has something to point at. Null on every real
    // student's row. Every class reader of the overlay (the Students page,
    // `GET /api/students`) filters these out (D-4).
    practice_for_sub: text("practice_for_sub"),
    // U-17 (docs/coteach-and-section-accommodations-design.md, 13.3): the
    // overlay owner's email, lowercased. Grants and the roster know a
    // co-teacher by EMAIL, overlay rows by SUB, and nothing else maps one to
    // the other. Stamped at staff sign-in and on staff-made inserts;
    // backfilled by migration 0056. Null until the owner next signs in.
    owner_email: text("owner_email"),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    ownerSubIdx: index("students_owner_sub_idx").on(t.owner_sub),
    ownerEmailIdx: index("students_owner_email_idx").on(t.owner_email),
    ownerSsidUnq: unique("students_owner_sub_ssid_unq").on(
      t.owner_sub,
      t.ssid,
    ),
    // One overlay row per (teacher, roster student): two rows under one
    // teacher claiming the same child would make which row a login resolves
    // to depend on row order. NULLs are distinct, so TIDE rows that have not
    // been bound yet coexist. (Slice 59's ClassLink bridge — the
    // classlink_sourced_id column and its unique — was retired in slice 81.)
    ownerRosterUnq: unique("students_owner_sub_roster_ps_id_unq").on(
      t.owner_sub,
      t.roster_ps_id,
    ),
    // Practice (D-3): one practice row per (assessment owner, practising
    // teacher). NULLs are distinct, so every real student's row coexists.
    ownerPracticeUnq: unique("students_owner_sub_practice_for_sub_unq").on(
      t.owner_sub,
      t.practice_for_sub,
    ),
  }),
);

export const student_accommodations = pgTable(
  "student_accommodations",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    student_id: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    subject: text("subject").notNull(),
    tool_id: text("tool_id").notNull(),
    value: text("value").notNull(),
    // CHECK constraint enforces the source enum so a misbehaving
    // direct-DB writer can't insert an unknown source.
    source: text("source").notNull(),
    tide_code: text("tide_code"),
    // UX pass 2 slice 5 (P2-5): the TIDE code the teacher decided AGAINST
    // via "Keep mine". While it equals tide_code the diff stays decided;
    // a new TIDE assertion (different code) raises the diff again. Cleared
    // by a teacher edit and by accept-tide.
    kept_against_tide_code: text("kept_against_tide_code"),
    last_imported_at: timestamp("last_imported_at", { withTimezone: true }),
    edited_at: timestamp("edited_at", { withTimezone: true }),
    // Soft-removed rows are kept forever in MVP (audit trail). Excluded
    // from the partial unique index + default list views.
    removed_at: timestamp("removed_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    studentIdIdx: index("student_accommodations_student_id_idx").on(
      t.student_id,
    ),
    // Partial unique: only enforce uniqueness on live rows. Soft-deleted
    // rows do NOT block a re-insert of the same (subject, tool) — a
    // student can be re-granted an accommodation that was previously
    // removed.
    liveTripleUnq: uniqueIndex("student_accommodations_live_triple_unq")
      .on(t.student_id, t.subject, t.tool_id)
      .where(sql`removed_at IS NULL`),
    sourceCheck: check(
      "student_accommodations_source_check",
      sql`source IN ('tide_import', 'tide_then_edited', 'manual')`,
    ),
  }),
);

// Slice 23b: per-assessment override of a student's roster-level
// accommodation. Lets a teacher grant or suppress one tool for one
// student on one assessment without mutating the student's baseline.
// The (assessment, student, tool) triple is unique — exactly one
// override per slot.
export const assessment_student_overrides = pgTable(
  "assessment_student_overrides",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    assessment_id: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    student_id: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    tool_id: text("tool_id").notNull(),
    value: text("value").notNull(),
    created_by_sub: text("created_by_sub").notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    assessmentIdIdx: index("assessment_student_overrides_assessment_id_idx").on(
      t.assessment_id,
    ),
    tripleUnq: unique("assessment_student_overrides_triple_unq").on(
      t.assessment_id,
      t.student_id,
      t.tool_id,
    ),
  }),
);

// Slice 28: safeguarding telemetry. One row per guardrail check (input
// or output) performed around an AI call. Written only when
// GUARDRAIL_PROVIDER is enabled (default "off" writes nothing). The
// admin review page (slice 30, tabled until an admin role exists — roles are
// staff/student by email domain since slice 77) reads from here. owner_sub is the teacher who triggered the
// AI call; CHECK constraints pin the surface/stage/action enums so a
// direct-DB writer can't insert an unknown value.

export const GUARDRAIL_SURFACES = [
  "item-gen",
  "math-translate",
  // Slice 38: AI essay scoring — checks the student's essay text (input)
  // and the model's rationale (output).
  "essay-score",
  // Slice 42: PDF item import — checks the extracted PDF text (input) and
  // the proposed item stems (output).
  "pdf-import",
  // Rubric upload slice 1 (docs/rubric-upload-design.md): rubric extraction
  // — checks the pasted / decoded rubric text (input; skipped on the
  // PDF/DOCX document path, as pdf-import does for scans) and the proposed
  // criterion names + descriptors (output).
  "rubric-extract",
  // BG slice 5 (docs/batch-item-generation-design.md D-2): "Suggest standards"
  // — checks the pasted unit list (input) and the suggestions' reasons (output).
  "tag-suggest",
  // Class insights slice 2 (docs/class-insights-design.md): the class report.
  // OUTPUT only — the input is the server-built evidence pack (no teacher or
  // student free text), so no input check runs; the output check reads the
  // filled claim text, pseudonyms and all, never a name. Slice 4's chat adds
  // an INPUT check (enforced) on the teacher's pseudonymized message and the
  // same output check on the filled reply.
  "class-insights",
] as const;
export type GuardrailSurfaceValue = (typeof GUARDRAIL_SURFACES)[number];

export const GUARDRAIL_STAGES = ["input", "output"] as const;
export const GUARDRAIL_ACTIONS = ["allow", "block"] as const;

export const guardrail_events = pgTable(
  "guardrail_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    owner_sub: text("owner_sub").notNull(),
    surface: text("surface").notNull(),
    stage: text("stage").notNull(),
    action: text("action").notNull(),
    provider_id: text("provider_id").notNull(),
    // REDACTION CONTRACT (phase-1-2 review, finding B4): `detail` on a
    // finding is a policy/category label, never the matched substring. PII
    // findings carry the Bedrock entity category (US_SOCIAL_SECURITY_NUMBER),
    // not the SSN. `redactFindings` in lib/safeguarding/guard.ts enforces this
    // at the single write path, so a provider that regresses cannot leak a
    // match into this column.
    findings: jsonb("findings").notNull().default(sql`'[]'::jsonb`),
    // Truncated copy of the text that was checked — enough context for
    // an admin to triage, capped in the wrapper so we never persist a
    // full prompt/response. Suppressed entirely (replaced with a marker) when
    // the check produced a sensitive finding: a PII block means the text
    // contains PII, so a 500-char window of it would defeat the filter.
    //
    // RETENTION: rows are never expired today. Before any production deploy,
    // add a retention sweep — this table is student/teacher-adjacent content.
    text_snippet: text("text_snippet").notNull().default(""),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    ownerSubIdx: index("guardrail_events_owner_sub_idx").on(t.owner_sub),
    createdAtIdx: index("guardrail_events_created_at_idx").on(t.created_at),
    surfaceCheck: check(
      "guardrail_events_surface_check",
      sql`surface IN ('item-gen', 'math-translate', 'essay-score', 'pdf-import', 'rubric-extract', 'tag-suggest', 'class-insights')`,
    ),
    stageCheck: check(
      "guardrail_events_stage_check",
      sql`stage IN ('input', 'output')`,
    ),
    actionCheck: check(
      "guardrail_events_action_check",
      // 'flag' (2026-09-25): an input check that found something but was
      // configured to record rather than block — essay scoring, where the
      // checked text is the student's own work (runGuarded inputMode).
      sql`action IN ('allow', 'block', 'flag')`,
    ),
  }),
);

// Slice 35: attempts + responses — the data foundation for Phase 3 scoring
// (docs/phase-3-slices.md). One `attempts` row per (assessment, student)
// sitting — deliberately NOT unique on that pair, so re-sittings are
// representable; consumers order by started_at. One `responses` row per
// answered item; an unanswered item has no row. `response.type` must equal
// the answered item's `type` — enforced at the write boundary (the seed lib
// today; scoring reads and the future ingest API check it too).
//
// Written by the student plane since slice 61 (app/api/attempts); the
// dev-only seed script (scripts/seed-attempts.ts) predates it and remains.

export const ATTEMPT_STATUSES = ["in_progress", "submitted"] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

// Slice 60: a test SESSION is one teacher-created sitting of one assessment —
// the thing a student joins with a code. Codes belong to the sitting, not to
// the assessment, so the same assessment run by two teachers (or by one teacher
// in two periods) has two codes and two independently closable sittings.
//
// Auto-expiring: `expires_at` is required, so a sitting cannot be left open
// forever by a teacher who forgot to close it. Redemption checks BOTH status
// and expiry — a sitting past its expiry is closed for joining even if nobody
// has flipped its status yet.

export const TEST_SESSION_STATUSES = ["open", "closed"] as const;
export type TestSessionStatus = (typeof TEST_SESSION_STATUSES)[number];

// Practice sittings (docs/practice-sitting-design.md, D-1): a `practice`
// sitting admits exactly one principal — the staff member named by
// `practice_for_sub` — and never a student. Every existing row is `class`.
export const TEST_SESSION_KINDS = ["class", "practice"] as const;
export type TestSessionKind = (typeof TEST_SESSION_KINDS)[number];

export const test_sessions = pgTable(
  "test_sessions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    assessment_id: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    // Denormalised from the assessment so redemption can scope the roster
    // lookup and a teacher can list their sittings without a join. Set once at
    // create time from the assessment row; never edited.
    owner_sub: text("owner_sub").notNull(),
    // Slice 78: the owner's verified email at create time — the join to
    // roster_section_teachers.teacher_email that decides which students may
    // join. Null on sittings created before slice 78; those admit only an
    // explicit list.
    owner_email: text("owner_email"),
    // Slice 78 scope. Both null = any section the owner actively teaches.
    // section_ps_id = that one section (slice 79's "a picked section").
    // student_ps_ids = exactly these roster students, no section check.
    section_ps_id: text("section_ps_id"),
    student_ps_ids: jsonb("student_ps_ids").$type<string[]>(),
    // Access slice 2 (docs/access-model-design.md, D-5): who pressed the
    // button, as distinct from whose sitting it is. For a substitute running a
    // `teacher`-scoped grant the two differ — `owner_sub` stays the teacher's
    // so the sitting is still theirs after the sub leaves, and this records the
    // sub. Audit only; nothing authorizes on it. Null on every sitting created
    // before the column, and on a sitting whose owner created it themselves is
    // simply equal to `owner_sub`.
    created_by_sub: text("created_by_sub"),
    // Practice sittings (docs/practice-sitting-design.md, D-1/D-2): `class`
    // for every sitting a teacher runs for students; `practice` for one a
    // staff member starts for themselves ("Practice on my Mac"). A practice
    // sitting carries the practising staff member's (effective) sub in
    // `practice_for_sub` and no section or student list — the CHECK below
    // holds the three together.
    kind: text("kind").notNull().default("class"),
    practice_for_sub: text("practice_for_sub"),
    code: text("code").notNull(),
    status: text("status").notNull().default("open"),
    expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
    // Archive (docs/archive-and-delete-design.md, D-2): null = live. Hides a
    // finished sitting from the Test sessions tab without deleting it —
    // attendance and the monitor's history keep working on an archived row.
    archived_at: timestamp("archived_at", { withTimezone: true }),
    // Remove time limit (2026-09-24): the teacher pressed "No time limit" for
    // the WHOLE sitting. Every in-progress attempt on it was flagged at that
    // moment (`attempts.time_limit_removed`); this column exists for the
    // students who join LATER — the join path copies it onto their attempt.
    // A later whole-sitting "New deadline" clears it, so later joiners go back
    // to the assessment's own limit. A "selected students" adjustment never
    // touches it. False on every other row.
    time_limit_removed: boolean("time_limit_removed").notNull().default(false),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    assessmentIdIdx: index("test_sessions_assessment_id_idx").on(t.assessment_id),
    ownerSubIdx: index("test_sessions_owner_sub_idx").on(t.owner_sub),
    // A code identifies at most one JOINABLE sitting at a time. Partial on
    // status so a code is released for reuse once its sitting is closed —
    // teachers reuse short codes, and holding every code ever issued would be a
    // needless constraint. Expiry cannot live in the predicate (now() is not
    // immutable), so an expired-but-unclosed sitting keeps its code until it is
    // closed; the create path sweeps those first.
    openCodeUnq: uniqueIndex("test_sessions_open_code_unq")
      .on(t.code)
      .where(sql`status = 'open'`),
    statusCheck: check(
      "test_sessions_status_check",
      sql`status IN ('open', 'closed')`,
    ),
    kindCheck: check(
      "test_sessions_kind_check",
      sql`kind IN ('class', 'practice')`,
    ),
    // D-1: a practice sitting names its one principal and nothing else; a
    // class sitting never names one.
    practiceCheck: check(
      "test_sessions_practice_check",
      sql`(kind = 'practice') = (practice_for_sub IS NOT NULL) AND (kind = 'class' OR (section_ps_id IS NULL AND student_ps_ids IS NULL))`,
    ),
  }),
);

export const attempts = pgTable(
  "attempts",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    assessment_id: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    student_id: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    // Slice 61: the sitting this attempt was last joined through — finding
    // 8.2 (2026-08-28) rebinds an in-progress attempt when the student rejoins
    // the assessment through a new sitting; no history of the original is
    // kept. Nullable because
    // attempts predate sittings (the dev seeder makes them without one) and
    // because deleting a sitting should not delete a student's work — hence
    // SET NULL rather than CASCADE.
    test_session_id: uuid("test_session_id").references(() => test_sessions.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("in_progress"),
    started_at: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // Set when status flips to 'submitted'; null while in progress.
    submitted_at: timestamp("submitted_at", { withTimezone: true }),
    // Time limit / unfinished attempts (docs/time-limit-and-unfinished-attempts-design.md):
    // WHO handed this attempt in. Null means the student did it themselves —
    // which is every row that predates this column, and the overwhelming
    // majority afterwards. A staff `sub` means a teacher forced the
    // submission through POST /api/attempts/[attemptId]/hand-in, and the
    // results surfaces say so beside `submitted_at`.
    submitted_by_sub: text("submitted_by_sub"),
    // Teacher-granted extra time (docs/time-limit-and-unfinished-attempts-design.md,
    // the "add 10 minutes" the original note deliberately left out of scope).
    //
    // An ABSOLUTE instant, not a number of extra seconds, and it REPLACES
    // `started_at + time_limit_seconds` rather than adding to it: a teacher
    // deciding "this student finishes at 10:45" is making a statement about
    // the clock on the wall, and storing the wall-clock answer means no
    // consumer has to re-derive it from a limit that may itself change
    // afterwards. `deadlineFor` reads it first and returns it whatever the
    // assessment's limit says — so an override on an assessment with NO time
    // limit imposes one, which is what a teacher telling one student "you
    // have until 10:45" means.
    //
    // Null on every row that has not been extended (the overwhelming
    // majority) = no override, the limit rules.
    //
    // Per ATTEMPT, not per sitting, for the same reason the deadline itself
    // is: finding 8.2 rebinds an in-progress attempt to a new sitting when
    // the student rejoins, and an extension a teacher granted yesterday must
    // survive that rebind rather than evaporating with the sitting it was
    // granted in.
    deadline_override_at: timestamp("deadline_override_at", { withTimezone: true }),
    // Remove time limit (2026-09-24): the teacher chose "No time limit" for
    // this student (or for the sitting they were on, or joined later). WINS
    // over both the assessment's limit and `deadline_override_at` —
    // `deadlineFor` returns null before reading either — and the write that
    // sets it also nulls the override, so the row never carries two answers.
    // A later "New deadline" clears it. Per attempt for the reason the
    // override is: it must survive the finding-8.2 rebind. False = the normal
    // rules apply.
    time_limit_removed: boolean("time_limit_removed").notNull().default(false),
    // Working-time clock (docs/working-time-clock-design.md): seconds spent in
    // the test, counted by the server from the client's 5 s peek poll and the
    // delivery request (lib/api/workingClock.ts). Gaps over 2 minutes inside a
    // session are not counted (Q4) and are logged as `clock_gap`.
    working_seconds: doublePrecision("working_seconds").notNull().default(0),
    // The last instant the clock counted to; null until the first join.
    last_tick_at: timestamp("last_tick_at", { withTimezone: true }),
    // Extra time on a working-time test (D3, D4): added to the limit. A wall
    // clock test keeps using `deadline_override_at`.
    extension_seconds: integer("extension_seconds").notNull().default(0),
    // Rejoin approval (docs/working-time-clock-design.md, D2, slice 3): the
    // sitting this attempt last joined. Coming back into the SAME sitting
    // after leaving it needs the teacher's approval; the first join to a new
    // sitting does not (3.2), and a pass back clears it so the next join is
    // free (3.1). Null until the first join after the slice 3 deploy.
    last_join_session_id: uuid("last_join_session_id"),
    // When the current run of joins was admitted (a repeat fetch does not move
    // it). A join within MID_SESSION_SECONDS of it is a repeat fetch, not a
    // rejoin. Not `last_tick_at`: the 5 s peek poll ticks the clock while the
    // student is on the waiting notice. Null until the first join after 0076.
    last_join_at: timestamp("last_join_at", { withTimezone: true }),
    // The teacher's "Let back in": a rejoin before this instant is admitted
    // once (Q3: 10 minutes, one use), then cleared.
    rejoin_approved_until: timestamp("rejoin_approved_until", { withTimezone: true }),
    // The student asked to come back in and was refused; the Monitor shows
    // "Asks to continue". Cleared when they are let back in.
    rejoin_requested_at: timestamp("rejoin_requested_at", { withTimezone: true }),
    // Pass back (docs/pass-back-design.md, D-1): how many times a teacher has
    // put this handed-in attempt back to `in_progress` so the student could
    // keep working. 0 on every row that has never been passed back, which is
    // almost all of them.
    //
    // A COUNT rather than a boolean or an instant, because the question a
    // teacher or a family asks months later is "how many goes did this child
    // get" — and the when/who of each one is already an `attempt_events` row
    // (`passed_back`, with `detail.by`). The column exists so a reader does not
    // have to aggregate the event table to answer the common case.
    pass_back_count: integer("pass_back_count").notNull().default(0),
    // U-25 slice 3 (docs/bulk-pass-back-and-corrections-design.md, D-8 /
    // D-21…D-27): corrections mode for the CURRENT pass back — whether the
    // reopened test shows right/wrong marks and locks full-credit answers.
    // Null when the last pass back asked for neither (and on every attempt
    // never passed back). `passed_back_at` names the round the marks come
    // from (D-24); `locks_delivered` is set once a delivery bundle actually
    // carried locks (slice 3b), so the write guard refuses only then (D-27).
    corrections: jsonb("corrections").$type<AttemptCorrections>(),
    // Practice sittings (docs/practice-sitting-design.md, D-1/D-4): true when
    // the attempt was started through a `practice` sitting — a staff member
    // sitting their own test. On the attempt rather than read through the
    // sitting because `test_session_id` is nullable and rebinds; every class
    // reader (results, CSV, print, work packet, review queue, analytics,
    // hand-in-all, the corpus, class attendance) filters on it without
    // reaching the sitting. False on every other row.
    practice: boolean("practice").notNull().default(false),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    assessmentIdIdx: index("attempts_assessment_id_idx").on(t.assessment_id),
    studentIdIdx: index("attempts_student_id_idx").on(t.student_id),
    // Slice 61: one attempt per student per assessment, decided deliberately.
    // A student who joins a second sitting of the same assessment RESUMES the
    // work they already started rather than beginning a blank one — the
    // alternative silently strands their first set of answers somewhere the
    // results page would have to guess between.
    assessmentStudentUnq: unique("attempts_assessment_student_unq").on(
      t.assessment_id,
      t.student_id,
    ),
    statusCheck: check(
      "attempts_status_check",
      sql`status IN ('in_progress', 'submitted')`,
    ),
  }),
);

// Slice 91: client-reported events on an attempt — the anomaly stream the
// teacher monitor shows (Phase 3 in the plan). Append-only telemetry, never
// answers: rows are written by the student plane on the client's word and are
// displayed, not scored, so a fabricated event can annoy a teacher but cannot
// change a grade. The kinds are a closed set shared with the route's Zod enum;
// an unknown kind is a client/server drift to surface (400), not data to keep.

export const ATTEMPT_EVENT_KINDS = [
  "quit",
  "emergency_exit",
  "focus_loss",
  "focus_regained",
  "lockdown_begin",
  "lockdown_end",
  "lockdown_failed",
  "lockdown_interrupted",
  // Batch 3 slice 2 (D-4): an error the client hit DURING an attempt. The
  // out-of-attempt errors go to client_error_events via /api/client-errors;
  // this kind exists so an in-attempt failure reaches the teacher live
  // through the reporter that is already retrying lifecycle kinds.
  // detail is { kind, message } — never response text, never a stem.
  "client_error",
  // Time limit (D-2): the client's countdown reached zero and it ended the
  // secure session. The attempt deliberately stays in progress — this row is
  // how a teacher knows why the student stopped.
  "time_expired",
  // Close session (docs/close-session-ends-attempts-design.md, D-1/D-5): the
  // client learned its sitting had been closed or had expired — from the peek
  // poll's `sitting` field or a 409 `sitting_closed` on a write — and ended
  // the secure session. Like `time_expired` this is NOT a hand-in: the attempt
  // stays in progress and resumable through a later sitting. Client-written,
  // the way `lockdown_end` is; this row is how the timeline explains the exit.
  "sitting_closed",
  // Speech-to-text failure visibility (docs/speech-tools-design.md §Progress,
  // 2026-10-01): the client's STT pre-flight outcome for a student granted
  // `speech_to_text`, posted once before the secure session begins. `detail`
  // is { outcome, step? } — outcome one of `SPEECH_PREFLIGHT_OUTCOMES`, step
  // one of `SPEECH_PREFLIGHT_STEPS`; the events route keeps nothing else.
  // Never a transcript. Not an alert: the Monitor shows a quiet note when the
  // newest one is not `ready`.
  "speech_preflight",
  // D-1/A: the teacher forced the submission through the hand-in route.
  // Server-written only; see CLIENT_ATTEMPT_EVENT_KINDS below.
  "teacher_hand_in",
  // Teacher-granted extra time: the deadline was replaced with a later one.
  // `detail.ends_at` carries the new instant. Server-written only, like
  // `teacher_hand_in` — it is a record of a staff action.
  "deadline_extended",
  // Pass back (docs/pass-back-design.md, D-1): the teacher put a handed-in
  // attempt back to `in_progress` so the student could keep working.
  // `detail` is { by, previously_submitted_at, superseded_scores, ends_at } —
  // the count of scores kept as a record and the new deadline, if the
  // assessment is timed. Server-written only, like the two above: a client that
  // could post one could claim a teacher reopened a test that was never
  // reopened.
  "passed_back",
  // Gradebook push (docs/gradebook-push-design.md, "The send" step 5): this
  // attempt's points were written to an external gradebook. `detail` is
  // { target, external_assignment_id, points }. Server-written only, like the
  // three above: a client that could post one could claim a score reached the
  // gradebook when it never did.
  "gradebook_sent",
  // Change a final score (docs/change-score-design.md, D-1): the teacher
  // superseded a response's `final` with a new human final. `detail` is
  // { response_id, item_id, from, to, max } — the old and new points. Server-
  // written only, like the four above: a client that could post one could
  // plant a line claiming a teacher changed a score that was never changed.
  "score_changed",
  // Instant feedback (docs/instant-feedback-design.md, D-5): the student saw
  // feedback on their own hand-in. `detail` is { level, earned, max_auto,
  // answers_shown } — a snapshot of what was shown, so a later Change score
  // can be explained. Server-written by the submit route only: a client that
  // could post one could plant a line claiming a student saw a result they
  // never saw.
  "feedback_shown",
  // Answer history slice 2 (docs/answer-history-design.md): a teacher made an
  // earlier version of a text answer the current one. `detail` is
  // { response_id, item_id, revision_id, saved_at, superseded_score_ids }.
  // Server-written only: a client that could post one could plant a line
  // claiming a teacher changed a student's answer.
  "answer_restored",
  // Feedback release (docs/feedback-release-design.md, D-4 / D-12): a teacher
  // saved or cleared their feedback on one question or on the attempt as a
  // whole. `detail` is { scope: "question", response_id, item_id, action } or
  // { scope: "overall", action }, action "saved" | "cleared" — never the text
  // or its length (D-14: teacher feedback stays out of logs and AI). Server-
  // written by the feedback routes only: a client that could post one could
  // plant a line claiming a teacher wrote feedback they never wrote.
  "feedback_edited",
  // Working-time clock (docs/working-time-clock-design.md, Q4): a gap of more
  // than 2 minutes between two clock ticks inside one session — not counted
  // as working time. `detail` is { seconds }. Server-written by the tick.
  "clock_gap",
  // Rejoin approval (D2): a refused rejoin waiting for the teacher, and the
  // teacher's "Let back in" (`detail.by`). Server-written.
  "rejoin_requested",
  "rejoin_approved",
] as const;
export type AttemptEventKind = (typeof ATTEMPT_EVENT_KINDS)[number];

/**
 * The subset a CLIENT may post to /api/attempts/[attemptId]/events.
 *
 * `teacher_hand_in`, `deadline_extended`, `passed_back`, `gradebook_sent` and
 * `score_changed` are
 * records of STAFF actions and are written by their own routes alone; a client that could post one
 * could plant a timeline line claiming a teacher did something they did not —
 * and in `deadline_extended`'s case one claiming a later deadline than the
 * column actually holds. Nothing is scored off these rows, so the damage is
 * confusion rather than grades — but the fix costs one list, so the list
 * exists.
 *
 * `feedback_shown` (docs/instant-feedback-design.md, D-5) is not a staff
 * action but rides the same list: it is server-written by the submit route
 * and must not be client-postable either.
 *
 * `answer_restored` (docs/answer-history-design.md) and `feedback_edited`
 * (docs/feedback-release-design.md, D-4 / D-12) are staff actions written by
 * their own routes, like the first five.
 */
export const STAFF_ONLY_ATTEMPT_EVENT_KINDS = [
  "teacher_hand_in",
  "deadline_extended",
  "passed_back",
  "gradebook_sent",
  "score_changed",
  "feedback_shown",
  "answer_restored",
  "feedback_edited",
  // Not a staff action, but server-written by the clock tick: a client that
  // could post one could claim it was offline when it was not.
  "clock_gap",
  // Rejoin approval (D2): a client that could post `rejoin_approved` could
  // let itself back in on the timeline; `rejoin_requested` is the server's.
  "rejoin_requested",
  "rejoin_approved",
] as const;
export type StaffOnlyAttemptEventKind = (typeof STAFF_ONLY_ATTEMPT_EVENT_KINDS)[number];
export type ClientAttemptEventKind = Exclude<AttemptEventKind, StaffOnlyAttemptEventKind>;
export const CLIENT_ATTEMPT_EVENT_KINDS = ATTEMPT_EVENT_KINDS.filter(
  (kind): kind is ClientAttemptEventKind =>
    !(STAFF_ONLY_ATTEMPT_EVENT_KINDS as readonly string[]).includes(kind),
) as [ClientAttemptEventKind, ...ClientAttemptEventKind[]];

// Kinds a teacher should be alerted about. `focus_loss` is the only one a
// later event (focus_regained) clears; the rest stay alerts for the attempt's
// lifetime — a quit or a broken lockdown is not undone by anything that
// happens afterwards.
/** `speech_preflight` detail: the pre-flight's outcome, and which step failed. */
export const SPEECH_PREFLIGHT_OUTCOMES = ["ready", "denied", "timed_out", "unavailable"] as const;
export type SpeechPreflightOutcome = (typeof SPEECH_PREFLIGHT_OUTCOMES)[number];
export const SPEECH_PREFLIGHT_STEPS = ["microphone", "recognition", "transcriber", "assets"] as const;
export type SpeechPreflightStep = (typeof SPEECH_PREFLIGHT_STEPS)[number];

export const ALERT_EVENT_KINDS = [
  "quit",
  "emergency_exit",
  "focus_loss",
  "lockdown_failed",
  "lockdown_interrupted",
  "client_error",
] as const;

export const attempt_events = pgTable(
  "attempt_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    attempt_id: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    // Server-stamped on insert. The client's clock is not trusted with the
    // ordering that decides whether a focus_loss is still an active alert.
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
  },
  (t) => ({
    attemptIdIdx: index("attempt_events_attempt_id_idx").on(t.attempt_id),
    kindCheck: check(
      "attempt_events_kind_check",
      sql`kind IN ('quit', 'emergency_exit', 'focus_loss', 'focus_regained', 'lockdown_begin', 'lockdown_end', 'lockdown_failed', 'lockdown_interrupted', 'client_error', 'time_expired', 'sitting_closed', 'speech_preflight', 'teacher_hand_in', 'deadline_extended', 'passed_back', 'gradebook_sent', 'score_changed', 'feedback_shown', 'answer_restored', 'feedback_edited', 'clock_gap', 'rejoin_requested', 'rejoin_approved')`,
    ),
  }),
);

/**
 * On-demand peek (docs/on-demand-peek-design.md): one row per teacher request
 * for a look at one student's screen. The row IS the audit record — who
 * peeked whom, requested/delivered/viewed — and outlives the image, which is
 * base64 JPEG held only between the client's upload and the teacher's read:
 * nulled on view (delete-on-read) or by the 60 s TTL sweep, never S3, never
 * the filesystem, never a log line (decisions 6.3/6.4).
 *
 * Base64 in a text column rather than bytea on purpose: the image is
 * ~100-250 KB, lives for under a minute, and a custom bytea type is
 * complexity this table does not need.
 */
export const peek_requests = pgTable(
  "peek_requests",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    attempt_id: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    /** The requesting teacher's sub — the audit's "who". */
    requested_by: text("requested_by").notNull(),
    requested_at: timestamp("requested_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Set when the client uploads; null = the client has not answered yet. */
    delivered_at: timestamp("delivered_at", { withTimezone: true }),
    /** Set when the teacher reads; the same statement nulls the image. */
    viewed_at: timestamp("viewed_at", { withTimezone: true }),
    image_base64: text("image_base64"),
  },
  (t) => ({
    attemptIdIdx: index("peek_requests_attempt_id_idx").on(t.attempt_id),
  }),
);

export type PeekRequestRow = typeof peek_requests.$inferSelect;

export const responses = pgTable(
  "responses",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    attempt_id: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    item_id: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    response: jsonb("response").$type<ItemResponse>().notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // Safeguarding alerts slice 1 (docs/safeguarding-alerts-design.md): when
    // this answer was last screened for a wellbeing disclosure / prompt
    // injection. Null = never screened (answers from before the feature, a
    // screening that failed, or an item type that is not screened). An answer
    // whose `updated_at` has moved past it (edited after a pass back) is
    // screened again on the next hand-in.
    safeguarding_screened_at: timestamp("safeguarding_screened_at", {
      withTimezone: true,
    }),
    // docs/ai-score-concurrency-design.md: a short-lived claim taken before
    // the essay scorer runs, so two concurrent requests never both call
    // Bedrock and leave two proposals. Null = nobody is scoring it; a claim
    // older than 5 minutes is abandoned (a task died mid-call) and can be
    // taken over. Cleared when the scorer finishes or fails.
    ai_scoring_claimed_at: timestamp("ai_scoring_claimed_at", {
      withTimezone: true,
    }),
  },
  (t) => ({
    attemptIdIdx: index("responses_attempt_id_idx").on(t.attempt_id),
    itemIdIdx: index("responses_item_id_idx").on(t.item_id),
    attemptItemUnq: unique("responses_attempt_item_unq").on(
      t.attempt_id,
      t.item_id,
    ),
  }),
);

// Answer history (docs/answer-history-design.md, roadmap U-19). `responses`
// keeps one value per (attempt, item) and every autosave overwrites it, so a
// student who empties an essay by accident loses it. This keeps EARLIER
// values of text answers (essay, short_text, table) — captured by the student
// write routes at most once a minute per answer, and always before a large
// deletion or a withdrawal (D-2). `saved_at` is when the student last saved
// that value (the old row's `updated_at`) — the time a teacher reads;
// `captured_at` is when it was replaced. Swept 30 days after hand-in (D-3);
// cascades with the attempt and the item.
export const RESPONSE_REVISION_REASONS = [
  "interval",
  "shrink",
  "withdrawn",
  "restored",
] as const;
export type ResponseRevisionReason = (typeof RESPONSE_REVISION_REASONS)[number];

export const response_revisions = pgTable(
  "response_revisions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    attempt_id: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    item_id: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    response: jsonb("response").$type<ItemResponse>().notNull(),
    saved_at: timestamp("saved_at", { withTimezone: true }).notNull(),
    captured_at: timestamp("captured_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    reason: text("reason").$type<ResponseRevisionReason>().notNull(),
  },
  (t) => ({
    attemptItemCapturedIdx: index("response_revisions_attempt_item_captured_idx").on(
      t.attempt_id,
      t.item_id,
      t.captured_at,
    ),
    reasonCheck: check(
      "response_revisions_reason_check",
      sql`reason IN ('interval', 'shrink', 'withdrawn', 'restored')`,
    ),
  }),
);

export type ResponseRevisionRow = typeof response_revisions.$inferSelect;

// Slice 37: scores — append-only. A response accumulates score rows
// (proposed AI drafts, the human/auto final); rows are never updated in
// place, so the scoring history is the audit trail. The partial unique
// index enforces exactly one 'final' score per response. `method` records
// who actually produced the number (auto engine, AI model, or human), so
// a hybrid item's rows still say concretely where each score came from.
// `scorer` is "auto", a model id, or a teacher sub. Auto scores are
// written status=final directly (objective key, no review step); AI
// scores are always written status=proposed (slice 38) and only a human
// finalizes them (slice 39).

export const SCORE_METHODS = ["auto", "ai", "human"] as const;
export type ScoreMethod = (typeof SCORE_METHODS)[number];

// Slice 1 of docs/scoring-corpus-design.md (migration 0035, D-3): a third
// status, `research`. Rows written by the corpus runner against essays a
// teacher has already settled, so a prompt or a model can be measured
// against the human final. Research rows are INVISIBLE to every
// teacher-facing reader (the sweep in that slice) and are never final, so
// the one-final-per-response index is untouched.
// Pass back (docs/pass-back-design.md, D-2, migration 0039): a fourth status,
// `superseded`. When a teacher passes a handed-in attempt back so the student
// can keep working, every `final` on that attempt's responses becomes
// `superseded`: the number is KEPT as a record (James, 2026-09-17) but stops
// being the score. The partial unique index frees the one-final slot, so the
// next hand-in's auto-scoring pass writes a new final beside it; nothing that
// reads `final` — results, the CSV, the print report, the work packet, the
// review queue — sees a superseded row. The per-student page's "Earlier scores"
// section is the one surface that does.
export const SCORE_STATUSES = ["proposed", "final", "research", "superseded"] as const;
export type ScoreStatus = (typeof SCORE_STATUSES)[number];

// Slice 65: a registry row for a student file upload, created BEFORE the file
// exists. Uploads are registered rather than named by the client so a response
// can only reference a slot the server minted for that exact (attempt, item);
// a client-chosen key would let one student point their answer at another's
// file.
//
// Deliberately NOT the `assets` table. That one is a teacher's authoring
// library, keyed by (owner_sub, sha256) with size and digest NOT NULL — none of
// which is knowable when the bytes have not arrived yet, and a student's work
// is not an authoring asset.

export const UPLOAD_STATUSES = ["pending", "complete"] as const;
export type UploadStatus = (typeof UPLOAD_STATUSES)[number];

export const response_uploads = pgTable(
  "response_uploads",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    attempt_id: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    item_id: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    storage_provider: text("storage_provider").notNull(),
    storage_key: text("storage_key").notNull(),
    content_type: text("content_type").notNull(),
    status: text("status").notNull().default("pending"),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    attemptIdIdx: index("response_uploads_attempt_id_idx").on(t.attempt_id),
    statusCheck: check(
      "response_uploads_status_check",
      sql`status IN ('pending', 'complete')`,
    ),
  }),
);

// Slice 1 of docs/scoring-corpus-design.md (migration 0035): one row per
// corpus run. `provider_id` is the provider's own `id` (what scores.scorer
// records), `prompt_version` the ESSAY_SCORER_PROMPT_VERSION the run used,
// `filter` the selection the run was made with (for the record only — it is
// never replayed), `created_by` the operator (`cli:<user>` for a script
// run). The label is unique so re-running the same label refuses rather
// than doubling a data set.
export const scoring_runs = pgTable("scoring_runs", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  label: text("label").notNull().unique(),
  provider_id: text("provider_id").notNull(),
  prompt_version: text("prompt_version").notNull(),
  filter: jsonb("filter"),
  created_by: text("created_by").notNull(),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  notes: text("notes"),
});

export type ScoringRunRow = typeof scoring_runs.$inferSelect;
export type ScoringRunInsert = typeof scoring_runs.$inferInsert;

export const scores = pgTable(
  "scores",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    response_id: uuid("response_id")
      .notNull()
      .references(() => responses.id, { onDelete: "cascade" }),
    method: text("method").notNull(),
    points: doublePrecision("points").notNull(),
    max_points: doublePrecision("max_points").notNull(),
    // Per-criterion selections / model reasoning (slices 38-39). Auto
    // scoring writes null — the response row already holds the answer.
    rationale: jsonb("rationale"),
    scorer: text("scorer").notNull(),
    status: text("status").notNull(),
    reviewed_by_sub: text("reviewed_by_sub"),
    // Migration 0035 (docs/scoring-corpus-design.md): corpus provenance.
    // `run_id` is set only on `research` rows; `prompt_version` is stamped
    // on every AI row, live proposals included, so a day-to-day proposal
    // and a later research row are comparable without a join on dates;
    // `rubric_snapshot` is the rubric the row was scored against (items'
    // rubrics are edited in place, so a run must keep its own copy).
    run_id: uuid("run_id").references(() => scoring_runs.id, {
      onDelete: "cascade",
    }),
    prompt_version: text("prompt_version"),
    rubric_snapshot: jsonb("rubric_snapshot").$type<Rubric>(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    responseIdIdx: index("scores_response_id_idx").on(t.response_id),
    runIdIdx: index("scores_run_id_idx").on(t.run_id),
    oneFinalPerResponse: uniqueIndex("scores_one_final_per_response_unq")
      .on(t.response_id)
      .where(sql`status = 'final'`),
    methodCheck: check(
      "scores_method_check",
      sql`method IN ('auto', 'ai', 'human')`,
    ),
    statusCheck: check(
      "scores_status_check",
      sql`status IN ('proposed', 'final', 'research', 'superseded')`,
    ),
    pointsCheck: check(
      "scores_points_check",
      sql`points >= 0 AND max_points > 0 AND points <= max_points`,
    ),
  }),
);


// ---------------------------------------------------------------------------
// Slice 75 (ADR 0017): the roster snapshot from the PSD data warehouse.
//
// These four tables are a MIRROR of a nightly extract, not a thing teachers
// edit. The extract (docs/roster-extract.md) is the contract; the importer
// (lib/roster/importSnapshot.ts) is the only writer. Two rules carried in from
// AI Studio's OneRoster sync and from the ADR:
//
//   - Nothing is ever hard-deleted by sync. A row absent from a complete,
//     checksum-verified snapshot is DEACTIVATED (`is_active = false`), and a
//     row that reappears is reactivated by the same upsert.
//   - `last_seen_snapshot_id` is how absence is detected without a NOT IN
//     over thousands of keys: every row the snapshot carries is stamped with
//     its id, and whatever is still active with an older stamp was absent.
//
// Keys are PowerSchool ids carried as text (`ps_id`), never regenerated here,
// so a re-import is idempotent and a section keeps its identity across
// nights. `section_teachers` has no id of its own in PowerSchool; its natural
// key is (section, teacher, start_date).
//
// "Active" has two layers. `is_active` says the warehouse still reports the
// row. The date columns (`start_date`/`end_date`, `dateenrolled`/`dateleft`)
// say whether the relationship holds TODAY — PowerSchool always populates the
// end dates, with a future date for a current relationship — and that check
// belongs to the query layer, not the importer.
// ---------------------------------------------------------------------------

/** Columns every roster mirror table carries for the absence-deactivation rule. */
const rosterSyncColumns = {
  is_active: boolean("is_active").notNull().default(true),
  last_seen_snapshot_id: text("last_seen_snapshot_id").notNull(),
  first_seen_at: timestamp("first_seen_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  last_seen_at: timestamp("last_seen_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  deactivated_at: timestamp("deactivated_at", { withTimezone: true }),
};

export const roster_students = pgTable(
  "roster_students",
  {
    /** PowerSchool `students.id`. */
    ps_id: text("ps_id").primaryKey(),
    /** State student id (`state_studentnumber`) — the key TIDE accommodations
     * use. Nullable because the warehouse column is still being added
     * (ADR 0017 "Depends on" #1); the extract carries the column either way. */
    ssid: text("ssid"),
    /** Lowercased, trimmed at import. Null when PowerSchool has none — such a
     * student cannot sign in and is simply never resolved. */
    email: text("email"),
    first_name: text("first_name").notNull().default(""),
    last_name: text("last_name").notNull().default(""),
    grade: text("grade"),
    school_id: text("school_id"),
    /** PowerSchool enroll_status: 0 active, -1 pre-registered, 1 inactive,
     * 2 transferred, 3 graduated, 4 imported. Stored as sent. */
    enroll_status: integer("enroll_status").notNull(),
    /** PowerSchool `students.dcid` — the id PowerTeacher Pro's score API
     * keys on (gradebook push, docs/gradebook-push-design.md). Opaque text;
     * null until the extract carries it for this student. */
    dcid: text("dcid"),
    ...rosterSyncColumns,
  },
  (t) => ({
    // Resolution is by lowercased email; the importer lowercases, so a plain
    // index serves the lookup. NOT unique: the warehouse has been seen to
    // carry the same address on two rows during transfers, and an import
    // must not fail on that — the resolver refuses an ambiguous match instead.
    emailIdx: index("roster_students_email_idx").on(t.email),
    ssidIdx: index("roster_students_ssid_idx").on(t.ssid),
  }),
);

export const roster_sections = pgTable("roster_sections", {
  /** PowerSchool `sections.id`. */
  ps_id: text("ps_id").primaryKey(),
  school_id: text("school_id"),
  course_code: text("course_code").notNull().default(""),
  course_name: text("course_name").notNull().default(""),
  term_id: text("term_id"),
  period_expression: text("period_expression").notNull().default(""),
  /** PowerSchool `sections.dcid`; Schoology's `section_school_code` for an
   * SIS-provisioned section (gradebook push). */
  dcid: text("dcid"),
  /** PowerSchool `terms.yearid` — sent by the extract rather than derived
   * from `term_id` (gradebook push). */
  year_id: text("year_id"),
  ...rosterSyncColumns,
});

export const roster_section_teachers = pgTable(
  "roster_section_teachers",
  {
    section_ps_id: text("section_ps_id")
      .notNull()
      .references(() => roster_sections.ps_id),
    /** PowerSchool `teachers.id` — per-school, so one person may hold several. */
    teacher_ps_id: text("teacher_ps_id").notNull(),
    /** Lowercased, trimmed. The join to a staff session's `email`. */
    teacher_email: text("teacher_email"),
    role_name: text("role_name").notNull().default(""),
    priority_order: integer("priority_order"),
    start_date: date("start_date").notNull(),
    end_date: date("end_date").notNull(),
    /** PowerSchool `users.dcid` of this teacher (gradebook push: the
     * sender's PowerTeacher Pro identity). */
    users_dcid: text("users_dcid"),
    ...rosterSyncColumns,
  },
  (t) => ({
    pk: primaryKey({
      columns: [t.section_ps_id, t.teacher_ps_id, t.start_date],
    }),
    teacherEmailIdx: index("roster_section_teachers_email_idx").on(
      t.teacher_email,
    ),
  }),
);

export const roster_enrollments = pgTable(
  "roster_enrollments",
  {
    /** PowerSchool `section_enrollments.id` (the CC record). */
    ps_id: text("ps_id").primaryKey(),
    student_ps_id: text("student_ps_id")
      .notNull()
      .references(() => roster_students.ps_id),
    section_ps_id: text("section_ps_id")
      .notNull()
      .references(() => roster_sections.ps_id),
    dateenrolled: date("dateenrolled").notNull(),
    dateleft: date("dateleft").notNull(),
    ...rosterSyncColumns,
  },
  (t) => ({
    studentIdx: index("roster_enrollments_student_idx").on(t.student_ps_id),
    sectionIdx: index("roster_enrollments_section_idx").on(t.section_ps_id),
  }),
);

export const ROSTER_SYNC_STATUSES = [
  "running",
  "succeeded",
  "refused",
  "failed",
] as const;
export type RosterSyncStatus = (typeof ROSTER_SYNC_STATUSES)[number];

/** One row per import attempt. `reason` is a code (plus a table name or line
 * number), never row content — this table is the sync log and must stay
 * PII-free. `counts` is per-table {received, upserted, deactivated}. */
export const roster_sync_runs = pgTable(
  "roster_sync_runs",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    snapshot_id: text("snapshot_id").notNull(),
    status: text("status").notNull(),
    reason: text("reason"),
    counts: jsonb("counts").notNull().default(sql`'{}'::jsonb`),
    started_at: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    finished_at: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => ({
    startedAtIdx: index("roster_sync_runs_started_at_idx").on(t.started_at),
    statusCheck: check(
      "roster_sync_runs_status_check",
      sql`status IN ('running', 'succeeded', 'refused', 'failed')`,
    ),
  }),
);

export type AssessmentRow = typeof assessments.$inferSelect;
export type AssessmentInsert = typeof assessments.$inferInsert;
export type ItemRow = typeof items.$inferSelect;
export type ItemSetRow = typeof item_sets.$inferSelect;
export type ItemInsert = typeof items.$inferInsert;
export type AssetRow = typeof assets.$inferSelect;
export type AssetInsert = typeof assets.$inferInsert;
export type StudentRow = typeof students.$inferSelect;
export type StudentInsert = typeof students.$inferInsert;
export type StudentAccommodationRow =
  typeof student_accommodations.$inferSelect;
export type StudentAccommodationInsert =
  typeof student_accommodations.$inferInsert;
export type AssessmentStudentOverrideRow =
  typeof assessment_student_overrides.$inferSelect;
export type AssessmentStudentOverrideInsert =
  typeof assessment_student_overrides.$inferInsert;
export type GuardrailEventRow = typeof guardrail_events.$inferSelect;
export type GuardrailEventInsert = typeof guardrail_events.$inferInsert;
export type TestSessionRow = typeof test_sessions.$inferSelect;
export interface AttemptCorrections {
  show_marks: boolean;
  lock_correct: boolean;
  passed_back_at: string;
  locks_delivered: boolean;
  /** Slice 3b: the items a delivery locked, written with `locks_delivered`
   * so the write guard reads one row instead of rebuilding the marks. */
  locked_item_ids?: string[];
}
export type AttemptRow = typeof attempts.$inferSelect;
export type AttemptInsert = typeof attempts.$inferInsert;
export type AttemptEventRow = typeof attempt_events.$inferSelect;
export type AttemptEventInsert = typeof attempt_events.$inferInsert;
export type ResponseRow = typeof responses.$inferSelect;
export type ResponseInsert = typeof responses.$inferInsert;
export type ResponseUploadRow = typeof response_uploads.$inferSelect;
export type ScoreRow = typeof scores.$inferSelect;
export type ScoreInsert = typeof scores.$inferInsert;
export type RosterStudentRow = typeof roster_students.$inferSelect;
export type RosterSectionRow = typeof roster_sections.$inferSelect;
export type RosterSectionTeacherRow = typeof roster_section_teachers.$inferSelect;
export type RosterEnrollmentRow = typeof roster_enrollments.$inferSelect;
export type RosterSyncRunRow = typeof roster_sync_runs.$inferSelect;

// Slice C (2026-09-01): staff-to-staff sharing, COPY semantics. The owner
// names a colleague by staff email; the colleague sees the offer on their
// dashboard and "Add to my assessments" makes them an independent copy via
// the export bundle → importBundleForOwner path. Nothing in the 50-odd
// owner_sub checks changes: the source stays single-owner, the copy is the
// recipient's to edit. School/district-level sharing later would reuse
// assessments.assigned_scope rather than this table.
export const assessment_shares = pgTable(
  "assessment_shares",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    assessment_id: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    // Lowercased at the write boundary; must be a STAFF_DOMAINS address.
    recipient_email: text("recipient_email").notNull(),
    shared_by_sub: text("shared_by_sub").notNull(),
    // The sharer's verified session email, so the recipient sees a name
    // they recognize instead of a Google sub.
    shared_by_email: text("shared_by_email").notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    accepted_at: timestamp("accepted_at", { withTimezone: true }),
    // The recipient's copy. SET NULL on delete: the offer row survives so
    // "Add" is idempotent and re-adding is an explicit new share.
    copied_assessment_id: uuid("copied_assessment_id").references(
      () => assessments.id,
      { onDelete: "set null" },
    ),
  },
  (t) => ({
    oneOfferPerRecipient: uniqueIndex("assessment_shares_assessment_recipient_unq").on(
      t.assessment_id,
      t.recipient_email,
    ),
    recipientIdx: index("assessment_shares_recipient_email_idx").on(t.recipient_email),
  }),
);
export type AssessmentShareRow = typeof assessment_shares.$inferSelect;

// --- Observability (batch 3, docs/observability-design.md) -----------------
//
// Three tables, one migration (0028). They share a redaction contract, stated
// once here and enforced at each write boundary:
//
//   NEVER stored: request or response bodies, query strings, headers, tokens,
//   response text, item stems or choices, student names.
//   Stored: `sub`, uuids, route paths, status codes, digests, messages and
//   stacks truncated to 2 000 characters, and a stack hash for grouping.
//
// RETENTION: rows are never expired today — the same warning `guardrail_events`
// carries. One retention sweep covering all four tables is the follow-up; the
// CloudWatch log group is capped at 30 days (D-8) but the database is the
// record, so nothing here is deleted by that.

/** Truncation ceiling shared by every free-text column in this section. */
export const OBSERVABILITY_TEXT_MAX = 2000;

/**
 * One row per unhandled server error, written by `onRequestError`
 * (`instrumentation.ts`) beside the JSON log line that carries the same
 * fields. `request_id` is the handle a teacher reads off the error screen as
 * "ref", so a screenshot maps to a row and to a CloudWatch line.
 *
 * A write failure here is swallowed: the log line is the primary record and a
 * database that is already unhappy must not turn one 500 into two.
 */
export const server_error_events = pgTable(
  "server_error_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    /** Minted in proxy.ts (or the ALB's x-amzn-trace-id). Null if absent. */
    request_id: text("request_id"),
    /** Resource path only — the query string is dropped at the boundary. */
    route: text("route").notNull(),
    method: text("method").notNull(),
    status: integer("status").notNull(),
    /** React/Next's error digest — what the boundary shows the user. */
    digest: text("digest"),
    message: text("message").notNull(),
    /** sha-256 of the normalised stack, for grouping without reading it. */
    stack_hash: text("stack_hash"),
    /** Truncated to OBSERVABILITY_TEXT_MAX. */
    stack: text("stack"),
    /** The session's sub when there was one; never an email, never a name. */
    sub: text("sub"),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    createdAtIdx: index("server_error_events_created_at_idx").on(t.created_at),
    requestIdIdx: index("server_error_events_request_id_idx").on(t.request_id),
  }),
);

/**
 * The macOS client's error log, drained after a signed-in launch to
 * `POST /api/client-errors`. Out-of-attempt by design: a failed sign-in, a
 * refused bundle, or a crash captured on the previous run has no attempt to
 * hang off, which is exactly what `attempt_events` cannot carry.
 *
 * `occurred_at` is the CLIENT's clock (that is the point — the line was
 * written before this launch); `received_at` is server-stamped, and ordering
 * or alerting uses that one.
 */
export const client_error_events = pgTable(
  "client_error_events",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    sub: text("sub").notNull(),
    app_version: text("app_version").notNull(),
    app_commit: text("app_commit").notNull(),
    /** A short code from the client (`bundle_rejected`, `signal_SIGABRT`). */
    kind: text("kind").notNull(),
    message: text("message").notNull(),
    /** Small bag of ids/counts, capped at 4 KB and dropped if bigger. */
    context: jsonb("context").$type<Record<string, unknown>>(),
    occurred_at: timestamp("occurred_at", { withTimezone: true }).notNull(),
    received_at: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    receivedAtIdx: index("client_error_events_received_at_idx").on(t.received_at),
    subIdx: index("client_error_events_sub_idx").on(t.sub),
  }),
);

/**
 * "Send feedback" from the teacher header (slice 3). The row is the record;
 * the SNS email is only the notification, so a publish failure never fails the
 * request. Students have no button — they tell the teacher.
 */
export const feedback = pgTable(
  "feedback",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    sub: text("sub").notNull(),
    /** The sender's verified session email — staff only, never a student. */
    email: text("email").notNull(),
    role: text("role").notNull(),
    /** The path they were on, so a report has a place attached. */
    path: text("path").notNull(),
    message: text("message").notNull(),
    user_agent: text("user_agent"),
    app_commit: text("app_commit"),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    createdAtIdx: index("feedback_created_at_idx").on(t.created_at),
  }),
);

export type ServerErrorEventRow = typeof server_error_events.$inferSelect;
export type ServerErrorEventInsert = typeof server_error_events.$inferInsert;
export type ClientErrorEventRow = typeof client_error_events.$inferSelect;
export type ClientErrorEventInsert = typeof client_error_events.$inferInsert;
export type FeedbackRow = typeof feedback.$inferSelect;
export type FeedbackInsert = typeof feedback.$inferInsert;

/**
 * The audit record of a teacher deleting a student's attempt (roadmap
 * 2026-09, finding of the 2026-09-07 signed-build run). `attempt_events`
 * cascades with the attempt, so the record of the deletion has to live
 * beside it, not in it. The row keeps WHO (the owner's sub), WHAT (a snapshot
 * of the attempt's status and hand-in time plus what was removed with it) and
 * WHEN; never response text, never a stem. It cascades with the assessment
 * and the student — once those are gone there is nothing left to audit.
 */
export const attempt_deletions = pgTable(
  "attempt_deletions",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    /** The deleted attempt's id — no FK, the row it names is gone. */
    attempt_id: uuid("attempt_id").notNull(),
    assessment_id: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    student_id: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    /** The deleting teacher's sub — the owner, by the route's rule. */
    deleted_by_sub: text("deleted_by_sub").notNull(),
    attempt_status: text("attempt_status").notNull(),
    attempt_started_at: timestamp("attempt_started_at", { withTimezone: true }).notNull(),
    attempt_submitted_at: timestamp("attempt_submitted_at", { withTimezone: true }),
    response_count: integer("response_count").notNull(),
    upload_count: integer("upload_count").notNull(),
    event_count: integer("event_count").notNull(),
    deleted_at: timestamp("deleted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    assessmentIdIdx: index("attempt_deletions_assessment_id_idx").on(t.assessment_id),
    deletedAtIdx: index("attempt_deletions_deleted_at_idx").on(t.deleted_at),
  }),
);

export type AttemptDeletionRow = typeof attempt_deletions.$inferSelect;
export type AttemptDeletionInsert = typeof attempt_deletions.$inferInsert;

// Rubric library (docs/rubric-upload-design.md §"Rubric library and reuse",
// D-4), slice 3. A per-teacher shelf of reusable rubrics. Owner-scoped like
// students/assessments; sharing between staff rides the existing
// assessment-share copy semantics later, not here.
//
// Copy-on-apply is the whole design: applying a library rubric to an essay
// writes a COPY into items.config.rubric (fresh criterion/level ids) and
// records where it came from in items.config.rubric_id. Editing the item's
// rubric afterwards detaches it (rubric_id cleared) — a change in the
// library must never rescore an item behind a teacher's back (E11 territory).
// So there is deliberately NO foreign key from items to this table: the id
// is provenance metadata, and deleting a library rubric only detaches.
export const RUBRIC_SOURCES = ["upload", "editor"] as const;
export type RubricSource = (typeof RUBRIC_SOURCES)[number];

export const rubrics = pgTable(
  "rubrics",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    owner_sub: text("owner_sub").notNull(),
    title: text("title").notNull(),
    /** The shared `RubricSchema` shape, validated at the write boundary
     * (lib/api/rubrics.ts) exactly as items.config.rubric is. */
    rubric: jsonb("rubric").$type<Rubric>().notNull(),
    /** Where the teacher got it: the upload dialog, or hand-authored. */
    source: text("source").notNull().default("upload"),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    ownerSubIdx: index("rubrics_owner_sub_idx").on(t.owner_sub),
    sourceCheck: check("rubrics_source_check", sql`source IN ('upload', 'editor')`),
  }),
);

export type RubricRow = typeof rubrics.$inferSelect;
export type RubricInsert = typeof rubrics.$inferInsert;

// --- Access grants (docs/access-model-design.md, D-2), access slice 2 -------
//
// ONE table for all four cases the note designs — co-teacher, substitute,
// principal, and (through ADMIN_EMAILS rather than a row) system admin. A
// grant is (who, what scope, what level, from, until, granted by), and
// `lib/api/access.ts` is the only reader: every route asks for the level it
// needs and the helper answers 404 below it.
//
// Keyed on grantee EMAIL, not sub: a substitute may never have signed in when
// the grant is made, and the roster's own key is email. The session carries
// both, so resolution costs nothing extra.
//
// Soft revoke: `revoked_at` stamps the row instead of deleting it, so the
// audit record of "who could see this, when" survives. The unique index is
// partial on that column, which is what makes re-granting after a revoke a new
// row rather than a conflict.

/** `assessment` = co-teacher; `teacher` = substitute / principal-on-a-teacher;
 * `school` = principal. `school` is STORED but never resolved — D-7 deferred
 * principals out of this release, and the scope stays in the vocabulary so
 * slice 6 lands without a migration. */
export const ACCESS_GRANT_SCOPES = ["assessment", "teacher", "school"] as const;
export type AccessGrantScope = (typeof ACCESS_GRANT_SCOPES)[number];

/** The ladder, lowest first: `view` < `run` < `score` < `edit` < `own`.
 * Mirrored in `lib/api/accessLevels.ts`, which is what the application code
 * imports (a route must not have to reach into the schema to name a level).
 * `score` is a scorer's time-boxed grant (docs/competency-assessment-design.md,
 * D-11/D-12). */
export const ACCESS_GRANT_LEVELS = ["view", "run", "score", "edit", "own"] as const;
export type AccessGrantLevel = (typeof ACCESS_GRANT_LEVELS)[number];

export const access_grants = pgTable(
  "access_grants",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    /** Staff email, lowercased at the write boundary (lib/api/grants.ts). */
    grantee_email: text("grantee_email").notNull(),
    scope_kind: text("scope_kind").notNull(),
    /** assessment uuid | teacher email | school_id, per `scope_kind`. Text
     * rather than three nullable typed columns: one scope per row, and a uuid
     * column could not hold the other two shapes. */
    scope_id: text("scope_id").notNull(),
    level: text("level").notNull(),
    starts_at: timestamp("starts_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** null = standing. A substitute's grant expires on its own. */
    ends_at: timestamp("ends_at", { withTimezone: true }),
    granted_by_sub: text("granted_by_sub").notNull(),
    granted_by_email: text("granted_by_email").notNull(),
    /** "sub for 9/18", "co-teacher" — shown back to the granter. */
    note: text("note"),
    revoked_at: timestamp("revoked_at", { withTimezone: true }),
    /** First time the grantee opened the assessment (docs/share-notifications-design.md).
     * null = the home list shows "New" on the co-teach row. */
    seen_at: timestamp("seen_at", { withTimezone: true }),
    /** When the grantee accepted the grant (their home list's Accept). null =
     * pending: an `assessment` grant still opens the assessment at its level,
     * but its holder is NOT a co-teacher — their class periods, class lists
     * and records stay out of the granter's view (`coTeacherEmailsFor`,
     * `relatedTeacherEmails`) until they accept. */
    accepted_at: timestamp("accepted_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    // One LIVE grant per (grantee, scope). Partial on revoked_at so a revoked
    // row keeps its place in the audit trail without blocking a re-grant.
    liveGrantUnq: uniqueIndex("access_grants_live_unq")
      .on(t.grantee_email, t.scope_kind, t.scope_id)
      .where(sql`revoked_at is null`),
    // Resolution starts from the session's email on every authorize* call.
    granteeEmailIdx: index("access_grants_grantee_email_idx").on(t.grantee_email),
    scopeKindCheck: check(
      "access_grants_scope_kind_check",
      sql`scope_kind IN ('assessment', 'teacher', 'school')`,
    ),
    levelCheck: check(
      "access_grants_level_check",
      sql`level IN ('view', 'run', 'score', 'edit', 'own')`,
    ),
  }),
);

export type AccessGrantRow = typeof access_grants.$inferSelect;
export type AccessGrantInsert = typeof access_grants.$inferInsert;

// Access slice 5 (docs/access-model-design.md, D-8): the impersonation audit.
//
// Every act-as is one row: who started it, as whom, when, and when it stopped.
// It is the ONLY record that distinguishes an admin acting as a teacher from
// the teacher themselves, because D-8 deliberately leaves every feature table
// recording the TARGET's sub — that is what the teacher would see, and a
// second "actually it was the admin" column on twenty tables would be twenty
// places to get it wrong. The correlation handle is `request_id`, the same id
// `proxy.ts` puts on the request and the server error rows carry, so a log
// line and a row can be lined up after the fact.
//
// `stopped_at` NULL means the session is still live as far as this table
// knows. It is best-effort: the cookie expires on its own after 8 h and a
// browser can simply be closed, so an open row is not proof that anyone is
// still acting — the row is the audit trail, not the session store.
export const impersonation_sessions = pgTable("impersonation_sessions", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  /** The admin who started it — their real `sub`, from the session's actor_*. */
  actor_sub: text("actor_sub").notNull(),
  actor_email: text("actor_email").notNull(),
  /** The teacher being acted as. `target_sub` is resolved from their newest
   * assessment or sitting (there is no staff directory to look it up in). */
  target_sub: text("target_sub").notNull(),
  target_email: text("target_email").notNull(),
  started_at: timestamp("started_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  stopped_at: timestamp("stopped_at", { withTimezone: true }),
  /** `x-request-id` of the POST that started or stopped it. */
  request_id: text("request_id"),
});

export type ImpersonationSessionRow = typeof impersonation_sessions.$inferSelect;
export type ImpersonationSessionInsert = typeof impersonation_sessions.$inferInsert;

// Safeguarding alerts (docs/safeguarding-alerts-design.md, slice 1). One row
// per concern raised on a handed-in essay / short-text answer: a first-person
// wellbeing disclosure (suicidal ideation, self-harm, abuse — the Haiku
// screener) or a prompt-injection attempt against the AI scorer (the Haiku
// screener and/or the guardrail's PROMPT_ATTACK filter).
//
// Welfare records, kept indefinitely (D-6) and NOT on the 90-day sweep — so
// every reference is ON DELETE SET NULL: deleting an attempt, an assessment
// or a student must not delete the record that a concern was raised.
// `evidence` is the one sentence that triggered it and the ONLY student text
// stored; the full answer stays with the response (and goes with it).
export const SAFEGUARDING_ALERT_KINDS = ["wellbeing", "prompt_injection"] as const;
export type SafeguardingAlertKind = (typeof SAFEGUARDING_ALERT_KINDS)[number];

export const SAFEGUARDING_ALERT_CATEGORIES = [
  "suicidal_ideation",
  "self_harm",
  "abuse",
  "prompt_injection",
] as const;
export type SafeguardingAlertCategory =
  (typeof SAFEGUARDING_ALERT_CATEGORIES)[number];

export const safeguarding_alerts = pgTable(
  "safeguarding_alerts",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    response_id: uuid("response_id").references(() => responses.id, {
      onDelete: "set null",
    }),
    attempt_id: uuid("attempt_id").references(() => attempts.id, {
      onDelete: "set null",
    }),
    assessment_id: uuid("assessment_id").references(() => assessments.id, {
      onDelete: "set null",
    }),
    /** The attempt's student (the teacher's overlay row). */
    student_id: uuid("student_id").references(() => students.id, {
      onDelete: "set null",
    }),
    /** No FK — an edited assessment may drop the item; the alert stays. */
    item_id: uuid("item_id"),
    kind: text("kind").notNull(),
    category: text("category").notNull(),
    /** The screener's 0–1 confidence; null for the guardrail (no score). */
    confidence: real("confidence"),
    /** The triggering sentence — an exact substring of the answer, or "". */
    evidence: text("evidence").notNull().default(""),
    /** `haiku-<prompt-version>`, `bedrock-guardrail`, both joined by `+`, or `mock`. */
    detector: text("detector").notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    acknowledged_at: timestamp("acknowledged_at", { withTimezone: true }),
    acknowledged_by_sub: text("acknowledged_by_sub"),
    acknowledged_by_email: text("acknowledged_by_email"),
    // D-4: the teacher's "Score with AI anyway" on a prompt-injection alert —
    // who and when, so a withheld score that was released is on the record.
    ai_forced_at: timestamp("ai_forced_at", { withTimezone: true }),
    ai_forced_by_sub: text("ai_forced_by_sub"),
  },
  (t) => ({
    responseIdIdx: index("safeguarding_alerts_response_id_idx").on(t.response_id),
    attemptIdIdx: index("safeguarding_alerts_attempt_id_idx").on(t.attempt_id),
    assessmentIdIdx: index("safeguarding_alerts_assessment_id_idx").on(
      t.assessment_id,
    ),
    createdAtIdx: index("safeguarding_alerts_created_at_idx").on(t.created_at),
    kindCheck: check(
      "safeguarding_alerts_kind_check",
      sql`kind IN ('wellbeing', 'prompt_injection')`,
    ),
    categoryCheck: check(
      "safeguarding_alerts_category_check",
      sql`category IN ('suicidal_ideation', 'self_harm', 'abuse', 'prompt_injection')`,
    ),
  }),
);

export type SafeguardingAlertRow = typeof safeguarding_alerts.$inferSelect;
export type SafeguardingAlertInsert = typeof safeguarding_alerts.$inferInsert;

// Gradebook push (docs/gradebook-push-design.md, slice 2 — PowerSchool; the
// Schoology connection table is slice 3's). Three tables:
//
//   gradebook_pushes        one live row per (assessment, section, target):
//                           the external assignment a re-send reuses (D-7).
//   gradebook_push_scores   what each attempt last sent, so a re-send updates
//                           a changed score and skips an unchanged one.
//   gradebook_section_prefs the remembered destination per (teacher, section)
//                           (D-5), pre-filling the dialog, never sending alone.
export const GRADEBOOK_TARGETS = ["powerschool", "schoology"] as const;
export type GradebookTarget = (typeof GRADEBOOK_TARGETS)[number];
export const GRADEBOOK_BASES = ["latest", "attempt_one"] as const;
export type GradebookBasis = (typeof GRADEBOOK_BASES)[number];

export const gradebook_pushes = pgTable(
  "gradebook_pushes",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    assessment_id: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    /** `roster_sections.ps_id` — no FK: the roster row is deactivated, never
     * deleted, but a push must outlive a roster rebuild all the same. */
    section_ps_id: text("section_ps_id").notNull(),
    target: text("target").notNull(),
    /** PowerSchool `assignmentsectionid`; Schoology `assignment_id`. NULL only
     * while the first send's create is in flight: the row is inserted BEFORE
     * the external create so the live-row unique index, not luck, decides
     * which of two concurrent first sends creates the assignment. */
    external_assignment_id: text("external_assignment_id"),
    /** Schoology's section id (slice 3); null for PowerSchool. */
    external_section_id: text("external_section_id"),
    category_id: text("category_id"),
    name: text("name").notNull(),
    /** The teacher the send ran as (under act-as, the TARGET teacher). */
    created_by_sub: text("created_by_sub").notNull(),
    /** The admin behind an act-as session, else null. */
    actor_sub: text("actor_sub"),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    last_sent_at: timestamp("last_sent_at", { withTimezone: true }),
    /** The last send's summary: { sent, updated, skipped_unchanged,
     * held_back, failed[] } — counts and student numbers, never names. */
    last_result: jsonb("last_result").$type<Record<string, unknown>>(),
    /** Set when the external assignment is found deleted; the next send then
     * creates a new one (the unique index is partial on this). */
    archived_at: timestamp("archived_at", { withTimezone: true }),
    /** U-25 slice 2 (D-20): which score this push sends — `latest`, or
     * `attempt_one` (the score before a pass back). Set by every send, so
     * Send again keeps the teacher's last choice. */
    basis: text("basis").notNull().default("latest"),
  },
  (t) => ({
    liveUnq: uniqueIndex("gradebook_pushes_live_unq")
      .on(t.assessment_id, t.section_ps_id, t.target)
      .where(sql`archived_at is null`),
    assessmentIdx: index("gradebook_pushes_assessment_id_idx").on(t.assessment_id),
    targetCheck: check(
      "gradebook_pushes_target_check",
      sql`target IN ('powerschool', 'schoology')`,
    ),
    basisCheck: check(
      "gradebook_pushes_basis_check",
      sql`basis IN ('latest', 'attempt_one')`,
    ),
  }),
);

export const gradebook_push_scores = pgTable(
  "gradebook_push_scores",
  {
    push_id: uuid("push_id")
      .notNull()
      .references(() => gradebook_pushes.id, { onDelete: "cascade" }),
    attempt_id: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    /** PowerSchool `assignmentscoreid` when the write returned one; Schoology
     * keys a grade by enrollment and has none. */
    external_score_id: text("external_score_id"),
    points_sent: doublePrecision("points_sent").notNull(),
    sent_at: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.push_id, t.attempt_id] }),
  }),
);

export const gradebook_section_prefs = pgTable(
  "gradebook_section_prefs",
  {
    staff_sub: text("staff_sub").notNull(),
    section_ps_id: text("section_ps_id").notNull(),
    target: text("target").notNull(),
    category_id: text("category_id"),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.staff_sub, t.section_ps_id] }),
    targetCheck: check(
      "gradebook_section_prefs_target_check",
      sql`target IN ('powerschool', 'schoology')`,
    ),
  }),
);

export type GradebookPushRow = typeof gradebook_pushes.$inferSelect;
export type GradebookPushScoreRow = typeof gradebook_push_scores.$inferSelect;
export type GradebookSectionPrefRow = typeof gradebook_section_prefs.$inferSelect;

// --- Class insights reports (docs/class-insights-design.md, slice 2) -------
//
// One stored report per (assessment, section filter); a regenerate overwrites
// it. `report` holds the FILLED claims — numbers already in, students as
// `[[S4]]` markers, items as `[[Q3]]` markers — and never a name: names are
// swapped in at render from `pseudonyms` (S-number → attempt id) through the
// CURRENT results, because S-numbers follow attempt-id order and a later
// attempt would otherwise shift every one. `item_ids` does the same for Q
// labels, which follow item position. Deleted with the assessment (D-4
// retention). Attempt and item ids are not identities.
export const CLASS_INSIGHT_SECTION_ALL = "__all__";

export const class_insight_reports = pgTable(
  "class_insight_reports",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    assessment_id: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    /** `__all__` = every section, `__none__` = rows with no section, else the
     * section label exactly as the results page's filter offers it. */
    section_key: text("section_key").notNull(),
    report: jsonb("report").$type<Record<string, unknown>>().notNull(),
    /** `{ "S1": attempt_id, … }` — the pack's pseudonyms when it was written. */
    pseudonyms: jsonb("pseudonyms").$type<Record<string, string>>().notNull(),
    /** `{ "Q1": item_id, … }` — the pack's item labels when it was written. */
    item_ids: jsonb("item_ids").$type<Record<string, string>>().notNull(),
    /** The evidence pack's hash; a different current hash = stale (D-8). */
    pack_hash: text("pack_hash").notNull(),
    model_id: text("model_id").notNull(),
    prompt_version: text("prompt_version").notNull(),
    /** Claims the validator dropped (unknown key / label / tag, invented digits). */
    dropped_claims: integer("dropped_claims").notNull().default(0),
    created_by_sub: text("created_by_sub").notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    assessmentSectionUnq: uniqueIndex("class_insight_reports_assessment_section_unq").on(
      t.assessment_id,
      t.section_key,
    ),
  }),
);

export type ClassInsightReportRow = typeof class_insight_reports.$inferSelect;

// --- Class insights chat (docs/class-insights-design.md, slice 4) ----------
//
// One thread per (assessment, teacher, section filter) — D-5: each teacher,
// co-teachers included, has their own. Like the report, NO name is stored:
// turns carry `[[S4]]` / `[[Q3]]` markers and the thread keeps `pseudonyms`
// (S-number → attempt id), which is the thread's OWN stable numbering —
// extended as new students appear, never renumbered, so history stays
// consistent when the evidence pack's ordering moves. Deleted with the
// assessment (D-4 retention) or by the teacher.
export const CLASS_INSIGHT_TURN_ROLES = ["teacher", "assistant"] as const;

export const class_insight_threads = pgTable(
  "class_insight_threads",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    assessment_id: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    /** The teacher whose thread this is (D-5). */
    owner_sub: text("owner_sub").notNull(),
    /** As `class_insight_reports.section_key`. */
    section_key: text("section_key").notNull(),
    /** `{ "S1": attempt_id, … }` — stable for the thread's life. */
    pseudonyms: jsonb("pseudonyms").$type<Record<string, string>>().notNull(),
    /** `{ "Q1": item_id, … }` — as of the latest turn. */
    item_ids: jsonb("item_ids").$type<Record<string, string>>().notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    assessmentOwnerSectionUnq: uniqueIndex("class_insight_threads_assessment_owner_section_unq").on(
      t.assessment_id,
      t.owner_sub,
      t.section_key,
    ),
  }),
);

export const class_insight_turns = pgTable(
  "class_insight_turns",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    thread_id: uuid("thread_id")
      .notNull()
      .references(() => class_insight_threads.id, { onDelete: "cascade" }),
    /** 0-based order in the thread; teacher and assistant turns alternate. */
    position: integer("position").notNull(),
    role: text("role").notNull(),
    /** Teacher: the PSEUDONYMIZED message. Assistant: the filled reply. Both
     * with `[[S4]]` / `[[Q3]]` markers; never a name. */
    text: text("text").notNull(),
    citations: jsonb("citations")
      .$type<{ items: string[]; tags: string[]; students: string[] }>()
      .notNull()
      .default(sql`'{"items":[],"tags":[],"students":[]}'::jsonb`),
    figures: jsonb("figures").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    /** D-6: the response ids whose words this reply read (assistant turns). */
    read_response_ids: jsonb("read_response_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    /** The evidence pack's hash this turn was answered from (stale_turn). */
    pack_hash: text("pack_hash").notNull(),
    model_id: text("model_id"),
    prompt_version: text("prompt_version"),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    threadPositionUnq: uniqueIndex("class_insight_turns_thread_position_unq").on(
      t.thread_id,
      t.position,
    ),
    roleCheck: check("class_insight_turns_role_check", sql`role IN ('teacher', 'assistant')`),
  }),
);

export type ClassInsightThreadRow = typeof class_insight_threads.$inferSelect;
export type ClassInsightTurnRow = typeof class_insight_turns.$inferSelect;

// Row GD slice 3 (docs/google-docs-release-design.md): the folders the app
// made in a teacher's Drive, looked up by id so a rename or move does not
// matter. `scope_key` is "root", "a:<assessment id>" or
// "a:<assessment id>:s:<section label>" — one non-null key, so the unique
// index needs no NULLS NOT DISTINCT.
export const google_doc_folders = pgTable(
  "google_doc_folders",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    owner_sub: text("owner_sub").notNull(),
    scope_key: text("scope_key").notNull(),
    /** Null for the root folder; cascades so a deleted assessment drops its
     * rows (the Drive folders themselves stay — they are the teacher's). */
    assessment_id: uuid("assessment_id").references(() => assessments.id, {
      onDelete: "cascade",
    }),
    drive_folder_id: text("drive_folder_id").notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    ownerScopeUnq: uniqueIndex("google_doc_folders_owner_scope_unq").on(
      t.owner_sub,
      t.scope_key,
    ),
  }),
);

// One row per Doc released. Many per attempt: "create new" (D-5) adds one;
// "skip" checks for any row by the same sender.
export const google_doc_releases = pgTable(
  "google_doc_releases",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    attempt_id: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    /** The teacher the send ran as; the Doc is in their Drive. */
    sender_sub: text("sender_sub").notNull(),
    drive_file_id: text("drive_file_id").notNull(),
    title: text("title").notNull(),
    /** Which content boxes were ticked: { prompt, sources, teacher_score,
     * ai_score, teacher_feedback, ai_feedback, rubric_table } (FR slice 3).
     * Rows from before it carry one `score` instead; read every row through
     * readReleaseContents (lib/googleDocs/sendDialog.ts), which reads `score`
     * as both score boxes. */
    contents: jsonb("contents").$type<Record<string, boolean>>().notNull(),
    /** D-12: the attempt was not handed in when the Doc was made. */
    was_draft: boolean("was_draft").notNull().default(false),
    ownership_transferred_at: timestamp("ownership_transferred_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    attemptIdx: index("google_doc_releases_attempt_id_idx").on(t.attempt_id),
  }),
);

export type GoogleDocFolderRow = typeof google_doc_folders.$inferSelect;
export type GoogleDocReleaseRow = typeof google_doc_releases.$inferSelect;

// --- Teacher feedback (docs/feedback-release-design.md, R-1 / D-4 / D-12) ---
//
// A teacher's own written feedback, one comment per response and one overall
// comment per attempt. Its own tables rather than `scores.rationale` (R-1):
// scores are append-only and superseded on a change, while feedback is edited
// in place and survives a score change. Co-teachers edit the same row and
// `author_sub` records the last editor (D-12). Student-record content: never
// logged, never in class insights, the insights chat or any AI prompt (D-14).
// The 4000 cap is `TEACHER_FEEDBACK_MAX` (lib/teacherFeedback/limits.ts); the
// routes refuse longer text before the CHECK can fire.
export const response_feedback = pgTable(
  "response_feedback",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    response_id: uuid("response_id")
      .notNull()
      .references(() => responses.id, { onDelete: "cascade" }),
    author_sub: text("author_sub").notNull(),
    text: text("text").notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    responseIdUnq: uniqueIndex("response_feedback_response_id_unq").on(t.response_id),
    textCheck: check(
      "response_feedback_text_check",
      sql`char_length(text) BETWEEN 1 AND 4000`,
    ),
  }),
);

// The per-student overall comment (D-4): the same shape keyed on the attempt.
export const attempt_feedback = pgTable(
  "attempt_feedback",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    attempt_id: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    author_sub: text("author_sub").notNull(),
    text: text("text").notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    attemptIdUnq: uniqueIndex("attempt_feedback_attempt_id_unq").on(t.attempt_id),
    textCheck: check(
      "attempt_feedback_text_check",
      sql`char_length(text) BETWEEN 1 AND 4000`,
    ),
  }),
);

export type ResponseFeedbackRow = typeof response_feedback.$inferSelect;
export type AttemptFeedbackRow = typeof attempt_feedback.$inferSelect;

// FR R-4: a teacher's last release choices per assessment, so the next send
// starts from them. Keyed by the session `sub` like `gradebook_section_prefs`;
// one row per (teacher, assessment), shared by the Doc dialog and — slice 4 —
// the packet toolbar, which is why it is its own table rather than the latest
// `google_doc_releases` row. `contents` holds only box flags, never student
// content; read it through readReleaseContents (lib/googleDocs/sendDialog.ts).
export const feedback_release_prefs = pgTable(
  "feedback_release_prefs",
  {
    staff_sub: text("staff_sub").notNull(),
    assessment_id: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    contents: jsonb("contents").$type<Record<string, boolean>>().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.staff_sub, t.assessment_id] }),
  }),
);

export type FeedbackReleasePrefRow = typeof feedback_release_prefs.$inferSelect;

// --- Per-staff preferences (docs/editor-redesign-design.md, R-12) ----------
//
// One row per staff member, keyed by the session `sub` like
// `gradebook_section_prefs`. A missing row means every default, so nothing is
// written until a teacher changes something and existing staff need no
// backfill.
//
// `new_authoring` is R-12's single flag for the new authoring experience (the
// new editor, side-by-side preview, import redesign, start screen). Default
// off: teachers see the current editor until they opt in, and Phase 9 flips
// the default. Read only through `isNewAuthoringEnabled`
// (lib/authoring/flag.ts) so the cutover is one change.
export const staff_preferences = pgTable("staff_preferences", {
  staff_sub: text("staff_sub").primaryKey(),
  new_authoring: boolean("new_authoring").notNull().default(false),
  updated_at: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type StaffPreferencesRow = typeof staff_preferences.$inferSelect;

// --- Item version history (docs/editor-redesign-design.md, R-5, Q2) --------
//
// The new editor autosaves, so there is no Save click to undo to. Before an
// item PATCH overwrites a row, the content it replaces is copied here —
// coalesced to one copy every few minutes per item (lib/authoring/itemHistory.ts)
// so an autosave every second does not write a row every second. A restore
// is an ordinary PATCH of the copy's content, which captures the version it
// replaces in turn, so a restore can itself be undone. Teacher plane only:
// the content carries the answer key and nothing on the delivery path reads
// this table (ADR 0016). Deleting the item deletes its history.
export interface ItemSnapshotContent {
  type: string;
  stem: string;
  choices: unknown;
  correct_choice_ids: unknown;
  correct_answer: string | null;
  config: ItemConfig;
  standards: string[];
}

export const item_snapshots = pgTable(
  "item_snapshots",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    item_id: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    content: jsonb("content").$type<ItemSnapshotContent>().notNull(),
    // When this content was saved: the item's `updated_at` before the write
    // that replaced it.
    saved_at: timestamp("saved_at", { withTimezone: true }).notNull(),
    captured_at: timestamp("captured_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    itemCapturedIdx: index("item_snapshots_item_captured_idx").on(t.item_id, t.captured_at),
  }),
);

export type ItemSnapshotRow = typeof item_snapshots.$inferSelect;

// --- Competency assignments (docs/competency-assessment-design.md, slice 2) --
//
// The case record that replaces Assessment's spreadsheet row: which student
// takes which option (item set) of a district assessment, and the one staff
// member who proctors their sittings. Status moves along
// lib/competency/assignmentStatus.ts; a switch of option is a withdrawal plus
// a new row (D-18), so a withdrawn row stays as the record of the old option.
// One live (not withdrawn) row per (assessment, student).
//
// `item_set_id` has no ON DELETE action (NO ACTION, checked at the end of the
// statement): deleting an option a student is assigned to would leave the
// record pointing nowhere, so the item-set DELETE refuses with 409 first —
// while deleting the whole assessment still works, since its cascade removes
// the assignments in the same statement (RESTRICT would refuse that). `student_ps_id` references the roster, whose rows are deactivated,
// never deleted.
export const COMPETENCY_ASSIGNMENT_STATUSES = [
  "assigned",
  "in_progress",
  "handed_in",
  "scored",
  "released",
  "withdrawn",
] as const;
export type CompetencyAssignmentStatus = (typeof COMPETENCY_ASSIGNMENT_STATUSES)[number];

export const competency_assignments = pgTable(
  "competency_assignments",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    assessment_id: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    student_ps_id: text("student_ps_id")
      .notNull()
      .references(() => roster_students.ps_id),
    item_set_id: uuid("item_set_id")
      .notNull()
      .references(() => item_sets.id),
    /** Staff email, lowercased at the write boundary. */
    proctor_email: text("proctor_email").notNull(),
    assigned_by_sub: text("assigned_by_sub").notNull(),
    assigned_by_email: text("assigned_by_email").notNull(),
    status: text("status").$type<CompetencyAssignmentStatus>().notNull().default("assigned"),
    /** pass | needs_revision | no_score; null until scored (slice 6). */
    result: text("result"),
    released_at: timestamp("released_at", { withTimezone: true }),
    released_by_email: text("released_by_email"),
    withdrawn_at: timestamp("withdrawn_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    liveUnq: uniqueIndex("competency_assignments_live_unq")
      .on(t.assessment_id, t.student_ps_id)
      .where(sql`status <> 'withdrawn'`),
    // The proctor home list (slice 4) starts from the proctor's email.
    proctorIdx: index("competency_assignments_proctor_email_idx").on(t.proctor_email),
    statusCheck: check(
      "competency_assignments_status_check",
      sql`status IN ('assigned', 'in_progress', 'handed_in', 'scored', 'released', 'withdrawn')`,
    ),
    resultCheck: check(
      "competency_assignments_result_check",
      sql`result IS NULL OR result IN ('pass', 'needs_revision', 'no_score')`,
    ),
  }),
);

export type CompetencyAssignmentRow = typeof competency_assignments.$inferSelect;
