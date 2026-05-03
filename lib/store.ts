import { revalidatePath } from "next/cache";
import { requireOwnedSavedJob } from "@/lib/auth/ownership";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { consumeDevApplicationCredits, getDevCreditWallet, isDevelopmentTestUser } from "@/lib/dev-auth";
import { DEMO_USER_ID, DEV_TEST_USER_ID, demoMatch, demoMetrics, demoProfile } from "@/lib/demo-data";
import {
  ApplicationDraft,
  ApplicationTracker,
  CandidateProfile,
  JobPreference,
  MatchArtifacts,
  ProfileAnalysis,
  SavedJob
} from "@/lib/types";

type JobRecord = {
  id: string;
  user_id: string;
  company: string;
  role: string;
  job_link: string | null;
  description: string;
  score: number;
  readiness: string;
  short_pitch: string;
  cover_letter: string;
  application_answer: string;
  strengths: string[];
  gaps: string[];
  created_at: string;
};

type ProfileRecord = {
  id: string;
  user_id: string;
  portfolio_url: string;
  summary: string;
  skills: string[];
  tools: string[];
  experience_type: string;
  portfolio_category: string;
  target_roles: string[];
  created_at: string;
  updated_at: string;
};

type AuthUserInput = { id: string; email?: string; fullName?: string | null };
type AuthUserInputWithMethod = AuthUserInput & { authMethod?: string | null };

type PaymentRecord = {
  id: string;
  user_id: string;
  plan_name: string;
  amount: number;
  credits_added: number;
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  status: string;
};

export type CreditSummary = {
  configured: boolean;
  userId: string;
  freeCreditsGranted: boolean;
  freeCreditsUsed: number;
  paidCredits: number;
  totalCredits: number;
  paymentStatus: "not_configured" | "ready";
  walletType?: "supabase" | "development";
  creditLabel?: "Free credit" | "Test credit";
  isDevTestAccount?: boolean;
};

export async function getCurrentUserId() {
  return process.env.NODE_ENV === "development" ? DEMO_USER_ID : "";
}

function emptyCreditSummary(userId: string): CreditSummary {
  return {
    configured: false,
    userId,
    freeCreditsGranted: false,
    freeCreditsUsed: 0,
    paidCredits: 0,
    totalCredits: 0,
    paymentStatus: "not_configured"
  };
}

function isMissingSupabaseResourceError(error: unknown) {
  const supabaseError = error as { code?: string; message?: string } | null;
  const message = supabaseError?.message || "";

  return (
    supabaseError?.code === "PGRST205" ||
    supabaseError?.code === "PGRST204" ||
    /Could not find the table|schema cache|Could not find the function/i.test(message)
  );
}

function unsavedProfileRecord(userId: string, portfolioUrl: string, profile: ProfileAnalysis): ProfileRecord {
  const now = new Date().toISOString();

  return {
    id: "unsaved-profile",
    user_id: userId,
    portfolio_url: portfolioUrl,
    summary: profile.summary,
    skills: profile.skills,
    tools: profile.tools,
    experience_type: profile.experienceType,
    portfolio_category: profile.portfolioCategory,
    target_roles: profile.targetRoles,
    created_at: now,
    updated_at: now
  };
}

async function readCreditSummary(
  supabase: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
  userId: string
): Promise<CreditSummary> {
  const { data: wallet, error: walletError } = await supabase
    .from("credit_wallets")
    .select("free_credits_granted, free_credits_used, paid_credits, total_credits")
    .eq("user_id", userId)
    .maybeSingle();

  if (walletError && isMissingSupabaseResourceError(walletError)) {
    console.warn("[store/readCreditSummary] Credit wallet tables are unavailable.", {
      code: walletError.code
    });
    return emptyCreditSummary(userId);
  }

  if (walletError) {
    throw walletError;
  }

  if (wallet) {
    return {
      configured: true,
      userId,
      freeCreditsGranted: Boolean(wallet.free_credits_granted),
      freeCreditsUsed: Number(wallet.free_credits_used || 0),
      paidCredits: Number(wallet.paid_credits || 0),
      totalCredits: Number(wallet.total_credits || 0),
      paymentStatus: "ready",
      walletType: "supabase",
      creditLabel: "Free credit"
    };
  }

  const { data, error: userError } = await supabase
    .from("users")
    .select("free_credits_granted, free_credits_used, paid_credits, application_credits")
    .eq("id", userId)
    .maybeSingle();

  if (userError && isMissingSupabaseResourceError(userError)) {
    console.warn("[store/readCreditSummary] Users table is unavailable.", {
      code: userError.code
    });
    return emptyCreditSummary(userId);
  }

  if (userError) {
    throw userError;
  }

  return {
    configured: true,
    userId,
    freeCreditsGranted: Boolean(data?.free_credits_granted),
    freeCreditsUsed: Number(data?.free_credits_used || 0),
    paidCredits: Number(data?.paid_credits || 0),
    totalCredits: Number(data?.application_credits || 0),
    paymentStatus: "ready",
    walletType: "supabase",
    creditLabel: "Free credit"
  };
}

