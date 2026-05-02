import { getOpenAIClient } from "@/lib/openai";
import { demoMatch, demoProfile } from "@/lib/demo-data";
import {
  ApplicationGeneratorResponse,
  JobMatchProfile,
  JobMatchResponse,
  JobAnalysisResponse,
  MatchArtifacts,
  PortfolioAnalysisResponse,
  ProfileAnalysis
} from "@/lib/types";
import { getReadiness } from "@/lib/utils";

function uniqueTokens(text: string) {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((token) => token.length > 2)
    )
  );
}

function uniqueList(values: string[], limit = 8) {
  return Array.from(
    new Set(
      values
        .map((value) => value.trim())
        .filter(Boolean)
    )
  ).slice(0, limit);
}

function scoreTokenOverlap(profileValues: string[], jobValues: string[]) {
  const normalizedProfile = uniqueTokens(profileValues.join(" "));
  const normalizedJob = uniqueTokens(jobValues.join(" "));

  if (!normalizedJob.length) return 0;

  const overlap = normalizedJob.filter((token) => normalizedProfile.includes(token)).length;
  return overlap / normalizedJob.length;
}

function countMatches(text: string, patterns: RegExp[]) {
  return patterns.reduce((total, pattern) => total + (pattern.test(text) ? 1 : 0), 0);
}

function inferExperienceLevel(text: string) {
  const normalized = text.toLowerCase();

  if (/(lead|principal|architect|head of|founder|director|10\+|9\+|8\+|7\+|senior)/.test(normalized)) {
    return "senior";
  }
  if (/(3\+|4\+|5\+|6\+|mid|experienced|selected clients|agency|commercials|brand films)/.test(normalized)) {
    return "mid";
  }
  return "junior";
}

function inferYearsRange(text: string) {
  const normalized = text.toLowerCase();
  const explicitYears = normalized.match(/(\d{1,2})\s*\+?\s*(?:years|yrs)/);

  if (explicitYears?.[1]) {
    return `${explicitYears[1]}+ years inferred`;
  }

  if (/(10\+|9\+|8\+|7\+|senior|lead|principal|head of|director)/.test(normalized)) {
    return "7+ years inferred";
  }
  if (/(3\+|4\+|5\+|6\+|mid|experienced|selected clients|agency|commercials|brand films)/.test(normalized)) {
    return "3-6 years inferred";
  }
  return "0-2 years inferred";
}

function inferExperienceType(text: string) {
  const normalized = text.toLowerCase();
  const types = uniqueList(
    [
      /\bfreelance|independent\b/.test(normalized) ? "freelance" : "",
      /\bagency|studio\b/.test(normalized) ? "agency/studio" : "",
      /\bbrand|commercials?|campaigns?\b/.test(normalized) ? "brand/commercial" : "",
      /\bstartup|saas|product\b/.test(normalized) ? "product/startup" : "",
      /\bfilm|documentary|cinematograph|production|shoot\b/.test(normalized) ? "visual production" : "",
      /\bclient|clients\b/.test(normalized) ? "client-facing" : ""
    ],
    3
  );

  return types.length ? `${types.join(", ")} experience` : "portfolio-led project experience";
}

function inferDescriptiveExperience(text: string) {
  const level = inferExperienceLevel(text);
  const label = level === "senior" ? "Senior-level" : level === "mid" ? "Mid-level" : "Junior-level";
  return `${label}, ${inferYearsRange(text)}, ${inferExperienceType(text)}`;
}

function fitLevelFromScore(score: number): JobMatchResponse["fitLevel"] {
  if (score >= 80) return "Strong Fit";
  if (score >= 65) return "Good Fit";
  if (score >= 45) return "Possible Fit";
  return "Weak Fit";
}

const SCORING_STOP_WORDS = new Set([
  "and",
  "are",
  "for",
  "from",
  "have",
  "job",
  "jobs",
  "role",
  "roles",
  "the",
  "this",
  "that",
  "with",
  "work",
  "works",
  "working",
  "candidate",
  "company",
  "team",
  "experience",
  "experienced",
  "skill",
  "skills",
  "strong",
  "good",
  "great",
  "excellent",
  "ability",
  "knowledge",
  "required",
  "preferred"
]);

const SHORT_SIGNAL_TOKENS = new Set(["ai", "ui", "ux", "qa", "3d"]);

const ROLE_DOMAIN_PATTERNS = {
  video: /\b(video|film|filmmaker|editor|editing|cinematograph|production|producer|motion|camera|shoot|commercial|brand film)\b/,
  productDesign: /\b(product design|ux|ui|figma|prototype|wireframe|interaction design|visual design|design system)\b/,
  engineering: /\b(frontend|front-end|backend|full stack|developer|engineer|react|next\.?js|typescript|javascript|software)\b/,
  marketing: /\b(marketing|growth|seo|copywriter|content strategy|campaign|social media)\b/,
  data: /\b(data|analytics|analyst|machine learning|ml|python|sql|dashboard)\b/
};

type SeniorityLevel = "junior" | "mid" | "senior" | "unknown";

function scoringTokens(text: string) {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/c\+\+/g, "cplusplus")
        .replace(/next\.js/g, "nextjs")
        .replace(/node\.js/g, "nodejs")
        .match(/[a-z0-9+#]+/g)
        ?.filter((token) => (token.length > 2 || SHORT_SIGNAL_TOKENS.has(token)) && !SCORING_STOP_WORDS.has(token)) || []
    )
  );
}

function termMatchesText(term: string, text: string, textTokens = scoringTokens(text)) {
  const normalizedTerm = term.trim().toLowerCase();
  if (!normalizedTerm) return false;

  const normalizedText = text.toLowerCase();
  if (normalizedTerm.length > 2 && normalizedText.includes(normalizedTerm)) return true;

  const tokens = scoringTokens(term);
  if (!tokens.length) return false;

  const overlap = tokens.filter((token) => textTokens.includes(token)).length;
  const required = tokens.length <= 2 ? tokens.length : Math.ceil(tokens.length * 0.66);
  return overlap >= required;
}

function matchedProfileTerms(values: string[], text: string, limit = 5) {
  const textTokens = scoringTokens(text);
  return uniqueList(values.filter((value) => termMatchesText(value, text, textTokens)), limit);
}

