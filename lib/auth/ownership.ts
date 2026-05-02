import { getSupabaseAdminClient } from "@/lib/supabase";

export class OwnershipError extends Error {
  status = 404;

  constructor(message = "Resource not found or access denied.") {
    super(message);
    this.name = "OwnershipError";
  }
}

type OwnedResourceName =
  | "application"
  | "profile"
  | "wallet"
  | "tracker"
  | "payment"
  | "saved_job";

function getAdminClient() {
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    throw new OwnershipError("Supabase admin client is not configured.");
  }

  return supabase;
}

function logOwnershipFailure(route: OwnedResourceName, userId: string, resourceId: string) {
  console.warn("Ownership check failed", { route, userId, resourceId });
}

async function requireOwnedRow<T>(
  table: string,
  resourceName: OwnedResourceName,
  resourceId: string,
  userId: string,
  idColumn = "id"
): Promise<T> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from(table)
    .select("*")
    .eq(idColumn, resourceId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !data) {
    logOwnershipFailure(resourceName, userId, resourceId);
    throw new OwnershipError();
  }

  return data as T;
}

export async function requireOwnedApplication<T = unknown>(applicationId: string, userId: string) {
  return requireOwnedRow<T>("applications", "application", applicationId, userId);
}

export async function requireOwnedProfile<T = unknown>(profileId: string, userId: string) {
  return requireOwnedRow<T>("profiles", "profile", profileId, userId);
}

export async function requireOwnedWallet<T = unknown>(userId: string) {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("credit_wallets")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !data) {
    logOwnershipFailure("wallet", userId, userId);
    throw new OwnershipError();
  }

  return data as T;
}

export async function requireOwnedTrackerEntry<T = unknown>(entryId: string, userId: string) {
  return requireOwnedRow<T>("applications", "tracker", entryId, userId);
}

export async function requireOwnedPayment<T = unknown>(paymentId: string, userId: string) {
  return requireOwnedRow<T>("payments", "payment", paymentId, userId);
}

export async function requireOwnedSavedJob<T = unknown>(jobId: string, userId: string) {
  return requireOwnedRow<T>("jobs", "saved_job", jobId, userId);
}

export function isOwnershipError(error: unknown): error is OwnershipError {
  return error instanceof OwnershipError;
}

export function ownershipErrorResponse() {
  return Response.json({ error: "Resource not found or access denied." }, { status: 404 });
}
