import { AutoApplyAction, detectAutoApplyMode } from "@/lib/auto-apply-engine";
import { ApplicationDetails, ApplicationKit, LiveJobResult } from "@/lib/types";
import { pickAllowedFields, validateAllowedBody } from "@/lib/security/allowlist";

export const ALLOWED_AUTO_APPLY_FIELDS = [
  "action",
  "job",
  "applicationDetails",
  "applicationKit",
  "userApprovedSubmit",
  "resumeFile",
  "applicationId",
  "jobId"
] as const;

const ALLOWED_JOB_FIELDS = [
  "id",
  "title",
  "company",
  "location",
  "source",
  "jobUrl",
  "postedAt",
  "description",
  "matchScore",
  "roleMatch",
  "locationMatch",
  "workMode",
  "fitReason",
  "gaps"
] as const;

const ALLOWED_APPLICATION_DETAILS_FIELDS = [
  "fullName",
  "email",
  "phone",
  "currentLocation",
  "linkedinUrl",
  "portfolioUrl",
  "githubUrl",
  "cvFileName",
  "parsedCvText",
  "noticePeriod",
  "expectedSalary",
  "workAuthorization",
  "preferredLocations",
  "remotePreference",
  "workPreference"
] as const;

const ALLOWED_APPLICATION_KIT_FIELDS = [
  "resumeBullets",
  "coverLetter",
  "recruiterMessage",
  "applicationAnswers",
  "checklist"
] as const;

const ALLOWED_RESUME_FILE_FIELDS = ["name", "base64", "type"] as const;

function stringArray(value: unknown) {
  return Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean) : [];
}

export function sanitizeAutoApplyBody(body: unknown) {
  validateAllowedBody(body, ALLOWED_AUTO_APPLY_FIELDS);

  const raw = body as Record<string, unknown>;
  const rawJob = pickAllowedFields<Partial<LiveJobResult>>(raw.job, ALLOWED_JOB_FIELDS);
  const rawDetails = pickAllowedFields<Partial<ApplicationDetails>>(raw.applicationDetails, ALLOWED_APPLICATION_DETAILS_FIELDS);
  const rawKit = pickAllowedFields<Partial<ApplicationKit>>(raw.applicationKit, ALLOWED_APPLICATION_KIT_FIELDS);
  const rawResume = pickAllowedFields<{ name: string; base64: string; type?: string }>(raw.resumeFile, ALLOWED_RESUME_FILE_FIELDS);
  const matchScore = Math.max(0, Math.min(100, Number(rawJob.matchScore || 0)));
  const jobUrl = String(rawJob.jobUrl || "");
  const source = String(rawJob.source || "");
  const applicationKit: ApplicationKit = {
    resumeBullets: stringArray(rawKit.resumeBullets),
    coverLetter: String(rawKit.coverLetter || ""),
    recruiterMessage: String(rawKit.recruiterMessage || ""),
    applicationAnswers: stringArray(rawKit.applicationAnswers),
    checklist: stringArray(rawKit.checklist)
  };
  const job: LiveJobResult = {
    id: String(rawJob.id || ""),
    title: String(rawJob.title || ""),
    company: String(rawJob.company || ""),
    location: String(rawJob.location || ""),
    source,
    jobUrl,
    postedAt: rawJob.postedAt ? String(rawJob.postedAt) : null,
    description: String(rawJob.description || ""),
    matchScore,
    roleMatch: rawJob.roleMatch ? String(rawJob.roleMatch) : undefined,
    locationMatch: rawJob.locationMatch ? String(rawJob.locationMatch) : undefined,
    workMode: rawJob.workMode ? String(rawJob.workMode) : undefined,
    applicationMode: detectAutoApplyMode(jobUrl, source),
    status: matchScore >= 85 ? "auto_apply_ready" : "manual_review_required",
    fitReason: String(rawJob.fitReason || ""),
    gaps: stringArray(rawJob.gaps),
    applicationKit
  };
  const applicationDetails: ApplicationDetails = {
    fullName: String(rawDetails.fullName || ""),
    email: String(rawDetails.email || ""),
    phone: String(rawDetails.phone || ""),
    currentLocation: String(rawDetails.currentLocation || ""),
    linkedinUrl: String(rawDetails.linkedinUrl || ""),
    portfolioUrl: String(rawDetails.portfolioUrl || ""),
    githubUrl: String(rawDetails.githubUrl || ""),
    cvFileName: String(rawDetails.cvFileName || ""),
    parsedCvText: String(rawDetails.parsedCvText || ""),
    noticePeriod: String(rawDetails.noticePeriod || ""),
    expectedSalary: String(rawDetails.expectedSalary || ""),
    workAuthorization: String(rawDetails.workAuthorization || ""),
    preferredLocations: String(rawDetails.preferredLocations || ""),
    remotePreference: String(rawDetails.remotePreference || ""),
    workPreference: rawDetails.workPreference ? String(rawDetails.workPreference) : undefined
  };

  const action: AutoApplyAction = raw.action === "confirm_submit" ? "confirm_submit" : "prepare";

  return {
    action,
    applicationId: raw.applicationId,
    jobId: raw.jobId,
    job,
    applicationDetails,
    applicationKit,
    userApprovedSubmit: Boolean(raw.userApprovedSubmit),
    resumeFile: rawResume.name && rawResume.base64
      ? {
          name: String(rawResume.name),
          base64: String(rawResume.base64),
          type: rawResume.type ? String(rawResume.type) : undefined
        }
      : undefined
  };
}
