import { AutoApplyRequest, AutoApplyResponse } from "@/lib/auto-apply-engine";
import { DetectedFormField } from "@/lib/auto-apply/form-detection";
import { ApplicationMode } from "@/lib/types";

export type AdapterSupport = {
  supported: boolean;
  platform: string;
  canSubmit: boolean;
  reason: string;
  applicationMode?: ApplicationMode;
  canFill?: boolean;
  actionUrl?: string;
  method?: string;
  fields?: DetectedFormField[];
  missingFields?: string[];
  blockedBy?: string[];
};

export type AutoApplyAdapter = {
  platform: string;
  canHandle(jobUrl: string): boolean;
  detectFields(jobUrl: string): Promise<AdapterSupport>;
  fillApplication(payload: AutoApplyRequest): Promise<AutoApplyResponse>;
  submit(payload: AutoApplyRequest): Promise<AutoApplyResponse>;
};

export function unsupportedAdapterResponse(platform: string, reason: string): AdapterSupport {
  return {
    supported: false,
    platform,
    canSubmit: false,
    reason
  };
}
