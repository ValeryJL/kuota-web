# Contributing to Kuota Web

Thank you for your interest in contributing to **Kuota**! This project is open-source under the **MIT** license.

## Quick Development Without Supabase (Demo Mode)

You do not need a Supabase project or `.env` variables to contribute:

1. Install dependencies and start the local development server:
   ```bash
   npm install
   npm run dev
   ```
2. On the login screen, click **"Entrar en modo preview (sin Supabase)"** (or **"Probar modo demo (datos de ejemplo)"** when Supabase is configured) to load sample cards, installments, salary data, and a shared space in memory. Note that end-user UI copy remains in Spanish.

### Optional Supabase Configuration

If you want to test against your own Supabase project, create a `.env.local` file (ignored by Git) with:

```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-key>
```

## Workflow

1. **Fork** the repository and create a branch from `dev`:
   ```bash
   git checkout -b feat/my-improvement dev
   ```
2. Verify your changes locally before pushing:
   ```bash
   npm run lint && npm run typecheck && npm test && npm run build
   ```
   You can also run Playwright end-to-end tests in Demo Mode with `npm run test:e2e`.
3. Write clear commit messages following Conventional Commits (`feat:`, `fix:`, `docs:`, `ci:`, `chore:`).
4. Open a **Pull Request** targeting `dev` (or `main` once validated) describing what the change solves and how it was tested. Pushes to `dev` and pull requests targeting `dev` or `main` run the full CI suite (lint, typecheck, unit tests, Playwright E2E, production audit, and build) without deploying to production; `main` requires an approving review before merge.

## Best Practices

- Never commit `.env*` files, tokens, or real credentials.
- Any new financial calculation logic must include unit tests in `src/lib/calculations.test.ts`.
- Preserve privacy and security controls (input validation, RLS compatibility, and no PII leaks).
