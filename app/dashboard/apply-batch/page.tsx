import { ApplyBatchClient } from "@/components/applications/apply-batch-client";
import { DashboardShell } from "@/components/layout/dashboard-shell";

export default function ApplyBatchPage() {
  return (
    <DashboardShell
      activeHref="/dashboard/apply-batch"
      title="Auto Apply batch"
      description="Approve real matched jobs. ApplyPilot never fakes submission and keeps restricted platforms manual."
    >
      <ApplyBatchClient />
    </DashboardShell>
  );
}
