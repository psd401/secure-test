// Rubric shapes behind failed AI scores. An `essay_score_failed` log line
// names the response, not the item or its rubric; this maps response ids to
// their items and prints each rubric's STRUCTURE as the scorer sees it (the
// scoring view): ids, points, short labels, and flags for shapes that can
// confuse the model. Never a descriptor, a stem or student text — the
// one-off task's stdout lands in CloudWatch.
import { inArray, sql } from "drizzle-orm";
import type { Rubric } from "@secure-test/schema";
import type { getDb } from "@/db/client";
import { assessments, items, responses, type ItemConfig, type ItemType } from "@/db/schema";
import { allOrNothingCriteria } from "@/lib/rubric/allOrNothing";
import { effectiveScoringMethod } from "@/lib/api/items";
import { scoringView } from "@/lib/ai/essayScorer/scoreCore";

type Db = ReturnType<typeof getDb>;

/** Labels and criterion names are cut to this many characters when printed. */
export const RUBRIC_SHAPE_LABEL_CHARS = 40;
export const RUBRIC_SHAPE_STATEMENT_TIMEOUT = "30s";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(s: string): boolean {
  return UUID.test(s);
}

export interface ItemRubricShape {
  assessment_id: string;
  item_id: string;
  type: string;
  method: string;
  /** How many of the requested responses belong to this item. */
  responses: number;
  rubric: Rubric | null;
}

export interface RubricShapeReport {
  requested: number;
  /** Requested ids with no response row (deleted, or a typo). */
  missing: string[];
  items: ItemRubricShape[];
}

/**
 * Read-only: one READ ONLY transaction with a statement timeout, ids bound as
 * parameters (never spliced into the SQL).
 */
export async function loadRubricShapes(db: Db, responseIds: string[]): Promise<RubricShapeReport> {
  const ids = [...new Set(responseIds)];
  const rows = await db.transaction(async (tx) => {
    await tx.execute(sql`set transaction read only`);
    await tx.execute(sql.raw(`set local statement_timeout = '${RUBRIC_SHAPE_STATEMENT_TIMEOUT}'`));
    if (ids.length === 0) return [];
    return tx
      .select({
        response_id: responses.id,
        item_id: items.id,
        assessment_id: items.assessment_id,
        type: items.type,
        config: items.config,
      })
      .from(responses)
      .innerJoin(items, sql`${items.id} = ${responses.item_id}`)
      .where(inArray(responses.id, ids));
  });

  const found = new Set(rows.map((r) => r.response_id));
  const byItem = new Map<string, ItemRubricShape>();
  for (const r of rows) {
    const existing = byItem.get(r.item_id);
    if (existing) {
      existing.responses += 1;
      continue;
    }
    const config = r.config as ItemConfig | null;
    byItem.set(r.item_id, {
      assessment_id: r.assessment_id,
      item_id: r.item_id,
      type: r.type,
      method: effectiveScoringMethod(r.type as ItemType, config),
      responses: 1,
      rubric: (config?.rubric as Rubric | undefined) ?? null,
    });
  }
  return {
    requested: ids.length,
    missing: ids.filter((id) => !found.has(id)),
    items: [...byItem.values()].sort((a, b) => b.responses - a.responses),
  };
}

// The flags below are heuristics — hints to look at, not verdicts. A sentence
// digit ("Grade 4. Claim") or a range ("3-4 points" reads as 3) will
// false-positive; the printed ids, points and labels are what to check.

/** The first number written in a label ("4 - Exceeds" → 4), or null. */
export function numberInLabel(label: string): number | null {
  const m = label.match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

// "1a) … 1b) …", "Part 1 … Part 2", "a) … b) …": numbered markers inside ONE
// criterion's name, which can lead the model to score each part separately
// under the same criterion id.
const PART_MARKER = /(?:^|[\s(])(?:\d+[a-z]?[.)]|[a-z]\)|part\s+\d+)/gi;

export function partMarkers(name: string): number {
  return name.match(PART_MARKER)?.length ?? 0;
}

const EPS = 1e-6;

/**
 * Shapes that can make the model's reply contradict the rubric. Checked on
 * the scoring view — the rubric the model is actually shown.
 */
export function rubricFlags(rubric: Rubric): string[] {
  const view = scoringView(rubric);
  const singlePoint = rubric.style === "single_point";
  const flags: string[] = [];
  for (const c of allOrNothingCriteria(rubric)) {
    flags.push(`criterion "${c.id}" is all-or-nothing (${c.points}/0): no level for partial credit`);
  }
  const criterionIds = new Map<string, number>();
  const levelIds = new Map<string, number>();
  for (const c of view.criteria) {
    criterionIds.set(c.id, (criterionIds.get(c.id) ?? 0) + 1);
    for (const l of c.levels) levelIds.set(l.id, (levelIds.get(l.id) ?? 0) + 1);
  }
  for (const [id, n] of criterionIds) if (n > 1) flags.push(`duplicate criterion id "${id}" (×${n})`);
  for (const [id, n] of levelIds) if (n > 1) flags.push(`duplicate level id "${id}" (×${n})`);

  for (const c of view.criteria) {
    const parts = partMarkers(c.name);
    if (parts >= 2) flags.push(`criterion "${c.id}" name has ${parts} numbered parts`);
    const pts = c.levels.map((l) => l.points);
    const up = pts.every((p, i) => i === 0 || p >= pts[i - 1]! - EPS);
    const down = pts.every((p, i) => i === 0 || p <= pts[i - 1]! + EPS);
    if (!up && !down) flags.push(`criterion "${c.id}" level points out of order (${pts.join(", ")})`);
    const seen = new Map<number, string>();
    for (const l of c.levels) {
      const n = numberInLabel(l.label);
      if (n !== null && Math.abs(n - l.points) > EPS) {
        flags.push(`level "${l.id}" label says ${n}, points ${l.points}`);
      }
      const twin = seen.get(l.points);
      // A single-point view's `.exceeds` shares the target's points by design.
      if (singlePoint && l.id.endsWith(".exceeds")) continue;
      if (twin !== undefined) flags.push(`criterion "${c.id}" levels "${twin}" and "${l.id}" share ${l.points} points`);
      else seen.set(l.points, l.id);
    }
  }
  return flags;
}