function scoreProfileCoverage(values: string[], text: string, targetMatches = 4) {
  const terms = uniqueList(values, 10);
  if (!terms.length) return 0.35;

  const matched = matchedProfileTerms(terms, text, targetMatches + 2);
  const denominator = Math.max(1, Math.min(targetMatches, terms.length));
  return Math.min(1, matched.length / denominator);
}

function extractJobTitle(jobDescription: string) {
  const explicitTitle = jobDescription.match(/^\s*Job title:\s*(.+)$/im)?.[1];
  if (explicitTitle) return explicitTitle.trim();
  return jobDescription.split("\n").find((line) => line.trim().length > 4)?.trim() || jobDescription.slice(0, 140);
}

function detectRoleDomains(text: string) {
  const normalized = text.toLowerCase();
  return Object.entries(ROLE_DOMAIN_PATTERNS)
    .filter(([, pattern]) => pattern.test(normalized))
    .map(([domain]) => domain);
}

function scoreRoleAlignment(profile: JobMatchProfile, jobDescription: string) {
  const jobTitle = extractJobTitle(jobDescription);
  const candidateRoles = uniqueList([...(profile.bestFitRoles || []), profile.roleCategory], 8);
  const jobText = `${jobTitle}\n${jobDescription}`;
  const jobTitleTokens = scoringTokens(jobTitle);
  const jobTextTokens = scoringTokens(jobText);

  let bestScore = 0;
  let bestRole = "";

  for (const role of candidateRoles) {
    const roleTokens = scoringTokens(role);
    if (!roleTokens.length) continue;

    const phraseMatched = termMatchesText(role, jobText, jobTextTokens);
    const titleOverlap = roleTokens.filter((token) => jobTitleTokens.includes(token)).length / roleTokens.length;
    const fullTextOverlap = roleTokens.filter((token) => jobTextTokens.includes(token)).length / roleTokens.length;
    const score = phraseMatched ? 1 : Math.max(titleOverlap, fullTextOverlap * 0.75);

    if (score > bestScore) {
      bestScore = score;
      bestRole = role;
    }
  }

  const profileDomains = detectRoleDomains(candidateRoles.join(" "));
  const jobDomains = detectRoleDomains(jobText);
  const domainOverlap = profileDomains.some((domain) => jobDomains.includes(domain));

  if (!bestScore && domainOverlap) {
    bestScore = 0.35;
    bestRole = profileDomains[0] || "adjacent role";
  }

  return {
    score: Math.min(1, bestScore),
    matchedRole: bestRole || candidateRoles[0] || profile.roleCategory
  };
}

function inferSeniorityLevel(text: string): SeniorityLevel {
  const normalized = text.toLowerCase();
  if (/\b(intern|internship|trainee|entry[-\s]?level|graduate|fresher|junior|0\s*[-+]\s*2|0-2|1\+|2\+)\b/.test(normalized)) {
    return "junior";
  }
  if (/\b(senior|lead|principal|staff|head of|manager|7\+|8\+|9\+|10\+|8\s*years|10\s*years)\b/.test(normalized)) {
    return "senior";
  }
  if (/\b(mid|mid[-\s]?level|3\+|4\+|5\+|6\+|3\s*years|4\s*years|5\s*years|6\s*years)\b/.test(normalized)) {
    return "mid";
  }
  return "unknown";
}

function scoreExperienceAlignment(profile: JobMatchProfile, jobDescription: string) {
  const candidateLevel = inferSeniorityLevel(profile.experienceLevel || profile.summary || "");
  const jobLevel = inferSeniorityLevel(jobDescription);

  if (jobLevel === "unknown" || candidateLevel === "unknown") return 0.78;
  if (candidateLevel === jobLevel) return 1;
  if (candidateLevel === "junior" && jobLevel === "senior") return 0.2;
  if (candidateLevel === "junior" && jobLevel === "mid") return 0.55;
  if (candidateLevel === "mid" && jobLevel === "senior") return 0.68;
  if (candidateLevel === "senior" && jobLevel === "junior") return 0.72;
  return 0.82;
}

function scorePreferenceAlignment(jobDescription: string, jobPreferences: string) {
  if (!jobPreferences.trim()) return 0.78;

  const jobText = jobDescription.toLowerCase();
  const preferences = jobPreferences.toLowerCase();
  const jobRemote = /\b(remote|work from home|wfh|worldwide|anywhere)\b/.test(jobText);
  const jobOnsiteOnly = /\b(on[-\s]?site|office[-\s]?based|in office)\b/.test(jobText) && !jobRemote;
  const remoteOnly = /remote preference:\s*remote only|remote only/.test(preferences);
  const onsiteOnly = /remote preference:\s*(on-site|onsite)|on-site|onsite/.test(preferences);

  if (remoteOnly && jobOnsiteOnly) return 0.35;
  if (onsiteOnly && jobRemote && !/\bhybrid\b/.test(jobText)) return 0.62;

  const preferredLocation = preferences.match(/location:\s*([^\n]+)/)?.[1]?.trim() || "";
  if (/\bus only|united states only|u\.s\. only|\bct\b|\bet\b|\best\b|\bpst\b/.test(jobText) && !jobRemote) {
    return 0.25;
  }
  if (preferredLocation && preferredLocation !== "not specified") {
    const locationTokens = scoringTokens(preferredLocation).filter((token) => !["remote", "allowed", "only"].includes(token));
    if (locationTokens.some((token) => jobText.includes(token))) return 0.95;
  }
  if (jobRemote && /remote allowed|remote only|worldwide remote|no preference/.test(preferences)) return 0.9;

  return 0.72;
}

