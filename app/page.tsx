import Link from "next/link";
import { RootAuthRedirect } from "@/components/auth/root-auth-redirect";

const features = [
  {
    className: "ap-landing-feature-lime",
    number: "01 / READ",
    icon: "◎",
    title: "Portfolio or CV intelligence",
    description: "Turn a portfolio link or CV into a reusable candidate profile with skills, tools, role targets, and positioning.",
    meta: "Built once, reused everywhere"
  },
  {
    className: "ap-landing-feature-pink",
    number: "02 / MATCH",
    icon: "⊕",
    title: "Ranked job matching",
    description: "Add preferences, find matching jobs, and rank opportunities by realistic match score — not vanity percentages.",
    meta: "85%+ goes to Ready to Apply"
  },
  {
    className: "ap-landing-feature-sky",
    number: "03 / APPLY",
    icon: "↗",
    title: "Approved auto apply",
    description: "Generate tailored applications and submit only on supported sources after explicit user approval. Nothing slips through.",
    meta: "You stay in the cockpit"
  }
];

export default function LandingPage() {
  return (
    <main className="ap-landing-page">
      <RootAuthRedirect />
      <div className="ap-landing-wrap">
        <header className="ap-landing-topbar">
          <div className="ap-landing-brand">
            <div className="ap-landing-logo">AP</div>
            <div>
              <p className="ap-landing-brand-title">ApplyPilot</p>
              <p className="ap-landing-brand-sub">Auto Apply</p>
            </div>
          </div>
          <nav className="ap-landing-nav">
            <a href="#flow">Flow</a>
            <a href="#features">Features</a>
            <a href="#safety">Safety</a>
            <a href="#pricing">Pricing</a>
          </nav>
          <Link href="/login" className="ap-landing-topbar-cta">
            Sign in
            <span>→</span>
          </Link>
        </header>

        <section className="ap-landing-hero">
          <div>
            <span className="ap-landing-eyebrow">Auto apply with approval</span>
            <h1>
              ApplyPilot prepares and submits jobs <em>with your approval.</em>
            </h1>
            <p className="ap-landing-hero-sub">
              Analyze your CV or portfolio, find matching jobs, prepare tailored applications, and auto-apply only where technically and legally allowed.
            </p>
            <div className="ap-landing-hero-actions">
              <Link href="/login" className="ap-landing-btn-primary">
                Sign in / Start
                <span>→</span>
              </Link>
              <a href="#pricing" className="ap-landing-btn-secondary">
                View pricing
              </a>
            </div>
          </div>

          <div className="ap-landing-hero-stats">
            <div className="ap-landing-hero-stat">
              <div className="ap-landing-hero-stat-num"><span>85%</span>+</div>
              <div className="ap-landing-hero-stat-label">Ready to Apply</div>
            </div>
            <div className="ap-landing-hero-stat">
              <div className="ap-landing-hero-stat-num">&lt;85%</div>
              <div className="ap-landing-hero-stat-label">Manual Review</div>
            </div>
            <div className="ap-landing-hero-stat">
              <div className="ap-landing-hero-stat-num">0 fake</div>
              <div className="ap-landing-hero-stat-label">No silent submits</div>
            </div>
          </div>
        </section>

        <section className="ap-landing-section-intro" id="flow">
          <span className="ap-landing-section-tag">— Flow</span>
          <h2>One pipeline from profile to <em>approved application.</em></h2>
          <p>
            Users approve every application batch. Supported sources can be auto-filled or submitted; LinkedIn, Indeed, and blocked platforms stay manual.
          </p>
        </section>

        <section className="ap-landing-features" id="features">
          {features.map((feature) => (
            <article key={feature.number} className={`ap-landing-feature ${feature.className}`}>
              <span className="ap-landing-feature-num">{feature.number}</span>
              <div className="ap-landing-feature-icon">{feature.icon}</div>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
              <div className="ap-landing-feature-meta">
                <span>{feature.meta}</span>
                <span>→</span>
              </div>
            </article>
          ))}
        </section>

        <section className="ap-landing-safety-row" id="safety">
          <div className="ap-landing-safety">
            <span className="ap-landing-section-tag">— Safe by design</span>
            <h3>No LinkedIn or Indeed bots. <em>No silent submissions.</em></h3>
            <p>
              ApplyPilot supports safe semi-automation only. It does not bypass platform restrictions, captchas, or job board rules.
            </p>
            <div className="ap-landing-checks">
              <div className="ap-landing-check"><div>✓</div><p>Does not scrape LinkedIn, Indeed, or private job platform data.</p></div>
              <div className="ap-landing-check"><div>✓</div><p>Submits automatically only on supported and allowed sources after clear user approval.</p></div>
              <div className="ap-landing-check"><div>✓</div><p>Does not bypass captchas or job platform terms.</p></div>
            </div>
          </div>

          <div className="ap-landing-pricing" id="pricing">
            <span className="ap-landing-section-tag">— Pricing</span>
            <h3>Unlock apply batches</h3>
            <p>Pay-as-you-go credits. No subscription, no auto-renew. Top up when you need more.</p>
            <div className="ap-landing-plans">
              <Link href="/dashboard/payment?plan=starter" className="ap-landing-plan ap-landing-plan-link" aria-label="Open billing for Starter plan">
                <div className="ap-landing-plan-head"><span>Starter</span><span>20 applications</span></div>
                <div className="ap-landing-plan-price">₹199 <span>/ batch</span></div>
              </Link>
              <Link href="/dashboard/payment?plan=pro" className="ap-landing-plan ap-landing-plan-recommended ap-landing-plan-link" aria-label="Open billing for Pro plan">
                <div className="ap-landing-plan-head"><span>Pro</span><span className="ap-landing-plan-badge">Most picked</span></div>
                <div className="ap-landing-plan-price">₹399 <span>/ 50 apps</span></div>
              </Link>
            </div>
            <Link href="/dashboard/payment" className="ap-landing-pricing-cta">
              Open billing
              <span>→</span>
            </Link>
          </div>
        </section>

        <section className="ap-landing-final-cta">
          <h3>Ready to <em>fly with</em> Pilot?</h3>
          <div>
            <Link href="/login" className="ap-landing-btn-dark">Start free <span>→</span></Link>
            <a href="#flow" className="ap-landing-btn-outline">See how it works</a>
          </div>
        </section>

        <footer className="ap-landing-footer">
          <span>© 2026 ApplyPilot</span>
          <div>
            <span>Terms coming soon</span>
            <span>Privacy coming soon</span>
            <span>Contact coming soon</span>
          </div>
          <span className="ap-landing-build">v1.2 · build 248</span>
        </footer>
      </div>
    </main>
  );
}
