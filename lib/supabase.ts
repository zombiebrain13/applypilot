import { createClient } from "@supabase/supabase-js";
import { isConfiguredEnvValue, isValidUrlLike } from "@/lib/env";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

function getSupabasePublicKey() {
  if (isConfiguredEnvValue(supabasePublishableKey)) return supabasePublishableKey;
  if (isConfiguredEnvValue(supabaseAnonKey)) return supabaseAnonKey;
  return null;
}

export function isSupabasePublicAuthConfigured() {
  return isValidUrlLike(supabaseUrl) && Boolean(getSupabasePublicKey());
}

export function isSupabaseAdminConfigured() {
  return isValidUrlLike(supabaseUrl) && isConfiguredEnvValue(supabaseSecretKey);
}

export function getSupabaseAuthClient() {
  const publicKey = getSupabasePublicKey();

  if (!isValidUrlLike(supabaseUrl) || !publicKey) return null;
  return createClient(supabaseUrl!, publicKey, {
    auth: { persistSession: false }
  });
}

export function getSupabaseAdminClient() {
  if (!isSupabaseAdminConfigured()) return null;
  return createClient(supabaseUrl!, supabaseSecretKey!, {
    auth: { persistSession: false }
  });
}