function calibrateJobMatchScore(
  profile: JobMatchProfile,
  jobDescription: string,
  aiScore: number,
  jobPreferences = ""
) {
  const role = scoreRoleAlignment(profile, jobDescription);
  const skillScore = scoreProfileCoverage(profile.skills || [], jobDescription, 4);
  const toolScore = scoreProfileCoverage(profile.tools || [], jobDescription, 3);
  const experienceScore = scoreExperienceAlignment(profile, jobDescription);
  const preferenceScore = scorePreferenceAlignment(jobDescription, jobPreferences);
  const evidenceScore = skillScore * 0.7 + toolScore * 0.3;
  const deterministicScore =
    role.score * 32
    + skillScore * 28
    + toolScore * 14
    + experienceScore * 16
    + preferenceScore * 10;

  let score = Math.round(deterministicScore * 0.72 + aiScore * 0.28);

  if (role.score < 0.25) score = Math.min(score, 55);
  else if (role.score < 0.45) score = Math.min(score, 68);
  else if (role.score < 0.65) score = Math.min(score, 78);

  if (evidenceScore < 0.2) score = Math.min(score, 58);
  else if (evidenceScore < 0.4) score = Math.min(score, 74);

  if (experienceScore < 0.35) score = Math.min(score, 62);
  if (preferenceScore < 0.5) score = Math.min(score, 60);

  const qualifiesForReadyQueue =
    role.score >= 0.65
    && evidenceScore >= 0.4
    && experienceScore >= 0.55
    && preferenceScore >= 0.7;

  if (!qualifiesForReadyQueue) score = Math.min(score, 84);

  return {
    score: Math.max(0, Math.min(100, score)),
    signals: {
      roleScore: role.score,
      matchedRole: role.matchedRole,
      skillScore,
      toolScore,
      experienceScore,
      preferenceScore,
      evidenceScore
    }
  };
}

type ApplicationEvidenceProfile = Partial<JobMatchProfile & ProfileAnalysis>;

function profileEvidence(profile: ApplicationEvidenceProfile) {
  const skills = uniqueList(profile.skills || [], 4);
  const tools = uniqueList(profile.tools || [], 4);
  const roles = uniqueList([...(profile.bestFitRoles || []), ...(profile.targetRoles || [])], 3);
  const strengths = uniqueList(profile.strengths || [], 3);
  const roleCategory = profile.roleCategory || profile.portfolioCategory || roles[0] || "the role";
  const experience = profile.experienceLevel || profile.experienceType || "portfolio-backed experience";
  const summary = profile.summary?.split("\n").filter(Boolean)[0] || "";

  return { skills, tools, roles, strengths, roleCategory, experience, summary };
}

