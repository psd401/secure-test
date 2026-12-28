import { describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { config, isScannerProbe, proxy } from "../proxy";
import { REQUEST_ID_HEADER } from "@/lib/observability/requestId";

const ORIGIN = "http://localhost:3000";

// The paths a scanner actually sent to production, so the block is pinned to
// real traffic rather than to a guess at what scanners look like.
const PROBES = [
  "/wp-admin/admin-ajax.php",
  "/wp-content/plugins/wp-file-manager/lib/php/connector.minimal.php",
  "/wp-content/plugins/contact-form-7-db/img/upload.php",
  "/wp-content/plugins/backup-backup/includes/backup-heart.php",
  "/wp-content/plugins/blueimp-jquery-file-upload/server/php/index.php",
  "/wp-content/plugins/formcraft/file-upload/server/content/upload.php",
  "/wp-json/bricks/v1/render_element",
];

describe("isScannerProbe", () => {
  test.each(PROBES)("matches %s", (path) => {
    expect(isScannerProbe(path)).toBe(true);
  });

  test.each(["/wp-admin", "/WP-ADMIN/x", "/xmlrpc.php", "/blog/wp-login.PHP"])(
    "matches %s",
    (path) => {
      expect(isScannerProbe(path)).toBe(true);
    },
  );

  test.each([
    "/",
    "/login",
    "/dashboard",
    "/admin",
    "/api/attempts",
    "/help.html",
    "/quick-start.html",
    "/wp-foo",
    "/wp-administrator",
    "/dashboard/wp-admin",
    "/notes.php/more",
  ])("leaves %s alone", (path) => {
    expect(isScannerProbe(path)).toBe(false);
  });
});

describe("proxy", () => {
  test("answers a probe POST with an empty 404 and a request id", async () => {
    const res = await proxy(
      new NextRequest(`${ORIGIN}/wp-admin/admin-ajax.php`, {
        method: "POST",
        headers: { "content-type": "multipart/form-data; boundary=x" },
        body: "garbage",
      }),
    );
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
    expect(res.headers.get(REQUEST_ID_HEADER)).toBeTruthy();
  });

  test("still sends a signed-out dashboard visit to login", async () => {
    const res = await proxy(new NextRequest(`${ORIGIN}/dashboard`));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
  });

  test("still passes an ordinary path through", async () => {
    const res = await proxy(new NextRequest(`${ORIGIN}/login`));
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(res.headers.get(REQUEST_ID_HEADER)).toBeTruthy();
  });
});

// Security scan 2026-12-01, F29: a multipart POST with no server action in it
// made Next throw on any page path — a 500 and a paged error line for anyone.
describe("unactionable multipart POSTs (F29)", () => {
  const multipart = (body: string) =>
    new NextRequest(`${ORIGIN}/login`, {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=XX" },
      body,
    });

  test("a body that does not parse is 400, before the renderer", async () => {
    const res = await proxy(multipart("--XX\r\nbroken"));
    expect(res.status).toBe(400);
    expect(res.headers.get(REQUEST_ID_HEADER)).toBeTruthy();
  });

  test("a well-formed body with no action field is 400", async () => {
    const form = new FormData();
    form.set("a", "b");
    const res = await proxy(new NextRequest(`${ORIGIN}/`, { method: "POST", body: form }));
    expect(res.status).toBe(400);
  });

  test("a no-JavaScript server-action post passes through", async () => {
    const form = new FormData();
    form.set("$ACTION_ID_abc123", "");
    form.set("name", "x");
    const res = await proxy(new NextRequest(`${ORIGIN}/login`, { method: "POST", body: form }));
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  test("a bound-action post ($ACTION_REF_) passes through", async () => {
    const form = new FormData();
    form.set("$ACTION_REF_1", "");
    form.set("$ACTION_1:0", "{}");
    const res = await proxy(new NextRequest(`${ORIGIN}/login`, { method: "POST", body: form }));
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  test("a fetch-driven action (next-action header) is never read here", async () => {
    const res = await proxy(
      new NextRequest(`${ORIGIN}/login`, {
        method: "POST",
        headers: { "content-type": "multipart/form-data; boundary=XX", "next-action": "abc" },
        body: "--XX\r\nbroken",
      }),
    );
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });
});

// Security scan 2026-12-01, F39: Next buffers the body of every request the
// proxy matches, so `/api` is outside the matcher.
describe("matcher (F39)", () => {
  // Next anchors the matcher source at both ends.
  const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);

  test.each(["/api/", "/api/client-errors", "/api/attempts/x/events", "/api/assessments/import"])(
    "leaves %s to its route",
    (path) => {
      expect(matches(path)).toBe(false);
    },
  );

  test.each(["/api", "/", "/login", "/dashboard", "/dashboard/abc", "/admin", "/apis", "/api-docs", "/wp-admin/x.php"])(
    "still runs on %s",
    (path) => {
      expect(matches(path)).toBe(true);
    },
  );

  test("page paths buffer at most 1 MB", async () => {
    const { default: nextConfig } = await import("../next.config");
    expect(nextConfig.experimental?.proxyClientMaxBodySize).toBe("1mb");
  });
});

describe("unknown /api paths (F29/F39)", () => {
  test("every method answers a JSON 404 without reading the body", async () => {
    const route = await import("../app/api/[...unknown]/route");
    for (const method of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const) {
      const res = route[method]();
      expect(res.status).toBe(404);
    }
  });
});

