import { ApplyPilotFlow } from "@/components/dashboard/applypilot-flow";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { isJobSearchProviderConfigured } from "@/lib/job-provider-config";

export default function DashboardPage() {
  const jobSearchConnected = isJobSearchProviderConfigured();

  return (
    <DashboardShell
      activeHref="/dashboard"
      title="ApplyPilot control room"
      description="Start with a CV or portfolio, confirm your application details, search live jobs, generate kits, and route 85%+ matches into Ready to Apply."
    >
      <ApplyPilotFlow jobSearchConnected={jobSearchConnected} initialProfile={null} />
    </DashboardShell>
  );
}
