import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { getCreditBalance } from "@/lib/store";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { isDevelopmentTestUser } from "@/lib/dev-auth";
import { PortfolioAnalysisResponse } from "@/lib/types";

type ProfileRecord = {
  portfolio_url: string;
  summary: string;
  skills: string[] | null;
  tools: string[] | null;
  experience_type: string;
  portfolio_category: string;
  target_roles: string[] | null;
};

function mapStoredProfile(profile: ProfileRecord | null): PortfolioAnalysisResponse | null {
  if (!profile) return null;

  const summary = profile.summary || "";
  const targetRoles = profile.target_roles || [];

  return {
    positioningLine: summary.split("\n")[0] || profile.portfolio_category || "Candidate profile",
    summary,
    skills: profile.skills || [],
    tools: profile.tools || [],
    bestFitRoles: targetRoles,
    strengths: [],
    edge: "",
    roleCategory: profile.portfolio_category || targetRoles[0] || "",
    experienceLevel: profile.experience_type || ""
  };
}

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);

  if (!user) return unauthorizedResponse();

  const credits = await getCreditBalance(user);
  const supabase = getSupabaseAdminClient();

  let candidateProfile: PortfolioAnalysisResponse | null = null;
  let jobsCount = 0;
  let applicationsCount = 0;
  let accountCreatedAt = user.createdAt || null;

  if (supabase && !isDevelopmentTestUser(user)) {
    const [{ data: storedUser }, { data: profile }, jobsResult, applicationsResult] = await Promise.all([
      supabase.from("users").select("created_at").eq("id", user.id).maybeSingle(),
      supabase.from("profiles").select("portfolio_url, summary, skills, tools, experience_type, portfolio_category, target_roles").eq("user_id", user.id).maybeSingle(),
      supabase.from("jobs").select("*", { count: "exact", head: true }).eq("user_id", user.id),
      supabase.from("applications").select("*", { count: "exact", head: true }).eq("user_id", user.id)
    ]);

    accountCreatedAt = storedUser?.created_at || accountCreatedAt;
    candidateProfile = mapStoredProfile(profile as ProfileRecord | null);
    jobsCount = jobsResult.count || 0;
    applicationsCount = applicationsResult.count || 0;
  }

  return NextResponse.json({
    account: {
      email: user.email,
      fullName: user.fullName,
      phone: user.phone || null,
      currentLocation: user.currentLocation || null,
      portfolioUrl: user.portfolioUrl || null,
      linkedinUrl: user.linkedinUrl || null,
      githubUrl: user.githubUrl || null,
      preferredLocations: user.preferredLocations || null,
      remotePreference: user.remotePreference || null,
      avatarUrl: user.avatarUrl || null,
      createdAt: accountCreatedAt,
      authMethod: user.authMethod || "email"
    },
    credits,
    candidateProfile,
    jobsCount,
    applicationsCount
  });
}
