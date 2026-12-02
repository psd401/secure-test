/**
 * Security scan 2026-12-01, F29 and its `/events` twin: Postgres refuses a
 * NUL character (U+0000) in `text` and in `jsonb`, so a student-supplied
 * string carrying one made the insert throw — an unhandled 500, a
 * `level: "error"` line and a paged alarm, from a request any signed-in
 * student can send. These are the two ways the student write routes keep such
 * a value out of the insert: strip it from a plain string, or notice it
 * anywhere in a JSON bag (keys included) so the caller can drop the bag.
 */

/** The string without its NUL characters. */
export function stripNul(value: string): string {
  return value.includes("\u0000") ? value.replaceAll("\u0000", "") : value;
}

/** Whether any string or key anywhere in a JSON-shaped value holds a NUL. */
export function containsNul(value: unknown): boolean {
  if (typeof value === "string") return value.includes("\u0000");
  if (Array.isArray(value)) return value.some(containsNul);
  if (value && typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) {
      if (key.includes("\u0000") || containsNul(inner)) return true;
    }
  }
  return false;
}
