import type { AutoApplyRequest, AutoApplyResponse } from "@/lib/auto-apply-engine";
import { detectApplyForm, DetectedFormField, realSubmitEnabled } from "@/lib/auto-apply/form-detection";
import { AdapterSupport } from "@/lib/auto-apply/adapters/types";
import { ApplyPlatform, platformDisplayName } from "@/lib/auto-apply/platform-detection";
import { fetchSafeExternalUrl } from "@/lib/security/url-safety";

export function modeFromSupport(support: AdapterSupport) {
  if (support.canSubmit) return "supported_auto_apply" as const;
  if (support.canFill || support.supported) return "browser_assisted_apply" as const;
  return "manual_submit_required" as const;
}

export async function detectAdapterSupport(jobUrl: string, platform: ApplyPlatform, payload?: AutoApplyRequest): Promise<AdapterSupport> {
  const result = await detectApplyForm(jobUrl, platform, payload?.applicationDetails, payload?.applicationKit);
  const applicationMode = result.canSubmit
    ? "supported_auto_apply"
    : result.canFill
      ? "browser_assisted_apply"
      : "manual_submit_required";

  return {
    supported: result.supported,
    platform,
    canSubmit: result.canSubmit,
    canFill: result.canFill,
    applicationMode,
    reason: result.reason,
    actionUrl: result.actionUrl,
    method: result.method,
    fields: result.fields,
    missingFields: result.missingFields,
    blockedBy: result.blockedBy
  };
}

function buildAdapterReviewSummary(payload: AutoApplyRequest): AutoApplyResponse["reviewSummary"] {
  return {
    company: payload.job.company,
    role: payload.job.title,
    jobUrl: payload.job.jobUrl,
    fullName: payload.applicationDetails.fullName,
    email: payload.applicationDetails.email,
    phone: payload.applicationDetails.phone,
    cvAttached: payload.applicationDetails.cvFileName,
    coverLetter: payload.applicationKit.coverLetter,
    answersFilled: payload.applicationKit.applicationAnswers
  };
}

function splitName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] || "",
    lastName: parts.slice(1).join(" ")
  };
}

function base64ToBlob(file: NonNullable<AutoApplyRequest["resumeFile"]>) {
  const base64 = file.base64.includes(",") ? file.base64.split(",").pop() || "" : file.base64;
  const binary = Buffer.from(base64, "base64");
  return new Blob([binary], { type: file.type || "application/pdf" });
}

function valueForField(field: DetectedFormField, payload: AutoApplyRequest) {
  const details = payload.applicationDetails;
  const kit = payload.applicationKit;
  const { firstName, lastName } = splitName(details.fullName);

  if (field.purpose === "firstName") return firstName;
  if (field.purpose === "lastName") return lastName;
  if (field.purpose === "fullName") return details.fullName;
  if (field.purpose === "email") return details.email;
  if (field.purpose === "phone") return details.phone;
  if (field.purpose === "location") return details.currentLocation;
  if (field.purpose === "linkedin") return details.linkedinUrl;
  if (field.purpose === "portfolio") return details.portfolioUrl;
  if (field.purpose === "github") return details.githubUrl;
  if (field.purpose === "coverLetter") return kit.coverLetter;
  if (field.purpose === "workAuthorization") return details.workAuthorization;
  if (field.purpose === "noticePeriod") return details.noticePeriod;
  if (field.purpose === "salaryExpectation") return details.expectedSalary;
  if (field.purpose === "customQuestion") return kit.applicationAnswers.join("\n\n");
  return "";
}

async function submitMappedForm(payload: AutoApplyRequest, support: AdapterSupport) {
  if (!support.actionUrl || support.method !== "post") {
    return {
      success: false,
      reason: "The detected form does not expose a safe POST action."
    };
  }

  const form = new FormData();

  for (const field of support.fields || []) {
    if (field.purpose === "resume") {
      if (!payload.resumeFile) continue;
      form.set(field.name, base64ToBlob(payload.resumeFile), payload.resumeFile.name);
      continue;
    }

    const value = valueForField(field, payload);
    if (value) form.set(field.name, value);
  }

  const response = await fetchSafeExternalUrl(support.actionUrl, {
    method: "POST",
    body: form,
    headers: {
      "User-Agent": "ApplyPilot/1.0 safe-auto-apply-submit"
    },
    signal: AbortSignal.timeout(10000)
  }, {
    allowLocalhostForTests: true
  });

  const location = response.headers.get("location") || "";
  const text = await response.text().catch(() => "");
  const successText = /thank you|application submitted|application received|successfully submitted|confirmation/i.test(`${location} ${text}`);

  if ((response.status >= 200 && response.status < 300 && successText) || (response.status >= 300 && response.status < 400 && /thank|success|confirm/i.test(location))) {
    return { success: true, reason: "Submission success confirmation detected." };
  }

  return {
    success: false,
    reason: "Submit request completed, but no success confirmation was detected."
  };
}

