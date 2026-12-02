import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { isStaff } from "@/lib/auth/roles";
import { PRODUCT_NAME } from "@/lib/brand";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/observability/requestId";

// Access slice 5: `/admin` joins the dashboard at the edge so a signed-out
// visitor gets the login redirect rather than the page's own 404. The page
// still refuses a non-admin itself — this prefix only decides who has a
// session at all, which is the same job it does for /dashboard.
const PROTECTED_PREFIXES = ["/dashboard", "/admin"];

function isProtected(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Batch 3 slice 2: every request gets an id here — on the request, so
 * `onRequestError` can read it out of the headers and stamp it on the
 * `server_error_events` row, and on the response as `x-request-id`, so a
 * teacher who screenshots an error screen hands over something that finds the
 * row. Behind the ALB the id IS the trace id (see lib/observability/requestId).
 *
 * The matcher therefore had to widen from `/dashboard` to everything except
 * the static asset paths; `isProtected` still decides who gets the auth
 * treatment, so nothing else about the auth behaviour moved.
 */
function withRequestId(res: NextResponse, id: string): NextResponse {
  res.headers.set(REQUEST_ID_HEADER, id);
  return res;
}

/**
 * WordPress and PHP paths, which this app has none of. Automated scanners POST
 * multipart bodies to them; in a production build Next answers a multipart
 * POST to an unknown path with a 500, so each sweep tripped the error and ALB
 * 5xx alarms. Answering here means they never reach the renderer.
 */
export function isScannerProbe(pathname: string): boolean {
  return /^\/wp-(admin|content|includes|json)(\/|$)|\.php$/i.test(pathname);
}

/**
 * Security scan 2026-12-01, F29: a multipart POST to a page path with no
 * `next-action` header is how Next submits a server action without
 * JavaScript (a form posted before hydration), and Next parses the body
 * looking for the action's `$ACTION_ID_` / `$ACTION_REF_` field. A body that
 * does not parse, or carries no such field, made Next throw — a 500 and a
 * paged `level: "error"` line for any anonymous caller, on any page path
 * (confirmed on a production build, 2026-12-01). Answered 400 here instead,
 * before the renderer. A real no-JS form post carries the field and passes.
 * The body read is bounded by `proxyClientMaxBodySize` (next.config.ts).
 */
export async function refuseUnactionablePost(req: NextRequest): Promise<NextResponse | null> {
  if (req.method !== "POST") return null;
  if (req.headers.has("next-action")) return null;
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data")) return null;
  let form: FormData;
  try {
    form = await req.clone().formData();
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  for (const key of form.keys()) {
    if (key.startsWith("$ACTION_ID_") || key.startsWith("$ACTION_REF_")) return null;
  }
  return new NextResponse(null, { status: 400 });
}

export async function proxy(req: NextRequest) {
  const requestId = resolveRequestId(req.headers);

  if (isScannerProbe(req.nextUrl.pathname)) {
    return withRequestId(new NextResponse(null, { status: 404 }), requestId);
  }

  const refused = await refuseUnactionablePost(req);
  if (refused) return withRequestId(refused, requestId);

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set(REQUEST_ID_HEADER, requestId);
  const pass = () =>
    NextResponse.next({ request: { headers: requestHeaders } });

  if (!isProtected(req.nextUrl.pathname)) {
    return withRequestId(pass(), requestId);
  }

  const cookie = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!cookie) {
    return withRequestId(redirectToLogin(req), requestId);
  }

  const secret = process.env.DESIGN_TOOL_SESSION_SECRET;
  if (!secret) {
    return withRequestId(misconfiguredResponse(requestId), requestId);
  }

  try {
    // Slice 58: verifying the signature only ever answered "is this a real
    // session". It never asked whose — so a valid STUDENT session reached the
    // teacher dashboard. The role check closes that at the edge, before any
    // page runs a query.
    const { payload } = await jwtVerify(cookie, new TextEncoder().encode(secret), {
      issuer: "secure-test/design-tool",
    });
    const role = typeof payload.role === "string" ? payload.role : null;
    if (!isStaff(role)) {
      // A student here is authenticated correctly to the wrong kind of
      // account. /login is outside the matcher, so no loop: the page reads
      // `error=student_account` and offers Sign out (which clears the cookie)
      // instead of the text/plain 403 this used to be (UX pass 1, slice 2).
      const url = req.nextUrl.clone();
      url.pathname = "/login";
      url.search = "?error=student_account";
      return withRequestId(NextResponse.redirect(url), requestId);
    }
  } catch {
    return withRequestId(redirectToLogin(req), requestId);
  }

  return withRequestId(pass(), requestId);
}

function redirectToLogin(req: NextRequest) {
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname)}`;
  return NextResponse.redirect(url);
}

/**
 * `DESIGN_TOOL_SESSION_SECRET` unset means the deploy is broken, not the
 * teacher. This used to be a `text/plain` line; it is now the same shape as
 * the error boundaries — a sentence, and the ref to hand IT.
 *
 * Hand-written HTML rather than a rendered page on purpose: proxy runs before
 * any route does, cannot import a React tree, and must not itself depend on
 * the thing that is misconfigured.
 */
export function misconfiguredPage(requestId: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${PRODUCT_NAME} is not available</title>
<style>
  body { margin:0; font: 16px/1.5 system-ui, sans-serif; color:#1c2b33; background:#f4f6f7; }
  main { max-width: 34rem; margin: 4rem auto; padding: 0 1.5rem; }
  .alert { border:1px solid #c0392b; border-left-width:4px; border-radius:6px;
           background:#fff; padding:1rem 1.25rem; }
  h1 { font-size:1.15rem; margin:0 0 .5rem; }
  code { font-size:.8rem; color:#5a6b75; }
</style></head>
<body><main><div class="alert">
<h1>${PRODUCT_NAME} can&rsquo;t start.</h1>
<p>The server is missing part of its configuration. Nothing you did caused
this, and trying again will not help until IT has looked at it.</p>
<p><code>ref ${requestId}</code></p>
</div></main></body></html>`;
}

function misconfiguredResponse(requestId: string): NextResponse {
  return new NextResponse(misconfiguredPage(requestId), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export const config = {
  // Everything except Next's own static output, the public folder, and
  // `/api/…`. (Bare `/api` stays matched: no route serves it, so the page
  // renderer answers it, and the 400 above is what keeps a multipart POST
  // there from becoming a 500.)
  //
  // Security scan 2026-12-01, F39: Next clones and buffers the body of every
  // request this proxy matches (up to `proxyClientMaxBodySize`) before the
  // route runs, so matching `/api` let any anonymous caller make the one task
  // hold ~10 MB per open connection — past the routes' own caps, which only
  // run afterwards. No `/api` route needs this proxy: none is under a
  // protected prefix, each route authenticates itself, and the request id it
  // minted is, behind the ALB, the ALB's own trace id, which
  // `requestIdFrom` (lib/observability/serverError.ts) and `requestIdOf`
  // (lib/observability/requestId.ts) read straight off the request. It also ends the
  // 2026-10-27 known gap: an import over 10 MB is no longer cut short before
  // its route's 50 MiB check. Unknown `/api` paths get a JSON 404 from
  // app/api/[...unknown]/route.ts rather than the page renderer.
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|icon.png|.*\\.woff2$).*)"],
};
