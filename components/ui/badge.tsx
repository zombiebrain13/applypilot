import { Sparkles } from "lucide-react";
import { cn, getReadinessTone } from "@/lib/utils";
import { Readiness } from "@/lib/types";

export function Badge({ readiness }: { readiness: Readiness }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold",
        getReadinessTone(readiness)
      )}
    >
      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-current/15">
        <Sparkles className="h-3 w-3" />
      </span>
      {readiness}
    </span>
  );
}
