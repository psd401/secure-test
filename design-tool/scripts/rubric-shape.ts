// Which rubric did these AI scores fail against?
//
//   DATABASE_URL=postgres://… bun scripts/rubric-shape.ts --response <uuid> [--response <uuid>…]
//   infra/scripts/oneoff-aurora.sh rubric-shape --response <uuid>[,<uuid>…]
//
// Read-only. Takes the response ids from `essay_score_failed` log lines,
// maps them to their items and prints each item's rubric structure as the
// scorer sees it — ids, points, labels cut to 40 characters — plus flags for
// shapes that confuse the model (lib/observability/rubricShape.ts).
// `--all-or-nothing` instead lists every AI/hybrid item whose rubric has a
// criterion worth 2+ points with only full and zero levels (ids, type,
// method and status only). Prints no descriptor, stem or student text
// (stdout lands in CloudWatch).
//
// Exit code: 0 on success, 2 on a bad argument.
import { closeDb, getDb } from "../db/client";
import {
  findAllOrNothing,
  formatAllOrNothing,
  formatRubricShapes,
  isUuid,
  loadRubricShapes,
} from "../lib/observability/rubricShape";

const USAGE =
  "usage: rubric-shape --response <uuid>[,<uuid>…] [--response <uuid>…]\n" +
  "       rubric-shape --all-or-nothing";

/** Prints what `read` returns, then always closes the pool. */
async function printThenClose(read: () => Promise<string>): Promise<void> {
  try {
    console.log(await read());
  } finally {
    await closeDb();
  }
}

const argv = process.argv.slice(2);
if (argv.length === 1 && argv[0] === "--all-or-nothing") {
  await printThenClose(async () => formatAllOrNothing(await findAllOrNothing(getDb())));
  process.exit(0);
}

const ids: string[] = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]!;
  const value = a === "--response" ? argv[++i] : a.startsWith("--response=") ? a.slice(11) : undefined;
  if (value === undefined) {
    console.error(`rubric-shape: unexpected argument ${JSON.stringify(a)}\n${USAGE}`);
    process.exit(2);
  }
  ids.push(...value.split(",").map((s) => s.trim()).filter(Boolean));
}
const bad = ids.filter((id) => !isUuid(id));
if (ids.length === 0 || bad.length > 0) {
  console.error(bad.length > 0 ? `rubric-shape: not a uuid: ${bad.join(", ")}\n${USAGE}` : USAGE);
  process.exit(2);
}

await printThenClose(async () => formatRubricShapes(await loadRubricShapes(getDb(), ids)));
