import { NextResponse } from "next/server";
import { headers } from "next/headers";
import {
  readSessionFromCookies,
  verifySessionJWT,
  type SessionPayload,
} from "@/lib/auth/session";
import { mapRole, type PrincipalRole } from "@/lib/auth/roles";
import { clientAtLeast } from "@/lib/items/clientSupport";

export type SessionOrResponse =
  | { ok: true; session: SessionPayload }
  | { ok: false; response: NextResponse };

/**
 * Slice 58: reads the session from either an `Authorization: Bearer` header or
 * the session cookie.
 *
 * Bearer is checked first and exists for the native macOS client, which has no
 * browser cookie jar and should not be made to emulate one. The cookie remains
 * the web dashboard's mechanism. Both carry the same HS256 session JWT — one
 * token type, two transports, so there is a single place where a session is
 * minted and a single place where it is verified.
 */
async function readSession(): Promise<SessionPayload | null> {
  const bearer = await readBearerToken();
  if (bearer) {
    try {
      return await verifySessionJWT(bearer);
    } catch {
      // A malformed or expired bearer token is not a reason to fall through to
      // the cookie: the caller told us which credential to use, and silently
      // authenticating them as somebody else would be worse than refusing.
      return null;
    }
  }
  return readSessionFromCookies();
}

async function readBearerToken(): Promise<string | null> {
  const store = await headers();
  const raw = store.get("authorization") ?? store.get("Authorization");
  if (!raw) return null;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match?.[1]?.trim() || null;
}

function unauthenticated(): NextResponse {
  return NextResponse.json({ ok: false, error: "unauthenticated" }, { status: 401 });
}

function forbidden(): NextResponse {
  return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
}

/**
 * Any authenticated principal, whatever its role. Prefer `requireStaff` or
 * `requireStudent`: a route that genuinely serves both is rare, and reaching for
 * this one by default is how the role check gets skipped.
 */
export async function requireSession(): Promise<SessionOrResponse> {
  const session = await readSession();
  if (!session) return { ok: false, response: unauthenticated() };
  return { ok: true, session };
}

async function requireRole(expected: PrincipalRole): Promise<SessionOrResponse> {
  const session = await readSession();
  if (!session) return { ok: false, response: unauthenticated() };
  if (mapRole(session.role) !== expected) {
    // 403 rather than 401: the credential is valid, the principal is simply not
    // permitted here. Returning 401 would invite a client to re-authenticate in
    // a loop it can never win.
    return { ok: false, response: forbidden() };
  }
  return { ok: true, session };
}

/**
 * Teacher-facing surfaces. Ownership is still checked separately by every
 * caller — this only answers whether the principal is the right KIND, which
 * `owner_sub === session.sub` never did.
 */
export async function requireStaff(): Promise<SessionOrResponse> {
  return requireRole("staff");
}

/** Student-facing surfaces (delivery, attempts, responses — Group C). */
export async function requireStudent(): Promise<SessionOrResponse> {
  return requireRole("student");
}

/**
 * Practice sittings (docs/practice-sitting-design.md, D-3): the student-plane
 * routes also admit a STAFF principal, who can only ever reach a practice
 * sitting that names their own sub — a staff member sitting their own test on
 * their own Mac, through the very routes a student uses.
 *
 * The role gate is the only thing that widens here. The marker the resolvers
 * read is the session's own `role` (`isStaff(session.role)` in
 * `resolveStudentForOwner` / `listMySittings`), so no route changes shape and
 * every later student-side feature works for practice for free. Every other
 * role (a guardian, a pre-slice-77 session) is still 403.
 */
export async function requireStudentOrPractice(
  opts: { versionHeaderOptional?: boolean } = {},
): Promise<SessionOrResponse> {
  const session = await readSession();
  if (!session) return { ok: false, response: unauthenticated() };
  const role = mapRole(session.role);
  if (role !== "student" && role !== "staff") {
    return { ok: false, response: forbidden() };
  }
  // Security scan F32 (James, 2026-12-01: the student plane refuses requests
  // that are not from the lockdown client). Every shipped client from 2.0.0
  // sends `X-SecureTest-Version` on every request to these routes, and no web
  // page calls them. The header is not proof — anyone holding a session can
  // send it — so it only closes the plain-browser path and the ≤ 1.4.0
  // exemptions the time and rejoin gates used to grant; proving the client
  // itself needs client attestation (a later client release). The one
  // request a shipped client sends without the header is the drawing-upload
  // PUT to this app (local storage only; production uploads go to S3), which
  // passes `versionHeaderOptional`.
  if (!opts.versionHeaderOptional) {
    const version = (await headers()).get(CLIENT_VERSION_HEADER);
    if (!clientAtLeast(version, MIN_STUDENT_PLANE_CLIENT_VERSION)) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            ok: false,
            error: "client_update_required",
            min_version: MIN_STUDENT_PLANE_CLIENT_VERSION,
          },
          { status: 409 },
        ),
      };
    }
  }
  return { ok: true, session };
}

/** The header every SecureTest client since v1.5.0 sends with its version. */
export const CLIENT_VERSION_HEADER = "x-securetest-version";

/**
 * The oldest client the student plane serves (security scan F3/F14/F32,
 * James 2026-12-01: v2.0.0 shipped 2026-10-24 and the fleet has auto-updated
 * past it). Older clients are refused with 409 `client_update_required`.
 */
export const MIN_STUDENT_PLANE_CLIENT_VERSION = "2.0.0";
