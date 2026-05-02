"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient, getSupabaseBrowserConfigStatus } from "@/lib/supabase-browser";

function safeNextPath(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/dashboard";
  return value;
}

function getAuthErrorMessage(errorMessage: string) {
  const normalized = errorMessage.toLowerCase();

  if (normalized.includes("rate limit")) {
    return "Email limit reached. Supabase's default email sender only allows 2 login emails per hour. Wait a bit, or connect custom SMTP to send ApplyPilot emails normally.";
  }

  if (normalized.includes("email address not authorized")) {
    return "This email is not authorized by Supabase's default test email sender. Add custom SMTP before inviting real users.";
  }

  return errorMessage;
}

export function LoginClient({ devAuthPanel }: { devAuthPanel?: ReactNode }) {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState("");
  const [isSigningOut, setIsSigningOut] = useState(false);
  const supabaseStatus = useMemo(() => getSupabaseBrowserConfigStatus(), []);
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = safeNextPath(searchParams.get("next"));
  const missingSupabaseMessage = "Auth email is not configured yet. Check .env.local and restart dev server.";

  useEffect(() => {
    if (process.env.NODE_ENV === "development") {
      console.log("Supabase configured:", supabaseStatus.configured);
    }
  }, [supabaseStatus.configured]);

  useEffect(() => {
    if (!supabase) return;

    supabase.auth.getSession().then(({ data }) => {
      setSignedInEmail(data.session?.user.email || "");
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedInEmail(session?.user.email || "");
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, [nextUrl, router, supabase]);

  async function sendMagicLink() {
    if (process.env.NODE_ENV === "development") {
      console.log("Login submit clicked");
    }

    if (!supabase) {
      setMessage(missingSupabaseMessage);
      return;
    }

    if (!email.trim()) {
      setMessage("Enter your email to receive a sign-in link.");
      return;
    }

    setIsSending(true);
    setMessage("");

    const trimmedEmail = email.trim();
    const { error } = await supabase.auth.signInWithOtp({
      email: trimmedEmail,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextUrl || "/dashboard")}`
      }
    });

    setIsSending(false);
    setMessage(error ? getAuthErrorMessage(error.message) : "Sign-in link sent. Check your email.");
  }

  async function signOut() {
    setIsSigningOut(true);
    setMessage("");

    if (supabase) await supabase.auth.signOut();

    await fetch("/api/auth/logout", { method: "POST" });
    setSignedInEmail("");
    setIsSigningOut(false);
    setMessage("Signed out.");
  }

  return (
    <main className="ap-signin-page">
      <header className="ap-signin-topbar">
        <Link href="/" className="ap-signin-brand">
          <div className="ap-signin-logo">AP</div>
          <div>
            <p className="ap-signin-brand-title">ApplyPilot</p>
            <p className="ap-signin-brand-sub">Auto Apply</p>
          </div>
        </Link>
        <div className="ap-signin-topbar-right">
          <span className="ap-signin-hide-sm">Magic link login</span>
          <Link href="/">Back to home →</Link>
        </div>
      </header>

      <section className="ap-signin-shell">
        <section className="ap-signin-pitch">
          <span className="ap-signin-eyebrow">ApplyPilot · Auto Apply</span>
          <h1>Start with one profile.<br />Apply with <em>better control.</em></h1>
          <p className="ap-signin-pitch-sub">
            Sign in, upload a CV or portfolio, confirm your details, search live jobs, and let Pilot prepare application kits before any submission.
          </p>

          <div className="ap-signin-feature-grid">
            <div className="ap-signin-feature">
              <span className="ap-signin-feature-num">01 / READ</span>
              <p className="ap-signin-feature-title">Analyze profile</p>
              <p className="ap-signin-feature-desc">Pilot parses your CV into a structured candidate read.</p>
            </div>
            <div className="ap-signin-feature">
              <span className="ap-signin-feature-num">02 / SEARCH</span>
              <p className="ap-signin-feature-title">Find live jobs</p>
              <p className="ap-signin-feature-desc">Live roles surfaced and scored against your profile.</p>
            </div>
            <div className="ap-signin-feature">
              <span className="ap-signin-feature-num">03 / CONFIRM</span>
              <p className="ap-signin-feature-title">Approve apps</p>
              <p className="ap-signin-feature-desc">Nothing submits until you green-light the kit.</p>
            </div>
          </div>

          <div className="ap-signin-quote">
            <p>"I picked the jobs. Pilot handled the busywork. Three interviews in a week."</p>
            <div className="ap-signin-quote-meta">— Beta tester · Senior video editor</div>
          </div>
        </section>

        <section className="ap-signin-card">
          <div className="ap-signin-card-head">
            <span className="ap-signin-demo-pill">{supabase ? "Secure login" : "Auth not configured"}</span>
            <Link href="/" className="ap-signin-help-link">Need help?</Link>
          </div>

          <h2>Sign in to <em>ApplyPilot.</em></h2>
          <p className="ap-signin-sub">
            {supabase ? (
              <>Enter your email and we&apos;ll send you a secure sign-in link.</>
            ) : (
              <>{missingSupabaseMessage}</>
            )}
          </p>

          {signedInEmail ? (
            <div className="ap-signin-form">
              <div className="ap-signin-notice">
                <div className="ap-signin-notice-icon">✓</div>
                <p>
                  <strong>You&apos;re signed in.</strong>
                  {" "}Session active for {signedInEmail}.
                </p>
              </div>
              <Link className="ap-signin-button" href={nextUrl || "/dashboard"}>
                Continue to Dashboard
                <span className="ap-signin-button-arrow">→</span>
              </Link>
              <button className="ap-signin-ghost-btn" type="button" disabled={isSigningOut} onClick={() => void signOut()}>
                {isSigningOut ? "Signing out..." : "Sign out"}
                <span className="ap-signin-ghost-btn-arrow">→</span>
              </button>
            </div>
          ) : (
            <form className="ap-signin-form" onSubmit={(event) => { event.preventDefault(); void sendMagicLink(); }}>
            <label className="ap-signin-label" htmlFor="email">Email address</label>
            <div className="ap-signin-input-wrap">
              <input
                id="email"
                className="ap-signin-input"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                type="email"
                placeholder="you@example.com"
              />
            </div>

            <button className="ap-signin-button" type="submit" disabled={!supabase || isSending}>
              {isSending ? "Sending..." : "Send sign-in link"}
              <span className="ap-signin-button-arrow">→</span>
            </button>

            {devAuthPanel}

            <p className="ap-signin-sub">
              New users receive exactly 1 free application credit. Returning users keep their existing balance.
            </p>
          </form>
          )}

          {message ? <p className="ap-signin-sub">{message}</p> : null}

          <div className="ap-signin-notice">
            <div className="ap-signin-notice-icon">!</div>
            <p>
              <strong>Auto Apply only submits on supported forms after your approval.</strong>
              {" "}LinkedIn, Indeed, CAPTCHA, login walls, and blocked forms stay manual.
            </p>
          </div>

          <p className="ap-signin-legal">
            By continuing you agree to our <Link href="/">Terms</Link> and <Link href="/">Privacy Policy</Link>.
          </p>
        </section>
      </section>

      <footer className="ap-signin-bottombar">
        <span>© 2026 ApplyPilot</span>
        <div className="ap-signin-bottombar-dots">
          <span />
          <span />
          <span />
          <span />
        </div>
        <span className="ap-signin-build">v1.2 · build 248</span>
      </footer>
    </main>
  );
}
