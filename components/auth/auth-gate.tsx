"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AuthUserContext, ApplyPilotUser } from "@/components/auth/auth-context";
import { clearLegacyApplyPilotLocalState, setLiveJobStorageUserId } from "@/lib/live-job-storage";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";

let cachedDashboardUser: ApplyPilotUser | null = null;

export function AuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const initialPathname = useRef(pathname || "/dashboard");
  const [ready, setReady] = useState(Boolean(cachedDashboardUser));
  const [user, setUser] = useState<ApplyPilotUser | null>(cachedDashboardUser);
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);

  useEffect(() => {
    let active = true;

    function complete(payload: { user: ApplyPilotUser }) {
      setLiveJobStorageUserId(payload.user.id);
      clearLegacyApplyPilotLocalState();
      cachedDashboardUser = payload.user;
      if (active) {
        setUser(payload.user);
        setReady(true);
      }
    }

    async function verifySession() {
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;

        if (token) {
          const response = await fetch("/api/auth/sync", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` }
          });

          if (!response.ok) {
            await supabase.auth.signOut();
            router.replace(`/login?next=${encodeURIComponent(pathname || "/dashboard")}`);
            return;
          }

          complete(await response.json());
          return;
        }
      }

      const devResponse = await fetch("/api/auth/sync", { method: "POST" });

      if (devResponse.ok) {
        complete(await devResponse.json());
        return;
      }

      router.replace(`/login?next=${encodeURIComponent(initialPathname.current)}`);
    }

    void verifySession();

    return () => {
      active = false;
    };
  }, [router, supabase]);

  if (!ready) {
    return (
      <main className="ap-page min-h-screen">
        <section className="card readable-card mx-auto mt-20 max-w-xl p-8">
          <p className="pill">Checking session</p>
          <h1 className="mt-4 text-3xl font-semibold text-slate-100">Opening ApplyPilot...</h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">Sign in is required before dashboard access and application credits load.</p>
        </section>
      </main>
    );
  }

  return <AuthUserContext.Provider value={user}>{children}</AuthUserContext.Provider>;
}
