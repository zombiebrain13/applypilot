import { AutoApplyRequest, AutoApplyResponse } from "@/lib/auto-apply-engine";
import { detectAdapterSupport, fillDetectedApplication, submitDetectedApplication } from "@/lib/auto-apply/adapters/common";
import { AutoApplyAdapter } from "@/lib/auto-apply/adapters/types";

export const leverAdapter: AutoApplyAdapter = {
  platform: "lever",

  canHandle(jobUrl: string) {
    return /lever\.co|jobs\.lever/i.test(jobUrl);
  },

  async detectFields(jobUrl: string) {
    return detectAdapterSupport(jobUrl, "lever");
  },

  async fillApplication(payload: AutoApplyRequest): Promise<AutoApplyResponse> {
    return fillDetectedApplication(payload, "lever");
  },

  async submit(payload: AutoApplyRequest): Promise<AutoApplyResponse> {
    return submitDetectedApplication(payload, "lever");
  }
};
