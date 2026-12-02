// Local sign-in helper for the _demo help capture (docs/help-capture.md).
// Mints a staff session for a FICTIONAL demo account and sets it as a
// host-only cookie on localhost (cookies ignore the port, so localhost:3000
// sees it), then redirects to the dashboard. The token is never printed, so
// no one has to copy it. Start the app with
// COMPETENCY_ADMIN_EMAILS=demo.assessment@psd401.net for the Assessment view.
//
//   bun --env-file=.env.local scripts/help-capture/demo-signin.ts
//   open http://localhost:3999/as/counselor   (or /as/assessment)
if (process.env.NODE_ENV === "production") {
  console.error("demo-signin is a dev tool; refusing to run in production");
  process.exit(1);
}
import { mintSessionJWT, SESSION_COOKIE_NAME } from "../../lib/auth/session";

const WHO: Record<string, { sub: string; email: string }> = {
  counselor: { sub: "demo-counselor-sub", email: "demo.counselor@psd401.net" },
  assessment: { sub: "demo-assessment-sub", email: "demo.assessment@psd401.net" },
};

Bun.serve({
  port: 3999,
  hostname: "localhost",
  async fetch(req) {
    const who = WHO[new URL(req.url).pathname.replace(/^\/as\//, "")];
    if (!who) return new Response("use /as/counselor or /as/assessment", { status: 404 });
    const token = await mintSessionJWT({ sub: who.sub, role: "staff", email: who.email, hd: "psd401.net" });
    return new Response(null, {
      status: 302,
      headers: {
        location: "http://localhost:3000/dashboard",
        "set-cookie": `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800`,
      },
    });
  },
});
console.log("cookie helper on http://localhost:3999");
