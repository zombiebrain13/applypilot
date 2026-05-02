import { NextRequest, NextResponse } from "next/server";
import { execFile } from "child_process";
import { mkdtemp, readFile, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { promisify } from "util";
import { analyzePortfolioContent, buildMockPortfolioResponse, mapPortfolioResponseToProfile } from "@/lib/ai";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { cleanEmail, cleanUrl } from "@/lib/extraction-cleanup";
import { allowOpenAIMockFallback, getOpenAIClient, hasOpenAIKeyConfigured } from "@/lib/openai";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { unexpectedFieldsResponse, validateAllowedBody } from "@/lib/security/allowlist";
import { saveProfile } from "@/lib/store";
import { ApplicationDetailsFieldConfidence, CvAnalysisResponse, FieldConfidenceValue, PortfolioAnalysisResponse } from "@/lib/types";

export const runtime = "nodejs";

const ALLOWED_ANALYZE_CV_FIELDS = ["cvBase64", "cvName", "portfolioUrl", "isPdf", "cvText"] as const;

const execFileAsync = promisify(execFile);

function cleanCvText(text: string) {
  return text
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\s+\n/g, "\n")
    .trim()
    .slice(0, 10000);
}

async function extractPdfText(base64: string) {
  try {
    const buffer = Buffer.from(base64, "base64");
    const result = await pdfParse(buffer);
    const extractedText = cleanCvText(result.text || "");

    if (hasMeaningfulText(extractedText)) {
      return extractedText;
    }

    console.warn("[/api/analyze-cv] PDF has no readable text layer. Trying OCR fallback.");
    return await extractPdfTextWithVision(buffer);
  } catch (error) {
    console.error("[/api/analyze-cv] PDF extraction failed", error);
    return "";
  }
}

function hasMeaningfulText(text: string) {
  return (text.match(/[A-Za-z0-9]/g) || []).length >= 80;
}

async function renderPdfFirstPageToPng(buffer: Buffer) {
  if (process.platform !== "darwin") return "";

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "applypilot-cv-"));
  const pdfPath = path.join(tempDir, "cv.pdf");
  const pngPath = path.join(tempDir, "cv.png");

  try {
    await writeFile(pdfPath, buffer);
    await execFileAsync("/usr/bin/sips", ["-s", "format", "png", pdfPath, "--out", pngPath], {
      timeout: 15000
    });
    return (await readFile(pngPath)).toString("base64");
  } catch (error) {
    console.error("[/api/analyze-cv] PDF render for OCR failed", error);
    return "";
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

async function extractPdfTextWithVision(buffer: Buffer) {
  const client = getOpenAIClient();

  if (!client) return "";

  const pngBase64 = await renderPdfFirstPageToPng(buffer);
  if (!pngBase64) return "";

  try {
    const response = await client.responses.create({
      model: "gpt-4.1-mini",
      input: [
        {
          role: "system",
          content:
            "You are an OCR engine for CVs. Extract only text visible in the image. Preserve headings, contact details, skills, tools, education, and work experience. Do not add commentary or invent text."
        },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: "Extract all readable CV text from this image. Return plain text only."
            },
            {
              type: "input_image",
              image_url: `data:image/png;base64,${pngBase64}`
            }
          ]
        }
      ],
      max_output_tokens: 2200
    } as any);

    return cleanCvText(response.output_text || "");
  } catch (error) {
    console.error("[/api/analyze-cv] OpenAI OCR fallback failed", error);
    return "";
  }
}

const missingConfidence: ApplicationDetailsFieldConfidence = {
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
  remotePreference: "missing"
};

function firstMatch(text: string, patterns: RegExp[]) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const value = (match?.[1] || match?.[0] || "").trim();
    if (value) return value.replace(/[),.;]+$/g, "");
  }

  return "";
}

function extractEmail(text: string) {
  const candidates = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  return candidates.map(cleanEmail).find(Boolean) || "";
}

function cleanExtractedField(value: string, type: "email" | "url" | "text") {
  const raw = String(value || "").trim();
  if (!raw) return "";

  if (type === "email") {
    return cleanEmail(raw);
  }

  if (type === "url") {
    return cleanUrl(raw);
  }

  return raw.replace(/\s+/g, " ").trim();
}

