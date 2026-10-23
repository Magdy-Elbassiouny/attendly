import { requireSuperAdmin } from "@/lib/auth/session";
import { localName, localizeRows, requestLocale } from "@/lib/localized";
import {
  StudentsManagement,
  type DeviceRequest,
  type StudentRecord,
} from "@/features/super-admin/students/students-management";

export const dynamic = "force-dynamic";

export default async function SuperAdminStudentsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; search?: string; department?: string; level?: string }>;
}) {
  const { db } = await requireSuperAdmin();
  const locale = await requestLocale();
  const query = await searchParams;
  const page = Math.max(0, parseInt(query.page || "0", 10));
  const pageSize = 25;

  let studentsQuery = db
    .from("profiles")
    .select(
      `
      id,
      full_name,
      email,
      university_id,
      phone,
      is_active,
      department_id,
      academic_level_id,
      created_at,
      departments (name, name_en),
      academic_levels (name, name_en)
    `,
      { count: "exact" },
    )
    .eq("role", "student")
    .order("full_name");

  if (query.department) studentsQuery = studentsQuery.eq("department_id", query.department);
  if (query.level) studentsQuery = studentsQuery.eq("academic_level_id", query.level);
  if (query.search) {
    studentsQuery = studentsQuery.or(
      `full_name.ilike.%${query.search}%,email.ilike.%${query.search}%,university_id.ilike.%${query.search}%,phone.ilike.%${query.search}%`,
    );
  }

  const [
    { data: students, count },
    { data: departments },
    { data: levels },
    { data: pendingRequests },
    { data: settings },
  ] = await Promise.all([
    studentsQuery.range(page * pageSize, page * pageSize + pageSize - 1),
    db.from("departments").select("id, name, name_en").order("name"),
    db.from("academic_levels").select("id, name, name_en").order("name"),
    db
      .from("device_change_requests")
      .select(
        "id, student_id, label, reason, created_at, profiles!device_change_requests_student_id_fkey (full_name, email, university_id)",
      )
      .eq("status", "pending")
      .order("created_at")
      .limit(200),
    db.from("system_settings").select("timezone").eq("id", true).single(),
  ]);

  const studentIds = (students || []).map((s) => s.id);
  const deviceStudentIds = [
    ...new Set([...studentIds, ...(pendingRequests || []).map((r) => r.student_id)]),
  ];
  const { data: devices } = deviceStudentIds.length
    ? await db
        .from("student_devices")
        .select("student_id, label, bound_at, last_seen_at")
        .in("student_id", deviceStudentIds)
    : { data: [] };
  const deviceMap = new Map((devices || []).map((d) => [d.student_id, d]));

  const enrollmentsMap: Record<string, { id: string; code: string; name: string }[]> = {};
  const attendedMap: Record<string, number> = {};
  const absentMap: Record<string, number> = {};
  const totalClosedMap: Record<string, number> = {};

  if (studentIds.length > 0) {
    const [enrollRes, attendanceRes] = await Promise.all([
      db
        .from("course_enrollments")
        .select("student_id, course_id, courses (id, code, name)")
        .in("student_id", studentIds)
        .eq("approved", true),
      db
        .from("attendance_records")
        .select(`
          student_id,
          status,
          lecture_sessions!inner (state)
        `)
        .in("student_id", studentIds)
        .eq("lecture_sessions.state", "closed"),
    ]);

    for (const e of enrollRes.data || []) {
      if (!enrollmentsMap[e.student_id]) enrollmentsMap[e.student_id] = [];
      const c = e.courses as unknown as { id: string; code: string; name: string } | null;
      if (c) enrollmentsMap[e.student_id].push({ id: c.id, code: c.code, name: c.name });
    }

    for (const a of attendanceRes.data || []) {
      if (!totalClosedMap[a.student_id]) totalClosedMap[a.student_id] = 0;
      if (a.status !== "excused") totalClosedMap[a.student_id] += 1;

      if (a.status === "present" || a.status === "late") {
        attendedMap[a.student_id] = (attendedMap[a.student_id] || 0) + 1;
      } else if (a.status === "absent") {
        absentMap[a.student_id] = (absentMap[a.student_id] || 0) + 1;
      }
    }
  }

  const studentRows: StudentRecord[] = (students || []).map((stu) => {
    const attended = attendedMap[stu.id] || 0;
    const absent = absentMap[stu.id] || 0;
    const eligibleTotal = totalClosedMap[stu.id] || 0;
    const rate = eligibleTotal > 0 ? Math.round((attended * 100) / eligibleTotal) : null;

    const dept = stu.departments as unknown as { name: string } | { name: string }[] | null;
    const deptName = localName(dept, locale);

    const lvl = stu.academic_levels as unknown as { name: string } | { name: string }[] | null;
    const lvlName = localName(lvl, locale);

    return {
      id: stu.id,
      full_name: stu.full_name,
      email: stu.email,
      university_id: stu.university_id,
      phone: stu.phone,
      device: deviceMap.get(stu.id) || null,
      is_active: stu.is_active,
      department_id: stu.department_id,
      academic_level_id: stu.academic_level_id,
      departments: deptName ? { name: deptName } : null,
      academic_levels: lvlName ? { name: lvlName } : null,
      enrolled_courses: enrollmentsMap[stu.id] || [],
      total_lectures: eligibleTotal,
      attended_count: attended,
      absent_count: absent,
      attendance_rate: rate,
      created_at: stu.created_at,
    };
  });

  const deviceRequests: DeviceRequest[] = (pendingRequests || []).map((r) => {
    const p = r.profiles as unknown as
      | { full_name: string; email: string; university_id: string | null }
      | null;
    return {
      id: r.id,
      student_id: r.student_id,
      full_name: p?.full_name || "—",
      email: p?.email || "",
      university_id: p?.university_id || null,
      label: r.label,
      reason: r.reason,
      created_at: r.created_at,
      current_label: deviceMap.get(r.student_id)?.label || null,
    };
  });

  return (
    <StudentsManagement
      deviceRequests={deviceRequests}
      timezone={settings?.timezone || "Africa/Cairo"}
      initialStudents={studentRows}
      departments={localizeRows(departments || [], locale)}
      levels={localizeRows(levels || [], locale)}
      totalCount={count || 0}
      currentPage={page}
      query={{ search: query.search, department: query.department, level: query.level }}
    />
  );
}