async function ensureUserCreditAccount(user?: AuthUserInputWithMethod) {
  const userId = user?.id || await getCurrentUserId();

  if (isDevelopmentTestUser(user)) {
    const devWallet = await getDevCreditWallet(userId);
    return { supabase: null, userId, credits: devWallet || emptyCreditSummary(userId) };
  }

  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    const devWallet = userId === DEV_TEST_USER_ID ? await getDevCreditWallet(userId) : null;
    return { supabase: null, userId, credits: devWallet || emptyCreditSummary(userId) };
  }

  const { error: userUpsertError } = await supabase.from("users").upsert(
    {
      id: userId,
      email: user?.email || (userId === DEMO_USER_ID ? "demo@applypilot.app" : `${userId}@applypilot.local`),
      full_name: user?.fullName || (userId === DEMO_USER_ID ? "Demo User" : null)
    },
    { onConflict: "id" }
  );

  if (userUpsertError && isMissingSupabaseResourceError(userUpsertError)) {
    return { supabase, userId, credits: emptyCreditSummary(userId) };
  }

  if (userUpsertError) {
    throw userUpsertError;
  }

  const { error: grantError } = await supabase.rpc("grant_free_credit_once", { p_user_id: userId });

  if (grantError && isMissingSupabaseResourceError(grantError)) {
    console.warn("[store/ensureUserCreditAccount] Free credit RPC is unavailable. Database setup is incomplete.", {
      code: grantError.code
    });
    return { supabase, userId, credits: emptyCreditSummary(userId) };
  }

  if (grantError) {
    throw grantError;
  }

  return {
    supabase,
    userId,
    credits: await readCreditSummary(supabase, userId)
  };
}

export async function getCreditBalance(user?: AuthUserInputWithMethod): Promise<CreditSummary> {
  const { credits } = await ensureUserCreditAccount(user);
  return credits;
}

export async function consumeApplicationCredits(
  amount: number,
  reason: string,
  user?: AuthUserInputWithMethod,
  idempotencyKey?: string
) {
  const creditsToUse = Math.max(1, Math.floor(amount || 1));
  const { supabase, userId, credits } = await ensureUserCreditAccount(user);

  if (!supabase) {
    const devResult = userId === DEV_TEST_USER_ID ? await consumeDevApplicationCredits(userId, creditsToUse) : null;

    if (devResult?.ok) {
      return {
        ok: true,
        message: `${creditsToUse} application credit${creditsToUse === 1 ? "" : "s"} used.`,
        credits: devResult.credits
      };
    }

    return {
      ok: false,
      message: devResult ? "You’ve used your free application. Buy credits to apply with prepared kits." : "Credit wallet setup requires Supabase secret key.",
      credits: devResult?.credits || credits
    };
  }

  const { data, error } = await supabase.rpc("consume_application_credit", {
    target_user_id: userId,
    credits_to_use: creditsToUse,
    transaction_reason: reason,
    transaction_idempotency_key: idempotencyKey || null
  });

  if (error) {
    if (isMissingSupabaseResourceError(error)) {
      console.warn("[store/consumeApplicationCredits] Credit RPC is unavailable. Database setup is incomplete.", {
        code: error.code
      });

      return {
        ok: false,
        message: "Credit wallet setup requires Supabase database setup.",
        credits
      };
    }

    return {
      ok: false,
      message: error.message || "Could not use application credit.",
      credits
    };
  }

  const result = Array.isArray(data) ? data[0] : data;

  if (!result?.success) {
    const fresh = await getCreditBalance(user);
    return {
      ok: false,
      message: "You’ve used your free application. Buy credits to apply with prepared kits.",
      credits: fresh
    };
  }

  const fresh = await getCreditBalance(user);
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/payment");
  revalidatePath("/dashboard/tracker");

  return {
    ok: true,
    message: result.idempotent
      ? "Application flow already unlocked. No extra credit used."
      : `${creditsToUse} application credit${creditsToUse === 1 ? "" : "s"} used.`,
    credits: fresh
  };
}

