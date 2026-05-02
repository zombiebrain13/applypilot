import { AutoApplyRequest, AutoApplyResponse } from "@/lib/auto-apply-engine";
import { detectAdapterSupport, fillDetectedApplication, submitDetectedApplication } from "@/lib/auto-apply/adapters/common";
import { AutoApplyAdapter } from "@/lib/auto-apply/adapters/types";

export const workableAdapter: AutoApplyAdapter = {
  platform: "workable",

  canHandle(jobUrl: string) {
    return /workable\.com|apply\.workable/i.test(jobUrl);
  },

  async detectFields(jobUrl: string) {
    return detectAdapterSupport(jobUrl, "workable");
  },

  async fillApplication(payload: AutoApplyRequest): Promise<AutoApplyResponse> {
    return fillDetectedApplication(payload, "workable");
  },

  async submit(payload: AutoApplyRequest): Promise<AutoApplyResponse> {
    return submitDetectedApplication(payload, "workable");
  }
};
