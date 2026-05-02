import { Suspense } from "react";
import Link from "next/link";
import { LoginClient } from "@/components/auth/login-client";
import { isDevAuthBypassEnabled } from "@/lib/dev-auth";

type LoginPageProps = {
  searchParams?: Promise<{
    next?: string | string[];
  }>;
};

function safeNextPath(value: string | string[] | undefined) {
  const next = Array.isArray(value) ? value[0] : value;
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/dashboard";
  return next;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = searchParams ? await searchParams : undefined;
  const nextUrl = safeNextPath(params?.next);
  const devAuthPanel = isDevAuthBypassEnabled() ? (
    <>
      <div className="ap-signin-or-divider"><span>DEV</span></div>
      <div className="ap-signin-notice">
        <div className="ap-signin-notice-icon">D</div>
        <p>
          <strong>Development test login.</strong>
          {" "}Creates a local test session with normal credit rules and 0 credits. Add 1 local test credit from the dashboard when needed.
        </p>
      </div>
      <Link className="ap-signin-ghost-btn" href={`/api/auth/dev-login?next=${encodeURIComponent(nextUrl)}`}>
        Continue as Test User
        <span className="ap-signin-ghost-btn-arrow">→</span>
      </Link>
    </>
  ) : null;

  return (
    <Suspense fallback={null}>
      <LoginClient devAuthPanel={devAuthPanel} />
    </Suspense>
  );
}
