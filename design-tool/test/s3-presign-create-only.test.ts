// Security scan 2026-12-01, F11: the presigned drawing-upload PUT is
// create-only. Without `If-None-Match: *` a student could replay the URL for
// its whole TTL and replace a drawing after hand-in, Close or the deadline.
//
// Two halves. The provider's params carry `IfNoneMatch` and hand the client
// the matching header, which every shipped client sends on its PUT (APIClient
// `uploadBytes`). And the real SDK signs that header into the URL, so it
// cannot be left off. Presigning is local computation (no network), done
// with throwaway test credentials and a placeholder bucket. The SDK is loaded
// under a query-suffixed path because test/s3-provider.test.ts replaces
// `@aws-sdk/client-s3` for the whole process. What this cannot prove: that
// S3 refuses a second PUT — the post-deploy hand-check
// (docs/design-tool-manual-checks.md rows 985–988).
import { expect, test } from "bun:test";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { presignPutParams } from "../lib/storage/s3Provider";

const input = {
  storage_key: "responses/a/b/c",
  content_type: "image/png",
  content_length: 8,
  expires_in_seconds: 900,
};

test("the presigned PUT's params are create-only and tell the client to say so", () => {
  const params = presignPutParams("presign-test-bucket", input);
  expect(params.command.IfNoneMatch).toBe("*");
  expect(params.headers["if-none-match"]).toBe("*");
});

test("the SDK signs If-None-Match into the URL", async () => {
  const sdk = (await import(
    `${require.resolve("@aws-sdk/client-s3")}?unmocked`
  )) as typeof import("@aws-sdk/client-s3");
  const client = new sdk.S3Client({
    region: "us-west-2",
    credentials: {
      accessKeyId: "test-access-key-id",
      secretAccessKey: "test-secret-for-offline-presign-only",
    },
  });
  const params = presignPutParams("presign-test-bucket", input);
  const url = await getSignedUrl(
    client as unknown as Parameters<typeof getSignedUrl>[0],
    new sdk.PutObjectCommand(params.command) as unknown as Parameters<typeof getSignedUrl>[1],
    { expiresIn: 900 },
  );
  const signed = new URL(url).searchParams.get("X-Amz-SignedHeaders") ?? "";
  expect(signed.split(";")).toContain("if-none-match");
});