export async function saveProfile(
  portfolioUrl: string,
  profile: ProfileAnalysis,
  user?: AuthUserInputWithMethod
) {
  if (isDevelopmentTestUser(user)) {
    return unsavedProfileRecord(user!.id, portfolioUrl, profile);
  }

  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    const userId = user?.id || await getCurrentUserId() || "unsaved-user";
    return unsavedProfileRecord(userId, portfolioUrl, profile);
  }

  const userId = user?.id || await getCurrentUserId();

  if (user) {
    const { error: userUpsertError } = await supabase.from("users").upsert(
      {
        id: user.id,
        email: user.email || `${user.id}@applypilot.local`,
        full_name: user.fullName || null
      },
      { onConflict: "id" }
    );

    if (userUpsertError && !isMissingSupabaseResourceError(userUpsertError)) {
      throw userUpsertError;
    }

    const { error: grantError } = await supabase.rpc("grant_free_credit_once", { p_user_id: user.id });

    if (grantError && !isMissingSupabaseResourceError(grantError)) {
      throw grantError;
    }
  }

  const { data, error } = await supabase
    .from("profiles")
    .upsert(
      {
        user_id: userId,
        portfolio_url: portfolioUrl,
        summary: profile.summary,
        skills: profile.skills,
        tools: profile.tools,
        experience_type: profile.experienceType,
        portfolio_category: profile.portfolioCategory,
        target_roles: profile.targetRoles
      },
      { onConflict: "user_id" }
    )
    .select()
    .single();

  if (error) {
    if (isMissingSupabaseResourceError(error)) {
      console.warn("[store/saveProfile] Profiles table is unavailable. Returning unsaved analysis.", {
        code: error.code
      });
      return unsavedProfileRecord(userId, portfolioUrl, profile);
    }

    throw error;
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/portfolio");
  return data;
}

export async function getProfile(user?: AuthUserInputWithMethod): Promise<ProfileRecord | null> {
  if (isDevelopmentTestUser(user)) {
    return null;
  }

  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    if (process.env.NODE_ENV !== "development") return null;

    return {
      id: "demo-profile",
      user_id: DEMO_USER_ID,
      portfolio_url: "https://portfolio.example.com",
      summary: demoProfile.summary,
      skills: demoProfile.skills,
      tools: demoProfile.tools,
      experience_type: demoProfile.experienceType,
      portfolio_category: demoProfile.portfolioCategory,
      target_roles: demoProfile.targetRoles,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
  }

  const userId = user?.id || await getCurrentUserId();
  const { data, error } = await supabase.from("profiles").select("*").eq("user_id", userId).maybeSingle();

  if (error) {
    if (isMissingSupabaseResourceError(error)) {
      console.warn("[store/getProfile] Profiles table is unavailable. Returning empty profile state.", {
        code: error.code
      });
      return null;
    }

    throw error;
  }

  return data;
}

export async function getCandidateProfile(): Promise<CandidateProfile | null> {
  const profile = await getProfile();

  if (!profile) return null;

  return {
    id: profile.id,
    source: profile.portfolio_url.toLowerCase().startsWith("cv upload") ? "cv" : "portfolio",
    sourceUrl: profile.portfolio_url,
    positioningLine: profile.summary.split("\n")[0] || profile.portfolio_category,
    summary: profile.summary,
    skills: profile.skills,
    tools: profile.tools,
    bestFitRoles: profile.target_roles,
    experienceLevel: profile.experience_type
  };
}

export async function getJobPreference(): Promise<JobPreference> {
  return {
    id: "demo-preference",
    jobTitle: "Product Engineer, Video Producer, or Creative Technologist",
    location: "India, UAE, Europe, or remote",
    remote: "Remote or hybrid preferred",
    experienceLevel: "Mid to senior",
    salary: "Market-aligned, open by role",
    jobType: "Full-time, contract, or high-quality freelance"
  };
}

export async function getSavedJobs(): Promise<SavedJob[]> {
  const jobs = await getJobs();

  return jobs.map((job) => ({
      id: job.id,
      company: job.company,
      role: job.role,
      location: "Remote",
      source: job.job_link?.includes("linkedin")
        ? "linkedin"
        : job.job_link?.includes("indeed")
          ? "indeed"
          : "supported",
      jobUrl: job.job_link || "",
      matchScore: job.score,
      status: job.readiness === "Ready to Apply" ? "ready_to_apply" : "manual_submit_required"
    }) as SavedJob);
}

