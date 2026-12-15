"use client";

// Slice 87: one sitting, live. Same endpoint and cadence as the Sittings tab
// (docs/phase-7-slices.md, monitor v2), laid out for a teacher watching a
// room rather than editing an assessment.
//
// UX pass 1, slice 7 (SM-05/10/11/13/14/20): the header renders from the
// server's row before the first fetch; polling keeps going through a failed
// poll (the rows stay, the LiveIndicator says they are stale); five tiles
// triage the room and filter the table; a sticky alert reads as "Needs
// attention" only until the student is back at work, then as history; the
// peek is a real dialog. The attendance transport and the peek lifecycle
// (delete-on-read, discard-on-close) are unchanged.
import { LetBackInControl } from "@/components/app/LetBackInControl";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownAZ,
  ListOrdered,
  Monitor,
  Presentation,
  ScanEye,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/app/EmptyState";
import { LiveIndicator } from "@/components/app/LiveIndicator";
import { MonitorSummary, SUMMARY_ORDER } from "@/components/app/MonitorSummary";
import { PageHeader } from "@/components/app/PageHeader";
import { ProgressBar } from "@/components/app/ProgressBar";
import { SessionCode } from "@/components/app/SessionCode";
import { ShowCodeDialog } from "@/components/app/ShowCodeDialog";
import {
  SessionStatusBadge,
  StudentStatusBadge,
  sessionState,
  type StudentState,
} from "@/components/app/StatusBadge";
import { DeleteAttemptControl } from "@/components/app/DeleteAttemptControl";
import { ContinueInNewSessionControl } from "@/components/app/ContinueInNewSessionControl";
import { ExtendTimeControl } from "@/components/app/ExtendTimeControl";
import { HandInAllControl } from "@/components/app/HandInAllControl";
import { PassBackAllControl } from "@/components/app/PassBackAllControl";
import { HandInAttemptControl } from "@/components/app/HandInAttemptControl";
import { PassBackControl } from "@/components/app/PassBackControl";
import { SafeguardingBadge } from "@/components/app/SafeguardingBadge";
import { ViewScreenDialog } from "@/components/app/ViewScreenDialog";
import { ApiError, sessionErrorCopy } from "@/lib/ui/errorCopy";
import { closesAt } from "@/lib/ui/format";
import { PRODUCT_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";
import {
  LIVE_INTERVAL_MS,
  ago,
  alertIsCurrent,
  canExtend,
  canHandInAll,
  passBackAllTargets,
  closeDialogCopy,
  countInProgress,
  deadlineNote,
  rejoinNote,
  eventLabel,
  earlierSessionNote,
  endedSessionBanner,
  speechToTextNote,
  departuresNote,
  idleFor,
  pruneSelection,
  selectAllState,
  selectableAttemptIds,
  studentState,
  type AttendancePayload,
  type AttendanceRow,
} from "../../attendanceView";

interface Props {
  assessmentId: string;
  assessmentName: string;
  sittingId: string;
  /** From the server row, so the header paints before the first fetch (SM-05). */
  code: string;
  status: string;
  expiresAt: string;
  /** Practice sittings (docs/practice-sitting-design.md, D-5): "class" for
   * every sitting a teacher runs for students. The db column has no literal
   * type, so this stays `string` rather than narrowing something Drizzle
   * doesn't; optional so existing callers (and tests) that predate practice
   * sittings still type-check as an ordinary class sitting. */
  kind?: string;
  /** The assessment has no time limit: Adjust time opens on "No time limit"
   * (2026-10-05, `untimedDeadlineWarning`). */
  assessmentUntimed?: boolean;
  /** Working-time clock (D3): "+N minutes" instead of a new deadline. */
  workingTime?: boolean;
  /** Row ES: the sitting's scope, copied by "Continue in a new session". */
  sectionPsId?: string | null;
  studentPsIds?: string[] | null;
  /** Row ES: arrived from "Continue in a new session" — open on the code. */
  openCodeOnLoad?: boolean;
  /** SEC-04 (security audit 2026-10-24): Delete attempt is `own` on the
   * assessment (D-R5); a run- or edit-level grantee monitoring the sitting
   * gets no button, matching the route's 404. Optional so callers that
   * predate it (tests) render as before. */
    canDeleteAttempts?: boolean;
  /** CBA slice 4: a proctor has no Test sessions tab to go back to. */
  backHref?: string;
  backLabel?: string;
  /**
   * F-3 (CBA hand-run): the viewer reached this sitting as its proctor —
   * `run` on their own students only. Pass back, the editor breadcrumb and the
   * results link would all be refused (404), so they are not offered.
   */
  proctor?: boolean;
}

async function readError(res: Response): Promise<ApiError> {
  let code = `http_${res.status}`;
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === "string") code = body.error;
  } catch {
    // not JSON
  }
  return new ApiError(code, res.status);
}

