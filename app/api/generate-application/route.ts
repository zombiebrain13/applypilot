import { NextRequest, NextResponse } from "next/server";
import { buildMockApplicationContent, generateApplicationContent } from "@/lib/ai";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { allowOpenAIMockFallback, hasOpenAIKeyConfigured } from "@/lib/openai";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { unexpectedFieldsResponse, validateAllowedBody } from "@/lib/security/allowlist";
import { getProfile } from "@/lib/store";
import { JobAnalysisResponse, ProfileAnalysis } from "@/lib/types";

const ALLOWED_GENERATE_APPLICATION_FIELDS = ["job", "idempotencyKey"] as const;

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
      namespace: "generate-application",
      ...RATE_LIMITS.applicationGeneration
    });
    if (rateLimited) return rateLimited;

    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse();

    const body = await request.json();
    validateAllowedBody(body, ALLOWED_GENERATE_APPLICATION_FIELDS);
    const job = body.job as JobAnalysisResponse | undefined;
    if (!job) {
      return NextResponse.json({ error: "Job analysis is required." }, { status: 400 });
    }

    const profileRecord = await getProfile(user);
    const profile = normalizeProfile(profileRecord);

    if (!profile) {
      return NextResponse.json({ error: "Add a portfolio profile before generating applications." }, { status: 400 });
    }

    let responsePayload: { data: ReturnType<typeof buildMockApplicationContent>; source: "mock" | "openai"; warning?: string };

    if (!hasOpenAIKeyConfigured()) {
      if (!allowOpenAIMockFallback()) {
        return NextResponse.json({ error: "OPENAI_API_KEY is required for application generation." }, { status: 503 });
      }

      const data = buildMockApplicationContent(profile, job);
      responsePayload = { data, source: "mock" };
    } else {
      try {
        const data = await generateApplicationContent(profile, job);
        responsePayload = { data, source: "openai" };
      } catch (error) {
        const message = error instanceof Error ? error.message : "OpenAI request failed.";

        if (!allowOpenAIMockFallback()) {
          return NextResponse.json({ error: message }, { status: 502 });
        }

        const data = buildMockApplicationContent(profile, job);
        responsePayload = { data, warning: message, source: "mock" };
      }
    }

    return NextResponse.json(responsePayload);
  } catch (error) {
    const fieldsResponse = unexpectedFieldsResponse(error);
    if (fieldsResponse) return fieldsResponse;

    console.error("[/api/generate-application] Unexpected failure", error);
    return NextResponse.json({ error: "Unable to generate application right now." }, { status: 500 });
  }
}
