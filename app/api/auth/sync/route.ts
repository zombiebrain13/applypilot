import { NextResponse } from "next/server";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { getCreditBalance } from "@/lib/store";

export async function POST(request: Request) {
  const user = await getAuthenticatedUser(request);

  if (!user) return unauthorizedResponse();

  try {
    const credits = await getCreditBalance(user);

    return NextResponse.json({
      user,
      credits,
      message: credits.isDevTestAccount
        ? "Development test login active. Add 1 test credit when needed."
        : credits.configured
        ? credits.freeCreditsGranted
          ? "Signed in. Credit balance loaded."
          : "Signed in."
        : "Credit wallet setup requires Supabase secret key."
    });
  } catch (error) {
    console.error("[auth/sync] Credit wallet setup failed", error);

    return NextResponse.json({
      user,
      credits: {
        configured: false,
        userId: user.id,
        freeCreditsGranted: false,
        freeCreditsUsed: 0,
        paidCredits: 0,
        totalCredits: 0,
        paymentStatus: "not_configured"
      },
      message: "Signed in. Credit wallet setup needs Supabase database setup."
    });
  }
}
