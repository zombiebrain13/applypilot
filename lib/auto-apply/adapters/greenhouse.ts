import { AutoApplyRequest, AutoApplyResponse } from "@/lib/auto-apply-engine";
import { detectAdapterSupport, fillDetectedApplication, submitDetectedApplication } from "@/lib/auto-apply/adapters/common";
import { AutoApplyAdapter } from "@/lib/auto-apply/adapters/types";

export const greenhouseAdapter: AutoApplyAdapter = {
  platform: "greenhouse",

  canHandle(jobUrl: string) {
    return /greenhouse\.io|boards\.greenhouse|job-boards\.greenhouse/i.test(jobUrl);
  },

  async detectFields(jobUrl: string) {
    return detectAdapterSupport(jobUrl, "greenhouse");
  },

  async fillApplication(payload: AutoApplyRequest): Promise<AutoApplyResponse> {
    return fillDetectedApplication(payload, "greenhouse");
  },

  async submit(payload: AutoApplyRequest): Promise<AutoApplyResponse> {
    return submitDetectedApplication(payload, "greenhouse");
  }
};
