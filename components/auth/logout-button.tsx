"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { clearCurrentApplyPilotLocalState } from "@/lib/live-job-storage";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";

export function LogoutButton() {
  const router = useRouter();
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function signOut() {
    setIsSigningOut(true);

    try {
      const supabase = getSupabaseBrowserClient();
      clearCurrentApplyPilotLocalState();
      await fetch("/api/auth/logout", { method: "POST" });
      await supabase?.auth.signOut();
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  return (
    <button type="button" className="ap-nav-item w-full text-left" onClick={() => void signOut()} disabled={isSigningOut}>
      {isSigningOut ? "Signing out..." : "Logout"}
    </button>
  );
}