export async function fillDetectedApplication(payload: AutoApplyRequest, platform: ApplyPlatform): Promise<AutoApplyResponse> {
  const support = await detectAdapterSupport(payload.job.jobUrl, platform, payload);
  const mode = modeFromSupport(support);
  const displayName = platformDisplayName(platform);

  if (mode === "manual_submit_required") {
    return {
      ok: false,
      platform,
      applicationMode: "manual_submit_required",
      status: "manual_submit_required",
      reviewRequired: false,
      detectedFields: support.fields || [],
      missingFields: support.missingFields || [],
      reason: support.reason,
      message: `${displayName} cannot be filled safely for this job. ${support.reason} Open the job page and submit manually.`
    };
  }

  return {
    ok: true,
    platform,
    applicationMode: mode,
    status: mode === "supported_auto_apply" ? "awaiting_user_review" : "filling_form",
    reviewRequired: mode === "supported_auto_apply",
    reviewSummary: buildAdapterReviewSummary(payload),
    detectedFields: support.fields || [],
    missingFields: support.missingFields || [],
    reason: support.reason,
    message: mode === "supported_auto_apply"
      ? `${displayName} form is ready for review. ApplyPilot will not submit until you press Confirm Submit.`
      : `${displayName} form fields were detected. ApplyPilot can guide this form, but final submission may require you.`
  };
}

export async function submitDetectedApplication(payload: AutoApplyRequest, platform: ApplyPlatform): Promise<AutoApplyResponse> {
  const support = await detectAdapterSupport(payload.job.jobUrl, platform, payload);
  const displayName = platformDisplayName(platform);

  if (!payload.userApprovedSubmit) {
    return {
      ok: false,
      platform,
      applicationMode: support.canSubmit ? "supported_auto_apply" : modeFromSupport(support),
      status: "awaiting_user_review",
      reviewRequired: true,
      reviewSummary: buildAdapterReviewSummary(payload),
      detectedFields: support.fields || [],
      missingFields: support.missingFields || [],
      reason: "Confirm Submit is required.",
      message: "Confirm Submit is required before ApplyPilot submits an application."
    };
  }

  if (!support.canSubmit) {
    const qaModeMessage = !realSubmitEnabled()
      ? "Auto-submit is in QA mode. ApplyPilot prepared your application; open the job page to submit."
      : "";

    return {
      ok: false,
      platform,
      applicationMode: modeFromSupport(support),
      status: support.canFill ? "filling_form" : "manual_submit_required",
      reviewRequired: false,
      detectedFields: support.fields || [],
      missingFields: support.missingFields || [],
      reason: support.reason,
      message: qaModeMessage || `${displayName} did not expose a verified submit path for this job. No application was submitted.`
    };
  }

  if (!realSubmitEnabled()) {
    return {
      ok: false,
      platform,
      applicationMode: "supported_auto_apply",
      status: "failed",
      reviewRequired: true,
      reviewSummary: buildAdapterReviewSummary(payload),
      detectedFields: support.fields || [],
      missingFields: support.missingFields || [],
      reason: "Real submit is disabled on the server.",
      message: "Auto-submit is in QA mode. ApplyPilot prepared your application; open the job page to submit."
    };
  }

  const submitted = await submitMappedForm(payload, support);

  return {
    ok: submitted.success,
    platform,
    applicationMode: "supported_auto_apply",
    status: submitted.success ? "submitted" : "failed",
    reviewRequired: !submitted.success,
    reviewSummary: buildAdapterReviewSummary(payload),
    detectedFields: support.fields || [],
    missingFields: support.missingFields || [],
    reason: submitted.reason,
    message: submitted.success
      ? "Application submitted."
      : `ApplyPilot did not mark this submitted. ${submitted.reason}`
  };
}
