# AttendX — Smart Attendance System

A Next.js App Router application for university attendance, built with strict TypeScript, Supabase Auth/Postgres/Realtime, Tailwind, shadcn-style primitives, next-intl, React Hook Form, Zod, TanStack Table, Recharts, QRCode, html5-qrcode, and ExcelJS.

**Status:** functional application source with local database tests. A real Supabase project, email delivery configuration, bootstrap administrator, and deployment secrets are required before university use. No fake attendance or fallback statistics are served.

## Run locally

### Local Doctor / Student demonstration without Supabase

An explicitly labeled local demo is available at `/demo`. It uses PGlite on disk,
the same SQL schema/authorization/attendance functions, separate signed session
cookies, and salted scrypt password hashes. It supports Doctor and Student login,
course viewing, creating/starting/pausing/closing lectures, dynamic QR check-in,
duplicate prevention, history, and dashboard charts calculated from stored records.

This is a separate development-only environment, **not Supabase authentication**.
Email delivery and Supabase Realtime are not simulated; the view polls local state.
It requires `ENABLE_LOCAL_DEMO=true` and `NODE_ENV=development`, and its API accepts
only loopback hosts with same-origin mutations. Production builds refuse demo access.
The `.demo/` directory is ignored by Git and excluded from deployment file tracing.

`scripts/init-local-demo.mjs` reads a JSON array of two accounts (`role`, `email`,
`password`) from stdin once. It generates session secrets, saves only password hashes,
and enables the local environment. It refuses to overwrite an existing configuration.
Use separate browser profiles/private windows for the two accounts; they share a
cookie if used in the same browser profile. Use `/login` for the real Supabase application
and `/demo` for these local accounts. Never reuse these public test passwords for real users.

1. Install Node.js 22 or later.
2. Run `npm ci`.
3. Copy `.env.example` to `.env.local` and fill in your Supabase URL and publishable key, server-only service-role key, and `APP_URL`.
4. Generate independent random secrets for `QR_SIGNING_SECRET` and `CRON_SECRET`, for example with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
5. Apply the migrations below.
6. Run `npm run dev` and open http://127.0.0.1:3000. Set `APP_URL=http://127.0.0.1:3000` if using that hostname; origins must match exactly.

Without environment configuration `/` explains setup. `/login` and `/register` can still be inspected; authentication cannot succeed without a database.

## Supabase setup

Use a new project. With the Supabase CLI, run `supabase link --project-ref YOUR_PROJECT_REF` followed by `supabase db push`. Alternatively apply **every** SQL file in `supabase/migrations`, in filename order, through the Supabase SQL editor. Each migration is idempotent; run a migration before deploying code that depends on it.

Recent migrations of note:

- `202610240019_attendance_security_events.sql` — logs rejected check-ins (90-day retention) for administrator review.
- `202610240020_lecture_schedules.sql` — weekly recurring lecture schedules, rooms, descriptions, editing one or following lectures.
- `202610240021_metric_contract.sql` — dashboard and report metrics in the university timezone with the configured threshold (see `docs/metrics.md`).
- `202610240022_notifications.sql` — in-app notifications, preferences, email queue, lecture reminders. Reminders run every 5 minutes through **pg_cron** when the extension is enabled (Database → Extensions → `pg_cron`, then re-run the migration); otherwise the daily `/api/cron` call sends them.
- `202610240023_attendance_insights.sql` — the `attendance_insights` function and the AI summary cache.
- `202610240024_check_in_concurrency.sql` — parallel check-ins for full lecture halls.
- `202610240025_assistant_role.sql`, `202610240026_assistants_sections.sql` — teaching assistants and sections.

For local Supabase, install Docker and the Supabase CLI, then run `supabase start` and `supabase db reset`. Local configuration requires email confirmation; inspect confirmation mail in the local mail interface.

Configure Auth site URL and redirect allowlist with your exact origin and `/auth/callback`. Enable email confirmations, configure a production SMTP provider, and configure Supabase Auth rate limits and CAPTCHA if needed. Set permitted university email domains in `UNIVERSITY_EMAIL_DOMAINS` (comma separated). Production registration fails closed if this value is empty.