export async function getApplicationDrafts(): Promise<ApplicationDraft[]> {
  const savedJobs = await getSavedJobs();

  return savedJobs.slice(0, 3).map((job) => ({
    id: `draft-${job.id}`,
    jobId: job.id,
    company: job.company,
    role: job.role,
    jobUrl: job.jobUrl,
    status: job.source === "supported" ? "ready_to_apply" : "manual_submit_required",
    resumeBullets: [
      `Tailored profile to ${job.role} with emphasis on the strongest matching skills.`,
      `Prepared role-specific proof points for ${job.company} based on the candidate profile.`,
      `Mapped portfolio/CV evidence to the job requirements without inventing claims.`
    ],
    coverLetter:
      `Hi ${job.company} team,\n\nI’m interested in the ${job.role} role because it matches the role evidence already captured in my ApplyPilot profile. I would use the strongest matching skills, tools, and portfolio proof points to tailor the final application before submitting.\n\nThis draft is ready for review, with any platform-specific answers still checked manually.`,
    recruiterMessage:
      `Hi ${job.company} team, I’m interested in the ${job.role} role. I’ve prepared a tailored application kit from my profile and can share the most relevant proof points.`,
    applicationAnswers: [
      "Why are you a fit? My profile shows overlap with the core role requirements, and I would review the exact tools, experience, and portfolio evidence before submission.",
      "Why this role? It matches my target role, preferred work style, and current experience level."
    ],
    autoSubmitMode: job.source === "supported" ? "supported_auto_fill" : "manual_submit_required"
  }));
}

export async function getApplicationTrackers(): Promise<ApplicationTracker[]> {
  const drafts = await getApplicationDrafts();

  return drafts.map((draft) => ({
    id: `tracker-${draft.id}`,
    company: draft.company,
    role: draft.role,
    jobUrl: draft.jobUrl,
    matchScore: draft.autoSubmitMode === "manual_submit_required" ? 82 : 78,
    status: draft.autoSubmitMode === "manual_submit_required" ? "manual_submit_required" : "ready_to_apply",
    appliedAt: new Date().toISOString(),
    notes:
      draft.autoSubmitMode === "manual_submit_required"
        ? "Restricted platform. Open the job page and use the copy-ready application kit."
        : "Auto Apply is available only when a tested submit adapter supports this source."
  }));
}

export async function saveJob(input: {
  company: string;
  role: string;
  jobLink?: string;
  description: string;
  match: MatchArtifacts;
}, user?: AuthUserInput) {
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    return {
      id: "local-job",
      company: input.company,
      role: input.role,
      score: input.match.score,
      readiness: input.match.readiness
    };
  }

  const userId = user?.id || await getCurrentUserId();
  const { data, error } = await supabase
    .from("jobs")
    .insert({
      user_id: userId,
      company: input.company,
      role: input.role,
      job_link: input.jobLink || null,
      description: input.description,
      score: input.match.score,
      readiness: input.match.readiness,
      short_pitch: input.match.shortPitch,
      cover_letter: input.match.coverLetter,
      application_answer: input.match.applicationAnswer,
      strengths: input.match.strengths,
      gaps: input.match.gaps
    })
    .select()
    .single();

  if (error) throw error;
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/apply-batch");
  revalidatePath("/dashboard/tracker");
  return data;
}

export async function getJobs(user?: AuthUserInput) {
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    return [] as JobRecord[];
  }

  const userId = user?.id || await getCurrentUserId();
  const { data } = await supabase
    .from("jobs")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  return (data || []) as JobRecord[];
}

export async function getJob(id: string, user?: AuthUserInput) {
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    return (await getJobs())[0];
  }

  const userId = user?.id || await getCurrentUserId();
  return requireOwnedSavedJob<JobRecord>(id, userId);
}

export async function createApplications(jobIds: string[], user?: AuthUserInput) {
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    return;
  }

  const userId = user?.id || await getCurrentUserId();
  const jobs = await getJobs(user);
  const selected = jobs.filter((job) => jobIds.includes(job.id));

  if (!selected.length) return;

  const { error } = await supabase.from("applications").upsert(
    selected.map((job) => ({
      user_id: userId,
      job_id: job.id,
      company: job.company,
      role: job.role,
      job_link: job.job_link,
      score: job.score,
      status: "manual_submit_required",
      applied_at: new Date().toISOString()
    })),
    { onConflict: "user_id,job_link", ignoreDuplicates: true }
  );

  if (error) throw error;
  revalidatePath("/dashboard/tracker");
}

export async function getApplications(user?: AuthUserInput) {
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    return [];
  }

  const userId = user?.id || await getCurrentUserId();
  const { data } = await supabase
    .from("applications")
    .select("*")
    .eq("user_id", userId)
    .order("applied_at", { ascending: false });

  return data || [];
}