function normalizeUrl(value: string) {
  return cleanExtractedField(value, "url");
}

function valueFoundInText(value: string, text: string) {
  if (!value) return false;
  const normalizedText = text.toLowerCase();
  const variants = [
    value,
    value.replace(/^https?:\/\//i, ""),
    value.replace(/^https?:\/\/www\./i, ""),
    value.replace(/^www\./i, "")
  ].map((item) => item.toLowerCase());

  return variants.some((variant) => variant && normalizedText.includes(variant));
}

function cleanNameCandidate(value: string) {
  return value
    .split(/\b(?:email|phone|location|portfolio|linkedin|github|website|skills|tools)\b/i)[0]
    .replace(/\.(pdf|docx?|txt)$/i, "")
    .replace(/\b(resume|cv|curriculum vitae|portfolio|copy|final|updated)\b/gi, " ")
    .replace(/\(\d+\)/g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isValidNameCandidate(value: string) {
  return /^[A-Z][A-Za-z.'-]+(?:[ \t]+[A-Z][A-Za-z.'-]+){1,3}$/.test(value)
    && !/(resume|curriculum|vitae|portfolio|email|phone|linkedin|github|website|www|http|developer|designer|editor|producer)/i.test(value);
}

function inferNameFromFileName(cvName: string) {
  const cleaned = cleanNameCandidate(cvName);
  return isValidNameCandidate(cleaned) ? cleaned : "";
}

function extractFullName(text: string, cvName: string) {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 10);

  const direct = firstMatch(text, [/^(?:name|full name)\s*[:\-]\s*([A-Z][A-Za-z.'-]+(?:[ \t]+[A-Z][A-Za-z.'-]+){1,3})/im]);
  if (direct) return direct;

  return lines.find(isValidNameCandidate) || inferNameFromFileName(cvName);
}

function extractLocation(text: string) {
  return firstMatch(text, [
    /(?:current\s+location|location|based\s+in)\s*[:\-]\s*([A-Za-z ,.-]{2,60})/i,
    /\b(Bangalore|Bengaluru|Mumbai|Delhi|New Delhi|Hyderabad|Chennai|Pune|Dubai|Abu Dhabi|Singapore|London|Berlin|Toronto|New York|India|UAE|United Kingdom|UK|Germany|Canada|Australia)\b/i
  ]);
}

function extractRemotePreference(text: string) {
  const explicit = firstMatch(text, [
    /(?:remote preference|work mode|work preference)\s*[:\-]\s*([A-Za-z /-]{2,40})/i,
    /\b(remote only|fully remote|remote-first|hybrid or on-site|hybrid or onsite|hybrid|onsite|on-site|no preference|remote)\b/i
  ]);

  if (!explicit) return "Remote allowed";
  if (/remote only|fully remote|remote-first/i.test(explicit)) return "Remote only";
  if (/hybrid or on-?site/i.test(explicit)) return "Hybrid or on-site";
  if (/hybrid/i.test(explicit)) return "Hybrid";
  if (/on-?site|onsite/i.test(explicit)) return "On-site";
  if (/no preference/i.test(explicit)) return "No preference";
  return "Remote allowed";
}

function extractWebsiteUrls(cvText: string) {
  const textWithoutEmails = cvText.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, " ");
  const urlText = textWithoutEmails
    .replace(/(https?:\/\/(?:www\.)?[a-z0-9.-]+\.[a-z]{2,})\s*\/\s*/gi, "$1/");
  const labeledPortfolio = firstMatch(urlText, [
    /(?:portfolio|website|site|behance)\s*[:\-]?\s*((?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s)]*)?)/i
  ]);
  const urls = Array.from(urlText.matchAll(/\b((?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.(?:com|io|dev|app|net|co|in|org|me|xyz)(?:\/[^\s)]*)?)/gi))
    .map((match) => match[1] || "")
    .filter(Boolean);
  const linkedinUrl = urls.find((url) => /linkedin\.com\/in\//i.test(url) || /linkedin\.com/i.test(url)) || "";
  const githubUrl = urls.find((url) => /github\.com/i.test(url)) || "";
  const portfolioUrl = labeledPortfolio || urls.find((url) => !/(linkedin|github|mailto)/i.test(url)) || "";

  return {
    portfolioUrl: normalizeUrl(portfolioUrl),
    linkedinUrl: normalizeUrl(linkedinUrl),
    githubUrl: normalizeUrl(githubUrl)
  };
}

