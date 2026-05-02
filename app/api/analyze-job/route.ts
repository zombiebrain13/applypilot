import { NextRequest, NextResponse } from "next/server";
import { analyzeJobContent, computeMatchScore, buildMockJobAnalysis } from "@/lib/ai";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { allowOpenAIMockFallback, hasOpenAIKeyConfigured } from "@/lib/openai";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { unexpectedFieldsResponse, validateAllowedBody } from "@/lib/security/allowlist";
import { getProfile } from "@/lib/store";
import { ProfileAnalysis } from "@/lib/types";

const ALLOWED_ANALYZE_JOB_FIELDS = ["company", "jobTitle", "description"] as const;

function normalizeProfile(profile: Awaited<ReturnType<typeof getProfile>>): ProfileAnalysis | null {
  if (!profile) return null;

  return {
    summary: profile.summary,
    skills: profile.skills,
    tools: profile.tools,
    experienceType: profile.experience_type,
    portfolioCategory: profile.portfolio_category,
    targetRoles: profile.target_roles
  };
}

export async function POST(request: NextRequest) {
  try {
    const rateLimited = await enforceRateLimit(request, {
      namespace: "analyze-job",
      ...RATE_LIMITS.applicationGeneration
    });
    if (rateLimited) return rateLimited;

    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse();

    const body = await request.json();
    validateAllowedBody(body, ALLOWED_ANALYZE_JOB_FIELDS);
    const company = String(body.company || "").trim();
    const jobTitle = String(body.jobTitle || "").trim();
    const description = String(body.description || "").trim();

    if (!description) {
      return NextResponse.json({ error: "Job description is required." }, { status: 400 });
    }

    const profileRecord = await getProfile(user);
    const profile = normalizeProfile(profileRecord);

    if (!profile) {
      return NextResponse.json({ error: "Add a portfolio profile before analyzing jobs." }, { status: 400 });
    }

    const hasKey = hasOpenAIKeyConfigured();

    if (!hasKey) {
      if (!allowOpenAIMockFallback()) {
        return NextResponse.json({ error: "OPENAI_API_KEY is required for job analysis." }, { status: 503 });
      }

      const mockData = buildMockJobAnalysis(profile, company, jobTitle, description);
      const scored = computeMatchScore(profile, mockData);
      return NextResponse.json({
        data: { ...mockData, ...scored },
        source: "mock"
      });
    }

    try {
      const analysis = await analyzeJobContent(profile, company, jobTitle, description);
      const scored = computeMatchScore(profile, analysis);
      return NextResponse.json({
        data: { ...analysis, ...scored },
        source: "openai"
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "OpenAI request failed.";

      if (!allowOpenAIMockFallback()) {
        return NextResponse.json({ error: message }, { status: 502 });
      }

      const mockData = buildMockJobAnalysis(profile, company, jobTitle, description);
      const scored = computeMatchScore(profile, mockData);

      return NextResponse.json({
        data: { ...mockData, ...scored },
        warning: message,
        source: "mock"
      });
    }
  } catch (error) {
    const fieldsResponse = unexpectedFieldsResponse(error);
    if (fieldsResponse) return fieldsResponse;

    console.error("[/api/analyze-job] Unexpected failure", error);
    return NextResponse.json({ error: "Unable to analyze job right now." }, { status: 500 });
  }
}
