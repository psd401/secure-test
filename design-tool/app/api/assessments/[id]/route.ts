import { NextResponse } from "next/server";
import { and, asc, count, eq, gt, isNull, notInArray, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  access_grants,
  assessments,
  assessment_student_overrides,
  attempts,
  items,
  test_sessions,
} from "@/db/schema";
import { requireStaff } from "@/lib/api/requireSession";
import {
  INSTRUCTIONS_NO_PICTURES,
  UpdateAssessmentBody,
  findConstructAlteringSubsetViolation,
} from "@/lib/api/assessments";
import {
  isFeedbackSettingsOnlyPatch,
  isUnlockOnlyPatch,
  requireDraft,
} from "@/lib/api/requireDraft";
import { UUID_RE } from "@/lib/uuid";
import { authorizeAssessment } from "@/lib/api/access";
import { validateSectionAccommodations } from "@/lib/accommodations/sections";
import { sectionsTaughtForAssessment } from "@/lib/accommodations/coTeacherRecords";
import { JSON_BODY_LIMITS, readJsonBody } from "@/lib/api/jsonBody";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  // A read of the assessment and its items — `view`, the same level the results
  // and export routes take (export carries the answer keys too, so `view` is
  // already the level at which a key is readable).
  const access = await authorizeAssessment(getDb(), auth.session, id, "view", "read");
  if (!access.ok) return access.response;
  const db = getDb();
  const itemRows = await db
    .select()
    .from(items)
    .where(eq(items.assessment_id, id))
    .orderBy(asc(items.position));
  return NextResponse.json({ assessment: access.assessment, items: itemRows });
}

