import { TrackerClient } from "@/components/applications/tracker-client";
import { DashboardShell } from "@/components/layout/dashboard-shell";

export default function TrackerPage() {
  return (
    <DashboardShell
      activeHref="/dashboard/tracker"
      title="Application tracker"
      description="Track only jobs that ApplyPilot actually processed from live search results."
    >
      <TrackerClient />
    </DashboardShell>
  );
}
