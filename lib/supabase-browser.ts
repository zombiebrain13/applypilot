import { createClient } from "@supabase/supabase-js";
import { isConfiguredEnvValue, isValidUrlLike } from "@/lib/env";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export function getSupabasePublicKey() {
  if (isConfiguredEnvValue(supabasePublishableKey)) return supabasePublishableKey;
  if (isConfiguredEnvValue(supabaseAnonKey)) return supabaseAnonKey;
  return null;
}

export function isSupabaseBrowserConfigured() {
  return isValidUrlLike(supabaseUrl) && Boolean(getSupabasePublicKey());
}

export function getSupabaseBrowserConfigStatus() {
  return {
    hasUrl: isValidUrlLike(supabaseUrl),
    hasKey: Boolean(getSupabasePublicKey()),
    configured: isSupabaseBrowserConfigured()
  };
}

export function getSupabaseBrowserClient() {
  const publicKey = getSupabasePublicKey();

  if (!isValidUrlLike(supabaseUrl) || !publicKey) return null;
  return createClient(supabaseUrl!, publicKey);
}