export async function PATCH(req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  let body;
  let rawKeys: string[] = [];
  const bodyRead = await readJsonBody(req, JSON_BODY_LIMITS.default);
  if (!bodyRead.ok) return bodyRead.response;
  try {
    const raw = bodyRead.parse();
    const parsed = UpdateAssessmentBody.safeParse(raw);
    if (!parsed.success) {
      // A picture in "Before you begin" gets its own code, so the editor can
      // say what to change instead of the generic "isn't complete" copy.
      const noPictures = parsed.error.issues.some((i) => i.message === INSTRUCTIONS_NO_PICTURES);
      return NextResponse.json(
        { ok: false, error: noPictures ? INSTRUCTIONS_NO_PICTURES : "invalid_body" },
        { status: 400 },
      );
    }
    body = parsed.data;
    rawKeys =
      raw && typeof raw === "object" && !Array.isArray(raw)
        ? Object.keys(raw as Record<string, unknown>)
        : [];
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 });
  }

  // Archive (docs/archive-and-delete-design.md, D-3) is the SECOND status-only
  // PATCH beside the unlock, and stays status-only: a body carrying `archived`
  // alongside any other key is refused outright rather than half-applied.
  const isArchivePatch = body.archived !== undefined;
  if (isArchivePatch && rawKeys.length !== 1) {
    return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 });
  }

  // Access slice 2: this one route carries two different levels, because it
  // carries two different acts. A settings / publish / unlock PATCH is `edit` —
  // what a co-teacher does. Archiving is `own`: the note's ladder puts archive
  // beside share and delete, and the archive PATCH is already required to be
  // status-only, so the two never arrive together and the level is unambiguous.
  const access = await authorizeAssessment(
    getDb(),
    auth.session,
    id,
    isArchivePatch ? "own" : "edit",
    "write",
  );
  if (!access.ok) return access.response;

  // Archive runs BEFORE the publish lock and is accepted on a published row:
  // the lock exists so a delivered bundle cannot change under a student, and
  // archiving changes no content. A published assessment stays published while
  // archived, so unarchiving restores it exactly.
  if (isArchivePatch) {
    const db = getDb();
    const archived = body.archived === true;
    // Idempotent, and deliberately not a re-stamp: archiving an already
    // archived row keeps its original date (the list shows it) and skips the
    // open-sitting guard, since the state asked for is already the state.
    if (archived === (access.assessment.archived_at !== null)) {
      return NextResponse.json({ assessment: access.assessment });
    }
    if (archived) {
      // The same rule the delete-attempt route applies: close the sittings
      // first. An expired-but-unclosed sitting counts as closed, as everywhere
      // else — nothing flips status the moment a sitting expires.
      const [openSitting] = await db
        .select({ id: test_sessions.id })
        .from(test_sessions)
        .where(
          and(
            eq(test_sessions.assessment_id, id),
            eq(test_sessions.status, "open"),
            gt(test_sessions.expires_at, new Date()),
          ),
        )
        .limit(1);
      if (openSitting) {
        return NextResponse.json(
          { ok: false, error: "session_open" },
          { status: 409 },
        );
      }
    }
    const [updated] = await db
      .update(assessments)
      .set({ archived_at: archived ? new Date() : null, updated_at: new Date() })
      // Keyed on the id alone: `authorizeAssessment` above already proved the
      // caller may write this row, and repeating the owner predicate here would
      // silently update nothing once a grant (slice 2) is the reason they may.
      .where(eq(assessments.id, id))
      .returning();
    return NextResponse.json({ assessment: updated });
  }

  // Slice 19 publish lock: while published, accept ONLY the unlock —
  // a PATCH that flips status back to draft and CHANGES nothing else.
  // This is the unlock chokepoint.
  //
  // C9: the check used to require a body with exactly one key. The editor's
  // saveMetadata always sends all six metadata fields, so the unlock the lock
  // banner told the teacher to perform 409'd every single time. It now keys on
  // changed fields rather than present fields — see isUnlockOnlyPatch.
  //
  // Instant feedback (docs/instant-feedback-design.md, D-1): the second door
  // through the lock is a PATCH whose only changes are the two feedback
  // settings — neither rides the delivery bundle. Passage highlighting's
  // `allow_highlighting` shares that door (an aid, not part of answering).
  if (access.assessment.status === "published") {
    if (
      !isUnlockOnlyPatch(body, access.assessment) &&
      !isFeedbackSettingsOnlyPatch(body, access.assessment)
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "assessment_published_editing_locked",
          hint: "Set status: 'draft' (leaving other fields unchanged) to re-enable edits.",
        },
        { status: 409 },
      );
    }
  }

  // Cross-row subset invariant for construct_altering.
  // Three patch shapes to handle:
  //   1. Both arrays present  → Zod superRefine already enforced subset.
  //   2. Only construct_altering present → compare against current row.
  //   3. Only allowed_accommodations present (shrinking) → auto-clamp
  //      the current construct_altering down to the new subset.
  const patch: Record<string, unknown> = { ...body };
  if (
    body.construct_altering !== undefined &&
    body.allowed_accommodations === undefined
  ) {
    const currentAllowed = (access.assessment.allowed_accommodations ?? []) as string[];
    const violation = findConstructAlteringSubsetViolation(
      currentAllowed,
      body.construct_altering,
    );
    if (violation !== null) {
      return NextResponse.json(
        {
          ok: false,
          error: "construct_altering_must_be_subset",
          orphan_id: violation,
        },
        { status: 400 },
      );
    }
  } else if (
    body.allowed_accommodations !== undefined &&
    body.construct_altering === undefined
  ) {
    const currentCA = (access.assessment.construct_altering ?? []) as string[];
    if (currentCA.length > 0) {
      const newAllowed = new Set(body.allowed_accommodations);
      patch.construct_altering = currentCA.filter((id) => newAllowed.has(id));
    }
  }

  // U-18: per-period settings are checked against the test's list as it will
  // be after this PATCH (13.8 grants within the period's list; a school /
  // district test's period list only narrows).
  if (body.section_accommodations !== undefined) {
    const check = validateSectionAccommodations(
      body.section_accommodations,
      (body.allowed_accommodations ?? access.assessment.allowed_accommodations ?? []) as string[],
      access.assessment.assigned_scope,
    );
    if (!check.ok) {
      return NextResponse.json(
        { ok: false, error: check.error, section_ps_id: check.section_ps_id, tool_id: check.tool_id },
        { status: 400 },
      );
    }
    // A period key names a class list the preview reads, so a NEW key must
    // be a period the owner or a co-teacher teaches now — the set the picker
    // offers (section-options). A key already stored stays editable, so a
    // period that has left the roster can still be changed or removed.
    const stored = new Set(Object.keys(access.assessment.section_accommodations ?? {}));
    const added = Object.keys(body.section_accommodations).filter((psId) => !stored.has(psId));
    if (added.length > 0) {
      const taught = new Set(
        (await sectionsTaughtForAssessment(getDb(), access.assessment)).map((s) => s.ps_id),
      );
      const untaught = added.find((psId) => !taught.has(psId));
      if (untaught !== undefined) {
        return NextResponse.json(
          { ok: false, error: "section_not_taught", section_ps_id: untaught },
          { status: 400 },
        );
      }
    }
  }

  const db = getDb();

  // D15: when allowed_accommodations shrinks, construct_altering is clamped
  // above — but per-student overrides were left untouched, so an override for
  // a now-disallowed tool survived and was still served. That is the exact
  // invariant the overrides POST route enforces on write
  // ("tool_not_in_allowed_accommodations"), broken after the fact by an edit
  // to the parent. Delete the orphans in the same transaction as the update so
  // the two can't diverge.
  // U-18 (17.2): an exception may name a tool a class period allows, so the
  // ones to keep are the test's new list plus every period's list.
  const nextPeriods = (body.section_accommodations ?? access.assessment.section_accommodations ?? {}) as Record<
    string,
    { allowed: string[] | null }
  >;
  const nextAllowed =
    body.allowed_accommodations !== undefined
      ? [
          ...new Set([
            ...body.allowed_accommodations,
            ...Object.values(nextPeriods).flatMap((c) => c.allowed ?? []),
          ]),
        ]
      : null;

  const [updated] = await db.transaction(async (tx) => {
    const rows = await tx
      .update(assessments)
      .set({ ...patch, updated_at: new Date() })
      // Keyed on the id alone: `authorizeAssessment` above already proved the
      // caller may write this row, and repeating the owner predicate here would
      // silently update nothing once a grant (slice 2) is the reason they may.
      .where(eq(assessments.id, id))
      .returning();
    if (nextAllowed !== null) {
      const keep = nextAllowed;
      await tx
        .delete(assessment_student_overrides)
        .where(
          and(
            eq(assessment_student_overrides.assessment_id, id),
            keep.length > 0
              ? notInArray(assessment_student_overrides.tool_id, keep)
              : undefined,
          ),
        );
    }
    return rows;
  });
  return NextResponse.json({ assessment: updated });
}

