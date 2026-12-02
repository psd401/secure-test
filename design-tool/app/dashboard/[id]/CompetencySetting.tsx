"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** What each refusal from /api/assessments/:id/competency means to Assessment staff. */
export function competencyErrorCopy(body: { error?: string; questions?: number[]; live_assignments?: number }): string {
  switch (body.error) {
    case "items_have_points":
      return `Clear Points on question${(body.questions ?? []).length === 1 ? "" : "s"} ${(body.questions ?? []).join(", ")} first: a competency assessment scores on rubric points.`;
    case "has_live_assignments": {
      const n = body.live_assignments ?? 0;
      return `${n} student${n === 1 ? " is" : "s are"} still assigned. Withdraw every assignment on the Assignments page first.`;
    }
    case "invalid_body":
      return "Enter a number from 0 to 100.";
    default:
      return "That did not save. Try again.";
  }
}

/**
 * Assessment staff's switch (CBA hub, James 2026-12-02, 2.1): make a test
 * they own a district competency assessment with its pass rule, change the
 * rule, or turn it back into their own test once no student is assigned.
 * Replaces the bare PUT used until now. Not gated by the publish lock: the
 * scope and pass rule are not content the lock protects, and the first CBAs
 * were converted after publishing.
 */
export function CompetencySetting({
  assessmentId,
  isCompetency,
  initialPassMin,
  onChanged,
}: {
  assessmentId: string;
  isCompetency: boolean;
  initialPassMin: number | null;
  onChanged: () => void;
}) {
  const [passMin, setPassMin] = useState(String(initialPassMin ?? 3));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(method: "PUT" | "DELETE") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/assessments/${assessmentId}/competency`, {
        method,
        headers: method === "PUT" ? { "content-type": "application/json" } : undefined,
        body: method === "PUT" ? JSON.stringify({ pass_min_points_per_criterion: Number(passMin) }) : undefined,
      });
      if (!res.ok) {
        setError(competencyErrorCopy((await res.json().catch(() => ({}))) as Parameters<typeof competencyErrorCopy>[0]));
        return;
      }
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  const validPassMin = passMin.trim() !== "" && Number.isFinite(Number(passMin)) && Number(passMin) >= 0 && Number(passMin) <= 100;
  const unchanged = isCompetency && Number(passMin) === initialPassMin;

  return (
    <div className="border-t border-border pt-4">
      <h3 className="text-sm font-medium">Competency assessment</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        {isCompetency
          ? "A district competency assessment: counselors assign each student one option and a proctor, and you release each result."
          : "Make this a district competency assessment. Each question set becomes an option a counselor can assign."}
      </p>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="competency-pass-min">Pass needs at least this many points in every rubric row</Label>
          <Input
            id="competency-pass-min"
            type="number"
            min={0}
            max={100}
            className="mt-1 w-24"
            value={passMin}
            onChange={(e) => setPassMin(e.target.value)}
          />
        </div>
        <Button type="button" variant="outline" disabled={busy || !validPassMin || unchanged} onClick={() => void send("PUT")}>
          {isCompetency ? "Save pass rule" : "Make competency assessment"}
        </Button>
        {isCompetency ? (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (window.confirm("Turn this back into your own test? Counselors will no longer see it.")) void send("DELETE");
            }}
          >
            Turn off
          </Button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
