import { ApplicationDetails, ApplicationKit, ApplicationMode, LiveJobResult, LiveJobStatus } from "@/lib/types";
import { getAutoApplyAdapter } from "@/lib/auto-apply/adapters/registry";
import { DetectedFormField } from "@/lib/auto-apply/form-detection";
import {
  ApplyPlatform,
  AUTO_SUBMIT_PLATFORMS,
  defaultApplicationModeForPlatform,
  detectApplyPlatform,
  MANUAL_ONLY_PLATFORMS,
  platformDisplayName
} from "@/lib/auto-apply/platform-detection";

export { detectApplyPlatform, platformDisplayName };
export type { ApplyPlatform };

export type AutoApplyAction = "prepare" | "confirm_submit";

export type AutoApplyRequest = {
  action: AutoApplyAction;
  job: LiveJobResult;
  applicationDetails: ApplicationDetails;
  applicationKit: ApplicationKit;
  userApprovedSubmit?: boolean;
  resumeFile?: {
    name: string;
    base64: string;
    type?: string;
  };
};

export type AutoApplyResponse = {
  ok: boolean;
  platform: ApplyPlatform;
  applicationMode: ApplicationMode;
  status: LiveJobStatus;
  message: string;
  reviewRequired: boolean;
  reviewSummary?: {
    company: string;
    role: string;
    jobUrl: string;
    fullName: string;
    email: string;
    phone: string;
    cvAttached: string;
    coverLetter: string;
    answersFilled: string[];
  };
  detectedFields?: DetectedFormField[];
  missingFields?: string[];
  reason?: string;
};

export type AutoApplySupportResult = {
  platform: ApplyPlatform;
  applicationMode: ApplicationMode;
  canSubmit: boolean;
  canFill: boolean;
  reason: string;
  supported?: boolean;
  fields: DetectedFormField[];
  missingFields: string[];
  blockedBy: string[];
  actionUrl?: string;
  method?: string;
};

export function detectAutoApplyMode(jobUrl: string, source = ""): ApplicationMode {
  const platform = detectApplyPlatform(jobUrl, source);
  return defaultApplicationModeForPlatform(platform);
}

export async function detectAutoApplyModeWithAdapter(jobUrl: string, source = ""): Promise<ApplicationMode> {
  const platform = detectApplyPlatform(jobUrl, source);
  const adapter = getAutoApplyAdapter(jobUrl);

  if (platform === "unknown") return "unsupported";
  if (MANUAL_ONLY_PLATFORMS.includes(platform)) return "manual_submit_required";
  if (!adapter) return detectAutoApplyMode(jobUrl, source);

  try {
    const support = await adapter.detectFields(jobUrl);
    if (support.supported && support.canSubmit) return "supported_auto_apply";
    if (support.supported || support.canFill) return "browser_assisted_apply";
    return defaultApplicationModeForPlatform(platform);
  } catch {
    return defaultApplicationModeForPlatform(platform);
  }
}

export async function detectAutoApplySupport(jobUrl: string, source = ""): Promise<AutoApplySupportResult> {
  const platform = detectApplyPlatform(jobUrl, source);
  const adapter = getAutoApplyAdapter(jobUrl);

  if (platform === "unknown") {
    return {
      platform,
      applicationMode: "unsupported" as ApplicationMode,
      canSubmit: false,
      canFill: false,
      reason: "Apply URL is missing, invalid, or inaccessible.",
      fields: [],
      missingFields: [],
      blockedBy: []
    };
  }

  if (MANUAL_ONLY_PLATFORMS.includes(platform)) {
    return {
      platform,
      applicationMode: "manual_submit_required" as ApplicationMode,
      canSubmit: false,
      canFill: false,
      reason: `${platformDisplayName(platform)} is restricted unless an official safe integration is available.`,
      fields: [],
      missingFields: [],
      blockedBy: []
    };
  }

  if (!adapter) {
    return {
      platform,
      applicationMode: defaultApplicationModeForPlatform(platform),
      canSubmit: false,
      canFill: defaultApplicationModeForPlatform(platform) === "browser_assisted_apply",
      reason: "No adapter is registered for this source.",
      fields: [],
      missingFields: [],
      blockedBy: []
    };
  }

  const support = await adapter.detectFields(jobUrl);
  const applicationMode: ApplicationMode = support.canSubmit
    ? "supported_auto_apply"
    : support.supported || support.canFill
      ? "browser_assisted_apply"
      : AUTO_SUBMIT_PLATFORMS.includes(platform)
        ? "browser_assisted_apply"
        : "manual_submit_required";

  return {
    ...support,
    platform,
    applicationMode,
    canFill: Boolean(support.canFill || support.supported),
    canSubmit: Boolean(support.canSubmit),
    reason: support.reason,
    fields: support.fields || [],
    missingFields: support.missingFields || [],
    blockedBy: support.blockedBy || []
  };
}

