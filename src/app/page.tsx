import { redirect } from "next/navigation";
import { configured } from "@/lib/supabase/server";
import { identity } from "@/lib/auth/session";
import { Setup } from "@/components/setup";
export default async function Home({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  if (!configured()) return <Setup />;
  const { email } = await searchParams;
  let destination = "/login";
  try {
    const { profile } = await identity();
    destination =
      profile.role === "super_admin" ? "/super-admin/dashboard" : `/${profile.role}/dashboard`;
  } catch (e) {
    if (e instanceof Error && e.message === "ACCOUNT_DEACTIVATED") destination = "/account-disabled";
  }
  // A just-confirmed email (from /auth/confirm) gets a welcome note on the dashboard.
  redirect(email === "verified" && destination.endsWith("/dashboard") ? `${destination}?verified=1` : destination);
}
