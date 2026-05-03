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
    return "Too many Supabase auth emails were requested. Try password login if your email is already confirmed, or wait before requesting another link. For real users, connect custom SMTP so emails come from ApplyPilot.";
  }

  if (normalized.includes("email address not authorized")) {
    return "This email is not authorized by Supabase's default test email sender. Add custom SMTP before inviting real users.";
  }

  if (normalized.includes("email not confirmed") || normalized.includes("email_not_confirmed")) {
    return "Email is not confirmed yet. Open the Supabase confirmation email first, or turn off email confirmation in Supabase Auth while testing locally.";
  }

  if (normalized.includes("invalid login credentials")) {
    return "Email or password is incorrect. If you just signed up, confirm your email first before password sign-in.";
  }

  if (normalized.includes("already registered") || normalized.includes("user already")) {
    return "This email already has an account. Use Sign In with its password, or request the email sign-in link if no password was set.";
  }

  return errorMessage;
}

type AuthTab = "sign-in" | "sign-up";

export function LoginClient({ devAuthPanel }: { devAuthPanel?: ReactNode }) {
  const [authTab, setAuthTab] = useState<AuthTab>("sign-in");
  const [fullName, setFullName] = useState("");
  const [signupPhone, setSignupPhone] = useState("");
  const [signupLocation, setSignupLocation] = useState("");
  const [signupPortfolioUrl, setSignupPortfolioUrl] = useState("");
  const [signupLinkedinUrl, setSignupLinkedinUrl] = useState("");
  const [signupGithubUrl, setSignupGithubUrl] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingMagicLink, setIsSendingMagicLink] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState("");
  const [isSigningOut, setIsSigningOut] = useState(false);
  const supabaseStatus = useMemo(() => getSupabaseBrowserConfigStatus(), []);
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = safeNextPath(searchParams.get("next"));
  const missingSupabaseMessage = "Supabase URL or publishable key missing. Check .env.local and restart dev server.";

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

  async function syncAndOpenDashboard() {
    if (!supabase) return;

    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;

    if (token) {
      await fetch("/api/auth/sync", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
    }

    router.replace(nextUrl || "/dashboard");
    router.refresh();
  }

  async function submitPasswordAuth() {
    if (process.env.NODE_ENV === "development") {
      console.log("Login submit clicked");
    }

    if (!supabase) {
      setMessage(missingSupabaseMessage);
      return;
    }

    const trimmedEmail = email.trim();
    const trimmedName = fullName.trim();

    if (!trimmedEmail) {
      setMessage("Enter your email.");
      return;
    }

    if (!password) {
      setMessage("Enter your password.");
      return;
    }

    if (authTab === "sign-up") {
      if (!trimmedName) {
        setMessage("Enter your full name.");
        return;
      }

      if (password.length < 6) {
        setMessage("Use a password with at least 6 characters.");
        return;
      }

      if (password !== confirmPassword) {
        setMessage("Passwords do not match.");
        return;
      }
    }

    setIsSubmitting(true);
    setMessage("");

    if (authTab === "sign-in") {
      const { error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password
      });

      if (error) {
        setIsSubmitting(false);
        setMessage(getAuthErrorMessage(error.message));
        return;
      }

      await syncAndOpenDashboard();
      setIsSubmitting(false);
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email: trimmedEmail,
      password,
      options: {
        data: {
          full_name: trimmedName,
          name: trimmedName,
          phone: signupPhone.trim(),
          current_location: signupLocation.trim(),
          portfolio_url: signupPortfolioUrl.trim(),
          linkedin_url: signupLinkedinUrl.trim(),
          github_url: signupGithubUrl.trim(),
          preferred_locations: signupLocation.trim(),
          remote_preference: "Remote allowed"
        },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextUrl || "/dashboard")}`
      }
    });

    if (error) {
      setIsSubmitting(false);
      setMessage(getAuthErrorMessage(error.message));
      return;
    }

    if (data.session) {
      await syncAndOpenDashboard();
      setIsSubmitting(false);
      return;
    }

    setIsSubmitting(false);
    setMessage("Account created, but Supabase requires email confirmation before password sign-in. Open the confirmation email. If emails are rate-limited while testing, disable email confirmation in Supabase Auth or configure custom SMTP.");
  }

  async function sendMagicLink() {
    if (process.env.NODE_ENV === "development") {
      console.log("Magic link clicked");
    }

    if (!supabase) {
      setMessage(missingSupabaseMessage);
      return;
    }

    if (!email.trim()) {
      setMessage("Enter your email to receive a sign-in link.");
      return;
    }

    setIsSendingMagicLink(true);
    setMessage("");

    const trimmedEmail = email.trim();
    const { error } = await supabase.auth.signInWithOtp({
      email: trimmedEmail,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextUrl || "/dashboard")}`
      }
    });

    setIsSendingMagicLink(false);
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
          <span className="ap-signin-hide-sm">Password login</span>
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
              <>Use email and password for faster testing. Magic links are available only when you request one.</>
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
            <form className="ap-signin-form" onSubmit={(event) => { event.preventDefault(); void submitPasswordAuth(); }}>
              <div className="ap-auth-tabs" role="tablist" aria-label="Authentication mode">
                <button
                  type="button"
                  className={authTab === "sign-in" ? "active" : ""}
                  onClick={() => { setAuthTab("sign-in"); setMessage(""); }}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className={authTab === "sign-up" ? "active" : ""}
                  onClick={() => { setAuthTab("sign-up"); setMessage(""); }}
                >
                  Sign Up
                </button>
              </div>

              {authTab === "sign-up" ? (
                <>
                  <label className="ap-signin-label" htmlFor="full-name">Full name</label>
                  <div className="ap-signin-input-wrap" data-icon="Aa">
                    <input
                      id="full-name"
                      className="ap-signin-input"
                      value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                      type="text"
                      autoComplete="name"
                      placeholder="Your full name"
                    />
                  </div>

                  <p className="ap-signin-sub">
                    Optional CV details below help ApplyPilot prefill your application profile before you upload a CV.
                  </p>
                </>
              ) : null}

              <label className="ap-signin-label" htmlFor="email">Email address</label>
              <div className="ap-signin-input-wrap" data-icon="✉">
                <input
                  id="email"
                  className="ap-signin-input"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                />
              </div>

              <label className="ap-signin-label" htmlFor="password">Password</label>
              <div className="ap-signin-input-wrap" data-icon="•">
                <input
                  id="password"
                  className="ap-signin-input"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  type="password"
                  autoComplete={authTab === "sign-in" ? "current-password" : "new-password"}
                  placeholder={authTab === "sign-in" ? "Your password" : "Create a password"}
                />
              </div>

              {authTab === "sign-up" ? (
                <>
                  <label className="ap-signin-label" htmlFor="confirm-password">Confirm password</label>
                  <div className="ap-signin-input-wrap" data-icon="•">
                    <input
                      id="confirm-password"
                      className="ap-signin-input"
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      type="password"
                      autoComplete="new-password"
                      placeholder="Confirm password"
                    />
                  </div>

                  <label className="ap-signin-label" htmlFor="signup-phone">Phone</label>
                  <div className="ap-signin-input-wrap" data-icon="☎">
                    <input
                      id="signup-phone"
                      className="ap-signin-input"
                      value={signupPhone}
                      onChange={(event) => setSignupPhone(event.target.value)}
                      type="tel"
                      autoComplete="tel"
                      placeholder="+91 98765 43210"
                    />
                  </div>

                  <label className="ap-signin-label" htmlFor="signup-location">Location</label>
                  <div className="ap-signin-input-wrap" data-icon="⌂">
                    <input
                      id="signup-location"
                      className="ap-signin-input"
                      value={signupLocation}
                      onChange={(event) => setSignupLocation(event.target.value)}
                      type="text"
                      autoComplete="address-level2"
                      placeholder="Bangalore, India"
                    />
                  </div>

                  <label className="ap-signin-label" htmlFor="signup-portfolio">Portfolio URL</label>
                  <div className="ap-signin-input-wrap" data-icon="↗">
                    <input
                      id="signup-portfolio"
                      className="ap-signin-input"
                      value={signupPortfolioUrl}
                      onChange={(event) => setSignupPortfolioUrl(event.target.value)}
                      type="text"
                      autoComplete="url"
                      placeholder="https://yourportfolio.com"
                    />
                  </div>

                  <label className="ap-signin-label" htmlFor="signup-linkedin">LinkedIn URL</label>
                  <div className="ap-signin-input-wrap" data-icon="in">
                    <input
                      id="signup-linkedin"
                      className="ap-signin-input"
                      value={signupLinkedinUrl}
                      onChange={(event) => setSignupLinkedinUrl(event.target.value)}
                      type="text"
                      placeholder="https://linkedin.com/in/yourname"
                    />
                  </div>

                  <label className="ap-signin-label" htmlFor="signup-github">GitHub URL</label>
                  <div className="ap-signin-input-wrap" data-icon="{}">
                    <input
                      id="signup-github"
                      className="ap-signin-input"
                      value={signupGithubUrl}
                      onChange={(event) => setSignupGithubUrl(event.target.value)}
                      type="text"
                      placeholder="https://github.com/yourname"
                    />
                  </div>
                </>
              ) : null}

              <button className="ap-signin-button" type="submit" disabled={!supabase || isSubmitting}>
                {isSubmitting ? (authTab === "sign-in" ? "Signing in..." : "Creating account...") : authTab === "sign-in" ? "Sign In" : "Create Account"}
                <span className="ap-signin-button-arrow">→</span>
              </button>

              <div className="ap-signin-or-divider"><span>Optional</span></div>
              <button
                className="ap-signin-ghost-btn"
                type="button"
                disabled={!supabase || isSendingMagicLink}
                onClick={() => void sendMagicLink()}
              >
                {isSendingMagicLink ? "Sending link..." : "Email me a sign-in link"}
                <span className="ap-signin-ghost-btn-arrow">→</span>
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
