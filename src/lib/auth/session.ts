import "server-only";
import { redirect } from "next/navigation";
import { configured, supabase } from "@/lib/supabase/server";
import type { Profile, Role } from "@/types/domain";

export async function identity(roles?: Role[]) {
  const db = await supabase();
  const {
    data: { user },
    error,
  } = await db.auth.getUser();
  if (error || !user) throw new Error("UNAUTHENTICATED");
  const { data: profile } = await db.from("profiles").select("*").eq("id", user.id).single();
  if (!profile || profile.is_active === false) throw new Error("FORBIDDEN");
  if (roles) {
    const isAllowed =
      roles.includes(profile.role) || (profile.role === "super_admin" && roles.includes("admin"));
    if (!isAllowed) throw new Error("FORBIDDEN");
  }
  return { db, user, profile: profile as Profile };
}

export async function requireSuperAdmin() {
  if (!configured()) redirect("/");
  let auth;
  try {
    auth = await identity(["super_admin"]);
  } catch (e) {
    if (e instanceof Error && e.message === "FORBIDDEN") redirect("/");
    redirect("/login");
  }
  return auth;
}
