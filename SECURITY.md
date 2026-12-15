# Security Policy (`SECURITY.md`)

The **Kuota** ecosystem (`kuota-web`, `kuota-supabase`, `kuota-android`) implements controls aligned with **IRAM-ISO/IEC 27001:2022**, **IRAM-ISO/IEC 27002:2022**, **IRAM-ISO/IEC 27701:2019**, and **Argentina Law 25.326** on Personal Data Protection.

## Responsible Vulnerability Disclosure

If you discover a security vulnerability (for example: RLS bypass, PII leakage, XSS, authentication flaws, or integrity issues):

1. Do **not** open a public Issue with exploitable details.
2. Report it privately through **GitHub Security Advisories** (*Security → Advisories → Report a vulnerability*) or by contacting the repository maintainer.
3. Include reproduction steps, estimated impact, and the affected file(s) or line(s).

## Implemented Controls

- Multi-tenant isolation via PostgreSQL Row Level Security (RLS) and foreign-key validation in `WITH CHECK` policies.
- Multi-factor authentication (TOTP `aal2`) and email confirmation.
- Strict Content Security Policy (CSP), HSTS, and security headers on Cloudflare Workers.
- Cryptographic **SHA-256** checksum and signing certificate verification for Android OTA updates.
- Data portability (JSON export) and right to erasure (complete account, Storage, and PII deletion).
