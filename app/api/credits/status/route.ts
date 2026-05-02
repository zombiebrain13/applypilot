import { NextResponse } from "next/server";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { getCreditBalance } from "@/lib/store";

export async function GET(request: Request) {
  const rateLimited = await enforceRateLimit(request, {
    namespace: "credits-status",
    ...RATE_LIMITS.general
  });
  if (rateLimited) return rateLimited;

  const user = await getAuthenticatedUser(request);

  if (!user) return unauthorizedResponse();

  const credits = await getCreditBalance(user);
  return NextResponse.json({ credits });
}
