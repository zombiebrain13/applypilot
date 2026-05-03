# ApplyPilot QA Checklist

This checklist uses fake CVs from `tests/fixtures/cvs/`. Do not use real personal data. Do not submit real job applications.

## Automated Static Coverage

Run:

```bash
pnpm typecheck
pnpm qa:static
pnpm build
```

`pnpm qa:static` checks:
- Fake CV fixture completeness.
- Dirty extraction artifact patterns.
- Dev auth bypass production guard.
- Hardcoded localhost API URL scan.
- Client secret exposure scan.
- Dependency safety rules.
- Mass assignment guard scan.
- Race-safety migration/script checks.

## Playwright E2E Status

Playwright is not installed. Install only official `@playwright/test` after approval.

Official source to verify before installing: `https://playwright.dev`.

Suggested install command after approval:

```bash
pnpm add -D @playwright/test
```

## Manual Browser Smoke Test

Use a local dev server and a fake account or development test login only. Do not use real personal data and do not submit real job applications.

## Auth

- Open `/dashboard` signed out.
- Confirm redirect to `/login?next=/dashboard`.
- Sign up/sign in with a fake email or use dev test login only in development.
- Confirm logout returns to `/login`.
- Confirm existing session behavior is clear.
- Confirm dev bypass works only in development if `ENABLE_DEV_AUTH_BYPASS=true`.
- Confirm dev bypass does not run in production.

## Credits

- Confirm a real signed-in user gets exactly 1 free credit once.
- Confirm dev test user does not get a real Supabase free credit.
- Confirm CV/profile analysis does not consume credit.
- Confirm job search does not consume credit.
- Generate one application kit and confirm credit does not decrease.
- Start Apply Assist / Fill Application / Auto Apply or Copy Full Kit and confirm credit decreases by 1.
- At 0 credits, confirm apply/copy actions are blocked with: `You’ve used your free application. Buy credits to apply with prepared kits.`
- Log out/in and confirm no extra free credit is granted.
- Double-click Apply Assist / Fill Application and confirm only one credit is consumed.

## CV Extraction

- Paste/upload each fixture from `tests/fixtures/cvs/`.
- Confirm name, email, phone, location, portfolio, and LinkedIn/GitHub populate correctly.
- Confirm no dirty values appear, including `Lemail@example.comT`, `https://Bstudioassist.netlify.app`, or truncated `.co` emails.
- Confirm Application Details form is prefilled.
- Confirm missing fields show Missing/Confirm, not broken UI.
- Edit an extracted field, save, refresh, and confirm the saved edit remains.

## Profile Page

- Confirm Profile loads the current signed-in user only.
- Confirm Account Details show auth email.
- Confirm Credit Wallet shows correct remaining credits.
- Confirm Application Details are visible/editable.
- Confirm Candidate Profile is visible after CV analysis.
- Confirm no old local/demo resume/jobs appear after login.

## Job Search

- Search jobs using saved profile details.
- Confirm default location uses CV/application location first.
- Confirm a Bangalore CV searches Bangalore/India first, not US/global.
- Confirm worldwide jobs appear only when user selects Worldwide remote or Broaden worldwide.
- Confirm US-only jobs are filtered out unless worldwide remote is selected.
- Confirm job cards show title, company, location, source, jobUrl, match score, work mode, and location match.
- Confirm no dummy jobs appear.
- Confirm job links are real external URLs.

## Application Kits

- Confirm 85%+ jobs appear in Ready to Apply.
- Confirm lower matches appear in Manual Review.
- Confirm full application kit content is visible, not hidden behind copy buttons.
- Confirm visible sections include Tailored Resume Bullets, Cover Letter, Recruiter Message, and Application Answers.
- Confirm copy buttons work.
- Confirm clipboard failure shows manual copy fallback.
- Confirm kit copy does not crash.
- Confirm kit uses candidate details and job details.
- Confirm generated copy does not include `[Your Name]`.
- Confirm generated copy avoids generic language like `passionate` unless unavoidable.
- Confirm credit is consumed only when Copy Full Kit / Apply Assist / Fill Application / Auto Apply succeeds.

## Auto Apply Modes

Do not actually submit real applications in tests.

- Confirm production `ENABLE_REAL_AUTO_SUBMIT=false` keeps real external submits disabled.
- Confirm disabled real submit still allows detection, fill preview, kit generation, job opening, and honest tracker statuses.
- Enable real auto-submit only after testing Greenhouse, Lever, Ashby, and Workable on controlled forms.
- Test platform detection for Greenhouse, Lever, Ashby, Workable, DailyRemote, LinkedIn, Indeed, and generic company URLs.
- Confirm supported adapters that are implemented and tested show Auto Apply Supported.
- Confirm fill-only sources show Fill Supported / Fill Application.
- Confirm unsupported/manual sources show Manual Submit Required / Open Job.
- Confirm DailyRemote does not pretend to submit unless a real DailyRemote adapter exists.
- Confirm LinkedIn/Indeed stay manual/guided unless official supported integration exists.
- Confirm no job is marked submitted unless a real adapter success is confirmed.
- Confirm if a job is not saved yet, Auto Apply automatically saves/upserts the application first.
- Confirm there is no `A saved job is required` dead-end.

## Tracker

- Confirm applying/fill/manual action creates tracker entry.
- Confirm Tracker only shows current user’s applications.
- Confirm old local data is not shown.
- Confirm statuses update correctly: `ready_to_apply`, `filling_form`, `awaiting_user_review`, `manual_submit_required`, `submitted`, `failed`, and `unsupported`.

## Security

- Confirm RLS is enabled.
- Confirm User A cannot see User B profile, wallet, transactions, or applications.
- Confirm API routes check ownership with `user_id`.
- Confirm there is no IDOR by querying resource IDs alone.
- Confirm anonymous users cannot access dashboard data.
- Confirm client cannot update `user_id`, credits, role, payment status, or submitted status.
- Confirm duplicate free-credit grant gives only 1 credit.
- Confirm duplicate apply/fill actions consume only 1 credit.
- Confirm duplicate payment verification does not add credits twice.
- Confirm rate limiting works on expensive endpoints.
- Confirm HTTP 429 shows a friendly message.
- Confirm no secret keys appear in React/client code.
- Confirm no hardcoded localhost API calls exist in frontend code.

## Payment

- If Razorpay keys are missing, confirm billing shows payment not configured.
- Confirm no demo credits unlock in production.
- If test keys are present, confirm checkout verifies signature before adding credits.
- Confirm order creation alone does not mark credits paid.

## Deployment

Run:

```bash
pnpm qa
git ls-files | grep ".env"
```

Confirm:
- `.env.local` is not tracked.
- No secrets are in frontend code.
- No localhost API URL is hardcoded in frontend code.
- Production build passes.
