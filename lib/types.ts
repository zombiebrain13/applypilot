export type Readiness = "Ready to Apply" | "Review Needed" | "Not Recommended";

export interface ProfileAnalysis {
  summary: string;
  skills: string[];
  tools: string[];
  experienceType: string;
  portfolioCategory: string;
  targetRoles: string[];
}

export interface PortfolioAnalysisResponse {
  positioningLine: string;
  summary: string;
  skills: string[];
  tools: string[];
  bestFitRoles: string[];
  strengths: string[];
  edge: string;
  roleCategory: string;
  experienceLevel: string;
}

export type FitLevel = "Strong Fit" | "Good Fit" | "Possible Fit" | "Weak Fit";
export type ApplicationStatus =
  | "auto_apply_ready"
  | "manual_review_required"
  | "application_ready"
  | "ready_to_apply"
  | "applying"
  | "filling_form"
  | "awaiting_user_review"
  | "submitted"
  | "failed"
  | "manual_submit_required"
  | "matched"
  | "drafted"
  | "needs_review"
  | "approved"
  | "rejected"
  | "saved";

export interface JobMatchProfile {
  positioningLine: string;
  summary: string;
  skills: string[];
  tools: string[];
  bestFitRoles: string[];
  strengths: string[];
  roleCategory: string;
  experienceLevel: string;
}

export interface JobMatchResponse {
  matchScore: number;
  fitLevel: FitLevel;
  whyGoodFit: string[];
  gaps: string[];
  tailoredResumeBullets: string[];
  coverLetter: string;
  introMessage: string;
  commonApplicationAnswers: string[];
  applicationChecklist: string[];
}

export interface CandidateProfile {
  id: string;
  source: "portfolio" | "cv";
  sourceUrl?: string;
  positioningLine: string;
  summary: string;
  skills: string[];
  tools: string[];
  bestFitRoles: string[];
  experienceLevel: string;
}

export interface JobPreference {
  id: string;
  jobTitle: string;
  location: string;
  remote: string;
  experienceLevel: string;
  salary: string;
  jobType: string;
}

export type LiveJobStatus =
  | "auto_apply_ready"
  | "kit_copied"
  | "approved"
  | "manual_review_required"
  | "application_ready"
  | "ready_to_apply"
  | "applying"
  | "filling_form"
  | "awaiting_user_review"
  | "submitted"
  | "failed"
  | "unsupported"
  | "manual_submit_required";

export type ApplicationMode = "supported_auto_apply" | "browser_assisted_apply" | "manual_submit_required" | "unsupported";

export interface ApplicationDetails {
  fullName: string;
  email: string;
  phone: string;
  currentLocation: string;
  linkedinUrl: string;
  portfolioUrl: string;
  githubUrl: string;
  cvFileName: string;
  parsedCvText: string;
  noticePeriod: string;
  expectedSalary: string;
  workAuthorization: string;
  preferredLocations: string;
  remotePreference: string;
  workPreference?: string;
}

export type FieldConfidenceValue = "high" | "medium" | "low" | "missing";

export type ApplicationDetailsFieldConfidence = Record<
  | "fullName"
  | "email"
  | "phone"
  | "currentLocation"
  | "portfolioUrl"
  | "linkedinUrl"
  | "githubUrl"
  | "noticePeriod"
  | "salaryExpectation"
  | "workAuthorization"
  | "preferredLocations"
  | "remotePreference",
  FieldConfidenceValue
>;

export interface CvAnalysisResponse {
  candidateProfile: PortfolioAnalysisResponse;
  applicationDetails: {
    fullName: string;
    email: string;
    phone: string;
    currentLocation: string;
    portfolioUrl: string;
    linkedinUrl: string;
    githubUrl: string;
    resumeFileName: string;
    noticePeriod: string;
    salaryExpectation: string;
    workAuthorization: string;
    preferredLocations: string;
    remotePreference: string;
    yearsOfExperience?: string;
    currentRole?: string;
  };
  fieldConfidence: ApplicationDetailsFieldConfidence;
}

export interface JobSearchPreferences {
  role: string;
  location: string;
  remote: string;
  experienceLevel: string;
  jobType: string;
  workAuthorization?: string;
  noticePeriod?: string;
  searchIntentText?: string;
  locationScope?: "india" | "bangalore" | "uae" | "europe" | "worldwide_remote" | "custom";
  countryPriority?: string[];
  rolePriority?: string[];
  excludeCountries?: string[];
  broadenSearch?: boolean;
}

export interface ApplicationKit {
  resumeBullets: string[];
  coverLetter: string;
  recruiterMessage: string;
  applicationAnswers: string[];
  checklist: string[];
}

export interface LiveJobResult {
  id: string;
  title: string;
  company: string;
  location: string;
  source: string;
  jobUrl: string;
  postedAt: string | null;
  description: string;
  matchScore: number;
  roleMatch?: string;
  locationMatch?: string;
  workMode?: string;
  applicationMode: ApplicationMode;
  status: LiveJobStatus;
  fitReason: string;
  gaps: string[];
  applicationKit: ApplicationKit;
}

export interface JobSearchResponse {
  jobs: LiveJobResult[];
  message?: string;
  provider?: string;
  query?: string;
  retrySuggestions?: string[];
  debug?: {
    provider?: string;
    queriesAttempted: string[];
    locationsAttempted: string[];
    searchScope?: string;
    totalJobsReturned: number;
    parsedIntent?: {
      roles: string[];
      countries: string[];
      cities: string[];
      regions: string[];
      workModes: string[];
      seniority: string[];
      jobTypes: string[];
      exclusions: string[];
    };
    jobsReturnedPerQuery?: Array<{ query: string; count: number }>;
    duplicatesRemoved?: number;
    filtersApplied?: string[];
    apiError?: string;
  };
}

export interface SavedJob {
  id: string;
  company: string;
  role: string;
  location: string;
  source: "supported" | "linkedin" | "indeed" | "blocked";
  jobUrl: string;
  matchScore: number;
  status: ApplicationStatus;
}

export interface ApplicationDraft {
  id: string;
  jobId: string;
  company: string;
  role: string;
  jobUrl: string;
  status: ApplicationStatus;
  resumeBullets: string[];
  coverLetter: string;
  recruiterMessage: string;
  applicationAnswers: string[];
  autoSubmitMode: "supported_auto_fill" | "manual_submit_required";
}

export interface ApplicationTracker {
  id: string;
  company: string;
  role: string;
  jobUrl: string;
  matchScore: number;
  status: ApplicationStatus;
  appliedAt: string;
  notes: string;
}

export interface ApiEnvelope<T> {
  data: T;
  warning?: string;
  source?: "openai" | "mock";
}

export interface JobAnalysisResponse {
  jobTitle: string;
  company: string;
  requiredSkills: string[];
  experienceLevel: "junior" | "mid" | "senior";
  jobCategory: string;
  matchScore: number;
  status: Readiness;
  scoreBreakdown: {
    skills: number;
    role: number;
    experience: number;
    portfolioRelevance: number;
  };
}

export interface ApplicationGeneratorResponse {
  coverLetter: string;
  recruiterMessage: string;
  applicationAnswer: string;
}

export interface MatchArtifacts {
  score: number;
  readiness: Readiness;
  strengths: string[];
  gaps: string[];
  shortPitch: string;
  coverLetter: string;
  applicationAnswer: string;
}

export interface DashboardMetrics {
  jobsAnalyzed: number;
  readyCount: number;
  applicationsTracked: number;
  creditsRemaining: number;
}
