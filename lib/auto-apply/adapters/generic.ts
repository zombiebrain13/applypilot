import { AutoApplyRequest, AutoApplyResponse } from "@/lib/auto-apply-engine";
import { detectAdapterSupport, fillDetectedApplication, submitDetectedApplication } from "@/lib/auto-apply/adapters/common";
import { AutoApplyAdapter } from "@/lib/auto-apply/adapters/types";

export const genericAdapter: AutoApplyAdapter = {
  platform: "generic_company_form",

  canHandle(jobUrl: string) {
    return /^https?:\/\//i.test(jobUrl);
  },

  async detectFields(jobUrl: string) {
    const support = await detectAdapterSupport(jobUrl, "generic_company_form");
    return {
      ...support,
      canSubmit: false,
      applicationMode: support.canFill ? "browser_assisted_apply" as const : "manual_submit_required" as const,
      reason: support.canFill
        ? "Generic form fields detected. ApplyPilot can guide the form, but final submission remains manual until this source has a tested adapter."
        : support.reason
    };
  },

  async fillApplication(payload) {
    return fillDetectedApplication(payload, "generic_company_form");
  },

  async submit(payload) {
    const result = await submitDetectedApplication(payload, "generic_company_form");
    return {
      ...result,
      applicationMode: result.applicationMode === "supported_auto_apply" ? "browser_assisted_apply" : result.applicationMode,
      status: result.status === "submitted" ? "manual_submit_required" : result.status,
      message: result.status === "submitted"
        ? "Generic company form submit was not confirmed. Open the job page and submit manually."
        : result.message
    };
  }
};
