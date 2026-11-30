"use client";

// Slice 82: sittings for one assessment — create (scope + duration), read the
// code off the screen, close early, and see who has joined or submitted.
// Every action is an existing or slice-82 endpoint; this panel holds no rules
// of its own.
//
// UX pass 1, slice 6 (SM-03/04/06..09/16..19): the teacher-facing words are
// "test session" / "session code" (identifiers unchanged); the load state is
// explicit so a failed fetch never renders as "no sections"; action failures
// and live-poll failures have separate channels; Close asks first; the code is
// the hero of each row with Copy and a projector view.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Monitor, PlayCircle, Presentation } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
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
import { ExtendTimeControl } from "@/components/app/ExtendTimeControl";
import { HandInAllControl } from "@/components/app/HandInAllControl";
import { PassBackAllControl } from "@/components/app/PassBackAllControl";
import { PassBackSectionControl } from "@/components/app/PassBackSectionControl";
import { LiveIndicator } from "@/components/app/LiveIndicator";
import { ProgressBar } from "@/components/app/ProgressBar";
import { SessionCode } from "@/components/app/SessionCode";
import { ShowCodeDialog } from "@/components/app/ShowCodeDialog";
import { ContinueInNewSessionControl } from "@/components/app/ContinueInNewSessionControl";
import {
  SessionStatusBadge,
  StudentStatusBadge,
  sessionState,
} from "@/components/app/StatusBadge";
import { ApiError, attemptDeleteErrorCopy, sessionErrorCopy } from "@/lib/ui/errorCopy";
import { closesAt, formatDate, formatWhen } from "@/lib/ui/format";
import { PRODUCT_NAME } from "@/lib/brand";
import {
  LIVE_INTERVAL_MS,
  ago,
  alertIsCurrent,
  MAX_SESSION_MINUTES,
  MIN_SESSION_MINUTES,
  canContinueInNewSession,
  canExtend,
  canHandInAll,
  passBackAllTargets,
  closeDialogCopy,
  countInProgress,
  deadlineNote,
  eventLabel,
  idleFor,
  practiceHasAttempt,
  practiceStatusLine,
  restOfDayMinutes,
  studentState,
  type AttendancePayload,
  type AttendanceRow,
} from "./attendanceView";

// A first-load fetch that never settles (an extension-intercepted request
// hangs forever — the SittingsPanel stall, ux-pass-2-proposal.md follow-up)
// must become the SM-04 error+retry state, not a permanent "Loading".
const FIRST_LOAD_TIMEOUT_MS = 15_000;

interface Section {
  ps_id: string;
  course_code: string | null;
  course_name: string | null;
  period_expression: string | null;
  student_count: number;
}

interface RosterStudent {
  ps_id: string;
  name: string;
  grade: string | null;
  sections: { ps_id: string; label: string }[];
}

interface Sitting {
  id: string;
  code: string;
  status: string;
  expires_at: string;
  created_at: string;
  section_ps_id: string | null;
  student_ps_ids: string[] | null;
  /** D-2 (docs/archive-and-delete-design.md): null = live. */
  archived_at: string | null;
  /** Practice sittings (docs/practice-sitting-design.md): optional because an
   * older cached row may lack it — the server always sets it now. */
  kind?: "class" | "practice";
}

interface Attendance {
  rows: AttendanceRow[];
  counts: { expected: number; joined: number; submitted: number; submitted_earlier: number };
  updated_at: string | null;
  total_items: number;
  /** Client-side: when this snapshot was fetched. */
  fetched_at: number;
}

type Scope = "all" | "section" | "students";

interface Props {
  assessmentId: string;
  /** Shown on the projector view (Show code). */
  assessmentName: string;
  /** Sittings can only be created on a published assessment (server-enforced). */
  isPublished: boolean;
  /** D-2 / D-3 (docs/archive-and-delete-design.md): hides the create form — nothing new can start on an archived assessment. */
  archived?: boolean;
  /** UX pass 1, slice 4 (A-10): opens the editor's Publish dialog from the draft notice. */
  onPublish?: () => void;
  /** The SAVED assessment has no time limit: Adjust time opens on "No time
   * limit" (2026-10-05, `untimedDeadlineWarning`). */
  assessmentUntimed?: boolean;
  /** Working-time clock (D3): "+N minutes" instead of a new deadline. */
  workingTime?: boolean;
}

function sectionLabel(s: Section): string {
  const name = s.course_name || s.course_code || `Section ${s.ps_id}`;
  return s.period_expression ? `${name} · ${s.period_expression}` : name;
}

function isOpen(s: Sitting): boolean {
  return s.status === "open" && new Date(s.expires_at).getTime() > Date.now();
}

const MIN_MINUTES = MIN_SESSION_MINUTES;
const MAX_MINUTES = MAX_SESSION_MINUTES;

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

