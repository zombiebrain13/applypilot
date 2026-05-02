import { ApplicationDetails, LiveJobResult, PortfolioAnalysisResponse } from "@/lib/types";

export const LIVE_JOBS_STORAGE_KEY = "applypilot.liveJobs";
export const PROCESSED_JOBS_STORAGE_KEY = "applypilot.processedJobs";
export const CANDIDATE_PROFILE_STORAGE_KEY = "applypilot.candidateProfile";
export const APPLICATION_DETAILS_STORAGE_KEY = "applypilot.applicationDetails";
export const SELECTED_JOB_IDS_STORAGE_KEY = "applypilot.selectedJobIds";
export const PREPARED_JOB_IDS_STORAGE_KEY = "applypilot.preparedJobIds";

const LEGACY_STORAGE_KEYS = [
  LIVE_JOBS_STORAGE_KEY,
  PROCESSED_JOBS_STORAGE_KEY,
  CANDIDATE_PROFILE_STORAGE_KEY,
  APPLICATION_DETAILS_STORAGE_KEY,
  SELECTED_JOB_IDS_STORAGE_KEY,
  PREPARED_JOB_IDS_STORAGE_KEY
];

let activeStorageUserId = "";

export type ProcessedJob = LiveJobResult & {
  appliedAt: string;
  notes: string;
};

function storageKey(baseKey: string) {
  if (!activeStorageUserId) return "";
  const suffix = baseKey.replace(/^applypilot\./, "");
  return `applypilot:${activeStorageUserId}:${suffix}`;
}

function readStorage<T>(baseKey: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  const key = storageKey(baseKey);
  if (!key) return fallback;

  try {
    return JSON.parse(window.localStorage.getItem(key) || JSON.stringify(fallback)) as T;
  } catch {
    return fallback;
  }
}

function writeStorage(baseKey: string, value: unknown) {
  if (typeof window === "undefined") return;
  const key = storageKey(baseKey);
  if (!key) return;
  window.localStorage.setItem(key, JSON.stringify(value));
}

export function setLiveJobStorageUserId(userId: string) {
  activeStorageUserId = userId;
}

export function clearLegacyApplyPilotLocalState() {
  if (typeof window === "undefined") return;
  for (const key of LEGACY_STORAGE_KEYS) {
    window.localStorage.removeItem(key);
  }
}

export function clearCurrentApplyPilotLocalState() {
  if (typeof window === "undefined") return;
  if (!activeStorageUserId) {
    clearLegacyApplyPilotLocalState();
    return;
  }

  for (const key of LEGACY_STORAGE_KEYS) {
    window.localStorage.removeItem(storageKey(key));
  }
}

export function clearAllApplyPilotLocalState() {
  if (typeof window === "undefined") return;
  const keys = Object.keys(window.localStorage);

  for (const key of keys) {
    if (key.startsWith("applypilot.")) window.localStorage.removeItem(key);
    if (key.startsWith("applypilot:")) window.localStorage.removeItem(key);
  }
}

export function getStoredLiveJobs() {
  return readStorage<LiveJobResult[]>(LIVE_JOBS_STORAGE_KEY, []);
}

export function setStoredLiveJobs(jobs: LiveJobResult[]) {
  writeStorage(LIVE_JOBS_STORAGE_KEY, jobs);
}

export function getProcessedJobs() {
  return readStorage<ProcessedJob[]>(PROCESSED_JOBS_STORAGE_KEY, []);
}

export function setProcessedJobs(jobs: ProcessedJob[]) {
  writeStorage(PROCESSED_JOBS_STORAGE_KEY, jobs);
}

export function getStoredCandidateProfile() {
  return readStorage<PortfolioAnalysisResponse | null>(CANDIDATE_PROFILE_STORAGE_KEY, null);
}

export function setStoredCandidateProfile(profile: PortfolioAnalysisResponse) {
  writeStorage(CANDIDATE_PROFILE_STORAGE_KEY, profile);
}

export function getStoredApplicationDetails() {
  return readStorage<ApplicationDetails | null>(APPLICATION_DETAILS_STORAGE_KEY, null);
}

export function setStoredApplicationDetails(details: ApplicationDetails) {
  writeStorage(APPLICATION_DETAILS_STORAGE_KEY, details);
}

export function getStoredSelectedJobIds() {
  return readStorage<string[]>(SELECTED_JOB_IDS_STORAGE_KEY, []);
}

export function setStoredSelectedJobIds(ids: string[]) {
  writeStorage(SELECTED_JOB_IDS_STORAGE_KEY, ids);
}

export function getStoredPreparedJobIds() {
  return readStorage<string[]>(PREPARED_JOB_IDS_STORAGE_KEY, []);
}

export function setStoredPreparedJobIds(ids: string[]) {
  writeStorage(PREPARED_JOB_IDS_STORAGE_KEY, ids);
}