The Auth database trigger also enforces the institution's allowed email domains, including direct Supabase Auth signups. Before registering the first account, set `system_settings.allowed_email_domains` through the SQL editor:

```sql
update public.system_settings
set allowed_email_domains = array['your-university.edu']
where id = true;
```

Keep this list and `UNIVERSITY_EMAIL_DOMAINS` consistent. An empty database list blocks signup. Administrators can update the database list in Settings. Attendance additionally requires confirmed email and administrator-approved UUID-based enrollment.

### Authentication emails (Gmail SMTP)

Verification, password-reset and email-change emails are sent by Supabase Auth. To send them from
Gmail, enable **Custom SMTP** in the Supabase Dashboard with a Google **App Password**, set the
email rate limit to about 20/hour, and install the branded templates in `supabase/templates/`.
Credentials stay in the Supabase Dashboard only; nothing SMTP-related goes in `.env` or Vercel.
Full steps, recommended limits and a test checklist: [docs/email-smtp.md](docs/email-smtp.md).

The templates link to `/auth/confirm` (token-hash verification), so links work on any device;
`/auth/callback` still handles links sent with Supabase's default templates.

### Super Admin Role & Bootstrap

The platform enforces a four-tier role hierarchy:
1. **Super Admin (`super_admin`)**: Complete platform governance, system configuration, account activation/deactivation, live QR session controls, course attendance toggling, institutional analytics, audit log inspection, and report center exports.
2. **Admin (`admin`)**: Academic structure management (terms, departments, levels, courses, enrollments).
3. **Doctor (`doctor`)**: Course viewing, lecture scheduling, dynamic QR attendance session hosting, attendance adjustments.
4. **Student (`student`)**: Enrolled course viewing, camera QR check-in, personal attendance history.

#### Provisioning Super Admin Accounts
Super Admin accounts cannot be self-selected during public registration. Furthermore, unverified emails are strictly rejected from holding the `super_admin` role.

To provision a Super Admin account, use the CLI provisioner:

```bash
npm run superadmin:provision <email> [password] [fullName]
```

Or execute via the trusted Supabase SQL editor on a confirmed email:

```sql
update public.profiles set role = 'super_admin', is_active = true where id = 'CONFIRMED-ACCOUNT-UUID';
delete from public.student_profiles where id = 'CONFIRMED-ACCOUNT-UUID';
```

Admins cannot modify or demote Super Admins. Only Super Admins can manage other Super Admin profiles or perform cross-institution overrides. Super Admin actions are automatically recorded in `audit_logs`.

## Attendance workflow

### Try the Doctor and Student roles

After connecting an **isolated test Supabase project**, applying all migrations, and setting
`system_settings.allowed_email_domains`, run:

```text
npm run demo:seed -- --test-project
```

This creates two confirmed test accounts, a clearly named demo course, approved enrollment,
lecturer assignment, and one scheduled lecture. It verifies both passwords through real Supabase
Auth before displaying the credentials in the terminal. Passwords are generated randomly and
are not stored in source files. Each invocation creates fresh accounts without resetting existing
ones. No attendance records are fabricated.

Use separate browser profiles or a private window for the two accounts, because browser tabs
share the authentication cookie. Start attendance as the Doctor, then open the generated attendance
link and confirm as the Student. Do not run this seed command against a production university.

1. Assigned lecturer creates a scheduled lecture with duration and late threshold.
2. Starting freezes the currently approved roster and starts the duration using database time.
3. The QR page issues random, HS256-signed session/version tokens; default lifetime is 30 seconds.
4. A confirmed student opens the URL or uses the camera scanner, reviews lecture details, and confirms.
5. The server verifies Auth and the QR signature. A service-only SQL function locks the session, checks server time, role, confirmed email, current enrollment, and frozen roster, then inserts attendance.
6. `UNIQUE(student_id, session_id)` and the transaction prevent concurrent duplicates. Duplicate attempts never replace the original timestamp.
7. Pausing/resuming increments a version and invalidates earlier QR codes. Pausing does not extend the deadline.
8. Closing records absences for missing roster members. Approved corrections preserve the original timestamp and append a reason and actor to the adjustment log.