export async function recordPayment(
  plan: { name: string; amount: number; credits: number },
  gatewayId?: string,
  user?: AuthUserInput,
  gatewayOrderId?: string
) {
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/payment");
    return;
  }

  const userId = user?.id || await getCurrentUserId();

  if (gatewayId) {
    const { data: existingPayment } = await supabase
      .from("payments")
      .select("id")
      .eq("gateway_payment_id", gatewayId)
      .eq("user_id", userId)
      .maybeSingle();

    if (existingPayment) {
      revalidatePath("/dashboard");
      revalidatePath("/dashboard/payment");
      return;
    }
  }

  if (gatewayOrderId) {
    const { data: existingOrder } = await supabase
      .from("payments")
      .select("id")
      .eq("gateway_order_id", gatewayOrderId)
      .eq("user_id", userId)
      .maybeSingle();

    if (existingOrder) {
      await supabase
        .from("payments")
        .update({
          gateway_payment_id: gatewayId || null,
          status: "captured"
        })
        .eq("id", existingOrder.id)
        .eq("user_id", userId);
    } else {
      await supabase.from("payments").insert({
        user_id: userId,
        plan_name: plan.name,
        amount: plan.amount,
        credits_added: plan.credits,
        gateway_order_id: gatewayOrderId,
        gateway_payment_id: gatewayId || null,
        status: "captured"
      });
    }
  } else {
    await supabase.from("payments").insert({
      user_id: userId,
      plan_name: plan.name,
      amount: plan.amount,
      credits_added: plan.credits,
      gateway_order_id: null,
      gateway_payment_id: gatewayId || null,
      status: "captured"
    });
  }

  await ensureUserCreditAccount(user);
  const paymentReference = gatewayId || gatewayOrderId || `missing_gateway:${userId}:${plan.name}`;
  const { error: creditError } = await supabase.rpc("add_paid_credits_once", {
    p_user_id: userId,
    p_payment_id: paymentReference,
    p_credits: plan.credits,
    p_idempotency_key: gatewayId
      ? `payment:${gatewayId}`
      : gatewayOrderId
        ? `payment_order:${gatewayOrderId}`
        : `payment_missing_gateway:${userId}:${plan.name}`
  });

  if (creditError) {
    throw creditError;
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/payment");
}

export async function createPendingPaymentOrder(
  plan: { id: string; name: string; amount: number; credits: number },
  gatewayOrderId: string,
  user: AuthUserInput
) {
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    throw new Error("Payments are not configured yet.");
  }

  const { data: existingOrder } = await supabase
    .from("payments")
    .select("id")
    .eq("gateway_order_id", gatewayOrderId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (existingOrder) return;

  await supabase.from("payments").insert({
    user_id: user.id,
    plan_name: plan.name,
    amount: plan.amount,
    credits_added: plan.credits,
    gateway_order_id: gatewayOrderId,
    gateway_payment_id: null,
    status: "created"
  });
}

export async function getOwnedPaymentByGatewayOrder(
  gatewayOrderId: string,
  userId: string
): Promise<PaymentRecord | null> {
  const supabase = getSupabaseAdminClient();

  if (!supabase) return null;

  const { data, error } = await supabase
    .from("payments")
    .select("*")
    .eq("gateway_order_id", gatewayOrderId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !data) {
    console.warn("Ownership check failed", {
      route: "payment",
      userId,
      resourceId: gatewayOrderId
    });
    return null;
  }

  return data as PaymentRecord;
}

export async function getDashboardMetrics() {
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    if (process.env.NODE_ENV !== "development") {
      return {
        jobsAnalyzed: 0,
        readyCount: 0,
        applicationsTracked: 0,
        creditsRemaining: 0
      };
    }

    return {
      ...demoMetrics,
      jobsAnalyzed: 0,
      readyCount: 0,
      applicationsTracked: 0
    };
  }

  const userId = await getCurrentUserId();
  const [{ count: jobsAnalyzed }, { count: readyCount }, { count: applicationsTracked }, profileRes] =
    await Promise.all([
      supabase.from("jobs").select("*", { count: "exact", head: true }).eq("user_id", userId),
      supabase.from("jobs").select("*", { count: "exact", head: true }).eq("user_id", userId).gte("score", 70),
      supabase.from("applications").select("*", { count: "exact", head: true }).eq("user_id", userId),
      supabase.from("users").select("application_credits").eq("id", userId).maybeSingle()
    ]);

  return {
    jobsAnalyzed: jobsAnalyzed || 0,
    readyCount: readyCount || 0,
    applicationsTracked: applicationsTracked || 0,
    creditsRemaining: profileRes.data?.application_credits || 0
  };
}
