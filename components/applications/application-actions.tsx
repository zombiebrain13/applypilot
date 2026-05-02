"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { safeCopyText } from "@/lib/safe-copy";

type ApplicationActionsProps = {
  applicationKit: string;
  autoSubmitMode: "supported_auto_fill" | "manual_submit_required";
  jobUrl: string;
};

export function ApplicationActions({ applicationKit, autoSubmitMode, jobUrl }: ApplicationActionsProps) {
  const [copied, setCopied] = useState(false);
  const [manualCopyText, setManualCopyText] = useState("");
  const [message, setMessage] = useState("");
  const isSupported = autoSubmitMode === "supported_auto_fill";

  return (
    <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      {isSupported ? (
        <Link href="/dashboard/apply-batch">
          <Button type="button">Auto Apply</Button>
        </Link>
      ) : (
        <Link href={jobUrl} target="_blank">
          <Button type="button">Apply Assist</Button>
        </Link>
      )}
      <Link href="/dashboard/applications">
        <Button type="button" variant="secondary">Review Before Apply</Button>
      </Link>
      <Link href={jobUrl} target="_blank">
        <Button type="button" variant="secondary">Open Job Page</Button>
      </Link>
      <Button
        type="button"
        variant="secondary"
        onClick={async () => {
          const result = await safeCopyText(applicationKit);

          if (result.status === "manual") {
            setManualCopyText(result.text);
            setMessage("Copy blocked. Select and copy manually.");
            return;
          }

          setManualCopyText("");
          setMessage("Application kit copied.");
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        }}
      >
        {copied ? "Copied" : "Copy Application Kit"}
      </Button>
      {message ? <p className="basis-full text-sm text-slate-600">{message}</p> : null}
      {manualCopyText ? (
        <div className="basis-full rounded-3xl border border-sky-300/25 bg-sky-500/10 p-4">
          <p className="text-sm text-slate-700">Copy blocked by browser. Press Cmd+C / Ctrl+C to copy manually.</p>
          <textarea
            readOnly
            value={manualCopyText}
            onFocus={(event) => event.currentTarget.select()}
            className="mt-3 min-h-40 w-full rounded-2xl border border-sky-300/15 bg-slate-100 p-3 text-sm leading-6 text-slate-700"
          />
        </div>
      ) : null}
    </div>
  );
}