function extractApplicationDetails(cvName: string, cvText: string, userPortfolioUrl = ""): CvAnalysisResponse["applicationDetails"] {
  const email = extractEmail(cvText);
  const phone = firstMatch(cvText, [/(?:\+?\d[\d\s().-]{7,}\d)/]);
  const urls = extractWebsiteUrls(cvText);
  const portfolioUrl = urls.portfolioUrl || normalizeUrl(userPortfolioUrl);

  return {
    fullName: extractFullName(cvText, cvName),
    email,
    phone,
    currentLocation: extractLocation(cvText),
    portfolioUrl,
    linkedinUrl: urls.linkedinUrl,
    githubUrl: urls.githubUrl,
    resumeFileName: cvName,
    noticePeriod: firstMatch(cvText, [/(?:notice period|availability)\s*[:\-]\s*([A-Za-z0-9 ,.-]{2,40})/i]),
    salaryExpectation: firstMatch(cvText, [/(?:expected salary|salary expectation|ctc)\s*[:\-]\s*([A-Za-z0-9₹$€£, .-]{2,50})/i]),
    workAuthorization: firstMatch(cvText, [/(?:work authorization|work permit|visa status)\s*[:\-]\s*([A-Za-z0-9 ,.-]{2,60})/i]),
    preferredLocations: firstMatch(cvText, [/(?:preferred locations?|location preference)\s*[:\-]\s*([A-Za-z ,.-]{2,80})/i]),
    remotePreference: extractRemotePreference(cvText)
  };
}

function confidenceFromText(value: string, cvText: string): FieldConfidenceValue {
  if (!value) return "missing";
  return valueFoundInText(value, cvText) ? "high" : "medium";
}

function buildFieldConfidence(
  details: CvAnalysisResponse["applicationDetails"],
  cvText: string,
  cvName: string,
  userPortfolioUrl = ""
): ApplicationDetailsFieldConfidence {
  const nameConfidence: FieldConfidenceValue = !details.fullName
    ? "missing"
    : valueFoundInText(details.fullName, cvText)
      ? "high"
      : inferNameFromFileName(cvName) === details.fullName
        ? "medium"
        : "medium";
  const portfolioConfidence: FieldConfidenceValue = !details.portfolioUrl
    ? "missing"
    : valueFoundInText(details.portfolioUrl, cvText)
      ? "high"
      : userPortfolioUrl && normalizeUrl(userPortfolioUrl) === details.portfolioUrl
        ? "medium"
        : "medium";

  return {
    ...missingConfidence,
    fullName: nameConfidence,
    email: confidenceFromText(details.email, cvText),
    phone: confidenceFromText(details.phone, cvText),
    currentLocation: confidenceFromText(details.currentLocation, cvText),
    portfolioUrl: portfolioConfidence,
    linkedinUrl: confidenceFromText(details.linkedinUrl, cvText),
    githubUrl: confidenceFromText(details.githubUrl, cvText),
    noticePeriod: confidenceFromText(details.noticePeriod, cvText),
    salaryExpectation: confidenceFromText(details.salaryExpectation, cvText),
    workAuthorization: confidenceFromText(details.workAuthorization, cvText),
    preferredLocations: confidenceFromText(details.preferredLocations, cvText),
    remotePreference: "medium"
  };
}

type ExtractedApplicationDetails = CvAnalysisResponse["applicationDetails"];

