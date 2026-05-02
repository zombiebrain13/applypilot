"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  getProcessedJobs,
  getStoredLiveJobs,
  getStoredPreparedJobIds,
  ProcessedJob,
  setProcessedJobs,
  setStoredLiveJobs
} from "@/lib/live-job-storage";
import { LiveJobResult } from "@/lib/types";

function isApprovalCandidate(job: LiveJobResult) {
  return job.matchScore >= 85 || job.status === "auto_apply_ready";
}

function isRestricted(job: LiveJobResult) {
  const source = `${job.source} ${job.jobUrl}`.toLowerCase();
  return source.includes("linkedin")
    || source.includes("indeed")
    || job.status === "manual_submit_required"
    || job.applicationMode !== "supported_auto_apply";
}

function statusLabel(job: LiveJobResult) {
  if (job.applicationMode === "supported_auto_apply") return "Auto Apply Supported";
  if (job.applicationMode === "browser_assisted_apply") return "Fill Supported";
  if (job.applicationMode === "manual_submit_required" || job.status === "manual_submit_required") return "Manual Submit Required";
  if (job.applicationMode === "unsupported") return "Unsupported";
  if (job.matchScore >= 85) return "Ready to Apply";
  return "Manual Review";
}

export function ApplyBatchClient() {
  const [jobs, setJobs] = useState<LiveJobResult[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const preparedIds = new Set(getStoredPreparedJobIds());
    const queuedJobs = getStoredLiveJobs().filter((job) => preparedIds.has(job.id) && isApprovalCandidate(job));
    setJobs(queuedJobs);
    setSelectedIds(queuedJobs.filter((job) => job.matchScore >= 85).map((job) => job.id));
  }, []);

  function approveSelected() {
    const selected = jobs.filter((job) => selectedIds.includes(job.id));

    if (!selected.length) {
      setMessage("Select at least one real matched job before approving.");
      return;
    }

    const processed: ProcessedJob[] = selected.map((job) => {
      const restricted = isRestricted(job);

      return {
        ...job,
        status: restricted ? "manual_submit_required" : "application_ready",
        appliedAt: new Date().toISOString(),
        notes: restricted
          ? "Restricted platform. Open the job URL and submit manually with the copy-ready application kit."
          : "Application kit approved for supported automatic submission."
      };
    });

    const existing = getProcessedJobs().filter((job) => !selectedIds.includes(job.id));
    setProcessedJobs([...processed, ...existing]);

    const updatedLiveJobs = getStoredLiveJobs().map((job) => {
      const processedJob = processed.find((item) => item.id === job.id);
      return processedJob ? { ...job, status: processedJob.status } : job;
    });
    setStoredLiveJobs(updatedLiveJobs);
    setJobs(updatedLiveJobs.filter(isApprovalCandidate));
    setSelectedIds([]);
    setMessage("Approved jobs were moved to the tracker. Unsupported jobs require manual submission; no fake submission was performed.");
  }

  return (
    <section className="card p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="pill">Approval queue</p>
          <h2 className="mt-4 text-2xl font-semibold text-slate-700">Real matched jobs only</h2>
          <p className="mt-2 text-sm leading-7 text-slate-600">
            Jobs appear here only after live search and scoring. ApplyPilot auto-submits where supported; restricted platforms use Apply Assist.
          </p>
        </div>
        <Link href="/dashboard/jobs">
          <Button type="button" variant="secondary">Search jobs</Button>
        </Link>
      </div>

      <div className="mt-6 space-y-4">
        {jobs.length ? (
          jobs.map((job) => (
            <label key={job.id} className="flex cursor-pointer items-start gap-4 rounded-3xl border border-sky-300/18 bg-gradient-to-br from-sky-500/10 to-sky-400/5 p-4">
              <input
                type="checkbox"
                checked={selectedIds.includes(job.id)}
                onChange={(event) => {
                  setSelectedIds((current) =>
                    event.target.checked ? [...current, job.id] : current.filter((id) => id !== job.id)
                  );
                }}
                className="mt-1 h-5 w-5 rounded border-sky-300/30 bg-transparent text-slate-7000"
              />
              <div className="flex-1">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-lg font-semibold">{job.title}</p>
                    <p className="text-sm text-slate-600">{job.company} · {job.source}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span className="pill">{job.matchScore}% match</span>
                    <span className="pill">{statusLabel(job)}</span>
                  </div>
                </div>
                <p className="mt-3 text-sm leading-6 text-slate-600">{job.fitReason}</p>
              </div>
            </label>
          ))
        ) : (
          <div className="rounded-3xl border border-dashed border-sky-300/20 bg-sky-500/5 p-6 text-sm leading-7 text-slate-600">
            No real matched jobs in the Ready to Apply queue. Search live jobs first; jobs under 85% stay in manual review.
          </div>
        )}
      </div>

      <div className="mt-6 rounded-3xl border border-sky-300/20 bg-sky-500/10 p-4 text-sm leading-7 text-slate-600">
        ApplyPilot auto-submits where supported. For restricted platforms, it prepares your application and guides manual submission.
      </div>
      {message ? <p className="mt-4 text-sm text-slate-600">{message}</p> : null}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Button type="button" onClick={approveSelected} disabled={!jobs.length}>
          Approve selected
        </Button>
        <Link href="/dashboard/applications">
          <Button type="button" variant="secondary">Review Before Apply</Button>
        </Link>
      </div>
    </section>
  );
}
