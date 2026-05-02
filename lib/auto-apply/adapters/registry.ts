import { ashbyAdapter } from "@/lib/auto-apply/adapters/ashby";
import { dailyRemoteAdapter } from "@/lib/auto-apply/adapters/dailyremote";
import { genericAdapter } from "@/lib/auto-apply/adapters/generic";
import { greenhouseAdapter } from "@/lib/auto-apply/adapters/greenhouse";
import { leverAdapter } from "@/lib/auto-apply/adapters/lever";
import { AutoApplyAdapter } from "@/lib/auto-apply/adapters/types";
import { workableAdapter } from "@/lib/auto-apply/adapters/workable";

export const autoApplyAdapters: AutoApplyAdapter[] = [
  greenhouseAdapter,
  leverAdapter,
  ashbyAdapter,
  workableAdapter,
  dailyRemoteAdapter,
  genericAdapter
];

export function getAutoApplyAdapter(jobUrl: string) {
  return autoApplyAdapters.find((adapter) => adapter.canHandle(jobUrl)) || null;
}
