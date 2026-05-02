import { ApplicationMode } from "@/lib/types";
import {
  ApplyPlatform,
  defaultApplicationModeForPlatform,
  detectApplyPlatform
} from "@/lib/auto-apply/platform-detection";

export type { ApplyPlatform };
export { detectApplyPlatform };

export function detectAutoApplyMode(jobUrl: string, source = ""): ApplicationMode {
  return defaultApplicationModeForPlatform(detectApplyPlatform(jobUrl, source));
}
