// Security scan group 8b, slice 3: how many document imports run together,
// and the line for the reading step. Pure; no DB.
import { afterEach, describe, expect, test } from "bun:test";
import {
  MAX_IMPORTS,
  MAX_IMPORTS_PER_TEACHER,
  ImportReadTimeoutError,
  startReading,
  takeImportPlace,
  takeReadingTurn,
} from "../lib/pdfImport/importGate";
import { extractPdfLayout, DEFAULT_FIGURE_LIMITS, renderPagesForModel } from "../lib/pdfImport/extractFigures";
import { extractPdfText } from "../lib/pdfImport/extractText";
import { makeTextPdf } from "./helpers/pdf";

const held: (() => void)[] = [];
const take = (owner: string) => {
  const place = takeImportPlace(owner);
  if (place.ok) held.push(place.release);
  return place;
};
afterEach(() => {
  for (const release of held.splice(0)) release();
});

describe("places", () => {
  test("a teacher has two; giving one back twice frees one", () => {
    const first = take("t1");
    for (let i = 1; i < MAX_IMPORTS_PER_TEACHER; i++) expect(take("t1").ok).toBe(true);
    expect(take("t1")).toEqual({ ok: false, reason: "yours" });
    expect(take("t2").ok).toBe(true);
    if (first.ok) {
      first.release();
      first.release();
    }
    expect(take("t1").ok).toBe(true);
    expect(take("t1")).toEqual({ ok: false, reason: "yours" });
  });

  test("everyone together has eight", () => {
    for (let i = 0; i < MAX_IMPORTS; i++) expect(take(`t${i}`).ok).toBe(true);
    expect(take("late")).toEqual({ ok: false, reason: "everyone" });
    held.shift()!();
    expect(take("late").ok).toBe(true);
  });
});

describe("the reading turn", () => {
  const never = new AbortController().signal;
  const settled = async (p: Promise<unknown>) => {
    let done = false;
    void p.then(() => (done = true), () => (done = true));
    await new Promise((r) => setTimeout(r, 5));
    return done;
  };

  test("one at a time, in order; ending twice is harmless", async () => {
    const endA = await takeReadingTurn(never);
    const b = takeReadingTurn(never);
    const c = takeReadingTurn(never);
    expect(await settled(b)).toBe(false);
    endA();
    endA();
    const endB = await b;
    expect(await settled(c)).toBe(false);
    endB();
    (await c)();
  });

  test("someone who leaves the line does not let the next one in early", async () => {
    const endA = await takeReadingTurn(never);
    const leaving = new AbortController();
    const b = takeReadingTurn(leaving.signal);
    const c = takeReadingTurn(never);
    leaving.abort(new Error("page closed"));
    await expect(b).rejects.toThrow("page closed");
    expect(await settled(c)).toBe(false);
    endA();
    (await c)();
    // And the line is clear afterwards.
    (await takeReadingTurn(never))();
  });
});

describe("the reading clock", () => {
  const never = new AbortController().signal;
  /** A pdf.js text reader that stalls part way through a page. */
  const stalled = () => new ReadableStream({}).getReader().read();

  test("a read that never settles is given up on, and the next import gets its turn", async () => {
    const stuck = await startReading(never, 20);
    const next = startReading(never, 5000);
    await expect(stuck.read(stalled)).rejects.toBeInstanceOf(ImportReadTimeoutError);
    // Later steps of the same import do not start.
    let started = false;
    await expect(stuck.read(async () => void (started = true))).rejects.toBeInstanceOf(ImportReadTimeoutError);
    expect(started).toBe(false);
    stuck.end();
    const reading = await next;
    expect(await reading.read(async () => "text")).toBe("text");
    reading.end();
  });

  test("closing the page ends a stalled read at once, and the step hears of it", async () => {
    const leaving = new AbortController();
    const reading = await startReading(leaving.signal, 60_000);
    let heard: unknown;
    const read = reading.read((signal) => {
      signal.addEventListener("abort", () => (heard = signal.reason));
      return stalled();
    });
    leaving.abort(new Error("page closed"));
    await expect(read).rejects.toThrow("page closed");
    expect(heard).toEqual(new Error("page closed"));
    reading.end();
  });

  test("the clock starts with the turn, not in the line, and stops at the end", async () => {
    const first = await startReading(never, 5000);
    const waiting = startReading(never, 50);
    await new Promise((r) => setTimeout(r, 80));
    first.end();
    const second = await waiting;
    expect(await second.read(async () => 1)).toBe(1);
    second.end();
  });

  test("someone already gone does not take a free turn", async () => {
    await expect(takeReadingTurn(AbortSignal.abort(new Error("gone")))).rejects.toThrow("gone");
    (await takeReadingTurn(never))();
  });
});

test("reading stops for a page that was closed", async () => {
  const pdf = makeTextPdf(["1. A question with enough text to read"]);
  const signal = AbortSignal.abort(new Error("page closed"));
  await expect(extractPdfText(pdf, signal)).rejects.toThrow("page closed");
  await expect(extractPdfLayout(pdf, { ...DEFAULT_FIGURE_LIMITS, signal })).rejects.toThrow("page closed");
  expect(await renderPagesForModel(pdf, undefined, signal)).toBeNull();
});
