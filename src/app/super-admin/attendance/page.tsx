import { requireSuperAdmin } from "@/lib/auth/session";
import { localName, requestLocale } from "@/lib/localized";
import {
  AttendanceAnalytics,
  type DepartmentRate,
  type CourseRate,
  type LowAttendanceStudent,
} from "@/features/super-admin/attendance/attendance-analytics";

export const dynamic = "force-dynamic";

export default async function SuperAdminAttendancePage() {
  const { db } = await requireSuperAdmin();
  const locale = await requestLocale();

  const [
    { data: settings },
    { data: departments },
    { data: courses },
    { data: eligibleRecords },
  ] = await Promise.all([
    db.from("system_settings").select("low_attendance_threshold").eq("id", true).single(),
    db.from("departments").select("id, name, name_en").order("name"),
    db.from("courses").select("id, code, name, department_id, departments (name, name_en)").order("code"),
    db
      .from("attendance_records")
      .select(`
        id,
        student_id,
        session_id,
        status,
        lecture_sessions!inner (
          id,
          course_id,
          state,
          courses!inner (
            id,
            department_id
          )
        ),
        profiles!attendance_records_student_id_fkey (
          id,
          full_name,
          university_id,
          department_id,
          departments (name, name_en)
        )
      `)
      .eq("lecture_sessions.state", "closed"),
  ]);

  const threshold = settings?.low_attendance_threshold ?? 75;

  let totalPresent = 0;
  let totalLate = 0;
  let totalAbsent = 0;
  let totalExcused = 0;

  // Department aggregations
  const deptMap: Record<
    string,
    { total: number; attended: number; present: number; late: number; absent: number; excused: number }
  > = {};

  // Course aggregations
  const courseMap: Record<
    string,
    { total: number; attended: number; absent: number; sessions: Set<string> }
  > = {};

  // Student aggregations
  const studentMap: Record<
    string,
    {
      full_name: string;
      university_id: string;
      department_name: string;
      total: number;
      attended: number;
      absent: number;
    }
  > = {};

  for (const r of eligibleRecords || []) {
    const isAttended = r.status === "present" || r.status === "late";
    const isExcused = r.status === "excused";

    if (r.status === "present") totalPresent++;
    if (r.status === "late") totalLate++;
    if (r.status === "absent") totalAbsent++;
    if (r.status === "excused") totalExcused++;

    // Dept
    const deptId = (r.lecture_sessions as unknown as { courses: { department_id: string } }).courses
      ?.department_id;
    if (deptId) {
      if (!deptMap[deptId]) {
        deptMap[deptId] = { total: 0, attended: 0, present: 0, late: 0, absent: 0, excused: 0 };
      }
      deptMap[deptId].total++;
      if (r.status === "present") deptMap[deptId].present++;
      if (r.status === "late") deptMap[deptId].late++;
      if (r.status === "absent") deptMap[deptId].absent++;
      if (r.status === "excused") deptMap[deptId].excused++;
      if (isAttended) deptMap[deptId].attended++;
    }

    // Course
    const courseId = (r.lecture_sessions as unknown as { course_id: string }).course_id;
    if (courseId) {
      if (!courseMap[courseId]) {
        courseMap[courseId] = { total: 0, attended: 0, absent: 0, sessions: new Set() };
      }
      if (!isExcused) courseMap[courseId].total++;
      if (isAttended) courseMap[courseId].attended++;
      if (r.status === "absent") courseMap[courseId].absent++;
      courseMap[courseId].sessions.add(r.session_id);
    }

    // Student
    const stu = r.profiles as unknown as {
      id: string;
      full_name: string;
      university_id: string;
      departments?: { name?: string; name_en?: string | null } | null;
    } | null;
    if (stu) {
      if (!studentMap[stu.id]) {
        studentMap[stu.id] = {
          full_name: stu.full_name,
          university_id: stu.university_id,
          department_name: localName(stu.departments, locale) || "—",
          total: 0,
          attended: 0,
          absent: 0,
        };
      }
      if (!isExcused) studentMap[stu.id].total++;
      if (isAttended) studentMap[stu.id].attended++;
      if (r.status === "absent") studentMap[stu.id].absent++;
    }
  }

  const eligibleTotal = totalPresent + totalLate + totalAbsent;
  const overallRate = eligibleTotal > 0 ? Math.round(((totalPresent + totalLate) * 100) / eligibleTotal) : 0;

  const departmentRates: DepartmentRate[] = (departments || []).map((d) => {
    const stats = deptMap[d.id] || { total: 0, attended: 0, present: 0, late: 0, absent: 0, excused: 0 };
    const denom = stats.total - stats.excused;
    const rate = denom > 0 ? Math.round((stats.attended * 100) / denom) : 0;
    return {
      id: d.id,
      name: localName(d, locale) || d.name,
      total_records: stats.total,
      attendance_rate: rate,
      present_count: stats.present,
      late_count: stats.late,
      absent_count: stats.absent,
    };
  });

  const courseRates: CourseRate[] = (courses || []).map((c) => {
    const stats = courseMap[c.id];
    const dept = c.departments as unknown as { name: string; name_en?: string | null } | null;
    const rate = stats && stats.total > 0 ? Math.round((stats.attended * 100) / stats.total) : null;
    return {
      id: c.id,
      code: c.code,
      name: c.name,
      department_name: localName(dept, locale) || "—",
      total_lectures: stats ? stats.sessions.size : 0,
      attended_count: stats?.attended || 0,
      absent_count: stats?.absent || 0,
      attendance_rate: rate,
    };
  });

  const lowStudents: LowAttendanceStudent[] = Object.entries(studentMap)
    .filter(([, data]) => data.total > 0 && (data.attended * 100) / data.total < threshold)
    .map(([id, data]) => ({
      id,
      full_name: data.full_name,
      university_id: data.university_id,
      department_name: data.department_name,
      attended_count: data.attended,
      absent_count: data.absent,
      attendance_rate: Math.round((data.attended * 100) / data.total),
    }))
    .sort((a, b) => a.attendance_rate - b.attendance_rate);

  return (
    <AttendanceAnalytics
      overallRate={overallRate}
      totals={{
        present: totalPresent,
        late: totalLate,
        absent: totalAbsent,
        excused: totalExcused,
      }}
      departmentRates={departmentRates}
      courseRates={courseRates}
      lowStudents={lowStudents}
      threshold={threshold}
    />
  );
}
