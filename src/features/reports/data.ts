import "server-only";
import { identity } from "@/lib/auth/session";
export async function reportData(params: URLSearchParams, exportAll = false) {
  const { db, profile } = await identity();
  const page = exportAll
    ? 0
    : Math.max(0, Math.min(100000, Math.floor(Number(params.get("page")) || 0)));
  const size = exportAll ? 1000 : 25;
  let query = db
    .from("attendance_records")
    .select(
      "*,profiles!attendance_records_student_id_fkey(full_name,university_id),lecture_sessions!inner(title,scheduled_at,state,course_id,courses!inner(name,code,department_id))",
      { count: "exact" },
    )
    .neq("lecture_sessions.state", "cancelled")
    .order("recorded_at", { ascending: false });
  const filters = [
    ["course", "lecture_sessions.course_id"],
    ["student", "student_id"],
    ["lecture", "session_id"],
    ["department", "lecture_sessions.courses.department_id"],
    ["status", "status"],
  ] as const;
  for (const [key, column] of filters)
    if (params.get(key)) query = query.eq(column, params.get(key)!);
  if (params.get("from"))
    query = query.gte("lecture_sessions.scheduled_at", `${params.get("from")}T00:00:00Z`);
  if (params.get("to"))
    query = query.lte("lecture_sessions.scheduled_at", `${params.get("to")}T23:59:59.999Z`);
  const [{ data, count, error }, summary] = await Promise.all([
    query.range(page * size, page * size + size - 1),
    db.rpc("report_summary", { p_filters: Object.fromEntries(params) }),
  ]);
  if (error || summary.error) throw new Error("SERVER_ERROR");
  return {
    rows: data || [],
    count: count || 0,
    page,
    profile,
    summary: summary.data as Record<string, number | null>,
  };
}
