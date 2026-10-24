import { requireSuperAdmin } from "@/lib/auth/session";
import { localName, localizeRows, requestLocale } from "@/lib/localized";
import { DoctorsManagement, type DoctorRecord } from "@/features/super-admin/doctors/doctors-management";

type Search = Promise<{ page?: string; search?: string; department?: string }>;

/** Lecturers and teaching assistants share this screen; their accounts and assignments stay separate. */
export async function staffPage(staff: "doctor" | "assistant", searchParams: Search) {
  const { db } = await requireSuperAdmin();
  const locale = await requestLocale();
  const query = await searchParams;
  const page = Math.max(0, parseInt(query.page || "0", 10));
  const pageSize = 25;

  let doctorsQuery = db
    .from("profiles")
    .select(
      `
      id,
      full_name,
      email,
      phone,
      is_active,
      department_id,
      created_at,
      departments (name, name_en)
    `,
      { count: "exact" },
    )
    .eq("role", staff)
    .order("full_name");

  if (query.department) {
    doctorsQuery = doctorsQuery.eq("department_id", query.department);
  }
  if (query.search) {
    doctorsQuery = doctorsQuery.or(
      `full_name.ilike.%${query.search}%,email.ilike.%${query.search}%,phone.ilike.%${query.search}%`,
    );
  }

  const [
    { data: doctors, count },
    { data: departments },
    { data: allCourses },
    { data: allAssignments },
    { data: allLectures },
    { data: allEnrollments },
  ] = await Promise.all([
    doctorsQuery.range(page * pageSize, page * pageSize + pageSize - 1),
    db.from("departments").select("id, name, name_en").order("name"),
    db.from("courses").select("id, code, name").order("code"),
    staff === "doctor"
      ? db.from("doctor_course_assignments").select("doctor_id, course_id, courses (id, code, name)")
      : db.from("course_assistants").select("doctor_id:assistant_id, course_id, courses (id, code, name)"),
    db
      .from("lecture_sessions")
      .select("id, created_by, scheduled_at")
      .order("scheduled_at", { ascending: false }),
    db.from("course_enrollments").select("course_id, student_id").eq("approved", true),
  ]);

  // Aggregate doctor data
  const assignmentMap: Record<string, { id: string; code: string; name: string }[]> = {};
  for (const a of allAssignments || []) {
    if (!assignmentMap[a.doctor_id]) assignmentMap[a.doctor_id] = [];
    const c = a.courses as unknown as { id: string; code: string; name: string } | null;
    if (c) assignmentMap[a.doctor_id].push({ id: c.id, code: c.code, name: c.name });
  }

  const lectureCountMap: Record<string, number> = {};
  const lastActivityMap: Record<string, string> = {};
  for (const l of allLectures || []) {
    lectureCountMap[l.created_by] = (lectureCountMap[l.created_by] || 0) + 1;
    if (!lastActivityMap[l.created_by]) {
      lastActivityMap[l.created_by] = l.scheduled_at;
    }
  }

  const courseStudentCount: Record<string, Set<string>> = {};
  for (const e of allEnrollments || []) {
    if (!courseStudentCount[e.course_id]) courseStudentCount[e.course_id] = new Set();
    courseStudentCount[e.course_id].add(e.student_id);
  }

  const doctorRows: DoctorRecord[] = (doctors || []).map((doc) => {
    const assigned = assignmentMap[doc.id] || [];
    const uniqueStudents = new Set<string>();
    for (const c of assigned) {
      const set = courseStudentCount[c.id];
      if (set) {
        set.forEach((s) => uniqueStudents.add(s));
      }
    }

    const dept = doc.departments as unknown as { name: string } | { name: string }[] | null;
    const deptName = localName(dept, locale);

    return {
      id: doc.id,
      full_name: doc.full_name,
      email: doc.email,
      phone: doc.phone,
      is_active: doc.is_active,
      department_id: doc.department_id,
      departments: deptName ? { name: deptName } : null,
      assigned_courses: assigned,
      student_count: uniqueStudents.size,
      total_lectures: lectureCountMap[doc.id] || 0,
      last_activity: lastActivityMap[doc.id] || null,
      created_at: doc.created_at,
    };
  });

  return (
    <DoctorsManagement
      initialDoctors={doctorRows}
      departments={localizeRows(departments || [], locale)}
      allCourses={allCourses || []}
      totalCount={count || 0}
      currentPage={page}
      query={{ search: query.search, department: query.department }}
      staff={staff}
    />
  );
}
