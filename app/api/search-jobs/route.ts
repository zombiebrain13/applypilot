import { NextResponse } from "next/server";
import { buildMockJobMatch } from "@/lib/ai";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { detectApplyPlatform, detectAutoApplyMode } from "@/lib/auto-apply-engine";
import { isJobSearchProviderConfigured } from "@/lib/job-provider-config";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { unexpectedFieldsResponse, validateAllowedBody } from "@/lib/security/allowlist";
import { ApplicationMode, JobMatchProfile, JobSearchPreferences, JobSearchResponse, LiveJobResult } from "@/lib/types";

export const runtime = "nodejs";

type ProviderJob = {
  title: string;
  company: string;
  location: string;
  source: string;
  jobUrl: string;
  postedAt: string | null;
  description: string;
};

const MAX_INITIAL_PROVIDER_QUERIES = 12;
const TARGET_INITIAL_JOBS = 6;
const MAX_VISIBLE_JOBS = 6;
const PROVIDER_TIMEOUT_MS = 6500;
const ALLOWED_SEARCH_JOBS_FIELDS = ["profile", "preferences"] as const;

type SearchDebug = {
  provider?: string;
  queriesAttempted: string[];
  locationsAttempted: string[];
  searchScope?: string;
  totalJobsReturned: number;
  parsedIntent?: SearchIntent;
  jobsReturnedPerQuery?: Array<{ query: string; count: number }>;
  duplicatesRemoved?: number;
  filtersApplied?: string[];
  apiError?: string;
};

type SearchIntent = {
  roles: string[];
  countries: string[];
  cities: string[];
  regions: string[];
  workModes: Array<"remote" | "hybrid" | "onsite" | "any">;
  seniority: string[];
  jobTypes: Array<"full-time" | "contract" | "freelance" | "internship" | "part-time">;
  exclusions: string[];
};

const NOT_CONNECTED_MESSAGE = "Job search API not connected yet.";
const RETRY_SUGGESTIONS = [
  "Try a simpler role like 'Video Producer' or 'Frontend Developer', or choose Remote.",
  "Use one location only, such as Remote, India, Bangalore, United States, or Europe.",
  "Remove seniority or job-type filters if the search is too narrow.",
  "Search with the candidate's strongest skill instead of the exact role title."
];

const CITY_ALIASES: Record<string, string[]> = {
  Bangalore: ["bangalore", "bengaluru"],
  Mumbai: ["mumbai"],
  Delhi: ["delhi", "new delhi"],
  Hyderabad: ["hyderabad"],
  Chennai: ["chennai"],
  Pune: ["pune"],
  Dubai: ["dubai"],
  "Abu Dhabi": ["abu dhabi"],
  Singapore: ["singapore"],
  London: ["london"],
  Berlin: ["berlin"],
  Toronto: ["toronto"],
  "New York": ["new york", "nyc"],
  Amsterdam: ["amsterdam"],
  Paris: ["paris"],
  Madrid: ["madrid"],
  Sydney: ["sydney"]
};

const COUNTRY_ALIASES: Record<string, string[]> = {
  India: ["india"],
  UAE: ["uae", "united arab emirates"],
  UK: ["uk", "united kingdom", "britain"],
  USA: ["usa", "united states", "us"],
  Canada: ["canada"],
  Germany: ["germany"],
  Singapore: ["singapore"],
  Australia: ["australia"],
  Netherlands: ["netherlands"],
  France: ["france"],
  Spain: ["spain"]
};

const REGION_ALIASES: Record<string, string[]> = {
  Europe: ["europe", "emea"],
  "Middle East": ["middle east", "mena"],
  Asia: ["asia", "apac"],
  "North America": ["north america"],
  Worldwide: ["worldwide", "anywhere", "global"]
};

const REGION_EXPANSIONS: Record<string, string[]> = {
  Europe: ["Europe", "UK", "Germany", "Netherlands", "France", "Spain", "remote Europe"],
  "Middle East": ["Middle East", "UAE", "Dubai", "Abu Dhabi"],
  Asia: ["India", "Singapore", "UAE", "Malaysia", "Thailand", "remote Asia"],
  "North America": ["Canada", "United States", "remote North America"],
  Worldwide: ["remote", "worldwide remote", "anywhere", ""]
};

