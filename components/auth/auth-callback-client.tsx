"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient, getSupabaseBrowserConfigStatus } from "@/lib/supabase-browser";

function safeNextPath(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/dashboard";
  return value;
}

export function AuthCallbackClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const supabaseStatus = useMemo(() => getSupabaseBrowserConfigStatus(), []);
  const [message, setMessage] = useState("Completing sign in...");
  const nextUrl = safeNextPath(searchParams.get("next"));

  useEffect(() => {
    let active = true;

    async function completeSignIn() {
      if (process.env.NODE_ENV === "development") {
        console.log("Supabase configured:", supabaseStatus.configured);
      }

      if (!supabase) {
        setMessage("Auth email is not configured yet. Check .env.local and restart dev server.");
        return;
      }

      const oauthError = searchParams.get("error_description") || searchParams.get("error");

      if (oauthError) {
        setMessage(decodeURIComponent(oauthError));
        return;
      }

      const code = searchParams.get("code");

      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);

        if (error) {
          if (active) setMessage(error.message);
          return;
        }
      }

      const { data } = await supabase.auth.getSession();

      if (!data.session) {
        if (active) setMessage("Sign in could not be completed. Request a new sign-in link.");
        return;
      }

      router.replace(nextUrl);
    }

    void completeSignIn();

    return () => {
      active = false;
    };
  }, [nextUrl, router, searchParams, supabase, supabaseStatus.configured]);

  return (
    <main className="ap-signin-page">
      <section className="ap-signin-shell">
        <section className="ap-signin-pitch">
          <span className="ap-signin-eyebrow">ApplyPilot · Sign in</span>
          <h1>Opening your<br />dashboard.</h1>
          <p className="ap-signin-pitch-sub">We&apos;re finishing the secure Supabase email confirmation or magic-link sign in.</p>
        </section>

        <section className="ap-signin-card">
          <span className="ap-signin-demo-pill">Auth callback</span>
          <h2>Almost there.</h2>
          <p className="ap-signin-sub">{message}</p>
          {message.includes("could not") || message.includes("missing") || message.includes("expired") ? (
            <Link href={`/login?next=${encodeURIComponent(nextUrl)}`} className="ap-signin-ghost-btn">
              Back to login
              <span className="ap-signin-ghost-btn-arrow">→</span>
            </Link>
          ) : null}
        </section>
      </section>
    </main>
  );
}
