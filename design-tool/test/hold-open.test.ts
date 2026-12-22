// The task infra/scripts/query-aurora.sh tunnels through. It must end when
// told to, and refuse a duration that would leave it running.
import { describe, expect, test } from "bun:test";
import path from "node:path";

const SCRIPT = path.join(import.meta.dir, "..", "scripts", "hold-open.ts");
const start = (...args: string[]) =>
  Bun.spawn([process.execPath, SCRIPT, ...args], { stdout: "pipe", stderr: "pipe" });

describe("hold-open", () => {
  test("stays up until SIGTERM, then exits 0", async () => {
    const proc = start("1");
    const { value } = await proc.stdout.getReader().read();
    expect(new TextDecoder().decode(value)).toContain("up for 1 min");
    expect(proc.exitCode).toBeNull();
    proc.kill("SIGTERM");
    expect(await proc.exited).toBe(0);
  });

  test("refuses a duration outside 1 to 60 whole minutes", async () => {
    for (const bad of ["0", "61", "1.5", "soon", "-5"]) {
      expect(await start(bad).exited).toBe(2);
    }
  });
});