function inferCandidateName(profile: ApplicationEvidenceProfile) {
  const text = `${profile.positioningLine || ""}\n${profile.summary || ""}`;
  const match = text.match(/\b(?:I am|I'm|I’m|this is)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b/);
  return match?.[1];
}

function sanitizeApplicationText(text: string, candidateName?: string) {
  const replacements: Array<[RegExp, string]> = [
    [/\[Your Name\]/gi, candidateName || ""],
    [/\bpassionate\b/gi, "focused"],
    [/\bimpactful storytelling\b/gi, "clear story structure"],
    [/\bcaught my attention\b/gi, "matches my background"],
    [/\bcreative vision\b/gi, "visual direction"]
  ];

  return replacements
    .reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), text)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function sanitizeJobMatchResponse(response: JobMatchResponse, profile: ApplicationEvidenceProfile): JobMatchResponse {
  const candidateName = inferCandidateName(profile);
  const sanitizeList = (items: string[], limit: number) =>
    uniqueList(items.map((item) => sanitizeApplicationText(item, candidateName)), limit);

  return {
    ...response,
    whyGoodFit: sanitizeList(response.whyGoodFit, 5),
    gaps: sanitizeList(response.gaps, 5),
    tailoredResumeBullets: sanitizeList(response.tailoredResumeBullets, 5),
    coverLetter: sanitizeApplicationText(response.coverLetter, candidateName),
    introMessage: sanitizeApplicationText(response.introMessage, candidateName),
    commonApplicationAnswers: sanitizeList(response.commonApplicationAnswers, 5),
    applicationChecklist: sanitizeList(response.applicationChecklist, 6)
  };
}

function sanitizeApplicationGeneratorResponse(
  response: ApplicationGeneratorResponse,
  profile: ApplicationEvidenceProfile
): ApplicationGeneratorResponse {
  const candidateName = inferCandidateName(profile);

  return {
    coverLetter: sanitizeApplicationText(response.coverLetter, candidateName),
    recruiterMessage: sanitizeApplicationText(response.recruiterMessage, candidateName),
    applicationAnswer: sanitizeApplicationText(response.applicationAnswer, candidateName)
  };
}

export function buildMockJobMatch(
  profile: JobMatchProfile,
  jobDescription: string,
  jobPreferences = ""
): JobMatchResponse {
  const normalizedJob = `${jobDescription}\n${jobPreferences}`.toLowerCase();
  const matchingSkills = matchedProfileTerms(profile.skills, normalizedJob, 5);
  const matchingTools = matchedProfileTerms(profile.tools, normalizedJob, 5);
  const role = scoreRoleAlignment(profile, jobDescription);
  const localScore = Math.round(
    34
    + role.score * 26
    + Math.min(1, matchingSkills.length / 4) * 24
    + Math.min(1, matchingTools.length / 3) * 12
  );
  const { score, signals } = calibrateJobMatchScore(profile, jobDescription, localScore, jobPreferences);
  const roleMatch = signals.roleScore >= 0.65;
  const leadRole = profile.bestFitRoles[0] || profile.roleCategory;
  const leadSkill = matchingSkills[0] || profile.skills[0] || profile.roleCategory;
  const leadTool = matchingTools[0] || profile.tools[0] || "their current workflow";
  const evidence = profileEvidence(profile);
  const strongestStrength = evidence.strengths[0] || evidence.summary || "portfolio-backed execution";
  const toolsText = evidence.tools.length ? evidence.tools.join(", ") : leadTool;

  return sanitizeJobMatchResponse({
    matchScore: score,
    fitLevel: fitLevelFromScore(score),
    whyGoodFit: uniqueList(
      [
        `The profile is positioned around ${leadRole}, which lines up with the role direction.`,
        `${leadSkill} is already visible in the portfolio profile and can be emphasized for this application.`,
        `${evidence.experience} gives useful context for the level of work the candidate can credibly discuss.`,
        strongestStrength ? `A clear proof point to lean on is ${strongestStrength}.` : "",
        matchingTools.length ? `The job mentions tools that overlap with the profile, including ${matchingTools.join(", ")}.` : ""
      ],
      4
    ),
    gaps: uniqueList(
      [
        matchingSkills.length < 2 ? "The job may require more proof of specific must-have skills than the current profile shows." : "",
        !roleMatch ? "The role title is not a perfect one-to-one match, so the application should make the connection explicit." : "",
        signals.experienceScore < 0.6 ? "The requested seniority may be higher than the profile clearly proves." : "",
        signals.preferenceScore < 0.7 ? "The job may not fully match the selected location or work-mode preferences." : "",
        "Review the job post for any required tools, years, or domain experience not shown in the portfolio profile."
      ],
      3
    ),
    tailoredResumeBullets: [
      `Built portfolio work around ${leadSkill}, translating briefs into clear, application-ready outcomes.`,
      `Used ${toolsText} to support polished delivery across ${profile.roleCategory.toLowerCase()} projects.`,
      `Presented work with a clear point of view: ${profile.positioningLine}`
    ],
    coverLetter:
      `Hi,\n\nI’m applying because the role lines up with specific work already visible in my profile: ${evidence.summary || profile.positioningLine}\n\nThe strongest overlap is ${leadRole}, with proof around ${leadSkill}, ${toolsText}, and ${evidence.experience}. I would use that background to produce the outcomes described in the job post without overstating anything beyond the portfolio.\n\nI’d be glad to share the most relevant work and discuss where I can contribute quickly.`,
    introMessage:
      `Hi, I’m interested in this role. My profile lines up through ${leadRole}, ${leadSkill}, and hands-on work with ${toolsText}. I can share the most relevant portfolio pieces if useful.`,
    commonApplicationAnswers: [
      `Why are you a good fit?\nMy strongest fit is the overlap between ${leadRole}, ${leadSkill}, ${toolsText}, and the job's need for practical execution. I would still review the role requirements carefully before submitting.`,
      `Why do you want this role?\nThe role lines up with the kind of work I want to do next: focused, hands-on projects where ${leadSkill} and clear delivery matter.`,
      `Anything else to share?\nMy application is about 80% ready from this match. I would personalize the final details, confirm the must-have requirements, and approve only supported submissions.`
    ],
    applicationChecklist: [
      "Review the job post for must-have requirements before submitting.",
      "Paste the strongest resume bullets into your CV or application form.",
      "Personalize the cover letter greeting and company reference.",
      "Attach portfolio links that directly support the role.",
      "Open the job page manually and confirm the platform rules before applying.",
      "Submit manually and track the application in ApplyPilot."
    ]
  }, profile);
}

export function buildMockPortfolioResponse(portfolioUrl: string, extractedText = ""): PortfolioAnalysisResponse {
  const normalizedText = extractedText.toLowerCase();
  const filmSignals = countMatches(normalizedText, [
    /\bfilm\b/,
    /\bvideo\b/,
    /\bedit(or|ing)?\b/,
    /\bshoot(ing)?\b/,
    /\bproduction\b/,
    /\bcinematograph(y|er)\b/,
    /\bbrand films?\b/,
    /\bcommercials?\b/,
    /\bdirect(or|ing)\b/,
    /\bcolor grading\b/,
    /\bpost[- ]production\b/,
    /\bdocumentary\b/
  ]);
  const productSignals = countMatches(normalizedText, [
    /\bui\b/,
    /\bux\b/,
    /\bproduct design\b/,
    /\bdesign system\b/,
    /\bfigma\b/,
    /\bwireframe\b/,
    /\bprototype\b/,
    /\bfrontend\b/,
    /\breact\b/,
    /\bnext\.?js\b/
  ]);

  if (filmSignals >= productSignals && filmSignals >= 2) {
    const role =
      normalizedText.includes("cinematograph") ? "Cinematographer"
      : normalizedText.includes("editor") || /\bedit(ing)?\b/.test(normalizedText) ? "Editor"
      : normalizedText.includes("producer") ? "Video Producer"
      : normalizedText.includes("creative director") ? "Creative Director"
      : "Filmmaker";

    const detectedSkills = uniqueList(
      [
        /\bstorytelling\b/.test(normalizedText) ? "Visual storytelling" : "",
        /\bcinematograph(y|er)\b/.test(normalizedText) ? "Cinematography" : "",
        /\bedit(or|ing)?\b/.test(normalizedText) ? "Video editing" : "",
        /\bcolor grading\b/.test(normalizedText) ? "Color grading" : "",
        /\bdirect(or|ing)\b/.test(normalizedText) ? "Direction" : "",
        /\bproduction\b/.test(normalizedText) ? "Production planning" : "",
        /\bcommercials?\b/.test(normalizedText) ? "Commercial production" : "",
        /\bbrand films?\b/.test(normalizedText) ? "Brand film development" : ""
      ],
      5
    );

    const detectedTools = uniqueList(
      [
        /premiere/.test(normalizedText) ? "Premiere Pro" : "",
        /after effects/.test(normalizedText) ? "After Effects" : "",
        /davinci|resolve/.test(normalizedText) ? "DaVinci Resolve" : "",
        /camera|arri|red|sony fx|blackmagic|canon eos/.test(normalizedText) ? "Camera equipment" : "",
        /lightroom|photoshop/.test(normalizedText) ? "Adobe Creative Suite" : "",
        /gimbal|drone/.test(normalizedText) ? "On-set equipment" : ""
      ],
      6
    );

    return {
      positioningLine: "I make films that know what they are trying to say",
      summary: `Hire this person when the work needs to move from brief to polished film without hand-holding.\nThey can shape the visual approach, capture usable footage, and deliver finished assets that feel intentional.`,
      skills: detectedSkills.length
        ? detectedSkills
        : ["Visual storytelling", "Video production", "Editing", "Production planning"],
      tools: detectedTools.length
        ? detectedTools
        : ["Premiere Pro", "After Effects", "DaVinci Resolve", "Camera equipment"],
      bestFitRoles: uniqueList([role, "Video Producer", "Creative Director"], 3),
      strengths: uniqueList(["Story-first framing", "Set-to-edit judgment", "Visual consistency", "Client-ready delivery"], 4),
      edge: "Thinks like an editor while filming, so the shoot captures the connective tissue most crews only notice in post.",
      roleCategory: role,
      experienceLevel: inferDescriptiveExperience(extractedText)
    };
  }

  const detectedSkills = uniqueList(
    [
      normalizedText.includes("design") ? "Product design" : "",
      normalizedText.includes("ux") ? "UX design" : "",
      normalizedText.includes("ui") ? "UI systems" : "",
      normalizedText.includes("react") ? "React development" : "",
      normalizedText.includes("next") ? "Next.js development" : "",
      normalizedText.includes("ai") ? "AI workflow design" : "",
      "Product thinking",
      "Frontend collaboration"
    ],
    6
  );
  const detectedTools = uniqueList(
    [
      normalizedText.includes("figma") ? "Figma" : "",
      normalizedText.includes("next") ? "Next.js" : "",
      normalizedText.includes("tailwind") ? "Tailwind CSS" : "",
      normalizedText.includes("supabase") ? "Supabase" : "",
      normalizedText.includes("openai") ? "OpenAI API" : "",
      "Modern web tools"
    ],
    6
  );
  const role = normalizedText.includes("designer")
    ? "Product Designer"
    : normalizedText.includes("developer") || normalizedText.includes("engineer")
      ? "Product Engineer"
      : "Creative Technologist";

  return {
    positioningLine: "I turn fuzzy product ideas into screens people can actually use",
    summary: `Hire this person when a rough product direction needs sharper flows, usable screens, and fast execution.\nThey can translate ambiguity into digital work that looks considered and is easier for teams to build on.`,
    skills: detectedSkills.length ? detectedSkills : ["Product design", "Frontend execution", "AI-assisted workflows"],
    tools: detectedTools.length ? detectedTools : ["Figma", "Next.js", "Tailwind CSS"],
    bestFitRoles: uniqueList([role, "Product Designer", "Creative Technologist"], 3),
    strengths: uniqueList(["Product clarity", "Execution taste", "Portfolio presentation", "Cross-functional handoff"], 4),
    edge: "Keeps the original product instinct alive while cutting away the interface noise that usually buries it.",
    roleCategory: role,
    experienceLevel: inferDescriptiveExperience(extractedText)
  };
}

export async function generateJobMatch(
  profile: JobMatchProfile,
  jobDescription: string,
  jobPreferences = ""
): Promise<JobMatchResponse> {
  const client = getOpenAIClient();

  if (!client) {
    return buildMockJobMatch(profile, jobDescription, jobPreferences);
  }

  console.log("[generateJobMatch] Calling OpenAI", {
    jobDescriptionLength: jobDescription.length,
    jobPreferencesLength: jobPreferences.length,
    model: "gpt-4.1-mini"
  });

  try {
    const trimmedJobDescription = jobDescription.slice(0, 10000);
    const response = await client.responses.create({
      model: "gpt-4.1-mini",
      max_output_tokens: 900,
      input: [
        {
          role: "system",
          content:
            "Act like a sharp career strategist. Compare the candidate profile with the job description and job preferences, then return JSON only.\n\nRules:\n- Be honest. Do not overhype weak matches.\n- Match score must be realistic, not generous.\n- Scoring rubric: 90-100 = near-perfect same role, clear seniority fit, strong must-have skill/tool overlap, and no location/work-mode conflict. 80-89 = direct role fit with most must-haves and only minor gaps. 65-79 = good but incomplete fit, adjacent role, or several missing requirements. 45-64 = partial/transferable fit with major gaps. Below 45 = weak or mismatched role.\n- Do not score 85+ when the role title/category is only adjacent, seniority is unclear or too high, location/work mode conflicts, or core required tools are missing.\n- Use concrete evidence from the candidate profile: skills, tools, role fit, experience level, strengths, and portfolio summary.\n- Do not invent experience, tools, companies, projects, clients, results, metrics, or credentials.\n- Avoid generic phrases: passionate, impactful storytelling, caught my attention, creative vision, results-driven, dynamic, innovative.\n- Explain why the person fits the job with specific evidence.\n- Mention gaps clearly but constructively.\n- Resume bullets should be tailored to the job and anchored in the profile evidence.\n- Cover letter should be short, confident, human, and specific to the role. Do not use placeholders.\n- Intro message should be short, direct, and human. Keep it to 2-3 short lines.\n- If a candidate name is clearly available in the profile, use it. Otherwise do not write [Your Name] or any placeholder signature.\n- Generate concise answers for common application questions such as why this role, why you are a fit, and anything else to share.\n- Use only the candidate profile, job preferences, and job description.\n- Never claim the app can fully auto-apply to LinkedIn, Indeed, or any job platform.\n- The final checklist must include: \"Your application is 80% ready. Review and approve before submission.\"\n- If the platform is LinkedIn, Indeed, blocked, or unclear, say manual submit is required.\n\nReturn JSON only with: matchScore, fitLevel, whyGoodFit, gaps, tailoredResumeBullets, coverLetter, introMessage, commonApplicationAnswers, applicationChecklist."
        },
        {
          role: "user",
          content: JSON.stringify({
            profile,
            jobPreferences,
            jobDescription: trimmedJobDescription
          })
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "job_match",
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              matchScore: { type: "number", minimum: 0, maximum: 100 },
              fitLevel: { type: "string", enum: ["Strong Fit", "Good Fit", "Possible Fit", "Weak Fit"] },
              whyGoodFit: { type: "array", items: { type: "string" } },
              gaps: { type: "array", items: { type: "string" } },
              tailoredResumeBullets: { type: "array", items: { type: "string" } },
              coverLetter: { type: "string" },
              introMessage: { type: "string" },
              commonApplicationAnswers: { type: "array", items: { type: "string" } },
              applicationChecklist: { type: "array", items: { type: "string" } }
            },
            required: [
              "matchScore",
              "fitLevel",
              "whyGoodFit",
              "gaps",
              "tailoredResumeBullets",
              "coverLetter",
              "introMessage",
              "commonApplicationAnswers",
              "applicationChecklist"
            ]
          }
        }
      }
    });

    console.log("[generateJobMatch] OpenAI response received", {
      length: response.output_text?.length || 0,
      preview: (response.output_text || "").slice(0, 220)
    });
    const parsed = JSON.parse(response.output_text || "{}") as JobMatchResponse;
    const aiScore = Math.max(0, Math.min(100, Math.round(Number(parsed.matchScore) || 0)));
    const calibrated = calibrateJobMatchScore(profile, trimmedJobDescription, aiScore, jobPreferences);

    console.log("[generateJobMatch] Calibrated match score", {
      aiScore,
      calibratedScore: calibrated.score,
      signals: calibrated.signals
    });

    return sanitizeJobMatchResponse({
      matchScore: calibrated.score,
      fitLevel: fitLevelFromScore(calibrated.score),
      whyGoodFit: uniqueList(parsed.whyGoodFit || [], 5),
      gaps: uniqueList(parsed.gaps || [], 5),
      tailoredResumeBullets: uniqueList(parsed.tailoredResumeBullets || [], 5),
      coverLetter: parsed.coverLetter || "",
      introMessage: parsed.introMessage || "",
      commonApplicationAnswers: uniqueList(parsed.commonApplicationAnswers || [], 5),
      applicationChecklist: uniqueList(parsed.applicationChecklist || [], 6)
    }, profile);
  } catch (error) {
    console.error("[generateJobMatch] OpenAI request failed", error);
    throw error instanceof Error ? error : new Error("OpenAI request failed.");
  }
}