Late is strictly after `started_at + late_after_minutes`. Present and Late count as attended; Excused is excluded from the percentage denominator. Dashboard percentages use closed sessions only. Cancelled sessions are excluded. Active attendance tables show live check-ins; absence materialization occurs on close.

Dynamic QR reduces casual sharing and **does not prove physical presence**.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase project |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | server-only operations (check-in, rate limits, email queue) |
| `QR_SIGNING_SECRET` | yes | signs rotating QR tokens (32+ random characters) |
| `CRON_SECRET` | yes | protects `/api/cron` |
| `APP_URL`, `UNIVERSITY_EMAIL_DOMAINS` | yes | links in emails, allowed sign-up domains |
| `RESEND_API_KEY`, `NOTIFICATIONS_FROM` | optional | email copies of notifications; without them notifications stay in-app |
| `ANTHROPIC_API_KEY` | optional | AI-written insight summaries; without it the deterministic summary is shown |

## Teaching assistants and sections

Teaching assistants (`assistant` role) are separate accounts from lecturers: super admins create them under **Super Admin → Teaching assistants** and assign them to courses from the course's staff dialog. Every session is a **lecture** or a **section**. Assistants sign in to `/assistant/*` and can create, run (QR and manual check-in) and edit the sections of their own courses only; they can't see lecture attendance, change course settings or delete sessions. Lecturers can schedule both kinds. Lecture and section attendance are reported as separate rates, and each must meet the minimum (low-attendance alerts and insights are per kind). Migrations `202610240025_assistant_role.sql` (run on its own first) and `202610240026_assistants_sections.sql` add this.

## Attendance insights

`/doctor/ai-insights` (own courses) and `/super-admin/ai-insights` (all courses) are computed by the `attendance_insights` database function under the caller's RLS. Everything is rule-based and explained on the page:

- **Below minimum** — at least 3 counted lectures and a rate under the threshold (a fact).
- **Needs attention** — at least 3 counted lectures and within 10 points above the threshold, or absent from 2 of the last 3 (a prompt, not a prediction).
- **Best possible** — the rate if the student attends every remaining scheduled lecture; under the threshold means the minimum can no longer be reached.
- Weekly trend, course comparison with late share, lectures with ≥40% absence.
- **Review signals** (administrators only) — repeated rejected check-ins by the same student. They never trigger actions.

With `ANTHROPIC_API_KEY` set, an "AI summary" button sends only aggregated, de-identified numbers (course codes, counts, rates — no names, IDs or titles) to Claude (`claude-opus-5-5`). Results are cached per day and input in `ai_insight_snapshots`, limited to 10 new summaries per user per day, and time out after 13 seconds.

## Expiration scheduler

Expired lectures reject attendance immediately using database time, even if the scheduler is delayed. `/api/cron` materializes absences and closes expired sessions. It requires `Authorization: Bearer CRON_SECRET`.

`vercel.json` schedules this once a day (01:00 UTC), which every Vercel plan allows. For absences to finalize sooner, use a Pro plan with a more frequent schedule (e.g. `* * * * *`) or a protected external scheduler/Supabase Cron. Until the job runs, lecturers can close expired sessions manually to finalize absence totals. The job also prunes old rate-limit buckets.

## Routes and architecture

