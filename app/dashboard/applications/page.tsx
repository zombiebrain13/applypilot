import { ApplicationDraftsClient } from "@/components/applications/application-drafts-client";
import { DashboardShell } from "@/components/layout/dashboard-shell";

export default function ApplicationsPage() {
  return (
    <DashboardShell
      activeHref="/dashboard/applications"
      title="Application drafts"
      description="Review tailored application kits generated only from real job search results."
    >
      <section className="card readable-card p-6">
        <p className="pill">Review screen</p>
        <h2 className="mt-4 text-2xl font-semibold text-slate-700">Approve only after reviewing</h2>
        <p className="mt-2 text-sm leading-7 text-slate-600">
          ApplyPilot auto-submits where supported. For restricted platforms, it prepares your application and guides manual submission.
        </p>
      </section>
      <ApplicationDraftsClient />
    </DashboardShell>
  );
}