const COUNTRY_EXPANSIONS: Record<string, string[]> = {
  India: ["Bangalore", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai", "Gurgaon", "India", "remote India"],
  UAE: ["Dubai", "Abu Dhabi", "Sharjah", "UAE"],
  UK: ["London", "Manchester", "Birmingham", "UK"],
  USA: ["New York", "San Francisco", "Austin", "Seattle", "Los Angeles", "United States", "remote United States"],
  Canada: ["Toronto", "Vancouver", "Montreal", "Canada"],
  Germany: ["Berlin", "Munich", "Hamburg", "Frankfurt", "Germany"],
  Singapore: ["Singapore"],
  Australia: ["Sydney", "Melbourne", "Australia"],
  Netherlands: ["Amsterdam", "Rotterdam", "Netherlands"],
  France: ["Paris", "Lyon", "France"],
  Spain: ["Madrid", "Barcelona", "Spain"]
};

function cleanText(value: string) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function sourceFromUrl(url: string, fallback: string) {
  const normalized = url.toLowerCase();
  if (normalized.includes("linkedin.")) return "LinkedIn";
  if (normalized.includes("indeed.")) return "Indeed";
  if (normalized.includes("adzuna.")) return "Adzuna";
  return fallback;
}

function validHttpUrl(value: string) {
  return /^https?:\/\//i.test(value || "");
}

function bestJSearchUrl(job: any) {
  const applyOptions = Array.isArray(job.apply_options)
    ? job.apply_options.map((option: any) => option.apply_link || option.link || option.url || "")
    : [];
  const candidates = [
    job.job_apply_link,
    ...applyOptions,
    job.job_google_link,
    job.job_offer_expiration_datetime_utc
  ].filter(Boolean).map(String);

  return candidates.find(validHttpUrl) || "";
}

function detectApplicationMode(job: ProviderJob): ApplicationMode {
  if (!validHttpUrl(job.jobUrl)) return "unsupported";
  return detectAutoApplyMode(job.jobUrl, job.source);
}

function atsPreferenceScore(job: ProviderJob) {
  const platform = detectApplyPlatform(job.jobUrl, job.source);
  if (["greenhouse", "lever", "ashby", "workable"].includes(platform)) return 18;
  if (platform === "dailyremote") return 12;
  return 0;
}

function uniqueList(values: string[], limit = 12) {
  return Array.from(new Set(values.map((value) => cleanText(value)).filter(Boolean))).slice(0, limit);
}

function splitRoleText(value: string) {
  return value
    .split(/,|\/|\bor\b|\||;/i)
    .map((role) => cleanText(role.replace(/\b(jobs?|roles?|positions?|openings?|in|at|remote|hybrid|onsite|on-site|anywhere|worldwide|full[- ]time|contract|freelance|internship|part[- ]time)\b/gi, "")))
    .filter((role) => role.length > 2);
}

function includesAlias(text: string, aliases: string[]) {
  return aliases.some((alias) => new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text));
}

function removeKnownIntentWords(value: string) {
  let output = ` ${value} `;
  const allAliases = [
    ...Object.values(CITY_ALIASES).flat(),
    ...Object.values(COUNTRY_ALIASES).flat(),
    ...Object.values(REGION_ALIASES).flat(),
    "remote",
    "hybrid",
    "onsite",
    "on-site",
    "work from home",
    "anywhere",
    "worldwide",
    "global",
    "jobs",
    "roles",
    "positions",
    "openings",
    "in",
    "or",
    "and",
    "full-time",
    "full time",
    "contract",
    "freelance",
    "internship",
    "part-time",
    "part time",
    "junior",
    "mid",
    "senior",
    "lead"
  ];

  for (const alias of allAliases.sort((a, b) => b.length - a.length)) {
    output = output.replace(new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), " ");
  }

  return cleanText(output);
}

