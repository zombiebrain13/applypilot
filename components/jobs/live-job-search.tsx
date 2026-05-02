"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { getApiErrorMessage } from "@/lib/api-client-errors";
import { getAuthHeaders } from "@/lib/auth-client";
import { getStoredApplicationDetails, getStoredCandidateProfile, getStoredLiveJobs, setStoredLiveJobs } from "@/lib/live-job-storage";
import { detectAutoApplyMode } from "@/lib/auto-apply-mode";
import { safeCopyText } from "@/lib/safe-copy";
import { ApplicationDetails, JobMatchProfile, JobPreference, JobSearchPreferences, JobSearchResponse, LiveJobResult, PortfolioAnalysisResponse } from "@/lib/types";

type LiveJobSearchProps = {
  profile: JobMatchProfile | null;
  preference: JobPreference;
  jobSearchConnected: boolean;
};

type JobFilter = "all" | "auto" | "fill" | "manual";
const READY_TO_APPLY_SCORE = 85;

type ProfileApiResponse = {
  candidateProfile?: PortfolioAnalysisResponse | null;
};

function toPreferences(preference: JobPreference): JobSearchPreferences {
  return {
    role: preference.jobTitle,
    location: "India",
    remote: "Remote allowed",
    experienceLevel: preference.experienceLevel,
    jobType: preference.jobType,
    searchIntentText: "",
    locationScope: "custom",
    countryPriority: ["India", "UAE", "Europe"],
    rolePriority: [],
    excludeCountries: ["United States only", "US only"],
    broadenSearch: false
  };
}

