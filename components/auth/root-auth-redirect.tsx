"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

function hasSupabaseAuthParams(search: string, hash: string) {
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);

  return Boolean(
    query.get("code")
    || query.get("token_hash")
    || query.get("error")
    || query.get("error_description")
    || fragment.get("access_token")
    || fragment.get("refresh_token")
    || fragment.get("error")
    || fragment.get("error_description")
  );
}

export function RootAuthRedirect() {
  const router = useRouter();

  useEffect(() => {
    const { search, hash } = window.location;

    if (!hasSupabaseAuthParams(search, hash)) return;

    router.replace(`/auth/callback${search || "?next=%2Fdashboard"}${hash}`);
  }, [router]);

  return null;
}
