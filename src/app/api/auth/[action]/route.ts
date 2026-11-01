import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { configured, serviceClient, supabase } from "@/lib/supabase/server";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { loginSchema, registerSchema } from "@/lib/validation/schemas";
import { identity } from "@/lib/auth/session";
import { demoConfig, demoEnabled } from "@/features/local-demo/database";
import { demoSign, passwordMatches } from "@/features/local-demo/security";
import { emailError, signInError } from "@/lib/auth/email-errors";

export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  try {
    sameOrigin(request);
    const { action } = await params;
    const input = await request.json();

    if (!configured()) {
      if (demoEnabled() && action === "login") {
        const parsed = loginSchema.safeParse(input);
        if (!parsed.success) throw new Error("INVALID_INPUT");
        const cfg = await demoConfig();
        const user = cfg.users.find((u) => u.email === parsed.data.email.toLowerCase());
        if (!user || !passwordMatches(parsed.data.password, user)) throw new Error("UNAUTHENTICATED");

        const jar = await cookies();
        jar.set("attendly_demo", await demoSign({ sub: user.id }, "session", "8h"), {
          httpOnly: true,
          sameSite: "strict",
          path: "/",
          maxAge: 28800,
        });

        const next = parsed.data.next;
        return NextResponse.json({
          redirect: next?.startsWith("/demo/")
            ? next
            : `/demo/${user.role}/dashboard`,
        });
      }
      throw new Error("SETUP_REQUIRED");
    }

    // Supabase applies its own IP/email authentication rate limits too.
    const accountKey = ["logout", "reset-password"].includes(action)
      ? (await identity()).user.id
      : String(input.email || "")
          .trim()
          .toLowerCase();
    // Email-sending actions get a tighter per-address budget (Supabase also waits 60s per user).
    await rateLimit(`auth:${action}:${accountKey}`, action === "resend-verification" ? 2 : 10);
    const db = await supabase();
    const base = process.env.APP_URL!;
    if (action === "register") {
      const parsed = registerSchema.safeParse(input);
      if (!parsed.success) throw new Error("INVALID_INPUT");
      const { email, password, full_name, university_id, phone, department_id, academic_level_id } =
        parsed.data;
      const domains = (process.env.UNIVERSITY_EMAIL_DOMAINS || "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (
        (process.env.NODE_ENV === "production" && !domains.length) ||
        (domains.length && !domains.includes(email.split("@")[1].toLowerCase()))
      )
        throw new Error("UNIVERSITY_EMAIL_REQUIRED");
      // A closed registration would otherwise surface as a generic database error from Auth.
      const { data: settings } = await serviceClient().from("system_settings").select("registration_enabled").eq("id", true).single();
      if (settings?.registration_enabled === false) throw new Error("REGISTRATION_DISABLED");
      // Verification emails are paused: the account is created already confirmed (no email is
      // sent) and the student is signed straight in. The signup trigger still applies its checks.
      const { error } = await serviceClient().auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name, university_id, phone, department_id, academic_level_id },
      });
      if (error) {
        console.error("student signup failed:", error.message);
        throw new Error(
          /already|registered|exists/i.test(error.message || "")
            ? "EMAIL_EXISTS"
            : /REGISTRATION_DISABLED/.test(error.message || "")
              ? "REGISTRATION_DISABLED"
              : "INVALID_INPUT",
        );
      }
      // The account exists from here on, so a failed sign-in (Supabase limits password grants per
      // IP, and every student reaches it from the server's IP) must not read as a failed sign-up.
      const { error: sessionError } = await db.auth.signInWithPassword({ email, password });
      if (sessionError) {
        console.error("sign-in after signup failed:", sessionError.status, sessionError.code);
        throw new Error("ACCOUNT_CREATED_SIGN_IN");
      }
      return NextResponse.json({ redirect: "/student/dashboard" });
    }
    if (action === "resend-verification") {
      const email = z.email().safeParse(String(input.email || "").trim().toLowerCase());
      if (!email.success) throw new Error("INVALID_INPUT");
      const { error } = await db.auth.resend({
        type: "signup",
        email: email.data,
        options: { emailRedirectTo: `${base}/auth/callback` },
      });
      // Only quota problems are reported; anything else (unknown or already confirmed address)
      // answers the same way, so the endpoint can't be used to discover accounts.
      if (error && emailError(error) === "EMAIL_RATE_LIMIT") throw new Error("EMAIL_RATE_LIMIT");
      return NextResponse.json({ ok: true });
    }
    if (action === "login") {
      const parsed = loginSchema.safeParse(input);
      if (!parsed.success) throw new Error("INVALID_INPUT");
      let { error } = await db.auth.signInWithPassword(parsed.data);
      // Supabase only reports an unconfirmed email after the password matched, so accounts left
      // waiting for a verification email can be confirmed here while those emails are paused.
      if (error?.code === "email_not_confirmed") {
        const admin = serviceClient();
        const { data: pending } = await admin
          .from("profiles")
          .select("id")
          .eq("email", parsed.data.email.toLowerCase())
          .single();
        if (pending) await admin.auth.admin.updateUserById(pending.id, { email_confirm: true });
        ({ error } = await db.auth.signInWithPassword(parsed.data));
      }
      if (error) throw new Error(signInError(error));
      const { profile } = await identity();
      const next = parsed.data.next;
      return NextResponse.json({
        redirect: next?.startsWith("/attendance/check-in?")
          ? next
          : profile.role === "super_admin"
            ? "/super-admin/dashboard"
            : `/${profile.role}/dashboard`,
      });
    }
    if (action === "forgot-password") {
      const email = z.email().safeParse(input.email);
      if (!email.success) throw new Error("INVALID_INPUT");
      const { error } = await db.auth.resetPasswordForEmail(email.data, {
        redirectTo: `${base}/auth/callback?next=/reset-password`,
      });
      // Same answer whether or not the account exists; only the shared email quota is surfaced.
      if (error && emailError(error) === "EMAIL_RATE_LIMIT") throw new Error("EMAIL_RATE_LIMIT");
      return NextResponse.json({ ok: true });
    }
    if (action === "reset-password") {
      await identity();
      const password = z.string().min(12).max(128).safeParse(input.password);
      if (!password.success) throw new Error("INVALID_INPUT");
      const { error } = await db.auth.updateUser({ password: password.data });
      if (error) throw new Error("INVALID_INPUT");
      return NextResponse.json({ ok: true });
    }
    if (action === "logout") {
      await db.auth.signOut();
      return NextResponse.json({ redirect: "/login" });
    }
    throw new Error("INVALID_INPUT");
  } catch (e) {
    return apiError(e);
  }
}
