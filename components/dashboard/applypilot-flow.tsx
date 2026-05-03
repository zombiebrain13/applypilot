"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  getProcessedJobs,
  getStoredPreparedJobIds,
  getStoredApplicationDetails,
  getStoredCandidateProfile,
  getStoredLiveJobs,
  getStoredSelectedJobIds,
  ProcessedJob,
  setStoredApplicationDetails,
  setStoredPreparedJobIds,
  setProcessedJobs,
  setStoredCandidateProfile,
  setStoredLiveJobs,
  setStoredSelectedJobIds
} from "@/lib/live-job-storage";
import { detectApplyPlatform, detectAutoApplyMode } from "@/lib/auto-apply-mode";
import { type ApplyPilotUser, useAuthUser } from "@/components/auth/auth-context";
import { getApiErrorMessage } from "@/lib/api-client-errors";
import { getAuthHeaders } from "@/lib/auth-client";
import { cleanApplicationDetailsFields } from "@/lib/extraction-cleanup";
import { safeCopyText } from "@/lib/safe-copy";
import type { CreditSummary } from "@/lib/store";
import {
  ApplicationDetails,
  ApplicationDetailsFieldConfidence,
  ApplicationKit,
  CvAnalysisResponse,
  ApplicationMode,
  LiveJobStatus,
  JobMatchProfile,
  JobSearchResponse,
  LiveJobResult,
  PortfolioAnalysisResponse
} from "@/lib/types";

type ApplyPilotFlowProps = {
  jobSearchConnected: boolean;
  initialProfile: PortfolioAnalysisResponse | null;
};

type JobFilter = "all" | "auto" | "fill" | "manual";
const READY_TO_APPLY_SCORE = 85;
const EMPTY_CREDITS: CreditSummary = {
  configured: false,
  userId: "",
  freeCreditsGranted: false,
  freeCreditsUsed: 0,
  paidCredits: 0,
  totalCredits: 0,
  paymentStatus: "not_configured"
};
type ConfidenceField = keyof ApplicationDetailsFieldConfidence;
type AuthSeedField =
  | "fullName"
  | "email"
  | "phone"
  | "currentLocation"
  | "portfolioUrl"
  | "linkedinUrl"
  | "githubUrl"
  | "preferredLocations"
  | "remotePreference";
type AutoApplyReviewSummary = {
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

function platformLabel(job: LiveJobResult) {
  const platform = detectApplyPlatform(job.jobUrl, job.source);
  const labels: Record<string, string> = {
    greenhouse: "Greenhouse",
    lever: "Lever",
    workable: "Workable",
    ashby: "Ashby",
    generic_company_form: "Generic Company Form",
    dailyremote: "DailyRemote",
    remoteok: "RemoteOK",
    wellfound: "Wellfound",
    linkedin: "LinkedIn",
    indeed: "Indeed",
    unknown: "Unknown"
  };

  return labels[platform] || "Unknown";
}

const emptyApplicationDetails: ApplicationDetails = {
  fullName: "",
  email: "",
  phone: "",
  currentLocation: "",
  linkedinUrl: "",
  portfolioUrl: "",
  githubUrl: "",
  cvFileName: "",
  parsedCvText: "",
  noticePeriod: "",
  expectedSalary: "",
  workAuthorization: "",
  preferredLocations: "",
  remotePreference: "Remote allowed"
};

const steps = [
  "Reading CV / portfolio",
  "Building candidate profile",
  "Searching live jobs",
  "Scoring matches",
  "Preparing application kits"
];

function InlineSpinner() {
  return <span className="jm-spinner" aria-hidden="true" />;
}

function LoadingPanel({ label }: { label: string }) {
  return (
    <div className="jm-status-panel">
      <div className="jm-status-line">
        <span className="jm-status-dot" aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="jm-progress-track mt-3">
        <div className="jm-progress-fill w-2/3 animate-pulse" />
      </div>
    </div>
  );
}

function profileToMatchProfile(profile: PortfolioAnalysisResponse): JobMatchProfile {
  return {
    positioningLine: profile.positioningLine,
    summary: profile.summary,
    skills: profile.skills,
    tools: profile.tools,
    bestFitRoles: profile.bestFitRoles,
    strengths: profile.strengths,
    roleCategory: profile.roleCategory,
    experienceLevel: profile.experienceLevel
  };
}

function buildPreferences(profile: PortfolioAnalysisResponse, details: ApplicationDetails) {
  const remotePreference = details.remotePreference || details.workPreference || "Remote allowed";
  const location = details.preferredLocations || details.currentLocation || "India";

  return {
    role: profile.bestFitRoles[0] || profile.roleCategory,
    location,
    remote: remotePreference,
    experienceLevel: profile.experienceLevel,
    jobType: "Full-time",
    locationScope: "custom" as const,
    countryPriority: ["India", "UAE", "Europe"],
    rolePriority: profile.bestFitRoles,
    excludeCountries: ["US only", "United States only", "U.S. only"],
    broadenSearch: false
  };
}

function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function fileToText(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsText(file);
  });
}

