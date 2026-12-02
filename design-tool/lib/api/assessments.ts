import { z } from "zod";
import { ASSET_REF_ONE_RE } from "@/lib/items/extractAssetRefs";
import { CalculatorModeSchema, CalculatorPresetSchema, StudentLayoutSchema } from "@secure-test/schema";
import { ANSWERS_RELEASE_MODES, ITEM_TYPES, STUDENT_FEEDBACK_LEVELS, TIME_LIMIT_MODES } from "@/db/schema";
import { isValidAccommodationId } from "@/lib/accommodations/catalog";
import { SectionAccommodationsSchema } from "@/lib/accommodations/sections";
import { MAX_ASSESSMENT_LIST, MAX_ITEM_LIST } from "@secure-test/schema";

const AccommodationId = z
  .string()
  .refine(isValidAccommodationId, { message: "unknown_accommodation_id" });
const AllowedAccommodations = z.array(AccommodationId).max(MAX_ASSESSMENT_LIST);
const ConstructAltering = z.array(AccommodationId).max(MAX_ASSESSMENT_LIST);
// CBA page flow (P-1): the test-level "Before you begin" text. Stem content
// rules (bold, italics, line breaks, KaTeX) but NO pictures: an `asset:` ref
// would need the asset map, export bundling and import remapping that stems
// have, and nothing carries it (review of #289). The same 20 000-character
// cap as a stimulus; the bundle schemas carry the same cap.
export const MAX_INSTRUCTIONS_CHARS = 20000;
/** The refusal code (and Zod issue message) for a picture in the instructions; the PATCH route matches on it. */
export const INSTRUCTIONS_NO_PICTURES = "instructions_no_pictures";

const Instructions = z
  .string()
  .max(MAX_INSTRUCTIONS_CHARS)
  .refine((s) => !ASSET_REF_ONE_RE.test(s), { message: INSTRUCTIONS_NO_PICTURES });
// The column also holds "none"; the bundle schema leaves the field out instead.
const CalculatorModeColumn = z.union([z.literal("none"), CalculatorModeSchema]);

export const CreateAssessmentBody = z
  .object({
    name: z.string().min(1).max(200),
    description: z.string().max(2000).default(""),
    time_limit_seconds: z.number().int().positive().nullable().optional(),
    allow_llm_authoring: z.boolean().optional().default(false),
    allow_clipboard: z.boolean().optional().default(false),
    // Client paging: default scroll (docs/client-paging-design.md, D-1).
    student_layout: StudentLayoutSchema.optional().default("scroll"),
    // Instant feedback (docs/instant-feedback-design.md, D-1 / D-4).
    student_feedback: z.enum(STUDENT_FEEDBACK_LEVELS).optional().default("off"),
    answers_release: z.enum(ANSWERS_RELEASE_MODES).optional().default("on_release"),
    // Passage highlighting (docs/passage-highlighting-design.md).
    allow_highlighting: z.boolean().optional().default(false),
    // Graphing calculator (docs/graphing-calculator-design.md D-7).
    calculator_mode: CalculatorModeColumn.optional().default("none"),
    calculator_preset: CalculatorPresetSchema.optional().default("full"),
    // CBA page flow (P-1): the "Before you begin" text. "" = none.
    instructions: Instructions.optional().default(""),
    allowed_accommodations: AllowedAccommodations.optional().default([]),
    construct_altering: ConstructAltering.optional().default([]),
  })
  .superRefine((val, ctx) => {
    const allowed = new Set(val.allowed_accommodations);
    for (const id of val.construct_altering) {
      if (!allowed.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["construct_altering"],
          message: "construct_altering_must_be_subset",
        });
        return;
      }
    }
  });
export type CreateAssessmentBody = z.infer<typeof CreateAssessmentBody>;

export const UpdateAssessmentBody = z
  .object({
    name: z.string().min(1).max(200).optional(),
    description: z.string().max(2000).optional(),
    time_limit_seconds: z.number().int().positive().nullable().optional(),
    // Working-time clock (docs/working-time-clock-design.md, D1): what the
    // limit counts. Read only when the limit is set; saved with it.
    time_limit_mode: z.enum(TIME_LIMIT_MODES).optional(),
    allow_llm_authoring: z.boolean().optional(),
    allow_clipboard: z.boolean().optional(),
    student_layout: StudentLayoutSchema.optional(),
    // Instant feedback (D-1): the two settings a Published assessment still
    // accepts — see isFeedbackSettingsOnlyPatch. `answers_released_at` is NOT
    // here: only `POST /api/assessments/[id]/release-answers` stamps it.
    student_feedback: z.enum(STUDENT_FEEDBACK_LEVELS).optional(),
    answers_release: z.enum(ANSWERS_RELEASE_MODES).optional(),
    // Passage highlighting (docs/passage-highlighting-design.md): also passes
    // the publish lock — see isFeedbackSettingsOnlyPatch.
    allow_highlighting: z.boolean().optional(),
    // Graphing calculator: part of what the test measures, so NOT among the
    // settings a Published assessment still accepts (unlike highlighting).
    calculator_mode: CalculatorModeColumn.optional(),
    calculator_preset: CalculatorPresetSchema.optional(),
    // CBA page flow (P-1): student-facing content, so NOT among the settings
    // a Published assessment still accepts — isUnlockOnlyPatch and
    // isFeedbackSettingsOnlyPatch both refuse a change to it.
    instructions: Instructions.optional(),
    allowed_accommodations: AllowedAccommodations.optional(),
    construct_altering: ConstructAltering.optional(),
    // U-18: the whole per-period value, replaced on every PATCH (the Allowed
    // tab autosaves it). Cross-field rules in the route.
    section_accommodations: SectionAccommodationsSchema.optional(),
    status: z.enum(["draft", "published"]).optional(),
    // Archive (docs/archive-and-delete-design.md, D-3). Status-only, like the
    // unlock: the route refuses a body that carries `archived` together with
    // anything else, so archiving can never smuggle an edit past the publish
    // lock.
    archived: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    // Subset check only when both arrays are present in the patch.
    // When only construct_altering is sent without allowed_accommodations,
    // the route handler must read the current row's allowed_accommodations
    // before applying the patch and call assertConstructAlteringSubset.
    if (val.construct_altering === undefined) return;
    if (val.allowed_accommodations === undefined) return;
    const allowed = new Set(val.allowed_accommodations);
    for (const id of val.construct_altering) {
      if (!allowed.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["construct_altering"],
          message: "construct_altering_must_be_subset",
        });
        return;
      }
    }
  });
export type UpdateAssessmentBody = z.infer<typeof UpdateAssessmentBody>;

/**
 * Cross-row subset assertion for PATCHes where the client sends one
 * array without the other. Returns the first offending id or null.
 */
export function findConstructAlteringSubsetViolation(
  allowed_accommodations: readonly string[],
  construct_altering: readonly string[],
): string | null {
  const allowed = new Set(allowed_accommodations);
  for (const id of construct_altering) {
    if (!allowed.has(id)) return id;
  }
  return null;
}

export const ChoiceShape = z.object({
  id: z.string().min(1),
  text: z.string(),
});

export const ItemBody = z.object({
  position: z.number().int().min(0),
  type: z.enum(ITEM_TYPES),
  stem: z.string().min(1),
  choices: z.array(ChoiceShape).max(MAX_ITEM_LIST).default([]),
  correct_choice_ids: z.array(z.string()).max(MAX_ITEM_LIST).default([]),
  correct_answer: z.string().nullable().optional(),
});
export type ItemBody = z.infer<typeof ItemBody>;
