import { getSupabaseAdminClient, getSupabaseAuthClient } from "@/lib/supabase";
import { getDevAuthenticatedUser } from "@/lib/dev-auth";

export type AuthenticatedUser = {
  id: string;
  email: string;
  fullName: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  createdAt?: string | null;
  authMethod?: string | null;
};

function firstString(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }

  return null;
}

export async function getAuthenticatedUser(request: Request): Promise<AuthenticatedUser | null> {
  const supabase = getSupabaseAdminClient() || getSupabaseAuthClient();
  const header = request.headers.get("authorization") || "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";

  if (supabase && token) {
    const { data, error } = await supabase.auth.getUser(token);

    if (!error && data.user) {
      const metadata = data.user.user_metadata || {};
      const appMetadata = data.user.app_metadata || {};

      return {
        id: data.user.id,
        email: data.user.email || `${data.user.id}@applypilot.local`,
        fullName: firstString(metadata.full_name, metadata.name),
        phone: firstString(metadata.phone),
        avatarUrl: firstString(metadata.avatar_url),
        createdAt: data.user.created_at || null,
        authMethod: firstString(appMetadata.provider) || "email"
      };
    }
  }

  const devUser = await getDevAuthenticatedUser();

  if (devUser) return devUser;

  return null;
}

export function unauthorizedResponse() {
  return Response.json({ error: "Sign in before using ApplyPilot." }, { status: 401 });
}
