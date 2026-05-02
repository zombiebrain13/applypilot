"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { getProcessedJobs, ProcessedJob } from "@/lib/live-job-storage";
import { formatDate } from "@/lib/utils";

function statusLabel(status: ProcessedJob["status"]) {
  const labels: Partial<Record<ProcessedJob["status"], string>> = {
    auto_apply_ready: "Ready to Apply",
    manual_review_required: "Manual Review",
    kit_copied: "Kit Copied",
    approved: "Approved",
    application_ready: "Application Ready",
    ready_to_apply: "Ready to Apply",
    applying: "Applying",
    filling_form: "Fill Supported",
    awaiting_user_review: "Awaiting Review",
    submitted: "Submitted",
    failed: "Failed",
    unsupported: "Unsupported",
    manual_submit_required: "Manual Submit Required"
  };

  return labels[status] || status.replaceAll("_", " ");
}

export function TrackerClient() {
  const [applications, setApplications] = useState<ProcessedJob[]>([]);
  const submittedCount = applications.filter((application) => application.status === "submitted").length;

  useEffect(() => {
    setApplications(getProcessedJobs());
  }, []);

  return (
    <>
      <section className="mb-6 grid gap-4 sm:grid-cols-2">
        <div className="card readable-card p-5">
          <p className="text-3xl font-semibold text-slate-100">{applications.length}</p>
          <p className="mt-1 text-sm text-slate-500">Applications created or tracked</p>
        </div>
        <div className="card readable-card p-5">
          <p className="text-3xl font-semibold text-slate-100">{submittedCount}</p>
          <p className="mt-1 text-sm text-slate-500">Submitted after real confirmation</p>
        </div>
      </section>
      <section className="card readable-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-sky-300/18 bg-gradient-to-r from-sky-500/12 to-sky-400/6 text-slate-600">
              <tr>
                <th className="px-4 py-4 font-medium">Company</th>
                <th className="px-4 py-4 font-medium">Role</th>
                <th className="px-4 py-4 font-medium">Link</th>
                <th className="px-4 py-4 font-medium">Score</th>
                <th className="px-4 py-4 font-medium">Status</th>
                <th className="px-4 py-4 font-medium">Applied At</th>
                <th className="px-4 py-4 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody>
              {applications.length ? (
                applications.map((application) => (
                  <tr key={application.id} className="border-b border-sky-300/10">
                    <td className="px-4 py-4">{application.company}</td>
                    <td className="px-4 py-4">{application.title}</td>
                    <td className="px-4 py-4">
                      <Link href={application.jobUrl} target="_blank" className="font-medium text-sky-300 hover:text-slate-700">
                        Open Job Page
                      </Link>
                    </td>
                    <td className="px-4 py-4">{application.matchScore}%</td>
                    <td className="px-4 py-4">{statusLabel(application.status)}</td>
                    <td className="px-4 py-4">{formatDate(application.appliedAt)}</td>
                    <td className="px-4 py-4 max-w-xs text-slate-600">{application.notes}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="px-4 py-8 text-slate-600" colSpan={7}>
                    No processed applications yet. Search real jobs, review generated kits, then approve selected jobs.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Link href="/dashboard/jobs">
          <Button>Search jobs</Button>
        </Link>
        <Link href="/dashboard/applications">
          <Button variant="secondary">Review application drafts</Button>
        </Link>
      </div>
    </>
  );
}
