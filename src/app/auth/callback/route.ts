import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase/server";
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (code) {
    const db = await supabase();
    const { error } = await db.auth.exchangeCodeForSession(code);
    if (!error)
      return NextResponse.redirect(
        new URL(
          url.searchParams.get("next") === "/reset-password" ? "/reset-password" : "/login",
          process.env.APP_URL || url.origin,
        ),
      );
  }
  return NextResponse.redirect(
    new URL("/login?error=UNAUTHENTICATED", process.env.APP_URL || url.origin),
  );
}