function buildDemoPortfolio(portfolioUrl: string): ProfileAnalysis {
  return {
    ...demoProfile,
    summary: `Portfolio analyzed from ${portfolioUrl}. ${demoProfile.summary}`
  };
}

export function mapPortfolioResponseToProfile(
  portfolioUrl: string,
  analysis: PortfolioAnalysisResponse
): ProfileAnalysis {
  return {
    summary: `${analysis.positioningLine}\n${analysis.summary}`,
    skills: uniqueList(analysis.skills, 8),
    tools: uniqueList(analysis.tools, 8),
    experienceType: analysis.experienceLevel,
    portfolioCategory: analysis.roleCategory,
    targetRoles: uniqueList(analysis.bestFitRoles.length ? analysis.bestFitRoles : [analysis.roleCategory], 4)
  };
}

export function buildMockJobAnalysis(
  profile: ProfileAnalysis,
  company: string,
  jobTitle: string,
  description: string
): Omit<JobAnalysisResponse, "matchScore" | "status" | "scoreBreakdown"> {
  const normalizedText = description.toLowerCase();
  const requiredSkills = uniqueList(
    [
      /\bfigma\b/.test(normalizedText) ? "Figma" : "",
      /\breact\b/.test(normalizedText) ? "React" : "",
      /\bnext\.?js\b/.test(normalizedText) ? "Next.js" : "",
      /\bdesign systems?\b/.test(normalizedText) ? "Design systems" : "",
      /\buser research\b/.test(normalizedText) ? "User research" : "",
      /\bprototype|prototyping\b/.test(normalizedText) ? "Prototyping" : "",
      /\bvideo\b/.test(normalizedText) ? "Video production" : "",
      /\bstorytelling\b/.test(normalizedText) ? "Storytelling" : ""
    ],
    6
  );

  const jobCategory =
    /\bcinematograph|film|video producer|editor|filmmaker|creative director\b/.test(normalizedText)
      ? /\bcinematograph/.test(normalizedText) ? "Cinematographer"
      : /\beditor|editing\b/.test(normalizedText) ? "Editor"
      : /\bcreative director\b/.test(normalizedText) ? "Creative Director"
      : /\bproducer\b/.test(normalizedText) ? "Video Producer"
      : "Filmmaker"
    : /\bdesigner\b/.test(normalizedText)
      ? "Product Designer"
      : /\bengineer|developer|frontend\b/.test(normalizedText)
        ? "Product Engineer"
        : profile.portfolioCategory;

  const experienceLevel = inferExperienceLevel(description);

  return {
    jobTitle: jobTitle || "Untitled Role",
    company: company || "Unknown Company",
    requiredSkills: requiredSkills.length ? requiredSkills : profile.skills.slice(0, 4),
    experienceLevel,
    jobCategory
  };
}

