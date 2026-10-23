import { localizeRows, requestLocale } from "@/lib/localized";
import { requireSuperAdmin } from "@/lib/auth/session";
import { ReportsCenter } from "@/features/super-admin/reports/reports-center";

export const dynamic = "force-dynamic";

export default async function SuperAdminReportsPage() {
  const { db } = await requireSuperAdmin();
  const locale = await requestLocale();

  const [{ data: departments }, { data: courses }] = await Promise.all([
    db.from("departments").select("id, name, name_en").order("name"),
    db.from("courses").select("id, code, name").order("code"),
  ]);

  return (
    <ReportsCenter
      departments={localizeRows(departments || [], locale)}
      courses={courses || []}
      locale={locale}
    />
  );
}