function parseSearchIntent(profile: JobMatchProfile, preferences: JobSearchPreferences): SearchIntent {
  const input = cleanText(`${preferences.searchIntentText || ""} ${preferences.role || ""} ${preferences.location || ""} ${preferences.remote || ""} ${preferences.jobType || ""}`);
  const normalized = input.toLowerCase();
  const naturalText = (preferences.searchIntentText || "").toLowerCase();
  const cities = Object.entries(CITY_ALIASES).filter(([, aliases]) => includesAlias(normalized, aliases)).map(([city]) => city);
  const countries = Object.entries(COUNTRY_ALIASES).filter(([, aliases]) => includesAlias(normalized, aliases)).map(([country]) => country);
  const regions = Object.entries(REGION_ALIASES).filter(([, aliases]) => includesAlias(normalized, aliases)).map(([region]) => region);
  const workModes: SearchIntent["workModes"] = [];
  const jobTypes: SearchIntent["jobTypes"] = [];
  const seniority: string[] = [];

  if (/\b(remote|work from home|anywhere|worldwide remote)\b/.test(naturalText) || /\bremote only\b/.test(normalized)) workModes.push("remote");
  else if (/\bremote allowed\b/.test(normalized)) workModes.push("any");
  if (/\bhybrid\b/.test(normalized)) workModes.push("hybrid");
  if (/\b(onsite|on-site|office)\b/.test(normalized)) workModes.push("onsite");
  if (!workModes.length || /\b(any|flexible)\b/.test(normalized)) workModes.push("any");

  if (/\bfull[- ]time\b/.test(normalized)) jobTypes.push("full-time");
  if (/\bcontract\b/.test(normalized)) jobTypes.push("contract");
  if (/\bfreelance\b/.test(normalized)) jobTypes.push("freelance");
  if (/\bintern(ship)?\b/.test(normalized)) jobTypes.push("internship");
  if (/\bpart[- ]time\b/.test(normalized)) jobTypes.push("part-time");

  if (/\bjunior|entry[- ]level\b/.test(normalized)) seniority.push("junior");
  if (/\bmid|middle\b/.test(normalized)) seniority.push("mid");
  if (/\bsenior|lead|principal|head\b/.test(normalized)) seniority.push("senior");

  const exclusions = Array.from(normalized.matchAll(/\b(?:exclude|not|no)\s+([a-z\s]{2,28})/g)).map((match) => cleanText(match[1] || ""));
  const explicitRole = removeKnownIntentWords(preferences.searchIntentText || preferences.role || "");
  const profileRoles = [
    ...(profile.bestFitRoles || []),
    profile.roleCategory
  ].flatMap(splitRoleText);
  const roles = uniqueList([...splitRoleText(explicitRole), ...profileRoles], 8);

  return {
    roles,
    countries: uniqueList(countries, 8),
    cities: uniqueList(cities, 10),
    regions: uniqueList(regions, 6),
    workModes: uniqueList(workModes, 4) as SearchIntent["workModes"],
    seniority: uniqueList(seniority, 4),
    jobTypes: uniqueList(jobTypes, 5) as SearchIntent["jobTypes"],
    exclusions: uniqueList(exclusions, 8)
  };
}

function getCandidateRoles(profile: JobMatchProfile, preferences: JobSearchPreferences) {
  const intent = parseSearchIntent(profile, preferences);
  const explicitRoles = [
    ...intent.roles,
    ...splitRoleText(preferences.role || ""),
    ...(profile.bestFitRoles || []).flatMap(splitRoleText),
    ...splitRoleText(profile.roleCategory || "")
  ];
  const normalizedProfile = [
    profile.roleCategory,
    profile.positioningLine,
    profile.summary,
    ...(profile.skills || []),
    ...(profile.tools || [])
  ].join(" ").toLowerCase();
  const creativeFallbacks = ["Video Producer", "Creative Producer", "Content Producer", "Video Editor", "Cinematographer"];
  const techFallbacks = ["Product Designer", "Frontend Developer", "Product Manager", "UX Designer"];
  const fallbackRoles = /\b(video|film|cinematograph|editor|creative|producer|content|camera)\b/.test(normalizedProfile)
    ? creativeFallbacks
    : techFallbacks;

  return uniqueList([...explicitRoles, ...fallbackRoles], 5);
}

function getSearchLocations(preferences: JobSearchPreferences) {
  const intent = parseSearchIntent({ positioningLine: "", summary: "", skills: [], tools: [], bestFitRoles: [], strengths: [], roleCategory: "", experienceLevel: "" }, preferences);
  const cleanLocation = cleanText(preferences.location || "");
  const normalizedLocation = cleanLocation.toLowerCase();
  const normalizedRemote = (preferences.remote || "").toLowerCase();

  if (intent.regions.includes("Worldwide") || intent.workModes.includes("remote") && /\b(worldwide|anywhere|global)\b/.test(`${preferences.searchIntentText || ""} ${preferences.location || ""}`.toLowerCase())) {
    return ["remote", "worldwide remote", "anywhere", ""];
  }

  const expandedLocations = uniqueList([
    ...intent.cities,
    ...intent.countries.flatMap((country) => COUNTRY_EXPANSIONS[country] || [country]),
    ...intent.regions.flatMap((region) => REGION_EXPANSIONS[region] || [region])
  ], 8);

  if (expandedLocations.length) {
    if (intent.workModes.includes("remote") || normalizedRemote.includes("remote allowed")) {
      return uniqueList([...expandedLocations.slice(0, 4), "remote"], 6);
    }
    return expandedLocations.slice(0, 5);
  }

  if (normalizedRemote.includes("remote only") || /\b(remote|worldwide remote)\b/.test(normalizedLocation)) return ["remote"];

  if (preferences.locationScope === "custom") {
    return normalizedRemote.includes("remote allowed") && cleanLocation
      ? [cleanLocation, "remote"]
      : [cleanLocation || "remote"];
  }

  if (preferences.locationScope === "bangalore") return ["Bangalore"];
  if (preferences.locationScope === "uae") return ["UAE"];
  if (preferences.locationScope === "europe") return ["Europe"];
  if (preferences.locationScope === "worldwide_remote") return ["remote"];
  if (preferences.locationScope === "india") return preferences.remote.toLowerCase().includes("remote") ? ["India", "Bangalore", "remote"] : ["India", "Bangalore"];

  const locationText = `${preferences.location || ""} ${preferences.remote || ""}`.toLowerCase();
  if (/\bbangalore|bengaluru\b/.test(locationText)) return ["Bangalore"];
  if (/\buae|dubai|abu dhabi\b/.test(locationText)) return ["UAE"];
  if (/\beurope\b/.test(locationText)) return ["Europe"];
  if (/\bindia\b/.test(locationText)) return /\bremote\b/.test(locationText) ? ["India", "Bangalore", "remote"] : ["India", "Bangalore"];
  if (/\bremote\b/.test(locationText)) return ["remote"];

  return ["India", "Bangalore", "remote"];
}

