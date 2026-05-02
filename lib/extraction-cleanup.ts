import type { ApplicationDetails } from "@/lib/types";

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const KNOWN_TLDS = "com|net|org|io|co|in|dev|app|edu|gov|ai|me|xyz";
const KNOWN_HOST_PATTERN = `(?:linkedin\\.com|github\\.com|(?:[a-z0-9-]+\\.)+(?:netlify\\.app|vercel\\.app|github\\.io|${KNOWN_TLDS}))`;
const SINGLE_ARTIFACT_BEFORE_HOST = `([A-Z])(?=[a-z0-9-]+\\.(?:netlify\\.app|vercel\\.app|github\\.io|${KNOWN_TLDS}))`;

export function cleanEmail(raw: string): string {
  const source = String(raw || "").trim().replace(/^[\s"'(<[\]{]+|[\s"',.;:)>}\]]+$/g, "");
  const candidates = source.match(EMAIL_REGEX) || [];

  for (const candidate of candidates) {
    let cleaned = candidate.trim().replace(/^[<()[\]{},;:]+|[<()[\]{},;:]+$/g, "");
    cleaned = cleaned.replace(new RegExp(`^(.+?\\.(?:${KNOWN_TLDS}))([A-Z])$`), "$1");
    cleaned = cleaned.replace(/^([LBTI])(?=[a-z0-9._%+-]+@)/, "");

    const valid = cleaned.match(/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/)?.[0] || "";
    if (valid) return valid.toLowerCase();
  }

  return "";
}

export function cleanUrl(raw: string): string {
  const source = String(raw || "").trim();
  if (!source) return "";

  let cleaned = source
    .replace(/\s+/g, "")
    .replace(/^[<()[\]{},;:]+|[<()[\]{},;:]+$/g, "")
    .replace(/[),.;:]+$/g, "");

  cleaned = cleaned.replace(new RegExp(`^(https?:\\/\\/)${SINGLE_ARTIFACT_BEFORE_HOST}`), "$1");
  cleaned = cleaned.replace(new RegExp(`^${SINGLE_ARTIFACT_BEFORE_HOST}`), "");

  const knownUrl = cleaned.match(new RegExp(`(?:https?:\\/\\/)?(?:www\\.)?${KNOWN_HOST_PATTERN}(?:\\/[^\\s)]*)?`, "i"))?.[0] || "";
  if (knownUrl) cleaned = knownUrl;
  cleaned = cleaned.replace(
    /(\/[A-Za-z0-9._-]*?)(CONTACT|SKILLS|TOOLS|EDUCATION|PROFILE|PROJECTS|WORK(?:EXPERIENCE)?)$/,
    "$1"
  );

  try {
    const url = new URL(/^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`);
    return url.href.replace(/\/$/, "");
  } catch {
    return "";
  }
}

export function cleanApplicationDetailsFields(details: ApplicationDetails): ApplicationDetails {
  return {
    ...details,
    email: cleanEmail(details.email) || details.email.trim().toLowerCase(),
    portfolioUrl: cleanUrl(details.portfolioUrl),
    linkedinUrl: cleanUrl(details.linkedinUrl),
    githubUrl: cleanUrl(details.githubUrl)
  };
}
