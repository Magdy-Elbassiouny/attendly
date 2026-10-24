import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase/server";

// Links from the AttendX email templates: {{ .SiteURL }}/auth/confirm?token_hash=…&type=…
// Verifying the token hash on the server works on any device, unlike the PKCE code exchange in
// /auth/callback, which needs the browser that requested the email.
const TYPES: EmailOtpType[] = ["signup", "email", "recovery", "email_change", "invite", "magiclink"];

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = process.env.APP_URL || url.origin;
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  if (!tokenHash || !type || !TYPES.includes(type))
    return NextResponse.redirect(new URL("/login?error=LINK_INVALID", origin));

  const db = await supabase();
  const { error } = await db.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) {
    const expired = error.code === "otp_expired" || /expired/i.test(error.message);
    return NextResponse.redirect(new URL(`/login?error=${expired ? "LINK_EXPIRED" : "LINK_INVALID"}`, origin));
  }
  // The verified link signs the user in: recovery continues to the new-password form,
  // a confirmed or changed email goes to the user's home.
  return NextResponse.redirect(
    new URL(type === "recovery" ? "/reset-password" : type === "email_change" ? "/?email=changed" : "/?email=verified", origin),
  );
}