function getSearchAttempts(profile: JobMatchProfile, preferences: JobSearchPreferences) {
  if (!preferences.broadenSearch) {
    const roles = getCandidateRoles(profile, preferences);
    const primaryRole = roles[0] || preferences.role || profile.roleCategory || "Creative Producer";
    const secondaryRole = roles.find((role) => role.toLowerCase() !== primaryRole.toLowerCase()) || primaryRole;
    const rawLocation = cleanText(preferences.location || "").split(/,|\bor\b|;/i)[0]?.trim();
    const preferredLocation = rawLocation || getSearchLocations(preferences).find((location) => location !== "remote") || "remote";

    const focusedAttempts = [
      { role: primaryRole, location: preferredLocation, query: [primaryRole, preferredLocation].filter(Boolean).join(" ") },
      { role: primaryRole, location: "remote", query: `${primaryRole} remote` },
      { role: secondaryRole, location: preferredLocation, query: [secondaryRole, preferredLocation].filter(Boolean).join(" ") }
    ];

    return uniqueList(focusedAttempts.map((attempt) => JSON.stringify(attempt)), 3).map((attempt) => JSON.parse(attempt));
  }

  const roles = getCandidateRoles(profile, preferences).slice(0, 3);
  const locations = getSearchLocations(preferences).slice(0, 4);
  const attempts: Array<{ role: string; location: string; query: string }> = [];

  for (const role of roles) {
    const orderedLocations = locations;

    for (const location of uniqueList(orderedLocations, 4)) {
      if (location === "remote") {
        attempts.push({ role, location, query: `${role} remote` });
        continue;
      }
      attempts.push({
        role,
        location,
        query: [role, location].filter(Boolean).join(" ")
      });
    }

    if (attempts.length < MAX_INITIAL_PROVIDER_QUERIES) {
      attempts.push({ role, location: "role only", query: role });
    }
  }

  return uniqueList(attempts.map((attempt) => JSON.stringify(attempt)), MAX_INITIAL_PROVIDER_QUERIES).map((attempt) => JSON.parse(attempt));
}

function getSearchScope(preferences: JobSearchPreferences) {
  const intent = parseSearchIntent({ positioningLine: "", summary: "", skills: [], tools: [], bestFitRoles: [], strengths: [], roleCategory: "", experienceLevel: "" }, preferences);
  if (preferences.searchIntentText) return preferences.searchIntentText;
  if (intent.cities.length || intent.countries.length || intent.regions.length) {
    return [...intent.cities, ...intent.countries, ...intent.regions, ...intent.workModes].join(" + ");
  }
  if (preferences.locationScope === "custom") return `${preferences.location || "Any location"}${preferences.remote ? ` · ${preferences.remote}` : ""}`;
  if (preferences.locationScope === "bangalore") return "Bangalore only";
  if (preferences.locationScope === "uae") return "UAE";
  if (preferences.locationScope === "europe") return "Europe";
  if (preferences.locationScope === "worldwide_remote") return "Worldwide remote";
  return preferences.remote.toLowerCase().includes("remote") ? "India + Remote" : "India";
}

function isWorldwideRemote(job: ProviderJob) {
  const text = `${job.location} ${job.description} ${job.title}`.toLowerCase();
  return /\b(remote|worldwide|anywhere|global)\b/.test(text) && !/\b(us only|united states only|u\.s\. only)\b/.test(text);
}

function detectWorkMode(job: ProviderJob) {
  const text = `${job.title} ${job.location} ${job.description}`.toLowerCase();
  if (/\bhybrid\b/.test(text)) return "hybrid";
  if (/\b(remote|work from home|anywhere|worldwide)\b/.test(text)) return "remote";
  return "onsite";
}

function getLocationNeedles(preferences: JobSearchPreferences) {
  const intent = parseSearchIntent({ positioningLine: "", summary: "", skills: [], tools: [], bestFitRoles: [], strengths: [], roleCategory: "", experienceLevel: "" }, preferences);
  return uniqueList([
    ...intent.cities,
    ...intent.countries.flatMap((country) => [country, ...(COUNTRY_EXPANSIONS[country] || [])]),
    ...intent.regions.flatMap((region) => [region, ...(REGION_EXPANSIONS[region] || [])]),
    preferences.location || ""
  ], 24);
}

