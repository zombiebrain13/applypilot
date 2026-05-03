"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { type ApplyPilotUser, useAuthUser } from "@/components/auth/auth-context";
import { Button } from "@/components/ui/button";
import { getAuthHeaders } from "@/lib/auth-client";
import { cleanApplicationDetailsFields } from "@/lib/extraction-cleanup";
import {
  getProcessedJobs,
  getStoredApplicationDetails,
  getStoredCandidateProfile,
  getStoredLiveJobs,
  setStoredApplicationDetails
} from "@/lib/live-job-storage";
import type { CreditSummary } from "@/lib/store";
import type { ApplicationDetails, PortfolioAnalysisResponse } from "@/lib/types";
import { formatDate } from "@/lib/utils";

const emptyDetails: ApplicationDetails = {
  fullName: "",
  email: "",
  phone: "",
  currentLocation: "",
  linkedinUrl: "",
  portfolioUrl: "",
  githubUrl: "",
  cvFileName: "",
  parsedCvText: "",
  noticePeriod: "",
  expectedSalary: "",
  workAuthorization: "",
  preferredLocations: "",
  remotePreference: "Remote allowed"
};

const emptyCredits: CreditSummary = {
  configured: false,
  userId: "",
  freeCreditsGranted: false,
  freeCreditsUsed: 0,
  paidCredits: 0,
  totalCredits: 0,
  paymentStatus: "not_configured"
};

type ProfileApiResponse = {
  account?: {
    email?: string;
    fullName?: string | null;
    phone?: string | null;
    currentLocation?: string | null;
    portfolioUrl?: string | null;
    linkedinUrl?: string | null;
    githubUrl?: string | null;
    preferredLocations?: string | null;
    remotePreference?: string | null;
    avatarUrl?: string | null;
    createdAt?: string | null;
    authMethod?: string | null;
  };
  credits?: CreditSummary;
  candidateProfile?: PortfolioAnalysisResponse | null;
  jobsCount?: number;
  applicationsCount?: number;
};

function tagList(items: string[]) {
  if (!items.length) return <p className="text-sm text-slate-600">Not extracted yet.</p>;

  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {items.map((item) => (
        <span key={item} className="pill">{item}</span>
      ))}
    </div>
  );
}

function detailValue(value: string | undefined | null) {
  return value?.trim() || "Missing";
}

function cleanText(value: string | undefined | null) {
  return value?.trim() || "";
}

function authApplicationSeed(authUser: ApplyPilotUser | null, account?: ProfileApiResponse["account"] | null): Partial<ApplicationDetails> {
  return {
    fullName: cleanText(account?.fullName) || cleanText(authUser?.fullName),
    email: cleanText(account?.email) || cleanText(authUser?.email),
    phone: cleanText(account?.phone) || cleanText(authUser?.phone),
    currentLocation: cleanText(account?.currentLocation) || cleanText(authUser?.currentLocation),
    portfolioUrl: cleanText(account?.portfolioUrl) || cleanText(authUser?.portfolioUrl),
    linkedinUrl: cleanText(account?.linkedinUrl) || cleanText(authUser?.linkedinUrl),
    githubUrl: cleanText(account?.githubUrl) || cleanText(authUser?.githubUrl),
    preferredLocations: cleanText(account?.preferredLocations) || cleanText(authUser?.preferredLocations),
    remotePreference: cleanText(account?.remotePreference) || cleanText(authUser?.remotePreference)
  };
}

function fillMissingApplicationDetails(base: ApplicationDetails, seed: Partial<ApplicationDetails>) {
  return cleanApplicationDetailsFields({
    ...base,
    fullName: cleanText(base.fullName) || cleanText(seed.fullName),
    email: cleanText(base.email) || cleanText(seed.email),
    phone: cleanText(base.phone) || cleanText(seed.phone),
    currentLocation: cleanText(base.currentLocation) || cleanText(seed.currentLocation),
    portfolioUrl: cleanText(base.portfolioUrl) || cleanText(seed.portfolioUrl),
    linkedinUrl: cleanText(base.linkedinUrl) || cleanText(seed.linkedinUrl),
    githubUrl: cleanText(base.githubUrl) || cleanText(seed.githubUrl),
    preferredLocations: cleanText(base.preferredLocations) || cleanText(seed.preferredLocations),
    remotePreference: cleanText(base.remotePreference) && base.remotePreference !== "Remote allowed"
      ? base.remotePreference
      : cleanText(seed.remotePreference) || base.remotePreference || "Remote allowed"
  });
}

function DetailRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <p className="text-sm text-slate-600">
      {label}: <span className="text-slate-700">{detailValue(value)}</span>
    </p>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label>
      <span>{label}</span>
      <input value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export function ProfileClient() {
  const authUser = useAuthUser();
  const [profile, setProfile] = useState<PortfolioAnalysisResponse | null>(null);
  const [details, setDetails] = useState<ApplicationDetails | null>(null);
  const [draftDetails, setDraftDetails] = useState<ApplicationDetails>(emptyDetails);
  const [isEditingDetails, setIsEditingDetails] = useState(false);
  const [detailsMessage, setDetailsMessage] = useState("");
  const [jobCount, setJobCount] = useState(0);
  const [trackedCount, setTrackedCount] = useState(0);
  const [credits, setCredits] = useState<CreditSummary>(emptyCredits);
  const [account, setAccount] = useState<ProfileApiResponse["account"] | null>(null);

  useEffect(() => {
    const localProfile = getStoredCandidateProfile();
    const storedDetails = getStoredApplicationDetails();
    const seededDetails = fillMissingApplicationDetails(
      { ...emptyDetails, ...(storedDetails || {}) },
      authApplicationSeed(authUser)
    );
    setProfile(localProfile);
    setDetails(seededDetails);
    if (!storedDetails && (seededDetails.fullName || seededDetails.email || seededDetails.phone || seededDetails.currentLocation || seededDetails.portfolioUrl || seededDetails.linkedinUrl)) {
      setStoredApplicationDetails(seededDetails);
    }
    setJobCount(getStoredLiveJobs().length);
    setTrackedCount(getProcessedJobs().length);

    async function loadProfileData() {
      try {
        const response = await fetch("/api/profile", {
          headers: await getAuthHeaders()
        });
        const payload = (await response.json()) as ProfileApiResponse;

        setAccount(payload.account || null);
        setDetails((current) => {
          const mergedDetails = fillMissingApplicationDetails(
            { ...emptyDetails, ...(current || {}) },
            authApplicationSeed(authUser, payload.account)
          );
          return mergedDetails;
        });
        if (payload.credits) setCredits(payload.credits);
        if (payload.candidateProfile) setProfile(payload.candidateProfile);
        setJobCount(typeof payload.jobsCount === "number" ? payload.jobsCount : getStoredLiveJobs().length);
        setTrackedCount(typeof payload.applicationsCount === "number" ? payload.applicationsCount : getProcessedJobs().length);
      } catch {
        setCredits(emptyCredits);
      }
    }

    void loadProfileData();
  }, [authUser]);

  function openDetailsEditor() {
    setDraftDetails({
      ...emptyDetails,
      ...(details || {}),
      email: details?.email || authUser?.email || "",
      remotePreference: details?.remotePreference || details?.workPreference || "Remote allowed"
    });
    setDetailsMessage("");
    setIsEditingDetails(true);
  }

  function updateDraftDetails(patch: Partial<ApplicationDetails>) {
    setDraftDetails((current) => ({ ...current, ...patch }));
  }

  function saveDetails() {
    const cleaned = cleanApplicationDetailsFields(draftDetails);
    setStoredApplicationDetails(cleaned);
    setDetails(cleaned);
    setIsEditingDetails(false);
    setDetailsMessage("Application details updated.");
  }

  async function addLocalTestCredit() {
    if (!credits.isDevTestAccount) return;

    try {
      const response = await fetch("/api/credits/dev-test-credit", {
        method: "POST",
        headers: await getAuthHeaders()
      });
      const payload = await response.json();

      if (payload.credits) setCredits(payload.credits);
      setDetailsMessage(response.ok ? payload.message || "1 local test credit added." : payload.error || "Could not add test credit.");
    } catch {
      setDetailsMessage("Could not add test credit.");
    }
  }

  const freeCreditLabel = credits.isDevTestAccount ? "Test credit" : "Free credit";
  const freeCreditStatus = credits.freeCreditsGranted && credits.freeCreditsUsed === 0 ? "Available" : credits.freeCreditsGranted ? "Used" : "Not granted";
  const creditHeading = `Applications remaining: ${credits.totalCredits}`;

  return (
    <div className="space-y-6">
      <section className="card readable-card p-6">
        <p className="pill">Account details</p>
        {credits.isDevTestAccount ? <p className="pill mt-3">Development test account</p> : null}
          <h2 className="mt-4 text-2xl font-semibold text-slate-700">Signed-in account</h2>
        {account?.avatarUrl || authUser?.avatarUrl ? (
          <img
            className="mt-5 h-16 w-16 rounded-[18px] border border-slate-200 object-cover"
            src={account?.avatarUrl || authUser?.avatarUrl || ""}
            alt="Account avatar"
          />
        ) : null}
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <DetailRow label="Full name" value={account?.fullName || authUser?.fullName} />
          <DetailRow label="Email" value={account?.email || authUser?.email} />
          <DetailRow label="Phone" value={account?.phone || authUser?.phone} />
          <DetailRow label="Account created" value={account?.createdAt ? formatDate(account.createdAt) : authUser?.createdAt ? formatDate(authUser.createdAt) : "Not available"} />
          <DetailRow label="Auth method" value={account?.authMethod || authUser?.authMethod || "Email"} />
        </div>
      </section>

      <section className="card readable-card p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="pill">Credit wallet</p>
            <h2 className="mt-4 text-2xl font-semibold text-slate-700">{creditHeading}</h2>
            <div className="mt-6 grid gap-4 md:grid-cols-3">
              <DetailRow label={freeCreditLabel} value={credits.isDevTestAccount ? `${credits.totalCredits} local test credit${credits.totalCredits === 1 ? "" : "s"}` : freeCreditStatus} />
              <DetailRow label="Paid credits" value={String(credits.paidCredits)} />
              <DetailRow label="Wallet status" value={credits.isDevTestAccount ? "Local test wallet" : credits.configured ? "Ready" : "Needs setup"} />
            </div>
          </div>
          {credits.isDevTestAccount ? (
            <Button type="button" onClick={() => void addLocalTestCredit()}>Add 1 test credit</Button>
          ) : (
            <Link href="/dashboard/payment">
              <Button>Upgrade credits</Button>
            </Link>
          )}
        </div>
      </section>

      <section className="card readable-card p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="pill">Application details</p>
            <h2 className="mt-4 text-2xl font-semibold text-slate-700">Used for search and apply actions</h2>
          </div>
          <Button type="button" onClick={openDetailsEditor}>Edit details</Button>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <DetailRow label="Full name" value={details?.fullName} />
          <DetailRow label="Email" value={details?.email || authUser?.email} />
          <DetailRow label="Phone" value={details?.phone} />
          <DetailRow label="Location" value={details?.currentLocation} />
          <DetailRow label="Portfolio URL" value={details?.portfolioUrl} />
          <DetailRow label="LinkedIn URL" value={details?.linkedinUrl} />
          <DetailRow label="GitHub URL" value={details?.githubUrl} />
          <DetailRow label="CV file name" value={details?.cvFileName} />
          <DetailRow label="Notice period" value={details?.noticePeriod} />
          <DetailRow label="Salary expectation" value={details?.expectedSalary} />
          <DetailRow label="Work authorization" value={details?.workAuthorization} />
          <DetailRow label="Preferred locations" value={details?.preferredLocations} />
          <DetailRow label="Remote preference" value={details?.remotePreference} />
        </div>
        {detailsMessage ? <p className="mt-4 text-sm text-slate-600">{detailsMessage}</p> : null}
      </section>

      <section className="card readable-card p-6">
        {profile ? (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="pill">Candidate profile</p>
                <h2 className="mt-4 text-2xl font-semibold text-slate-700">{profile.positioningLine}</h2>
                <p className="mt-3 whitespace-pre-line text-sm leading-7 text-slate-600">{profile.summary}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="pill">{jobCount} live jobs</span>
                <span className="pill">{trackedCount} tracked</span>
              </div>
            </div>

            <div className="mt-6 grid gap-5 md:grid-cols-2">
              <div>
                <p className="text-sm text-slate-600">Skills</p>
                {tagList(profile.skills)}
              </div>
              <div>
                <p className="text-sm text-slate-600">Tools</p>
                {tagList(profile.tools)}
              </div>
              <div>
                <p className="text-sm text-slate-600">Best fit roles</p>
                {tagList(profile.bestFitRoles)}
              </div>
              <div>
                <p className="text-sm text-slate-600">Strengths</p>
                {tagList(profile.strengths)}
              </div>
              <DetailRow label="Role category" value={profile.roleCategory} />
              <DetailRow label="Experience level" value={profile.experienceLevel} />
            </div>
          </>
        ) : (
          <>
            <p className="pill">Candidate profile</p>
            <h2 className="mt-4 text-2xl font-semibold text-slate-700">No CV analysis yet</h2>
            <p className="mt-2 text-sm leading-7 text-slate-600">
              Upload a CV or paste a portfolio URL on the dashboard. This section will stay empty for new users until they create their own profile.
            </p>
            <Link href="/dashboard" className="mt-6 inline-block">
              <Button>Open dashboard</Button>
            </Link>
          </>
        )}
      </section>

      {isEditingDetails ? (
        <div className="profile-edit-overlay" role="dialog" aria-modal="true" aria-label="Edit application details">
          <div className="profile-edit-modal readable-card">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="pill">Edit application details</p>
                <h3 className="mt-4 text-2xl font-semibold text-slate-700">Fix the details used for jobs and apply actions</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">These fields update only this signed-in user&apos;s saved application details.</p>
              </div>
              <button type="button" className="profile-edit-close" onClick={() => setIsEditingDetails(false)} aria-label="Close editor">×</button>
            </div>

            <div className="profile-edit-grid">
              <Field label="Full name" value={draftDetails.fullName} onChange={(value) => updateDraftDetails({ fullName: value })} />
              <Field label="Email" value={draftDetails.email} onChange={(value) => updateDraftDetails({ email: value })} />
              <Field label="Phone" value={draftDetails.phone} onChange={(value) => updateDraftDetails({ phone: value })} />
              <Field label="Location" value={draftDetails.currentLocation} onChange={(value) => updateDraftDetails({ currentLocation: value })} />
              <Field label="Portfolio URL" value={draftDetails.portfolioUrl} onChange={(value) => updateDraftDetails({ portfolioUrl: value })} />
              <Field label="LinkedIn URL" value={draftDetails.linkedinUrl} onChange={(value) => updateDraftDetails({ linkedinUrl: value })} />
              <Field label="GitHub URL" value={draftDetails.githubUrl} onChange={(value) => updateDraftDetails({ githubUrl: value })} />
              <Field label="CV file name" value={draftDetails.cvFileName} onChange={(value) => updateDraftDetails({ cvFileName: value })} />
              <label>
                <span>Notice period</span>
                <select value={draftDetails.noticePeriod} onChange={(event) => updateDraftDetails({ noticePeriod: event.target.value })}>
                  <option value="">Select notice period</option>
                  <option value="Immediate">Immediate</option>
                  <option value="15 days">15 days</option>
                  <option value="30 days">30 days</option>
                  <option value="60 days">60 days</option>
                  <option value="90 days">90 days</option>
                </select>
              </label>
              <Field label="Salary expectation" value={draftDetails.expectedSalary} onChange={(value) => updateDraftDetails({ expectedSalary: value })} placeholder="Negotiable" />
              <Field label="Work authorization" value={draftDetails.workAuthorization} onChange={(value) => updateDraftDetails({ workAuthorization: value })} />
              <Field label="Preferred locations" value={draftDetails.preferredLocations} onChange={(value) => updateDraftDetails({ preferredLocations: value })} />
              <label>
                <span>Remote preference</span>
                <select value={draftDetails.remotePreference} onChange={(event) => updateDraftDetails({ remotePreference: event.target.value })}>
                  <option value="Remote allowed">Remote allowed</option>
                  <option value="Remote only">Remote only</option>
                  <option value="Hybrid">Hybrid</option>
                  <option value="On-site">On-site</option>
                  <option value="Hybrid or on-site">Hybrid or on-site</option>
                  <option value="No preference">No preference</option>
                </select>
              </label>
            </div>

            <div className="profile-edit-actions">
              <Button type="button" onClick={saveDetails}>Save details</Button>
              <Button type="button" variant="secondary" onClick={() => setIsEditingDetails(false)}>Cancel</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
