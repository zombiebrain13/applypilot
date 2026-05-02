import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PortfolioAnalyzer } from "@/components/portfolio/portfolio-analyzer";

export default function PortfolioPage() {
  return (
    <DashboardShell
      activeHref="/dashboard/portfolio"
      title="Portfolio input"
      description="Enter a portfolio link or upload a text CV once, then let ApplyPilot build a reusable candidate profile for every job match."
    >
      <PortfolioAnalyzer initialUrl="" initialAnalysis={null} />
    </DashboardShell>
  );
}
