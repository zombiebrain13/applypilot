# ApplyPilot

ApplyPilot is a premium dark-mode MVP for portfolio-driven job matching, application drafting, paid apply batches, and application tracking.

## Stack

- Next.js App Router
- Tailwind CSS
- Supabase
- OpenAI API
- Razorpay

## Features

- Portfolio URL analysis into a reusable professional profile
- Job description scoring with readiness bands
- Generated short pitch, cover letter, and application answer
- Apply batch flow gated by credits
- Payment plans for 20 or 50 applications
- Manual application tracker

## Local setup

1. Copy `.env.local.example` to `.env.local`.
2. Fill in your Supabase, OpenAI, and Razorpay keys. Supabase login only needs `NEXT_PUBLIC_SUPABASE_URL` plus either `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or the legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Credit wallet creation needs `SUPABASE_SECRET_KEY`.
3. Run the SQL in [supabase/schema.sql](/Users/steve/Documents/New project/supabase/schema.sql).
4. Install dependencies and start the app:

```bash
npm install
npm run dev
```

If Razorpay credentials are missing, billing stays disabled and shows "Payments are not configured yet." Credits are added only after backend Razorpay signature verification succeeds.

If `SUPABASE_SECRET_KEY` is missing, Supabase email login can still work, but credit wallet setup will show "Credit wallet setup requires Supabase secret key."

## Auto Submit Feature Flag

Real external form submission is locked behind a server-only feature flag:

```text
ENABLE_REAL_AUTO_SUBMIT=false
```

Production default must stay `false`. When disabled, ApplyPilot can detect forms, prepare/fill previews, generate application kits, open job pages, and track `filling_form` or `manual_submit_required`, but it will not submit external application forms or mark jobs as submitted.

Enable real auto-submit only after testing Greenhouse, Lever, Ashby, and Workable on controlled sandbox/staging forms:

```text
ENABLE_REAL_AUTO_SUBMIT=true
```

Even when enabled, ApplyPilot must still require user confirmation, detect a supported adapter, receive success confirmation, and never submit to LinkedIn, Indeed, CAPTCHA pages, login walls, paywalls, or bot-blocked pages.

## Dependency Safety

Before installing any new package, follow [CONTRIBUTING.md](/Users/steve/Documents/New project/CONTRIBUTING.md). ApplyPilot avoids typosquatting, slopsquatting, and unnecessary dependencies by requiring package-name verification, official source checks, npm page review, maintainer/repo review, publish/download checks, and a clear reason for every added package.

Run the local dependency guard with:

```bash
pnpm security:dependencies
```

## QA Before Deployment

Before deployment, run the full QA gate:

```bash
pnpm qa
```

The tracked checklist lives in [docs/QA_CHECKLIST.md](/Users/steve/Documents/New project/docs/QA_CHECKLIST.md). QA uses fake CV fixtures only and must not submit real job applications.

## Production Auth Redirect Checklist

For every deployment domain, configure Supabase Auth and Google OAuth redirect URLs. Google login and magic-link login both redirect back to:

```text
https://YOUR-PRODUCTION-DOMAIN.com/auth/callback
```

### Supabase URL Configuration

Go to Supabase Dashboard -> Authentication -> URL Configuration.

Set Site URL:

```text
https://YOUR-PRODUCTION-DOMAIN.com
```

Add Redirect URLs:

```text
http://localhost:3000/**
http://localhost:3001/**
http://localhost:3004/**
https://YOUR-VERCEL-DOMAIN.vercel.app/**
https://YOUR-CUSTOM-DOMAIN.com/**
```

Make sure this callback URL is covered by the Redirect URLs:

```text
https://YOUR-PRODUCTION-DOMAIN.com/auth/callback
```

### ApplyPilot Email Sender Branding

Magic-link emails are sent by Supabase Auth, but the sender name and sender address must be branded as ApplyPilot before launch.

Go to Supabase Dashboard -> Authentication -> Email / SMTP settings.

Configure a custom SMTP provider such as Resend, Postmark, SendGrid, AWS SES, Brevo, or ZeptoMail. Do not use the default Supabase sender for production.

Set:

```text
Sender name: ApplyPilot
From address: no-reply@YOUR-DOMAIN.com
Reply-to address: support@YOUR-DOMAIN.com
```

Recommended production setup:

```text
Auth sending domain: auth.YOUR-DOMAIN.com
From address: no-reply@auth.YOUR-DOMAIN.com
Sender name: ApplyPilot
```

Also configure DNS records with your email provider:

```text
SPF
DKIM
DMARC
```

Until custom SMTP is configured, users may see Supabase as the sender and delivery may be rate-limited. This is expected for local/testing only.

### Google OAuth Configuration

Go to Google Cloud Console -> APIs & Services -> Credentials -> OAuth Client.

Add Authorized JavaScript origins:

```text
http://localhost:3000
https://YOUR-VERCEL-DOMAIN.vercel.app
https://YOUR-CUSTOM-DOMAIN.com
```

Add Authorized redirect URIs:

```text
https://YOUR_SUPABASE_PROJECT_ID.supabase.co/auth/v1/callback
```

For Supabase Google Auth, Google redirects to Supabase first:

```text
https://PROJECT_ID.supabase.co/auth/v1/callback
```

Then Supabase redirects back to ApplyPilot:

```text
https://YOUR-PRODUCTION-DOMAIN.com/auth/callback
```

### Before Deploying Auth

- Add the Vercel domain to Supabase Redirect URLs.
- Add the custom domain to Supabase Redirect URLs, if using one.
- Add the Supabase callback URL to Google OAuth Authorized redirect URIs.
- Add the production origin to Google OAuth Authorized JavaScript origins.
- Set `NEXT_PUBLIC_APP_URL` in Vercel to the deployed app URL.
- Retest Google sign-in after deploy.
