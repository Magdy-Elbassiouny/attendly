# Authentication emails through Gmail SMTP

AttendX sends account emails (verify email, reset password, change email) through **Supabase Auth**.
To send them from your Gmail account, Supabase is configured with **Custom SMTP**. The SMTP
credentials live only in the Supabase Dashboard — never in this repository, in Vercel environment
variables, or in any `NEXT_PUBLIC_*` value. The Next.js app never sees them.

| Setting      | Value                            |
| ------------ | -------------------------------- |
| Sender email | `magdyelbassuiony120@gmail.com`  |
| Sender name  | `AttendX`                        |
| Host         | `smtp.gmail.com`                 |
| Port         | `465` (implicit TLS / SSL)       |
| Username     | `magdyelbassuiony120@gmail.com`  |
| Password     | a Google **App Password** (below) |

> Never use your normal Gmail password. An App Password is a separate 16-character password that
> only works for SMTP and can be revoked at any time.

## 1. Create a Google App Password

1. Sign in to the Gmail account at <https://myaccount.google.com/security>.
2. Turn on **2-Step Verification** (App Passwords require it).
3. Open <https://myaccount.google.com/apppasswords>, enter a name such as `AttendX Supabase`, and
   click **Create**.
4. Copy the 16-character password. Google shows it once; keep it only until step 2 is saved.

## 2. Turn on Custom SMTP in Supabase

Supabase Dashboard → project **attendx** → **Authentication → Emails → SMTP Settings**:

1. Switch on **Enable custom SMTP**.
2. Fill in the table above. Paste the App Password into **Password** (remove any spaces).
3. **Minimum interval between emails to the same user**: `60` seconds.
4. Click **Save changes**.

Port 587 (STARTTLS) also works with Gmail if 465 is blocked on your network.

## 3. Set a conservative email rate limit

With the built-in Supabase sender the project is limited to 2 emails per hour. After Custom SMTP
is saved, **Authentication → Rate Limits → Rate limit for sending emails** becomes editable.

Recommended: **20 emails per hour.** A personal Gmail account sends at most about 500 messages per
rolling 24 hours, and Google may temporarily block an account that sends bursts of automated mail.
20/hour keeps a full day under that ceiling. Leave **Minimum interval per user** at 60 seconds.

At the start of a semester, avoid asking hundreds of students to self-register at once. Spread it
over a few days, or move to a transactional email provider (Resend, Brevo, Postmark, SES) later —
only the SMTP settings change; the app and templates stay the same.

The app adds its own limits on top: 2 verification resends per email address per minute, a visible
60-second cooldown on the **Resend verification email** button (5 minutes after a quota error), and
at most 3 resends per page visit.

## 4. Install the AttendX email templates

The templates are in `supabase/templates/`. Their links use the **token-hash** flow
(`{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=…`), which the app verifies on the
server. Unlike the default links, they work even when the student opens the email on a different
device or browser than the one they registered on.

**Authentication → Emails → Templates**, for each template: set the subject, paste the whole file
into **Message body** (Source), and save.

| Template              | Subject                            | File                                  |
| --------------------- | ---------------------------------- | ------------------------------------- |
| Confirm signup        | `Verify Your Email — AttendX`      | `supabase/templates/confirmation.html` |
| Reset password        | `Reset Your Password — AttendX`    | `supabase/templates/recovery.html`     |
| Change email address  | `Confirm Your New Email — AttendX` | `supabase/templates/email_change.html` |

Each email has an English section and an Arabic section, a royal-blue button, and a plain fallback
link. The templates say links expire in 1 hour; that matches **Authentication → Sign In / Providers
→ Email → Email OTP Expiration = 3600**. Change both together.

For local development with the Supabase CLI, `supabase/config.toml` already points at the same
files. To send real mail locally, uncomment its `[auth.email.smtp]` block and export the App
Password as `SUPABASE_AUTH_SMTP_PASS` in your shell (never commit it).

## 5. Check URL configuration

**Authentication → URL Configuration**:

- **Site URL**: `https://attendx-pied.vercel.app` (the templates build links from it).
- **Redirect URLs**: keep `https://attendx-pied.vercel.app/auth/callback` (used by emails sent
  before the new templates were installed).

On Vercel, `APP_URL` must be the same production URL, and `UNIVERSITY_EMAIL_DOMAINS` must list the
allowed student domains (registration is refused in production without it). No SMTP variables are
needed on Vercel.

## 6. What the app does

| Situation                              | What the student sees                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| Registered                             | "Check your email", the address it went to, a spam hint, and a resend button (60 s cooldown) |
| Opens the verification link            | Signed in and taken to the dashboard with "Email verified — welcome to AttendX"           |
| Signs in before verifying              | "Confirm your email first" with a resend button                                            |
| Link expired / already used / invalid  | Clear message on the sign-in page with a resend button                                     |
| Email quota reached                    | "Too many emails were sent in a short time. Wait a few minutes"                           |
| SMTP failure while registering         | "We couldn't send the email right now. Try again in a few minutes"                        |
| Network failure                        | "Connection problem" message; nothing is lost                                              |
| Forgot password                        | Same answer whether or not the account exists (no account discovery)                       |
| Opens the reset link                   | Signed in for recovery and taken to the new-password form                                  |

Unverified accounts cannot check in: the attendance function requires a confirmed email.

## 7. Test checklist (after steps 1–5)

1. Register a new student with a real university address → the email arrives from **AttendX** at
   your Gmail sender address. Check Spam the first time.
2. Open the link **on your phone** (different device from the one you registered on) → you land on
   the student dashboard with the "Email verified" note.
3. Register another account, don't verify, and sign in → "Confirm your email first"; press
   **Resend** → a second email arrives; the button counts down 60 s.
4. Open an old or already used link → "This link has expired" or "isn't valid", with a resend button.
5. **Forgot password** → reset email arrives → link opens the new-password form → sign in with the
   new password.
6. Sign in as a lecturer and as the super admin → unchanged.
7. Gmail **Sent** folder shows each message; Supabase **Authentication → Logs** shows the sends.

If an email never arrives: check Supabase Auth logs for SMTP errors (wrong App Password, or Google
blocked the sign-in — open <https://myaccount.google.com/notifications>), then the rate limit.
