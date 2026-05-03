import { cookies } from "next/headers";
import { DEV_TEST_USER_ID } from "@/lib/demo-data";

export const DEV_AUTH_COOKIE = "applypilot_dev_auth";
const DEV_CREDITS_COOKIE = "applypilot_dev_credits";
const DEV_AUTH_COOKIE_VALUE = "test-user";
const DEV_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

type DevCreditWallet = {
  freeCreditsGranted: boolean;
  freeCreditsUsed: number;
  paidCredits: number;
  totalCredits: number;
};

type MaybeDevUser = {
  id?: string | null;
  authMethod?: string | null;
};

export function isProductionRuntime() {
  return process.env.NODE_ENV === "production";
}

export function isDevAuthBypassEnabled() {
  return !isProductionRuntime()
    && process.env.NODE_ENV === "development"
    && process.env.ENABLE_DEV_AUTH_BYPASS === "true";
}

export function isDevelopmentTestUser(user?: MaybeDevUser | null) {
  return Boolean(
    isDevAuthBypassEnabled()
    && user?.id === DEV_TEST_USER_ID
    && user?.authMethod === "development"
  );
}

export async function getDevAuthenticatedUser() {
  if (!isDevAuthBypassEnabled()) return null;

  const cookieStore = await cookies();
  const cookieValue = cookieStore.get(DEV_AUTH_COOKIE)?.value;

  if (cookieValue !== DEV_AUTH_COOKIE_VALUE) return null;

  return {
    id: DEV_TEST_USER_ID,
    email: "test@applypilot.local",
    fullName: "Test User",
    phone: null,
    currentLocation: null,
    portfolioUrl: null,
    linkedinUrl: null,
    githubUrl: null,
    preferredLocations: null,
    remotePreference: null,
    avatarUrl: null,
    createdAt: null,
    authMethod: "development"
  };
}

export async function setDevAuthCookie() {
  if (!isDevAuthBypassEnabled()) return false;

  const cookieStore = await cookies();
  cookieStore.set(DEV_AUTH_COOKIE, DEV_AUTH_COOKIE_VALUE, {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
    maxAge: 60 * 60 * 8
  });

  return true;
}

export async function clearDevAuthCookies() {
  const cookieStore = await cookies();
  cookieStore.delete(DEV_AUTH_COOKIE);
  cookieStore.delete(DEV_CREDITS_COOKIE);
}

function defaultDevWallet(): DevCreditWallet {
  return {
    freeCreditsGranted: false,
    freeCreditsUsed: 0,
    paidCredits: 0,
    totalCredits: 0
  };
}

function parseDevWallet(value: string | undefined) {
  if (!value) return null;

  try {
    const wallet = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<DevCreditWallet>;
    return {
      freeCreditsGranted: Boolean(wallet.freeCreditsGranted),
      freeCreditsUsed: Math.max(0, Number(wallet.freeCreditsUsed || 0)),
      paidCredits: Math.max(0, Number(wallet.paidCredits || 0)),
      totalCredits: Math.max(0, Number(wallet.totalCredits || 0))
    };
  } catch {
    return null;
  }
}

async function saveDevWallet(wallet: DevCreditWallet) {
  const cookieStore = await cookies();
  cookieStore.set(DEV_CREDITS_COOKIE, Buffer.from(JSON.stringify(wallet)).toString("base64url"), {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
    maxAge: DEV_COOKIE_MAX_AGE
  });
}

export async function getDevCreditWallet(userId: string) {
  if (!isDevAuthBypassEnabled() || userId !== DEV_TEST_USER_ID) return null;

  const cookieStore = await cookies();
  const existing = parseDevWallet(cookieStore.get(DEV_CREDITS_COOKIE)?.value) || defaultDevWallet();

  if (!cookieStore.get(DEV_CREDITS_COOKIE)?.value) {
    await saveDevWallet(existing);
  }

  return {
    configured: true,
    userId,
    freeCreditsGranted: existing.freeCreditsGranted,
    freeCreditsUsed: existing.freeCreditsUsed,
    paidCredits: existing.paidCredits,
    totalCredits: existing.totalCredits,
    paymentStatus: "ready" as const,
    walletType: "development" as const,
    creditLabel: "Test credit" as const,
    isDevTestAccount: true as const
  };
}

export async function consumeDevApplicationCredits(userId: string, amount: number) {
  const current = await getDevCreditWallet(userId);

  if (!current) return null;
  if (current.totalCredits < amount) return { ok: false, credits: current };

  const freeRemaining = current.freeCreditsGranted ? Math.max(0, 1 - current.freeCreditsUsed) : 0;
  const freeToUse = Math.min(amount, freeRemaining);
  const paidToUse = Math.max(0, amount - freeToUse);
  const nextWallet = {
    freeCreditsGranted: true,
    freeCreditsUsed: Math.min(1, current.freeCreditsUsed + freeToUse),
    paidCredits: Math.max(0, current.paidCredits - paidToUse),
    totalCredits: Math.max(0, current.totalCredits - amount)
  };

  await saveDevWallet(nextWallet);

  return {
    ok: true,
    credits: {
      configured: true,
      userId,
      ...nextWallet,
      paymentStatus: "ready" as const,
      walletType: "development" as const,
      creditLabel: "Test credit" as const,
      isDevTestAccount: true as const
    }
  };
}

export async function addDevTestCredit(userId: string) {
  if (!isDevAuthBypassEnabled() || userId !== DEV_TEST_USER_ID) return null;

  const current = await getDevCreditWallet(userId);
  if (!current) return null;

  const nextWallet = {
    freeCreditsGranted: current.freeCreditsGranted,
    freeCreditsUsed: current.freeCreditsUsed,
    paidCredits: current.paidCredits + 1,
    totalCredits: current.totalCredits + 1
  };

  await saveDevWallet(nextWallet);

  return {
    configured: true,
    userId,
    ...nextWallet,
    paymentStatus: "ready" as const,
    walletType: "development" as const,
    creditLabel: "Test credit" as const,
    isDevTestAccount: true as const
  };
}
