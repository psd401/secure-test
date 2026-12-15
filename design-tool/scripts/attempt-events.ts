// What happened during these attempts?
//
//   DATABASE_URL=postgres://… bun scripts/attempt-events.ts --attempt <uuid> [--session <code>]
//   infra/scripts/oneoff-aurora.sh attempt-events --attempt <uuid>[,<uuid>…] --session <code>[,<code>…]
//
// Read-only. For each attempt named (or every attempt on each sitting code
// named): status, start and hand-in instants, a summary (did the secure
// session begin, how many focus gaps and how long), then the teacher's
// timeline lines with exact UTC instants (lib/observability/attemptEvents.ts).
// `--saves` adds when each kept text answer was saved, its length, and
// whether that fell in or just after a departure.
// Prints no name, student number, answer or client-error message (stdout
// lands in CloudWatch).
//
// Exit code: 0 on success, 2 on a bad argument.
import { closeDb, getDb } from "../db/client";
import { formatAttemptEvents, loadAttemptEvents, normalizeSessionCode } from "../lib/observability/attemptEvents";
import { isUuid } from "../lib/observability/rubricShape";

const USAGE = "usage: attempt-events [--attempt <uuid>[,<uuid>…]] [--session <code>[,<code>…]] [--saves]  (an attempt or a session)";

const argv = process.argv.slice(2);
const attemptIds: string[] = [];
const sessionCodes: string[] = [];
let saves = false;
const bad: string[] = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]!;
  if (a === "--saves") {
    saves = true;
    continue;
  }
  const flag = a.split("=")[0];
  if (flag !== "--attempt" && flag !== "--session") {
    console.error(`attempt-events: unexpected argument ${JSON.stringify(a)}\n${USAGE}`);
    process.exit(2);
  }
  const value = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[++i];
  const values = (value ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (values.length === 0 || value?.startsWith("--")) {
    console.error(`attempt-events: ${flag} needs a value\n${USAGE}`);
    process.exit(2);
  }
  for (const v of values) {
    if (flag === "--attempt") {
      if (isUuid(v)) attemptIds.push(v);
      else bad.push(v);
    } else {
      const code = normalizeSessionCode(v);
      if (code) sessionCodes.push(code);
      else bad.push(v);
    }
  }
}
if (bad.length > 0 || attemptIds.length + sessionCodes.length === 0) {
  console.error(bad.length > 0 ? `attempt-events: not an attempt id or session code: ${bad.join(", ")}\n${USAGE}` : USAGE);
  process.exit(2);
}

try {
  console.log(formatAttemptEvents(await loadAttemptEvents(getDb(), { attemptIds, sessionCodes, saves })));
} finally {
  await closeDb();
}
