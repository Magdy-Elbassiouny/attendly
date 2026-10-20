import { redirect } from "next/navigation";
import { identity } from "@/lib/auth/session";
import { SuperAdminShell } from "@/features/super-admin/super-admin-shell";

export const dynamic = "force-dynamic";

export default async function SuperAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let auth;
  try {
    auth = await identity(["super_admin"]);
  } catch (e) {
    if (e instanceof Error && e.message === "FORBIDDEN") redirect("/");
    redirect("/login");
  }

  return <SuperAdminShell profile={auth.profile}>{children}</SuperAdminShell>;
}
