import { AutoApplyRequest, AutoApplyResponse } from "@/lib/auto-apply-engine";
import { detectAdapterSupport, fillDetectedApplication, submitDetectedApplication } from "@/lib/auto-apply/adapters/common";
import { DetectedFormField } from "@/lib/auto-apply/form-detection";
import { isHostnameAllowed } from "@/lib/security/url-safety";

type DetectedDailyRemoteForm = {
  supported: boolean;
  platform: string;
  canSubmit: boolean;
  reason: string;
  actionUrl?: string;
  method?: string;
  fields: DetectedFormField[];
};

type DailyRemotePayload = AutoApplyRequest & {
  resumeFile?: {
    name: string;
    base64: string;
    type?: string;
  };
};

export const dailyRemoteAdapter = {
  platform: "dailyremote",

  canHandle(jobUrl: string) {
    try {
      const parsed = new URL(jobUrl);
      return ["http:", "https:"].includes(parsed.protocol) && isHostnameAllowed(parsed.hostname, ["dailyremote.com"]);
    } catch {
      return false;
    }
  },

  async detectFields(jobUrl: string): Promise<DetectedDailyRemoteForm> {
    if (!this.canHandle(jobUrl)) {
      return { supported: false, platform: "dailyremote", canSubmit: false, reason: "Not a DailyRemote URL.", fields: [] };
    }

    const support = await detectAdapterSupport(jobUrl, "dailyremote");
    return {
      supported: support.supported,
      platform: "dailyremote",
      canSubmit: false,
      reason: support.supported ? support.reason : "DailyRemote did not expose a safe readable apply form for this job.",
      actionUrl: support.actionUrl,
      method: support.method,
      fields: support.fields || []
    };
  },

  async fillApplication(payload: DailyRemotePayload): Promise<AutoApplyResponse> {
    return fillDetectedApplication(payload, "dailyremote");
  },

  async submit(payload: DailyRemotePayload): Promise<AutoApplyResponse> {
    const result = await submitDetectedApplication(payload, "dailyremote");
    return {
      ...result,
      applicationMode: result.applicationMode === "supported_auto_apply" ? "browser_assisted_apply" : result.applicationMode,
      status: result.status === "submitted" ? "manual_submit_required" : result.status,
      message: result.status === "submitted"
        ? "DailyRemote submit was not confirmed. Open the job page and submit manually."
        : result.message
    };
  },

  manual(payload: DailyRemotePayload, reason: string): AutoApplyResponse {
    return {
      ok: false,
      platform: "dailyremote",
      applicationMode: "manual_submit_required",
      status: "manual_submit_required",
      reviewRequired: false,
      message: `DailyRemote does not support automatic submission for this job. Open the job page and submit manually. ${reason}`
    };
  }
};
