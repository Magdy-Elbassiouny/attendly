import { requireSuperAdmin } from "@/lib/auth/session";
import { LectureMonitoring, type LectureItem } from "@/features/super-admin/lectures/lecture-monitoring";

export const dynamic = "force-dynamic";

export default async function SuperAdminLecturesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; search?: string; course?: string; doctor?: string; state?: string }>;
}) {
  const { db } = await requireSuperAdmin();
  const query = await searchParams;
  const page = Math.max(0, parseInt(query.page || "0", 10));
  const pageSize = 25;

  let lecturesQuery = db
    .from("lecture_sessions")
    .select(
      `
      id,
      title,
      scheduled_at,
      duration_minutes,
      late_after_minutes,
      state,
      paused,
      closes_at,
      created_by,
      courses (id, code, name),
      profiles!lecture_sessions_created_by_fkey (id, full_name)
    `,
      { count: "exact" },
    )
    .order("scheduled_at", { ascending: false });

  if (query.course) lecturesQuery = lecturesQuery.eq("course_id", query.course);
  if (query.doctor) lecturesQuery = lecturesQuery.eq("created_by", query.doctor);
  if (query.state && query.state !== "all") lecturesQuery = lecturesQuery.eq("state", query.state);
  if (query.search) {
    lecturesQuery = lecturesQuery.ilike("title", `%${query.search}%`);
  }

  const [
    { data: lectures, count },
    { data: allCourses },
    { data: doctors },
    { data: settings },
  ] = await Promise.all([
    lecturesQuery.range(page * pageSize, page * pageSize + pageSize - 1),
    db.from("courses").select("id, code, name").order("code"),
    db.from("profiles").select("id, full_name").eq("role", "doctor").order("full_name"),
    db.from("system_settings").select("timezone").eq("id", true).single(),
  ]);

  const lectureIds = (lectures || []).map((l) => l.id);

  const presentCountMap: Record<string, number> = {};
  const lateCountMap: Record<string, number> = {};
  const absentCountMap: Record<string, number> = {};

  if (lectureIds.length > 0) {
    const { data: records } = await db
      .from("attendance_records")
      .select("session_id, status")
      .in("session_id", lectureIds);

    for (const r of records || []) {
      if (r.status === "present") {
        presentCountMap[r.session_id] = (presentCountMap[r.session_id] || 0) + 1;
      } else if (r.status === "late") {
        lateCountMap[r.session_id] = (lateCountMap[r.session_id] || 0) + 1;
      } else if (r.status === "absent") {
        absentCountMap[r.session_id] = (absentCountMap[r.session_id] || 0) + 1;
      }
    }
  }

  const lectureItems: LectureItem[] = (lectures || []).map((l) => {
    const crs = l.courses as unknown as { id: string; code: string; name: string } | null;
    const doc = l.profiles as unknown as { id: string; full_name: string } | null;

    return {
      id: l.id,
      title: l.title,
      scheduled_at: l.scheduled_at,
      duration_minutes: l.duration_minutes,
      late_after_minutes: l.late_after_minutes,
      state: l.state,
      paused: l.paused,
      closes_at: l.closes_at,
      courses: crs,
      doctors: doc,
      present_count: presentCountMap[l.id] || 0,
      late_count: lateCountMap[l.id] || 0,
      absent_count: absentCountMap[l.id] || 0,
      total_enrolled: 0,
    };
  });

  return (
    <LectureMonitoring
      initialLectures={lectureItems}
      courses={allCourses || []}
      doctors={doctors || []}
      totalCount={count || 0}
      currentPage={page}
      timezone={settings?.timezone || "Africa/Cairo"}
    />
  );
}