function isLocationAllowed(job: ProviderJob, preferences: JobSearchPreferences) {
  const text = `${job.location} ${job.description}`.toLowerCase();
  const scope = preferences.locationScope || "india";
  const location = cleanText(preferences.location || "");
  const normalizedLocation = location.toLowerCase();
  const remotePreference = (preferences.remote || "").toLowerCase();
  const intent = parseSearchIntent({ positioningLine: "", summary: "", skills: [], tools: [], bestFitRoles: [], strengths: [], roleCategory: "", experienceLevel: "" }, preferences);
  const workMode = detectWorkMode(job);

  if (/\bus only\b|\bunited states only\b|\bu\.s\. only\b/.test(text)) return false;
  if (/\b(ct|et|est|pst)\b/.test(text) && !isWorldwideRemote(job)) return false;
  if (intent.exclusions.some((exclusion) => exclusion && text.includes(exclusion.toLowerCase()))) return false;
  if ((remotePreference.includes("remote only") || intent.workModes.includes("remote") && !intent.workModes.includes("any")) && workMode === "onsite") return false;
  if ((remotePreference.includes("on-site") || intent.workModes.includes("onsite")) && workMode === "remote") return false;

  if (scope === "custom") {
    if (intent.regions.includes("Worldwide") || remotePreference.includes("remote only") || /\b(remote|worldwide remote)\b/.test(normalizedLocation)) {
      return isWorldwideRemote(job);
    }

    const needles = getLocationNeedles(preferences).filter((needle) => !/\b(remote|worldwide remote|anywhere)\b/i.test(needle));
    if (!normalizedLocation && !needles.length) return true;
    if (remotePreference.includes("remote allowed") && isWorldwideRemote(job)) return true;

    for (const needle of needles) {
      const escapedLocation = needle.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (escapedLocation && new RegExp(`\\b${escapedLocation}\\b`, "i").test(text)) return true;
    }
    if (/\buae|united arab emirates\b/.test(normalizedLocation)) return /\buae|dubai|abu dhabi|united arab emirates\b/.test(text);
    if (/\beurope\b/.test(normalizedLocation)) return /\beurope|eu|emea|uk|united kingdom|london|germany|netherlands|france|spain|portugal|poland|ireland\b/.test(text);
    if (/\bindia\b/.test(normalizedLocation)) return /\bindia|bangalore|bengaluru|mumbai|delhi|hyderabad|pune|chennai|gurgaon|gurugram\b/.test(text);

    return false;
  }

  if (scope === "worldwide_remote") return isWorldwideRemote(job);
  if (scope === "bangalore") return /\bbangalore|bengaluru|india\b/.test(text) || isWorldwideRemote(job);
  if (scope === "uae") return /\buae|dubai|abu dhabi|united arab emirates\b/.test(text) || isWorldwideRemote(job);
  if (scope === "europe") return /\beurope|eu|emea|uk|germany|netherlands|france|spain|portugal|poland|ireland\b/.test(text) || isWorldwideRemote(job);

  return /\bindia|bangalore|bengaluru|mumbai|delhi|hyderabad|pune|chennai|gurgaon|gurugram\b/.test(text) || isWorldwideRemote(job);
}

function getPreferencesText(preferences: JobSearchPreferences) {
  return [
    `Target role: ${preferences.role}`,
    `Location: ${preferences.location}`,
    `Remote preference: ${preferences.remote}`,
    `Experience level: ${preferences.experienceLevel}`,
    `Job type: ${preferences.jobType}`,
    preferences.workAuthorization ? `Work authorization: ${preferences.workAuthorization}` : "",
    preferences.noticePeriod ? `Notice period: ${preferences.noticePeriod}` : ""
  ].filter(Boolean).join("\n");
}

function dedupeProviderJobs(jobs: ProviderJob[]) {
  const seen = new Set<string>();
  const uniqueJobs: ProviderJob[] = [];
  let duplicatesRemoved = 0;

  for (const job of jobs) {
    const keys = [
      job.jobUrl && `url:${job.jobUrl}`,
      `tc:${job.title.toLowerCase()}|${job.company.toLowerCase()}`,
      `tcl:${job.title.toLowerCase()}|${job.company.toLowerCase()}|${job.location.toLowerCase()}`
    ].filter(Boolean) as string[];

    if (keys.some((key) => seen.has(key))) {
      duplicatesRemoved += 1;
      continue;
    }

    keys.forEach((key) => seen.add(key));
    uniqueJobs.push(job);
  }

  return { uniqueJobs, duplicatesRemoved };
}

function roleRelevance(job: ProviderJob, roles: string[]) {
  const title = job.title.toLowerCase();
  const matchedRole = roles.find((role) => title.includes(role.toLowerCase()));
  return {
    label: matchedRole ? `Strong: ${matchedRole}` : "Checked",
    score: matchedRole ? 12 : 0
  };
}

