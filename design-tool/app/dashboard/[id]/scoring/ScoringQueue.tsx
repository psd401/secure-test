"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  NO_SCORE_REASONS,
  NO_SCORE_REASON_LABEL,
  noScoreLabel,
  type NoScoreReason,
} from "@/lib/scoring/competencyResult";
import Link from "next/link";
import type { Rubric, TableCellKeys, TableColumn, TableRow } from "@secure-test/schema";
import { scoringView } from "@/lib/ai/essayScorer/scoreCore";
import { rubricScaleLine, rubricScoreRows } from "@/lib/reporting/rubricScoreView";
import { describeWithheldFilters } from "@/lib/scoring/withheldFeedback";
import { tableCellMatches } from "@/lib/scoring/auto";
import { SafeguardingBadge } from "@/components/app/SafeguardingBadge";
import { alertHeading, openAlertCount } from "@/lib/safeguarding/alertView";
import { ChangeScoreControl } from "@/components/app/ChangeScoreControl";
import { RubricMatrixPicker } from "@/components/app/RubricMatrixPicker";
import { RubricMatrixTable } from "@/components/app/RubricMatrixTable";
import { ScoredRubricTable } from "@/components/app/ScoredRubricTable";
import { scoredRubricMatrix } from "@/lib/rubric/scoredMatrix";
import { TeacherFeedbackBox } from "@/components/app/TeacherFeedbackBox";
import { ScoreEssaysWithAiControl, scoreAllLabel } from "@/components/app/ScoreEssaysWithAiControl";
import { NO_SECTION } from "@/lib/scoring/sectionFilter";
import { reviewQueueUrl, unreviewedCardLine } from "@/lib/scoring/methodLabel";
import { pointsStep } from "@/lib/scoring/changeScoreDialog";

// Slice 39: client panel for the review queue. Two groups fall out of the
// API's `proposed` field: AI proposals awaiting approve/override, and
// responses needing a first manual score. Rubric items are scored by
// clicking one level per criterion (auto-summed); non-rubric items take
// bare points. Everything posts to the slice-39 action routes and
// refetches.
//
// R-4 (docs/rubric-upload-design.md): an `ai` / `hybrid` item with no
// proposal yet also gets a "Score with AI" button above the manual picker —
// before this the per-response rescore-ai route was only reachable from the
// proposal branch ("Re-run AI"), so a first proposal had no UI path at all.
//
// Safeguarding alerts slice 2 (docs/safeguarding-alerts-design.md, D-4): an
// answer with an unforced prompt-injection alert shows the alert and offers
// only "Score with AI anyway" (posts `{ "force": true }`) where Score with AI
// / Re-run AI would be. A plain Score with AI that the lazy screen turns into
// a 409 `injection_flagged` refetches, so the card lands in that same state.

interface QueueEntry {
  response_id: string;
  attempt_id: string;
  /** Slice 2 (5.4): the section the results matrix resolves for this attempt. */
  section?: string | null;
  /**
   * Hybrid transparency slice 2 (D-3): present only on the "Finalized by AI —
   * not reviewed" list — the final AI score no teacher has reviewed yet.
   */
  final?: {
    score_id: string;
    points: number;
    max_points: number;
    rationale: QueueRationale | null;
    scorer: string;
  };
  /**
   * Teacher feedback (docs/feedback-release-design.md, D-4): the saved comment
   * on this answer, or null. Absent from an older payload = none.
   */
  teacher_feedback?: { text: string; updated_at: string } | null;
  /** E12 slice 4: what this student saw as the stimulus, when it was their own earlier answer. */
  outline?: { origin: "source" | "inline" | "missing"; words: number } | null;
  student: { name: string; ssid: string };
  /**
   * Safeguarding alerts slice 2: the newest prompt-injection alert that still
   * withholds the AI score (not yet forced), and every wellbeing alert on this
   * answer. Absent from an older payload = none.
   */
  safeguarding?: {
    injection: {
      id: string;
      category: string;
      evidence: string;
      created_at: string;
      acknowledged_at: string | null;
    } | null;
    /** SG-F1: a prompt-injection alert the teacher overrode with Score with AI anyway. */
    injection_forced?: { id: string; ai_forced_at: string | null } | null;
    wellbeing: Array<{ id: string; category: string; acknowledged_at: string | null }>;
  };
  item: {
    id: string;
    position: number;
    type: string;
    stem: string;
    stem_html: string;
    scoring_method: string;
    rubric: Rubric | null;
    /** E3 slice 2: the denominator the manual score route accepts (rubric max, a table's cells, else 1). */
    max_points: number;
    /** E3 slice 2: the grid + keys for a table item; null for every other type. */
    table: {
      columns: TableColumn[];
      rows: TableRow[];
      corner: string | null;
      cell_keys: TableCellKeys | null;
    } | null;
  };
  response: {
    type: string;
    text?: string;
    choice_id?: string;
    choice_ids?: string[];
    matches?: Record<string, string>;
    ordered_ids?: string[];
    region_ids?: string[];
    cells?: Record<string, Record<string, string>>;
    // FB slice 1: a fill_blank response — blank id → option id or text.
    answers?: Record<string, string>;
    /** Slice 65: a drawing/upload answer — a reference, never the bytes. */
    upload_id?: string;
  };
  /**
   * Roadmap 4b-f (2026-09-14): a short-text answer, server-rendered through
   * KaTeX the way the client previews it. Null for every other response type
   * and for a blank answer; `response.text` still carries the raw typed text.
   */
  answer_html?: string | null;
  /**
   * RT slice 2 (docs/rich-text-essay-design.md): a formatted essay, rendered
   * server-side by renderEssayAnswerHtml (re-cleaned to the fixed subset).
   * Null for a plain essay and every other type; absent from an older payload.
   */
  essay_html?: string | null;
  /**
   * FB slice 3: a fill-in-the-blank answer as the sentence — the student's
   * answers in place, marked against the key — server-rendered by
   * renderFillBlankAnswerHtml. Null for every other type; absent from an
   * older payload.
   */
  fill_blank_html?: string | null;
  /**
   * Graphing calculator D-9: a graph answer in words, one line per object,
   * `correct` against the key (null with no key). Null for every other type;
   * absent from an older payload.
   */
  graph_lines?: { text: string; correct: boolean | null }[] | null;
  proposed: {
    score_id: string;
    points: number;
    max_points: number;
    rationale: QueueRationale | null;
    scorer: string;
  } | null;
}