function mergeApplicationDetails(regexDetails: ExtractedApplicationDetails, aiDetails?: Partial<ExtractedApplicationDetails>) {
  if (!aiDetails) return regexDetails;

  return {
    ...regexDetails,
    fullName: regexDetails.fullName || aiDetails.fullName || "",
    email: regexDetails.email || aiDetails.email || "",
    phone: regexDetails.phone || aiDetails.phone || "",
    currentLocation: regexDetails.currentLocation || aiDetails.currentLocation || "",
    portfolioUrl: regexDetails.portfolioUrl || normalizeUrl(aiDetails.portfolioUrl || ""),
    linkedinUrl: regexDetails.linkedinUrl || normalizeUrl(aiDetails.linkedinUrl || ""),
    githubUrl: regexDetails.githubUrl || normalizeUrl(aiDetails.githubUrl || ""),
    noticePeriod: regexDetails.noticePeriod || aiDetails.noticePeriod || "",
    salaryExpectation: regexDetails.salaryExpectation || aiDetails.salaryExpectation || "",
    workAuthorization: regexDetails.workAuthorization || aiDetails.workAuthorization || "",
    preferredLocations: regexDetails.preferredLocations || aiDetails.preferredLocations || "",
    remotePreference: regexDetails.remotePreference || aiDetails.remotePreference || "Remote allowed",
    yearsOfExperience: aiDetails.yearsOfExperience || "",
    currentRole: aiDetails.currentRole || ""
  };
}

function cleanApplicationDetails(details: ExtractedApplicationDetails): ExtractedApplicationDetails {
  return {
    ...details,
    fullName: cleanNameCandidate(cleanExtractedField(details.fullName, "text")),
    email: cleanEmail(details.email),
    phone: cleanExtractedField(details.phone, "text").replace(/^[^\d+]+|[^\d)]+$/g, ""),
    currentLocation: cleanExtractedField(details.currentLocation, "text"),
    portfolioUrl: cleanUrl(details.portfolioUrl),
    linkedinUrl: cleanUrl(details.linkedinUrl),
    githubUrl: cleanUrl(details.githubUrl),
    noticePeriod: cleanExtractedField(details.noticePeriod, "text"),
    salaryExpectation: cleanExtractedField(details.salaryExpectation, "text"),
    workAuthorization: cleanExtractedField(details.workAuthorization, "text"),
    preferredLocations: cleanExtractedField(details.preferredLocations, "text"),
    remotePreference: cleanExtractedField(details.remotePreference, "text") || "Remote allowed"
  };
}

async function extractApplicationDetailsWithOpenAI(cvText: string) {
  const client = getOpenAIClient();
  if (!client) return null;

  const response = await client.responses.create({
    model: "gpt-4.1-mini",
    input: [
      {
        role: "system",
        content: "You extract application details from CV text. Use only the CV content. Do not invent missing values. Return JSON only."
      },
      {
        role: "user",
        content: `Extract these fields from the CV text:\n{\n  "fullName": "string",\n  "email": "string",\n  "phone": "string",\n  "currentLocation": "string",\n  "portfolioUrl": "string",\n  "linkedinUrl": "string",\n  "githubUrl": "string",\n  "noticePeriod": "string",\n  "salaryExpectation": "string",\n  "workAuthorization": "string",\n  "preferredLocations": "string",\n  "remotePreference": "Remote allowed | Remote only | Hybrid | On-site | Hybrid or on-site | No preference | string",\n  "yearsOfExperience": "string",\n  "currentRole": "string"\n}\n\nRules:\n- Leave unknown values as empty strings.\n- Candidate name is usually in the first 10 lines and is not Resume, CV, Portfolio, or a file name.\n- URLs may appear without https://.\n- Return JSON only.\n\nCV text:\n${cvText.slice(0, 10000)}`
      }
    ],
    max_output_tokens: 600,
    text: {
      format: {
        type: "json_schema",
        name: "cv_application_details",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            fullName: { type: "string" },
            email: { type: "string" },
            phone: { type: "string" },
            currentLocation: { type: "string" },
            portfolioUrl: { type: "string" },
            linkedinUrl: { type: "string" },
            githubUrl: { type: "string" },
            noticePeriod: { type: "string" },
            salaryExpectation: { type: "string" },
            workAuthorization: { type: "string" },
            preferredLocations: { type: "string" },
            remotePreference: { type: "string" },
            yearsOfExperience: { type: "string" },
            currentRole: { type: "string" }
          },
          required: [
            "fullName",
            "email",
            "phone",
            "currentLocation",
            "portfolioUrl",
            "linkedinUrl",
            "githubUrl",
            "noticePeriod",
            "salaryExpectation",
            "workAuthorization",
            "preferredLocations",
            "remotePreference",
            "yearsOfExperience",
            "currentRole"
          ]
        }
      }
    }
  } as any);

  const text = response.output_text || "{}";
  return JSON.parse(text) as Partial<ExtractedApplicationDetails>;
}