function locationRelevance(job: ProviderJob, preferences: JobSearchPreferences) {
  const text = `${job.location} ${job.description}`.toLowerCase();
  const needles = getLocationNeedles(preferences);
  const matched = needles.find((needle) => needle && text.includes(needle.toLowerCase()));
  const remote = isWorldwideRemote(job);

  return {
    label: matched ? `Matched: ${matched}` : remote ? "Matched: remote" : "Checked",
    score: matched || remote ? 10 : 0
  };
}

function freshnessScore(job: ProviderJob) {
  if (!job.postedAt) return 0;
  const date = new Date(job.postedAt);
  if (Number.isNaN(date.getTime())) return 0;
  const ageDays = (Date.now() - date.getTime()) / 86_400_000;
  if (ageDays <= 7) return 8;
  if (ageDays <= 30) return 4;
  return 0;
}

async function fetchAdzunaJobs(query: string, preferences: JobSearchPreferences): Promise<ProviderJob[]> {
  const appId = process.env.ADZUNA_APP_ID;
  const appKey = process.env.ADZUNA_APP_KEY;
  if (!appId || !appKey) return [];

  const country = process.env.ADZUNA_COUNTRY || "us";
  const params = new URLSearchParams({
    app_id: appId,
    app_key: appKey,
    what: query,
    where: preferences.location || "",
    results_per_page: "10",
    content_type: "application/json"
  });

  if (preferences.remote.toLowerCase().includes("remote")) {
    params.set("what_and", "remote");
  }

  const response = await fetch(`https://api.adzuna.com/v1/api/jobs/${country}/search/1?${params}`, {
    next: { revalidate: 900 },
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS)
  });

  if (!response.ok) {
    throw new Error(`Adzuna job search failed with status ${response.status}`);
  }

  const payload = await response.json();
  return (payload.results || []).map((job: any) => ({
    title: cleanText(job.title || "Untitled role"),
    company: cleanText(job.company?.display_name || "Unknown company"),
    location: cleanText(job.location?.display_name || preferences.location || "Not specified"),
    source: sourceFromUrl(job.redirect_url || "", "Adzuna"),
    jobUrl: job.redirect_url || "",
    postedAt: job.created || null,
    description: cleanText(job.description || "").slice(0, 3000)
  }));
}

async function fetchJSearchJobs(query: string): Promise<ProviderJob[]> {
  const apiKey = process.env.JSEARCH_RAPIDAPI_KEY || process.env.RAPIDAPI_KEY;
  if (!apiKey) return [];

  const params = new URLSearchParams({
    query,
    page: "1",
    num_pages: "1",
    date_posted: "all"
  });

  const response = await fetch(`https://jsearch.p.rapidapi.com/search?${params}`, {
    headers: {
      "X-RapidAPI-Key": apiKey,
      "X-RapidAPI-Host": "jsearch.p.rapidapi.com"
    },
    next: { revalidate: 900 },
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS)
  });

  if (!response.ok) {
    throw new Error(`JSearch job search failed with status ${response.status}`);
  }

  const payload = await response.json();
  return (payload.data || []).slice(0, 10).map((job: any) => {
    const jobUrl = bestJSearchUrl(job);

    return {
      title: cleanText(job.job_title || "Untitled role"),
      company: cleanText(job.employer_name || "Unknown company"),
      location: cleanText([job.job_city, job.job_state, job.job_country].filter(Boolean).join(", ") || "Not specified"),
      source: sourceFromUrl(jobUrl, job.job_publisher || "JSearch"),
      jobUrl,
      postedAt: job.job_posted_at_datetime_utc || job.job_posted_at_timestamp || null,
      description: cleanText(job.job_description || "").slice(0, 3000)
    };
  });
}

async function fetchSerpApiJobs(query: string, preferences: JobSearchPreferences): Promise<ProviderJob[]> {
  const apiKey = process.env.SERPAPI_API_KEY;
  if (!apiKey) return [];

  const params = new URLSearchParams({
    engine: "google_jobs",
    q: query,
    location: preferences.location || "",
    api_key: apiKey
  });

  const response = await fetch(`https://serpapi.com/search.json?${params}`, {
    next: { revalidate: 900 },
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS)
  });

  if (!response.ok) {
    throw new Error(`SerpAPI job search failed with status ${response.status}`);
  }

  const payload = await response.json();
  return (payload.jobs_results || []).slice(0, 10).map((job: any) => {
    const applyUrl = job.apply_options?.[0]?.link || job.related_links?.[0]?.link || job.share_link || "";
    return {
      title: cleanText(job.title || "Untitled role"),
      company: cleanText(job.company_name || "Unknown company"),
      location: cleanText(job.location || preferences.location || "Not specified"),
      source: sourceFromUrl(applyUrl, job.detected_extensions?.posted_at ? "Google Jobs" : "SerpAPI"),
      jobUrl: applyUrl,
      postedAt: job.detected_extensions?.posted_at || null,
      description: cleanText(job.description || "").slice(0, 3000)
    };
  });
}

