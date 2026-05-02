import { detectAutoApplyMode } from "@/lib/auto-apply-engine";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { ApplicationKit, LiveJobResult, LiveJobStatus } from "@/lib/types";

export type SavedApplicationContext = {
  applicationId: string;
  jobId: string;
  jobRow: {
    id: string;
    company: string;
    role: string;
    location: string | null;
    source: string | null;
    job_link: string | null;
    description: string;
    score: number;
    readiness: string;
    strengths?: string[];
    gaps?: string[];
  };
};

type EnsureSavedApplicationOptions = {
  persistApplicationKit?: boolean;
};

function statusForSavedApplication(job: LiveJobResult): LiveJobStatus {
  if (job.matchScore >= 85) return "auto_apply_ready";
  return "manual_review_required";
}

function kitToJson(kit: ApplicationKit) {
  return {
    resumeBullets: kit.resumeBullets || [],
    coverLetter: kit.coverLetter || "",
    recruiterMessage: kit.recruiterMessage || "",
    applicationAnswers: kit.applicationAnswers || [],
    checklist: kit.checklist || []
  };
}

export async function ensureSavedApplication(
  job: LiveJobResult,
  userId: string,
  options: EnsureSavedApplicationOptions = {}
): Promise<SavedApplicationContext> {
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    throw new Error("Supabase admin client is not configured.");
  }

  const persistApplicationKit = options.persistApplicationKit !== false;
  const jobUrl = job.jobUrl.trim();
  const company = job.company.trim() || "Unknown company";
  const role = job.title.trim() || "Untitled role";
  const source = job.source.trim() || "unknown";
  const applicationMode = detectAutoApplyMode(jobUrl, source);
  const status = statusForSavedApplication(job);
  const readiness = job.matchScore >= 85 ? "Ready to Apply" : "Manual Review Required";
  const applicationKit = kitToJson(job.applicationKit);

  if (!jobUrl) {
    throw new Error("Job link unavailable from provider.");
  }

  const { data: existingJob, error: existingJobError } = await supabase
    .from("jobs")
    .select("*")
    .eq("user_id", userId)
    .eq("job_link", jobUrl)
    .maybeSingle();

  if (existingJobError) {
    throw existingJobError;
  }

  const baseJobPayload = {
    user_id: userId,
    company,
    role,
    location: job.location || null,
    source,
    job_link: jobUrl,
    description: job.description || job.fitReason || "Live job result",
    score: Math.max(0, Math.min(100, Math.round(job.matchScore || 0))),
    readiness
  };
  const jobPayload = persistApplicationKit ? {
    ...baseJobPayload,
    short_pitch: job.applicationKit.recruiterMessage || job.fitReason || "",
    cover_letter: job.applicationKit.coverLetter || "",
    application_answer: (job.applicationKit.applicationAnswers || []).join("\n\n"),
    strengths: job.roleMatch ? [job.roleMatch] : [],
    gaps: job.gaps || []
  } : baseJobPayload;

  const { data: savedJob, error: savedJobError } = existingJob?.id
    ? await supabase
        .from("jobs")
        .update(jobPayload)
        .eq("id", existingJob.id)
        .eq("user_id", userId)
        .select("*")
        .single()
    : await supabase
        .from("jobs")
        .insert(jobPayload)
        .select("*")
        .single();

  if (savedJobError || !savedJob) {
    throw savedJobError || new Error("Could not save this job.");
  }

  const baseApplicationPayload = {
    user_id: userId,
    job_id: savedJob.id,
    company,
    role,
    location: job.location || null,
    source,
    job_link: jobUrl,
    score: Math.max(0, Math.min(100, Math.round(job.matchScore || 0))),
    status,
    application_mode: applicationMode,
    fit_reason: job.fitReason || "",
    gaps: job.gaps || []
  };
  const applicationPayload = persistApplicationKit ? {
    ...baseApplicationPayload,
    application_kit: applicationKit
  } : baseApplicationPayload;

  const { data: existingApplication, error: existingApplicationError } = await supabase
    .from("applications")
    .select("id")
    .eq("user_id", userId)
    .eq("job_link", jobUrl)
    .maybeSingle();

  if (existingApplicationError) {
    throw existingApplicationError;
  }

  const { data: savedApplication, error: applicationError } = existingApplication?.id
    ? await supabase
        .from("applications")
        .update(applicationPayload)
        .eq("id", existingApplication.id)
        .eq("user_id", userId)
        .select("id")
        .single()
    : await supabase
        .from("applications")
        .insert(applicationPayload)
        .select("id")
        .single();

  if (applicationError || !savedApplication) {
    throw applicationError || new Error("Could not save this application.");
  }

  return {
    applicationId: savedApplication.id,
    jobId: savedJob.id,
    jobRow: savedJob
  };
}

export async function hasExistingApplicationKit(userId: string, jobUrl: string) {
  const supabase = getSupabaseAdminClient();

  if (!supabase || !jobUrl.trim()) return false;

  const { data, error } = await supabase
    .from("applications")
    .select("application_kit")
    .eq("user_id", userId)
    .eq("job_link", jobUrl.trim())
    .maybeSingle();

  if (error) {
    throw error;
  }

  const kit = data?.application_kit as Partial<ApplicationKit> | null | undefined;
  return Boolean(
    kit
    && (
      (Array.isArray(kit.resumeBullets) && kit.resumeBullets.length)
      || kit.coverLetter
      || kit.recruiterMessage
      || (Array.isArray(kit.applicationAnswers) && kit.applicationAnswers.length)
    )
  );
}

export async function updateSavedApplicationStatus(applicationId: string, userId: string, status: LiveJobStatus) {
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    throw new Error("Supabase admin client is not configured.");
  }

  const { error } = await supabase
    .from("applications")
    .update({ status })
    .eq("id", applicationId)
    .eq("user_id", userId);

  if (error) {
    throw error;
  }
}
