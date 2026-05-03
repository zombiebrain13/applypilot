import { NextResponse } from "next/server";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { unexpectedFieldsResponse, validateAllowedBody } from "@/lib/security/allowlist";
import { consumeApplicationCredits } from "@/lib/store";

const ALLOWED_CREDIT_CONSUME_FIELDS = ["reason", "idempotencyKey"] as const;

export async function POST(request: Request) {
  try {
    const rateLimited = await enforceRateLimit(request, {
      namespace: "credits-consume",
      ...RATE_LIMITS.general
    });
    if (rateLimited) return rateLimited;

    const user = await getAuthenticatedUser(request);

    if (!user) return unauthorizedResponse();

    const body = await request.json().catch(() => ({}));
    validateAllowedBody(body, ALLOWED_CREDIT_CONSUME_FIELDS);
    const reason = typeof body.reason === "string" && body.reason.trim()
      ? body.reason.trim()
      : "Application flow started";
    const idempotencyKey = typeof body.idempotencyKey === "string" && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 240)
      : `application_credit:${user.id}:${crypto.randomUUID()}`;

    const result = await consumeApplicationCredits(1, reason, user, idempotencyKey);

    if (!result.ok) {
      return NextResponse.json({
        ...result,
        error: "No application credits remaining",
        message: result.message || "You’ve used your free application. Buy credits to apply with prepared kits."
      }, { status: result.credits.totalCredits <= 0 ? 402 : 400 });
    }

    return NextResponse.json(result);
  } catch (error) {
    const fieldsResponse = unexpectedFieldsResponse(error);
    if (fieldsResponse) return fieldsResponse;

    console.error("[credits/consume] Failed", error);
    return NextResponse.json({ error: "Could not consume application credit." }, { status: 500 });
  }
}