// G-4 (docs/coteacher-gaps-2026-10-design.md): the route answers 409
// `sitting_already_open` when this teacher already has an open practice
// sitting here; the panel treats that as success and reloads. Reads a clone,
// so the caller can still read the body for any other error.
async function isAlreadyOpenPractice(res: Response): Promise<boolean> {
  if (res.status !== 409) return false;
  const body = (await res.clone().json().catch(() => null)) as { error?: string } | null;
  return body?.error === "sitting_already_open";
}

// D-6 (docs/practice-sitting-design.md): "Practice again" deletes the
// teacher's own attempt through the same route DeleteAttemptControl uses.
function describeDelete(e: unknown): string {
  const code = e instanceof ApiError ? e.code : "network";
  const copy = attemptDeleteErrorCopy(code);
  return copy.showCode ? `${copy.message} ${code}` : copy.message;
}

export function SittingsPanel({
  assessmentId,
  assessmentName,
  isPublished,
  archived = false,
  onPublish,
  assessmentUntimed = false,
  workingTime = false,
}: Props) {
  const [sections, setSections] = useState<Section[]>([]);
  const [roster, setRoster] = useState<RosterStudent[] | null>(null);
  const [sittings, setSittings] = useState<Sitting[]>([]);
  // D-2 / D-4 (docs/archive-and-delete-design.md): both lists are fetched
  // whenever either could have changed, so the toggle's count is known
  // without a round trip when the teacher clicks it — simpler than a
  // partition-in-place scheme over one combined fetch.
  const [archivedSittings, setArchivedSittings] = useState<Sitting[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [attendance, setAttendance] = useState<Record<string, Attendance>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  // Explicit load state (SM-04): a failed first fetch shows an error with
  // Retry — never the empty "no sections" copy.
  const [loadState, setLoadState] = useState<"loading" | "error" | "ready">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Form/action failures (SM-06): cleared only by the next action.
  const [actionError, setActionError] = useState<string | null>(null);
  // Live-poll failures: reported beside the stale table, not in the form.
  const [pollFailedAt, setPollFailedAt] = useState<Date | null>(null);
  const [showCode, setShowCode] = useState<Sitting | null>(null);
  const [pendingClose, setPendingClose] = useState<Sitting | null>(null);
  // D-6: "Practice again" is a single click, no confirm dialog (low stakes,
  // explicitly reversible via rejoin) — this just tracks which row's button
  // is mid-request so only that one shows a busy state.
  const [practiceAgainBusyId, setPracticeAgainBusyId] = useState<string | null>(null);
  const [practiceBusy, setPracticeBusy] = useState(false);

  const [now, setNow] = useState(() => Date.now());
  const [scope, setScope] = useState<Scope>("all");
  const [sectionPsId, setSectionPsId] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [minutes, setMinutes] = useState("55");

  const loadSittings = useCallback(async () => {
    const res = await fetch(`/api/test-sessions?assessment_id=${assessmentId}`, {
      signal: AbortSignal.timeout(FIRST_LOAD_TIMEOUT_MS),
    });
    if (!res.ok) throw await readError(res);
    const body = (await res.json()) as { test_sessions: Sitting[] };
    setSittings(body.test_sessions);
  }, [assessmentId]);

  // D-2 / D-4: the archived list, fetched alongside the live one so the
  // toggle's "(n)" is known before it is ever clicked.
  const loadArchivedSittings = useCallback(async () => {
    const res = await fetch(`/api/test-sessions?assessment_id=${assessmentId}&archived=1`, {
      signal: AbortSignal.timeout(FIRST_LOAD_TIMEOUT_MS),
    });
    if (!res.ok) throw await readError(res);
    const body = (await res.json()) as { test_sessions: Sitting[] };
    setArchivedSittings(body.test_sessions);
  }, [assessmentId]);

  // The fetch itself. The first load starts in "loading" already; a retry
  // resets through `loadAll` below, from the button's click.
  const fetchAll = useCallback(async () => {
    // Breadcrumb for the stall investigation: a stuck "Loading" with this
    // line present in the console means the fetch hung; absent means the
    // effect never ran (hydration casualty).
    console.info("sittings: loadAll start");
    try {
      const secRes = await fetch(`/api/roster/sections`, {
        signal: AbortSignal.timeout(FIRST_LOAD_TIMEOUT_MS),
      });
      if (!secRes.ok) throw await readError(secRes);
      const secBody = (await secRes.json()) as { sections: Section[] };
      setSections(secBody.sections);
      setSectionPsId((prev) => prev || (secBody.sections[0]?.ps_id ?? ""));
      await Promise.all([loadSittings(), loadArchivedSittings()]);
      setLoadState("ready");
    } catch (err) {
      setLoadError(describe(err));
      setLoadState("error");
    }
  }, [loadSittings, loadArchivedSittings]);

  const loadAll = useCallback(async () => {
    setLoadState("loading");
    setLoadError(null);
    await fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    // fetchAll sets state only after its first await (the rule cannot tell).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchAll();
  }, [fetchAll]);

  // The roster is only fetched when the teacher asks to pick students.
  useEffect(() => {
    if (scope !== "students" || roster !== null) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/roster/students`, {
          signal: AbortSignal.timeout(FIRST_LOAD_TIMEOUT_MS),
        });
        if (!res.ok) throw await readError(res);
        const body = (await res.json()) as { students: RosterStudent[] };
        if (!cancelled) setRoster(body.students);
      } catch (err) {
        if (!cancelled) setActionError(describe(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [scope, roster]);

  // Slice 86: while an open sitting's attendance is on screen, re-fetch every
  // LIVE_INTERVAL_MS — paused while the tab is hidden, stopped once the
  // sitting is closed or expired. Same endpoint as the Refresh button; this
  // is polling by design (docs/phase-7-slices.md, monitor v2 transport).
  const liveId = useMemo(() => {
    if (!expanded) return null;
    const s = sittings.find((x) => x.id === expanded);
    return s && isOpen(s) ? s.id : null;
  }, [expanded, sittings]);

  useEffect(() => {
    if (!liveId) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const tick = () => {
      if (document.visibilityState === "hidden") return;
      setNow(Date.now());
      void loadAttendance(liveId);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveId]);

  // Practice sittings (docs/practice-sitting-design.md, D-5): there is no
  // Attendance expander to trigger the fetch, so the panel fetches attendance
  // itself for every open practice sitting it is showing — once when the
  // sitting first appears (a fresh "Practice on my Mac", a "Practice again",
  // or the panel's own Refresh), not on the 5 s live poll (practice status
  // only changes from the teacher's own actions in this tab, or slowly from
  // another device — the manual Refresh button already covers that).
  const fetchedPracticeIds = useRef<Set<string>>(new Set());
  const startInFlight = useRef(false);
  useEffect(() => {
    for (const s of [...sittings, ...archivedSittings]) {
      if (s.kind !== "practice" || !isOpen(s)) continue;
      if (fetchedPracticeIds.current.has(s.id)) continue;
      fetchedPracticeIds.current.add(s.id);
      void loadAttendance(s.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sittings, archivedSittings]);

  const displayedSittings = showArchived ? archivedSittings : sittings;

  // D-6: only one practice sitting is offered at a time per assessment — an
  // open, unarchived one already exists, so "Practice on my Mac" is hidden
  // (its row's own actions take over) rather than letting the teacher clutter
  // the list with several. Simpler than a warning dialog.
  const hasOpenPractice = sittings.some((s) => s.kind === "practice" && isOpen(s));

  const sectionById = useMemo(() => {
    const m = new Map<string, Section>();
    for (const s of sections) m.set(s.ps_id, s);
    return m;
  }, [sections]);

  function scopeLabel(s: Sitting): string {
    if (s.student_ps_ids) return `${s.student_ps_ids.length} picked student${s.student_ps_ids.length === 1 ? "" : "s"}`;
    if (s.section_ps_id) {
      const sec = sectionById.get(s.section_ps_id);
      return sec ? sectionLabel(sec) : `Section ${s.section_ps_id}`;
    }
    return "All my sections";
  }

  const minutesNumber = Number(minutes);
  const minutesValid =
    Number.isInteger(minutesNumber) && minutesNumber >= MIN_MINUTES && minutesNumber <= MAX_MINUTES;
  const canStart = isPublished && sections.length > 0 && minutesValid && !busy;
  const closesPreview = minutesValid ? closesAt(new Date(now + minutesNumber * 60_000), new Date(now)) : null;

  async function createSitting() {
    // U-13: `busy` disables the button only after the next render, so two
    // clicks in one frame both reached here and opened two sittings. A ref is
    // read synchronously.
    if (startInFlight.current) return;
    startInFlight.current = true;
    setBusy(true);
    setActionError(null);
    try {
      if (!minutesValid) throw new ApiError("invalid_body", 400);
      const body: Record<string, unknown> = { assessment_id: assessmentId, duration_minutes: minutesNumber };
      if (scope === "section") {
        if (!sectionPsId) throw new ApiError("section_not_taught", 400);
        body.section_ps_id = sectionPsId;
      } else if (scope === "students") {
        if (picked.size === 0) throw new ApiError("students_not_taught", 400);
        body.student_ps_ids = [...picked];
      }
      const res = await fetch(`/api/test-sessions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 409) {
        // U-13: an identical sitting is already open — name its code.
        const payload = (await res.json().catch(() => ({}))) as { error?: unknown; code?: unknown };
        if (payload.error === "sitting_already_open" && typeof payload.code === "string") {
          setActionError(
            `A session for this class is already open — code ${payload.code}. Use that one, or close it first.`,
          );
          await loadSittings();
          return;
        }
        throw new ApiError(typeof payload.error === "string" ? payload.error : "http_409", 409);
      }
      if (!res.ok) throw await readError(res);
      setNow(Date.now());
      await loadSittings();
    } catch (err) {
      setActionError(describe(err));
    } finally {
      startInFlight.current = false;
      setBusy(false);
    }
  }

  // D-1/D-2 (docs/practice-sitting-design.md): "Practice on my Mac" — the
  // server defaults a sitting's length to 120 min, but this button sends
  // "rest of the day", same as the class "Rest of day" preset, so a teacher
  // practising mid-morning does not watch it expire over lunch.
  async function createPracticeSitting() {
    setPracticeBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/test-sessions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          assessment_id: assessmentId,
          kind: "practice",
          duration_minutes: restOfDayMinutes(new Date(Date.now())),
        }),
      });
      // G-4: another tab or a double press already opened one — show it.
      if (!res.ok && !(await isAlreadyOpenPractice(res))) throw await readError(res);
      setNow(Date.now());
      await loadSittings();
    } catch (err) {
      setActionError(describe(err));
    } finally {
      setPracticeBusy(false);
    }
  }

  // D-6: delete the teacher's own practice attempt (the existing DELETE
  // route, `session_open` already relaxed for a practice attempt server-side)
  // — the row returns to "Not started yet" and the next join starts fresh.
  async function practiceAgain(s: Sitting, attemptId: string) {
    setPracticeAgainBusyId(s.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/attempts/${attemptId}`, { method: "DELETE" });
      if (!res.ok) throw await readError(res);
      await loadAttendance(s.id);
    } catch (err) {
      setActionError(describeDelete(err));
    } finally {
      setPracticeAgainBusyId(null);
    }
  }

  async function confirmClose() {
    const target = pendingClose;
    if (!target) return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/test-sessions/${target.id}/close`, { method: "POST" });
      if (!res.ok) throw await readError(res);
      setNow(Date.now());
      await loadSittings();
    } catch (err) {
      setActionError(describe(err));
    } finally {
      setBusy(false);
      setPendingClose(null);
    }
  }

  // D-2 (docs/archive-and-delete-design.md): archive/unarchive one sitting.
  // Reversible, so no confirm dialog, unlike Close. 409 session_open reuses
  // the panel's existing actionError channel — the same rule Close applies.
  async function toggleArchiveSitting(s: Sitting) {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/test-sessions/${s.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ archived: s.archived_at === null }),
      });
      if (!res.ok) {
        const err = await readError(res);
        if (err.code === "session_open") {
          setActionError("Close the session first.");
          return;
        }
        throw err;
      }
      setNow(Date.now());
      await Promise.all([loadSittings(), loadArchivedSittings()]);
    } catch (err) {
      setActionError(describe(err));
    } finally {
      setBusy(false);
    }
  }

  async function loadAttendance(id: string) {
    try {
      const res = await fetch(`/api/test-sessions/${id}/attendance`);
      if (!res.ok) throw await readError(res);
      const body = (await res.json()) as AttendancePayload;
      setAttendance((prev) => ({ ...prev, [id]: { ...body, fetched_at: Date.now() } }));
      setNow(Date.now());
      setPollFailedAt(null);
    } catch {
      // Keep the last snapshot on screen; LiveIndicator says it is stale.
      setPollFailedAt(new Date());
    }
  }

  async function toggleAttendance(id: string) {
    if (expanded === id) {
      setExpanded(null);
      return;
    }
    setExpanded(id);
    await loadAttendance(id);
  }

  function togglePicked(psId: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(psId)) next.delete(psId);
      else next.add(psId);
      return next;
    });
  }

  if (loadState === "loading") {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading test sessions">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  }

  if (loadState === "error") {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t load your test sessions.</AlertTitle>
        <AlertDescription>
          <p>{loadError}</p>
          <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => loadAll()}>
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="space-y-4">
          <h3 className="text-lg font-semibold">Start a test session</h3>

          {/* D-2 / D-3 (docs/archive-and-delete-design.md): nothing new can
              start on an archived assessment (server-enforced, 409
              `archived`) — the form doesn't even get the chance to try. */}
          {archived ? (
            <p className="text-sm text-muted-foreground">
              This assessment is archived. Unarchive it on the Settings tab to start a session.
            </p>
          ) : !isPublished ? (
            <Alert variant="warning">
              <AlertTitle>Publish the assessment to start a test session.</AlertTitle>
              <AlertDescription>
                <p>
                  A draft can still change while a student is in it, so sessions
                  are only offered once it is locked.
                </p>
                {onPublish ? (
                  <Button type="button" size="sm" className="mt-2" onClick={onPublish}>
                    Publish
                  </Button>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}

          {!archived && sections.length === 0 ? (
            <Alert variant="warning">
              <AlertTitle>Your class list hasn&apos;t arrived from PowerSchool yet.</AlertTitle>
              <AlertDescription>
                It updates each morning around 6 AM. A session needs at least one
                section so students can be admitted. If it is still empty
                tomorrow, let Research &amp; Assessment know.
              </AlertDescription>
            </Alert>
          ) : null}

          {archived ? null : (
          <>
          <fieldset className="space-y-2" disabled={!isPublished || sections.length === 0}>
            <legend className="text-sm font-medium">Who is it for?</legend>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" name="scope" checked={scope === "all"} onChange={() => setScope("all")} />
                All my sections
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="scope" checked={scope === "section"} onChange={() => setScope("section")} />
                One section
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="scope" checked={scope === "students"} onChange={() => setScope("students")} />
                Picked students
              </label>
            </div>
            {scope === "section" ? (
              <NativeSelect
                value={sectionPsId}
                onChange={(e) => setSectionPsId(e.target.value)}
                aria-label="Section"
              >
                {sections.map((s) => (
                  <NativeSelectOption key={s.ps_id} value={s.ps_id}>
                    {sectionLabel(s)} ({s.student_count})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : null}
            {scope === "students" ? (
              roster === null ? (
                <Skeleton className="h-24 w-full" />
              ) : roster.length === 0 ? (
                <p className="text-sm text-muted-foreground">No students in your sections.</p>
              ) : (
                <div className="max-h-64 overflow-y-auto rounded-md border bg-background p-2 text-sm">
                  {roster.map((st) => (
                    <label key={st.ps_id} className="flex items-center gap-2 py-0.5">
                      <input
                        type="checkbox"
                        checked={picked.has(st.ps_id)}
                        onChange={() => togglePicked(st.ps_id)}
                      />
                      <span>{st.name}</span>
                      <span className="text-muted-foreground">
                        {st.sections.map((s) => s.label).join(", ")}
                      </span>
                    </label>
                  ))}
                  <p className="pt-1 text-muted-foreground">{picked.size} picked</p>
                </div>
              )
            ) : null}
          </fieldset>

          <fieldset className="space-y-2" disabled={!isPublished || sections.length === 0}>
            <legend className="text-sm font-medium">How long?</legend>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { label: "This period · 55 min", value: 55 },
                { label: "90 min", value: 90 },
                { label: "Rest of day", value: restOfDayMinutes(new Date(now)) },
              ].map((preset) => (
                <Button
                  key={preset.label}
                  type="button"
                  size="sm"
                  variant={minutesNumber === preset.value ? "secondary" : "outline"}
                  aria-pressed={minutesNumber === preset.value}
                  onClick={() => {
                    setNow(Date.now());
                    setMinutes(String(preset.value));
                  }}
                >
                  {preset.label}
                </Button>
              ))}
              <span className="flex items-center gap-2 text-sm">
                <Label htmlFor="session-minutes" className="sr-only">
                  Minutes
                </Label>
                <Input
                  id="session-minutes"
                  type="number"
                  inputMode="numeric"
                  min={MIN_MINUTES}
                  max={MAX_MINUTES}
                  step={1}
                  className="w-24"
                  value={minutes}
                  aria-invalid={minutesValid ? undefined : true}
                  onChange={(e) => {
                    setNow(Date.now());
                    setMinutes(e.target.value);
                  }}
                />
                minutes
              </span>
            </div>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {minutesValid
                ? `Opens now · ${closesPreview}`
                : `Enter a whole number of minutes from ${MIN_MINUTES} to ${MAX_MINUTES}.`}
            </p>
          </fieldset>

          {actionError ? (
            <Alert variant="destructive">
              <AlertTitle>{actionError}</AlertTitle>
            </Alert>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!canStart} onClick={createSitting}>
              <PlayCircle aria-hidden />
              {busy ? "Starting…" : "Start session"}
            </Button>
            {/* D-1/D-2/D-6 (docs/practice-sitting-design.md): no roster scope
                needed, so this isn't gated on sections.length like Start
                session is — only on the assessment being publishable at all.
                Hidden while an open practice sitting already exists; its row
                below carries the actions instead. */}
            {!hasOpenPractice ? (
              <Button
                type="button"
                variant="outline"
                disabled={!isPublished || practiceBusy}
                onClick={() => void createPracticeSitting()}
              >
                {practiceBusy ? "Starting…" : "Practice on my Mac"}
              </Button>
            ) : null}
          </div>
          </>
          )}
        </CardContent>
      </Card>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">Test sessions ({displayedSittings.length})</h3>
          <span className="flex gap-2">
            {/* U-25 slice 1, 4.1: pass back a whole class section, across
                every session its students sat in. */}
            <PassBackSectionControl
              assessmentId={assessmentId}
              workingTime={workingTime}
              onPassedBack={() => {
                setNow(Date.now());
                for (const id of Object.keys(attendance)) void loadAttendance(id);
              }}
            />
            {/* D-2 / D-4: the same toggle shape as the Assessments home —
                the count is known from the load-time fetch, not a guess. */}
            {archivedSittings.length > 0 || showArchived ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowArchived((prev) => !prev)}
              >
                {showArchived ? "Hide archived" : `Show archived (${archivedSittings.length})`}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() =>
                Promise.all([loadSittings(), loadArchivedSittings()]).catch((e) =>
                  setActionError(describe(e)),
                )
              }
            >
              Refresh
            </Button>
          </span>
        </div>

        {displayedSittings.length === 0 ? (
          <EmptyState
            icon={<PlayCircle />}
            title={showArchived ? "No archived test sessions." : "No test sessions yet"}
            description={
              showArchived
                ? undefined
                : isPublished
                  ? `Start one above. Students open ${PRODUCT_NAME} and enter the code you read out.`
                  : "Publish the assessment, then start a session — students join with a code you read out."
            }
          />
        ) : (
          <ul className="space-y-3">
            {displayedSittings.map((s) => {
              const state = sessionState(s, now);
              const open = state === "open";
              const archived = s.archived_at !== null;
              const att = attendance[s.id];
              // D-5 (docs/practice-sitting-design.md): the practice sitting's
              // one expected row, once its attendance has loaded.
              const isPractice = s.kind === "practice";
              const practiceRow = isPractice ? att?.rows[0] : undefined;
              return (
                <li key={s.id}>
                  <Card>
                    <CardContent className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
                          <SessionCode code={s.code} size="row" />
                          <SessionStatusBadge state={state} />
                          <span className="text-sm">{isPractice ? "Practice" : scopeLabel(s)}</span>
                          {/* D-5: the status line IS the attendance for a
                              practice row — there's no expander to show it
                              otherwise. */}
                          <span className="text-sm text-muted-foreground">
                            {isPractice
                              ? practiceStatusLine(practiceRow, new Date(now))
                              : open
                                ? closesAt(s.expires_at, new Date(now))
                                : `Started ${formatWhen(s.created_at, new Date(now))}`}
                          </span>
                          {/* D-2 / D-4: a timestamp, not a status change —
                              unarchiving restores the row exactly. */}
                          {s.archived_at ? (
                            <span className="text-sm text-muted-foreground">
                              Archived {formatDate(s.archived_at)}
                            </span>
                          ) : null}
                        </div>
                        {/* min-w-0, not shrink-0 (2026-09-24): at half a
                            laptop screen the six buttons must wrap inside the
                            card, not run past its edge where nothing scrolls. */}
                        <span className="flex min-w-0 flex-wrap gap-2">
                          {/* D-4: an archived sitting drops Show code / Monitor
                              / Close — nothing new can join it and there is
                              nothing left to close. Attendance stays. */}
                          {!archived && open ? (
                            <Button type="button" variant="outline" size="sm" onClick={() => setShowCode(s)}>
                              <Presentation aria-hidden />
                              Show code
                            </Button>
                          ) : null}
                          {/* Row ES (D-2): every ended or closed class
                              sitting — the way back for students who didn't
                              finish and students who were absent. */}
                          {!archived && canContinueInNewSession(s, now) ? (
                            <ContinueInNewSessionControl
                              assessmentId={assessmentId}
                              sitting={s}
                            />
                          ) : null}
                          {!archived && open ? (
                            <Button asChild size="sm">
                              <Link href={`/dashboard/${assessmentId}/monitor/${s.id}`}>
                                <Monitor aria-hidden />
                                Monitor
                              </Link>
                            </Button>
                          ) : null}
                          {/* D-5: no Attendance expander on a practice row —
                              the status line above is the whole of it. */}
                          {!isPractice ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-expanded={expanded === s.id}
                              onClick={() => toggleAttendance(s.id)}
                            >
                              {expanded === s.id ? "Hide attendance" : "Attendance"}
                            </Button>
                          ) : null}
                          {/* D-5/D-6: "See my answers" and "Practice again"
                              both need an attempt to act on — before the
                              teacher joins from the client there is nothing
                              to read back or delete, so both are simply
                              hidden rather than shown disabled. */}
                          {isPractice && practiceHasAttempt(practiceRow) ? (
                            <>
                              <Button asChild variant="outline" size="sm">
                                <Link
                                  href={`/dashboard/${assessmentId}/results/${practiceRow!.attempt_id}`}
                                >
                                  See my answers
                                </Link>
                              </Button>
                              {/* D-6: a single click, no confirm dialog — low
                                  stakes, explicitly reversible via rejoin. */}
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={practiceAgainBusyId === s.id}
                                onClick={() => void practiceAgain(s, practiceRow!.attempt_id!)}
                              >
                                {practiceAgainBusyId === s.id ? "Resetting…" : "Practice again"}
                              </Button>
                            </>
                          ) : null}
                          {!archived && open ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              onClick={() => setPendingClose(s)}
                            >
                              Close session
                            </Button>
                          ) : null}
                          {/* "Hand in everyone now" (James, 2026-09-16): the
                              same action the Monitor header carries, on the
                              row. The count is known only for a sitting whose
                              Attendance is expanded — with none in hand the
                              dialog falls back to generic copy and the button
                              rests on the sitting alone (canHandInAll). */}
                          {/* D-5: no Hand in everyone on a practice row —
                              one attempt, the teacher's own. */}
                          {!archived && !isPractice ? (
                            <HandInAllControl
                              sessionId={s.id}
                              inProgress={countInProgress(att?.rows ?? [])}
                              onHandedIn={() => {
                                setNow(Date.now());
                                void loadAttendance(s.id);
                              }}
                              variant="ghost"
                              disabledReason={
                                canHandInAll(!open, att?.rows ?? [])
                                  ? undefined
                                  : "End the test session first, then hand in."
                              }
                            />
                          ) : null}
                          {/* U-25 slice 1 (D-1 by sitting): the Monitor's
                              "Pass back everyone", on the row. Who handed in
                              is known only once Attendance is expanded. */}
                          {!archived && !isPractice ? (
                            <PassBackAllControl
                              assessmentId={assessmentId}
                              {...passBackAllTargets(att?.rows ?? [])}
                              workingTime={workingTime}
                              scope="this test session"
                              onPassedBack={() => {
                                setNow(Date.now());
                                void loadAttendance(s.id);
                              }}
                              variant="ghost"
                              disabledReason={
                                att ? undefined : "Open Attendance to see who handed in."
                              }
                            />
                          ) : null}
                          {/* Extend time, whole sitting — additive, so never
                              gated on open/closed, only on Attendance having
                              shown someone in progress (collapsed = unknown,
                              so it stays enabled and the route is the final
                              word, same posture canHandInAll takes). */}
                          {/* D-5: no Extend time on a practice row either. */}
                          {!archived && !isPractice ? (
                            <ExtendTimeControl
                              target={{ kind: "sitting", sessionId: s.id }}
                              assessmentUntimed={assessmentUntimed}
                              workingTime={workingTime}
                              sittingEnded={!open}
                              onExtended={() => {
                                setNow(Date.now());
                                void loadAttendance(s.id);
                              }}
                              variant="ghost"
                              currentDeadlines={att?.rows
                                .filter((r) => canExtend(r.status))
                                .map((r) => r.deadline_at)}
                              disabledReason={
                                att && !att.rows.some((r) => canExtend(r.status))
                                  ? "No one is in progress on this session."
                                  : undefined
                              }
                            />
                          ) : null}
                          {/* D-2: Archive on a closed/expired live row, in the
                              same slot Close session occupies while open;
                              Unarchive on an archived one. Reversible, so no
                              confirm dialog. */}
                          {!archived && !open ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              onClick={() => void toggleArchiveSitting(s)}
                            >
                              Archive
                            </Button>
                          ) : null}
                          {archived ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              onClick={() => void toggleArchiveSitting(s)}
                            >
                              Unarchive
                            </Button>
                          ) : null}
                        </span>
                      </div>

                      {expanded === s.id ? (
                        att ? (
                          <div className="space-y-2 text-sm">
                            <div className="flex flex-wrap items-center gap-4">
                              <span>
                                {att.counts.joined} of {att.counts.expected} joined · {att.counts.submitted} handed in
                                {att.counts.submitted_earlier > 0
                                  ? ` · ${att.counts.submitted_earlier} already handed in`
                                  : null}
                              </span>
                              <Button type="button" variant="outline" size="xs" onClick={() => loadAttendance(s.id)}>
                                Refresh
                              </Button>
                              <LiveIndicator
                                intervalMs={LIVE_INTERVAL_MS}
                                updatedAgo={ago(new Date(att.fetched_at).toISOString(), now)}
                                failedAt={liveId === s.id ? pollFailedAt : null}
                                onRetry={() => loadAttendance(s.id)}
                                live={liveId === s.id}
                              />
                            </div>
                            {att.rows.length === 0 ? (
                              <p className="text-muted-foreground">
                                Nobody is in this session&rsquo;s scope right now.
                              </p>
                            ) : (
                              // Narrow windows (2026-09-24): one scroller (the
                              // table's own), and Section / Last activity /
                              // Started drop below lg so the columns that
                              // answer "who is done" stay on screen.
                              <div className="rounded-md border">
                                <Table>
                                  <TableHeader>
                                    <TableRow>
                                      <TableHead>Student</TableHead>
                                      <TableHead className="hidden lg:table-cell">Section</TableHead>
                                      <TableHead>Status</TableHead>
                                      <TableHead>Progress</TableHead>
                                      <TableHead className="hidden lg:table-cell">Last activity</TableHead>
                                      <TableHead className="hidden lg:table-cell">Started</TableHead>
                                      <TableHead>Handed in</TableHead>
                                    </TableRow>
                                  </TableHeader>
                                  <TableBody>
                                    {att.rows.map((r) => {
                                      const st = studentState(r, now);
                                      const idle = idleFor(r, now);
                                      return (
                                        <TableRow key={r.ps_id}>
                                          <TableCell className="whitespace-normal">
                                            {r.name}
                                            {r.in_scope ? null : (
                                              <span className="ml-2 text-xs text-muted-foreground">(not in scope)</span>
                                            )}
                                          </TableCell>
                                          <TableCell className="hidden lg:table-cell">{r.section_label ?? "—"}</TableCell>
                                          <TableCell>
                                            {/* Wrapping flex: a long chip drops to the next
                                                line rather than widening the column
                                                (hand-run finding 2026-08-27). */}
                                            <span className="flex flex-wrap items-center gap-1">
                                              {/* H-1 (2026-09-17): handed in through an
                                                  EARLIER sitting — say so, rather than
                                                  a bare "Handed in" on a row with no
                                                  attempt in this sitting. */}
                                              <StudentStatusBadge
                                                state={st}
                                                detail={
                                                  r.status === "submitted_earlier"
                                                    ? "(earlier session)"
                                                    : st === "idle" && idle !== null
                                                      ? `${Math.round(idle / 60_000)} min`
                                                      : undefined
                                                }
                                              />
                                              {r.alert && st === "needs_attention" ? (
                                                <span className="text-xs text-danger-foreground">
                                                  {eventLabel(r.alert.kind)} · {ago(r.alert.at, now)}
                                                </span>
                                              ) : r.alert && !alertIsCurrent(r) ? (
                                                <span className="text-xs text-muted-foreground">
                                                  Earlier: {eventLabel(r.alert.kind)} · {ago(r.alert.at, now)}
                                                </span>
                                              ) : null}
                                              {/* 2026-10-05: the time-limit line the Monitor
                                                  shows, so a run-out deadline is visible
                                                  here too (in-progress rows only). */}
                                              {r.status === "in_progress" &&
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
                                            </span>
                                          </TableCell>
                                          <TableCell>
                                            {r.status === "not_joined" ? (
                                              "—"
                                            ) : (
                                              <ProgressBar
                                                value={r.answered}
                                                max={r.total_items}
                                                done={r.status === "submitted" || r.status === "submitted_earlier"}
                                              />
                                            )}
                                          </TableCell>
                                          {/* H-1: no activity in THIS sitting. */}
                                          <TableCell className="hidden lg:table-cell">
                                            {r.status === "not_joined" || r.status === "submitted_earlier"
                                              ? "—"
                                              : ago(r.last_activity_at, now)}
                                          </TableCell>
                                          <TableCell className="hidden lg:table-cell lg:whitespace-normal">
                                            {r.started_at ? formatWhen(r.started_at, new Date(now)) : "—"}
                                          </TableCell>
                                          <TableCell className="whitespace-normal">
                                            {r.submitted_at ? formatWhen(r.submitted_at, new Date(now)) : "—"}
                                          </TableCell>
                                        </TableRow>
                                      );
                                    })}
                                  </TableBody>
                                </Table>
                              </div>
                            )}
                          </div>
                        ) : (
                          <Skeleton className="h-16 w-full" />
                        )
                      ) : null}
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ShowCodeDialog
        open={showCode !== null}
        onOpenChange={(open) => {
          if (!open) setShowCode(null);
        }}
        code={showCode?.code ?? ""}
        assessmentName={assessmentName}
      />

      <AlertDialog
        open={pendingClose !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setPendingClose(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close session {pendingClose?.code}?</AlertDialogTitle>
            {/* D-6 (docs/close-session-ends-attempts-design.md): the count is
                available only for a sitting whose attendance this panel has
                already fetched (the Attendance toggle) — the list itself does
                not carry per-attempt statuses. With no rows in hand the copy
                falls back to the wording this dialog has always had; the
                Monitor, which always has rows, always names the count. */}
            <AlertDialogDescription>
              {closeDialogCopy(
                pendingClose
                  ? countInProgress(attendance[pendingClose.id]?.rows ?? [])
                  : 0,
              )}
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
    </div>
  );
}
