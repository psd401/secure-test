import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveExpectedAudience, verifyIdToken } from "@/lib/auth/verifyIdToken";
import { sessionFromIdTokenClaims } from "@/lib/auth/identity";
import { isStaff } from "@/lib/auth/roles";
import { mintSessionJWT, sessionCookieAttributes } from "@/lib/auth/session";
import { JSON_BODY_LIMITS, readJsonBody } from "@/lib/api/jsonBody";

const ExchangeBody = z.object({
  id_token: z.string().min(1),
  // Optional per-request overrides honored only when ALLOW_TEST_ISSUER=1
  // (server-only var; never NEXT_PUBLIC_*, which ships to the client bundle).
  test_issuer: z.string().url().optional(),
  test_jwks: z.unknown().optional(),
});

/**
 * The test-issuer escape hatch lets the caller name its own issuer + JWKS, i.e.
 * mint a session for any `sub` with a self-signed token. It must never be
 * reachable in a deployed build, so it is gated on a server-only var AND hard
 * fails when NODE_ENV=production regardless of how that var is set.
 */
function testIssuerAllowed(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  return process.env.ALLOW_TEST_ISSUER === "1";
}

export async function POST(req: Request) {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ALLOW_TEST_ISSUER === "1"
  ) {
    return NextResponse.json(
      { ok: false, error: "ALLOW_TEST_ISSUER must not be set in production" },
      { status: 500 },
    );
  }

  let parsed;
  const bodyRead = await readJsonBody(req, JSON_BODY_LIMITS.small);
  if (!bodyRead.ok) return bodyRead.response;
  try {
    parsed = ExchangeBody.parse(bodyRead.parse());
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "invalid request body" },
      { status: 400 },
    );
  }

  const allowTestIssuer = testIssuerAllowed();
  const issuer = allowTestIssuer && parsed.test_issuer
    ? parsed.test_issuer
    : process.env.OIDC_ISSUER;
  if (!issuer) {
    return NextResponse.json(
      { ok: false, error: "OIDC_ISSUER not configured" },
      { status: 500 },
    );
  }

  // Mirror the callback route: never leave `audience` undefined, or jose skips
  // the aud check and a token minted for another client at the same issuer
  // becomes a valid session.
  const audience = resolveExpectedAudience();
  if (!audience) {
    return NextResponse.json(
      { ok: false, error: "OIDC_AUDIENCE or OIDC_CLIENT_ID must be set" },
      { status: 500 },
    );
  }

  let claims;
  try {
    claims = await verifyIdToken(parsed.id_token, {
      issuer,
      audience,
      jwks: allowTestIssuer && parsed.test_jwks
        ? (parsed.test_jwks as Parameters<typeof verifyIdToken>[1]["jwks"])
        : undefined,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "verification failed";
    return NextResponse.json({ ok: false, error: message }, { status: 401 });
  }

  // Slice 77: same decision as the browser callback, same code. The token
  // verified, so a refusal here is about the ACCOUNT — wrong domain or an
  // unverified address — and gets a 403 the client can show as such, not a
  // 401 that would invite re-authentication in a loop it cannot win.
  const identity = sessionFromIdTokenClaims(claims);
  if (!identity.ok) {
    if (identity.reason === "no_sub") {
      return NextResponse.json(
        { ok: false, error: "id_token has no sub claim" },
        { status: 401 },
      );
    }
    return NextResponse.json(
      { ok: false, error: "account_not_allowed" },
      { status: 403 },
    );
  }
  const sessionPayload = identity.payload;

  // Security scan F22 (2026-12-01): a student signs in only through the
  // native client. A token minted for the WEB client id (the browser
  // callback's, `OIDC_CLIENT_ID`) is refused for a student, as the callback
  // itself refuses them — but only where the audience list also names
  // another (native) client, so a single-client dev setup keeps working.
  if (!isStaff(sessionPayload.role) && mintedForWebClient(claims.aud)) {
    return NextResponse.json({ ok: false, error: "student_account" }, { status: 403 });
  }

  const sessionJwt = await mintSessionJWT(sessionPayload);
  const cookie = sessionCookieAttributes();

  // The client keeps the JWT and sends it as a bearer token (slice 58).
  const res = NextResponse.json({
    ok: true,
    sub: sessionPayload.sub,
    role: sessionPayload.role,
    email: sessionPayload.email,
    session_token: sessionJwt,
  });
  // No browser cookie from here (security scan F55): this route has no state or
  // nonce tying the token to the browser that sends it, so a cookie would let
  // another site sign a teacher in to somebody else's account. Browsers sign in
  // through the callback route. The test-issuer setup (never production) keeps
  // the cookie for its curl smoke test, staff only (F22).
  if (!allowTestIssuer || !isStaff(sessionPayload.role)) return res;
  res.cookies.set({
    name: cookie.name,
    value: sessionJwt,
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    sameSite: cookie.sameSite,
    path: cookie.path,
    maxAge: cookie.maxAge,
  });
  return res;
}

/** Was this id_token minted for the web client, with a native client also configured? */
function mintedForWebClient(aud: unknown): boolean {
  const web = process.env.OIDC_CLIENT_ID?.trim();
  const expected = resolveExpectedAudience();
  if (!web || !Array.isArray(expected) || !expected.some((id) => id !== web)) return false;
  const auds = Array.isArray(aud) ? aud : [aud];
  return auds.includes(web);
}
