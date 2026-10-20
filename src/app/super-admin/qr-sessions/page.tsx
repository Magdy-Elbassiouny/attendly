import { requireSuperAdmin } from "@/lib/auth/session";
import { LiveQrSessions, type LiveSession } from "@/features/super-admin/qr-sessions/live-qr-sessions";

export const dynamic = "force-dynamic";

export default async function SuperAdminQrSessionsPage() {
  const { db } = await requireSuperAdmin();

  const { data: rawSessions } = await db
    .from("lecture_sessions")
    .select(
      `
      id,
      title,
      scheduled_at,
      started_at,
      closes_at,
      state,
      paused,
      qr_version,
      created_by,
      courses (id, name, code),
      profiles!lecture_sessions_created_by_fkey (id, full_name, email)
    `,
    )
    .eq("state", "active")
    .gt("closes_at", new Date().toISOString())
    .order("started_at", { ascending: false });

  const { data: settings } = await db
    .from("system_settings")
    .select("timezone")
    .eq("id", true)
    .single();
  const sessionIds = (rawSessions || []).map((s) => s.id);

  const checkInsMap: Record<string, number> = {};
  const rosterMap: Record<string, number> = {};

  if (sessionIds.length > 0) {
    const [recordsRes, rosterRes] = await Promise.all([
      db.from("attendance_records").select("session_id").in("session_id", sessionIds),
      db.from("session_roster").select("session_id").in("session_id", sessionIds),
    ]);

    for (const r of recordsRes.data || []) {
      checkInsMap[r.session_id] = (checkInsMap[r.session_id] || 0) + 1;
    }
    for (const r of rosterRes.data || []) {
      rosterMap[r.session_id] = (rosterMap[r.session_id] || 0) + 1;
    }
  }

  const liveSessions: LiveSession[] = (rawSessions || []).map((s) => {
    const crs = s.courses as unknown as { id: string; name: string; code: string } | null;
    const prof = s.profiles as unknown as { id: string; full_name: string; email: string } | null;

    return {
      id: s.id,
      title: s.title,
      scheduled_at: s.scheduled_at,
      started_at: s.started_at,
      closes_at: s.closes_at,
      state: s.state,
      paused: s.paused,
      qr_version: s.qr_version,
      courses: crs,
      profiles: prof,
      check_ins: checkInsMap[s.id] || 0,
      roster_count: rosterMap[s.id] || 0,
    };
  });

  return (
    <LiveQrSessions initialSessions={liveSessions} timezone={settings?.timezone || "Africa/Cairo"} />
  );
}
