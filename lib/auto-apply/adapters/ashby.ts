import { AutoApplyRequest, AutoApplyResponse } from "@/lib/auto-apply-engine";
import { detectAdapterSupport, fillDetectedApplication, submitDetectedApplication } from "@/lib/auto-apply/adapters/common";
import { AutoApplyAdapter } from "@/lib/auto-apply/adapters/types";

export const ashbyAdapter: AutoApplyAdapter = {
  platform: "ashby",

  canHandle(jobUrl: string) {
    return /ashbyhq\.com|jobs\.ashbyhq/i.test(jobUrl);
  },

  async detectFields(jobUrl: string) {
    return detectAdapterSupport(jobUrl, "ashby");
  },

  async fillApplication(payload: AutoApplyRequest): Promise<AutoApplyResponse> {
    return fillDetectedApplication(payload, "ashby");
  },

  async submit(payload: AutoApplyRequest): Promise<AutoApplyResponse> {
    return submitDetectedApplication(payload, "ashby");
  }
};
