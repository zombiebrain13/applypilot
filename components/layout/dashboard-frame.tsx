"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CreditCard, FileText, LayoutDashboard, ListChecks, Radar, UserRound } from "lucide-react";
import { AuthGate } from "@/components/auth/auth-gate";
import { ClearLocalTestDataButton } from "@/components/auth/clear-local-test-data-button";
import { LogoutButton } from "@/components/auth/logout-button";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/dashboard/profile", label: "Profile", icon: UserRound },
  { href: "/dashboard/jobs", label: "Jobs", icon: Radar },
  { href: "/dashboard/applications", label: "Applications", icon: FileText },
  { href: "/dashboard/tracker", label: "Tracker", icon: ListChecks },
  { href: "/dashboard/payment", label: "Billing", icon: CreditCard }
];

const pageDescriptions: Record<string, string> = {
  "/dashboard": "Start with a CV or portfolio, confirm your application details, search live jobs, generate kits, and route 85%+ matches into Ready to Apply.",
  "/dashboard/profile": "Manage your account, credits, application details, and saved candidate profile.",
  "/dashboard/jobs": "Search live jobs, review match scores, and prepare selected applications.",
  "/dashboard/jobs/new": "Paste a job description or job URL, add preferences, and prepare a tailored application for approval.",
  "/dashboard/applications": "Review tailored application kits generated only from real job search results.",
  "/dashboard/apply-batch": "Approve real matched jobs. ApplyPilot never fakes submission and keeps restricted platforms manual.",
  "/dashboard/tracker": "Track only jobs that ApplyPilot actually processed from live search results.",
  "/dashboard/payment": "Buy application credits through Razorpay. Credits unlock only after backend payment verification succeeds.",
  "/dashboard/portfolio": "Enter a portfolio link or upload a text CV once, then let ApplyPilot build a reusable candidate profile for every job match."
};

function activeHrefFor(pathname: string) {
  if (pathname.startsWith("/dashboard/jobs")) return "/dashboard/jobs";
  if (pathname.startsWith("/dashboard/applications") || pathname.startsWith("/dashboard/apply-batch")) return "/dashboard/applications";
  if (pathname.startsWith("/dashboard/tracker")) return "/dashboard/tracker";
  if (pathname.startsWith("/dashboard/payment")) return "/dashboard/payment";
  if (pathname.startsWith("/dashboard/profile") || pathname.startsWith("/dashboard/portfolio")) return "/dashboard/profile";
  return "/dashboard";
}

function descriptionFor(pathname: string) {
  if (pathname.startsWith("/dashboard/matches")) {
    return "Review the AI score, readiness signal, and generated content before you move the job into an apply batch.";
  }

  return pageDescriptions[pathname] || pageDescriptions[activeHrefFor(pathname)] || pageDescriptions["/dashboard"];
}

export function DashboardFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/dashboard";
  const activeHref = activeHrefFor(pathname);
  const description = descriptionFor(pathname);

  return (
    <AuthGate>
      <div className="min-h-screen">
        <div className="ap-page">
          <div className="ap-layout">
            <aside className="card ap-sidebar">
              <Link href="/" className="ap-brand">
                <div className="ap-logo">AP</div>
                <div>
                  <p className="ap-brand-title">ApplyPilot</p>
                  <p className="ap-brand-sub">Auto apply</p>
                </div>
              </Link>
              <nav className="ap-nav">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeHref === item.href;

                  return (
                    <Link key={item.href} href={item.href} className={cn("ap-nav-item", isActive && "active")}>
                      <Icon className="ap-nav-icon" />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
              <LogoutButton />
              <ClearLocalTestDataButton />
              <div className="ap-sidebar-card">
                <p className="ap-sidebar-card-title">Pilot is scanning</p>
                <p className="ap-sidebar-card-text">Fresh roles are ranked from your confirmed profile and selected preferences.</p>
                <div className="ap-sidebar-card-meta">Live · Updated now</div>
              </div>
            </aside>
            <main className="ap-main">
              <section className="card card-lime ap-hero">
                <div className="ap-hero-row">
                  <div>
                    <p className="ap-eyebrow">ApplyPilot · Auto Apply</p>
                    <h1>Your <em>control</em><br />room.</h1>
                    <p className="ap-hero-sub">{description}</p>
                    <div className="ap-hero-foot">
                      <span className="ap-pill ap-pill-dark">Pilot online</span>
                      <span className="ap-pill ap-pill-live">Live roles</span>
                      <span className="ap-pill ap-pill-light">85%+ ready</span>
                    </div>
                  </div>
                  <div className="ap-hero-stat">
                    <div className="ap-hero-stat-num">85<span>%</span></div>
                    <p className="ap-hero-stat-label">Ready threshold</p>
                  </div>
                </div>
              </section>
              {children}
            </main>
          </div>
        </div>
      </div>
    </AuthGate>
  );
}
