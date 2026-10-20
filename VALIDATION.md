# Validation record — 20 October 2026

## Executed checks

| Check | Result |
| --- | --- |
| Strict TypeScript | Passed |
| ESLint | Passed with no warnings |
| Vitest | 37 passed, 1 live-Supabase integration test skipped |
| Playwright Chromium | 4 passed, 1 authenticated attendance workflow skipped |
| Next.js production build (webpack) | Passed |
| Production dependency audit (`npm audit --omit=dev`) | 0 reported vulnerabilities |
| Visual QA | English login, Arabic RTL, mobile registration and dark mode captured; no page or console errors in final capture |

The 37 tests include real embedded PostgreSQL execution of all five migrations, RLS isolation, unique registration IDs, privileged-role rejection, authorized lecture creation, frozen enrollment rosters, token/version expiration, confirmed-email enforcement, duplicate insert attempts, timestamp preservation, pause/close behavior, audited corrections, late attendance, expired-session finalization, revoked enrollment, domain restrictions, report isolation, atomic import rollback, and Arabic Excel round-trip.

PGlite uses a single database connection: concurrently submitted calls verify serialization/uniqueness there, but do not replace the separate real-Supabase concurrent HTTP integration test.

Browser checks exercised login validation, Arabic locale persistence and RTL, mobile overflow, and anonymous redirects from protected administrator/doctor routes. Authenticated dashboards, real camera access, email delivery, Realtime delivery, and full attendance were **not verified against Supabase** because credentials and test accounts were not supplied.

## Dependency audit

ExcelJS's transitive `uuid` dependency is overridden to compatible CommonJS version 11.1.1 or later within major 11. The Arabic workbook round-trip test passes with this override.

The full development audit still reports five high-severity findings in one lint dependency chain:

`eslint-config-next → @next/eslint-plugin-next → fast-glob → micromatch → braces`

The advisory is GHSA-vfj7-8cjw-p6xm (deeply nested glob patterns causing stack exhaustion). These packages are development lint tooling. The reported automatic fix downgrades Next's lint configuration across major versions; it was not applied. Do not treat the full dependency tree as vulnerability-free. Track upstream remediation.

## Environment-specific findings

The Windows sandbox blocked registry DNS access and Next.js build subprocess/output operations. Dependency installation and build/browser checks succeeded with approved process/network access.

Turbopack failed to launch its CSS processing subprocess in this environment. The project uses supported webpack mode for development and production builds, which passed.

An initial screenshot taken before hydration produced a Playwright caret-style hydration warning. The capture script preserves caret styles; the final capture completed with no browser errors. An attempted development-server `networkidle` wait timed out due to background connections and was removed from the visual capture helper.

## Before production use

- Configure a real Supabase project and apply all migrations.
- Set permitted email domains in both the application environment and database settings.
- Configure SMTP, confirmation redirects, and the expiration scheduler.
- Bootstrap an administrator, approve lecturer accounts, and load authorized enrollments.
- Run `npm run test:integration` against an isolated Supabase test project.
- Run the authenticated browser workflow with the documented `E2E_*` variables.
- Verify real device camera behavior, Realtime reconnects, and Arabic PDF printing.
- Configure hosting-level QR query-parameter redaction, backups, and retention policy.

No production deployment or remote database mutation was performed.
