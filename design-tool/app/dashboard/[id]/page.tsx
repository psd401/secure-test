import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { asc, count, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { attempts, items, type ItemType, type TimeLimitMode } from "@/db/schema";
import { loadItemSetsInOrder } from "@/lib/api/itemSets";
import { readStaffSessionFromCookies } from "@/lib/auth/session";
import { AssessmentEditor } from "./AssessmentEditor";
import { AssessmentIdProvider } from "@/components/app/AssessmentIdContext";
import { UUID_RE } from "@/lib/uuid";
import { authorizeAssessment, pageAssessment } from "@/lib/api/access";
import { healAssessmentOwnerEmail, markAssessmentGrantSeen } from "@/lib/api/grants";
import type { AnswersReleaseSetting, FeedbackLevelSetting } from "@/lib/feedback/settingsUi";
import { orderBlanksByStem } from "@/lib/items/fillBlankEditor";
import { isNewAuthoringEnabled } from "@/lib/authoring/flag";
import { isCompetencyAdmin } from "@/lib/auth/admin";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

// UX pass 1, slice 2: the tab is named after the assessment — for its owner
// only, so a guessed id learns nothing from the title either.
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const session = await readStaffSessionFromCookies();
  const { id } = await params;
  if (!session || !UUID_RE.test(id)) return { title: "Assessment" };
  const row = await pageAssessment(getDb(), session, id, "view", "read");
  return { title: row?.name ?? "Assessment" };
}

