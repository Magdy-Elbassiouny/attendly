import { requireSuperAdmin } from "@/lib/auth/session";
import { localName, localizeRows, requestLocale } from "@/lib/localized";
import { CoursesManagement, type CourseRecord } from "@/features/super-admin/courses/courses-management";

export const dynamic = "force-dynamic";

export default async function SuperAdminCoursesPage() {
  const { db } = await requireSuperAdmin();
  const locale = await requestLocale();

  const [
    { data: courses },
    { data: departments },
    { data: levels },
    { data: terms },
    { data: allAssignments },
    { data: allEnrollments },
    { data: allLectures },
    { data: doctors },
    { data: assistantRows },
    { data: assistants },
  ] = await Promise.all([
    db
      .from("courses")
      .select(`
        id,
        code,
        name,
        attendance_enabled,
        department_id,
        academic_level_id,
        term_id,
        departments (name, name_en),
        academic_levels (name, name_en),
        academic_terms (name, name_en)
      `)
      .order("code"),
    db.from("departments").select("id, name, name_en").order("name"),
    db.from("academic_levels").select("id, name, name_en").order("name"),
    db.from("academic_terms").select("id, name, name_en").order("name"),
    db
      .from("doctor_course_assignments")
      .select("course_id, doctor_id, profiles!doctor_course_assignments_doctor_id_fkey (id, full_name)"),
    db.from("course_enrollments").select("course_id").eq("approved", true),
    db.from("lecture_sessions").select("course_id"),
    db.from("profiles").select("id, full_name").eq("role", "doctor").order("full_name"),
    db.from("course_assistants").select("course_id, profiles!course_assistants_assistant_id_fkey (id, full_name)"),
    db.from("profiles").select("id, full_name").eq("role", "assistant").order("full_name"),
  ]);
  const assistantsMap: Record<string, { id: string; full_name: string }[]> = {};
  for (const a of assistantRows || []) {
    const prof = a.profiles as unknown as { id: string; full_name: string } | null;
    if (prof) (assistantsMap[a.course_id] ||= []).push({ id: prof.id, full_name: prof.full_name });
  }

  // Aggregate assigned doctors
  const doctorsMap: Record<string, { id: string; full_name: string }[]> = {};
  for (const a of allAssignments || []) {
    if (!doctorsMap[a.course_id]) doctorsMap[a.course_id] = [];
    const prof = a.profiles as unknown as { id: string; full_name: string } | null;
    if (prof) doctorsMap[a.course_id].push({ id: prof.id, full_name: prof.full_name });
  }

  // Aggregate counts
  const enrollCountMap: Record<string, number> = {};
  for (const e of allEnrollments || []) {
    enrollCountMap[e.course_id] = (enrollCountMap[e.course_id] || 0) + 1;
  }

  const lectureCountMap: Record<string, number> = {};
  for (const l of allLectures || []) {
    lectureCountMap[l.course_id] = (lectureCountMap[l.course_id] || 0) + 1;
  }

  const courseRows: CourseRecord[] = (courses || []).map((c) => {
    const dept = c.departments as unknown as { name: string } | { name: string }[] | null;
    const deptName = localName(dept, locale);

    const lvl = c.academic_levels as unknown as { name: string } | { name: string }[] | null;
    const lvlName = localName(lvl, locale);

    const term = c.academic_terms as unknown as { name: string } | { name: string }[] | null;
    const termName = localName(term, locale);

    return {
      id: c.id,
      code: c.code,
      name: c.name,
      attendance_enabled: c.attendance_enabled ?? true,
      department_id: c.department_id,
      academic_level_id: c.academic_level_id,
      term_id: c.term_id,
      departments: deptName ? { name: deptName } : null,
      academic_levels: lvlName ? { name: lvlName } : null,
      academic_terms: termName ? { name: termName } : null,
      assigned_doctors: doctorsMap[c.id] || [],
      assigned_assistants: assistantsMap[c.id] || [],
      enrolled_count: enrollCountMap[c.id] || 0,
      lecture_count: lectureCountMap[c.id] || 0,
    };
  });

  return (
    <CoursesManagement
      initialCourses={courseRows}
      departments={localizeRows(departments || [], locale)}
      levels={localizeRows(levels || [], locale)}
      terms={localizeRows(terms || [], locale)}
      doctors={doctors || []}
      assistants={assistants || []}
    />
  );
}
