import { ApplicationMode } from "@/lib/types";

export type ApplyPlatform =
  | "greenhouse"
  | "lever"
  | "workable"
  | "ashby"
  | "generic_company_form"
  | "dailyremote"
  | "remoteok"
  | "wellfound"
  | "linkedin"
  | "indeed"
  | "unknown";

export const AUTO_SUBMIT_PLATFORMS: ApplyPlatform[] = ["greenhouse", "lever", "ashby", "workable"];
export const MANUAL_ONLY_PLATFORMS: ApplyPlatform[] = ["linkedin", "indeed"];
export const ASSISTABLE_PLATFORMS: ApplyPlatform[] = ["dailyremote", "remoteok", "wellfound", "generic_company_form"];

function safeUrlHost(jobUrl: string) {
  try {
    return new URL(jobUrl).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function detectApplyPlatform(jobUrl: string, source = ""): ApplyPlatform {
  const host = safeUrlHost(jobUrl);
  const value = `${host} ${jobUrl} ${source}`.toLowerCase();

  if (/greenhouse\.io|boards\.greenhouse|job-boards\.greenhouse/.test(value)) return "greenhouse";
  if (/lever\.co|jobs\.lever/.test(value)) return "lever";
  if (/workable\.com|apply\.workable/.test(value)) return "workable";
  if (/ashbyhq\.com|jobs\.ashbyhq/.test(value)) return "ashby";
  if (/dailyremote\.com|dailyremote/.test(value)) return "dailyremote";
  if (/remoteok\.com|remoteok/.test(value)) return "remoteok";
  if (/wellfound\.com|angel\.co|wellfound/.test(value)) return "wellfound";
  if (/linkedin\./.test(value)) return "linkedin";
  if (/indeed\./.test(value)) return "indeed";
  if (/^https?:\/\//i.test(jobUrl)) return "generic_company_form";
  return "unknown";
}

export function defaultApplicationModeForPlatform(platform: ApplyPlatform): ApplicationMode {
  if (platform === "unknown") return "unsupported";
  if (MANUAL_ONLY_PLATFORMS.includes(platform)) return "manual_submit_required";
  if (AUTO_SUBMIT_PLATFORMS.includes(platform)) return "browser_assisted_apply";
  if (ASSISTABLE_PLATFORMS.includes(platform)) return "browser_assisted_apply";
  return "manual_submit_required";
}

export function platformDisplayName(platform: ApplyPlatform) {
  const labels: Record<ApplyPlatform, string> = {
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

  return labels[platform];
}
