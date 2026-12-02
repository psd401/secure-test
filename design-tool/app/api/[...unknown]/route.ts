import { NextResponse } from "next/server";

/**
 * Security scan 2026-12-01, F29/F39: any `/api` path no route serves.
 *
 * Without this, an unknown `/api` path fell through to the page renderer's
 * not-found page, and a multipart POST there made Next parse the body as a
 * server action and throw — a 500 and a paged `level: "error"` line for any
 * anonymous caller. The proxy's 400 for that case covers page paths only now
 * that `/api` is outside its matcher (F39), so unknown API paths answer here:
 * a plain JSON 404 for every method, with the body never read. Next matches a
 * catch-all only when no other route does, so no real route is shadowed.
 */
function notFound() {
  return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
}

export const GET = notFound;
export const HEAD = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const OPTIONS = notFound;