const cut = (s: string) =>
  s.length > RUBRIC_SHAPE_LABEL_CHARS ? `${s.slice(0, RUBRIC_SHAPE_LABEL_CHARS - 1)}…` : s;
const q = (s: string) => JSON.stringify(cut(s.replace(/\s+/g, " ").trim()));

/** The text the script prints. No descriptor, stem or response text. */
export function formatRubricShapes(report: RubricShapeReport): string {
  const lines = [
    `── rubric shapes for ${report.requested} response id(s): ${report.items.length} item(s), ${report.missing.length} not found`,
  ];
  for (const id of report.missing) lines.push(`  not found: ${id}`);
  for (const it of report.items) {
    lines.push("");
    lines.push(
      `item ${it.item_id}  assessment ${it.assessment_id}  type=${it.type}  method=${it.method}  responses=${it.responses}`,
    );
    if (!it.rubric) {
      lines.push("  (no rubric)");
      continue;
    }
    const view = scoringView(it.rubric);
    lines.push(`  style=${it.rubric.style}  criteria=${view.criteria.length}`);
    for (const c of view.criteria) {
      lines.push(`  criterion ${c.id}  name=${q(c.name)}`);
      for (const l of c.levels) {
        lines.push(`    level ${l.id.padEnd(10)} points=${String(l.points).padEnd(5)} label=${q(l.label)}`);
      }
    }
    const flags = rubricFlags(it.rubric);
    lines.push(flags.length === 0 ? "  flags: none" : "  flags:");
    for (const f of flags) lines.push(`    - ${f}`);
  }
  return lines.join("\n");
}

// ---- all-or-nothing count ----------------------------------------------

export interface AllOrNothingItem {
  item_id: string;
  assessment_id: string;
  type: string;
  method: string;
  /** draft / published, or "archived" when the assessment is archived. */
  status: string;
  /** "<criterion id> (<points>/0)" for each all-or-nothing criterion. */
  criteria: string[];
}

export interface AllOrNothingReport {
  /** AI- or hybrid-scored items with a rubric. */
  aiItems: number;
  affected: AllOrNothingItem[];
}

/**
 * Every AI- or hybrid-scored item whose rubric has an all-or-nothing
 * criterion (lib/rubric/allOrNothing.ts): the scope of a proposed save rule
 * that would refuse such a rubric on AI-scored essays (not built yet; this
 * count decides it). Read-only, same transaction rules as loadRubricShapes; the
 * output names ids, types, methods and statuses only.
 */
export async function findAllOrNothing(db: Db): Promise<AllOrNothingReport> {
  const rows = await db.transaction(async (tx) => {
    await tx.execute(sql`set transaction read only`);
    await tx.execute(sql.raw(`set local statement_timeout = '${RUBRIC_SHAPE_STATEMENT_TIMEOUT}'`));
    return tx
      .select({
        item_id: items.id,
        assessment_id: items.assessment_id,
        type: items.type,
        config: items.config,
        status: assessments.status,
        archived_at: assessments.archived_at,
      })
      .from(items)
      .innerJoin(assessments, sql`${assessments.id} = ${items.assessment_id}`)
      .where(sql`${items.config} -> 'rubric' is not null and jsonb_typeof(${items.config} -> 'rubric') = 'object'`);
  });
  let aiItems = 0;
  const affected: AllOrNothingItem[] = [];
  for (const r of rows) {
    const config = r.config as ItemConfig | null;
    const rubric = config?.rubric as Rubric | undefined;
    const method = effectiveScoringMethod(r.type as ItemType, config);
    if (!rubric || (method !== "ai" && method !== "hybrid")) continue;
    aiItems += 1;
    const hits = allOrNothingCriteria(rubric);
    if (hits.length === 0) continue;
    affected.push({
      item_id: r.item_id,
      assessment_id: r.assessment_id,
      type: r.type,
      method,
      status: r.archived_at ? "archived" : r.status,
      criteria: hits.map((h) => `${h.id} (${h.points}/0)`),
    });
  }
  return { aiItems, affected };
}

export function formatAllOrNothing(report: AllOrNothingReport): string {
  const lines = [
    `── all-or-nothing criteria: ${report.affected.length} of ${report.aiItems} AI/hybrid item(s) with a rubric`,
  ];
  const tally = new Map<string, number>();
  for (const a of report.affected) {
    const key = `${a.type} ${a.method} ${a.status}`;
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  for (const [key, n] of [...tally].sort()) lines.push(`  ${key.padEnd(32)} ${n}`);
  if (report.affected.length > 0) lines.push("");
  for (const a of report.affected) {
    lines.push(
      `item ${a.item_id}  assessment ${a.assessment_id}  ${a.type} ${a.method} ${a.status}  ${a.criteria.join(", ")}`,
    );
  }
  return lines.join("\n");
}
