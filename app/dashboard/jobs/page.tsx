import { DashboardShell } from "@/components/layout/dashboard-shell";
import { LiveJobSearch } from "@/components/jobs/live-job-search";
import { isJobSearchProviderConfigured } from "@/lib/job-provider-config";
import { getJobPreference } from "@/lib/store";

export default async function JobsPage() {
  const preference = await getJobPreference();
  const jobSearchConnected = isJobSearchProviderConfigured();

  return (
    <DashboardShell
      activeHref="/dashboard/jobs"
      title="AI job matching pipeline"
      description="Upload CV or portfolio, analyze the candidate, find live matching jobs, auto-create application kits, and route 85%+ matches into Ready to Apply."
    >
      <LiveJobSearch profile={null} preference={preference} jobSearchConnected={jobSearchConnected} />
    </DashboardShell>
  );
}
