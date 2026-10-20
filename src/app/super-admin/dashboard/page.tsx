import { requireSuperAdmin } from "@/lib/auth/session";
import { SuperAdminDashboard } from "@/features/super-admin/dashboard/super-admin-dashboard";
import { daysAgoIso, startOfDayIn } from "@/lib/format";
import type { SuperAdminStats } from "@/types/domain";

export const dynamic = "force-dynamic";

const RANGES = [7, 30, 90];

export default async function SuperAdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  const { db } = await requireSuperAdmin();
  const requested = Number((await searchParams).days);
  const days = RANGES.includes(requested) ? requested : 30;

  const { data: settings } = await db
    .from("system_settings")
    .select("timezone")
    .eq("id", true)
    .single();
  const timezone = settings?.timezone || "Africa/Cairo";
  const since = daysAgoIso(days);

  const [{ data: stats, error }, today, lectures] = await Promise.all([
    db.rpc("super_admin_stats", { p_days: days }),
    db
      .from("attendance_records")
      .select("id", { count: "exact", head: true })
      .in("status", ["present", "late"])
      .gte("recorded_at", startOfDayIn(timezone).toISOString()),
    db
      .from("lecture_sessions")
      .select("created_by, profiles!lecture_sessions_created_by_fkey (full_name)")
      .neq("state", "cancelled")
      .gte("scheduled_at", since),
  ]);

  if (error || !stats) {
    throw new Error(error?.message || "SERVER_ERROR");
  }

  // Lectures run per lecturer in the selected range, from real session rows.
  const perDoctor = new Map<string, { name: string; lectures: number }>();
  for (const l of lectures.data || []) {
    const prof = l.profiles as unknown as { full_name: string } | { full_name: string }[] | null;
    const name = (Array.isArray(prof) ? prof[0]?.full_name : prof?.full_name) || "—";
    const entry = perDoctor.get(l.created_by) || { name, lectures: 0 };
    entry.lectures += 1;
    perDoctor.set(l.created_by, entry);
  }
  const doctorActivity = [...perDoctor.values()].sort((a, b) => b.lectures - a.lectures).slice(0, 6);

  return (
    <SuperAdminDashboard
      stats={stats as SuperAdminStats}
      days={days}
      timezone={timezone}
      todayCheckIns={today.error ? null : (today.count ?? 0)}
      doctorActivity={lectures.error ? null : doctorActivity}
    />
  );
}
