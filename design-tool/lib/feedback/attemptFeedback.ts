// Instant feedback (docs/instant-feedback-design.md, slice 1): the DB half —
// load one attempt's items, responses and FINAL scores and hand them to the
// pure builder. Called by the submit route AFTER `runAutoScoringPass`, so the
// finals it reads are the ones just written.

import { and, asc, eq, inArray } from "drizzle-orm";
import type { getDb } from "@/db/client";
import { assessments, attempt_events, items, responses, scores, students } from "@/db/schema";
import { inStudentOption, optionByStudent } from "@/lib/competency/studentItems";
import { answersShown, buildFeedback, type Feedback, type FeedbackSettings } from "./buildFeedback";

type Db = ReturnType<typeof getDb>;

export async function feedbackForAttempt(
  db: Db,
  attempt: { id: string; assessment_id: string; student_id: string },
  settings: FeedbackSettings,
): Promise<Feedback | null> {
  if (settings.student_feedback === "off") return null;
  const allItemRows = await db
    .select()
    .from(items)
    .where(eq(items.assessment_id, attempt.assessment_id))
    .orderBy(asc(items.position));
  // F-2 / D-4 (CBA): on a district assessment the student was given ONE
  // option, so feedback covers only its questions (and questions in no set),
  // as delivery and results do — never another option's keys.
  const option = await districtOptionFor(db, attempt);
  const itemRows = allItemRows.filter((i) => inStudentOption(i, option));
  const responseRows = await db
    .select()
    .from(responses)
    .where(eq(responses.attempt_id, attempt.id));
  const finalRows =
    responseRows.length > 0
      ? await db
          .select()
          .from(scores)
          .where(
            and(
              inArray(
                scores.response_id,
                responseRows.map((r) => r.id),
              ),
              // Finals only: a proposed AI score is not a result (the results
              // matrix's rule), and research rows are invisible everywhere.
              eq(scores.status, "final"),
            ),
          )
      : [];
  const itemByResponse = new Map(responseRows.map((r) => [r.id, r.item_id]));
  const finals = new Map<string, { points: number; max_points: number }>();
  for (const s of finalRows) {
    const itemId = itemByResponse.get(s.response_id);
    if (itemId) finals.set(itemId, { points: s.points, max_points: s.max_points });
  }
  return buildFeedback({
    settings,
    items: itemRows,
    responses: new Map(
      responseRows.map((r) => [r.item_id, r.response as Record<string, unknown>]),
    ),
    finals,
  });
}

async function districtOptionFor(
  db: Db,
  attempt: { assessment_id: string; student_id: string },
): Promise<string | undefined> {
  const [scope] = await db
    .select({ assigned_scope: assessments.assigned_scope })
    .from(assessments)
    .where(eq(assessments.id, attempt.assessment_id))
    .limit(1);
  if (scope?.assigned_scope !== "district") return undefined;
  const [owner] = await db
    .select({ ps: students.roster_ps_id })
    .from(students)
    .where(eq(students.id, attempt.student_id))
    .limit(1);
  if (!owner?.ps) return undefined;
  return (await optionByStudent(db, attempt.assessment_id, [owner.ps])).get(owner.ps);
}

/** D-5: record what was shown — one `feedback_shown` row per shown feedback. */
export async function recordFeedbackShown(
  db: Db,
  attemptId: string,
  feedback: Feedback,
  settings: FeedbackSettings,
): Promise<void> {
  await db.insert(attempt_events).values({
    attempt_id: attemptId,
    kind: "feedback_shown",
    detail: {
      level: feedback.level,
      earned: feedback.earned,
      max_auto: feedback.max_auto,
      answers_shown: answersShown(settings),
    },
  });
}

/**
 * What this attempt's hand-in was shown (D-5): the `detail` of its first
 * `feedback_shown` event ({} if that row has none), or null when it was
 * shown no feedback.
 */
export async function feedbackShownDetail(
  db: Db,
  attemptId: string,
): Promise<Record<string, unknown> | null> {
  const [row] = await db
    .select({ detail: attempt_events.detail })
    .from(attempt_events)
    .where(and(eq(attempt_events.attempt_id, attemptId), eq(attempt_events.kind, "feedback_shown")))
    .orderBy(asc(attempt_events.at))
    .limit(1);
  return row ? (row.detail ?? {}) : null;
}