interface QueueRationale {
  overall_rationale?: string;
  /** 2026-11-06: the safety filter stopped the AI's written feedback. */
  feedback_withheld?: { filters?: string[] };
  confidence?: number;
  criterion_scores?: Array<{
    criterion_id: string;
    level_id: string;
    points: number;
    rationale: string;
  }>;
}

interface QueueSections {
  labels: string[];
  hasBlank: boolean;
}

/** Score all with AI (2026-10-28): what a press in the filtered section
 * sends. Absent below edit access. */
interface QueueAiBatch {
  has_ai_items: boolean;
  attempt_ids: string[];
  count: number;
}

/** The control's section label: null with All sections (D-2: disabled). */
export function queueSectionLabel(section: string): string | null {
  if (section === "") return null;
  return section === NO_SECTION ? "No section" : section;
}

/**
 * What the queue shows under its controls. "Loading…" only until the FIRST
 * fetch is back (FR-H2): a refetch after a score keeps the list mounted, so a
 * card's unsaved feedback draft survives scoring another card.
 */
export function queueBodyState(
  loaded: boolean,
  entries: number,
  unreviewed: number,
): "loading" | "empty" | "list" {
  if (!loaded) return "loading";
  return entries === 0 && unreviewed === 0 ? "empty" : "list";
}

/**
 * R-4: does this entry offer a FIRST AI proposal? True only for an
 * `ai` / `hybrid` item that has no proposal yet — a `human` item never
 * offers one, and once a proposal exists the card shows "Re-run AI".
 */
export function offersAiScoring(entry: {
  item: { scoring_method: string };
  proposed: unknown | null;
}): boolean {
  if (entry.proposed) return false;
  return (
    entry.item.scoring_method === "ai" || entry.item.scoring_method === "hybrid"
  );
}

/**
 * Safeguarding alerts slice 2 (D-4): does this card replace Score with AI /
 * Re-run AI with "Score with AI anyway"? Only when an unforced
 * prompt-injection alert withholds the AI score AND the card would otherwise
 * offer an AI run at all — a proposal already there (Re-run AI) or a first
 * one on offer (`offersAiScoring`). A `human` item's card has no AI button to
 * replace, so it shows the alert and nothing more.
 */
export function offersScoreAnyway(entry: {
  item: { scoring_method: string };
  proposed: unknown | null;
  safeguarding?: { injection: unknown | null } | null;
}): boolean {
  if (!entry.safeguarding?.injection) return false;
  return entry.proposed !== null || offersAiScoring(entry);
}

/**
 * The refusal that means "reload, the card has changed": rescore-ai's 409
 * `injection_flagged`, raised when the lazy screen flags the answer at click
 * time. After the refetch the entry carries the alert, so the card shows it
 * and Score with AI anyway rather than a button that can only fail again.
 */
export function refetchesAfterRefusal(status: number, error: string | undefined): boolean {
  return status === 409 && error === "injection_flagged";
}

/** Safeguarding alerts slice 2: the withheld card's one AI button. */
export function ScoreAnywayRow({
  busy,
  onClick,
}: {
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <button
        disabled={busy}
        onClick={onClick}
        className="rounded-md border border-border px-3 py-1 text-xs font-medium disabled:opacity-40"
      >
        Score with AI anyway
      </button>
      <span className="text-xs text-muted-foreground">
        Read the answer first. Or score it yourself below.
      </span>
    </div>
  );
}

/**
 * Safeguarding alerts slice 2: what the queue card shows about the answer's
 * alerts — the injection alert in full (it is why the AI button changed), and
 * for a wellbeing alert the badge and a link to the student's page, where the
 * detail and Acknowledge live. Renders nothing when there are none.
 */
