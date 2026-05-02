# ApplyPilot Contribution Rules

## Dependency Safety

Do not install random packages without checking them first. ApplyPilot should use existing dependencies unless a new package is clearly necessary.

Before adding any dependency, verify:

- Exact package name.
- Official documentation or official GitHub repository.
- npm package page.
- Weekly downloads.
- Maintainer reputation.
- Last publish date.
- Obvious open security issues.
- Whether the package is actually needed.

Prefer official packages:

- OpenAI: `openai`
- Supabase: `@supabase/supabase-js`
- Razorpay: `razorpay`
- Next.js: `next`, `react`, `react-dom`

Avoid packages with:

- Misspelled names.
- Very low downloads.
- No GitHub repository.
- Recently created suspicious versions.
- Names similar to popular packages.
- Unclear maintainers.

Never install a package just because an AI suggestion mentioned it. Verify the package name first.

## Install Rules

- Use the project package manager, `pnpm`.
- Do not manually add loose versions like `latest`, `*`, `>=`, or unverified ranges.
- Let the package manager update `pnpm-lock.yaml`.
- Do not commit package changes without the lockfile update.

Before commit after dependency changes, run:

```bash
pnpm install
pnpm security:dependencies
pnpm typecheck
pnpm build
pnpm audit
```

## Required Package Change Summary

Every dependency change must include:

- Package name.
- Version.
- Why it was added.
- Official source checked.
- npm page checked.
- Weekly downloads checked.
- Maintainer/repo checked.
- Whether `pnpm-lock.yaml` changed.

If the feature can be implemented safely with existing dependencies, do not add a package.
