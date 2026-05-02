import { DashboardShell } from "@/components/layout/dashboard-shell";
import { ProfileClient } from "@/components/profile/profile-client";

export default function ProfilePage() {
  return (
    <DashboardShell
      activeHref="/dashboard/profile"
      title="Candidate profile"
      description="ApplyPilot turns your CV or portfolio into the profile used for matching, drafting, and approved auto-apply workflows."
    >
      <ProfileClient />
    </DashboardShell>
  );
}
