import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  typedRoutes: true,
  // Fargate image (docs/ecs-deploy-plan.md slice 1): standalone output so
  // the runtime stage carries only traced files. The tracing root must be
  // the workspace root or @secure-test/schema is left out of the trace.
  output: "standalone",
  outputFileTracingRoot: fileURLToPath(new URL("..", import.meta.url)),
  // Multi-source stimulus slice 5 (docs/multi-source-stimulus-design.md):
  // vector figures are rasterised through @napi-rs/canvas, whose `.node`
  // binary must be traced into the standalone output rather than bundled.
  serverExternalPackages: ["@napi-rs/canvas"],
  // Renderer slice 3 (docs/server-delivered-renderer-design.md): the renderer
  // package exports its TypeScript source (manifest, verify, keys) with no
  // build step of its own, so Next compiles it like app code.
  transpilePackages: ["@secure-test/renderer", "@secure-test/graphing", "@secure-test/markup"],
  // 2026-09-15: the runtime image runs as `node` with a read-only app tree,
  // and next/image's optimizer tried to mkdir .next/cache for the header
  // emblem — "EACCES … Failed to write image to cache" as an
  // unhandledRejection on every cold page. The two next/image users (login
  // page, AppHeader) show small static PNGs that need no optimizing.
  images: { unoptimized: true },
  experimental: {
    // Security scan 2026-12-01, F39: Next buffers the body of every request
    // the proxy matches, up to this size, before the route runs (default
    // 10 MB). `/api` is outside the matcher now (proxy.ts), so what is left
    // is page paths, whose only bodies are server actions — capped at 1 MB
    // by Next already (`serverActions.bodySizeLimit` default). Matching that
    // keeps an anonymous caller from making the task hold 10 MB per open
    // connection on any page path.
    proxyClientMaxBodySize: "1mb",
  },
};

export default nextConfig;
