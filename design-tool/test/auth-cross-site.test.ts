// Security scan group 6, slice 1: another site must not be able to sign a
// teacher in (F55) or out (F69), or put its own words on the sign-in page
// (F70).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { SignJWT, exportJWK, generateKeyPair, type KeyLike } from "jose";
import { GET as callback } from "../app/api/auth/callback/route";
import { POST as exchange } from "../app/api/auth/exchange/route";
import * as logoutRoute from "../app/api/auth/logout/route";
import { SESSION_COOKIE_NAME, verifySessionJWT } from "../lib/auth/session";
import { authErrorCopy } from "../lib/ui/errorCopy";

const CLIENT = "native-client-id";
const saved: Record<string, string | undefined> = {};
function setEnv(vars: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(vars)) {
    if (!(k in saved)) saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

let issuer: ReturnType<typeof Bun.serve>;
let issuerUrl = "";
let privateKey: KeyLike;

beforeAll(async () => {
  const keys = await generateKeyPair("RS256");
  privateKey = keys.privateKey;
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  issuer = Bun.serve({
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/jwks") return Response.json({ keys: [jwk] });
      return Response.json({
        issuer: issuerUrl,
        authorization_endpoint: `${issuerUrl}/authorize`,
        token_endpoint: `${issuerUrl}/token`,
        jwks_uri: `${issuerUrl}/jwks`,
      });
    },
  });
  issuerUrl = `http://localhost:${issuer.port}`;
  setEnv({
    // As deployed: no test issuer.
    ALLOW_TEST_ISSUER: undefined,
    OIDC_ISSUER: issuerUrl,
    OIDC_CLIENT_ID: "web-client-id",
    OIDC_AUDIENCE: `web-client-id,${CLIENT}`,
    OIDC_REDIRECT_URI: "https://app.example.test/api/auth/callback",
    DESIGN_TOOL_SESSION_SECRET: "cross-site-test-secret",
  });
});

afterAll(() => {
  issuer.stop(true);
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("F55: the exchange never signs a browser in", () => {
  test("a staff token answers with the bearer token and sets no cookie", async () => {
    const token = await new SignJWT({ email: "teacher.one@psd401.net", email_verified: true })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(issuerUrl)
      .setAudience(CLIENT)
      .setSubject("google-sub-1")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    const res = await exchange(
      new Request("https://app.example.test/api/auth/exchange", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: JSON.stringify({ id_token: token }),
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeNull();
    const body = (await res.json()) as { session_token: string };
    expect((await verifySessionJWT(body.session_token)).role).toBe("staff");
  });
});

describe("F69: sign-out only from our own pages", () => {
  const post = (headers: Record<string, string>) =>
    logoutRoute.POST(new Request("http://task.internal:3000/api/auth/logout", { method: "POST", headers }));

  test("there is no GET", () => {
    expect("GET" in logoutRoute).toBe(false);
  });

  test.each([
    ["Sec-Fetch-Site same-origin", { "sec-fetch-site": "same-origin" }],
    ["our Origin, from a browser without Sec-Fetch-Site", { origin: "https://app.example.test" }],
  ])("%s signs out", async (_label, headers) => {
    const res = await post(headers);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://app.example.test/login");
    expect(res.headers.get("set-cookie")).toContain(`${SESSION_COOKIE_NAME}=;`);
  });

  test.each([
    ["cross-site", { "sec-fetch-site": "cross-site" }],
    ["same-site, another subdomain", { "sec-fetch-site": "same-site" }],
    ["cross-site claiming our Origin", { "sec-fetch-site": "cross-site", origin: "https://app.example.test" }],
    ["another Origin", { origin: "https://elsewhere.example" }],
    ["an opaque Origin", { origin: "null" }],
    ["neither header", {}],
  ])("%s is refused and the cookie is left alone", async (_label, headers) => {
    const res = await post(headers as Record<string, string>);
    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});

describe("F70: the sign-in page shows only codes we know", () => {
  const CALL = "ACCOUNT SUSPENDED - call 253-555-0100";

  test.each([CALL, `token_exchange_failed:${CALL}`, `server_misconfigured: ${CALL}`, "constructor", "idp_error "])(
    "%p is never shown",
    (code) => {
      expect(authErrorCopy(code).showCode).toBe(false);
    },
  );

  test.each(["server_misconfigured", "token_exchange_failed", "id_token_invalid", "id_token_no_sub", "idp_error"])(
    "%s still reaches IT",
    (code) => {
      expect(authErrorCopy(code)).toEqual({
        message: "Sign-in isn't working right now. Tell IT this code:",
        showCode: true,
      });
    },
  );

  test("every code the callback sends has its own sentence", () => {
    const source = readFileSync(new URL("../app/api/auth/callback/route.ts", import.meta.url), "utf8");
    const calls = [...source.matchAll(/loginErrorRedirect\(([^;]*)\);/g)].map((m) => m[1]!);
    const codes = new Set(calls.flatMap((call) => [...call.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]!)));
    codes.delete("no_sub"); // compared against in one of the calls, not sent
    expect(codes.size).toBeGreaterThan(8);
    const unknown = authErrorCopy("not-a-code-of-ours").message;
    expect([...codes].filter((code) => authErrorCopy(code).message === unknown)).toEqual([]);
  });

  test("the callback passes on no text from the link", async () => {
    const landed = async (error: string) => {
      const res = await callback(
        new Request(`https://app.example.test/api/auth/callback?error=${encodeURIComponent(error)}`),
      );
      return new URL(res.headers.get("location")!).searchParams.get("error");
    };
    expect(await landed(CALL)).toBe("idp_error");
    expect(await landed("access_denied")).toBe("access_denied");
  });
});
