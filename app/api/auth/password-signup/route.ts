import { NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/rate-limit";
import { unexpectedFieldsResponse, validateAllowedBody } from "@/lib/security/allowlist";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { getCreditBalance } from "@/lib/store";

export const runtime = "nodejs";

const ALLOWED_PASSWORD_SIGNUP_FIELDS = ["fullName", "email", "password", "confirmPassword"] as const;
const SIGNUP_RATE_LIMIT = { limit: 5, windowMs: 10 * 60 * 1000 };

function cleanString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function authErrorMessage(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("already") || normalized.includes("registered")) {
    return "This email already has an account. Use Sign In with its password.";
  }

  if (normalized.includes("rate limit")) {
    return "Too many signup attempts. Please wait and try again.";
  }

  return message || "Could not create account.";
}

export async function POST(request: Request) {
  try {
    const rateLimited = await enforceRateLimit(request, {
      namespace: "password-signup",
      ...SIGNUP_RATE_LIMIT
    });
    if (rateLimited) return rateLimited;

    const supabase = getSupabaseAdminClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Account creation is not configured yet. Supabase secret key is required." },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => ({}));
    validateAllowedBody(body, ALLOWED_PASSWORD_SIGNUP_FIELDS);

    const fullName = cleanString(body.fullName);
    const email = cleanString(body.email).toLowerCase();
    const password = cleanString(body.password);
    const confirmPassword = cleanString(body.confirmPassword);

    if (!fullName) {
      return NextResponse.json({ error: "Enter your full name." }, { status: 400 });
    }

    if (!email || !isValidEmail(email)) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }

    if (password.length < 6) {
      return NextResponse.json({ error: "Use a password with at least 6 characters." }, { status: 400 });
    }

    if (password !== confirmPassword) {
      return NextResponse.json({ error: "Passwords do not match." }, { status: 400 });
    }

    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        name: fullName
      }
    });

    if (error || !data.user) {
      return NextResponse.json(
        { error: authErrorMessage(error?.message || "Could not create account.") },
        { status: error?.message?.toLowerCase().includes("already") ? 409 : 400 }
      );
    }

    const credits = await getCreditBalance({
      id: data.user.id,
      email,
      fullName,
      authMethod: "email"
    });

    return NextResponse.json({
      user: {
        id: data.user.id,
        email,
        fullName
      },
      credits,
      message: "Account created. Signing you in..."
    }, { status: 201 });
  } catch (error) {
    const fieldsResponse = unexpectedFieldsResponse(error);
    if (fieldsResponse) return fieldsResponse;

    console.error("[auth/password-signup] Failed", error);
    return NextResponse.json({ error: "Could not create account right now." }, { status: 500 });
  }
}
