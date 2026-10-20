import { redirect } from "next/navigation";
import { configured } from "@/lib/supabase/server";
import { identity } from "@/lib/auth/session";
import { Setup } from "@/components/setup";
export default async function Home() {
  if (!configured()) return <Setup />;
  let destination = "/login";
  try {
    const { profile } = await identity();
    destination =
      profile.role === "super_admin" ? "/super-admin/dashboard" : `/${profile.role}/dashboard`;
  } catch {}
  redirect(destination);
}
