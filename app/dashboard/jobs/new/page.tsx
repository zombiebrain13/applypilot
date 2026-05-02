import { DashboardShell } from "@/components/layout/dashboard-shell";
import { JobAnalyzer } from "@/components/jobs/job-analyzer";

export default function JobInputPage() {
  return (
    <DashboardShell
      activeHref="/dashboard/jobs"
      title="Job description input"
      description="Paste a job description or job URL, add preferences, and prepare a tailored application for approval."
    >
      <JobAnalyzer disabled profile={null} />
    </DashboardShell>
  );
}
