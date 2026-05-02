import { NextResponse } from "next/server";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { addDevTestCredit, isDevelopmentTestUser, isProductionRuntime } from "@/lib/dev-auth";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (isProductionRuntime()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const rateLimited = await enforceRateLimit(request, {
    namespace: "credits-dev-test-credit",
    ...RATE_LIMITS.general
  });
  if (rateLimited) return rateLimited;

  const user = await getAuthenticatedUser(request);

  if (!user) return unauthorizedResponse();

  if (process.env.NODE_ENV !== "development" || !isDevelopmentTestUser(user)) {
    return NextResponse.json({ error: "Development test credits are unavailable." }, { status: 404 });
  }

  const credits = await addDevTestCredit(user.id);

  if (!credits) {
    return NextResponse.json({ error: "Could not add development test credit." }, { status: 400 });
  }

  return NextResponse.json({
    ok: true,
    credits,
    message: "1 local test credit added."
  });
}
