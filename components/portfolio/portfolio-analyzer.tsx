"use client";

import { FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage } from "@/lib/api-client-errors";
import { getAuthHeaders } from "@/lib/auth-client";
import { safeCopyText } from "@/lib/safe-copy";
import { JobMatchResponse, PortfolioAnalysisResponse } from "@/lib/types";

export function PortfolioAnalyzer({
  initialUrl,
  initialAnalysis
}: {
  initialUrl: string;
  initialAnalysis: PortfolioAnalysisResponse | null;
}) {
  const [portfolioUrl, setPortfolioUrl] = useState(initialUrl);
  const [analysis, setAnalysis] = useState<PortfolioAnalysisResponse | null>(initialAnalysis);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [jobPreferences, setJobPreferences] = useState("");
  const [jobUrl, setJobUrl] = useState("");
  const [jobMatch, setJobMatch] = useState<JobMatchResponse | null>(null);
  const [isGeneratingApplication, setIsGeneratingApplication] = useState(false);
  const [jobError, setJobError] = useState("");
  const [jobWarning, setJobWarning] = useState("");
  const [manualCopyText, setManualCopyText] = useState("");
  const [cvFileName, setCvFileName] = useState("");

  async function safeCopy(value: string) {
    const result = await safeCopyText(value);

    if (result.status === "manual") {
      setManualCopyText(result.text);
      setJobWarning("Copy blocked. Select and copy manually.");
      return;
    }

    setManualCopyText("");
    setJobWarning("");
    setWarning("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLoading) return;
    setError("");
    setWarning("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/analyze-portfolio", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...await getAuthHeaders()
        },
        body: JSON.stringify({ portfolioUrl })
      });

      const payload = (await response.json()) as PortfolioAnalysisResponse | { error?: string };

      if (!response.ok) {
        throw new Error(getApiErrorMessage(response, payload, "Portfolio analysis failed."));
      }

      if ("summary" in payload) {
        setAnalysis(payload);
        const fallbackReason = response.headers.get("X-ApplyPilot-Fallback-Reason");
        setWarning(fallbackReason ? `OpenAI issue: ${fallbackReason}. Showing demo analysis so you can keep going.` : "");
      }
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : "Portfolio analysis failed.");
    } finally {
      setIsLoading(false);
    }
  }

  async function copyProfile() {
    if (!analysis) return;

    await safeCopy(
      [
        analysis.positioningLine,
        analysis.summary,
        `Skills: ${analysis.skills.join(", ")}`,
        `Tools: ${analysis.tools.join(", ")}`,
        `Best fit roles: ${analysis.bestFitRoles.join(", ")}`,
        `Strengths: ${analysis.strengths.join(", ")}`,
        `Edge: ${analysis.edge}`,
        `Role category: ${analysis.roleCategory}`,
        `Experience level: ${analysis.experienceLevel}`
      ].join("\n")
    );
  }

  function arrayBufferToBase64(buffer: ArrayBuffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = "";

    for (let index = 0; index < bytes.length; index += chunkSize) {
      binary += String.fromCharCode(...bytes.slice(index, index + chunkSize));
    }

    return btoa(binary);
  }

  async function handleCvUpload(file: File | null) {
    if (!file) return;
    if (isLoading) return;

    setError("");
    setWarning("");
    setIsLoading(true);
    setCvFileName(file.name);

    try {
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      const cvText = isPdf ? "" : await file.text();
      const cvBase64 = isPdf ? arrayBufferToBase64(await file.arrayBuffer()) : "";
      const response = await fetch("/api/analyze-cv", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...await getAuthHeaders()
        },
        body: JSON.stringify({ cvText, cvBase64, cvName: file.name, isPdf })
      });

      const payload = (await response.json()) as PortfolioAnalysisResponse | { error?: string };

      if (!response.ok) {
        throw new Error(getApiErrorMessage(response, payload, "CV analysis failed."));
      }

      if ("summary" in payload) {
        setAnalysis(payload);
        const fallbackReason = response.headers.get("X-ApplyPilot-Fallback-Reason");
        const fallbackMode = response.headers.get("X-ApplyPilot-Fallback");
        setWarning(
          fallbackReason
            ? `OpenAI issue: ${fallbackReason}. Showing demo analysis so you can keep going.`
            : fallbackMode
              ? "OpenAI is not configured. Showing demo CV analysis so you can preview the flow."
              : ""
        );
      }
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "CV analysis failed.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleJobSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!analysis) return;
    if (isGeneratingApplication) return;

    setJobError("");
    setJobWarning("");
    setIsGeneratingApplication(true);

    try {
      const response = await fetch("/api/job-match", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...await getAuthHeaders()
        },
        body: JSON.stringify({
          profile: {
            positioningLine: analysis.positioningLine,
            summary: analysis.summary,
            skills: analysis.skills,
            tools: analysis.tools,
            bestFitRoles: analysis.bestFitRoles,
            strengths: analysis.strengths,
            roleCategory: analysis.roleCategory,
            experienceLevel: analysis.experienceLevel
          },
          jobPreferences,
          jobUrl,
          jobDescription
        })
      });

      const payload = (await response.json()) as JobMatchResponse | { error?: string };

      if (!response.ok) {
        throw new Error(getApiErrorMessage(response, payload, "Application generation failed."));
      }

      if ("matchScore" in payload) {
        setJobMatch(payload);
        const fallbackReason = response.headers.get("X-ApplyPilot-Fallback-Reason");
        const fallbackMode = response.headers.get("X-ApplyPilot-Fallback");
        setJobWarning(
          fallbackReason
            ? `OpenAI issue: ${fallbackReason}. Showing demo application guidance so you can keep going.`
            : fallbackMode
              ? "OpenAI is not configured. Showing demo application guidance so you can preview the flow."
              : ""
        );
      }
    } catch (submissionError) {
      setJobError(submissionError instanceof Error ? submissionError.message : "Application generation failed.");
    } finally {
      setIsGeneratingApplication(false);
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
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
	            <label className="mb-2 block text-sm font-medium text-slate-700">Portfolio link</label>
            <input
              type="url"
              name="portfolioUrl"
              required
              value={portfolioUrl}
              onChange={(event) => setPortfolioUrl(event.target.value)}
              placeholder="https://yourportfolio.com"
            />
	          </div>
	          <div className="rounded-3xl border border-sky-300/15 bg-sky-500/8 p-4">
	            <label className="mb-2 block text-sm font-medium text-slate-700">Or upload CV</label>
	            <input
	              type="file"
	              accept=".pdf,.txt,.md,.csv"
	              onChange={(event) => handleCvUpload(event.target.files?.[0] || null)}
	            />
	            <p className="mt-2 text-xs text-slate-600">
	              MVP preview supports PDF and text-based CV files. {cvFileName ? `Loaded: ${cvFileName}` : "Upload a text-based PDF for best results."}
	            </p>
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
          <Button type="submit" disabled={isLoading}>
            {isLoading ? "Analyzing portfolio..." : "Analyze portfolio"}
          </Button>
        </form>
      </section>

      {analysis && (
        <>
          <section className="card p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="text-2xl font-semibold text-slate-700">Generated profile</h2>
                <p className="mt-3 text-lg font-semibold leading-7 text-slate-700">{analysis.positioningLine}</p>
              </div>
              <div className="flex gap-3">
                <Button type="button" variant="secondary" onClick={copyProfile}>
                  Copy Profile
                </Button>
                <Button type="button" variant="secondary" onClick={() => document.querySelector<HTMLFormElement>("form")?.requestSubmit()}>
                  Re-analyze
                </Button>
              </div>
            </div>
            {manualCopyText && (
              <div className="mt-4 rounded-3xl border border-sky-300/25 bg-sky-500/10 p-4">
                <p className="text-sm text-slate-700">Copy blocked by browser. Press Cmd+C / Ctrl+C to copy manually.</p>
                <textarea
                  readOnly
                  value={manualCopyText}
                  onFocus={(event) => event.currentTarget.select()}
                  className="mt-3 min-h-40 w-full rounded-2xl border border-sky-300/15 bg-slate-100 p-3 text-sm leading-6 text-slate-700"
                />
              </div>
            )}
            <p className="mt-3 whitespace-pre-line text-sm leading-7 text-slate-600">{analysis.summary}</p>
            {analysis.edge && (
              <div className="mt-5 rounded-2xl border border-sky-300/20 bg-sky-500/10 p-4">
                <p className="text-sm text-slate-600">Edge</p>
                <p className="mt-2 text-sm leading-6 text-slate-700">{analysis.edge}</p>
              </div>
            )}
            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              <div>
                <p className="text-sm text-slate-600">Skills</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {analysis.skills.map((skill) => (
                    <span key={skill} className="pill">
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-sm text-slate-600">Tools</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {analysis.tools.map((tool) => (
                    <span key={tool} className="pill">
                      {tool}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-sm text-slate-600">Role category</p>
                <p className="mt-2 text-sm text-slate-700">{analysis.roleCategory}</p>
              </div>
              <div>
                <p className="text-sm text-slate-600">Experience level</p>
                <p className="mt-2 text-sm text-slate-700">{analysis.experienceLevel}</p>
              </div>
              <div>
                <p className="text-sm text-slate-600">Best Fit Roles</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {analysis.bestFitRoles.map((role) => (
                    <span key={role} className="pill">
                      {role}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-sm text-slate-600">Strengths</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {analysis.strengths.map((strength) => (
                    <span key={strength} className="pill">
                      {strength}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="card p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-sm text-slate-600">Next step</p>
                <h2 className="mt-2 text-2xl font-semibold text-slate-700">Apply to a job</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Add preferences, paste a job post or job URL, and ApplyPilot will prepare the application while you stay in control.
                </p>
              </div>
              <Button type="button" variant="secondary" onClick={() => document.getElementById("job-description")?.focus()}>
                Apply to a job
              </Button>
            </div>

            <form onSubmit={handleJobSubmit} className="mt-6 space-y-5">
	              <div>
	                <label htmlFor="job-preferences" className="mb-2 block text-sm font-medium text-slate-700">
	                  Job preferences
	                </label>
	                <textarea
	                  id="job-preferences"
	                  value={jobPreferences}
	                  onChange={(event) => setJobPreferences(event.target.value)}
	                  placeholder="Target roles, remote preference, location, salary range, industries, or deal-breakers..."
	                  className="min-h-28"
	                />
	              </div>
	              <div>
	                <label htmlFor="job-url" className="mb-2 block text-sm font-medium text-slate-700">
	                  Job URL
	                </label>
	                <input
	                  id="job-url"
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
	                <label htmlFor="job-description" className="mb-2 block text-sm font-medium text-slate-700">
	                  Paste job description
	                </label>
	                <textarea
	                  id="job-description"
	                  value={jobDescription}
                  onChange={(event) => setJobDescription(event.target.value)}
                  placeholder="Paste the full job description or job post text here..."
                  className="min-h-48"
                />
              </div>
              {jobError && (
                <div className="rounded-3xl border border-sky-300/25 bg-sky-500/10 p-4 text-sm text-slate-700">
                  {jobError}
                </div>
              )}
              {jobWarning && (
                <div className="rounded-3xl border border-sky-300/25 bg-sky-500/10 p-4 text-sm text-slate-700">
                  {jobWarning}
                </div>
              )}
              <Button type="submit" disabled={isGeneratingApplication}>
                {isGeneratingApplication ? "Generating application..." : "Generate application"}
              </Button>
            </form>
          </section>

          {jobMatch && (
            <section className="card p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
	                  <p className="text-sm text-slate-600">Application assistant</p>
	                  <h2 className="mt-2 text-2xl font-semibold text-slate-700">
	                    Your application is 80% ready. Review and approve before submission.
	                  </h2>
	                  <p className="mt-2 text-sm leading-6 text-slate-600">
	                    Fit level: <span className="font-semibold text-slate-700">{jobMatch.fitLevel}</span>. Match score: {jobMatch.matchScore}%.
	                  </p>
                </div>
                <div className="rounded-3xl border border-sky-300/20 bg-sky-500/10 px-6 py-4 text-center shadow-glow">
                  <p className="text-4xl font-semibold text-slate-700">{jobMatch.matchScore}</p>
                  <p className="text-sm text-slate-600">Match Score</p>
                </div>
              </div>

              <div className="mt-6 grid gap-6 lg:grid-cols-2">
                {renderList("Why You Fit", jobMatch.whyGoodFit)}
                {renderList("Gaps", jobMatch.gaps)}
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
	                      <Button type="button" variant="secondary" onClick={() => copyText(jobMatch.tailoredResumeBullets.join("\n"))}>
	                        Copy bullets
	                      </Button>
	                    </div>
                  </div>
                  <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 text-slate-700">
                    {jobMatch.tailoredResumeBullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-3xl border border-sky-300/15 bg-sky-500/8 p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm font-medium text-slate-700">Cover Letter</p>
                    <Button type="button" variant="secondary" onClick={() => copyText(jobMatch.coverLetter)}>
                      Copy cover letter
                    </Button>
                  </div>
                  <p className="mt-4 whitespace-pre-line text-sm leading-7 text-slate-700">{jobMatch.coverLetter}</p>
                </div>

                <div className="rounded-3xl border border-sky-300/15 bg-sky-500/8 p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm font-medium text-slate-700">Intro Message</p>
                    <Button type="button" variant="secondary" onClick={() => copyText(jobMatch.introMessage)}>
                      Copy intro
                    </Button>
                  </div>
                  <p className="mt-4 whitespace-pre-line text-sm leading-7 text-slate-700">{jobMatch.introMessage}</p>
                </div>

	                <div className="rounded-3xl border border-sky-300/15 bg-sky-500/8 p-5">
	                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
	                    <p className="text-sm font-medium text-slate-700">Common Application Answers</p>
	                    <Button type="button" variant="secondary" onClick={() => copyText(jobMatch.commonApplicationAnswers.join("\n\n"))}>
	                      Copy answers
	                    </Button>
	                  </div>
	                  <div className="mt-4 space-y-3">
	                    {jobMatch.commonApplicationAnswers.map((answer) => (
	                      <p key={answer} className="whitespace-pre-line rounded-2xl border border-sky-300/15 bg-sky-500/8 p-3 text-sm leading-7 text-slate-700">
	                        {answer}
	                      </p>
	                    ))}
	                  </div>
	                </div>

	                {renderList("Application ready checklist", jobMatch.applicationChecklist)}
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}
