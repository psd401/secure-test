// The grantee accepts their co-teacher grant on ONE assessment
// (docs/access-model-design.md, D-2). Until they do, the grant opens the
// assessment at its level but does not make them a co-teacher: the owner,
// who made the grant alone, does not see their class periods, class lists or
// records (`coTeacherEmailsFor`, `relatedTeacherEmails`).
//
// The grantee's own act, so it needs no level on the assessment — only a live
// grant held by the caller's own email. Safe to call twice.
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { requireStaff } from "@/lib/api/requireSession";
import { notFoundResponse } from "@/lib/api/access";
import { acceptAssessmentGrant } from "@/lib/api/grants";
import { UUID_RE } from "@/lib/uuid";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(_req: Request, ctx: RouteContext) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  // Consent is the grantee's to give; an admin acting as them cannot give it.
  if (auth.session.actor_sub) {
    return NextResponse.json({ ok: false, error: "not_while_acting_as" }, { status: 403 });
  }
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  const accepted = await acceptAssessmentGrant(getDb(), auth.session.email, id);
  // No live grant held by this email is the same 404 as no assessment (D-3).
  if (!accepted) return notFoundResponse();
  return NextResponse.json({ ok: true, accepted_at: accepted.accepted_at });
}
