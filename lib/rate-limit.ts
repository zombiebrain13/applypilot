import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-server";

type RateLimitEntry = {
  count: number;
  resetAt: number;
};

export type RateLimitConfig = {
  key: string;
  limit: number;
  windowMs: number;
};

export type RateLimitResult = {
  allowed: boolean;
  retryAfter: number;
};

export const RATE_LIMITS = {
  profileAnalysis: { limit: 5, windowMs: 10 * 60 * 1000 },
  portfolioAnalysis: { limit: 5, windowMs: 10 * 60 * 1000 },
  jobSearch: { limit: 10, windowMs: 10 * 60 * 1000 },
  applicationGeneration: { limit: 5, windowMs: 10 * 60 * 1000 },
  autoApply: { limit: 3, windowMs: 10 * 60 * 1000 },
  billing: { limit: 5, windowMs: 10 * 60 * 1000 },
  general: { limit: 30, windowMs: 60 * 1000 }
} as const;

const buckets = new Map<string, RateLimitEntry>();

// In-memory rate limiting is not production-grade on Vercel/serverless because
// instances do not share memory. Replace with Upstash Redis or an external
// store before heavy production traffic.
export function checkRateLimit({ key, limit, windowMs }: RateLimitConfig): RateLimitResult {
  const now = Date.now();
  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfter: 0 };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000))
    };
  }

  existing.count += 1;
  buckets.set(key, existing);
  return { allowed: true, retryAfter: 0 };
}

function getClientIp(request: Request) {
  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  return forwardedFor || realIp || "unknown";
}

async function getRateLimitIdentity(request: Request) {
  const user = await getAuthenticatedUser(request);
  return user ? `user:${user.id}` : `ip:${getClientIp(request)}`;
}

export async function enforceRateLimit(
  request: Request,
  options: {
    namespace: string;
    limit: number;
    windowMs: number;
  }
) {
  const identity = await getRateLimitIdentity(request);
  const result = checkRateLimit({
    key: `${options.namespace}:${identity}`,
    limit: options.limit,
    windowMs: options.windowMs
  });

  if (result.allowed) return null;

  return NextResponse.json(
    {
      error: "Too many requests. Please wait and try again.",
      retryAfter: result.retryAfter
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfter)
      }
    }
  );
}