export default async function AssessmentEditorPage({ params }: PageProps) {
  const session = await readStaffSessionFromCookies();
  if (!session) {
    redirect("/login?next=/dashboard");
  }
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    notFound();
  }

  const db = getDb();
  // UX pass 1, slice 3: someone else's assessment is a 404, the same posture
  // as the API routes — a guessed id learns nothing. Access slice 1 (D-3) put
  // that decision in one place for pages and routes alike. Access slice 3
  // needs `via` and `level` too, to gate the owner-only actions in the
  // header and Settings tab and to label a co-teacher's editor — so this
  // calls `authorizeAssessment` directly rather than the page wrapper.
  const access = await authorizeAssessment(db, session, id, "edit", "read");
  if (!access.ok) {
    notFound();
  }
  const assessment = access.assessment;
  // Share notifications: a co-teacher opening the assessment clears its "New"
  // on their home list. An admin acting as the teacher does not.
  if (access.via === "grant" && !session.actor_sub) {
    await markAssessmentGrantSeen(db, session.email, id);
  }
  if (access.via === "owner" && !assessment.owner_email) {
    await healAssessmentOwnerEmail(db, session, id);
  }

  const itemRows = await db
    .select()
    .from(items)
    .where(eq(items.assessment_id, id))
    .orderBy(asc(items.position));
  // E5 slice 1: the stimulus sets, in assessment order.
  const itemSetRows = await loadItemSetsInOrder(id);
  // D-1 (docs/archive-and-delete-design.md): the Settings-tab delete action
  // needs this to decide whether to offer "Delete draft" or "N attempts —
  // archive instead" without a round trip to the DELETE route first.
  // R-12 (docs/editor-redesign-design.md): the new editor, for staff who opted in.
  const newAuthoring = await isNewAuthoringEnabled(db, session);
  const [attemptCountRow] = await db
    .select({ n: count() })
    .from(attempts)
    .where(eq(attempts.assessment_id, id));

  return (
    // Phase 5 slice B (R-11): the new editor needs the width for the
    // side-by-side preview (≥ 1280 px); the current editor is unchanged.
    <main className={newAuthoring ? "mx-auto max-w-screen-2xl px-6 py-10" : "mx-auto max-w-4xl px-6 py-10"}>
      <AssessmentIdProvider id={assessment.id}>
        <AssessmentEditor
          newAuthoring={newAuthoring}
          showAssignments={assessment.assigned_scope === "district" && isCompetencyAdmin(session)}
          canManageCompetency={isCompetencyAdmin(session)}
          initialItemSets={itemSetRows.map((s) => ({
            id: s.id,
            stimulus_text: s.stimulus_text,
            // Multi-source stimulus slice 2: the set's labelled sources.
            sources: s.sources ?? [],
            // CBA page flow: the student's own answers shown as source tabs.
            answer_sources: s.answer_sources ?? [],
            layout: s.layout as "inline" | "own_page" | "side_by_side",
            source: s.source,
          }))}
          assessment={{
            id: assessment.id,
            name: assessment.name,
            description: assessment.description,
            status: assessment.status,
            allow_llm_authoring: assessment.allow_llm_authoring,
            time_limit_seconds: assessment.time_limit_seconds,
            time_limit_mode: assessment.time_limit_mode as TimeLimitMode,
            student_layout: assessment.student_layout as "scroll" | "paged",
            student_feedback: assessment.student_feedback as FeedbackLevelSetting,
            answers_release: assessment.answers_release as AnswersReleaseSetting,
            answers_released_at: assessment.answers_released_at
              ? assessment.answers_released_at.toISOString()
              : null,
            allow_highlighting: assessment.allow_highlighting,
            instructions: assessment.instructions,
            calculator_mode: assessment.calculator_mode as "none" | "four_function" | "scientific" | "graphing",
            calculator_preset: assessment.calculator_preset as "full" | "state_wa",
            allowed_accommodations: (assessment.allowed_accommodations ??
              []) as string[],
            construct_altering: (assessment.construct_altering ?? []) as string[],
            section_accommodations: assessment.section_accommodations ?? {},
            assigned_scope: assessment.assigned_scope,
            attempt_count: attemptCountRow?.n ?? 0,
            archived_at: assessment.archived_at ? assessment.archived_at.toISOString() : null,
            competency: assessment.competency_pass_min_points != null,
            competency_pass_min_points: assessment.competency_pass_min_points,
          }}
          access={{
            level: access.level,
            via: access.via,
            owner_email: assessment.owner_email,
          }}
          initialItems={itemRows.map((r) => ({
            id: r.id,
            position: r.position,
            item_set_id: r.item_set_id,
            type: r.type as ItemType,
            stem: r.stem,
            choices: (r.choices ?? []) as { id: string; text: string }[],
            correct_choice_ids: (r.correct_choice_ids ?? []) as string[],
            correct_answer: r.correct_answer,
            max_word_count: r.config?.max_word_count ?? null,
            placeholder: r.config?.placeholder ?? null,
            rich_text: r.config?.rich_text ? true : null,
            show_word_count: r.config?.show_word_count ? true : null,
            unscored: r.config?.unscored ? true : null,
            no_calculator: r.config?.no_calculator ? true : null,
            page_break_before: r.config?.page_break_before ? true : null,
            graph: r.config?.graph ?? null,
            board: r.config?.graph_board ?? null,
            graph_key: r.config?.graph_key ?? null,
            rubric: r.config?.rubric ?? null,
            rubric_id: r.config?.rubric_id ?? null,
            pairs: r.config?.pairs ?? null,
            sequence: r.config?.sequence ?? null,
            image_asset_id: r.config?.image_asset_id ?? null,
            regions: r.config?.regions ?? null,
            correct_region_ids: r.config?.correct_region_ids ?? null,
            prompt_asset_id: r.config?.prompt_asset_id ?? null,
            canvas: r.config?.canvas ?? null,
            columns: r.config?.columns ?? null,
            rows: r.config?.rows ?? null,
            corner: r.config?.corner ?? null,
            cell_keys: r.config?.cell_keys ?? null,
            // FB slice 2: stem order, as the editor keeps it (lib/items/fillBlankEditor.ts).
            blanks: r.config?.blanks ? orderBlanksByStem(r.stem, r.config.blanks) : null,
            exact_form: r.config?.exact_form ?? null,
            scoring_method: r.config?.scoring_method ?? null,
            standards: Array.isArray(r.standards) ? r.standards : [],
            points: r.points ?? null,
          }))}
        />
      </AssessmentIdProvider>
    </main>
  );
}
