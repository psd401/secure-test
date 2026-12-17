import { appOrigin } from "@/lib/auth/appOrigin";

/**
 * Did one of the app's own pages send this request? For form posts whose
 * effect needs no session cookie, where SameSite=Lax therefore protects
 * nothing (security scan F69).
 *
 * `Sec-Fetch-Site` is set by the browser and a page cannot forge it. A browser
 * that does not send it still sends `Origin` on a POST. With neither, no.
 */
export function isSameOriginRequest(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  return req.headers.get("origin") === appOrigin(req);
}
