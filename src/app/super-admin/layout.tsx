import { requireSuperAdmin } from "@/lib/auth/session";
import { SuperAdminShell } from "@/features/super-admin/super-admin-shell";

export const dynamic = "force-dynamic";

export default async function SuperAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const auth = await requireSuperAdmin();

  return <SuperAdminShell profile={auth.profile}>{children}</SuperAdminShell>;
}