function toJobMatchProfile(profile: PortfolioAnalysisResponse): JobMatchProfile {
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

function roleFromProfile(profile: JobMatchProfile | null, fallback: string) {
  if (!profile) return fallback;
  const roles = [
    ...(profile.bestFitRoles || []),
    profile.roleCategory,
    ...(profile.skills || []).slice(0, 2),
    ...(profile.tools || []).slice(0, 2)
  ].filter(Boolean);

  return roles.slice(0, 3).join(", ") || fallback;
}

function locationFromDetails(details: ApplicationDetails | null, fallback: string) {
  return details?.preferredLocations?.trim() || details?.currentLocation?.trim() || fallback || "Remote";
}

function remoteFromDetails(details: ApplicationDetails | null, fallback: string) {
  return details?.remotePreference?.trim() || details?.workPreference?.trim() || fallback || "Remote allowed";
}

function preferencesFromSavedProfile(
  profile: JobMatchProfile | null,
  details: ApplicationDetails | null,
  fallback: JobSearchPreferences
): JobSearchPreferences {
  return {
    ...fallback,
    role: roleFromProfile(profile, fallback.role),
    location: locationFromDetails(details, fallback.location),
    remote: remoteFromDetails(details, fallback.remote),
    experienceLevel: profile?.experienceLevel || fallback.experienceLevel,
    workAuthorization: details?.workAuthorization || fallback.workAuthorization,
    noticePeriod: details?.noticePeriod || fallback.noticePeriod,
    locationScope: "custom",
    rolePriority: profile?.bestFitRoles?.length ? profile.bestFitRoles : fallback.rolePriority
  };
}

const locationSuggestions = [
  "India",
  "UAE",
  "UK",
  "USA",
  "Canada",
  "Germany",
  "Singapore",
  "Australia",
  "Europe",
  "Remote",
  "Worldwide remote"
];

const countryCitySuggestions: Record<string, string[]> = {
  India: ["Bangalore", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai", "Gurgaon"],
  UAE: ["Dubai", "Abu Dhabi", "Sharjah"],
  UK: ["London", "Manchester", "Birmingham"],
  USA: ["New York", "San Francisco", "Austin", "Seattle", "Los Angeles"],
  Canada: ["Toronto", "Vancouver", "Montreal"],
  Germany: ["Berlin", "Munich", "Hamburg", "Frankfurt"],
  Australia: ["Sydney", "Melbourne"],
  Netherlands: ["Amsterdam", "Rotterdam"],
  France: ["Paris", "Lyon"],
  Spain: ["Madrid", "Barcelona"],
  Europe: ["London", "Berlin", "Amsterdam", "Paris", "Madrid"]
};

function expandedCitiesForLocation(location: string) {
  const normalized = location.toLowerCase();
  const matchedCities = Object.entries(countryCitySuggestions)
    .filter(([country]) => new RegExp(`\\b${country.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(normalized))
    .flatMap(([, cities]) => cities);

  return Array.from(new Set(matchedCities));
}

function Arrow() {
  return (
    <div className="jm-arrow">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="12" y1="5" x2="12" y2="19" />
        <polyline points="19 12 12 19 5 12" />
      </svg>
    </div>
  );
}

function StatusPill({ label }: { label: string }) {
  return (
    <span className="jm-pill">
      <span className="jm-dot" />
      {label}
    </span>
  );
}

function InlineSpinner() {
  return <span className="jm-spinner" aria-hidden="true" />;
}

function readinessLabel(job: LiveJobResult) {
  return job.matchScore >= READY_TO_APPLY_SCORE ? "Ready to Apply" : "Manual Review";
}

function applicationModeLabel(job: LiveJobResult) {
  const mode = job.applicationMode || detectAutoApplyMode(job.jobUrl, job.source);
  if (mode === "supported_auto_apply") return "Auto Apply Supported";
  if (mode === "browser_assisted_apply") return "Fill Supported";
  if (mode === "manual_submit_required") return "Manual Submit Required";
  return "Unsupported";
}

export function LiveJobSearch({ profile, preference, jobSearchConnected }: LiveJobSearchProps) {
  const [preferences, setPreferences] = useState<JobSearchPreferences>(() => toPreferences(preference));
  const [storedProfile, setStoredProfile] = useState<JobMatchProfile | null>(null);
  const [applicationDetails, setApplicationDetails] = useState<ApplicationDetails | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [jobs, setJobs] = useState<LiveJobResult[]>([]);
  const [message, setMessage] = useState("");
  const [provider, setProvider] = useState("");
  const [query, setQuery] = useState("");
  const [debug, setDebug] = useState<JobSearchResponse["debug"] | null>(null);
  const [manualCopyText, setManualCopyText] = useState("");
  const [jobFilter, setJobFilter] = useState<JobFilter>("all");
  const [isSearching, setIsSearching] = useState(false);
  const [searchMode, setSearchMode] = useState<"focused" | "broad" | "">("");
  const activeProfile = profile || storedProfile;

  useEffect(() => {
    let active = true;
    const savedProfile = getStoredCandidateProfile();
    const localProfile = savedProfile ? toJobMatchProfile(savedProfile) : null;
    const savedDetails = getStoredApplicationDetails();

    setStoredProfile(localProfile);
    setApplicationDetails(savedDetails);
    setJobs(getStoredLiveJobs());

    if (!jobSearchConnected) {
      setMessage("Job search API not connected yet.");
    }

    async function loadSavedProfileForSearch() {
      try {
        const response = await fetch("/api/profile", {
          headers: await getAuthHeaders()
        });
        const payload = (await response.json()) as ProfileApiResponse;
        const serverProfile = payload.candidateProfile ? toJobMatchProfile(payload.candidateProfile) : null;
        const nextProfile = serverProfile || localProfile;

        if (!active) return;

        setStoredProfile(nextProfile);
        setPreferences((current) => preferencesFromSavedProfile(nextProfile, savedDetails, current));

        if (!nextProfile) {
          setMessage("Upload your CV or complete your profile to get better job matches.");
        }
      } catch {
        if (!active) return;
        setPreferences((current) => preferencesFromSavedProfile(localProfile, savedDetails, current));
        if (!localProfile) setMessage("Upload your CV or complete your profile to get better job matches.");
      } finally {
        if (active) setProfileLoaded(true);
      }
    }

    void loadSavedProfileForSearch();

    return () => {
      active = false;
    };
  }, [jobSearchConnected]);

  function useMyProfileForSearch() {
    const savedProfile = activeProfile;
    const savedDetails = applicationDetails || getStoredApplicationDetails();

    setApplicationDetails(savedDetails);
    setPreferences((current) => preferencesFromSavedProfile(savedProfile, savedDetails, current));

    if (!savedProfile) {
      setMessage("Upload your CV or complete your profile to get better job matches.");
      return;
    }

    setMessage("Saved profile details loaded for this search.");
  }

  const autoApplyJobs = useMemo(() => jobs.filter((job) => job.matchScore >= READY_TO_APPLY_SCORE), [jobs]);
  const autoApplySupportedJobs = useMemo(
    () => jobs.filter((job) => (job.applicationMode || detectAutoApplyMode(job.jobUrl, job.source)) === "supported_auto_apply"),
    [jobs]
  );
  const fillSupportedJobs = useMemo(
    () => jobs.filter((job) => (job.applicationMode || detectAutoApplyMode(job.jobUrl, job.source)) === "browser_assisted_apply"),
    [jobs]
  );
  const manualSubmitJobs = useMemo(
    () => jobs.filter((job) => {
      const mode = job.applicationMode || detectAutoApplyMode(job.jobUrl, job.source);
      return mode === "manual_submit_required" || mode === "unsupported";
    }),
    [jobs]
  );
  const manualReviewJobs = useMemo(() => jobs.filter((job) => job.matchScore < READY_TO_APPLY_SCORE), [jobs]);
  const visibleJobs = useMemo(() => {
    if (jobFilter === "auto") return autoApplySupportedJobs;
    if (jobFilter === "fill") return fillSupportedJobs;
    if (jobFilter === "manual") return manualSubmitJobs;
    return jobs;
  }, [autoApplySupportedJobs, fillSupportedJobs, jobFilter, jobs, manualSubmitJobs]);
  const expandedCitySuggestions = useMemo(() => expandedCitiesForLocation(preferences.location), [preferences.location]);
  const activeScope = expandedCitySuggestions.length
    ? `${preferences.location} + major cities · ${preferences.remote}`
    : `${preferences.location || "Any location"} · ${preferences.remote}`;

  async function searchJobs(broadenSearch = false) {
    if (isSearching) return;

    if (!jobSearchConnected) {
      setMessage("Job search API not connected yet.");
      return;
    }

    if (!activeProfile) {
      setMessage("Upload your CV or complete your profile to get better job matches.");
      return;
    }

    setIsSearching(true);
    setSearchMode(broadenSearch ? "broad" : "focused");
    setMessage("");
    setQuery("");
    setProvider("");
    setDebug(null);

    try {
      const response = await fetch("/api/search-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        body: JSON.stringify({ profile: activeProfile, preferences: { ...preferences, broadenSearch } })
      });
      const payload = (await response.json()) as JobSearchResponse;
      if (!response.ok) {
        throw new Error(getApiErrorMessage(response, payload, "Job search failed. Try again with a simpler role."));
      }
      const liveJobs = payload.jobs || [];

      setJobs(liveJobs);
      setStoredLiveJobs(liveJobs);
      setProvider(payload.provider || "");
      setQuery(payload.query || "");
      setDebug(payload.debug || null);
      setMessage(payload.message || (liveJobs.length ? `${liveJobs.length} jobs scored and ready.` : "No live jobs found. Try a simpler role or Remote."));
    } catch (error) {
      console.error("Live job search failed", error);
      setMessage("Job search failed. Try again with a simpler role.");
    } finally {
      setIsSearching(false);
      setSearchMode("");
    }
  }

  async function copyValue(text: string, successMessage = "Copied.") {
    const result = await safeCopyText(text);

    if (result.status === "manual") {
      setManualCopyText(result.text);
      setMessage("Copy blocked. Select and copy manually.");
      return;
    }

    setManualCopyText("");
    setMessage(successMessage);
  }

  function handleIntentPaste(value: string) {
    const pasted = value.trim();
    if (/^https?:\/\//i.test(pasted)) {
      setPreferences({ ...preferences, searchIntentText: pasted, role: preferences.role || "Job from URL" });
      setMessage("Job URL pasted. ApplyPilot will treat it as job link context.");
      return;
    }

    if (pasted.length > 280) {
      const titleGuess = pasted.match(/\b(video editor|creative producer|product designer|frontend developer|cinematographer|brand film director)\b/i)?.[1];
      setPreferences({ ...preferences, searchIntentText: pasted, role: titleGuess || preferences.role });
      setMessage("Job description pasted. ApplyPilot will treat it as job text.");
    }
  }

  function jobMatchSummary(job: LiveJobResult) {
    return [
      `${job.matchScore}% match for ${job.title} at ${job.company}`,
      `Location: ${job.location}`,
      `Role match: ${job.roleMatch || "Checked"}`,
      `Location match: ${job.locationMatch || "Checked"}`,
      `Work mode: ${job.workMode || "Any mode"}`,
      `Why: ${job.fitReason}`
    ].join("\n");
  }

  return (
    <div className="jm-canvas">
      <div className="jm-screen">
        <div className="flex items-center justify-between">
          <span className="jm-step">Step 01</span>
          <StatusPill label={activeProfile ? "Profile ready" : "Need profile"} />
        </div>
        <h3 className="jm-h">Find live matches.</h3>
        <p className="jm-sub">Search naturally across cities, countries, regions, and work modes.</p>
        {!activeProfile && profileLoaded ? (
          <div className="jm-panel muted">
            <p className="jm-helper text-slate-600">Upload your CV or complete your profile to get better job matches.</p>
            <Link href="/dashboard" className="jm-copy-btn mt-3 inline-block">Complete profile</Link>
          </div>
        ) : null}

        <div className="jm-link-input">
          <input
            value={preferences.searchIntentText || ""}
            onChange={(event) => setPreferences({ ...preferences, searchIntentText: event.target.value })}
            onPaste={(event) => window.setTimeout(() => handleIntentPaste(event.currentTarget.value), 0)}
            placeholder="Video editor jobs worldwide remote"
          />
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-600">
          Try: Creative producer jobs in Dubai or Singapore, Product designer roles in Europe remote
        </p>

        <div className="jm-link-input mt-3">
          <input
            value={preferences.role}
            onChange={(event) => setPreferences({ ...preferences, role: event.target.value })}
            placeholder="Fallback role, e.g. Video Producer"
          />
        </div>
        <div className="jm-link-input mt-3">
          <input
            value={preferences.location}
            onChange={(event) => {
              const location = event.target.value;
              const isRemoteLocation = /\b(remote|worldwide remote)\b/i.test(location);
              setPreferences({
                ...preferences,
                location,
                locationScope: "custom",
                remote: isRemoteLocation ? "Remote only" : preferences.remote
              });
            }}
            placeholder="Search city or country"
          />
        </div>
        <div className="jm-location-chip-row">
          {locationSuggestions.map((location) => (
            <button
              key={location}
              type="button"
              className={`jm-location-chip ${preferences.location.toLowerCase() === location.toLowerCase() ? "active" : ""}`}
              onClick={() => {
                const isRemoteLocation = /\b(remote|worldwide remote)\b/i.test(location);
                setPreferences({
                  ...preferences,
                  location,
                  locationScope: "custom",
                  remote: isRemoteLocation ? "Remote only" : preferences.remote
                });
              }}
            >
              {location}
            </button>
          ))}
        </div>
        {expandedCitySuggestions.length ? (
          <div className="jm-panel jm-city-picker">
            <p className="jm-helper text-slate-600">
              Choose a city, or keep {preferences.location} to search all major cities.
            </p>
            <div className="jm-city-chip-row">
              {expandedCitySuggestions.map((city) => (
                <button
                  key={city}
                  type="button"
                  className={`jm-city-chip ${preferences.location.toLowerCase() === city.toLowerCase() ? "active" : ""}`}
                  onClick={() => setPreferences({ ...preferences, location: city, locationScope: "custom" })}
                >
                  {city}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="jm-link-input mt-3">
          <select
            value={preferences.remote}
            onChange={(event) => setPreferences({ ...preferences, remote: event.target.value })}
          >
            <option value="Remote allowed">Remote allowed</option>
            <option value="Remote only">Remote only</option>
            <option value="On-site / hybrid">On-site / hybrid</option>
          </select>
        </div>
        <p className="mt-3 text-xs uppercase tracking-[0.16em] text-slate-600">Searching: {activeScope}</p>

        <button className="jm-secondary-cta" type="button" onClick={useMyProfileForSearch}>
          Use My Profile for Search
        </button>
        <button className="jm-cta" type="button" onClick={() => searchJobs(false)} disabled={isSearching || !activeProfile}>
          {isSearching && searchMode === "focused" ? "Searching focused matches..." : "Search jobs"}
        </button>
        <button className="jm-secondary-cta mt-3" type="button" onClick={() => searchJobs(true)} disabled={isSearching || !activeProfile}>
          {isSearching && searchMode === "broad" ? "Broadening worldwide..." : "Broaden search worldwide"}
        </button>
        {isSearching ? (
          <div className="jm-status-panel">
            <div className="jm-status-line">
              <span className="jm-status-dot" aria-hidden="true" />
              <span>{searchMode === "broad" ? "Running expanded worldwide search" : "Running 3 focused job queries"}</span>
            </div>
            <div className="jm-progress-track mt-3">
              <div className="jm-progress-fill w-2/3 animate-pulse" />
            </div>
          </div>
        ) : null}
        {message ? <p className="mt-3 text-xs leading-5 text-slate-600">{message}</p> : null}
        {query && !jobs.length ? <p className="mt-2 text-xs leading-5 text-slate-600">Query tried: {query}</p> : null}
      </div>

      <Arrow />

      <div className="jm-screen">
        <div className="flex items-center justify-between">
          <span className="jm-step">Step 02</span>
          <StatusPill label={provider || "JSearch"} />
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
          <p className="mt-2 text-xs leading-5 text-slate-600">No Auto Apply Supported jobs found yet. Showing Apply Assist jobs instead.</p>
        ) : null}

        {visibleJobs.length ? visibleJobs.slice(0, 6).map((job) => (
          <div key={job.id} className={`jm-job ${job.matchScore >= READY_TO_APPLY_SCORE ? "highlight" : ""}`}>
            <div className="jm-job-head">
              <div>
                <p className="jm-job-co">Company: {job.company}</p>
                <p className="jm-job-title">Role: {job.title}</p>
                <p className="jm-job-co">{job.location}</p>
              </div>
              <div className={`jm-match-circle ${job.matchScore < READY_TO_APPLY_SCORE ? "warn" : ""}`}>
                {job.matchScore}%
              </div>
            </div>
            <div className="jm-job-meta">
              <span>Role: {job.roleMatch || "Relevant"}</span>
              <span>·</span>
              <span>Location: {job.locationMatch || "Checked"}</span>
              <span>·</span>
              <span>{job.workMode || "Any mode"}</span>
            </div>
            <div className="jm-job-meta">
              <span>{job.source}</span>
              <span>·</span>
              <span>{job.postedAt || "Live role"}</span>
              <span>·</span>
              <span>{readinessLabel(job)}</span>
              <span>·</span>
              <span>{applicationModeLabel(job)}</span>
              <span>·</span>
              <Link href={job.jobUrl} target="_blank" className="hover:text-slate-700">Open</Link>
            </div>
            <div className="jm-copy-row mt-3">
              <button type="button" className="jm-copy-btn" onClick={() => copyValue(job.jobUrl || "", "Copied.")}>Copy Job Link</button>
              <button type="button" className="jm-copy-btn" onClick={() => copyValue(`${job.company} - ${job.title}`, "Copied.")}>Copy Company + Role</button>
              <button type="button" className="jm-copy-btn" onClick={() => copyValue(jobMatchSummary(job), "Copied.")}>Copy Match Summary</button>
            </div>
          </div>
        )) : (
          <div className="jm-job">
            <p className="jm-job-title">{jobs.length ? "No jobs in this filter" : "No jobs shown yet"}</p>
            <p className="jm-job-co">{jobs.length ? "Switch tabs to view other matches." : "Search with a simple role like Video Producer or Frontend Developer."}</p>
          </div>
        )}
        {debug ? (
          <details className="jm-panel muted text-xs text-slate-600">
            <summary className="cursor-pointer text-slate-700">Search debug</summary>
            <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap">{JSON.stringify({
              parsedIntent: debug.parsedIntent,
              queriesAttempted: debug.queriesAttempted,
              jobsReturnedPerQuery: debug.jobsReturnedPerQuery,
              duplicatesRemoved: debug.duplicatesRemoved,
              filtersApplied: debug.filtersApplied
            }, null, 2)}</pre>
          </details>
        ) : null}
        {manualCopyText ? (
          <div className="mt-4 rounded-xl border border-sky-300/20 bg-sky-500/10 p-3">
            <p className="text-xs font-medium text-slate-700">Copy blocked by browser. Press Cmd+C / Ctrl+C to copy manually.</p>
            <textarea
              readOnly
              value={manualCopyText}
              onFocus={(event) => event.currentTarget.select()}
              className="mt-2 min-h-32 w-full rounded-xl border border-sky-300/15 bg-slate-100 p-3 text-xs leading-5 text-slate-700"
            />
          </div>
        ) : null}
      </div>

      <Arrow />

      <div className="jm-screen">
        <div className="flex items-center justify-between">
          <span className="jm-step">Step 03</span>
          <StatusPill label="Queue" />
        </div>
        <h3 className="jm-h">Ready to act.</h3>
        <p className="jm-sub">Application kits are prepared. You review and submit on the job page.</p>

        <div className="jm-summary">
          <div className="jm-stat">
            <p className="jm-stat-num sky">{autoApplyJobs.length}</p>
            <p className="jm-stat-label">Auto-queued · 85%+</p>
          </div>
          <div className="jm-stat">
            <p className="jm-stat-num muted">{manualReviewJobs.length}</p>
            <p className="jm-stat-label">Review</p>
          </div>
        </div>

        <div className="jm-queue-head">
          <span className="jm-queue-title">Next step</span>
          <span className="jm-queue-count">● Live</span>
        </div>

        {(jobs.length ? jobs.slice(0, 4) : []).map((job) => (
          <div key={job.id} className="jm-queue-item">
            <div className={`jm-q-icon ${job.matchScore >= READY_TO_APPLY_SCORE ? "" : "review"}`}>{job.matchScore >= READY_TO_APPLY_SCORE ? "✓" : "✎"}</div>
            <span className="jm-q-text">Company: {job.company}<br />Role: {job.title}</span>
            <span className={`jm-q-status ${job.matchScore >= READY_TO_APPLY_SCORE ? "queued" : "draft"}`}>{job.matchScore >= READY_TO_APPLY_SCORE ? "READY" : "REVIEW"}</span>
          </div>
        ))}

        <Link href="/dashboard" className="jm-cta block">
          Review kits on dashboard
        </Link>
      </div>
    </div>
  );
}