export async function DELETE(_req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  const access = await authorizeAssessment(getDb(), auth.session, id, "own", "write");
  if (!access.ok) return access.response;

  // C10: every edit path on a published assessment 409s, but DELETE had no
  // publish guard at all — the published assessment and all its items
  // hard-deleted with a 204. Deleting is a bigger change than editing, so it
  // gets the same lock. With C9 fixed, "unlock to draft, then delete" is a
  // reachable path.
  const draftGuard = requireDraft(access.assessment);
  if (draftGuard) return draftGuard;

  const db = getDb();

  // D-1 (docs/archive-and-delete-design.md): deleting a draft with attempts
  // on it would hard-delete every response/upload with no audit trail — the
  // delete-attempt route (docs/reporting-design.md) is the only sanctioned
  // way to remove student work, one attempt at a time. Refuse instead of
  // deleting quietly; the dialog reads this as "archive instead".
  const [attemptCountRow] = await db
    .select({ n: count() })
    .from(attempts)
    .where(eq(attempts.assessment_id, id));
  const n = attemptCountRow?.n ?? 0;
  if (n > 0) {
    return NextResponse.json(
      { ok: false, error: "has_attempts", attempts: n },
      { status: 409 },
    );
  }

  // 2026-10-18: access_grants holds the assessment id as text (scope_id), so
  // no foreign key removes its grants and they outlived the assessment. They
  // are revoked rather than deleted — a revoked grant stays as the record,
  // the same as the revoke route.
  await db.transaction(async (tx) => {
    await tx
      .update(access_grants)
      .set({ revoked_at: sql`now()` })
      .where(
        and(
          eq(access_grants.scope_kind, "assessment"),
          eq(access_grants.scope_id, id),
          isNull(access_grants.revoked_at),
        ),
      );
    await tx.delete(assessments).where(eq(assessments.id, id));
  });
  return new NextResponse(null, { status: 204 });
}
