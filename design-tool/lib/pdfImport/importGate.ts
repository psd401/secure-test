// Security scan group 8b (limits approved by James, 2026-12-17): how many
// document imports run together. One import holds the upload, its decoded
// pages and the AI call's copy of them, on the one task that also serves the
// live sittings. Counted in this process, which is that task.

/** Imports one teacher may have running. */
export const MAX_IMPORTS_PER_TEACHER = 2;
/** Imports running for everyone. */
export const MAX_IMPORTS = 8;
/** The AI step gives up after this long. */
export const IMPORT_AI_TIMEOUT_MS = 10 * 60 * 1000;

const running = new Map<string, number>();
let total = 0;

export type ImportPlace = { ok: true; release: () => void } | { ok: false; reason: "yours" | "everyone" };

/** A place for one import, or why there is none. `release` may be called
 * more than once. */
export function takeImportPlace(ownerSub: string): ImportPlace {
  const mine = running.get(ownerSub) ?? 0;
  if (mine >= MAX_IMPORTS_PER_TEACHER) return { ok: false, reason: "yours" };
  if (total >= MAX_IMPORTS) return { ok: false, reason: "everyone" };
  running.set(ownerSub, mine + 1);
  total++;
  let held = true;
  return {
    ok: true,
    release: () => {
      if (!held) return;
      held = false;
      total--;
      const left = (running.get(ownerSub) ?? 1) - 1;
      if (left > 0) running.set(ownerSub, left);
      else running.delete(ownerSub);
    },
  };
}

let lastTurn: Promise<void> = Promise.resolve();

/**
 * Waits until no other import is reading its document, then holds the turn
 * until the returned function is called (more than once is fine). Reading is
 * the step that takes the memory. Rejects when `signal` aborts first, giving
 * its place in the line up.
 */
export async function takeReadingTurn(signal: AbortSignal): Promise<() => void> {
  const before = lastTurn;
  let end!: () => void;
  const mine = new Promise<void>((resolve) => (end = resolve));
  // The next in line waits for this one AND everyone before it, so a waiter
  // that leaves the line does not let the next one in early.
  lastTurn = before.then(() => mine);
  let onAbort!: () => void;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    await Promise.race([before, aborted]);
    return end;
  } catch (err) {
    end();
    throw err;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