async function fetchProviderJobs(query: string, preferences: JobSearchPreferences) {
  if (process.env.JSEARCH_RAPIDAPI_KEY || process.env.RAPIDAPI_KEY) {
    return { provider: "JSearch", jobs: await fetchJSearchJobs(query) };
  }
  if (process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY) {
    return { provider: "Adzuna", jobs: await fetchAdzunaJobs(query, preferences) };
  }
  if (process.env.SERPAPI_API_KEY) {
    return { provider: "SerpAPI Google Jobs", jobs: await fetchSerpApiJobs(query, preferences) };
  }
  return { provider: undefined, jobs: [] };
}

async function fetchProviderJobsWithRetry(profile: JobMatchProfile, preferences: JobSearchPreferences) {
  const attempts = getSearchAttempts(profile, preferences);
  const debug: SearchDebug = {
    provider: process.env.JSEARCH_RAPIDAPI_KEY || process.env.RAPIDAPI_KEY
      ? "JSearch"
      : process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY
        ? "Adzuna"
        : process.env.SERPAPI_API_KEY
          ? "SerpAPI Google Jobs"
          : undefined,
    queriesAttempted: [],
    locationsAttempted: [],
    searchScope: getSearchScope(preferences),
    totalJobsReturned: 0,
    parsedIntent: parseSearchIntent(profile, preferences),
    jobsReturnedPerQuery: [],
    filtersApplied: [
      "US-only jobs removed",
      "Timezone-only CT/ET/EST/PST jobs removed unless worldwide remote",
      "Work mode and location intent filters applied"
    ]
  };
  const collectedJobs: ProviderJob[] = [];

  for (const attempt of attempts) {
    debug.queriesAttempted.push(attempt.query);
    debug.locationsAttempted.push(attempt.location || "role only");

    try {
      const { provider, jobs } = await fetchProviderJobs(attempt.query, { ...preferences, location: attempt.location });
      debug.provider = provider || debug.provider;
      debug.totalJobsReturned += jobs.length;
      debug.jobsReturnedPerQuery?.push({ query: attempt.query, count: jobs.length });
      collectedJobs.push(...jobs.filter((job) => isLocationAllowed(job, preferences)));

      if (collectedJobs.length >= TARGET_INITIAL_JOBS) break;
    } catch (error) {
      debug.apiError = error instanceof Error ? error.message : "Job search provider failed.";
      console.error("[search-jobs] Provider query failed", {
        query: attempt.query,
        location: attempt.location,
        error
      });
    }
  }

  return {
    provider: debug.provider,
    jobs: collectedJobs,
    query: debug.queriesAttempted[0] || "",
    debug: {
      ...debug,
      queriesAttempted: uniqueList(debug.queriesAttempted, 18),
      locationsAttempted: uniqueList(debug.locationsAttempted, 18)
    }
  };
}

