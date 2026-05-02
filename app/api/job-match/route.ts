import { NextRequest, NextResponse } from "next/server";
import { buildMockJobMatch, generateJobMatch } from "@/lib/ai";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { allowOpenAIMockFallback, hasOpenAIKeyConfigured } from "@/lib/openai";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { unexpectedFieldsResponse, validateAllowedBody } from "@/lib/security/allowlist";
import { fetchSafeExternalUrl, UnsafeUrlError } from "@/lib/security/url-safety";
import { consumeApplicationCredits, getCreditBalance } from "@/lib/store";
import { JobMatchProfile } from "@/lib/types";

const ALLOWED_JOB_MATCH_FIELDS = ["profile", "jobPreferences", "jobUrl", "jobDescription"] as const;

function stripHtml(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchJobText(jobUrl: string) {
  if (!jobUrl) return "";

  const response = await fetchSafeExternalUrl(jobUrl, {
    headers: {
      "User-Agent": "ApplyPilot/1.0 (+approved auto-apply matching)"
    },
    signal: AbortSignal.timeout(10000),
    cache: "no-store"
  });

  if (!response.ok) return "";

  return stripHtml(await response.text()).slice(0, 10000);
}

function stringArray(value: unknown) {
  return Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean) : [];
}

function normalizeProfile(value: unknown): JobMatchProfile | null {
  if (!value || typeof value !== "object") return null;

  const profile = value as Record<string, unknown>;
  const normalized: JobMatchProfile = {
    positioningLine: String(profile.positioningLine || "").trim(),
    summary: String(profile.summary || "").trim(),
    skills: stringArray(profile.skills),
    tools: stringArray(profile.tools),
    bestFitRoles: stringArray(profile.bestFitRoles),
    strengths: stringArray(profile.strengths),
    roleCategory: String(profile.roleCategory || "").trim(),
    experienceLevel: String(profile.experienceLevel || "").trim()
  };

  if (!normalized.summary || !normalized.roleCategory) {
    return null;
  }

  return normalized;
}

export async function POST(request: NextRequest) {
  try {
    const rateLimited = await enforceRateLimit(request, {
      namespace: "job-match",
      ...RATE_LIMITS.applicationGeneration
    });
    if (rateLimited) return rateLimited;

    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse();

    const body = await request.json();
    validateAllowedBody(body, ALLOWED_JOB_MATCH_FIELDS);
    const profile = normalizeProfile(body.profile);
    const jobPreferences = String(body.jobPreferences || "").trim();
    const jobUrl = String(body.jobUrl || "").trim();
    let jobDescription = String(body.jobDescription || "").trim();

    if (!profile) {
      return NextResponse.json({ error: "A portfolio profile is required before matching a job." }, { status: 400 });
    }

    if (!jobDescription && jobUrl) {
      try {
        jobDescription = await fetchJobText(jobUrl);
      } catch (error) {
        if (error instanceof UnsafeUrlError) {
          return NextResponse.json({ error: error.message }, { status: error.status });
        }

        throw error;
      }
    }

    if (!jobDescription) {
      return NextResponse.json({ error: "Paste a job description or add a readable job URL." }, { status: 400 });
    }

    const creditStatus = await getCreditBalance(user);

    if (!creditStatus.configured) {
      return NextResponse.json(
        {
          error: "No application credits remaining",
          message: "Credit wallet setup requires Supabase database setup.",
          credits: creditStatus
        },
        { status: 403 }
      );
    }

    if (creditStatus.totalCredits <= 0) {
      return NextResponse.json(
        {
          error: "No application credits remaining",
          message: "You’ve used your free application. Buy credits to continue.",
          credits: creditStatus
        },
        { status: 402 }
      );
    }

    const idempotencyKey = `job_match:${user.id}:${jobUrl || jobDescription.slice(0, 160)}`;
    let responsePayload: Response;

    if (!hasOpenAIKeyConfigured()) {
      if (!allowOpenAIMockFallback()) {
        return NextResponse.json({ error: "OPENAI_API_KEY is required for job matching." }, { status: 503 });
      }

      responsePayload = NextResponse.json(buildMockJobMatch(profile, jobDescription, jobPreferences), {
        headers: {
          "X-ApplyPilot-Fallback": "missing-openai-key"
        }
      });
    } else {
      try {
        responsePayload = NextResponse.json(await generateJobMatch(profile, jobDescription, jobPreferences));
      } catch (error) {
        const message = error instanceof Error ? error.message : "OpenAI request failed.";

        if (!allowOpenAIMockFallback()) {
          return NextResponse.json({ error: message }, { status: 502 });
        }

        responsePayload = NextResponse.json(buildMockJobMatch(profile, jobDescription, jobPreferences), {
          headers: {
            "X-ApplyPilot-Fallback": "openai-error",
            "X-ApplyPilot-Fallback-Reason": message.slice(0, 200)
          }
        });
      }
    }

    const creditResult = await consumeApplicationCredits(
      1,
      `Application kit generated for ${jobUrl || "pasted job description"}`,
      user,
      idempotencyKey
    );

    if (!creditResult.ok) {
      return NextResponse.json({
        ...creditResult,
        error: "No application credits remaining",
        message: creditResult.message || "You’ve used your free application. Buy credits to continue."
      }, { status: creditResult.credits.totalCredits <= 0 ? 402 : 403 });
    }

    return responsePayload;
  } catch (error) {
    const fieldsResponse = unexpectedFieldsResponse(error);
    if (fieldsResponse) return fieldsResponse;

    console.error("[/api/job-match] Unexpected failure", error);
    return NextResponse.json({ error: "Unable to generate the application assistant right now." }, { status: 500 });
  }
}
