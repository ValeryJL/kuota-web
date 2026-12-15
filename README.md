# Kuota Web

![Kuota Banner](./docs/social-preview.jpg)

[![Live App](https://img.shields.io/badge/Live-kuota.valkery.com.ar-10B981?style=flat-square)](https://kuota.valkery.com.ar)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)
[![CI/CD](https://github.com/ValeryJL/kuota-web/actions/workflows/ci-cd-web.yml/badge.svg)](https://github.com/ValeryJL/kuota-web/actions/workflows/ci-cd-web.yml)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ValeryJL/kuota-web)

Web application for personal and household finance tracking, installment management, IPC/ICL-indexed fixed expenses, salary calculation (monthly, biweekly, or weekly), and shared spaces.

🌐 **Production App:** [https://kuota.valkery.com.ar](https://kuota.valkery.com.ar)

## Ecosystem Architecture

```mermaid
flowchart LR
  Web["kuota-web (React + Vite)"] -->|HTTPS / TLS| CF["Cloudflare Workers"]
  Web -->|Auth + PostgREST + RLS| SB["kuota-supabase (PostgreSQL + Edge Functions)"]
  Android["kuota-android (Kotlin + Compose)"] -->|Auth + PostgREST + RLS| SB
  Web -.->|IPC / ICL / Monotributo| AR["Argentina Public APIs"]
```

| Repository | Role | Link |
|---|---|---|
| **`kuota-web`** | React + TypeScript + Vite frontend (Cloudflare Workers) | [ValeryJL/kuota-web](https://github.com/ValeryJL/kuota-web) |
| **`kuota-supabase`** | PostgreSQL schema, RLS policies, Edge Functions, and migrations | [ValeryJL/kuota-supabase](https://github.com/ValeryJL/kuota-supabase) |
| **`kuota-android`** | Native Android app (Kotlin + Jetpack Compose) | [ValeryJL/kuota-android](https://github.com/ValeryJL/kuota-android) |

## Key Features

- **Payment-wave dashboard:** Projected real disposable balance factoring in pay dates, cards, due dates, and previous-month carryover.
- **Cards and closing rules:** Fixed-day or ordinal closing rules (e.g., penultimate Thursday) with automatic due-date calculation.
- **Installments and indexed fixed expenses:** Monthly tracking with optional IPC/ICL adjustment (`api.argentinadatos.com`), per-month card overrides, and payment status.
- **Salary and hours module:** Daily hours, holidays, fixed or percentage bonuses, Monotributo/IIBB deductions, side jobs, and monthly-in-arrears (`payPeriod = monthly`), biweekly, or weekly payroll calculation.
- **Shared spaces:** Email invitations with `editor` / `viewer` roles and shared income visibility.
- **Privacy and security (IRAM-ISO/IEC 27001, 27002, 27701, and Argentina Law 25.326):** TOTP MFA (`aal2`), strict CSP, JSON data export (portability), and full account deletion (right to erasure).

## Screenshots

| Dashboard (Payment Waves) | Salary & Hours Settlement | Payments, Installments & Fixed Expenses |
|---|---|---|
| ![Dashboard](./docs/screenshots/dashboard.png) | ![Salary](./docs/screenshots/salary.png) | ![Payments](./docs/screenshots/payments.png) |

## Local Development

You can run the app in **Demo Mode** without any environment variables, or optionally create a `.env.local` file with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to connect to your own Supabase instance:

```bash
npm install
npm run dev
```

On the sign-in screen, click **"Entrar en modo preview (sin Supabase)"** (or **"Probar modo demo (datos de ejemplo)"** when Supabase is configured) to load sample data in memory. End-user UI copy remains in Spanish.

### Available Scripts

```bash
npm run lint       # ESLint
npm run typecheck  # TypeScript (tsc --noEmit)
npm test           # Unit tests with Vitest
npx playwright install chromium  # E2E browser binary (one-time setup)
npm run test:e2e   # Critical flows in Demo Mode with Playwright
npm run build      # Production build (dist/)
```

## Deployment

Every `push` to `main` runs linting, typechecking, unit tests, Playwright E2E tests, production dependency audit, and automatically deploys to Cloudflare Workers (`https://kuota.valkery.com.ar`) via [ci-cd-web.yml](.github/workflows/ci-cd-web.yml). Pushes to `dev` and pull requests targeting `main` or `dev` run the full quality and security suite without deploying to production.

## Contributing and Security

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a Pull Request.
- Report vulnerabilities privately following [SECURITY.md](./SECURITY.md).
- Distributed under the [MIT](./LICENSE) license.