- Public: `/`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/auth/callback`.
- Super Admin: `/super-admin/dashboard`, `/super-admin/doctors`, `/super-admin/students`, `/super-admin/courses`, `/super-admin/lectures`, `/super-admin/qr-sessions`, `/super-admin/attendance`, `/super-admin/ai-insights`, `/super-admin/reports`, `/super-admin/audit-logs`, `/super-admin/settings`.
- Admin: `/admin/dashboard`, `/admin/doctors`, `/admin/students`, `/admin/courses`, `/admin/enrollments`, `/admin/departments`, `/admin/settings`, `/admin/audit-logs`.
- Doctor: `/doctor/dashboard`, `/doctor/schedule`, `/doctor/notifications`, `/doctor/ai-insights`, `/doctor/courses`, `/doctor/courses/[id]`, `/doctor/lectures`, `/doctor/lectures/new`, `/doctor/lectures/[id]`, `/doctor/lectures/[id]/qr`, `/doctor/attendance`, `/doctor/reports`, `/doctor/settings`.
- Student: `/student/dashboard`, `/student/scan`, `/student/schedule`, `/student/notifications`, `/student/courses`, `/student/attendance`, `/student/profile`, `/student/settings`.
- Check-in: `/attendance/check-in?token=…`.
- Print/PDF: `/reports/print` renders all authorized filtered rows (up to 1,000); the browser's Print → Save as PDF preserves Arabic shaping.

`src/features` contains feature components, report data access, and attendance policy. `src/lib` contains Auth, Supabase clients, validation, signing and HTTP security. Database functions own transaction-sensitive operations. API routes validate and authorize operations. The portal route composes role-specific screens; `src/i18n/messages.ts` holds the English and Arabic UI catalog.

Realtime messages are refresh signals only. Database queries remain authoritative. Reconnection and periodic 30-second refresh recover missed events. Table pages are fetched server-side (25 rows); sorting/search apply to the current page and are labeled accordingly.

## Reports and imports

Reports filter by course, student, department, dates (UTC), lecture URL parameter, and status. Excel/CSV exports enforce RLS and explicitly reject results over 1,000 records; narrow the filters. CSV neutralizes spreadsheet formula prefixes. Printable reports render the full filtered set, not just the current table page. PDF uses browser printing, not a server-side PDF binary endpoint.

Enrollment imports accept up to 500 rows and a 1 MiB file. Validation and insert/upsert happen in one transaction. Do not enable spreadsheet uploads for untrusted anonymous users.

## Tests

```text
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Unit tests cover policy boundaries, schema validation, signatures, expiration, tampering, and bilingual key parity. Embedded PostgreSQL tests execute the migrations, Auth-trigger behavior, role isolation, RLS, unique constraints, transitions, correction audit, and database check-ins. The test harness emulates only the Supabase `auth.users` table and `auth.uid()` claims function; it omits the pgcrypto extension declaration and Realtime publication because those integrations are outside PGlite.

`tests/supabase.integration.test.ts` is explicitly skipped unless all `TEST_SUPABASE_*` variables point to an **isolated migrated test project**. It creates confirmed test identities and temporary academic records, exercises real Auth and concurrent HTTP requests to Postgres, and cleans up its fixtures. Never point it at production.

The full browser attendance test additionally requires `E2E_DOCTOR_EMAIL`, `E2E_STUDENT_EMAIL`, `E2E_PASSWORD`, and `E2E_COURSE_ID`; lecturer assignment and student enrollment must already exist. Its created lecture is intentionally retained in the test project for inspection. `E2E_BASE_URL` selects a running test deployment.

## Vercel deployment

Import this directory as a Next.js project. Configure environment variables for the correct environment; do not expose the service-role key, QR secret, or cron secret with `NEXT_PUBLIC_`. Apply migrations before serving traffic. Configure `APP_URL`, Supabase redirect URLs, university domains, SMTP, and the scheduler. Set the university timezone in Admin → Settings. Use HTTPS for camera access.

Run the real Supabase and browser integration tests on staging before releasing. Rotate QR secrets deliberately (rotation invalidates outstanding codes). Configure backups, restore drills, monitoring, university retention policy, and access reviews. Ensure hosting access logs redact the QR `token` query parameter; the application never logs token plaintext.

## Known limits / remaining work

- Live Supabase Auth, email, Realtime, scheduler, and Vercel deployment require external configuration and staging verification.
- Admin forms create/edit/delete academic records, approve roles, assign lecturers, and enroll students. To revoke enrollment, select the student/course and set Approved to No. Records with historical foreign-key references cannot be deleted. Account suspension, admin invitation emails, and profile-image upload are not yet implemented; lecturer approval is through an existing registered account.
- Academic picklists are limited to 1,000 entries; large institutions need searchable paginated selectors. Charts show the latest 12 lectures, 8 weeks, 30 courses, and up to 25 low-attendance students.
- PDF is browser-generated. Automated Arabic PDF export and device-camera QA remain to be verified on the target devices.
- Date/time entry uses the browser's timezone and shows it beneath the form; stored dates are UTC and displayed dates use university settings.
- No offline check-ins, geolocation verification, or physical-presence guarantees are provided.

See `VALIDATION.md` for executed checks and dependency audit findings.
