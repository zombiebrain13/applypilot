"use client";

import { FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage } from "@/lib/api-client-errors";
import { getAuthHeaders } from "@/lib/auth-client";
import { safeCopyText } from "@/lib/safe-copy";
import { JobMatchProfile, JobMatchResponse } from "@/lib/types";

export function JobAnalyzer({ disabled, profile }: { disabled: boolean; profile: JobMatchProfile | null }) {
  const [description, setDescription] = useState("");
  const [jobPreferences, setJobPreferences] = useState("");
  const [jobUrl, setJobUrl] = useState("");
  const [match, setMatch] = useState<JobMatchResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [manualCopyText, setManualCopyText] = useState("");

  async function safeCopy(value: string) {
    const result = await safeCopyText(value);

    if (result.status === "manual") {
      setManualCopyText(result.text);
      setWarning("Copy blocked. Select and copy manually.");
      return;
    }

    setManualCopyText("");
    setWarning("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    if (isLoading) return;

    setError("");
    setWarning("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/job-match", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...await getAuthHeaders()
        },
        body: JSON.stringify({
          profile,
          jobPreferences,
          jobUrl,
          jobDescription: description
        })
      });

      const payload = (await response.json()) as JobMatchResponse | { error?: string };

      if (!response.ok) {
        throw new Error(getApiErrorMessage(response, payload, "Application generation failed."));
      }

      if ("matchScore" in payload) {
        setMatch(payload);
        const fallbackReason = response.headers.get("X-ApplyPilot-Fallback-Reason");
        const fallbackMode = response.headers.get("X-ApplyPilot-Fallback");
        setWarning(
          fallbackReason
            ? `OpenAI issue: ${fallbackReason}. Showing demo application guidance so you can keep going.`
            : fallbackMode
              ? "OpenAI is not configured. Showing demo application guidance so you can preview the flow."
              : ""
        );
      }
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : "Application generation failed.");
    } finally {
      setIsLoading(false);
    }
  }

  async function copyText(value: string) {
    await safeCopy(value);
  }

  function renderList(title: string, items: string[]) {
    return (
      <div>
        <p className="text-sm text-slate-600">{title}</p>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-700">
          {items.map((item) => (
            <li key={item} className="rounded-2xl border border-sky-300/15 bg-sky-500/8 p-3">
              {item}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <>
      <section className="card p-6">
        {disabled && (
          <div className="mb-6 rounded-3xl border border-sky-300/25 bg-sky-500/12 p-4 text-sm text-slate-700">
            Add a portfolio first. Match scoring depends on a saved candidate profile.
          </div>
        )}
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-700">Job preferences</label>
            <textarea
              value={jobPreferences}
              onChange={(event) => setJobPreferences(event.target.value)}
              placeholder="Target role, location, salary range, remote preference, industries, or deal-breakers..."
              className="min-h-28"
            />
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-700">Job URL</label>
            <input
              type="url"
              value={jobUrl}
              onChange={(event) => setJobUrl(event.target.value)}
              placeholder="https://company.com/careers/job-post"
            />
            <p className="mt-2 text-xs text-slate-600">
              Optional. If the page cannot be read, paste the job description below.
            </p>
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-700">Paste job description</label>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Paste the full job description or job post text here..."
              className="min-h-56"
            />
          </div>
          {error && (
            <div className="rounded-3xl border border-sky-300/25 bg-sky-500/10 p-4 text-sm text-slate-700">
              {error}
            </div>
          )}
          {warning && (
            <div className="rounded-3xl border border-sky-300/25 bg-sky-500/10 p-4 text-sm text-slate-700">
              {warning}
            </div>
          )}
          {manualCopyText && (
            <div className="rounded-3xl border border-sky-300/25 bg-sky-500/10 p-4">
              <p className="text-sm text-slate-700">Copy blocked by browser. Press Cmd+C / Ctrl+C to copy manually.</p>
              <textarea
                readOnly
                value={manualCopyText}
                onFocus={(event) => event.currentTarget.select()}
                className="mt-3 min-h-40 w-full rounded-2xl border border-sky-300/15 bg-slate-100 p-3 text-sm leading-6 text-slate-700"
              />
            </div>
          )}
          <Button type="submit" disabled={disabled || isLoading}>
            {isLoading ? "Generating application..." : "Generate application"}
          </Button>
        </form>
      </section>

      {match && (
        <section className="card p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-sm text-slate-600">Application assistant</p>
              <h2 className="mt-2 text-2xl font-semibold text-slate-700">
                Your application is 80% ready. Review and approve before submission.
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Fit level: <span className="font-semibold text-slate-700">{match.fitLevel}</span>. Match score: {match.matchScore}%.
              </p>
            </div>
            <div className="rounded-3xl border border-sky-300/20 bg-sky-500/10 px-6 py-4 text-center shadow-glow">
              <p className="text-4xl font-semibold text-slate-700">{match.matchScore}</p>
              <p className="text-sm text-slate-600">Match Score</p>
            </div>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            {renderList("Why You Fit", match.whyGoodFit)}
            {renderList("Gaps", match.gaps)}
          </div>

          <div className="mt-6 space-y-6">
            <div className="rounded-3xl border border-sky-300/15 bg-sky-500/8 p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-medium text-slate-700">Tailored Resume Bullets</p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {jobUrl && (
                    <a href={jobUrl} target="_blank" rel="noreferrer">
                      <Button type="button" variant="secondary">Open job page</Button>
                    </a>
                  )}
                  <Button type="button" variant="secondary" onClick={() => copyText(match.tailoredResumeBullets.join("\n"))}>
                    Copy bullets
                  </Button>
                </div>
              </div>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 text-slate-700">
                {match.tailoredResumeBullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-3xl border border-sky-300/15 bg-sky-500/8 p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-medium text-slate-700">Cover Letter</p>
                <Button type="button" variant="secondary" onClick={() => copyText(match.coverLetter)}>
                  Copy cover letter
                </Button>
              </div>
              <p className="mt-4 whitespace-pre-line text-sm leading-7 text-slate-700">{match.coverLetter}</p>
            </div>

            <div className="rounded-3xl border border-sky-300/15 bg-sky-500/8 p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-medium text-slate-700">Intro Message</p>
                <Button type="button" variant="secondary" onClick={() => copyText(match.introMessage)}>
                  Copy intro
                </Button>
              </div>
              <p className="mt-4 whitespace-pre-line text-sm leading-7 text-slate-700">{match.introMessage}</p>
            </div>

            <div className="rounded-3xl border border-sky-300/15 bg-sky-500/8 p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-medium text-slate-700">Common Application Answers</p>
                <Button type="button" variant="secondary" onClick={() => copyText(match.commonApplicationAnswers.join("\n\n"))}>
                  Copy answers
                </Button>
              </div>
              <div className="mt-4 space-y-3">
                {match.commonApplicationAnswers.map((answer) => (
                  <p key={answer} className="whitespace-pre-line rounded-2xl border border-sky-300/15 bg-sky-500/8 p-3 text-sm leading-7 text-slate-700">
                    {answer}
                  </p>
                ))}
              </div>
            </div>

            {renderList("Application ready checklist", match.applicationChecklist)}
          </div>
        </section>
      )}
    </>
  );
}
