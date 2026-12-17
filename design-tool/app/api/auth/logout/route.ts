import { NextResponse } from "next/server";
import { appOrigin } from "@/lib/auth/appOrigin";
import { isSameOriginRequest } from "@/lib/auth/sameOrigin";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";

function redirectToLogin(req: Request) {
  const url = new URL("/login", appOrigin(req));
  const res = NextResponse.redirect(url.toString(), { status: 302 });
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    path: "/",
    maxAge: 0,
  });
  return res;
}

// POST only, and only from the app's own pages (the Sign out forms): clearing
// the cookie needs no cookie, so any site could otherwise sign a teacher out
// mid-session (security scan F69).
export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ ok: false, error: "cross_origin" }, { status: 403 });
  }
  return redirectToLogin(req);
}
