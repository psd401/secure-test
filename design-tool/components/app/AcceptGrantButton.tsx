"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * The grantee accepts a co-teacher grant on the home list; until then they
 * are not a co-teacher on that test. A full reload on success, not the app
 * router: the list is rendered headlessly in tests where no router is mounted
 * (the same reason as DuplicateAssessmentButton).
 */
export function AcceptGrantButton({ assessmentId }: { assessmentId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/assessments/${assessmentId}/grants/accept`, { method: "POST" });
      const body = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
      if (!res.ok || !body?.ok) {
        throw new Error(body?.error ?? `HTTP ${res.status}`);
      }
      window.location.reload();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        size="sm"
        onClick={() => void accept()}
        disabled={busy}
        title="Accept co-teaching: your class periods, class lists and accommodation records then count on this test"
      >
        {busy ? "Accepting…" : "Accept"}
      </Button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </div>
  );
}