export function buildMockApplicationContent(
  profile: ProfileAnalysis,
  job: JobAnalysisResponse
): ApplicationGeneratorResponse {
  const role = job.jobTitle || job.jobCategory;
  const company = job.company || "your team";
  const leadSkill = profile.skills[0] || profile.portfolioCategory;
  const leadTool = profile.tools[0] || "modern creative tools";
  const evidence = profileEvidence(profile);
  const roleFit = profile.targetRoles[0] || profile.portfolioCategory;

  return sanitizeApplicationGeneratorResponse({
    coverLetter:
      `Hi ${company} team,\n\nI’m applying for the ${role} role because it connects with specific work already shown in my profile: ${evidence.summary || roleFit}.\n\nThe clearest overlap is ${leadSkill}, supported by ${leadTool} and ${evidence.experience}. I would bring that same practical delivery to the role, with attention to the requirements in the job post and without overstating claims beyond the portfolio.\n\nI’d be glad to share the most relevant work and discuss where I can contribute quickly.`,
    recruiterMessage:
      `Hi ${company} team,\nI’m interested in the ${role} role.\nMy profile lines up through ${leadSkill}, ${leadTool}, and ${roleFit}.`,
    applicationAnswer:
      `My fit is strongest where the role needs ${leadSkill}, ${leadTool}, and ${evidence.experience}. I would review the final requirements before submitting and use the profile evidence to tailor the application precisely.`
  }, profile);
}

export function computeMatchScore(
  profile: ProfileAnalysis,
  job: Omit<JobAnalysisResponse, "matchScore" | "status" | "scoreBreakdown">
): Pick<JobAnalysisResponse, "matchScore" | "status" | "scoreBreakdown"> {
  const skillsScore = Math.round(scoreTokenOverlap(profile.skills, job.requiredSkills) * 40);
  const roleMatch = scoreTokenOverlap(
    [profile.portfolioCategory, ...profile.targetRoles],
    [job.jobCategory, job.jobTitle]
  );
  const roleScore = Math.round(roleMatch * 20);
  const profileExperience = profile.experienceType.toLowerCase().includes("senior")
    ? "senior"
    : profile.experienceType.toLowerCase().includes("junior")
      ? "junior"
      : "mid";
  const experienceMatch =
    profileExperience === job.experienceLevel
      ? 20
      : profileExperience === "senior" && job.experienceLevel === "mid"
        ? 16
        : profileExperience === "mid" && job.experienceLevel === "junior"
          ? 16
          : 10;
  const portfolioRelevance = Math.round(
    scoreTokenOverlap(
      [profile.summary, profile.portfolioCategory, ...profile.skills, ...profile.tools],
      [job.jobCategory, job.jobTitle, ...job.requiredSkills]
    ) * 20
  );
  const matchScore = Math.max(0, Math.min(100, skillsScore + roleScore + experienceMatch + portfolioRelevance));

  return {
    matchScore,
    status: getReadiness(matchScore),
    scoreBreakdown: {
      skills: skillsScore,
      role: roleScore,
      experience: experienceMatch,
      portfolioRelevance
    }
  };
}

