// Security scan group 8b: how many document imports run together. One import holds the upload, its decoded
// pages and the AI call's copy of them, on the one task that also serves the
// live sittings. Counted in this process, which is that task.

/** Imports one teacher may have running. */
export const MAX_IMPORTS_PER_TEACHER = 2;
/** Imports running for everyone. */
export const MAX_IMPORTS = 8;
/** Reading and drawing the document gives up after this long. */
export const IMPORT_READ_TIMEOUT_MS = 2 * 60 * 1000;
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

/** `work`, or a rejection with the signal's reason as soon as it aborts,
 * whether or not `work` ever settles. */
async function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  let onAbort!: () => void;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    // Aborted already: `work` may be settled too, and would win the race.
    signal.throwIfAborted();
    return await Promise.race([work, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
    // Whichever lost the race is nobody's to handle now.
    work.catch(() => {});
    aborted.catch(() => {});
  }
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
  try {
    await untilAborted(before, signal);
    return end;
  } catch (err) {
    end();
    throw err;
  }
}

/** The document took longer to read than IMPORT_READ_TIMEOUT_MS. */
export class ImportReadTimeoutError extends Error {}

export interface Reading {
  /** Runs one reading step. Rejects when the teacher leaves or the time is
   * up, even if the step itself never settles; the step gets the signal, to
   * stop its own work. */
  read<T>(step: (signal: AbortSignal) => Promise<T>): Promise<T>;
  /** Gives the turn to the next import. More than once is fine. */
  end(): void;
}

/** Waits for the reading turn, then starts its clock. One import's stalled
 * file must not keep every other import waiting, so the turn has a limit. */
export async function startReading(
  signal: AbortSignal,
  timeoutMs: number = IMPORT_READ_TIMEOUT_MS,
): Promise<Reading> {
  const endTurn = await takeReadingTurn(signal);
  const clock = new AbortController();
  const timer = setTimeout(
    () => clock.abort(new ImportReadTimeoutError(`not read within ${timeoutMs} ms`)),
    timeoutMs,
  );
  const either = AbortSignal.any([signal, clock.signal]);
  return {
    read: (step) => untilAborted(either.aborted ? Promise.reject(either.reason) : step(either), either),
    end: () => {
      clearTimeout(timer);
      endTurn();
    },
  };
}