export function QueueAlerts({
  entry,
  assessmentId,
}: {
  entry: Pick<QueueEntry, "attempt_id" | "safeguarding">;
  assessmentId: string;
}) {
  const injection = entry.safeguarding?.injection ?? null;
  const forced = injection ? null : (entry.safeguarding?.injection_forced ?? null);
  const wellbeing = entry.safeguarding?.wellbeing ?? [];
  if (!injection && !forced && wellbeing.length === 0) return null;
  const openWellbeing = openAlertCount(wellbeing);
  return (
    <div className="mt-2 space-y-2">
      {injection ? (
        <div className="rounded border border-danger-foreground/40 bg-danger p-2">
          <p className="text-xs font-semibold text-danger-foreground">
            {alertHeading(injection.category)}
          </p>
          {injection.evidence ? (
            <blockquote className="mt-1 whitespace-pre-wrap rounded bg-background p-2 text-xs">
              {injection.evidence}
            </blockquote>
          ) : null}
          <p className="mt-1 text-xs text-muted-foreground">
            AI scoring is paused for this answer.
          </p>
        </div>
      ) : null}
      {forced ? (
        <p className="text-xs text-danger-foreground">
          AI scored at your request after this answer was flagged as a possible
          attempt to instruct the AI scorer.
        </p>
      ) : null}
      {wellbeing.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <SafeguardingBadge count={openWellbeing} />
          <Link
            href={`/dashboard/${assessmentId}/results/${entry.attempt_id}`}
            className="text-xs underline"
          >
            {openWellbeing > 0
              ? "Read the flagged answer on the student's page"
              : "Flagged earlier, acknowledged — see the student's page"}
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/** R-4: the needs-manual card's first-proposal row. Manual scoring stays below. */
export function ScoreWithAiRow({
  busy,
  onClick,
}: {
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <button
        disabled={busy}
        onClick={onClick}
        className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground disabled:opacity-40"
      >
        Score with AI
      </button>
      <span className="text-xs text-muted-foreground">
        Or score it yourself below.
      </span>
    </div>
  );
}

interface Props {
  assessmentId: string;
  assessmentName: string;
  /** Slice 2 (5.4): the `?section=` the page was opened with ("" = all). */
  initialSection?: string;
  /** FR: false for a non-impersonating admin — the feedback box is grayed
   * out, since the routes refuse that write (SEC-03). */
  canWriteFeedback?: boolean;
  /** A district (competency) assessment: the rubric picker offers No Score. */
  competency?: boolean;
}

function rubricMax(rubric: Rubric): number {
  return rubric.criteria.reduce(
    (sum, c) => sum + Math.max(...c.levels.map((l) => l.points)),
    0,
  );
}

/**
 * D-5: the levels a teacher picks from — the rubric as authored for
 * analytic/holistic, the derived Below / Meets / Exceeds target ladder for
 * a single-point rubric. Same view the AI scored against, so an override
 * writes ids the manual-score route accepts.
 */
function pickableRubric(rubric: Rubric): Rubric {
  return scoringView(rubric);
}

/** Level picks a proposal implies: criterion_id → level_id. */
function picksFromProposal(entry: QueueEntry): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const cs of entry.proposed?.rationale?.criterion_scores ?? []) {
    picked[cs.criterion_id] = cs.level_id;
  }
  return picked;
}

function responseText(entry: QueueEntry): string {
  const r = entry.response;
  if (typeof r.text === "string") return r.text;
  // A graph answer, one object per line in words (✓ / ✗ against a key).
  if (entry.graph_lines) {
    if (!entry.graph_lines.length) return "Nothing placed.";
    return entry.graph_lines
      .map((l) => `${l.correct === true ? "✓ " : l.correct === false ? "✗ " : ""}${l.text}`)
      .join("\n");
  }
  if (r.choice_id) return `Selected: ${r.choice_id}`;
  if (r.choice_ids) return `Selected: ${r.choice_ids.join(", ")}`;
  // Slice 47: match — pair-id mappings, readable if not pretty.
  if (r.matches) {
    return Object.entries(r.matches)
      .map(([left, right]) => `${left} → ${right}`)
      .join(", ");
  }
  // Slice 48: order — the student's arrangement, first to last.
  if (r.ordered_ids) return `Order: ${r.ordered_ids.join(" → ")}`;
  // Slice 49: hotspot — the marked region id(s).
  if (r.region_ids) return `Marked regions: ${r.region_ids.join(", ")}`;
  // E3: a table renders as a grid (tableGrid); this is the fallback text.
  if (r.cells) {
    return Object.entries(r.cells)
      .map(([row, cols]) => `${row}: ${Object.entries(cols).map(([c, v]) => `${c}=${v}`).join(", ")}`)
      .join("; ");
  }
  // FB: a fill_blank renders as the sentence (fill_blank_html); this is the
  // fallback text for a payload without it — blank id → answer.
  if (r.answers) {
    return Object.entries(r.answers)
      .map(([blank, v]) => `${blank}: ${v}`)
      .join(", ");
  }
  return JSON.stringify(r);
}

// E3 slice 2: the student's cells laid out as the grid they filled, with
// the expected text and a ✓ / ✗ under each keyed cell (same rule the auto
// scorer applies, so the hand-scorer sees what "auto" would have said) and
// a running "n of m keyed cells match" line. Teacher-only surface.
function tableGrid(entry: QueueEntry) {
  const table = entry.item.table;
  if (!table) return null;
  const cells = entry.response.cells ?? {};
  const keys = table.cell_keys ?? {};
  const showLabels = table.rows.some((r) => r.label.trim().length > 0);
  let keyed = 0;
  let matched = 0;
  for (const [rowId, cols] of Object.entries(keys)) {
    for (const [colId, key] of Object.entries(cols)) {
      keyed++;
      if (tableCellMatches(cells[rowId]?.[colId] ?? "", key)) matched++;
    }
  }
  const th = "border border-border bg-muted px-2 py-1 text-left text-xs font-medium";
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="min-w-max border-collapse text-sm">
        <thead>
          <tr>
            {showLabels ? <th className={th}>{table.corner ?? ""}</th> : null}
            {table.columns.map((c) => (
              <th key={c.id} className={th}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => (
            <tr key={r.id}>
              {showLabels ? <th className={th}>{r.label}</th> : null}
              {table.columns.map((c) => {
                const answer = cells[r.id]?.[c.id];
                const key = keys[r.id]?.[c.id];
                const ok = key !== undefined ? tableCellMatches(answer ?? "", key) : null;
                return (
                  <td key={c.id} className="border border-border px-2 py-1 align-top">
                    <div>{answer !== undefined && answer !== "" ? answer : <span className="text-muted-foreground">—</span>}</div>
                    {key !== undefined ? (
                      <div className={`text-xs ${ok ? "text-green-700" : "text-destructive"}`}>
                        {ok ? "✓" : "✗"} expected {key}
                      </div>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {keyed > 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">
          {matched} of {keyed} keyed cell{keyed === 1 ? "" : "s"} match the expected answers.
        </p>
      ) : null}
    </div>
  );
}

export function ScoringQueue({
  assessmentId,
  assessmentName,
  initialSection = "",
  canWriteFeedback = true,
  competency = false,
}: Props) {
  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [unreviewed, setUnreviewed] = useState<QueueEntry[]>([]);
  const [sections, setSections] = useState<QueueSections>({ labels: [], hasBlank: false });
  const [aiBatch, setAiBatch] = useState<QueueAiBatch | null>(null);
  const [section, setSection] = useState(initialSection);
  const [noScorePick, setNoScorePick] = useState<Record<string, NoScoreReason | undefined>>({});
  // The results page's "Review them" link lands on #unreviewed; the list
  // only exists once the fetch is back, so scroll there once, after it.
  const scrolledToHash = useRef(false);
  const [loading, setLoading] = useState(true);
  // True once the first fetch is back; a refetch does not clear it (FR-H2).
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Per-response rubric level picks: response_id -> criterion_id -> level_id
  const [picks, setPicks] = useState<Record<string, Record<string, string>>>({});
  // Per-response bare points for non-rubric items.
  const [rawPoints, setRawPoints] = useState<Record<string, string>>({});

  // The fetch itself. A refetch from an action resets through `refetch`
  // below; another assessment or section resets during render.
  const fetchQueue = useCallback(async () => {
    try {
      const res = await fetch(reviewQueueUrl(assessmentId, section));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as {
        entries: QueueEntry[];
        unreviewed?: QueueEntry[];
        sections?: QueueSections;
        ai_batch?: QueueAiBatch;
      };
      setEntries(body.entries);
      setUnreviewed(body.unreviewed ?? []);
      setSections(body.sections ?? { labels: [], hasBlank: false });
      setAiBatch(body.ai_batch ?? null);
      // D-6: an override starts from what the AI proposed, so a teacher who
      // disagrees with one criterion changes that one instead of re-picking
      // the whole rubric. Anything the teacher has already touched wins.
      const prefill: Record<string, Record<string, string>> = {};
      for (const entry of body.entries) {
        if (!entry.item.rubric || !entry.proposed) continue;
        const picked = picksFromProposal(entry);
        if (Object.keys(picked).length > 0) prefill[entry.response_id] = picked;
      }
      setPicks((prev) => ({ ...prefill, ...prev }));
    } catch (e) {
      setError(`load queue: ${(e as Error).message}`);
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, [assessmentId, section]);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    await fetchQueue();
  }, [fetchQueue]);

  const queueKey = `${assessmentId}|${section ?? ""}`;
  const [seenQueueKey, setSeenQueueKey] = useState(queueKey);
  if (seenQueueKey !== queueKey) {
    setSeenQueueKey(queueKey);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    // Sets state only after its first await (the rule cannot tell).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchQueue();
  }, [fetchQueue]);

  useEffect(() => {
    if (loading || scrolledToHash.current) return;
    scrolledToHash.current = true;
    if (window.location.hash === "#unreviewed") {
      document.getElementById("unreviewed")?.scrollIntoView();
    }
  }, [loading]);

  // Keeps the section in the address bar, so a reload or a shared link
  // opens the same filtered queue.
  function chooseSection(next: string) {
    setSection(next);
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("section", next);
    else url.searchParams.delete("section");
    window.history.replaceState(null, "", url);
  }

  async function act(run: () => Promise<Response>) {
    setBusy(true);
    setError(null);
    try {
      const res = await run();
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
          detail?: string;
        } | null;
        // Safeguarding alerts slice 2: the card changed under the click (the
        // lazy screen flagged the answer) — reload it before showing why.
        if (refetchesAfterRefusal(res.status, body?.error)) await refetch();
        throw new Error(body?.detail ?? body?.error ?? `HTTP ${res.status}`);
      }
      await refetch();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function approve(scoreId: string) {
    void act(() => fetch(`/api/scores/${scoreId}/approve`, { method: "POST" }));
  }

  function rerunAi(responseId: string) {
    void act(() =>
      fetch(`/api/responses/${responseId}/rescore-ai`, { method: "POST" }),
    );
  }

  // D-4: the teacher's explicit override of the withhold, recorded on the
  // alert by the route (`ai_forced_at`).
  function scoreAnyway(responseId: string) {
    void act(() =>
      fetch(`/api/responses/${responseId}/rescore-ai`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ force: true }),
      }),
    );
  }

  function saveRubricScore(entry: QueueEntry) {
    if (!entry.item.rubric) return;
    const rubric = pickableRubric(entry.item.rubric);
    const selection = picks[entry.response_id] ?? {};
    const criterion_scores = rubric.criteria.map((c) => {
      const levelId = selection[c.id];
      const level = c.levels.find((l) => l.id === levelId);
      if (!level) throw new Error("incomplete selection");
      return {
        criterion_id: c.id,
        level_id: level.id,
        points: level.points,
        rationale: "",
      };
    });
    const points = criterion_scores.reduce((s, c) => s + c.points, 0);
    void act(() =>
      fetch(`/api/responses/${entry.response_id}/score`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          points,
          max_points: rubricMax(rubric),
          criterion_scores,
        }),
      }),
    );
  }

  // Competency assessments: OSPI's No Score — 0 points, no picks, the
  // condition carried on the score. Asked first: a final cannot be un-made.
  function saveNoScore(entry: QueueEntry) {
    if (!entry.item.rubric) return;
    const reason = noScorePick[entry.response_id];
    if (!reason) return;
    if (!window.confirm(`Save a final No Score (${NO_SCORE_REASON_LABEL[reason]})?`)) return;
    const rubric = pickableRubric(entry.item.rubric);
    void act(() =>
      fetch(`/api/responses/${entry.response_id}/score`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ points: 0, max_points: rubricMax(rubric), no_score_reason: reason }),
      }),
    );
  }

  function saveRawScore(entry: QueueEntry) {
    // Review fix (2026-08-14): a typed-then-cleared field is "" and
    // Number("") === 0 — which would submit an IRREVERSIBLE final 0 (there
    // is no un-finalize route). An empty field is "no value", never 0.
    const raw = (rawPoints[entry.response_id] ?? "").trim();
    if (raw === "") {
      setError("enter a points value before saving");
      return;
    }
    const points = Number(raw);
    // E3 slice 2: the denominator comes from the server (a table is worth its
    // cells; everything else without a rubric is worth 1).
    const max = entry.item.max_points;
    if (!Number.isFinite(points) || points < 0 || points > max) {
      setError(`points must be between 0 and ${max} for this item`);
      return;
    }
    void act(() =>
      fetch(`/api/responses/${entry.response_id}/score`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ points, max_points: max }),
      }),
    );
  }

  const proposals = entries.filter((e) => e.proposed);
  const needsManual = entries.filter((e) => !e.proposed);

  function rubricPicker(entry: QueueEntry) {
    if (!entry.item.rubric) return null;
    const rubric = pickableRubric(entry.item.rubric);
    const selection = picks[entry.response_id] ?? {};
    const complete = rubric.criteria.every((c) => selection[c.id]);
    const total = rubric.criteria.reduce((sum, c) => {
      const level = c.levels.find((l) => l.id === selection[c.id]);
      return sum + (level?.points ?? 0);
    }, 0);
    return (
      <div className="mt-2 space-y-2">
        <RubricMatrixPicker
          rubric={rubric}
          selection={selection}
          disabled={busy}
          onPick={(criterionId, levelId) =>
            setPicks((prev) => ({
              ...prev,
              [entry.response_id]: {
                ...(prev[entry.response_id] ?? {}),
                [criterionId]: levelId,
              },
            }))
          }
        />
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">
            Total: {total} / {rubricMax(rubric)}
          </span>
          <button
            disabled={busy || !complete}
            onClick={() => saveRubricScore(entry)}
            className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground disabled:opacity-40"
          >
            Save final score
          </button>
        </div>
        {competency ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
            <label htmlFor={`no-score-${entry.response_id}`} className="text-xs text-muted-foreground">
              Or No Score:
            </label>
            <select
              id={`no-score-${entry.response_id}`}
              className="rounded border border-border bg-transparent px-2 py-1 text-xs"
              disabled={busy}
              value={noScorePick[entry.response_id] ?? ""}
              onChange={(e) =>
                setNoScorePick((prev) => ({
                  ...prev,
                  [entry.response_id]: (e.target.value || undefined) as NoScoreReason | undefined,
                }))
              }
            >
              <option value="">Choose a reason</option>
              {NO_SCORE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {NO_SCORE_REASON_LABEL[r]}
                </option>
              ))}
            </select>
            <button
              disabled={busy || !noScorePick[entry.response_id]}
              onClick={() => saveNoScore(entry)}
              className="rounded-md border border-border px-3 py-1 text-xs font-medium disabled:opacity-40"
            >
              Save No Score
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  // D-6: the proposal's per-criterion reading — the level the model chose
  // and why — above the overall rationale, so the teacher approves what the
  // family will read. Same rows the results page (and slice 5's print page)
  // render, from lib/reporting/rubricScoreView.
  function proposalDetail(entry: QueueEntry) {
    return rationaleDetail(entry, entry.proposed?.rationale, entry.proposed);
  }

  type ScoreNumbers = { points: number; max_points: number } | null | undefined;

  function rationaleDetail(entry: QueueEntry, rationale: QueueRationale | null | undefined, score: ScoreNumbers) {
    const withheld = rationale?.feedback_withheld;
    if (!withheld) return rationaleTable(entry, rationale, score);
    return (
      <>
        <p className="mt-2 text-xs font-medium">
          The AI safety filter ({describeWithheldFilters(withheld.filters ?? [])}) stopped the
          written feedback for this answer. Check the proposed score against the rubric.
        </p>
        {rationaleTable(entry, rationale, score)}
      </>
    );
  }

  function rationaleTable(entry: QueueEntry, rationale: QueueRationale | null | undefined, score: ScoreNumbers) {
    const noScore = noScoreLabel(rationale);
    if (noScore) return <p className="mt-2 text-xs font-medium">{noScore}</p>;
    const rows = rubricScoreRows(entry.item.rubric, rationale);
    // B1: a weighted rubric question's score is on its points, the rows on the rubric.
    const scale = rubricScaleLine(entry.item.rubric, score, rationale);
    if (rows.length === 0) return scale ? <p className="mt-2 text-xs text-muted-foreground">{scale}</p> : null;
    // Rubric matrix slice 4: the whole rubric, the AI's picks marked, its
    // reasons in the last column; the chosen-level table only when the
    // stored picks no longer land on the rubric.
    const matrix = scoredRubricMatrix(entry.item.rubric, rationale);
    if (matrix) {
      return (
        <div className="mt-2">
          {scale ? <p className="mb-1 text-xs text-muted-foreground">{scale}</p> : null}
          <ScoredRubricTable matrix={matrix} />
        </div>
      );
    }
    const cell = "border border-border px-2 py-1 align-top text-xs";
    return (
      <div className="mt-2 overflow-x-auto">
        {scale ? <p className="mb-1 text-xs text-muted-foreground">{scale}</p> : null}
        <table className="min-w-max border-collapse">
          <thead>
            <tr>
              <th className={`${cell} bg-muted text-left font-medium`}>Criterion</th>
              <th className={`${cell} bg-muted text-left font-medium`}>Level</th>
              <th className={`${cell} bg-muted text-left font-medium`}>Points</th>
              <th className={`${cell} bg-muted text-left font-medium`}>Why</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.criterion_id}>
                <td className={cell}>{r.criterion_name}</td>
                <td className={cell}>{r.level_label}</td>
                <td className={cell}>{r.points}</td>
                <td className={`${cell} text-muted-foreground`}>{r.rationale ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // Hybrid transparency slice 2 (D-3): a final AI score no teacher reviewed.
  // It already counts (D-2); Approve marks it reviewed (same route as a
  // proposal), Change replaces it. No confidence here (D-5).
  function finalBlock(entry: QueueEntry, final: NonNullable<QueueEntry["final"]>) {
    return (
      <div className="mt-3 rounded border border-border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm">{unreviewedCardLine(final)}</span>
          <div className="flex gap-2">
            <button
              disabled={busy}
              onClick={() => approve(final.score_id)}
              className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground disabled:opacity-40"
            >
              Approve
            </button>
            <ChangeScoreControl
              responseId={entry.response_id}
              questionLabel={`Q${entry.item.position + 1}`}
              score={{
                points: final.points,
                max_points: final.max_points,
                method: "ai",
                reviewed_by_sub: null,
              }}
              maxPoints={entry.item.max_points}
              rubric={entry.item.rubric ? scoringView(entry.item.rubric) : null}
              initialPicks={Object.fromEntries(
                (final.rationale?.criterion_scores ?? []).map((c) => [c.criterion_id, c.level_id]),
              )}
              onChanged={() => void refetch()}
            />
          </div>
        </div>
        {rationaleDetail(entry, final.rationale, final)}
        {final.rationale?.overall_rationale ? (
          <p className="mt-2 text-xs text-muted-foreground">
            {final.rationale.overall_rationale}
          </p>
        ) : null}
      </div>
    );
  }

  function entryCard(entry: QueueEntry) {
    return (
      <li
        key={entry.response_id}
        className="rounded-lg border border-border p-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-medium">
            Q{entry.item.position + 1} · {entry.student.name || entry.student.ssid}
          </span>
          <span className="text-xs text-muted-foreground">
            {entry.item.scoring_method}
          </span>
        </div>
        {/* stem_html is server-rendered by renderItemContent: text is
            HTML-escaped, math is KaTeX, image refs resolve owner-scoped
            or come back as inline-red placeholders — no injection vector. */}
        {/* FB slice 3: a fill-in-the-blank's stem is in its answer (the
            sentence below), so the clamped stem line — which would show the
            raw [[b1]] markers — is left out. */}
        {entry.fill_blank_html ? null : (
          <p
            className="mt-1 line-clamp-2 whitespace-pre-line text-xs text-muted-foreground"
            dangerouslySetInnerHTML={{ __html: entry.item.stem_html }}
          />
        )}
        <QueueAlerts entry={entry} assessmentId={assessmentId} />
        {entry.outline ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Outline:{" "}
            {entry.outline.origin === "source"
              ? `used (${entry.outline.words} words)`
              : entry.outline.origin === "inline"
                ? `written inline (${entry.outline.words} words)`
                : "missing"}
          </p>
        ) : null}
        {entry.response.type === "drawing_upload" ? (
          // F-1 (docs/reporting-design.md R0.2): the bytes live behind an
          // owner-scoped route, never inline in the queue payload.
          <img
            src={`/api/responses/${entry.response_id}/upload`}
            alt="Student drawing"
            className="mt-2 max-h-48 max-w-full rounded border border-border object-contain"
          />
        ) : entry.item.table ? (
          tableGrid(entry)
        ) : entry.fill_blank_html ? (
          // FB slice 3: fill_blank_html is server-rendered by
          // renderFillBlankAnswerHtml — stem text through renderItemContent,
          // answers and typed keys HTML-escaped — no injection vector.
          <div
            className="mt-2 max-h-64 overflow-y-auto whitespace-pre-line rounded bg-muted p-2 text-sm"
            dangerouslySetInnerHTML={{ __html: entry.fill_blank_html }}
          />
        ) : entry.essay_html ? (
          // RT slice 2: essay_html is the route's renderEssayAnswerHtml output —
          // the stored html re-cleaned to p / br / strong / em / u / lists,
          // every character of text escaped — so no injection vector.
          <blockquote
            className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded bg-muted p-2 text-sm"
            dangerouslySetInnerHTML={{ __html: entry.essay_html }}
          />
        ) : entry.answer_html ? (
          // Roadmap 4b-f: answer_html is server-rendered by
          // renderShortTextAnswer — KaTeX HTML for math that parses, escaped
          // plain text otherwise — so there is no injection vector here any
          // more than in stem_html above.
          <blockquote
            className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded bg-muted p-2 text-sm"
            dangerouslySetInnerHTML={{ __html: entry.answer_html }}
          />
        ) : (
          <blockquote className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded bg-muted p-2 text-sm">
            {responseText(entry)}
          </blockquote>
        )}

        {/* Hand-check row 838: on every short-answer card, finalized by AI or
            not — under Hybrid most never reach the level picker. */}
        {entry.item.rubric ? (
          <div className="mt-2">
            <ShortAnswerCredit type={entry.item.type} rubric={entry.item.rubric} />
          </div>
        ) : null}
        {entry.final ? (
          finalBlock(entry, entry.final)
        ) : entry.proposed ? (
          <div className="mt-3 rounded border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm">
                AI proposes <strong>{entry.proposed.points}</strong> /{" "}
                {entry.proposed.max_points}
                {entry.proposed.rationale?.confidence != null
                  ? ` · confidence ${entry.proposed.rationale.confidence}`
                  : ""}
              </span>
              <div className="flex gap-2">
                <button
                  disabled={busy}
                  onClick={() => approve(entry.proposed!.score_id)}
                  className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground disabled:opacity-40"
                >
                  Approve
                </button>
                {offersScoreAnyway(entry) ? (
                  <button
                    disabled={busy}
                    onClick={() => scoreAnyway(entry.response_id)}
                    className="rounded-md border border-border px-3 py-1 text-xs disabled:opacity-40"
                  >
                    Score with AI anyway
                  </button>
                ) : (
                  <button
                    disabled={busy}
                    onClick={() => rerunAi(entry.response_id)}
                    className="rounded-md border border-border px-3 py-1 text-xs disabled:opacity-40"
                  >
                    Re-run AI
                  </button>
                )}
              </div>
            </div>
            {proposalDetail(entry)}
            {entry.proposed.rationale?.overall_rationale ? (
              <p className="mt-2 text-xs text-muted-foreground">
                {entry.proposed.rationale.overall_rationale}
              </p>
            ) : null}
            <details className="mt-2">
              <summary className="cursor-pointer text-xs underline">
                Override with my own score
              </summary>
              {entry.item.rubric ? (
                rubricPicker(entry)
              ) : (
                <p className="mt-1 text-xs">No rubric on this item.</p>
              )}
            </details>
          </div>
        ) : (
          <>
            {offersScoreAnyway(entry) ? (
              <ScoreAnywayRow
                busy={busy}
                onClick={() => scoreAnyway(entry.response_id)}
              />
            ) : offersAiScoring(entry) ? (
              <ScoreWithAiRow
                busy={busy}
                onClick={() => rerunAi(entry.response_id)}
              />
            ) : null}
            {entry.item.rubric ? (
              rubricPicker(entry)
            ) : (
              <div className="mt-2 flex items-center gap-2">
                <label className="text-xs">
                  Points (of {entry.item.max_points}):{" "}
                  <input
                    type="number"
                    min={0}
                    max={entry.item.max_points}
                    step={pointsStep(entry.item.max_points)}
                    value={rawPoints[entry.response_id] ?? ""}
                    onChange={(e) =>
                      setRawPoints((prev) => ({
                        ...prev,
                        [entry.response_id]: e.target.value,
                      }))
                    }
                    className="w-20 rounded-md border border-border bg-transparent px-2 py-1 text-xs"
                  />
                </label>
                <button
                  disabled={
                    busy || (rawPoints[entry.response_id] ?? "").trim() === ""
                  }
                  onClick={() => saveRawScore(entry)}
                  className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground disabled:opacity-40"
                >
                  Save final score
                </button>
              </div>
            )}
          </>
        )}
        {/* Teacher feedback (docs/feedback-release-design.md, D-4 / D-12):
            saves on its own route, not through `act`, so a save neither
            refetches the queue nor waits on `busy`. */}
        <TeacherFeedbackBox
          endpoint={`/api/responses/${entry.response_id}/feedback`}
          initialText={entry.teacher_feedback?.text ?? ""}
          readOnly={!canWriteFeedback}
        />
      </li>
    );
  }

  const bodyState = queueBodyState(loaded, entries.length, unreviewed.length);

  return (
    <div className="space-y-8">
      <div>
        <Link
          href={`/dashboard/${assessmentId}`}
          className="text-sm text-muted-foreground underline"
        >
          ← Back to editor
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">
          Scoring queue — {assessmentName}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Responses awaiting a human. Auto-scored items never appear here;
          approving or saving writes the one final score per response
          (earlier AI proposals are kept as audit trail).
        </p>
      </div>

      {error ? (
        <p className="rounded border border-destructive/40 p-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {sections.labels.length > 0 || sections.hasBlank ? (
        <label className="flex items-center gap-2 text-sm">
          Section
          <select
            value={section}
            onChange={(e) => chooseSection(e.target.value)}
            className="rounded-md border border-border bg-transparent px-2 py-1 text-sm"
          >
            <option value="">All sections</option>
            {sections.labels.map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
            {sections.hasBlank ? <option value={NO_SECTION}>No section</option> : null}
          </select>
        </label>
      ) : null}

      {aiBatch?.has_ai_items ? (
        <div className="flex flex-wrap items-center gap-2">
          <ScoreEssaysWithAiControl
            attemptIds={aiBatch.attempt_ids}
            essayCount={aiBatch.count}
            sectionLabel={queueSectionLabel(section)}
            label={scoreAllLabel}
            onFinished={() => void refetch()}
          />
          <span className="text-xs text-muted-foreground">
            {section === ""
              ? "Choose a section to score its written answers with AI, then review them below."
              : "Scores land below for you to review."}
          </span>
        </div>
      ) : null}

      {bodyState === "loading" ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : bodyState === "empty" ? (
        <p className="text-sm text-muted-foreground">
          Nothing to review — every response is scored or auto-scorable.
        </p>
      ) : (
        <>
          {proposals.length > 0 ? (
            <section>
              <h2 className="text-lg font-semibold">
                AI proposals to review ({proposals.length})
              </h2>
              <ul className="mt-3 space-y-3">{proposals.map(entryCard)}</ul>
            </section>
          ) : null}
          {needsManual.length > 0 ? (
            <section>
              <h2 className="text-lg font-semibold">
                Needs manual scoring ({needsManual.length})
              </h2>
              <ul className="mt-3 space-y-3">{needsManual.map(entryCard)}</ul>
            </section>
          ) : null}
          {unreviewed.length > 0 ? (
            <section id="unreviewed">
              <h2 className="text-lg font-semibold">
                Finalized by AI — not reviewed ({unreviewed.length})
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Hybrid scored these on its own, and they already count. Approve
                keeps the score; Change replaces it.
              </p>
              <ul className="mt-3 space-y-3">{unreviewed.map(entryCard)}</ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

/**
 * AI short answer (2026-10-27): a short answer's key is short, so the queue
 * shows what earns each score in full, on every card, lowest score first,
 * rather than only as each level's tooltip. Nothing for any other type.
 */
export function ShortAnswerCredit({ type, rubric }: { type: string; rubric: Rubric }) {
  if (type !== "short_text") return null;
  const criterion = rubric.criteria[0];
  const credit = (criterion?.levels ?? []).filter((l) => l.points > 0 && l.descriptor?.trim());
  if (!criterion || credit.length === 0) return null;
  // Rubric matrix slice 4: a one-row table, the credit levels across the
  // top lowest first (RubricMatrixTable orders them by points).
  return (
    <div aria-label="What earns credit">
      <RubricMatrixTable
        rubric={{ ...rubric, criteria: [{ ...criterion, name: "Earns credit", levels: credit }] }}
      />
    </div>
  );
}