export async function analyzePortfolioContent(
  portfolioUrl: string,
  extractedText: string
): Promise<PortfolioAnalysisResponse> {
  const client = getOpenAIClient();

  if (!client) {
    return buildMockPortfolioResponse(portfolioUrl, extractedText);
  }

  console.log("[analyzePortfolioContent] Calling OpenAI", {
    portfolioUrl,
    extractedTextLength: extractedText.length,
    model: "gpt-4.1-mini"
  });

  try {
    const portfolioText = extractedText.slice(0, 8000);
    const response = await client.responses.create({
      model: "gpt-4.1-mini",
      max_output_tokens: 500,
      input: [
        {
          role: "system",
          content:
	            "Analyze this portfolio as a premium personal brand strategist and return JSON only.\n\nOutput quality rules:\n- Write concise, confident, specific career positioning that sounds human, not corporate.\n- Avoid generic words and phrases: passionate, impactful, versatile, creative professional, specializing, excellence, passion, results-driven, detail-oriented, dynamic, innovative.\n- Do not flatter. Make claims only from evidence in the portfolio text.\n- Prefer concrete outputs, mediums, audiences, tools, and work contexts over personality traits.\n\nField rules:\n- positioningLine: one short, sharp personal brand headline. It should sound like something the candidate would actually say about themselves.\n- positioningLine can be first person when natural.\n- positioningLine must avoid corporate phrasing, buzzwords, and polished recruiter language.\n- Good style: \"I make films that know what they are trying to say\" or \"I turn fuzzy product ideas into screens people can actually use\".\n- Bad style: \"Strategic creative professional delivering impactful visual solutions\".\n- summary: 1-2 short lines written as a hiring pitch. Explain what work this person can produce and why a team/client would hire them.\n- edge must be one short, specific differentiator based only on the portfolio content. Do not invent claims.\n- experienceLevel: descriptive, not just junior/mid/senior. Include level, years if stated or reasonably inferred, and context such as freelance, brand, agency, studio, product, startup, client-facing, or visual production.\n- Example experienceLevel: Mid-level, 3-6 years inferred, brand/commercial and freelance visual production experience.\n- skills: max 5, specific capabilities.\n- tools: max 6, only tools found or strongly evidenced.\n- bestFitRoles: max 3.\n- strengths: max 4, concrete work strengths.\n- Never invent tools, clients, years, awards, or experience.\n- If unclear, infer conservatively and say inferred where needed.\n\nReturn: positioningLine, summary, skills, tools, bestFitRoles, strengths, edge, roleCategory, experienceLevel."
        },
        {
          role: "user",
          content: `Portfolio URL: ${portfolioUrl}\n\nPortfolio text:\n${portfolioText}`
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "portfolio_analysis",
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              summary: { type: "string" },
              positioningLine: { type: "string" },
              skills: { type: "array", maxItems: 5, items: { type: "string" } },
              tools: { type: "array", maxItems: 6, items: { type: "string" } },
              bestFitRoles: { type: "array", maxItems: 3, items: { type: "string" } },
              strengths: { type: "array", maxItems: 4, items: { type: "string" } },
              edge: { type: "string" },
              roleCategory: { type: "string" },
              experienceLevel: { type: "string" }
            },
            required: [
              "positioningLine",
              "summary",
              "skills",
              "tools",
              "bestFitRoles",
              "strengths",
              "edge",
              "roleCategory",
              "experienceLevel"
            ]
          }
        }
      }
    });

    console.log("[analyzePortfolioContent] OpenAI raw response", response.output_text || "");
    const parsed = JSON.parse(response.output_text || "{}") as PortfolioAnalysisResponse;
    return {
      positioningLine: parsed.positioningLine || "",
      summary: parsed.summary || "",
      skills: uniqueList(parsed.skills || [], 5),
      tools: uniqueList(parsed.tools || [], 6),
      bestFitRoles: uniqueList(parsed.bestFitRoles || [], 3),
      strengths: uniqueList(parsed.strengths || [], 4),
      edge: parsed.edge || "",
      roleCategory: parsed.roleCategory || "Creative Specialist",
      experienceLevel: parsed.experienceLevel || inferDescriptiveExperience(extractedText)
    };
  } catch (error) {
    console.error("[analyzePortfolioContent] OpenAI request failed", error);
    throw error instanceof Error ? error : new Error("OpenAI request failed.");
  }
}

export async function analyzeJobContent(
  profile: ProfileAnalysis,
  company: string,
  jobTitle: string,
  description: string
): Promise<Omit<JobAnalysisResponse, "matchScore" | "status" | "scoreBreakdown">> {
  const client = getOpenAIClient();

  if (!client) {
    return buildMockJobAnalysis(profile, company, jobTitle, description);
  }

  console.log("[analyzeJobContent] Calling OpenAI", {
    company,
    jobTitle,
    descriptionLength: description.length,
    model: process.env.OPENAI_MODEL || "gpt-4.1-mini"
  });

  try {
    const response = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      input: [
        {
          role: "system",
          content:
            "Analyze this job description and return strict JSON with: jobTitle, company, requiredSkills (array), experienceLevel (junior/mid/senior), jobCategory. Be specific, infer the actual role carefully, and avoid generic labels when the description supports a clearer category."
        },
        {
          role: "user",
          content: JSON.stringify({ company, jobTitle, description, profileCategory: profile.portfolioCategory })
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "job_analysis",
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              jobTitle: { type: "string" },
              company: { type: "string" },
              requiredSkills: { type: "array", items: { type: "string" } },
              experienceLevel: { type: "string", enum: ["junior", "mid", "senior"] },
              jobCategory: { type: "string" }
            },
            required: ["jobTitle", "company", "requiredSkills", "experienceLevel", "jobCategory"]
          }
        }
      }
    });

    console.log("[analyzeJobContent] OpenAI raw response", response.output_text || "");
    return JSON.parse(response.output_text || "{}") as Omit<
      JobAnalysisResponse,
      "matchScore" | "status" | "scoreBreakdown"
    >;
  } catch (error) {
    console.error("[analyzeJobContent] OpenAI request failed", error);
    throw error instanceof Error ? error : new Error("OpenAI request failed.");
  }
}

