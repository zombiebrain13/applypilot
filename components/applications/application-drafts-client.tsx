"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ApplicationActions } from "@/components/applications/application-actions";
import { Button } from "@/components/ui/button";
import { getStoredApplicationDetails, getStoredLiveJobs, getStoredPreparedJobIds } from "@/lib/live-job-storage";
import { ApplicationKit, LiveJobResult } from "@/lib/types";

function cleanGeneratedText(value: string, candidateName: string) {
  return value
    .replace(/\[(?:Your Name|Candidate)\]/gi, candidateName)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cleanKit(kit: ApplicationKit, candidateName: string): ApplicationKit {
  return {
    resumeBullets: kit.resumeBullets.map((bullet) => cleanGeneratedText(bullet, candidateName)),
    coverLetter: cleanGeneratedText(kit.coverLetter, candidateName),
    recruiterMessage: cleanGeneratedText(kit.recruiterMessage, candidateName),
    applicationAnswers: kit.applicationAnswers.map((answer) => cleanGeneratedText(answer, candidateName)),
    checklist: kit.checklist.map((item) => cleanGeneratedText(item, candidateName))
  };
}

function kitText(job: LiveJobResult, candidateName: string) {
  const kit = cleanKit(job.applicationKit, candidateName);

  return [
    `${job.company} - ${job.title}`,
    job.jobUrl,
    "",
    "Tailored Resume Bullets:",
    ...kit.resumeBullets.map((bullet) => `- ${bullet}`),
    "",
    "Cover Letter:",
    kit.coverLetter,
    "",
    "Recruiter Message:",
    kit.recruiterMessage,
    "",
    "Application Answers:",
    ...kit.applicationAnswers.map((answer) => `- ${answer}`)
  ].join("\n");
}

function statusLabel(job: LiveJobResult) {
  if (job.applicationMode === "supported_auto_apply") return "Auto Apply Supported";
  if (job.applicationMode === "browser_assisted_apply") return "Fill Supported";
  if (job.applicationMode === "manual_submit_required" || job.status === "manual_submit_required") return "Manual Submit Required";
  if (job.applicationMode === "unsupported") return "Unsupported";
  if (job.matchScore >= 85) return "Ready to Apply";
  return "Manual Review";
}

export function ApplicationDraftsClient() {
  const [jobs, setJobs] = useState<LiveJobResult[]>([]);
  const [candidateName, setCandidateName] = useState("");

  useEffect(() => {
    const preparedIds = new Set(getStoredPreparedJobIds());
    setJobs(getStoredLiveJobs().filter((job) => preparedIds.has(job.id)));
    setCandidateName(getStoredApplicationDetails()?.fullName || "");
  }, []);

  if (!jobs.length) {
    return (
      <section className="card readable-card p-6">
        <p className="pill">No real drafts yet</p>
        <h2 className="mt-4 text-2xl font-semibold text-slate-700">Search live jobs first</h2>
        <p className="mt-2 text-sm leading-7 text-slate-600">
          Application drafts are created only from real job search results. ApplyPilot will not show fake jobs or fake application kits.
        </p>
        <Link href="/dashboard/jobs" className="mt-6 inline-block">
          <Button>Search jobs</Button>
        </Link>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {jobs.map((job) => (
        <section key={job.id} className="card readable-card application-draft-card p-6">
          {(() => {
            const kit = cleanKit(job.applicationKit, candidateName);

            return (
              <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-sm text-slate-600">{job.company}</p>
              <h3 className="mt-2 text-2xl font-semibold text-slate-700">{job.title}</h3>
              <p className="mt-2 text-sm text-slate-600">
                {job.applicationMode === "supported_auto_apply"
                  ? "Auto Apply supported. Review before submit."
                  : "Application kit ready. Submit on the job page."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="pill">{job.matchScore}% match</span>
              <span className="pill">{statusLabel(job)}</span>
            </div>
          </div>

          <div className="mt-6 grid gap-5 lg:grid-cols-2">
            <div>
              <p className="text-sm text-slate-600">Tailored resume bullets</p>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-7 text-slate-700">
                {kit.resumeBullets.map((bullet) => <li key={bullet}>{bullet}</li>)}
              </ul>
            </div>
            <div>
              <p className="text-sm text-slate-600">Application answers</p>
              <div className="mt-3 space-y-2">
                {kit.applicationAnswers.map((answer) => (
                  <p key={answer} className="application-copy-card rounded-2xl p-3 text-sm leading-7">
                    {answer}
                  </p>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-5 lg:grid-cols-2">
            <div className="application-copy-card rounded-3xl p-4">
              <p className="text-sm font-medium">Cover letter</p>
              <p className="mt-3 whitespace-pre-line text-sm leading-7">{kit.coverLetter}</p>
            </div>
            <div className="application-copy-card rounded-3xl p-4">
              <p className="text-sm font-medium">Recruiter message</p>
              <p className="mt-3 whitespace-pre-line text-sm leading-7">{kit.recruiterMessage}</p>
            </div>
          </div>

          <ApplicationActions
            autoSubmitMode={job.applicationMode === "supported_auto_apply" ? "supported_auto_fill" : "manual_submit_required"}
            jobUrl={job.jobUrl}
            applicationKit={kitText(job, candidateName)}
          />
              </>
            );
          })()}
        </section>
      ))}
    </div>
  );
}
