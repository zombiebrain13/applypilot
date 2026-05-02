import { NextResponse } from "next/server";
import { detectAutoApplySupport } from "@/lib/auto-apply-engine";
import { isOwnershipError, ownershipErrorResponse, requireOwnedApplication } from "@/lib/auth/ownership";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { sanitizeAutoApplyBody } from "@/lib/security/auto-apply-payload";
import { unexpectedFieldsResponse } from "@/lib/security/allowlist";

export const runtime = "nodejs";

function looksLikeUuid(value: unknown) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export async function POST(request: Request) {
  try {
    const rateLimited = await enforceRateLimit(request, {
      namespace: "auto-apply-detect",
      ...RATE_LIMITS.autoApply
    });
    if (rateLimited) return rateLimited;

    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse();

    const body = sanitizeAutoApplyBody(await request.json());

    if (looksLikeUuid(body.applicationId)) {
      await requireOwnedApplication(String(body.applicationId), user.id);
    }

    const support = await detectAutoApplySupport(body.job.jobUrl, body.job.source);

    return NextResponse.json({
      ok: support.applicationMode !== "unsupported",
      platform: support.platform,
      applicationMode: support.applicationMode,
      canFill: support.canFill,
      canSubmit: support.canSubmit,
      reason: support.reason,
      fields: support.fields || [],
      missingFields: support.missingFields || [],
      blockedBy: support.blockedBy || []
    });
  } catch (error) {
    const fieldsResponse = unexpectedFieldsResponse(error);
    if (fieldsResponse) return fieldsResponse;
    if (isOwnershipError(error)) return ownershipErrorResponse();

    console.error("[auto-apply-detect] Request failed", error);
    return NextResponse.json(
      {
        ok: false,
        platform: "unknown",
        applicationMode: "unsupported",
        reason: "Could not detect this application source safely."
      },
      { status: 500 }
    );
  }
}
