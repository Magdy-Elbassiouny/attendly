import { requireSuperAdmin } from "@/lib/auth/session";
import { InsightsView, type Insights } from "@/features/insights/insights-view";
import { aiConfigured } from "@/lib/insights/summary";

export const dynamic = "force-dynamic";

export default async function SuperAdminInsightsPage() {
  const { db } = await requireSuperAdmin();
  const [{ data, error }, { data: settings }] = await Promise.all([
    db.rpc("attendance_insights"),
    db.from("system_settings").select("timezone").eq("id", true).single(),
  ]);
  if (error) throw new Error("SERVER_ERROR");
  return (
    <InsightsView
      header
      data={data as Insights}
      scope="platform"
      lectureHrefBase="/admin/lectures"
      timezone={settings?.timezone || "Africa/Cairo"}
      aiAvailable={aiConfigured()}
    />
  );
}
