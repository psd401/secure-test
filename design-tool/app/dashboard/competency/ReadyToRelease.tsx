"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RESULT_LABEL } from "@/lib/competency/labels";
import type { HubReadyCase } from "@/lib/competency/hub";

/** What a refusal from the release PATCH means here. */
export function releaseErrorCopy(code: string): string {
  switch (code) {
    case "not_releasable":
      return "This case has no result to release any more. Reload the page.";
    case "assignment_withdrawn":
    case "assignment_changed":
      return "Someone else changed this assignment. Reload the page.";
    default:
      return "The release did not go through. Try again.";
  }
}

/**
 * Every scored case across the district tasks, released one at a time after
 * review (D-10) — the same PATCH and the same confirmation as the
 * Assignments page's Release button.
 */
export function ReadyToRelease({ cases }: { cases: HubReadyCase[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);

  async function release(c: HubReadyCase) {
    const label = RESULT_LABEL[c.result] ?? c.result;
    if (!window.confirm(`Release ${c.student_name}'s result (${label})? Their school's counselors will see it.`)) return;
    setBusy(c.assignment_id);
    setError(null);
    try {
      const res = await fetch(`/api/assessments/${c.assessment_id}/competency/assignments/${c.assignment_id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "release" }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError({ id: c.assignment_id, message: releaseErrorCopy(body.error ?? "") });
        return;
      }
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  if (cases.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing is waiting for release.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Student</th>
            <th className="px-3 py-2 font-medium">Task</th>
            <th className="px-3 py-2 font-medium">Option</th>
            <th className="px-3 py-2 font-medium">Result</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y">
          {cases.map((c) => (
            <tr key={c.assignment_id}>
              <td className="px-3 py-2">
                {c.student_name}
                {c.grade ? <span className="text-muted-foreground"> · {c.grade}</span> : null}
              </td>
              <td className="px-3 py-2">{c.assessment_name}</td>
              <td className="px-3 py-2">{c.option_label}</td>
              <td className="px-3 py-2">
                {RESULT_LABEL[c.result] ?? c.result}
                {c.rerelease ? (
                  <span className="block text-xs text-muted-foreground">Rescored since the last release</span>
                ) : null}
                {error?.id === c.assignment_id ? (
                  <span role="alert" className="block text-xs text-destructive">
                    {error.message}
                  </span>
                ) : null}
              </td>
              <td className="px-3 py-2">
                <div className="flex flex-wrap justify-end gap-2">
                  {c.attempt_id ? (
                    <Button asChild variant="ghost" size="sm">
                      <Link href={`/dashboard/${c.assessment_id}/results/${c.attempt_id}`}>Review</Link>
                    </Button>
                  ) : null}
                  <Button size="sm" disabled={busy !== null} onClick={() => void release(c)}>
                    {busy === c.assignment_id ? "Releasing…" : "Release"}
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