export async function generateApplicationContent(
  profile: ProfileAnalysis,
  job: JobAnalysisResponse
): Promise<ApplicationGeneratorResponse> {
  const client = getOpenAIClient();

  if (!client) {
    return buildMockApplicationContent(profile, job);
  }

  console.log("[generateApplicationContent] Calling OpenAI", {
    company: job.company,
    jobTitle: job.jobTitle,
    matchScore: job.matchScore,
    model: process.env.OPENAI_MODEL || "gpt-4.1-mini"
  });

  try {
    const response = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      input: [
        {
          role: "system",
          content:
            "Generate concise, human-sounding application content using only the candidate profile and job. Return strict JSON with keys coverLetter, recruiterMessage, applicationAnswer.\n\nRules:\n- Cover letter must be 100-120 words.\n- Recruiter message must be exactly 3 short lines.\n- Use specific evidence from the candidate profile: tools, role fit, experience, skills, and portfolio strengths.\n- Avoid generic phrases: passionate, impactful storytelling, caught my attention, creative vision, results-driven, dynamic, innovative.\n- Do not invent tools, projects, companies, results, metrics, or credentials.\n- If a candidate name is clearly available in the profile, use it. Otherwise do not write [Your Name] or any placeholder.\n- Make the recruiter message short, direct, and human."
        },
        {
          role: "user",
          content: JSON.stringify({ profile, job })
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "application_generator",
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              coverLetter: { type: "string" },
              recruiterMessage: { type: "string" },
              applicationAnswer: { type: "string" }
            },
            required: ["coverLetter", "recruiterMessage", "applicationAnswer"]
          }
        }
      }
    });

    console.log("[generateApplicationContent] OpenAI raw response", response.output_text || "");
    return sanitizeApplicationGeneratorResponse(
      JSON.parse(response.output_text || "{}") as ApplicationGeneratorResponse,
      profile
    );
  } catch (error) {
    console.error("[generateApplicationContent] OpenAI request failed", error);
    throw error instanceof Error ? error : new Error("OpenAI request failed.");
  }
}

function buildDemoMatch(
  profile: ProfileAnalysis,
  jobDescription: string,
  role: string,
  company: string
): MatchArtifacts {
  const profileTokens = uniqueTokens(
    [profile.summary, ...profile.skills, ...profile.tools, ...profile.targetRoles].join(" ")
  );
  const jdTokens = uniqueTokens(jobDescription);
  const overlap = jdTokens.filter((token) => profileTokens.includes(token)).length;
  const score = Math.min(95, Math.max(32, Math.round((overlap / Math.max(jdTokens.length, 1)) * 250)));
  const fallback = demoMatch(role, company);

  return { ...fallback, score, readiness: getReadiness(score) };
}

export async function analyzePortfolio(portfolioUrl: string): Promise<ProfileAnalysis> {
  const client = getOpenAIClient();

  if (!client) {
    return buildDemoPortfolio(portfolioUrl);
  }

  try {
    const response = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      input: [
        {
          role: "system",
          content:
            "You extract a structured professional profile from a portfolio link. Return strict JSON with keys: summary, skills, tools, experienceType, portfolioCategory, targetRoles."
        },
        {
          role: "user",
          content: `Analyze this portfolio URL and infer the strongest professional profile from it: ${portfolioUrl}`
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "portfolio_profile",
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              summary: { type: "string" },
              skills: { type: "array", items: { type: "string" } },
              tools: { type: "array", items: { type: "string" } },
              experienceType: { type: "string" },
              portfolioCategory: { type: "string" },
              targetRoles: { type: "array", items: { type: "string" } }
            },
            required: [
              "summary",
              "skills",
              "tools",
              "experienceType",
              "portfolioCategory",
              "targetRoles"
            ]
          }
        }
      }
    });

    const output = response.output_text || "";
    return JSON.parse(output) as ProfileAnalysis;
  } catch {
    return buildDemoPortfolio(portfolioUrl);
  }
}

export async function scoreJobMatch(
  profile: ProfileAnalysis,
  jobDescription: string,
  role: string,
  company: string
): Promise<MatchArtifacts> {
  const client = getOpenAIClient();

  if (!client) {
    return buildDemoMatch(profile, jobDescription, role, company);
  }

  try {
    const response = await client.responses.create({
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      input: [
        {
          role: "system",
          content:
            "You compare a candidate profile to a job description. Return strict JSON with keys: score, strengths, gaps, shortPitch, coverLetter, applicationAnswer.\n\nRules:\n- Use specific evidence from the profile: tools, role fit, skills, experience, and portfolio strengths.\n- Avoid generic phrases: passionate, impactful storytelling, caught my attention, creative vision, results-driven, dynamic, innovative.\n- Do not invent tools, projects, companies, results, metrics, or credentials.\n- If a candidate name is clearly available in the profile, use it. Otherwise do not write [Your Name] or any placeholder.\n- Keep the short pitch direct and human."
        },
        {
          role: "user",
          content: JSON.stringify({ profile, role, company, jobDescription })
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "job_match",
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              score: { type: "number" },
              strengths: { type: "array", items: { type: "string" } },
              gaps: { type: "array", items: { type: "string" } },
              shortPitch: { type: "string" },
              coverLetter: { type: "string" },
              applicationAnswer: { type: "string" }
            },
            required: [
              "score",
              "strengths",
              "gaps",
              "shortPitch",
              "coverLetter",
              "applicationAnswer"
            ]
          }
        }
      }
    });

    const output = JSON.parse(response.output_text || "{}") as Omit<MatchArtifacts, "readiness">;
    const score = Math.round(output.score);
    const candidateName = inferCandidateName(profile);

    return {
      ...output,
      score,
      readiness: getReadiness(score),
      strengths: uniqueList((output.strengths || []).map((item) => sanitizeApplicationText(item, candidateName)), 5),
      gaps: uniqueList((output.gaps || []).map((item) => sanitizeApplicationText(item, candidateName)), 5),
      shortPitch: sanitizeApplicationText(output.shortPitch || "", candidateName),
      coverLetter: sanitizeApplicationText(output.coverLetter || "", candidateName),
      applicationAnswer: sanitizeApplicationText(output.applicationAnswer || "", candidateName)
    };
  } catch {
    return buildDemoMatch(profile, jobDescription, role, company);
  }
}