function inferCandidateName(profile: PortfolioAnalysisResponse | null) {
  const text = `${profile?.positioningLine || ""}\n${profile?.summary || ""}`;
  const match = text.match(/\b(?:I am|I'm|I’m|this is)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b/);
  return match?.[1];
}

function cleanApplicationCopy(text: string, profile: PortfolioAnalysisResponse | null) {
  const candidateName = inferCandidateName(profile);

  return text
    .replace(/\[(?:Your Name|Candidate)\]/gi, candidateName || "")
    .replace(/\bpassionate\b/gi, "focused")
    .replace(/\bimpactful storytelling\b/gi, "clear story structure")
    .replace(/\bimpactful\b/gi, "specific")
    .replace(/\bcaught my attention\b/gi, "matches my background")
    .replace(/\bcreative vision\b/gi, "visual direction")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function profileEvidence(profile: PortfolioAnalysisResponse | null) {
  return {
    skills: (profile?.skills || []).slice(0, 2),
    tools: (profile?.tools || []).slice(0, 3),
    strengths: (profile?.strengths || []).slice(0, 2),
    role: profile?.bestFitRoles[0] || profile?.roleCategory || "the role",
    experience: profile?.experienceLevel || "portfolio-backed experience"
  };
}

function containsAny(text: string, values: string[]) {
  const normalized = text.toLowerCase();
  return values.some((value) => normalized.includes(value.toLowerCase()));
}

function buildRecruiterMessage(job: LiveJobResult, profile: PortfolioAnalysisResponse | null) {
  const evidence = profileEvidence(profile);
  const proof = [
    evidence.skills.length ? evidence.skills.join(" and ") : "",
    evidence.tools.length ? evidence.tools.join(", ") : "",
    evidence.strengths[0] || evidence.experience
  ].filter(Boolean);

  return [
    `Hi ${job.company} team,`,
    `I'm interested in the ${job.title} role.`,
    `My profile lines up through ${proof.join(", ")}.`
  ].join("\n");
}

function getApplicationKit(job: LiveJobResult, profile: PortfolioAnalysisResponse | null): ApplicationKit {
  const evidence = profileEvidence(profile);
  const evidenceValues = [...evidence.skills, ...evidence.tools, ...evidence.strengths].filter(Boolean);
  const evidenceLine = [
    evidence.tools.length ? `Tools: ${evidence.tools.join(", ")}` : "",
    evidence.strengths.length ? `Strengths: ${evidence.strengths.join(", ")}` : "",
    evidence.experience ? `Experience: ${evidence.experience}` : ""
  ].filter(Boolean).join(". ");

  const fallbackResumeBullets = [
    `Positioned portfolio work around ${evidence.role}, with relevant proof for ${job.title}.`,
    evidence.tools.length ? `Used ${evidence.tools.join(", ")} to deliver work aligned with ${job.company}'s role requirements.` : "",
    evidence.strengths[0] ? `Bring ${evidence.strengths[0]} to the application narrative.` : ""
  ].filter(Boolean);
  const fallbackCoverLetter = cleanApplicationCopy(
    `Hi ${job.company} team,\n\nI’m applying for the ${job.title} role because it connects with specific work already visible in my profile: ${profile?.summary?.split("\n").filter(Boolean)[0] || evidence.role}.\n\nThe strongest overlap is ${evidence.role}, supported by ${evidenceLine || evidence.experience}. I would use that background to address the role requirements clearly and practically.\n\nI’d be glad to share the most relevant work and discuss where I can contribute quickly.`,
    profile
  );
  const fallbackAnswers = [
    `Why are you a good fit?\nMy strongest fit is the overlap between ${evidence.role}, ${evidenceLine || evidence.experience}, and the job's need for practical execution.`,
    `Why this role?\nThe role lines up with the type of work already shown in my profile and the direction I want to continue building.`,
    "Anything else to share?\nI would review the final requirements, attach the most relevant portfolio pieces, and submit manually where platform rules require it."
  ];

  const rawCoverLetter = job.applicationKit.coverLetter || fallbackCoverLetter;
  const cleanedCoverLetter = cleanApplicationCopy(rawCoverLetter, profile);
  const coverLetter = containsAny(cleanedCoverLetter, evidenceValues) || !evidenceValues.length
    ? cleanedCoverLetter
    : cleanApplicationCopy(`${cleanedCoverLetter}\n\nRelevant profile evidence: ${evidenceLine}.`, profile);

  const cleanedRecruiterMessage = cleanApplicationCopy(job.applicationKit.recruiterMessage, profile);
  const recruiterMessage = cleanedRecruiterMessage && containsAny(cleanedRecruiterMessage, evidenceValues) && cleanedRecruiterMessage.length < 320
    ? cleanedRecruiterMessage
    : buildRecruiterMessage(job, profile);

  return {
    resumeBullets: (job.applicationKit.resumeBullets.length ? job.applicationKit.resumeBullets : fallbackResumeBullets).map((bullet) => cleanApplicationCopy(bullet, profile)),
    coverLetter,
    recruiterMessage,
    applicationAnswers: (job.applicationKit.applicationAnswers.length ? job.applicationKit.applicationAnswers : fallbackAnswers).map((answer) => cleanApplicationCopy(answer, profile)),
    checklist: (job.applicationKit.checklist.length ? job.applicationKit.checklist : [
      "Review the job post before submitting.",
      "Attach the CV and most relevant portfolio link.",
      "Use the prepared kit on the job page.",
      "Track the final submission in ApplyPilot."
    ]).map((item) => cleanApplicationCopy(item, profile))
  };
}

function kitToText(job: LiveJobResult, profile: PortfolioAnalysisResponse | null) {
  const kit = getApplicationKit(job, profile);
  const evidence = profileEvidence(profile);

  return [
    `Job title: ${job.title}`,
    `Company: ${job.company}`,
    `Match score: ${job.matchScore}%`,
    job.jobUrl ? `Job URL: ${job.jobUrl}` : "",
    "",
    "Profile evidence:",
    evidence.skills.length ? `- Skills: ${evidence.skills.join(", ")}` : "",
    evidence.tools.length ? `- Tools: ${evidence.tools.join(", ")}` : "",
    evidence.strengths.length ? `- Strengths: ${evidence.strengths.join(", ")}` : "",
    "",
    "Resume bullets:",
    ...kit.resumeBullets.map((bullet) => `- ${bullet}`),
    "",
    "Cover letter:",
    kit.coverLetter,
    "",
    "Recruiter intro message:",
    kit.recruiterMessage,
    "",
    "Application answers:",
    ...kit.applicationAnswers.map((answer) => `- ${answer}`)
  ].filter(Boolean).join("\n");
}

function detectApplicationMode(job: LiveJobResult): ApplicationMode {
  if (job.applicationMode) return job.applicationMode;
  const source = `${job.source} ${job.jobUrl}`.toLowerCase();

  if (!isExternalJobUrl(job.jobUrl)) return "unsupported";
  if (source.includes("linkedin") || source.includes("indeed")) return "manual_submit_required";
  return detectAutoApplyMode(job.jobUrl, job.source);
}

function applicationModeLabel(mode: ApplicationMode) {
  if (mode === "supported_auto_apply") return "Auto Apply Supported";
  if (mode === "browser_assisted_apply") return "Fill Supported";
  if (mode === "manual_submit_required") return "Manual Submit Required";
  return "Unsupported";
}

function readinessLabel(job: LiveJobResult) {
  return job.matchScore >= READY_TO_APPLY_SCORE ? "Ready to Apply" : "Manual Review";
}

function applicationModeButtonLabel(mode: ApplicationMode) {
  if (mode === "supported_auto_apply") return "Auto Apply";
  if (mode === "browser_assisted_apply") return "Fill Application";
  if (mode === "manual_submit_required") return "Open Job & Submit Manually";
  return "Unsupported";
}

function applicationModeHelperText(mode: ApplicationMode) {
  if (mode === "supported_auto_apply") {
    return "Auto-submit is in QA mode unless enabled on the server. ApplyPilot prepares your application; open the job page to submit.";
  }
  if (mode === "browser_assisted_apply") {
    return "Fill Supported means ApplyPilot can guide this form, but final submission may require you.";
  }
  if (mode === "manual_submit_required") {
    return "ApplyPilot prepares your kit, opens the job page, and you submit manually.";
  }
  return "This job link is unavailable or unsupported.";
}

function applicationModeReason(job: LiveJobResult, mode: ApplicationMode) {
  const platform = platformLabel(job);

  if (mode === "supported_auto_apply") {
    return `${platform} has a supported submit adapter for this job.`;
  }
  if (mode === "browser_assisted_apply") {
    return `${platform} may expose fillable fields, but final submission may require you.`;
  }
  if (mode === "manual_submit_required") {
    return `${platform} does not have a supported automatic submit adapter for this job. ApplyPilot will prepare the kit and open the job page.`;
  }
  return "This job URL is invalid or inaccessible.";
}

function normalizeLiveJob(job: LiveJobResult): LiveJobResult {
  const applicationMode = job.applicationMode || detectAutoApplyMode(job.jobUrl, job.source);
  const status = job.matchScore >= READY_TO_APPLY_SCORE ? "ready_to_apply" : "manual_review_required";

  return {
    ...job,
    applicationMode,
    status
  };
}

function applicationDetailsToText(details: ApplicationDetails) {
  const cleanDetails = cleanApplicationDetails(details);

  return [
    cleanDetails.fullName ? `Full name: ${cleanDetails.fullName}` : "",
    cleanDetails.email ? `Email: ${cleanDetails.email}` : "",
    cleanDetails.phone ? `Phone: ${cleanDetails.phone}` : "",
    cleanDetails.currentLocation ? `Location: ${cleanDetails.currentLocation}` : "",
    cleanDetails.linkedinUrl ? `LinkedIn: ${cleanDetails.linkedinUrl}` : "",
    cleanDetails.portfolioUrl ? `Portfolio: ${cleanDetails.portfolioUrl}` : "",
    cleanDetails.githubUrl ? `GitHub: ${cleanDetails.githubUrl}` : "",
    cleanDetails.noticePeriod ? `Notice period: ${cleanDetails.noticePeriod}` : "",
    cleanDetails.expectedSalary ? `Salary expectation: ${cleanDetails.expectedSalary}` : "",
    cleanDetails.workAuthorization ? `Work authorization: ${cleanDetails.workAuthorization}` : "",
    cleanDetails.preferredLocations ? `Preferred locations: ${cleanDetails.preferredLocations}` : "",
    cleanDetails.remotePreference ? `Remote preference: ${cleanDetails.remotePreference}` : ""
  ].filter(Boolean).join("\n");
}

function cleanApplicationDetails(details: ApplicationDetails): ApplicationDetails {
  return cleanApplicationDetailsFields(details);
}

function mapCvDetails(details: CvAnalysisResponse["applicationDetails"], parsedCvText: string): ApplicationDetails {
  return cleanApplicationDetails({
    fullName: details.fullName || "",
    email: details.email || "",
    phone: details.phone || "",
    currentLocation: details.currentLocation || "",
    linkedinUrl: details.linkedinUrl || "",
    portfolioUrl: details.portfolioUrl || "",
    githubUrl: details.githubUrl || "",
    cvFileName: details.resumeFileName || "",
    parsedCvText,
    noticePeriod: details.noticePeriod || "",
    expectedSalary: details.salaryExpectation || "",
    workAuthorization: details.workAuthorization || "",
    preferredLocations: details.preferredLocations || "",
    remotePreference: details.remotePreference || "Remote allowed"
  });
}

function cleanText(value: string | undefined | null) {
  return value?.trim() || "";
}

function authApplicationDetails(user: ApplyPilotUser | null): Pick<ApplicationDetails, AuthSeedField> {
  return {
    fullName: cleanText(user?.fullName),
    email: cleanText(user?.email),
    phone: cleanText(user?.phone),
    currentLocation: cleanText(user?.currentLocation),
    portfolioUrl: cleanText(user?.portfolioUrl),
    linkedinUrl: cleanText(user?.linkedinUrl),
    githubUrl: cleanText(user?.githubUrl),
    preferredLocations: cleanText(user?.preferredLocations),
    remotePreference: cleanText(user?.remotePreference)
  };
}

function hasAuthApplicationSeed(seed: Pick<ApplicationDetails, AuthSeedField>) {
  return Boolean(
    seed.fullName ||
    seed.email ||
    seed.phone ||
    seed.currentLocation ||
    seed.portfolioUrl ||
    seed.linkedinUrl ||
    seed.githubUrl ||
    seed.preferredLocations ||
    seed.remotePreference
  );
}

function mergeMissingApplicationDetails(base: ApplicationDetails, seed: Partial<ApplicationDetails>) {
  return cleanApplicationDetails({
    ...base,
    fullName: cleanText(base.fullName) || cleanText(seed.fullName),
    email: cleanText(base.email) || cleanText(seed.email),
    phone: cleanText(base.phone) || cleanText(seed.phone),
    currentLocation: cleanText(base.currentLocation) || cleanText(seed.currentLocation),
    linkedinUrl: cleanText(base.linkedinUrl) || cleanText(seed.linkedinUrl),
    portfolioUrl: cleanText(base.portfolioUrl) || cleanText(seed.portfolioUrl),
    githubUrl: cleanText(base.githubUrl) || cleanText(seed.githubUrl),
    cvFileName: cleanText(base.cvFileName) || cleanText(seed.cvFileName),
    parsedCvText: cleanText(base.parsedCvText) || cleanText(seed.parsedCvText),
    noticePeriod: cleanText(base.noticePeriod) || cleanText(seed.noticePeriod),
    expectedSalary: cleanText(base.expectedSalary) || cleanText(seed.expectedSalary),
    workAuthorization: cleanText(base.workAuthorization) || cleanText(seed.workAuthorization),
    preferredLocations: cleanText(base.preferredLocations) || cleanText(seed.preferredLocations),
    remotePreference: cleanText(base.remotePreference) && base.remotePreference !== "Remote allowed"
      ? base.remotePreference
      : cleanText(seed.remotePreference) || base.remotePreference || "Remote allowed"
  });
}

function emptyFieldConfidence(): ApplicationDetailsFieldConfidence {
  return {
    fullName: "missing",
    email: "missing",
    phone: "missing",
    currentLocation: "missing",
    portfolioUrl: "missing",
    linkedinUrl: "missing",
    githubUrl: "missing",
    noticePeriod: "missing",
    salaryExpectation: "missing",
    workAuthorization: "missing",
    preferredLocations: "missing",
    remotePreference: "medium"
  };
}

function authFieldConfidence(seed: Pick<ApplicationDetails, AuthSeedField>): Partial<ApplicationDetailsFieldConfidence> {
  return {
    ...(seed.fullName ? { fullName: "medium" as const } : {}),
    ...(seed.email ? { email: "high" as const } : {}),
    ...(seed.phone ? { phone: "medium" as const } : {}),
    ...(seed.currentLocation ? { currentLocation: "medium" as const } : {}),
    ...(seed.portfolioUrl ? { portfolioUrl: "medium" as const } : {}),
    ...(seed.linkedinUrl ? { linkedinUrl: "medium" as const } : {}),
    ...(seed.githubUrl ? { githubUrl: "medium" as const } : {}),
    ...(seed.preferredLocations ? { preferredLocations: "medium" as const } : {}),
    ...(seed.remotePreference ? { remotePreference: "medium" as const } : {})
  };
}

function mergeConfidenceForConflicts(
  current: ApplicationDetails,
  extracted: ApplicationDetails,
  confidence: ApplicationDetailsFieldConfidence
) {
  const next = { ...confidence };
  const conflictFields: Array<"fullName" | "email" | "phone"> = ["fullName", "email", "phone"];

  conflictFields.forEach((field) => {
    const currentValue = cleanText(current[field]).toLowerCase();
    const extractedValue = cleanText(extracted[field]).toLowerCase();
    if (currentValue && extractedValue && currentValue !== extractedValue) {
      next[field] = "medium";
    }
  });

  return next;
}

function hasRequiredApplicationDetails(details: ApplicationDetails) {
  return getMissingRequiredApplicationDetails(details).length === 0;
}

function isValidEmail(value: string) {
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(value);
}

function isApplicationDetailsReady(details: ApplicationDetails) {
  return getMissingRequiredApplicationDetails(details).length === 0;
}

function getMissingRequiredApplicationDetails(details: ApplicationDetails) {
  return [
    details.fullName ? "" : "Full name",
    details.email && isValidEmail(details.email) ? "" : "Email",
    details.phone ? "" : "Phone",
    details.currentLocation ? "" : "Current location",
    details.cvFileName ? "" : "CV file",
    details.portfolioUrl || details.linkedinUrl ? "" : "Portfolio or LinkedIn"
  ].filter(Boolean);
}

function isExternalJobUrl(value: string) {
  return /^https?:\/\//i.test(value || "");
}

function StatusPill({ label }: { label: string }) {
  return (
    <span className="jm-pill">
      <span className="jm-dot" />
      {label}
    </span>
  );
}

function DetailBadge({
  value,
  fallback,
  verified
}: {
  value?: ApplicationDetailsFieldConfidence[ConfidenceField];
  fallback?: ApplicationDetailsFieldConfidence[ConfidenceField];
  verified?: boolean;
}) {
  const visibleValue = verified ? "high" : value || fallback;

  if (!visibleValue) return null;

  return (
    <span className={`ap-status-key ${visibleValue === "high" ? "verified" : visibleValue === "missing" ? "missing" : "confirm"}`}>
      {visibleValue === "high" ? "Verified" : visibleValue === "missing" ? "Missing" : "Confirm"}
    </span>
  );
}

export function ApplyPilotFlow({ jobSearchConnected, initialProfile }: ApplyPilotFlowProps) {
  const authUser = useAuthUser();
  const [portfolioUrl, setPortfolioUrl] = useState("");
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [cvText, setCvText] = useState("");
  const [profile, setProfile] = useState<PortfolioAnalysisResponse | null>(initialProfile);
  const [jobs, setJobs] = useState<LiveJobResult[]>([]);
  const [selectedJobId, setSelectedJobId] = useState("");
  const [selectedJobIdsForApply, setSelectedJobIdsForApply] = useState<string[]>([]);
  const [preparedJobIds, setPreparedJobIds] = useState<string[]>([]);
  const [processedJobs, setProcessedJobsState] = useState<ProcessedJob[]>([]);
  const [applicationDetails, setApplicationDetails] = useState<ApplicationDetails>(emptyApplicationDetails);
  const [fieldConfidence, setFieldConfidence] = useState<ApplicationDetailsFieldConfidence | null>(null);
  const [detailsConfirmed, setDetailsConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [lastSearchQuery, setLastSearchQuery] = useState("");
  const [retrySuggestions, setRetrySuggestions] = useState<string[]>([]);
  const [searchDebug, setSearchDebug] = useState<JobSearchResponse["debug"] | null>(null);
  const [manualCopyText, setManualCopyText] = useState("");
  const [manualJobUrl, setManualJobUrl] = useState("");
  const [autoApplyReview, setAutoApplyReview] = useState<AutoApplyReviewSummary | null>(null);
  const [autoApplyReviewJobId, setAutoApplyReviewJobId] = useState("");
  const [autoApplyBusyJobId, setAutoApplyBusyJobId] = useState("");
  const [jobFilter, setJobFilter] = useState<JobFilter>("all");
  const [currentStep, setCurrentStep] = useState(-1);
  const [isRunning, setIsRunning] = useState(false);
  const [credits, setCredits] = useState<CreditSummary>(EMPTY_CREDITS);
  const [creditsLoading, setCreditsLoading] = useState(true);
  const resultsRef = useRef<HTMLDivElement>(null);
  const selectedKitRef = useRef<HTMLDivElement>(null);
  const manualCopyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const storedProfile = getStoredCandidateProfile();
    const storedJobs = getStoredLiveJobs();
    const storedProcessedJobs = getProcessedJobs();
    const storedApplicationDetails = getStoredApplicationDetails();
    const storedSelectedIds = getStoredSelectedJobIds();
    const storedPreparedIds = getStoredPreparedJobIds();
    const authSeed = authApplicationDetails(authUser);

    if (storedProfile) setProfile(storedProfile);
    if (storedApplicationDetails || hasAuthApplicationSeed(authSeed)) {
      const seededDetails = mergeMissingApplicationDetails(cleanApplicationDetails({
        ...emptyApplicationDetails,
        ...(storedApplicationDetails || {}),
        remotePreference: storedApplicationDetails?.remotePreference || storedApplicationDetails?.workPreference || "Remote allowed"
      }), authSeed);
      setApplicationDetails(seededDetails);
      setFieldConfidence((current) => ({
        ...(current || emptyFieldConfidence()),
        ...authFieldConfidence(authSeed)
      }));
      if (!storedApplicationDetails) setStoredApplicationDetails(seededDetails);
    }
    const normalizedStoredJobs = storedJobs.map(normalizeLiveJob);
    const liveJobIds = new Set(normalizedStoredJobs.map((job) => job.id));
    setJobs(normalizedStoredJobs);
    if (normalizedStoredJobs.length) setStoredLiveJobs(normalizedStoredJobs);
    setSelectedJobIdsForApply(storedSelectedIds.filter((id) => liveJobIds.has(id)));
    setPreparedJobIds(storedPreparedIds.filter((id) => liveJobIds.has(id)));
    setProcessedJobsState(storedProcessedJobs);
    setSelectedJobId(normalizedStoredJobs[0]?.id || "");
  }, [authUser]);

  useEffect(() => {
    refreshCredits();
  }, []);

  useEffect(() => {
    if (!manualCopyText) return;
    manualCopyRef.current?.focus();
    manualCopyRef.current?.select();
  }, [manualCopyText]);

  const autoApplyJobs = useMemo(() => jobs.filter((job) => job.matchScore >= READY_TO_APPLY_SCORE), [jobs]);
  const autoApplySupportedJobs = useMemo(
    () => jobs.filter((job) => detectApplicationMode(job) === "supported_auto_apply"),
    [jobs]
  );
  const fillSupportedJobs = useMemo(
    () => jobs.filter((job) => detectApplicationMode(job) === "browser_assisted_apply"),
    [jobs]
  );
  const manualSubmitJobs = useMemo(
    () => jobs.filter((job) => {
      const mode = detectApplicationMode(job);
      return mode === "manual_submit_required" || mode === "unsupported";
    }),
    [jobs]
  );
  const applyAssistJobs = useMemo(
    () => jobs.filter((job) => detectApplicationMode(job) !== "supported_auto_apply"),
    [jobs]
  );
  const manualReviewJobs = useMemo(() => jobs.filter((job) => job.matchScore < READY_TO_APPLY_SCORE), [jobs]);
  const selectedJobsForApply = useMemo(() => jobs.filter((job) => selectedJobIdsForApply.includes(job.id)), [jobs, selectedJobIdsForApply]);
  const preparedJobs = useMemo(() => jobs.filter((job) => preparedJobIds.includes(job.id)), [jobs, preparedJobIds]);
  const preparedReadyJobs = useMemo(() => preparedJobs.filter((job) => job.matchScore >= READY_TO_APPLY_SCORE), [preparedJobs]);
  const preparedReviewJobs = useMemo(() => preparedJobs.filter((job) => job.matchScore < READY_TO_APPLY_SCORE), [preparedJobs]);
  const preparedAutoApplyJobs = useMemo(
    () => preparedReadyJobs.filter((job) => detectApplicationMode(job) === "supported_auto_apply"),
    [preparedReadyJobs]
  );
  const preparedApplyAssistJobs = useMemo(
    () => preparedJobs.filter((job) => detectApplicationMode(job) !== "supported_auto_apply" && job.matchScore >= READY_TO_APPLY_SCORE),
    [preparedJobs]
  );
  const preparedManualReviewOnlyJobs = useMemo(
    () => preparedJobs.filter((job) => job.matchScore < READY_TO_APPLY_SCORE),
    [preparedJobs]
  );
  const visibleJobs = useMemo(() => {
    if (jobFilter === "auto") return autoApplySupportedJobs;
    if (jobFilter === "fill") return fillSupportedJobs;
    if (jobFilter === "manual") return manualSubmitJobs;
    return jobs;
  }, [autoApplySupportedJobs, fillSupportedJobs, jobFilter, jobs, manualSubmitJobs]);
  const selectedJob = jobs.find((job) => job.id === selectedJobId) || jobs[0] || null;
  const primarySelectedJob = selectedJobsForApply[0] || selectedJob;
  const selectedKit = selectedJob ? getApplicationKit(selectedJob, profile) : null;
  const selectedApplicationMode = selectedJob ? detectApplicationMode(selectedJob) : "unsupported";
  const selectedJobPrepared = Boolean(selectedJob && preparedJobIds.includes(selectedJob.id));
  const cleanedApplicationDetails = useMemo(() => cleanApplicationDetails(applicationDetails), [applicationDetails]);
  const missingRequiredDetails = useMemo(() => getMissingRequiredApplicationDetails(cleanedApplicationDetails), [cleanedApplicationDetails]);
  const requiredDetailsFilled = isApplicationDetailsReady(cleanedApplicationDetails);
  const selectedJobHasKit = Boolean(selectedJob?.applicationKit);
  const canRunSelectedApplication = Boolean(selectedJob && selectedJobHasKit && selectedJobPrepared && requiredDetailsFilled);
  const canSearchJobs = Boolean(profile && requiredDetailsFilled && detailsConfirmed);
  const mainCtaLabel = !profile
    ? "Analyze CV / Portfolio"
    : canSearchJobs
      ? "Search Jobs & Build Kits"
      : "Confirm Details First";

  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    console.log("applicationDetails", cleanedApplicationDetails);
    console.log("detailsConfirmed", detailsConfirmed);
    console.log("missingRequiredFields", missingRequiredDetails);
  }, [cleanedApplicationDetails, detailsConfirmed, missingRequiredDetails]);

  function updateApplicationDetails(patch: Partial<ApplicationDetails>) {
    const next = { ...applicationDetails, ...patch };
    setApplicationDetails(next);
    setStoredApplicationDetails(next);
    setDetailsConfirmed(false);
  }

  function updateSelectedJobIds(ids: string[]) {
    setSelectedJobIdsForApply(ids);
    setStoredSelectedJobIds(ids);
  }

  function updatePreparedJobIds(ids: string[]) {
    setPreparedJobIds(ids);
    setStoredPreparedJobIds(ids);
  }

  async function refreshCredits() {
    setCreditsLoading(true);
    try {
      const response = await fetch("/api/credits/status", {
        headers: await getAuthHeaders()
      });
      const payload = await response.json();
      if (payload.credits) setCredits(payload.credits);
    } catch {
      setCredits(EMPTY_CREDITS);
    } finally {
      setCreditsLoading(false);
    }
  }

  async function addLocalTestCredit() {
    if (!credits.isDevTestAccount) return;

    try {
      const response = await fetch("/api/credits/dev-test-credit", {
        method: "POST",
        headers: await getAuthHeaders()
      });
      const payload = await response.json();

      if (payload.credits) setCredits(payload.credits);
      setMessage(response.ok ? payload.message || "1 local test credit added." : getApiErrorMessage(response, payload, "Could not add test credit."));
    } catch {
      setMessage("Could not add test credit.");
    }
  }

  function applicationFlowCreditKey(job: LiveJobResult) {
    const stableJobRef = job.jobUrl || `${job.company}:${job.title}:${job.location || ""}`;
    return `application_flow:${stableJobRef}`;
  }

  function hasUnlockedApplicationKit(job: LiveJobResult) {
    return preparedJobIds.includes(job.id) && Boolean(job.applicationKit);
  }

  function lockedCreditMessage() {
    return "You’ve used your free application. Buy credits to apply with prepared kits.";
  }

  async function consumeCredits(reason: string, idempotencyKey: string) {
    const response = await fetch("/api/credits/consume", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
      body: JSON.stringify({ reason, idempotencyKey })
    });
    const payload = await response.json();

    if (payload.credits) setCredits(payload.credits);

    if (!response.ok || !payload.ok) {
      setMessage(getApiErrorMessage(response, payload, lockedCreditMessage()));
      return false;
    }

    return true;
  }

  async function consumeApplicationFlowCredit(job: LiveJobResult) {
    return consumeCredits(
      `Application flow started for ${job.company} ${job.title}`,
      applicationFlowCreditKey(job)
    );
  }

  function toggleJobForApply(job: LiveJobResult) {
    const wasSelected = selectedJobIdsForApply.includes(job.id);
    const next = wasSelected
      ? selectedJobIdsForApply.filter((id) => id !== job.id)
      : [...selectedJobIdsForApply, job.id];

    updateSelectedJobIds(next);
    setSelectedJobId(wasSelected ? next[0] || jobs[0]?.id || "" : job.id);
  }

  function reviewJobKit(job: LiveJobResult) {
    setSelectedJobId(job.id);
    window.setTimeout(() => selectedKitRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
  }

  function selectReadyJobs() {
    const readyIds = visibleJobs
      .filter((job) => job.matchScore >= READY_TO_APPLY_SCORE)
      .map((job) => job.id);

    updateSelectedJobIds(Array.from(new Set([...selectedJobIdsForApply, ...readyIds])));
    if (readyIds[0]) setSelectedJobId(readyIds[0]);
    setMessage(readyIds.length ? `${readyIds.length} ready jobs selected.` : "No 85%+ jobs in this view.");
  }

  async function prepareJobsByIds(ids: string[]) {
    if (isRunning) return;

    const uniqueIds = Array.from(new Set(ids));
    const jobsToPrepare = jobs.filter((job) => uniqueIds.includes(job.id));
    const newJobIdsToPrepare = uniqueIds.filter((id) => !preparedJobIds.includes(id));
    const newExistingJobIdsToPrepare = jobsToPrepare
      .filter((job) => newJobIdsToPrepare.includes(job.id))
      .map((job) => job.id);

    if (!jobsToPrepare.length) {
      setMessage("Select at least one job first.");
      return;
    }

    const idsReadyForKit = Array.from(new Set([
      ...uniqueIds.filter((id) => preparedJobIds.includes(id)),
      ...newExistingJobIdsToPrepare
    ]));

    if (!idsReadyForKit.length) {
      return;
    }

    const nextPreparedIds = Array.from(new Set([...preparedJobIds, ...idsReadyForKit]));
    setCurrentStep(4);
    const nextJobs: LiveJobResult[] = jobs.map((job) => {
      if (!idsReadyForKit.includes(job.id)) return job;

      return {
        ...job,
        status: job.matchScore >= READY_TO_APPLY_SCORE ? "ready_to_apply" : "manual_review_required",
        applicationKit: getApplicationKit(job, profile)
      };
    });

    setJobs(nextJobs);
    setStoredLiveJobs(nextJobs);
    updatePreparedJobIds(nextPreparedIds);
    setSelectedJobId(idsReadyForKit[0] || selectedJobId);
    setMessage(`${idsReadyForKit.length} selected job${idsReadyForKit.length === 1 ? "" : "s"} prepared. Review first. One credit is used only when you apply, fill, or copy the full kit.`);
  }

  function prepareSelectedJobs() {
    void prepareJobsByIds(selectedJobsForApply.map((job) => job.id));
  }

  async function autoApplyReadyJobs() {
    if (!preparedReadyJobs.length) {
      setMessage("No ready jobs prepared yet.");
      return;
    }

    if (!preparedAutoApplyJobs.length) {
      setMessage("No Auto Apply Supported jobs found. Use Apply Assist to open the job page with the prepared kit.");
      return;
    }

    if (!cvFile) {
      setMessage("Re-upload your CV before Auto Apply so ApplyPilot can attach the file.");
      return;
    }

    for (const job of preparedAutoApplyJobs) {
      await autoApply(job);
    }

    setMessage(`${preparedAutoApplyJobs.length} Auto Apply Supported job${preparedAutoApplyJobs.length === 1 ? "" : "s"} prepared. Review and confirm submit for each.`);
  }

  function handleCvFile(file: File | null) {
    setCvFile(file);

    if (!file) return;

    setProfile(null);
    setJobs([]);
    setStoredLiveJobs([]);
    setSelectedJobId("");
    updateSelectedJobIds([]);
    updatePreparedJobIds([]);
    setDetailsConfirmed(false);
    updateApplicationDetails({ cvFileName: file.name });

    if (!file.name.toLowerCase().endsWith(".pdf")) {
      fileToText(file)
        .then((text) => {
          setCvText(text);
          updateApplicationDetails({ cvFileName: file.name, parsedCvText: text.slice(0, 10000) });
        })
        .catch(() => setCvText(""));
    } else {
      setCvText("");
    }
  }

  function updateJobStatus(job: LiveJobResult, status: LiveJobResult["status"]) {
    const nextJobs = jobs.map((item) => item.id === job.id ? { ...item, status } : item);
    setJobs(nextJobs);
    setStoredLiveJobs(nextJobs);
  }

  function trackApplication(
    job: LiveJobResult,
    note: string,
    status: LiveJobResult["status"],
    options: { showMessage?: boolean } = {}
  ) {
    const trackedJob: LiveJobResult = {
      ...job,
      applicationKit: getApplicationKit(job, profile),
      status
    };
    const processed: ProcessedJob = {
      ...trackedJob,
      appliedAt: new Date().toISOString(),
      notes: note
    };
    const nextJobs: LiveJobResult[] = jobs.map((item) => item.id === job.id ? trackedJob : item);
    const next = [processed, ...processedJobs.filter((item) => item.id !== job.id)];
    setJobs(nextJobs);
    setStoredLiveJobs(nextJobs);
    setProcessedJobsState(next);
    setProcessedJobs(next);

    if (options.showMessage !== false) {
      setMessage(note);
    }
  }

  async function analyzeCandidate() {
    if (isRunning) return null;

    if (!portfolioUrl.trim() && !cvFile && !profile) {
      setMessage("Drop a CV or paste a portfolio link first.");
      return null;
    }

    setIsRunning(true);
    setMessage("");
    setCurrentStep(0);

    try {
      let analyzedProfile: PortfolioAnalysisResponse;

      if (!portfolioUrl.trim() && !cvFile && profile) {
        analyzedProfile = profile;
      } else if (cvFile) {
        const isPdf = cvFile.name.toLowerCase().endsWith(".pdf");
        const payload = isPdf
          ? { cvName: cvFile.name, isPdf, cvBase64: await fileToBase64(cvFile), portfolioUrl }
          : { cvName: cvFile.name, isPdf, cvText: await fileToText(cvFile), portfolioUrl };
        const response = await fetch("/api/analyze-cv", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
          body: JSON.stringify(payload)
        });
        const data = await response.json();
        if (!response.ok) throw new Error(getApiErrorMessage(response, data, "Could not analyze CV."));
        if ("candidateProfile" in data) {
          const payload = data as CvAnalysisResponse;
          analyzedProfile = payload.candidateProfile;
          const mappedDetails = mapCvDetails(payload.applicationDetails, cvText || applicationDetails.parsedCvText);
          const currentDetails = cleanApplicationDetails(applicationDetails);
          const extractedDetails = mergeMissingApplicationDetails(currentDetails, mappedDetails);
          const nextConfidence = mergeConfidenceForConflicts(
            currentDetails,
            mappedDetails,
            payload.fieldConfidence
          );
          setApplicationDetails(extractedDetails);
          setStoredApplicationDetails(extractedDetails);
          setFieldConfidence(nextConfidence);
          setDetailsConfirmed(detailsConfirmed && hasRequiredApplicationDetails(extractedDetails));
        } else {
          analyzedProfile = data as PortfolioAnalysisResponse;
        }
      } else {
        const response = await fetch("/api/analyze-portfolio", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
          body: JSON.stringify({ portfolioUrl })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(getApiErrorMessage(response, data, "Could not analyze portfolio."));
        analyzedProfile = data as PortfolioAnalysisResponse;
      }

      setCurrentStep(1);
      setProfile(analyzedProfile);
      setStoredCandidateProfile(analyzedProfile);
      setMessage("Profile extracted. Confirm application details before searching jobs.");

      return analyzedProfile;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Something went wrong.");
      return null;
    } finally {
      setIsRunning(false);
    }
  }

  async function searchJobsAndBuildKits(profileForSearch = profile, detailsForSearch = applicationDetails, confirmedOverride = false, broadenSearch = false) {
    if (isRunning) return;

    if (!profileForSearch) {
      setMessage("Analyze your CV or portfolio first.");
      return;
    }

    if (!jobSearchConnected) {
      setMessage("Job search API not connected yet.");
      return;
    }

    const cleanedDetailsForSearch = cleanApplicationDetails(detailsForSearch);

    const missingForSearch = getMissingRequiredApplicationDetails(cleanedDetailsForSearch);

    if (missingForSearch.length || (!detailsConfirmed && !confirmedOverride)) {
      setMessage(missingForSearch.length ? `Missing required fields: ${missingForSearch.join(", ")}` : "Confirm required application details before searching jobs.");
      return;
    }

    setIsRunning(true);
    setMessage("");
    setLastSearchQuery("");
    setRetrySuggestions([]);
    setSearchDebug(null);

    try {
      setCurrentStep(2);
      const searchPreferences = { ...buildPreferences(profileForSearch, cleanedDetailsForSearch), broadenSearch };
      const response = await fetch("/api/search-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
        body: JSON.stringify({
          profile: profileToMatchProfile(profileForSearch),
          preferences: searchPreferences
        })
      });
      const payload = (await response.json()) as JobSearchResponse;
      if (!response.ok) throw new Error(getApiErrorMessage(response, payload, "Job search failed."));

      setCurrentStep(3);
      const liveJobs = (payload.jobs || []).map(normalizeLiveJob);
      setJobs(liveJobs);
      setStoredLiveJobs(liveJobs);
      updateSelectedJobIds([]);
      updatePreparedJobIds([]);
      setSelectedJobId(liveJobs[0]?.id || "");
      setLastSearchQuery(payload.query || "");
      setRetrySuggestions(payload.retrySuggestions || []);
      setSearchDebug(payload.debug || null);

      setCurrentStep(4);
      setMessage(payload.message || (liveJobs.length ? `${liveJobs.length} jobs found. Select jobs to review and prepare applications.` : "No live jobs found for these filters."));
      window.setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setIsRunning(false);
    }
  }

  async function analyzeAndFindJobs() {
    if (!profile) {
      await analyzeCandidate();
      return;
    }

    await searchJobsAndBuildKits(profile, applicationDetails);
  }

  async function copySelectedKit(job: LiveJobResult) {
    if (!hasUnlockedApplicationKit(job)) {
      setSelectedJobId(job.id);
      setMessage("Prepare this kit first. One credit is used only when you apply, fill, or copy the full kit.");
      return;
    }

    const hasCredits = await consumeApplicationFlowCredit(job);
    if (!hasCredits) {
      return;
    }

    await copyValue([
      kitToText(job, profile),
      "",
      "Candidate application details:",
      applicationDetailsToText(applicationDetails)
    ].filter(Boolean).join("\n"), "Application kit copied.");
    updateJobStatus(job, "kit_copied");
    trackApplication(job, "Application kit copied. Ready for manual submission.", "kit_copied", { showMessage: false });
  }

  function renderApplicationKit(job: LiveJobResult) {
    const mode = detectApplicationMode(job);
    const isPrepared = preparedJobIds.includes(job.id);
    const isUnlocked = hasUnlockedApplicationKit(job);
    const canRun = Boolean(isUnlocked && requiredDetailsFilled && autoApplyBusyJobId !== job.id);
    const showReview = autoApplyReview && autoApplyReviewJobId === job.id && mode === "supported_auto_apply";

    if (!isUnlocked) {
      return (
        <div key={job.id} ref={job.id === selectedJobId ? selectedKitRef : undefined} className="jm-panel muted readable-card">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="jm-queue-title mb-2">Application kit preview</p>
              <p className="text-sm text-slate-600">Role: {job.title}</p>
              <p className="mt-1 text-xs text-slate-600">Company: {job.company}</p>
              <p className="mt-1 text-xs text-slate-600">Location: {job.location}</p>
              <p className="mt-1 text-xs text-slate-600">Source: {job.source}</p>
            </div>
            <span className="readable-dark-pill rounded-full border px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]">
              {job.matchScore}%
            </span>
          </div>

          <p className="mt-4 text-sm font-semibold text-slate-700">Prepare this kit for free. One credit is used when you apply.</p>
          <p className="mt-2 text-xs leading-5 text-slate-600">
            You can review the tailored resume bullets, cover letter, recruiter message, and answers before spending a credit. Copy Full Kit, Auto Apply, Fill Application, and Apply Assist use 1 credit.
          </p>

          <div className="jm-action-row">
            <button
              type="button"
              className="jm-copy-btn disabled:cursor-not-allowed disabled:opacity-45"
              disabled={creditsLoading}
              onClick={() => void prepareJobsByIds([job.id])}
            >
              Prepare Kit
            </button>
            <button
              aria-label={`Open ${job.title}`}
              className="jm-secondary-cta disabled:cursor-not-allowed disabled:opacity-45"
              type="button"
              disabled={!isExternalJobUrl(job.jobUrl)}
              onClick={() => openSelectedJob(job)}
            >
              Open Job
            </button>
          </div>

          {!creditsLoading && credits.totalCredits <= 0 ? (
            <div className="mt-4 rounded-[18px] border border-slate-200 bg-white/70 p-4">
              <p className="text-sm font-semibold text-slate-700">
                {credits.isDevTestAccount ? "Local dev account has 0 credits. You can prepare kits, but applying needs a test credit." : lockedCreditMessage()}
              </p>
              <div className="mt-3 flex flex-wrap gap-3">
                {credits.isDevTestAccount ? (
                  <button type="button" className="jm-copy-btn" onClick={() => void addLocalTestCredit()}>
                    Add 1 test credit
                  </button>
                ) : (
                  <>
                    <a className="jm-copy-btn" href="/dashboard/payment">Buy 20 applications — ₹199</a>
                    <a className="jm-copy-btn" href="/dashboard/payment">Buy 50 applications — ₹399</a>
                  </>
                )}
              </div>
            </div>
          ) : null}
        </div>
      );
    }

    const kit = getApplicationKit(job, profile);

    return (
      <div key={job.id} ref={job.id === selectedJobId ? selectedKitRef : undefined} className="jm-panel muted readable-card">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="jm-queue-title mb-2">Application kit</p>
            <p className="text-sm text-slate-600">Role: {job.title}</p>
            <p className="mt-1 text-xs text-slate-600">Company: {job.company}</p>
          </div>
          <span className="readable-dark-pill rounded-full border px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]">
            {job.matchScore}%
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className={`ap-status-key ${isPrepared ? "verified" : "missing"}`}>
            {isPrepared ? "Prepared" : "Not prepared"}
          </span>
          <span className="ap-status-key outline">
            {platformLabel(job)}
          </span>
          <span className="readable-dark-pill rounded-full border px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]">
            {applicationModeLabel(mode)}
          </span>
          {!isPrepared ? (
            <button type="button" className="jm-copy-btn" onClick={() => void prepareJobsByIds([job.id])}>Prepare this job</button>
          ) : null}
        </div>

        <div className="jm-kit">
          <div className="jm-kit-section">
            <div className="jm-kit-head">
              <p className="jm-queue-title">Resume Bullets</p>
              <button type="button" className="jm-copy-btn" onClick={() => copyValue(kit.resumeBullets.map((bullet) => `- ${bullet}`).join("\n"), "Copied.")}>Copy</button>
            </div>
            <div className="space-y-2 text-xs leading-5 text-slate-600">
              {kit.resumeBullets.map((bullet) => <p key={bullet}>• {bullet}</p>)}
            </div>
          </div>

          <div className="jm-kit-section">
            <div className="jm-kit-head">
              <p className="jm-queue-title">Cover Letter</p>
              <button type="button" className="jm-copy-btn" onClick={() => copyValue(kit.coverLetter, "Cover letter copied.")}>Copy</button>
            </div>
            <p className="whitespace-pre-line text-xs leading-5 text-slate-600">{kit.coverLetter}</p>
          </div>

          <div className="jm-kit-section">
            <div className="jm-kit-head">
              <p className="jm-queue-title">Recruiter Message</p>
              <button type="button" className="jm-copy-btn" onClick={() => copyValue(kit.recruiterMessage, "Copied.")}>Copy</button>
            </div>
            <p className="whitespace-pre-line text-xs leading-5 text-slate-600">{kit.recruiterMessage}</p>
          </div>

          <div className="jm-kit-section">
            <div className="jm-kit-head">
              <p className="jm-queue-title">Application Answers</p>
              <button type="button" className="jm-copy-btn" onClick={() => copyValue(kit.applicationAnswers.map((answer) => `- ${answer}`).join("\n"), "Copied.")}>Copy</button>
            </div>
            <div className="space-y-2 text-xs leading-5 text-slate-600">
              {kit.applicationAnswers.map((answer) => <p key={answer}>• {answer}</p>)}
            </div>
          </div>
        </div>

        <p className="mt-3 text-xs leading-5 text-slate-600">{applicationModeHelperText(mode)}</p>
        <div className="jm-action-row">
          <button type="button" className="jm-secondary-cta" onClick={() => copySelectedKit(job)}>Copy Full Kit</button>
          <button
            aria-label={`Open ${job.title}`}
            className="jm-secondary-cta disabled:cursor-not-allowed disabled:opacity-45"
            type="button"
            disabled={!isExternalJobUrl(job.jobUrl)}
            onClick={() => openSelectedJob(job)}
          >
            Open Job
          </button>
        </div>
        {!isExternalJobUrl(job.jobUrl) ? <p className="mt-2 text-xs text-slate-600">Job link unavailable from provider.</p> : null}
        <button className="jm-cta mt-2 py-3 disabled:cursor-not-allowed disabled:opacity-45" type="button" disabled={!canRun} onClick={() => autoApply(job)}>
          {applicationModeButtonLabel(mode)}
        </button>
        {!isPrepared ? <p className="mt-2 text-xs text-slate-600">Prepare this selected job before applying.</p> : null}
        {!requiredDetailsFilled ? <p className="mt-2 text-xs text-slate-600">Missing required fields: {missingRequiredDetails.join(", ")}</p> : null}
        {mode === "supported_auto_apply" && !cvFile ? <p className="mt-2 text-xs text-slate-600">Re-upload your CV before Auto Apply so the file can be attached.</p> : null}

        {showReview ? (
          <div className="mt-3 rounded-xl border border-sky-300/20 bg-sky-500/10 p-3">
            <p className="jm-queue-title mb-2">Review before submit</p>
            <div className="space-y-1 text-xs leading-5 text-slate-600">
              <p>Company: <span className="text-slate-600">{autoApplyReview.company}</span></p>
              <p>Role: <span className="text-slate-600">{autoApplyReview.role}</span></p>
              <p>Full name: <span className="text-slate-600">{autoApplyReview.fullName}</span></p>
              <p>Email: <span className="text-slate-600">{autoApplyReview.email}</span></p>
              <p>Phone: <span className="text-slate-600">{autoApplyReview.phone}</span></p>
              <p>CV attached: <span className="text-slate-600">{autoApplyReview.cvAttached || "Missing"}</span></p>
            </div>
            <button
              className="jm-cta mt-3 py-3"
              type="button"
              disabled={autoApplyBusyJobId === job.id}
              onClick={async () => {
                const result = await runAutoApplyEngine(job, "confirm_submit", true);
                if (result.payload.status === "submitted") {
                  saveToTracker(job, "Application submitted.", "submitted");
                }
              }}
            >
              {autoApplyBusyJobId === job.id ? "Submitting..." : "Confirm Submit"}
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  async function copyValue(text: string, successMessage = "Copied.") {
    const result = await safeCopyText(text);

    if (result.status === "manual") {
      setManualCopyText(result.text);
      setMessage("Copy blocked. Select and copy manually.");
      return result;
    }

    setManualCopyText("");
    setMessage(successMessage);
    return result;
  }

  function openSelectedJob(job: LiveJobResult) {
    if (!isExternalJobUrl(job.jobUrl)) {
      setMessage("Job link unavailable from provider.");
      setManualJobUrl("");
      return false;
    }

    console.log("Opening job URL:", job.jobUrl);
    const opened = window.open(job.jobUrl, "_blank", "noopener,noreferrer");

    if (!opened) {
      setManualJobUrl(job.jobUrl);
      setMessage("Popup blocked. Use the Open Job button or copy the job link.");
      return false;
    }

    setManualJobUrl("");
    return true;
  }

  function saveToTracker(job: LiveJobResult, note = "Application kit ready. Submit it on the job page.", status: LiveJobResult["status"] = "manual_submit_required") {
    trackApplication(job, note, status);
  }

  async function runApplyAssist(
    job: LiveJobResult,
    status: LiveJobResult["status"] = "manual_submit_required",
    options: { consumeCredit?: boolean } = {}
  ) {
    if (!hasUnlockedApplicationKit(job)) {
      setSelectedJobId(job.id);
      setMessage("Prepare this kit first. One credit is used only when you apply, fill, or copy the full kit.");
      return;
    }

    if (options.consumeCredit !== false) {
      const hasCredits = await consumeApplicationFlowCredit(job);
      if (!hasCredits) {
        return;
      }
    }

    const copyResult = await copyValue(
      [
        kitToText(job, profile),
        "",
        "Candidate application details:",
        applicationDetailsToText(applicationDetails)
      ].filter(Boolean).join("\n"),
      "Application kit copied."
    );
    const opened = openSelectedJob(job);

    saveToTracker(
      job,
      "Apply Assist. Application kit is ready; submit manually on the job page.",
      status
    );

    if (copyResult?.status === "manual") {
      setMessage(opened
        ? "Apply Assist: copy blocked. Select and copy manually, then submit on the job page."
        : "Apply Assist: copy blocked and popup was blocked. Select and copy manually, then use Open Job.");
      return;
    }

    setMessage(opened
      ? "Apply Assist: application kit copied. Submit manually on the job page."
      : "Apply Assist: application kit copied. Popup blocked, use Open Job.");
  }

  async function runAutoApplyEngine(job: LiveJobResult, action: "prepare" | "confirm_submit", userApprovedSubmit = false) {
    if (!hasUnlockedApplicationKit(job)) {
      setSelectedJobId(job.id);
      setMessage("Prepare this kit first. One credit is used only when you apply, fill, or copy the full kit.");
      return {
        response: null,
        payload: {
          ok: false,
          message: "Prepare this kit first. One credit is used only when you apply, fill, or copy the full kit."
        }
      };
    }

    if (autoApplyBusyJobId) {
      const payload = { message: "Auto Apply is already running for this job." };
      setMessage(payload.message);
      return { response: null, payload };
    }

    setAutoApplyBusyJobId(job.id);

    try {
      const kit = getApplicationKit(job, profile);
      const resumeFile = cvFile
        ? {
            name: cvFile.name,
            base64: await fileToBase64(cvFile),
            type: cvFile.type || "application/pdf"
          }
        : undefined;
      const response = await fetch(action === "confirm_submit" ? "/api/auto-apply/submit" : "/api/auto-apply", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
        body: JSON.stringify({
          action,
          jobId: job.id,
          job,
          applicationDetails: cleanApplicationDetails(applicationDetails),
          applicationKit: kit,
          userApprovedSubmit,
          resumeFile
        })
      });
      const payload = await response.json();

      if (!response.ok) {
        setMessage(getApiErrorMessage(response, payload, "Auto Apply failed before submission."));
        return { response, payload };
      }

      if (payload.reviewSummary && payload.applicationMode === "supported_auto_apply") {
        setAutoApplyReview(payload.reviewSummary);
        setAutoApplyReviewJobId(job.id);
      } else if (action === "prepare") {
        setAutoApplyReview(null);
        setAutoApplyReviewJobId("");
      }

      if (payload.status) {
        const status = payload.status as LiveJobStatus;
        trackApplication(job, payload.message || "Application status updated.", status, { showMessage: false });
      }

      setMessage(payload.message || "Auto Apply engine finished.");
      return { response, payload };
    } finally {
      setAutoApplyBusyJobId("");
    }
  }

  async function applyNow(job: LiveJobResult) {
    setSelectedJobId(job.id);

    if (!hasUnlockedApplicationKit(job)) {
      setMessage("Prepare this kit first. One credit is used only when you apply, fill, or copy the full kit.");
      return;
    }

    if (!cvFile && !applicationDetails.cvFileName) {
      setMessage("Upload your CV before applying.");
      return;
    }

    if (!requiredDetailsFilled) {
      setMessage(`Missing required fields: ${missingRequiredDetails.join(", ")}`);
      return;
    }

    const confirmedDetails = cleanApplicationDetails(applicationDetails);
    setApplicationDetails(confirmedDetails);
    setStoredApplicationDetails(confirmedDetails);
    setDetailsConfirmed(true);

    const mode = detectApplicationMode(job);

    if (mode === "supported_auto_apply" && !cvFile) {
      setMessage("Re-upload your CV before Auto Apply so ApplyPilot can attach the file.");
      return;
    }

    if (mode === "supported_auto_apply") {
      try {
        await runAutoApplyEngine(job, "prepare");
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Auto Apply failed before submission.");
      }
      return;
    }

    if (mode === "browser_assisted_apply") {
      const result = await runAutoApplyEngine(job, "prepare");
      if (!result.response?.ok) return;
      await runApplyAssist(job, "filling_form", { consumeCredit: false });
      return;
    }

    if (mode === "manual_submit_required" || mode === "unsupported") {
      await runApplyAssist(job, mode === "unsupported" ? "unsupported" : "manual_submit_required");
      return;
    }

    setMessage("Application kit is shown below. Review first, then copy the kit if needed.");
  }

  async function autoApply(job: LiveJobResult) {
    if (!preparedJobIds.includes(job.id)) {
      setMessage("Prepare this selected job before applying.");
      return;
    }

    if (!hasUnlockedApplicationKit(job)) {
      setMessage("Prepare this kit first. One credit is used only when you apply, fill, or copy the full kit.");
      return;
    }

    if (!cvFile && !applicationDetails.cvFileName) {
      setMessage("Upload your CV before applying.");
      return;
    }

    if (!requiredDetailsFilled) {
      setMessage(`Missing required fields: ${missingRequiredDetails.join(", ")}`);
      return;
    }

    await applyNow(job);
  }

  return (
    <div className="jm-canvas">
      {message ? (
        <div className="jm-toast">
          {message}
        </div>
      ) : null}

      {!creditsLoading && credits.totalCredits <= 0 ? (
        <section className="card readable-card p-4">
          <p className="text-sm font-semibold text-slate-100">
            {credits.isDevTestAccount
              ? "Local dev account has 0 credits. You can prepare kits, but applying needs a test credit."
              : lockedCreditMessage()}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            {credits.isDevTestAccount ? (
              <button type="button" className="jm-copy-btn" onClick={() => void addLocalTestCredit()}>
                Add 1 test credit
              </button>
            ) : (
              <>
                <a className="jm-copy-btn" href="/dashboard/payment">Buy 20 applications — ₹199</a>
                <a className="jm-copy-btn" href="/dashboard/payment">Buy 50 applications — ₹399</a>
              </>
            )}
          </div>
        </section>
      ) : null}

      <section className="card ap-stats-card">
        <div className="ap-section-head">
          <p className="ap-eyebrow">This week</p>
          <span className="ap-pill ap-pill-light">
            {credits.isDevTestAccount ? "Development test account" : "Live workspace"}
          </span>
        </div>
        <div className="ap-stats">
          <div className="ap-stat">
            <div className="ap-stat-num">{jobs.length || 0}</div>
            <div className="ap-stat-label">Roles scanned</div>
          </div>
          <div className="ap-stat lime">
            <div className="ap-stat-num">{preparedReadyJobs.length || 0}</div>
            <div className="ap-stat-label">Ready to apply</div>
          </div>
          <div className="ap-stat pink">
            <div className="ap-stat-num">{preparedReviewJobs.length || 0}</div>
            <div className="ap-stat-label">Need review</div>
          </div>
          <div className="ap-stat sky">
            <div className="ap-stat-num">{processedJobs.length || 0}</div>
            <div className="ap-stat-label">Tracked</div>
          </div>
          <div className="ap-stat">
            <div className="ap-stat-num">{creditsLoading ? "..." : credits.totalCredits}</div>
            <div className="ap-stat-label">
              {credits.isDevTestAccount ? "Test credits remaining" : "Applications remaining"}
            </div>
            {credits.isDevTestAccount ? (
              <button type="button" className="jm-copy-btn mt-3" onClick={() => void addLocalTestCredit()}>
                Add 1 test credit
              </button>
            ) : null}
          </div>
        </div>
      </section>

      <div className="ap-connector"><span /></div>

      <div className="jm-flow-grid">
      <div className="jm-screen">
        <div className="flex items-center justify-between">
          <span className="jm-step">Step 01</span>
          <StatusPill label={jobSearchConnected ? "Ready" : "Needs API"} />
        </div>
        <h3 className="jm-h">Let's start with you.</h3>
        <p className="jm-sub">Drop your CV or paste a portfolio link. ApplyPilot reads it, finds live jobs, and prepares the kits.</p>

        <label className="jm-upload-zone block cursor-pointer">
          <div className="jm-upload-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          </div>
          <p className="jm-upload-title">{cvFile ? cvFile.name : applicationDetails.cvFileName || "Drop your CV here"}</p>
          <p className="jm-upload-hint">PDF, TXT, MD</p>
          <input className="hidden" type="file" accept=".pdf,.txt,.md" onChange={(event) => handleCvFile(event.target.files?.[0] || null)} />
        </label>

        <div className="jm-or">OR</div>

        <div className="jm-link-input">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          </svg>
          <input value={portfolioUrl} onChange={(event) => {
            setPortfolioUrl(event.target.value);
            setProfile(null);
            setJobs([]);
            setStoredLiveJobs([]);
            setSelectedJobId("");
            updateSelectedJobIds([]);
            updatePreparedJobIds([]);
            setDetailsConfirmed(false);
          }} placeholder="portfolio.yourname.io" />
        </div>

        {!profile && !isRunning ? (
          <button className="jm-cta" type="button" onClick={analyzeAndFindJobs} disabled={isRunning}>
            {mainCtaLabel}
          </button>
        ) : (
          profile ? <p className="mt-3 text-xs leading-5 text-slate-600">Review the extracted details below, then use one button to confirm and search jobs.</p> : null
        )}
        {profile && !canSearchJobs ? <p className="mt-2 text-xs leading-5 text-slate-600">Review missing or uncertain fields below, then confirm details to unlock job search.</p> : null}
        {isRunning ? <LoadingPanel label={steps[Math.max(0, currentStep)] || "Working..."} /> : null}
        {message ? <p className="mt-3 text-xs leading-5 text-slate-600">{message}</p> : null}
      </div>

      <div className="jm-screen">
        <div className="flex items-center justify-between">
          <span className="jm-step">Step 02</span>
          <StatusPill label={profile ? "Analyzed" : currentStep >= 1 ? "Reading" : "Waiting"} />
        </div>
        <h3 className="jm-h">Candidate read.</h3>
        <p className="jm-sub">Here's what we picked up. The profile below powers search, scoring, and application kits.</p>

        <div className="jm-display">
          <div className="jm-display-head">
            <span><span className="jm-dot" />CV PARSED</span>
            <span>v1.2</span>
          </div>
          <div className="jm-name-pixel">{profile ? profile.positioningLine.slice(0, 22).toUpperCase() : "WAITING"}</div>
          <div className="jm-role-mono">→ {profile ? `${profile.roleCategory.toUpperCase()} · ${profile.experienceLevel.toUpperCase()}` : "UPLOAD TO START"}</div>
          <div className="jm-skills">
            {(profile?.skills.length ? profile.skills : ["CV", "Portfolio", "Live jobs"]).slice(0, 5).map((skill) => <span key={skill} className="jm-skill">{skill}</span>)}
            {profile && profile.skills.length > 5 ? <span className="jm-skill">+{profile.skills.length - 5} more</span> : null}
          </div>
        </div>

        {profile ? (
          <div className="jm-panel">
            <p className="jm-queue-title">Profile</p>
            <p className="mt-2 text-sm font-medium leading-6 text-slate-700">{profile.positioningLine}</p>
            <p className="mt-2 whitespace-pre-line text-xs leading-5 text-slate-600">{profile.summary}</p>
          </div>
        ) : null}

        {profile ? (
          <div className="jm-panel">
            <div className="flex items-center justify-between gap-3">
              <p className="jm-queue-title">Confirm application details</p>
              <span className={`ap-status-key ${detailsConfirmed ? "verified" : "outline"}`}>
                {detailsConfirmed ? "Confirmed" : "Required"}
              </span>
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-600">Required fields only. Optional fields are hidden below.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">Name: <DetailBadge value={fieldConfidence?.fullName} fallback={applicationDetails.fullName ? "medium" : "missing"} verified={detailsConfirmed && Boolean(applicationDetails.fullName)} /></span>
                <input value={applicationDetails.fullName} onChange={(event) => updateApplicationDetails({ fullName: event.target.value })} placeholder="Name" />
              </label>
              <label className="block">
                <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">Email: <DetailBadge value={fieldConfidence?.email} fallback={applicationDetails.email ? "medium" : "missing"} verified={detailsConfirmed && Boolean(applicationDetails.email)} /></span>
                <input value={applicationDetails.email} onChange={(event) => updateApplicationDetails({ email: event.target.value })} placeholder="Email" />
              </label>
              <label className="block">
                <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">Phone: <DetailBadge value={fieldConfidence?.phone} fallback={applicationDetails.phone ? "medium" : "missing"} verified={detailsConfirmed && Boolean(applicationDetails.phone)} /></span>
                <input value={applicationDetails.phone} onChange={(event) => updateApplicationDetails({ phone: event.target.value })} placeholder="Phone" />
              </label>
              <label className="block">
                <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">Location: <DetailBadge value={fieldConfidence?.currentLocation} fallback={applicationDetails.currentLocation ? "medium" : "missing"} verified={detailsConfirmed && Boolean(applicationDetails.currentLocation)} /></span>
                <input value={applicationDetails.currentLocation} onChange={(event) => updateApplicationDetails({ currentLocation: event.target.value })} placeholder="Location" />
              </label>
              <label className="block">
                <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">Portfolio: <DetailBadge value={fieldConfidence?.portfolioUrl} fallback={applicationDetails.portfolioUrl ? "medium" : "missing"} verified={detailsConfirmed && Boolean(applicationDetails.portfolioUrl)} /></span>
                <input value={applicationDetails.portfolioUrl} onChange={(event) => updateApplicationDetails({ portfolioUrl: event.target.value })} placeholder="Portfolio" />
              </label>
              <label className="block">
                <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">LinkedIn: <DetailBadge value={fieldConfidence?.linkedinUrl} fallback={applicationDetails.linkedinUrl ? "medium" : "missing"} verified={detailsConfirmed && Boolean(applicationDetails.linkedinUrl)} /></span>
                <input value={applicationDetails.linkedinUrl} onChange={(event) => updateApplicationDetails({ linkedinUrl: event.target.value })} placeholder="LinkedIn" />
              </label>
              <label className="block">
                <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">CV file <DetailBadge value={applicationDetails.cvFileName ? undefined : "missing"} verified={detailsConfirmed && Boolean(applicationDetails.cvFileName)} /></span>
                <input value={applicationDetails.cvFileName} onChange={(event) => updateApplicationDetails({ cvFileName: event.target.value })} placeholder="CV file" />
              </label>
            </div>
            <details className="jm-panel muted">
              <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.12em] text-slate-700">Optional details</summary>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">GitHub <DetailBadge value={fieldConfidence?.githubUrl} /></span>
                  <input value={applicationDetails.githubUrl} onChange={(event) => updateApplicationDetails({ githubUrl: event.target.value })} placeholder="GitHub" />
                </label>
                <label className="block">
                  <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">Notice period <DetailBadge value={fieldConfidence?.noticePeriod} /></span>
                  <div className="jm-link-input">
                    <select value={applicationDetails.noticePeriod} onChange={(event) => updateApplicationDetails({ noticePeriod: event.target.value })}>
                      <option value="">Select notice period</option>
                      <option value="Immediate">Immediate</option>
                      <option value="15 days">15 days</option>
                      <option value="30 days">30 days</option>
                      <option value="60 days">60 days</option>
                      <option value="90 days">90 days</option>
                    </select>
                  </div>
                </label>
                <label className="block">
                  <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">Salary expectation <DetailBadge value={fieldConfidence?.salaryExpectation} /></span>
                  <input value={applicationDetails.expectedSalary} onChange={(event) => updateApplicationDetails({ expectedSalary: event.target.value })} placeholder="Negotiable" />
                </label>
                <label className="block">
                  <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">Work authorization <DetailBadge value={fieldConfidence?.workAuthorization} /></span>
                  <div className="jm-link-input">
                    <select value={applicationDetails.workAuthorization} onChange={(event) => updateApplicationDetails({ workAuthorization: event.target.value })}>
                      <option value="">Select work authorization</option>
                      <option value="Authorized to work in India">Authorized to work in India</option>
                      <option value="Need visa sponsorship">Need visa sponsorship</option>
                      <option value="Open to remote contract">Open to remote contract</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </label>
                <label className="block">
                  <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">Preferred locations <DetailBadge value={fieldConfidence?.preferredLocations} /></span>
                  <input value={applicationDetails.preferredLocations} onChange={(event) => updateApplicationDetails({ preferredLocations: event.target.value })} placeholder="India, Remote" />
                </label>
                <label className="block">
                  <span className="mb-1 flex items-center justify-between text-[11px] text-slate-600">Remote preference <DetailBadge value={fieldConfidence?.remotePreference} /></span>
                  <div className="jm-link-input">
                    <select value={applicationDetails.remotePreference} onChange={(event) => updateApplicationDetails({ remotePreference: event.target.value })}>
                      <option value="Remote allowed">Remote allowed</option>
                      <option value="Remote only">Remote only</option>
                      <option value="Hybrid">Hybrid</option>
                      <option value="On-site">On-site</option>
                      <option value="Hybrid or on-site">Hybrid or on-site</option>
                      <option value="No preference">No preference</option>
                    </select>
                  </div>
                </label>
              </div>
            </details>
            <button
              className="jm-cta mt-3 py-3 disabled:cursor-not-allowed disabled:opacity-45"
              type="button"
              disabled={!requiredDetailsFilled || isRunning}
              onClick={() => {
                const confirmedDetails = cleanApplicationDetails(applicationDetails);
                setApplicationDetails(confirmedDetails);
                setStoredApplicationDetails(confirmedDetails);
                setDetailsConfirmed(isApplicationDetailsReady(confirmedDetails));
                searchJobsAndBuildKits(profile, confirmedDetails, true);
              }}
            >
              {isRunning ? "Searching jobs..." : "Confirm Details & Search Jobs"}
            </button>
            {!requiredDetailsFilled ? (
              <p className="mt-2 text-xs leading-5 text-slate-600">Missing required fields: {missingRequiredDetails.join(", ")}</p>
            ) : null}
          </div>
        ) : null}
      </div>
      </div>

      <div className="ap-connector"><span /></div>

      <div ref={resultsRef} className="jm-screen">
        <div className="flex items-center justify-between">
          <span className="jm-step">Step 03</span>
          <StatusPill label={`${jobs.length} live`} />
        </div>
        <h3 className="jm-h">Live matches.</h3>
        <p className="jm-sub">ApplyPilot auto-submits where supported. For restricted job boards, it prepares your application and guides manual submission.</p>

        <div className="jm-tabs">
          <button type="button" className={`jm-tab ${jobFilter === "all" ? "active" : ""}`} onClick={() => setJobFilter("all")}>Show All · {jobs.length}</button>
          <button type="button" className={`jm-tab ${jobFilter === "auto" ? "active" : ""}`} onClick={() => setJobFilter("auto")}>Auto Apply Supported · {autoApplySupportedJobs.length}</button>
          <button type="button" className={`jm-tab ${jobFilter === "fill" ? "active" : ""}`} onClick={() => setJobFilter("fill")}>Fill Supported · {fillSupportedJobs.length}</button>
          <button type="button" className={`jm-tab ${jobFilter === "manual" ? "active" : ""}`} onClick={() => setJobFilter("manual")}>Manual Submit · {manualSubmitJobs.length}</button>
        </div>
        {!autoApplySupportedJobs.length && jobs.length ? (
          <p className="mt-2 text-xs leading-5 text-slate-600">No Auto Apply Supported jobs found yet. Showing {applyAssistJobs.length} Apply Assist job{applyAssistJobs.length === 1 ? "" : "s"} instead.</p>
        ) : null}
        <div className="jm-panel muted">
          <div className="jm-panel-row">
          <p className="jm-helper">Initial search uses 3 focused queries. Broaden only when you want worldwide results.</p>
          <button
            type="button"
            className="jm-secondary-cta inline"
            disabled={!profile || isRunning || !detailsConfirmed}
            onClick={() => searchJobsAndBuildKits(profile, applicationDetails, true, true)}
          >
            {isRunning ? "Searching..." : "Broaden search worldwide"}
          </button>
          </div>
        </div>
        <div className="jm-panel">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="jm-queue-title">Selected jobs · {selectedJobsForApply.length}</p>
              <p className="mt-1 text-xs leading-5 text-slate-600">Select jobs, then prepare the applications.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="jm-copy-btn" onClick={selectReadyJobs}>Select 85%+</button>
            </div>
          </div>
          <button
            type="button"
            className="jm-cta mt-3 py-3 disabled:cursor-not-allowed disabled:opacity-45"
            disabled={!selectedJobsForApply.length}
            onClick={prepareSelectedJobs}
          >
            {currentStep === 4 && selectedJobsForApply.length ? "Prepare Selected Jobs" : "Prepare Selected Jobs"}
          </button>
        </div>
        {visibleJobs.length ? visibleJobs.slice(0, 5).map((job) => (
          <div key={job.id} className={`jm-job ${job.matchScore >= READY_TO_APPLY_SCORE ? "highlight" : ""}`}>
            <div className="jm-job-head">
              <div className="flex items-start gap-3">
                <input
                  aria-label={`Select ${job.title} at ${job.company}`}
                  type="checkbox"
                  checked={selectedJobIdsForApply.includes(job.id)}
                  onChange={() => toggleJobForApply(job)}
                  className="mt-1 h-5 w-5 shrink-0 rounded border-sky-300/35 bg-slate-100 p-0 text-slate-7000"
                />
                <div>
                <p className="jm-job-co">Company: {job.company}</p>
                <p className="jm-job-title">Role: {job.title}</p>
                <p className="jm-job-co">{job.location}</p>
                  {preparedJobIds.includes(job.id) ? <p className="mt-2 text-[11px] uppercase tracking-[0.12em] text-slate-700">Application kit prepared</p> : null}
                </div>
              </div>
              <div className={`jm-match-circle ${job.matchScore < READY_TO_APPLY_SCORE ? "warn" : ""}`}>
                {job.matchScore}%
              </div>
            </div>
            <div className="jm-job-meta">
              <span>Platform: {platformLabel(job)}</span>
              <span>·</span>
              <span>{job.source}</span>
              <span>·</span>
              <span>{job.postedAt || "Live role"}</span>
              <span>·</span>
              <span>{applicationModeLabel(detectApplicationMode(job))}</span>
              <span>·</span>
              <span>{readinessLabel(job)}</span>
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-600">Reason: {applicationModeReason(job, detectApplicationMode(job))}</p>
            <div className="jm-copy-row mt-3">
              <button type="button" className="jm-copy-btn" onClick={() => reviewJobKit(job)}>Review Kit</button>
            </div>
          </div>
        )) : (
          <div className="jm-job">
            <p className="jm-job-title">{jobs.length ? "No jobs in this filter" : "No live jobs yet"}</p>
            <p className="jm-job-co">{jobs.length ? "Switch tabs to view other matches." : "Run Analyze & Find Jobs to search JSearch."}</p>
          </div>
        )}

        {lastSearchQuery && !jobs.length ? (
          <div className="jm-panel muted text-xs leading-5 text-slate-600">
            <p className="text-slate-600">Query: {lastSearchQuery}</p>
            {searchDebug ? <p>Provider: {searchDebug.provider || "None"} · API jobs: {searchDebug.totalJobsReturned}</p> : null}
            {retrySuggestions.slice(0, 2).map((suggestion) => <p key={suggestion}>• {suggestion}</p>)}
          </div>
        ) : null}
      </div>

      <div className="jm-screen">
        <div className="flex items-center justify-between">
          <span className="jm-step">Step 04</span>
          <StatusPill label={`${preparedJobs.length} prepared`} />
        </div>
        <h3 className="jm-h">Selected application queue.</h3>
        <p className="jm-sub">Auto Apply Supported jobs can submit through a tested adapter. Apply Assist jobs open the job page with your prepared kit for manual submission.</p>

        <div className="jm-summary">
          <div className="jm-stat">
            <p className="jm-stat-num sky">{preparedReadyJobs.length}</p>
            <p className="jm-stat-label">Ready · 85%+</p>
          </div>
          <div className="jm-stat">
            <p className="jm-stat-num muted">{preparedReviewJobs.length}</p>
            <p className="jm-stat-label">Manual review</p>
          </div>
        </div>

        <button
          type="button"
          className="jm-cta mt-3 py-3 disabled:cursor-not-allowed disabled:opacity-45"
          disabled={!preparedAutoApplyJobs.length || !requiredDetailsFilled}
          onClick={autoApplyReadyJobs}
        >
          Auto Apply Supported Jobs
        </button>
        {!preparedAutoApplyJobs.length && preparedReadyJobs.length ? (
          <p className="mt-2 text-xs leading-5 text-slate-600">No Auto Apply Supported jobs found. Use Apply Assist for these prepared jobs.</p>
        ) : null}
        {preparedAutoApplyJobs.length && !cvFile ? (
          <p className="mt-2 text-xs leading-5 text-slate-600">Re-upload your CV before Auto Apply so ApplyPilot can attach the file.</p>
        ) : null}

        <div className="jm-queue-head">
          <span className="jm-queue-title">Auto Apply Supported Jobs</span>
          <span className="jm-queue-count">● {preparedAutoApplyJobs.length}</span>
        </div>

        {(preparedAutoApplyJobs.length ? preparedAutoApplyJobs.slice(0, 4) : []).map((job) => (
            <div key={job.id} className="jm-queue-item detailed">
              <div className="jm-q-icon">✓</div>
              <div className="jm-q-body">
                <div className="jm-q-top">
                  <span className="jm-q-text">Company: {job.company}<br />Role: {job.title}</span>
                  <span className="jm-q-score">{job.matchScore}%</span>
                </div>
                <p className="jm-q-reason">Mode: {applicationModeLabel(detectApplicationMode(job))}</p>
                <div className="jm-copy-row mt-2">
                  <button type="button" className="jm-copy-btn" onClick={() => reviewJobKit(job)}>Review Kit</button>
                  <button
                    type="button"
                    className="jm-copy-btn disabled:cursor-not-allowed disabled:opacity-45"
                    disabled={!requiredDetailsFilled}
                    onClick={() => autoApply(job)}
                  >
                    {applicationModeButtonLabel(detectApplicationMode(job))}
                  </button>
                </div>
              </div>
              <span className="jm-q-status queued">QUEUE</span>
            </div>
        ))}

        {!preparedAutoApplyJobs.length ? (
          <div className="jm-queue-item detailed">
            <div className="jm-q-icon review">✎</div>
            <div className="jm-q-body">
              <span className="jm-q-text">No Auto Apply Supported jobs yet</span>
              <p className="jm-q-reason">{preparedJobs.length ? "Prepared jobs can still use Apply Assist." : "Select jobs above, then click Prepare Selected Jobs."}</p>
            </div>
            <span className="jm-q-status draft">WAIT</span>
          </div>
        ) : null}

        {preparedApplyAssistJobs.length ? (
          <div className="jm-panel muted">
            <p className="jm-queue-title mb-2">Apply Assist Jobs</p>
            <p className="mb-3 text-xs leading-5 text-slate-600">85%+ matches without tested submit adapters. ApplyPilot prepares the kit, opens the job page, and you submit manually.</p>
            <div className="space-y-2">
              {preparedApplyAssistJobs.slice(0, 4).map((job) => (
                <div key={job.id} className="jm-job">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm text-slate-600">{job.company}</p>
                      <p className="mt-1 text-xs leading-5 text-slate-600">{job.title}</p>
                      <p className="mt-1 text-xs leading-5 text-slate-600">Mode: {applicationModeLabel(detectApplicationMode(job))}</p>
                    </div>
                    <span className="jm-q-status draft">{job.matchScore}%</span>
                  </div>
                  <div className="jm-copy-row mt-2">
                    <button type="button" className="jm-copy-btn" onClick={() => reviewJobKit(job)}>Review Kit</button>
                    <button
                      type="button"
                      className="jm-copy-btn disabled:cursor-not-allowed disabled:opacity-45"
                      disabled={!requiredDetailsFilled}
                      onClick={() => autoApply(job)}
                    >
                      Apply Assist
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {preparedManualReviewOnlyJobs.length ? (
          <div className="jm-panel muted">
            <p className="jm-queue-title mb-2">Manual review selected jobs</p>
            <p className="mb-3 text-xs leading-5 text-slate-600">Below 85%. Review the gaps before deciding whether to apply.</p>
            <div className="space-y-2">
              {preparedManualReviewOnlyJobs.slice(0, 3).map((job) => (
                <div key={job.id} className="jm-job">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm text-slate-600">{job.company}</p>
                      <p className="mt-1 text-xs leading-5 text-slate-600">{job.title}</p>
                    </div>
                    <span className="jm-q-status draft">{job.matchScore}%</span>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-slate-600">{job.gaps[0] || "Review the requirements before applying."}</p>
                  <div className="jm-copy-row mt-2">
                    <button type="button" className="jm-copy-btn" onClick={() => reviewJobKit(job)}>Review Kit</button>
                    <button
                      type="button"
                      className="jm-copy-btn disabled:cursor-not-allowed disabled:opacity-45"
                      disabled={!requiredDetailsFilled}
                      onClick={() => autoApply(job)}
                    >
                      {applicationModeButtonLabel(detectApplicationMode(job))}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {preparedJobs.length ? (
          <div className="mt-4">
            <p className="jm-queue-title mb-2">Application kits · {preparedJobs.length}</p>
            {preparedJobs.map((job) => renderApplicationKit(job))}
          </div>
        ) : selectedJobsForApply.length ? (
          <div className="mt-4">
            <p className="jm-queue-title mb-2">Selected kit previews · {selectedJobsForApply.length}</p>
            <p className="mb-3 text-xs leading-5 text-slate-600">These previews use the current profile. Click Prepare Selected Jobs to generate and save final kits.</p>
            {selectedJobsForApply.map((job) => renderApplicationKit(job))}
          </div>
        ) : primarySelectedJob ? (
          renderApplicationKit(primarySelectedJob)
        ) : null}

        {manualCopyText ? (
          <div className="mt-3 rounded-xl border border-sky-300/20 bg-sky-500/10 p-3">
            <p className="text-xs font-medium text-slate-700">Copy blocked by browser. Press Cmd+C / Ctrl+C to copy manually.</p>
            <textarea
              ref={manualCopyRef}
              readOnly
              value={manualCopyText}
              onFocus={(event) => event.currentTarget.select()}
              className="mt-2 min-h-32 w-full rounded-xl border border-sky-300/15 bg-slate-100 p-3 text-xs leading-5 text-slate-700"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