async function buildCvResponse(
  candidateProfile: PortfolioAnalysisResponse,
  cvName: string,
  cvText: string,
  userPortfolioUrl = "",
  useOpenAIExtraction = false
): Promise<CvAnalysisResponse> {
  const regexDetails = extractApplicationDetails(cvName, cvText, userPortfolioUrl);
  let aiDetails: Partial<ExtractedApplicationDetails> | null = null;

  if (useOpenAIExtraction) {
    try {
      aiDetails = await extractApplicationDetailsWithOpenAI(cvText);
    } catch (error) {
      console.error("[/api/analyze-cv] OpenAI application details extraction failed", error);
    }
  }

  const rawDetails = mergeApplicationDetails(regexDetails, aiDetails || undefined);
  const applicationDetails = cleanApplicationDetails(rawDetails);
  const fieldConfidence = buildFieldConfidence(applicationDetails, cvText, cvName, userPortfolioUrl);

  if (process.env.NODE_ENV !== "production") {
    console.log("raw extracted details", rawDetails);
    console.log("cleaned application details", applicationDetails);
    console.log("Field confidence:", fieldConfidence);
  }

  return {
    candidateProfile,
    applicationDetails,
    fieldConfidence
  };
}

export async function POST(request: NextRequest) {
  try {
    const rateLimited = await enforceRateLimit(request, {
      namespace: "analyze-cv",
      ...RATE_LIMITS.profileAnalysis
    });
    if (rateLimited) return rateLimited;

    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse();

    const body = await request.json();
    validateAllowedBody(body, ALLOWED_ANALYZE_CV_FIELDS);
    const cvBase64 = String(body.cvBase64 || "").trim();
    const cvName = String(body.cvName || "uploaded-cv").trim();
    const userPortfolioUrl = String(body.portfolioUrl || "").trim();
    const isPdf = Boolean(body.isPdf) || cvName.toLowerCase().endsWith(".pdf");
    const cvText = isPdf ? await extractPdfText(cvBase64) : cleanCvText(String(body.cvText || ""));

    if (!cvText) {
      return NextResponse.json({ error: "Could not read CV. Please upload a text-based PDF" }, { status: 400 });
    }

    const source = `CV upload: ${cvName}`;

    if (!hasOpenAIKeyConfigured()) {
      if (!allowOpenAIMockFallback()) {
        return NextResponse.json({ error: "OPENAI_API_KEY is required for CV analysis." }, { status: 503 });
      }

      const analysis = buildMockPortfolioResponse(source, cvText);
      await saveProfile(source, mapPortfolioResponseToProfile(source, analysis), user || undefined);
      return NextResponse.json(await buildCvResponse(analysis, cvName, cvText, userPortfolioUrl, false), {
        headers: {
          "X-ApplyPilot-Fallback": "missing-openai-key"
        }
      });
    }

    try {
      const analysis = await analyzePortfolioContent(source, cvText);
      await saveProfile(source, mapPortfolioResponseToProfile(source, analysis), user || undefined);
      return NextResponse.json(await buildCvResponse(analysis, cvName, cvText, userPortfolioUrl, true));
    } catch (error) {
      const message = error instanceof Error ? error.message : "OpenAI request failed.";

      if (!allowOpenAIMockFallback()) {
        return NextResponse.json({ error: message }, { status: 502 });
      }

      const fallback = buildMockPortfolioResponse(source, cvText);
      await saveProfile(source, mapPortfolioResponseToProfile(source, fallback), user || undefined);

      return NextResponse.json(await buildCvResponse(fallback, cvName, cvText, userPortfolioUrl, true), {
        headers: {
          "X-ApplyPilot-Fallback": "openai-error",
          "X-ApplyPilot-Fallback-Reason": message.slice(0, 180)
        }
      });
    }
  } catch (error) {
    const fieldsResponse = unexpectedFieldsResponse(error);
    if (fieldsResponse) return fieldsResponse;

    console.error("[/api/analyze-cv] Unexpected failure", error);
    return NextResponse.json({ error: "Unable to analyze CV right now." }, { status: 500 });
  }
}
