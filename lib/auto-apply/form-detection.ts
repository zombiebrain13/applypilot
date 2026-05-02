import { fetchSafeExternalUrl, UnsafeUrlError } from "@/lib/security/url-safety";
import { ApplicationDetails, ApplicationKit } from "@/lib/types";
import { ApplyPlatform, AUTO_SUBMIT_PLATFORMS } from "@/lib/auto-apply/platform-detection";

export type FieldPurpose =
  | "firstName"
  | "lastName"
  | "fullName"
  | "email"
  | "phone"
  | "location"
  | "linkedin"
  | "portfolio"
  | "github"
  | "resume"
  | "coverLetter"
  | "workAuthorization"
  | "noticePeriod"
  | "salaryExpectation"
  | "customQuestion"
  | "unknown";

export type DetectedFormField = {
  purpose: FieldPurpose;
  name: string;
  type: string;
  label: string;
  required: boolean;
  fillable: boolean;
};

export type FormDetectionResult = {
  supported: boolean;
  canFill: boolean;
  canSubmit: boolean;
  reason: string;
  actionUrl?: string;
  method?: string;
  fields: DetectedFormField[];
  missingFields: string[];
  blockedBy: string[];
};

function cleanText(value: string) {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeAttr(value: string) {
  return value
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

function parseAttributes(tag: string) {
  const attrs: Record<string, string> = {};

  for (const match of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)) {
    attrs[match[1].toLowerCase()] = decodeAttr(match[3] || match[4] || match[5] || "");
  }

  const withoutAssignedAttrs = tag.replace(/\s+[a-zA-Z_:][-a-zA-Z0-9_:.]*\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g, " ");
  for (const match of withoutAssignedAttrs.matchAll(/\s([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?=\s|\/?>)/g)) {
    const name = match[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = "";
  }

  return attrs;
}

function getLabelForField(html: string, attrs: Record<string, string>) {
  const id = attrs.id;
  const explicit = id
    ? html.match(new RegExp(`<label[^>]*for=["']${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'][^>]*>([\\s\\S]*?)<\\/label>`, "i"))?.[1]
    : "";

  return cleanText([
    explicit || "",
    attrs["aria-label"] || "",
    attrs.placeholder || "",
    attrs.name || "",
    attrs.id || ""
  ].filter(Boolean).join(" "));
}

function detectPurpose(fieldText: string, type: string): FieldPurpose {
  const value = fieldText.toLowerCase();

  if (type === "file" || /\b(resume|cv|curriculum|upload|attachment)\b/.test(value)) return "resume";
  if (/\b(first name|given name)\b/.test(value)) return "firstName";
  if (/\b(last name|surname|family name)\b/.test(value)) return "lastName";
  if (/\b(full name|your name|candidate name|name)\b/.test(value)) return "fullName";
  if (/\b(email|e-mail)\b/.test(value)) return "email";
  if (/\b(phone|mobile|telephone|contact number)\b/.test(value)) return "phone";
  if (/\b(location|city|country|address|where are you located)\b/.test(value)) return "location";
  if (/\blinkedin\b/.test(value)) return "linkedin";
  if (/\b(portfolio|website|personal site|work samples)\b/.test(value)) return "portfolio";
  if (/\bgithub\b/.test(value)) return "github";
  if (/\b(cover letter|message to hiring|why are you interested|why this role)\b/.test(value)) return "coverLetter";
  if (/\b(work authorization|authorized to work|visa|sponsorship)\b/.test(value)) return "workAuthorization";
  if (/\b(notice period|start date|available to start|join)\b/.test(value)) return "noticePeriod";
  if (/\b(salary|compensation|expected pay|ctc)\b/.test(value)) return "salaryExpectation";
  if (/\b(question|answer|tell us|anything else|describe|explain)\b/.test(value)) return "customQuestion";
  return "unknown";
}

function detectBlockers(html: string, status: number) {
  const body = html.toLowerCase();
  const blockedBy: string[] = [];

  if ([401, 402, 403, 407, 429].includes(status)) blockedBy.push(`HTTP ${status}`);
  if (/captcha|recaptcha|hcaptcha|cf-challenge|cloudflare|bot detection|are you human/.test(body)) blockedBy.push("CAPTCHA or bot protection detected");
  if (/sign in to apply|log in to apply|login to apply|create an account to apply|password/.test(body)) blockedBy.push("Login wall detected");
  if (/subscribe to apply|paywall|payment required/.test(body)) blockedBy.push("Paywall detected");

  return Array.from(new Set(blockedBy));
}

function resolveFormAction(jobUrl: string, formTag: string) {
  const attrs = parseAttributes(formTag);
  const method = (attrs.method || "get").toLowerCase();
  const action = attrs.action || jobUrl;

  try {
    return {
      actionUrl: new URL(action, jobUrl).toString(),
      method
    };
  } catch {
    return { actionUrl: jobUrl, method };
  }
}

function extractForms(html: string) {
  return Array.from(html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)).map((match) => match[0]);
}

function extractFieldsFromForm(formHtml: string) {
  const fields: DetectedFormField[] = [];
  const tags = [
    ...formHtml.matchAll(/<(input|textarea|select)\b[^>]*>/gi)
  ];

  for (const tag of tags) {
    const tagName = tag[1].toLowerCase();
    const attrs = parseAttributes(tag[0]);
    const type = tagName === "input" ? (attrs.type || "text").toLowerCase() : tagName;
    const name = attrs.name || attrs.id || "";

    if (!name || ["hidden", "submit", "button", "reset", "image"].includes(type)) continue;

    const label = getLabelForField(formHtml, attrs);
    const purpose = detectPurpose(label, type);
    const required = Object.prototype.hasOwnProperty.call(attrs, "required") || attrs["aria-required"] === "true";

    fields.push({
      purpose,
      name,
      type,
      label,
      required,
      fillable: purpose !== "unknown"
    });
  }

  return fields;
}

function chooseApplicationForm(forms: string[]) {
  return forms
    .map((form) => {
      const fields = extractFieldsFromForm(form);
      const score = fields.reduce((total, field) => {
        if (["email", "fullName", "firstName", "lastName", "resume", "coverLetter"].includes(field.purpose)) return total + 3;
        if (field.purpose !== "unknown") return total + 1;
        return total;
      }, 0);

      return { form, fields, score };
    })
    .sort((a, b) => b.score - a.score)[0] || null;
}

function missingRequiredFields(fields: DetectedFormField[], details?: ApplicationDetails, kit?: ApplicationKit) {
  const missing: string[] = [];

  for (const field of fields) {
    if (!field.required) continue;
    if (field.purpose === "unknown") {
      missing.push(field.label || field.name);
      continue;
    }

    if (field.purpose === "email" && !details?.email) missing.push("email");
    if (field.purpose === "fullName" && !details?.fullName) missing.push("full name");
    if (field.purpose === "phone" && !details?.phone) missing.push("phone");
    if (field.purpose === "location" && !details?.currentLocation) missing.push("location");
    if (field.purpose === "linkedin" && !details?.linkedinUrl) missing.push("LinkedIn");
    if (field.purpose === "portfolio" && !details?.portfolioUrl) missing.push("portfolio");
    if (field.purpose === "github" && !details?.githubUrl) missing.push("GitHub");
    if (field.purpose === "resume" && !details?.cvFileName) missing.push("CV file");
    if (field.purpose === "coverLetter" && !kit?.coverLetter) missing.push("cover letter");
    if (field.purpose === "workAuthorization" && !details?.workAuthorization) missing.push("work authorization");
    if (field.purpose === "noticePeriod" && !details?.noticePeriod) missing.push("notice period");
    if (field.purpose === "salaryExpectation" && !details?.expectedSalary) missing.push("salary expectation");
    if (field.purpose === "customQuestion" && !kit?.applicationAnswers?.length) missing.push(field.label || "custom question");
  }

  return Array.from(new Set(missing));
}

export async function detectApplyForm(
  jobUrl: string,
  platform: ApplyPlatform,
  details?: ApplicationDetails,
  kit?: ApplicationKit
): Promise<FormDetectionResult> {
  try {
    const response = await fetchSafeExternalUrl(jobUrl, {
      headers: {
        "User-Agent": "ApplyPilot/1.0 safe-apply-form-detector"
      },
      signal: AbortSignal.timeout(8000)
    }, {
      allowLocalhostForTests: true
    });
    const html = await response.text();
    const blockedBy = detectBlockers(html, response.status);

    if (blockedBy.length) {
      return {
        supported: false,
        canFill: false,
        canSubmit: false,
        reason: blockedBy.join("; "),
        fields: [],
        missingFields: [],
        blockedBy
      };
    }

    const forms = extractForms(html);
    const selectedForm = chooseApplicationForm(forms);

    if (!selectedForm || !selectedForm.fields.length) {
      return {
        supported: false,
        canFill: false,
        canSubmit: false,
        reason: "No readable application form was detected on this page.",
        fields: [],
        missingFields: [],
        blockedBy: []
      };
    }

    const { actionUrl, method } = resolveFormAction(jobUrl, selectedForm.form.match(/<form\b[^>]*>/i)?.[0] || "");
    const missingFields = missingRequiredFields(selectedForm.fields, details, kit);
    const canFill = selectedForm.fields.some((field) => field.fillable);
    const submitEnabled = realSubmitEnabled();
    const canSubmit = Boolean(
      submitEnabled
      && AUTO_SUBMIT_PLATFORMS.includes(platform)
      && method === "post"
      && canFill
      && !missingFields.length
    );

    return {
      supported: canFill,
      canFill,
      canSubmit,
      actionUrl,
      method,
      fields: selectedForm.fields,
      missingFields,
      blockedBy: [],
      reason: canSubmit
        ? "Supported form detected. Submit remains blocked until user presses Confirm Submit."
        : AUTO_SUBMIT_PLATFORMS.includes(platform) && method === "post" && canFill && !missingFields.length && !submitEnabled
          ? "Auto-submit is in QA mode. ApplyPilot prepared your application; open the job page to submit."
        : canFill
          ? "Form fields detected. ApplyPilot can guide/fill known fields, but final submission may require the user."
          : "A form was found, but fields could not be mapped safely."
    };
  } catch (error) {
    return {
      supported: false,
      canFill: false,
      canSubmit: false,
      reason: error instanceof UnsafeUrlError ? error.message : "Could not safely inspect this apply page.",
      fields: [],
      missingFields: [],
      blockedBy: []
    };
  }
}

export function realSubmitEnabled() {
  return process.env.ENABLE_REAL_AUTO_SUBMIT === "true";
}
