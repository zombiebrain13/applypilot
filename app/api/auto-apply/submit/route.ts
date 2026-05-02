import { NextResponse } from "next/server";
import { detectAutoApplyMode } from "@/lib/auto-apply-engine";
import { isOwnershipError, ownershipErrorResponse, requireOwnedApplication } from "@/lib/auth/ownership";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { runAutoApply } from "@/lib/auto-apply-engine";
import { ensureSavedApplication, hasExistingApplicationKit, updateSavedApplicationStatus } from "@/lib/applications/ensure-saved-application";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { sanitizeAutoApplyBody } from "@/lib/security/auto-apply-payload";
import { acquireServerActionLock, releaseServerActionLock } from "@/lib/server-action-lock";
import { unexpectedFieldsResponse } from "@/lib/security/allowlist";
import { consumeApplicationCredits } from "@/lib/store";
import { LiveJobResult } from "@/lib/types";

export const runtime = "nodejs";

function looksLikeUuid(value: unknown) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i.test(value);
}

function autoApplyResponseStatus(result: { status?: string }) {
  return result.status === "failed" ? 409 : 200;
}

type OwnedJobRow = {
  id: string;
  company: string;
  role: string;
  location?: string | null;
  source?: string | null;
  job_link: string | null;
  description: string;
  score: number;
  readiness: string;
  strengths?: string[];
  gaps?: string[];
};

function inferJobSource(jobUrl: string) {
  if (jobUrl.includes("linkedin")) return "linkedin";
  if (jobUrl.includes("indeed")) return "indeed";
  return "supported";
}

function buildTrustedJob(jobRow: OwnedJobRow, job: LiveJobResult): LiveJobResult {
  const jobUrl = jobRow.job_link || "";
  const source = jobRow.source || inferJobSource(jobUrl);
  const applicationMode = detectAutoApplyMode(jobUrl, source);

  return {
    ...job,
    id: jobRow.id,
    title: jobRow.role,
    company: jobRow.company,
    location: jobRow.location || job.location,
    source,
    jobUrl,
    description: jobRow.description,
    matchScore: Number(jobRow.score || 0),
    applicationMode,
    status: applicationMode === "supported_auto_apply" ? "auto_apply_ready" : "manual_submit_required",
    gaps: Array.isArray(jobRow.gaps) ? jobRow.gaps : job.gaps
  };
}

export async function POST(request: Request) {
  try {
    const rateLimited = await enforceRateLimit(request, {
      namespace: "auto-apply-submit",
      ...RATE_LIMITS.autoApply
    });
    if (rateLimited) return rateLimited;

    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse();

    const body = sanitizeAutoApplyBody(await request.json());
    const applicationId = body.applicationId;

    if (looksLikeUuid(applicationId)) {
      await requireOwnedApplication(String(applicationId), user.id);
    }

    const preSaved = await ensureSavedApplication(body.job, user.id, { persistApplicationKit: false }).catch((error) => {
      console.error("[auto-apply-submit] Could not save live job before Auto Apply submit", error);
      return null;
    });

    if (!preSaved) {
      return NextResponse.json({ error: "Could not save this job. Please try again." }, { status: 400 });
    }

    const existingPaidKit = await hasExistingApplicationKit(user.id, body.job.jobUrl);

    if (!existingPaidKit) {
      const creditResult = await consumeApplicationCredits(
        1,
        `Application kit generated for ${body.job.company || "company"} ${body.job.title || "job"}`,
        user,
        `application_kit:${preSaved.applicationId}`
      );

      if (!creditResult.ok) {
        return NextResponse.json({
          ...creditResult,
          error: "No application credits remaining",
          message: creditResult.message || "You’ve used your free application. Buy credits to continue."
        }, { status: creditResult.credits.totalCredits <= 0 ? 402 : 403 });
      }
    }

    const saved = existingPaidKit ? preSaved : await ensureSavedApplication(body.job, user.id).catch((error) => {
      console.error("[auto-apply-submit] Could not save live job before Auto Apply submit", error);
      return null;
    });

    if (!saved) {
      return NextResponse.json({ error: "Could not save this job. Please try again." }, { status: 400 });
    }

    const lockKey = `auto-apply:submit:${user.id}:${saved.applicationId}`;

    if (!acquireServerActionLock(lockKey)) {
      return NextResponse.json(
        { ok: false, status: "applying", message: "Request already in progress. Please refresh." },
        { status: 409 }
      );
    }

    try {
      const result = await runAutoApply({
        ...body,
        job: buildTrustedJob(saved.jobRow, body.job),
        action: "confirm_submit",
        userApprovedSubmit: true
      });
      await updateSavedApplicationStatus(saved.applicationId, user.id, result.status);

      return NextResponse.json(result, { status: autoApplyResponseStatus(result) });
    } finally {
      releaseServerActionLock(lockKey);
    }
  } catch (error) {
    const fieldsResponse = unexpectedFieldsResponse(error);
    if (fieldsResponse) return fieldsResponse;

    if (isOwnershipError(error)) return ownershipErrorResponse();

    console.error("[auto-apply-submit] Request failed", error);
    return NextResponse.json(
      {
        ok: false,
        platform: "unknown",
        applicationMode: "unsupported",
        status: "failed",
        reviewRequired: false,
        message: "Auto Apply submit failed before submission. No application was submitted."
      },
      { status: 500 }
    );
  }
}