export async function POST(request: Request) {
  try {
    const rateLimited = await enforceRateLimit(request, {
      namespace: "search-jobs",
      ...RATE_LIMITS.jobSearch
    });
    if (rateLimited) return rateLimited;

    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse();

    const body = await request.json();
    validateAllowedBody(body, ALLOWED_SEARCH_JOBS_FIELDS);
    const profile = body.profile as JobMatchProfile | undefined;
    const preferences = body.preferences as JobSearchPreferences | undefined;

    if (!profile || !preferences) {
      return NextResponse.json({ jobs: [], message: "Profile and job preferences are required." }, { status: 400 });
    }

    const attempts = getSearchAttempts(profile, preferences);
    const query = attempts[0]?.query || "";
    const hasProviderKey = isJobSearchProviderConfigured();

    if (!hasProviderKey) {
      return NextResponse.json({
        jobs: [],
        message: NOT_CONNECTED_MESSAGE,
        query,
        retrySuggestions: RETRY_SUGGESTIONS,
        debug: {
          queriesAttempted: attempts.map((attempt) => attempt.query),
          locationsAttempted: attempts.map((attempt) => attempt.location || "role only"),
          searchScope: getSearchScope(preferences),
          totalJobsReturned: 0,
          parsedIntent: parseSearchIntent(profile, preferences),
          jobsReturnedPerQuery: [],
          duplicatesRemoved: 0,
          filtersApplied: ["No provider key configured"]
        }
      } satisfies JobSearchResponse);
    }

    const { provider, jobs, debug } = await fetchProviderJobsWithRetry(profile, preferences);
    const { uniqueJobs: dedupedJobs, duplicatesRemoved } = dedupeProviderJobs(jobs.filter((job) => job.jobUrl));
    debug.duplicatesRemoved = duplicatesRemoved;
    const uniqueJobs = dedupedJobs.slice(0, MAX_VISIBLE_JOBS);

    console.log("[search-jobs] Query debug", debug);

    if (!uniqueJobs.length) {
      return NextResponse.json({
        jobs: [],
        provider,
        query: debug.queriesAttempted[0] || query,
        message: "No jobs found. Try broadening role, location, or work mode.",
        retrySuggestions: RETRY_SUGGESTIONS,
        debug
      } satisfies JobSearchResponse);
    }

    const rankedJobs: LiveJobResult[] = uniqueJobs.map((job, index) => {
        const matchInput = [
          `Job title: ${job.title}`,
          `Company: ${job.company}`,
          `Location: ${job.location}`,
          `Source: ${job.source}`,
          "",
          job.description
        ].join("\n");
        const match = buildMockJobMatch(profile, matchInput, getPreferencesText(preferences));

        const status = match.matchScore >= 85 ? "ready_to_apply" : "manual_review_required";

        const roleMatch = roleRelevance(job, debug.parsedIntent?.roles || getCandidateRoles(profile, preferences));
        const locationMatch = locationRelevance(job, preferences);
        const workMode = detectWorkMode(job);
        const applicationMode = detectApplicationMode(job);

        return {
          id: `${job.source}-${index}-${Buffer.from(job.jobUrl).toString("base64url").slice(0, 12)}`,
          title: job.title,
          company: job.company,
          location: job.location,
          source: job.source,
          jobUrl: job.jobUrl,
          postedAt: job.postedAt,
          description: job.description.slice(0, 700),
          matchScore: match.matchScore,
          roleMatch: roleMatch.label,
          locationMatch: locationMatch.label,
          workMode,
          applicationMode,
          status,
          fitReason: match.whyGoodFit[0] || "Matched against the candidate profile.",
          gaps: match.gaps,
          applicationKit: {
            resumeBullets: [],
            coverLetter: "",
            recruiterMessage: "",
            applicationAnswers: [],
            checklist: []
          }
        };
      });

    rankedJobs.sort((a, b) => {
      const aProvider = uniqueJobs.find((job) => job.jobUrl === a.jobUrl);
      const bProvider = uniqueJobs.find((job) => job.jobUrl === b.jobUrl);
      const aRole = aProvider ? roleRelevance(aProvider, debug.parsedIntent?.roles || []).score : 0;
      const bRole = bProvider ? roleRelevance(bProvider, debug.parsedIntent?.roles || []).score : 0;
      const aLocation = aProvider ? locationRelevance(aProvider, preferences).score : 0;
      const bLocation = bProvider ? locationRelevance(bProvider, preferences).score : 0;
      const aMode = a.workMode === "remote" && (debug.parsedIntent?.workModes.includes("remote") || preferences.remote.toLowerCase().includes("remote")) ? 6 : 0;
      const bMode = b.workMode === "remote" && (debug.parsedIntent?.workModes.includes("remote") || preferences.remote.toLowerCase().includes("remote")) ? 6 : 0;
      const aFresh = aProvider ? freshnessScore(aProvider) : 0;
      const bFresh = bProvider ? freshnessScore(bProvider) : 0;
      const aAts = aProvider ? atsPreferenceScore(aProvider) : 0;
      const bAts = bProvider ? atsPreferenceScore(bProvider) : 0;
      const aAuto = a.applicationMode === "supported_auto_apply" ? 30 : 0;
      const bAuto = b.applicationMode === "supported_auto_apply" ? 30 : 0;

      return (b.matchScore + bRole + bLocation + bMode + bFresh + bAts + bAuto) - (a.matchScore + aRole + aLocation + aMode + aFresh + aAts + aAuto);
    });
    const responsePayload = {
      jobs: rankedJobs.slice(0, MAX_VISIBLE_JOBS),
      provider,
      query: debug.queriesAttempted[0] || query,
      message: rankedJobs.length ? `${rankedJobs.length} jobs found fast. Select jobs to review and prepare applications.` : "No live jobs found for this search.",
      retrySuggestions: rankedJobs.length ? undefined : RETRY_SUGGESTIONS,
      debug
    } satisfies JobSearchResponse;

    return NextResponse.json(responsePayload);
  } catch (error) {
    const fieldsResponse = unexpectedFieldsResponse(error);
    if (fieldsResponse) return fieldsResponse;

    console.error("[search-jobs] Request failed", error);
    return NextResponse.json(
      {
        jobs: [],
        message: error instanceof Error ? error.message : "Job search failed. Please check the provider configuration.",
        retrySuggestions: RETRY_SUGGESTIONS
      },
      { status: 500 }
    );
  }
}
