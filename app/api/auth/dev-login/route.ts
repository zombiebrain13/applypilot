import { NextResponse } from "next/server";
import { getCreditBalance } from "@/lib/store";
import { isDevAuthBypassEnabled, isProductionRuntime, setDevAuthCookie } from "@/lib/dev-auth";
import { DEV_TEST_USER_ID } from "@/lib/demo-data";

export const runtime = "nodejs";

function safeNextUrl(request: Request) {
  const url = new URL(request.url);
  const next = url.searchParams.get("next") || "/dashboard";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

async function createDevSession() {
  if (!isDevAuthBypassEnabled()) {
    return null;
  }

  const user = {
    id: DEV_TEST_USER_ID,
    email: "test@applypilot.local",
    fullName: "Test User",
    authMethod: "development"
  };

  const cookieCreated = await setDevAuthCookie();
  if (!cookieCreated) return null;

  const credits = await getCreditBalance(user);

  return { user, credits };
}

export async function GET(request: Request) {
  if (isProductionRuntime()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const session = await createDevSession();

  if (!session) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.redirect(new URL(safeNextUrl(request), request.url));
}

export async function POST() {
  if (isProductionRuntime()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const session = await createDevSession();

  if (!session) {
    return NextResponse.json({ error: "Development test login is disabled." }, { status: 404 });
  }

  return NextResponse.json({
    user: session.user,
    credits: session.credits,
    message: "Development test login enabled. Add a local test credit when needed."
  });
}
