import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { readStaffSessionFromCookies } from "@/lib/auth/session";
import { isCompetencyAdmin } from "@/lib/auth/admin";
import { loadCompetencyHub } from "@/lib/competency/hub";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ReadyToRelease } from "./ReadyToRelease";

export const dynamic = "force-dynamic";

export const metadata = { title: "Competency assessments" };

// Assessment staff's hub (CBA hub, James 2026-12-02): the tasks with their
// case counts, every case waiting for Release across them (one at a time,
// D-10), and the way to Counselors. 404 for anyone not on
// COMPETENCY_ADMIN_EMAILS, as the other Assessment-only pages are.
export default async function CompetencyHubPage() {
  const session = await readStaffSessionFromCookies();
  if (!session) {
    redirect("/login?next=/dashboard/competency");
  }
  if (!isCompetencyAdmin(session)) notFound();
  const hub = await loadCompetencyHub(getDb(), session);
  return (
    <main className="mx-auto max-w-4xl space-y-8 px-6 py-12">
      <PageHeader
        crumbs={[{ label: "Assessments", href: "/dashboard" }]}
        title="Competency assessments"
        description="Your district tasks, the results waiting for release, and the counselors who assign students."
        actions={
          <Button asChild variant="outline">
            <Link href="/dashboard/competency-counselors">Counselors</Link>
          </Button>
        }
      />

      <section aria-labelledby="ready" className="space-y-3">
        <h2 id="ready" className="text-lg font-semibold">
          Ready to release{hub.ready.length > 0 ? ` (${hub.ready.length})` : ""}
        </h2>
        <ReadyToRelease cases={hub.ready} />
      </section>

      <section aria-labelledby="tasks" className="space-y-3">
        <h2 id="tasks" className="text-lg font-semibold">
          Tasks
        </h2>
        {hub.tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No competency assessments yet. Open a test you own and turn on Competency assessment in its settings.
          </p>
        ) : (
          <div className="space-y-2">
            {hub.tasks.map((t) => (
              <Card key={t.id}>
                <CardContent className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm">
                    <Link href={`/dashboard/${t.id}`} className="font-medium hover:underline">
                      {t.name}
                    </Link>
                    <span className="text-muted-foreground">
                      {" "}
                      · {t.active} {t.active === 1 ? "student" : "students"}
                      {t.ready > 0 ? ` · ${t.ready} ready to release` : ""}
                      {t.published ? "" : " · not published yet"}
                    </span>
                  </div>
                  <span className="flex flex-wrap gap-3 text-sm">
                    <Link href={`/dashboard/${t.id}/assignments`} className="hover:underline">
                      Assignments
                    </Link>
                    <Link href={`/dashboard/${t.id}/scoring`} className="hover:underline">
                      Scoring queue
                    </Link>
                    <Link href={`/dashboard/${t.id}/results`} className="hover:underline">
                      Results
                    </Link>
                  </span>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