export function buildReviewSummary(request: AutoApplyRequest): AutoApplyResponse["reviewSummary"] {
  return {
    company: request.job.company,
    role: request.job.title,
    jobUrl: request.job.jobUrl,
    fullName: request.applicationDetails.fullName,
    email: request.applicationDetails.email,
    phone: request.applicationDetails.phone,
    cvAttached: request.applicationDetails.cvFileName,
    coverLetter: request.applicationKit.coverLetter,
    answersFilled: request.applicationKit.applicationAnswers
  };
}

export async function runAutoApply(request: AutoApplyRequest): Promise<AutoApplyResponse> {
  const platform = detectApplyPlatform(request.job.jobUrl, request.job.source);
  const adapter = getAutoApplyAdapter(request.job.jobUrl);
  const support = await detectAutoApplySupport(request.job.jobUrl, request.job.source);
  const applicationMode: ApplicationMode = support.applicationMode;

  if (adapter && (applicationMode === "supported_auto_apply" || applicationMode === "browser_assisted_apply")) {
    return request.action === "confirm_submit"
      ? adapter.submit(request)
      : adapter.fillApplication(request);
  }

  if (applicationMode === "unsupported") {
    return {
      ok: false,
      platform,
      applicationMode,
      status: "unsupported",
      reviewRequired: false,
      reason: support.reason,
      message: "This job source is unsupported. Submit manually if the provider gives a usable link."
    };
  }

  if (applicationMode === "manual_submit_required") {
    return {
      ok: false,
      platform,
      applicationMode,
      status: "manual_submit_required",
      reviewRequired: false,
      reason: support.reason,
      message: "Apply Assist: this source does not support automatic submission yet. ApplyPilot prepared your kit; open the job page and submit manually."
    };
  }

  if (applicationMode === "browser_assisted_apply") {
    return {
      ok: true,
      platform,
      applicationMode,
      status: "filling_form",
      reviewRequired: true,
      reviewSummary: buildReviewSummary(request),
      detectedFields: support.fields || [],
      missingFields: support.missingFields || [],
      reason: support.reason,
      message: "Application kit ready. ApplyPilot can guide this form, but final submission may require you."
    };
  }

  if (request.action === "prepare") {
    return {
      ok: true,
      platform,
      applicationMode,
      status: "awaiting_user_review",
      reviewRequired: true,
      reviewSummary: buildReviewSummary(request),
      message: "Application form prepared. Review the filled details before confirming submit."
    };
  }

  if (!request.userApprovedSubmit) {
    return {
      ok: false,
      platform,
      applicationMode,
      status: "awaiting_user_review",
      reviewRequired: true,
      reviewSummary: buildReviewSummary(request),
      message: "Confirm Submit is required before ApplyPilot submits an application."
    };
  }

  return {
    ok: false,
    platform,
    applicationMode,
    status: "failed",
    reviewRequired: true,
    reviewSummary: buildReviewSummary(request),
    message: "No live submit adapter is connected for this source, so ApplyPilot did not submit or mark this job as submitted."
  };
}