function describe(e: unknown): string {
  const code = e instanceof ApiError ? e.code : "network";
  const copy = sessionErrorCopy(code);
  return copy.showCode ? `${copy.message} ${code}` : copy.message;
}

const EMPTY_COUNTS: Record<StudentState, number> = {
  needs_attention: 0,
  idle: 0,
  in_progress: 0,
  not_joined: 0,
  handed_in: 0,
};

export function MonitorView({
  assessmentId,
  assessmentName,
  sittingId,
  code,
  status,
  expiresAt,
  kind,
  assessmentUntimed = false,
  workingTime = false,
  sectionPsId = null,
  studentPsIds = null,
  openCodeOnLoad = false,
  canDeleteAttempts = true,
  backHref,
  backLabel = "Back to test sessions",
  proctor = false,
}: Props) {
  // D-5: the Monitor's one row on a practice sitting — no "Hand in everyone"
  // or "Extend time" at the header level, same exclusions the Test sessions
  // tab's row applies (SittingsPanel.tsx). The per-row actions (View screen,
  // Hand in, Extend time, Delete attempt) already work generically off the
  // row's own status and need no change.
  const isPractice = kind === "practice";
  const [data, setData] = useState<AttendancePayload | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [pollFailedAt, setPollFailedAt] = useState<Date | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showCode, setShowCode] = useState(openCodeOnLoad);
  const [pendingClose, setPendingClose] = useState(false);
  const [filter, setFilter] = useState<StudentState | null>(null);
  const [sort, setSort] = useState<"triage" | "name">("triage");
  // Monitor checkboxes (2026-09-24): the attempt ids ticked for "Adjust time
  // for selected". Not offered on a practice sitting (D-5 — one row, the
  // teacher's own; the per-row Adjust time covers it).
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/test-sessions/${sittingId}/attendance`);
      if (!res.ok) throw await readError(res);
      const body = (await res.json()) as AttendancePayload;
      setData(body);
      setFetchedAt(Date.now());
      setNow(Date.now());
      setPollFailedAt(null);
    } catch {
      // Keep the last rows on screen; the LiveIndicator reports the stale
      // snapshot and the next tick retries.
      setPollFailedAt(new Date());
      setNow(Date.now());
    }
  }, [sittingId]);

  useEffect(() => {
    // Sets state only after its first await (the rule cannot tell).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // A row that stops being eligible after a reload (handed in, deleted) drops
  // out of the selection, so the button's count is always what would be sent.
  // Pruned during render when a new payload arrives, not in an effect.
  const [seenData, setSeenData] = useState(data);
  if (seenData !== data) {
    setSeenData(data);
    if (data) setSelected((prev) => pruneSelection(prev, data.rows));
  }
  const eligibleIds = useMemo(() => selectableAttemptIds(data?.rows ?? []), [data]);
  const allState = selectAllState(selected.size, eligibleIds.length);
  const toggleSelected = useCallback((attemptId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(attemptId)) next.delete(attemptId);
      else next.add(attemptId);
      return next;
    });
  }, []);

  // Server props first, the live payload once it arrives — so `open` (and
  // therefore polling) never depends on a fetch having succeeded.
  const session = data?.test_session ?? { status, expires_at: expiresAt };
  const state = sessionState(session, now);
  const open = state === "open";
  // UX pass 2 slice 4 (P2-8): a Closed session promises "students already in
  // can finish" — keep polling while any of them is still working.
  const anyStillWorking = (data?.rows ?? []).some(
    (r) => r.status === "in_progress",
  );
  const polling = open || anyStillWorking;

  useEffect(() => {
    if (!polling) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const tick = () => {
      if (document.visibilityState === "hidden") return;
      setNow(Date.now());
      void load();
    };
    const start = () => {
      if (timer === null) timer = setInterval(tick, LIVE_INTERVAL_MS);
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stop();
      else {
        tick();
        start();
      }
    };
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [polling, load]);

  async function confirmClose() {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/test-sessions/${sittingId}/close`, {
        method: "POST",
      });
      if (!res.ok) throw await readError(res);
      await load();
    } catch (err) {
      setActionError(describe(err));
    } finally {
      setBusy(false);
      setPendingClose(false);
    }
  }

  const rows = useMemo(() => {
    const list = (data?.rows ?? []).map((r) => ({
      row: r,
      state: studentState(r, now),
    }));
    const rank = (s: StudentState) => SUMMARY_ORDER.indexOf(s);
    list.sort((a, b) =>
      sort === "triage"
        ? rank(a.state) - rank(b.state) || a.row.name.localeCompare(b.row.name)
        : a.row.name.localeCompare(b.row.name),
    );
    return list;
  }, [data, now, sort]);

  const counts = useMemo(() => {
    const c = { ...EMPTY_COUNTS };
    for (const r of rows) c[r.state] += 1;
    return c;
  }, [rows]);

  const visible = filter ? rows.filter((r) => r.state === filter) : rows;

  // D-5: a practice sitting has no roster scope — "all your sections" would
  // be a class-shaped assumption for a sitting that admits only the teacher.
  const scopeLabel = isPractice
    ? "you"
    : data
      ? data.test_session.student_ps_ids
        ? `${data.test_session.student_ps_ids.length} picked students`
        : data.test_session.section_ps_id
          ? "one section"
          : "all your sections"
      : null;

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PageHeader
        crumbs={
          proctor
            ? [
                { label: "Assessments", href: "/dashboard" },
                { label: "Competency assessments", href: "/dashboard/proctoring" },
              ]
            : [
                { label: "Assessments", href: "/dashboard" },
                {
                  label: assessmentName,
                  href: `/dashboard/${assessmentId}?tab=sessions`,
                },
              ]
        }
        title={`Monitor ${code}`}
        status={<SessionStatusBadge state={state} />}
        description={
          open
            ? `${assessmentName} · ${closesAt(session.expires_at, new Date(now))}`
            : assessmentName
        }
        actions={
          <>
            {open ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowCode(true)}
              >
                <Presentation aria-hidden />
                Show code
              </Button>
            ) : null}
            {/* Row ES (D-2): every ended or closed class sitting. */}
            {!open && !isPractice ? (
              <ContinueInNewSessionControl
                assessmentId={assessmentId}
                sitting={{ section_ps_id: sectionPsId, student_ps_ids: studentPsIds }}
                size="default"
                variant="default"
              />
            ) : null}
            <Button type="button" variant="outline" onClick={() => load()}>
              Refresh
            </Button>
            {open ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setPendingClose(true)}
              >
                Close session
              </Button>
            ) : null}
            {/* "Hand in everyone now" (James, 2026-09-16): the per-attempt
                Hand in, applied to the whole sitting. Enabled on exactly what
                the route accepts (canHandInAll) — otherwise disabled with the
                same note the per-attempt control uses below. D-5: not on a
                practice sitting — one attempt, the teacher's own. */}
            {!isPractice ? (
              <HandInAllControl
                sessionId={sittingId}
                inProgress={countInProgress(data?.rows ?? [])}
                onHandedIn={() => void load()}
                size="default"
                disabledReason={
                  canHandInAll(!open, data?.rows ?? [])
                    ? undefined
                    : "End the test session first, then hand in."
                }
              />
            ) : null}
            {/* U-25 slice 1 (docs/bulk-pass-back-and-corrections-design.md,
                D-1 by sitting): every handed-in row's Pass back at once.
                Not on a practice sitting, like Hand in everyone. */}
            {!isPractice && !proctor ? (
              <PassBackAllControl
                assessmentId={assessmentId}
                {...passBackAllTargets(data?.rows ?? [])}
                workingTime={workingTime}
                scope="this test session"
                onPassedBack={() => void load()}
                size="default"
              />
            ) : null}
            {/* Extend time, whole sitting: additive, so — unlike Hand in
                everyone — it is never gated on the sitting being open or
                closed, only on someone in-progress to extend. D-5: not on a
                practice sitting either; the per-row Extend time still works.
                The one adjustment that also covers students who join LATER
                (2026-09-24): "No time limit" here sets the sitting's flag. */}
            {!isPractice ? (
              <ExtendTimeControl
                assessmentUntimed={assessmentUntimed}
                workingTime={workingTime}
                sittingEnded={!open}
                target={{ kind: "sitting", sessionId: sittingId }}
                onExtended={() => void load()}
                currentDeadlines={(data?.rows ?? [])
                  .filter((r) => canExtend(r.status))
                  .map((r) => r.deadline_at)}
                size="default"
                disabledReason={
                  (data?.rows ?? []).some((r) => canExtend(r.status))
                    ? undefined
                    : "No one is in progress on this session."
                }
              />
            ) : null}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <SessionCode code={code} size="header" />
        <div className="space-y-1 text-sm">
          {data ? (
            <div>
              {data.counts.joined} of {data.counts.expected} joined ·{" "}
              {data.counts.submitted} handed in
              {data.counts.submitted_earlier > 0
                ? ` · ${data.counts.submitted_earlier} already handed in`
                : null}
            </div>
          ) : null}
          <LiveIndicator
            intervalMs={LIVE_INTERVAL_MS}
            updatedAgo={
              fetchedAt ? ago(new Date(fetchedAt).toISOString(), now) : "—"
            }
            failedAt={pollFailedAt}
            onRetry={() => load()}
            live={polling}
          />
        </div>
      </div>

      {/* Row ES (D-3): why Adjust time can't bring anyone back. */}
      {!open && !isPractice && endedSessionBanner(countInProgress(data?.rows ?? [])) ? (
        <Alert>
          <AlertDescription>
            {endedSessionBanner(countInProgress(data?.rows ?? []))}
          </AlertDescription>
        </Alert>
      ) : null}

      {actionError ? (
        <Alert variant="destructive">
          <AlertTitle>{actionError}</AlertTitle>
        </Alert>
      ) : null}

      {/* WCAG 4.1.3: the count a teacher would otherwise have to re-scan for. */}
      <p className="sr-only" role="status" aria-live="polite">
        {counts.needs_attention === 0
          ? "Nobody needs attention."
          : `${counts.needs_attention} need${counts.needs_attention === 1 ? "s" : ""} attention.`}
      </p>

      {data === null ? (
        <div
          className="space-y-3"
          aria-busy="true"
          aria-label="Loading attendance"
        >
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : data.rows.length === 0 ? (
        <EmptyState
          icon={<Monitor />}
          title="No one has joined yet"
          description={
            <>
              Open to {scopeLabel}. Students open {PRODUCT_NAME}, sign in, and
              enter code{" "}
              <span className="font-mono font-semibold tracking-widest">
                {code}
              </span>
              .
            </>
          }
          action={
            open ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowCode(true)}
              >
                <Presentation aria-hidden />
                Show code
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <MonitorSummary
            counts={counts}
            active={filter}
            onSelect={setFilter}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>
              {filter ? `Showing ${visible.length} of ${rows.length}. ` : null}
              <ScanEye
                className="mr-1 inline size-4 align-text-bottom"
                aria-hidden
              />
              View screen takes one still of a student&apos;s screen; the
              student sees a notice.
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setSort((s) => (s === "triage" ? "name" : "triage"))
              }
              aria-pressed={sort === "name"}
            >
              {sort === "triage" ? (
                <ArrowDownAZ aria-hidden />
              ) : (
                <ListOrdered aria-hidden />
              )}
              {sort === "triage" ? "Sort A–Z" : "Sort by status"}
            </Button>
          </div>

          {/* Monitor checkboxes (2026-09-24): Adjust time for just the ticked
              students. Posts to the sitting route with `attempt_ids`, so it
              never changes the sitting's own flag — later joiners are the
              header control's business. D-5: not on a practice sitting. */}
          {!isPractice ? (
            <div className="flex justify-end">
              <ExtendTimeControl
                assessmentUntimed={assessmentUntimed}
                workingTime={workingTime}
                target={{
                  kind: "selected",
                  sessionId: sittingId,
                  attemptIds: [...selected],
                }}
                label={`Adjust time for selected (${selected.size})`}
                sittingEnded={!open}
                onExtended={() => {
                  setSelected(new Set());
                  void load();
                }}
                currentDeadlines={(data?.rows ?? [])
                  .filter((r) => r.attempt_id !== null && selected.has(r.attempt_id))
                  .map((r) => r.deadline_at)}
                disabledReason={
                  selected.size > 0
                    ? undefined
                    : "Tick the students in progress to adjust first."
                }
              />
            </div>
          ) : null}

          {/* Narrow windows (2026-09-24, a pilot teacher's half-width Monitor):
              the table's own container is the one scroller — a second
              overflow wrapper here only nested it — and Progress / Last
              activity drop below lg so the row's actions fit without a
              sideways scroll that macOS hides and a mouse wheel never
              reaches. Status still carries the idle time and the deadline. */}
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  {!isPractice ? (
                    <TableHead className="w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all students in progress"
                        checked={allState === "all"}
                        ref={(el) => {
                          if (el) el.indeterminate = allState === "some";
                        }}
                        disabled={eligibleIds.length === 0}
                        onChange={() =>
                          setSelected(
                            allState === "all" ? new Set() : new Set(eligibleIds),
                          )
                        }
                      />
                    </TableHead>
                  ) : null}
                  <TableHead>Student</TableHead>
                  <TableHead className="hidden lg:table-cell">Progress</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden lg:table-cell">Last activity</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map(({ row: r, state: st }) => (
                  <StudentRow
                    key={r.ps_id}
                    row={r}
                    state={st}
                    now={now}
                    assessmentId={assessmentId}
                    sessionClosed={session.status === "closed"}
                    sittingEnded={!open}
                    onDeleted={() => void load()}
                    selectable={!isPractice}
                    selected={r.attempt_id !== null && selected.has(r.attempt_id)}
                    onToggleSelected={toggleSelected}
                    assessmentUntimed={assessmentUntimed}
                    workingTime={workingTime}
                    canDelete={canDeleteAttempts}
                    proctor={proctor}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <p className="text-sm text-muted-foreground">
        <Link
          href={backHref ?? `/dashboard/${assessmentId}?tab=sessions`}
          className="hover:underline"
        >
          {backLabel}
        </Link>
      </p>

      <ShowCodeDialog
        open={showCode}
        onOpenChange={setShowCode}
        code={code}
        assessmentName={assessmentName}
      />

      <AlertDialog
        open={pendingClose}
        onOpenChange={(o) => {
          if (!o && !busy) setPendingClose(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close session {code}?</AlertDialogTitle>
            {/* D-6 (docs/close-session-ends-attempts-design.md): when anyone is
                still working, say so and say what happens to them. The count
                comes from the rows on screen, read before the close. */}
            <AlertDialogDescription>
              {closeDialogCopy(countInProgress(data?.rows ?? []))}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void confirmClose();
              }}
            >
              {busy ? "Closing…" : "Close session"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}

function StudentRow({
  row: r,
  state: st,
  now,
  assessmentId,
  sessionClosed,
  sittingEnded,
  onDeleted,
  assessmentUntimed,
  workingTime,
  selectable,
  selected,
  onToggleSelected,
  canDelete,
  proctor,
}: {
  row: AttendanceRow;
  state: StudentState;
  now: number;
  assessmentId: string;
  sessionClosed: boolean;
  /** Row ES (D-4): closed OR past its end time — the Adjust time dialog's note. */
  sittingEnded: boolean;
  onDeleted: () => void;
  assessmentUntimed: boolean;
  workingTime: boolean;
  /** Whether the checkbox COLUMN exists (not on a practice sitting). */
  selectable: boolean;
  selected: boolean;
  onToggleSelected: (attemptId: string) => void;
  canDelete: boolean;
  /** F-3: no Pass back and no results link for a proctor. */
  proctor: boolean;
}) {
  const idle = idleFor(r, now);
  const current = st === "needs_attention";
  // H-1 (2026-09-17): handed in through an EARLIER sitting, so there is no
  // attempt of this sitting's to progress, poll or act on.
  const earlier = r.status === "submitted_earlier";
  const earlierNote = earlierSessionNote(r);
  const speechNote = speechToTextNote(r);
  const leftNote = departuresNote(r);
  return (
    <TableRow
      className={cn(
        current && "shadow-[inset_4px_0_0_var(--danger-foreground)]",
      )}
    >
      {selectable ? (
        <TableCell className="w-8">
          {canExtend(r.status) && r.attempt_id ? (
            <input
              type="checkbox"
              aria-label={`Select ${r.name}`}
              checked={selected}
              onChange={() => onToggleSelected(r.attempt_id!)}
            />
          ) : null}
        </TableCell>
      ) : null}
      <TableCell className="whitespace-normal">
        <div className="font-medium">
          {r.name}
          {r.in_scope ? null : (
            <span className="ml-2 text-xs text-muted-foreground">
              (not in scope)
            </span>
          )}
        </div>
        <div className="text-xs text-muted-foreground">
          {r.section_label ?? "—"}
        </div>
      </TableCell>
      <TableCell className="hidden lg:table-cell">
        {r.status === "not_joined" ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <ProgressBar
            value={r.answered}
            max={r.total_items}
            done={r.status === "submitted" || earlier}
          />
        )}
      </TableCell>
      <TableCell>
        {/* Wrapping flex: a long chip drops to the next line rather than
            widening the column (hand-run finding 2026-08-27). */}
        <div className="flex flex-wrap items-center gap-1.5">
          <StudentStatusBadge
            state={st}
            detail={
              earlier
                ? "(earlier session)"
                : st === "idle" && idle !== null
                  ? `${Math.round(idle / 60_000)} min`
                  : undefined
            }
          />
          {earlierNote ? (
            <span className="text-xs text-muted-foreground">{earlierNote}</span>
          ) : null}
          {/* Safeguarding alerts slice 2: an OPEN alert on this attempt —
              the per-student results page has the detail and Acknowledge. */}
          {r.attempt_id && (r.safeguarding_open ?? 0) > 0 ? (
            proctor ? (
              <SafeguardingBadge count={r.safeguarding_open ?? 0} />
            ) : (
              <Link
                href={`/dashboard/${assessmentId}/results/${r.attempt_id}`}
                className="no-underline"
              >
                <SafeguardingBadge count={r.safeguarding_open ?? 0} />
              </Link>
            )
          ) : null}
          {/* Time extension: the effective deadline, once there is one to
              show — null on every row with no limit and no extension; "No
              time limit" once the teacher removed it (2026-09-24). */}
          {!earlier &&
          deadlineNote(r.deadline_at, r.deadline_passed, new Date(now), r.time_limit_removed, r.working_time) ? (
            <span
              className={
                r.deadline_passed && !r.time_limit_removed
                  ? "text-xs text-warning-foreground"
                  : "text-xs text-muted-foreground"
              }
            >
              {deadlineNote(r.deadline_at, r.deadline_passed, new Date(now), r.time_limit_removed, r.working_time)}
            </span>
          ) : null}
          {/* Rejoin approval (D2): the student left and asks to come back
              in; or was let back in and has not rejoined yet. */}
          {!earlier && rejoinNote(r.rejoin) ? (
            <span
              className={
                r.rejoin === "asked"
                  ? "text-xs font-medium text-warning-foreground"
                  : "text-xs text-muted-foreground"
              }
            >
              {rejoinNote(r.rejoin)}
            </span>
          ) : null}
          {/* Speech-to-text (2026-10-01): the pre-flight on the student's
              Mac did not come back ready, so they have no "Speak my
              answer". A note, not an alert — nothing to act on mid-test. */}
          {speechNote ? (
            <span className="text-xs text-muted-foreground">{speechNote}</span>
          ) : null}
          {leftNote ? (
            <span className="text-xs text-warning-foreground">{leftNote}</span>
          ) : null}
          {/* `alertIsCurrent`, not `current`: a waiting rejoin also makes the
              row need attention (D2), and an old alert must not read as new. */}
          {r.alert && alertIsCurrent(r) ? (
            <span className="text-xs text-danger-foreground">
              {eventLabel(r.alert.kind)} · {ago(r.alert.at, now)}
            </span>
          ) : r.alert && !alertIsCurrent(r) ? (
            <Badge
              variant="outline"
              className="font-normal text-muted-foreground"
            >
              Earlier: {eventLabel(r.alert.kind)} · {ago(r.alert.at, now)}
            </Badge>
          ) : null}
        </div>
      </TableCell>
      <TableCell className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">
        {r.status === "not_joined" || earlier
          ? "—"
          : ago(r.last_activity_at, now)}
      </TableCell>
      <TableCell className="text-right">
        {/* H-1: a `submitted_earlier` row's attempt_id belongs to ANOTHER
            sitting — no View screen, no Hand in, no Delete from here. Pass
            back is the one exception (docs/pass-back-design.md): the route
            works on the attempt directly, whichever sitting it is bound to,
            so a teacher watching THIS room can still send a student's
            already-submitted-elsewhere attempt back to them. */}
        {r.attempt_id && r.status !== "not_joined" ? (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {(r.status === "submitted" || earlier) && !proctor ? (
              <PassBackControl
                attemptId={r.attempt_id}
                studentName={r.name}
                workingTime={workingTime}
                // The Monitor has no per-response score list in hand; the
                // simpler "scored on the next hand-in" line covers it either
                // way (docs/pass-back-design.md, slice 2 note).
                scoreCount={0}
                timed={r.timed}
                onPassedBack={onDeleted}
                size="sm"
              />
            ) : null}
            {earlier ? null : (
              <>
                {r.rejoin === "asked" ? (
                  <LetBackInControl attemptId={r.attempt_id} onApproved={onDeleted} />
                ) : null}
                <ViewScreenControl
                  attemptId={r.attempt_id}
                  studentName={r.name}
                  enabled={r.status === "in_progress"}
                />
                {/* Time limit / unfinished attempts (D-1/A): a student who ran
                out of time or otherwise never handed in. Enabled once the
                session is closed — or, T-2, once this attempt's own deadline
                has passed, which is exactly when the hand-in route drops its
                `session_open` refusal (there is no answer in flight to
                protect once the server is refusing their writes). Delete
                beside it has no such relaxation in its route, so it keeps the
                session-closed rule alone. */}
                {r.status === "in_progress" ? (
                  <HandInAttemptControl
                    attemptId={r.attempt_id}
                    studentName={r.name}
                    answeredCount={r.answered}
                    onHandedIn={onDeleted}
                    disabledReason={
                      sessionClosed || r.deadline_passed
                        ? undefined
                        : "End the test session first, then hand in."
                    }
                  />
                ) : null}
                {/* Extend time, one student: additive, so enabled any time the
                attempt is in progress — no session-closed gate. */}
                {canExtend(r.status) ? (
                  <ExtendTimeControl
                    assessmentUntimed={assessmentUntimed}
                    workingTime={workingTime}
                    target={{ kind: "attempt", attemptId: r.attempt_id }}
                    sittingEnded={sittingEnded}
                    onExtended={onDeleted}
                    currentDeadlines={[r.deadline_at]}
                  />
                ) : null}
                {/* Roadmap 2026-09: a wrong-student join or a retake. Disabled
                while the student may still be locked in — the route 409s
                for the same case (`session_open`). Owner-only (SEC-04). */}
                {canDelete ? (
                  <DeleteAttemptControl
                    attemptId={r.attempt_id}
                    studentName={r.name}
                    onDeleted={onDeleted}
                    disabledReason={
                      r.status === "submitted" || sessionClosed
                        ? undefined
                        : "End the test session first, then delete."
                    }
                  />
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </TableCell>
    </TableRow>
  );
}

/** How often the row asks "is the frame in yet?" after requesting a peek —
 * its own short poll rather than the 5 s attendance poll, because the GET
 * consumes the image (delete-on-read) and must therefore be the ONE reader,
 * fired only while this row is actually waiting. */
const PEEK_WAIT_INTERVAL_MS = 2_500;
/** Give up after the server's 30 s pending window plus one upload's grace —
 * by then the request has expired server-side and nothing can arrive. */
const PEEK_WAIT_TIMEOUT_MS = 40_000;

type PeekPhase = "idle" | "waiting" | "ready" | "failed";

/**
 * Peek P3 (docs/on-demand-peek-design.md): the teacher's end of the cycle.
 * Click → POST the request → poll the collect endpoint until the student's
 * client answers → show the frame in a dialog. The image lives in component
 * state only, exactly as long as the dialog is open — the server deleted its
 * copy the moment the GET returned it. `capturedAt` is taken when the frame
 * arrives, not at render (SM-20).
 */
function ViewScreenControl({
  attemptId,
  studentName,
  enabled,
}: {
  attemptId: string;
  studentName: string;
  enabled: boolean;
}) {
  const [phase, setPhase] = useState<PeekPhase>("idle");
  const [image, setImage] = useState<string | null>(null);
  const [capturedAt, setCapturedAt] = useState<Date | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (timer.current !== null) clearInterval(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stopPolling, [stopPolling]);

  async function requestPeek() {
    setNote(null);
    try {
      const res = await fetch(`/api/attempts/${attemptId}/peek`, {
        method: "POST",
      });
      if (res.status === 429) {
        setNote("Just asked — give it a few seconds.");
        return;
      }
      if (res.status === 409) {
        setNote("The student is no longer in the test.");
        return;
      }
      if (!res.ok) throw await readError(res);
    } catch {
      setPhase("failed");
      setNote("Couldn't ask for the screen. Try again.");
      return;
    }
    setPhase("waiting");
    const startedAt = Date.now();
    stopPolling();
    timer.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/attempts/${attemptId}/peek/image`);
        if (!res.ok) throw await readError(res);
        const body = (await res.json()) as {
          status: string;
          image_base64?: string;
        };
        if (body.status === "ready" && body.image_base64) {
          stopPolling();
          setImage(body.image_base64);
          setCapturedAt(new Date());
          setPhase("ready");
          return;
        }
        // "pending" keeps waiting; "none" can mean the upload is a beat away
        // (delivered after our GET, swept, raced) — the timeout below is the
        // arbiter, not one "none".
        if (Date.now() - startedAt > PEEK_WAIT_TIMEOUT_MS) {
          stopPolling();
          setPhase("failed");
          setNote("No answer — the student's app may be offline.");
        }
      } catch {
        stopPolling();
        setPhase("failed");
        setNote("Couldn't collect the screen. Try again.");
      }
    }, PEEK_WAIT_INTERVAL_MS);
  }

  function dismiss() {
    // Drop the frame from memory with the dialog; the server's copy is
    // already gone (delete-on-read).
    setImage(null);
    setCapturedAt(null);
    setPhase("idle");
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!enabled || phase === "waiting"}
        title={
          enabled
            ? "Takes one still. The student sees a notice."
            : "Only while the student is in the test."
        }
        onClick={() => void requestPeek()}
      >
        <ScanEye aria-hidden />
        {phase === "failed" ? "Try again" : "View screen"}
      </Button>
      {phase === "waiting" ? (
        <Badge variant="info" role="status">
          Requested…
        </Badge>
      ) : phase === "failed" ? (
        <Badge variant="neutral" role="status">
          No answer
        </Badge>
      ) : null}
      {note ? (
        <p
          className="max-w-48 text-right text-xs text-muted-foreground"
          role="status"
        >
          {note}
        </p>
      ) : null}
      <ViewScreenDialog
        open={phase === "ready" && image !== null}
        onOpenChange={(o) => {
          if (!o) dismiss();
        }}
        studentName={studentName}
        imageBase64={image}
        capturedAt={capturedAt}
      />
    </div>
  );
}
