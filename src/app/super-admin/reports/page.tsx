import { cookies } from "next/headers";
import { requireSuperAdmin } from "@/lib/auth/session";
import { ReportsCenter } from "@/features/super-admin/reports/reports-center";

export const dynamic = "force-dynamic";

export default async function SuperAdminReportsPage() {
  const { db } = await requireSuperAdmin();
  const cookieStore = await cookies();
  const locale = cookieStore.get("locale")?.value === "ar" ? "ar" : "en";

  const [{ data: departments }, { data: courses }] = await Promise.all([
    db.from("departments").select("id, name").order("name"),
    db.from("courses").select("id, code, name").order("code"),
  ]);

  return (
    <ReportsCenter
      departments={departments || []}
      courses={courses || []}
      locale={locale}
    />
  );
}
