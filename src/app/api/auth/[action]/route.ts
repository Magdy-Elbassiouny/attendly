import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { configured, supabase } from "@/lib/supabase/server";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { loginSchema, registerSchema } from "@/lib/validation/schemas";
import { identity } from "@/lib/auth/session";
import { demoConfig, demoEnabled } from "@/features/local-demo/database";
import { demoSign, passwordMatches } from "@/features/local-demo/security";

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
    await rateLimit(`auth:${action}:${accountKey}`, 10);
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
        throw new Error("INVALID_INPUT");
      const { error } = await db.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${base}/auth/callback`,
          data: { full_name, university_id, phone, department_id, academic_level_id },
        },
      });
      if (error) throw new Error("INVALID_INPUT");
      return NextResponse.json({ ok: true });
    }
    if (action === "login") {
      const parsed = loginSchema.safeParse(input);
      if (!parsed.success) throw new Error("INVALID_INPUT");
      const { error } = await db.auth.signInWithPassword(parsed.data);
      if (error) throw new Error("UNAUTHENTICATED");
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
      await db.auth.resetPasswordForEmail(email.data, {
        redirectTo: `${base}/auth/callback?next=/reset-password`,
      });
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
