// Help capture (CBA hub, 2026-12-02; docs/help-capture.md): a FICTIONAL
// competency task in the _demo database, a demo counselor for school 900, and
// three cases on the fictional roster (one scored, waiting for Release).
// Refuses any database not ending in _demo. Run once after seed-demo.ts:
//
//   DATABASE_URL=postgres://$USER@localhost:5432/secure_test_design_tool_demo \
//     bun scripts/help-capture/seed-cba-demo.ts
import type { Rubric } from "@secure-test/schema";
import { closeDb, getDb } from "../../db/client";
import {
  access_grants,
  assessments,
  attempts,
  competency_assignments,
  item_sets,
  items,
  responses,
  scores,
  students,
} from "../../db/schema";

if (!/_demo$/.test(new URL(process.env.DATABASE_URL ?? "postgres://x/none").pathname)) {
  console.error("refusing: DATABASE_URL must end in _demo");
  process.exit(2);
}

const OWNER = { sub: "demo-assessment-sub", email: "demo.assessment@psd401.net" };
const COUNSELOR = "demo.counselor@psd401.net";
const db = getDb();

const level = (n: number, label: string) => ({ id: `l${n}`, label, points: n });
const RUBRIC = {
  style: "analytic",
  criteria: [
    { id: "claim", name: "Claim", levels: [level(4, "Advanced"), level(3, "Proficient"), level(2, "Developing"), level(1, "Beginning")] },
    { id: "evidence", name: "Evidence", levels: [level(4, "Advanced"), level(3, "Proficient"), level(2, "Developing"), level(1, "Beginning")] },
  ],
} as Rubric;

const [a] = await db
  .insert(assessments)
  .values({
    owner_sub: OWNER.sub,
    owner_email: OWNER.email,
    name: "Inventions and Everyday Life (sample task)",
    assigned_scope: "district",
    competency_pass_min_points: 3,
    status: "published",
  })
  .returning();

const OPTIONS = [
  "Option 1: The Printing Press\n\nRead the three sources, then explain how the invention changed daily life.",
  "Option 2: The Telephone\n\nRead the three sources, then explain how the invention changed daily life.",
];
const sets: { set: { id: string }; final: { id: string } }[] = [];
let pos = 0;
for (const stimulus_text of OPTIONS) {
  const [set] = await db.insert(item_sets).values({ assessment_id: a!.id, stimulus_text }).returning();
  const [, final] = await db
    .insert(items)
    .values([
      { assessment_id: a!.id, item_set_id: set!.id, position: pos++, type: "essay", stem: "Plan your response." },
      { assessment_id: a!.id, item_set_id: set!.id, position: pos++, type: "essay", stem: "Write your final response.", config: { rubric: RUBRIC } },
    ])
    .returning();
  sets.push({ set: set!, final: final! });
}

await db.insert(access_grants).values({
  grantee_email: COUNSELOR,
  scope_kind: "school",
  scope_id: "900",
  level: "run",
  granted_by_sub: OWNER.sub,
  granted_by_email: OWNER.email,
});

async function assign(ps: string, option: 0 | 1, status: "assigned" | "in_progress") {
  const [row] = await db
    .insert(competency_assignments)
    .values({
      assessment_id: a!.id,
      student_ps_id: ps,
      item_set_id: sets[option]!.set.id,
      proctor_email: COUNSELOR,
      assigned_by_sub: OWNER.sub,
      assigned_by_email: OWNER.email,
      status,
    })
    .returning();
  return row!;
}

// Avery Brooks: handed in and scored (3, 4) → Pass, waiting for Release.
await assign("7001", 0, "in_progress");
const [stu] = await db.insert(students).values({ owner_sub: OWNER.sub, roster_ps_id: "7001", name: "Avery Brooks" }).returning();
const [att] = await db
  .insert(attempts)
  .values({ assessment_id: a!.id, student_id: stu!.id, status: "submitted", submitted_at: new Date() })
  .returning();
const [resp] = await db
  .insert(responses)
  .values({ attempt_id: att!.id, item_id: sets[0]!.final.id, response: { type: "essay", text: "A sample final response." } })
  .returning();
await db.insert(scores).values({
  response_id: resp!.id,
  method: "human",
  points: 7,
  max_points: 8,
  rationale: {
    criterion_scores: [
      { criterion_id: "claim", level_id: "l3", points: 3, rationale: "" },
      { criterion_id: "evidence", level_id: "l4", points: 4, rationale: "" },
    ],
  },
  scorer: OWNER.sub,
  status: "final",
});
// Jordan Castillo and Mateo Dunn: assigned, not started.
await assign("7002", 1, "assigned");
await assign("7003", 0, "assigned");

console.log(`seeded ${a!.name}`);
await closeDb();
