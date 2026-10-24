import { csvDocument } from "@/lib/export/csv";
import { NextResponse } from "next/server";
import { localName } from "@/lib/localized";
import ExcelJS from "exceljs";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";

export async function GET(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["super_admin"]);
    await rateLimit(`sa:reports:${user.id}`, 30);

    const url = new URL(request.url);
    const type = url.searchParams.get("type") || "attendance_summary";
    const format = url.searchParams.get("format") || "json";
    const ar = url.searchParams.get("locale") === "ar";
    const locale = ar ? "ar" : "en";
    const deptFilter = url.searchParams.get("department");
    const courseFilter = url.searchParams.get("course");
    const fromFilter = url.searchParams.get("from");
    const toFilter = url.searchParams.get("to");

    let headers: string[] = [];
    let rows: (string | number | null | undefined)[][] = [];
    let filename = `${type}_report`;

    if (type === "doctors" || type === "assistants") {
      const staffRole = type === "doctors" ? "doctor" : "assistant";
      let q = db
        .from("profiles")
        .select(`
          id,
          full_name,
          email,
          phone,
          is_active,
          created_at,
          departments (name, name_en)
        `)
        .eq("role", staffRole)
        .order("full_name");

      if (deptFilter) q = q.eq("department_id", deptFilter);
      const { data: doctors } = await q;

      const docIds = (doctors || []).map((d) => d.id);
      const [assignmentsRes, lecturesRes] = await Promise.all([
        staffRole === "doctor"
          ? db.from("doctor_course_assignments").select("doctor_id, course_id").in("doctor_id", docIds)
          : db.from("course_assistants").select("doctor_id:assistant_id, course_id").in("assistant_id", docIds),
        db.from("lecture_sessions").select("created_by, id").in("created_by", docIds),
      ]);

      const courseCountMap: Record<string, number> = {};
      const lectureCountMap: Record<string, number> = {};

      for (const a of assignmentsRes.data || []) {
        courseCountMap[a.doctor_id] = (courseCountMap[a.doctor_id] || 0) + 1;
      }
      for (const l of lecturesRes.data || []) {
        lectureCountMap[l.created_by] = (lectureCountMap[l.created_by] || 0) + 1;
      }

      headers = ar
        ? ["الاسم", "رقم المحمول", "البريد الإلكتروني", "القسم", "المقررات المسندة", "المحاضرات المنفذة", "الحالة"]
        : ["Name", "Mobile number", "Email", "Department", "Assigned Courses", "Total Lectures", "Status"];

      rows = (doctors || []).map((d) => {
        const dept = d.departments as unknown as { name?: string } | { name?: string }[] | null;
        const deptName = localName(dept, locale);
        return [
          d.full_name,
          d.phone || "—",
          d.email,
          deptName || "—",
          courseCountMap[d.id] || 0,
          lectureCountMap[d.id] || 0,
          d.is_active ? (ar ? "نشط" : "Active") : (ar ? "معطل" : "Deactivated"),
        ];
      });
      filename =
        staffRole === "doctor" ? (ar ? "تقرير_المحاضرين" : "doctors_report") : ar ? "تقرير_المعيدين" : "assistants_report";
    } else if (type === "students") {
      let q = db
        .from("profiles")
        .select(`
          id,
          full_name,
          university_id,
          email,
          is_active,
          created_at,
          departments (name, name_en),
          academic_levels (name, name_en)
        `)
        .eq("role", "student")
        .order("full_name")
        .limit(1000);

      if (deptFilter) q = q.eq("department_id", deptFilter);
      const { data: students } = await q;

      headers = ar
        ? ["اسم الطالب", "الرقم الجامعي", "البريد الإلكتروني", "القسم", "المستوى", "الحالة", "تاريخ التسجيل"]
        : ["Full Name", "University ID", "Email", "Department", "Level", "Status", "Registered At"];

      rows = (students || []).map((s) => {
        const dept = s.departments as unknown as { name?: string } | { name?: string }[] | null;
        const deptName = localName(dept, locale);
        const lvl = s.academic_levels as unknown as { name?: string } | { name?: string }[] | null;
        const lvlName = localName(lvl, locale);
        return [
          s.full_name,
          s.university_id,
          s.email,
          deptName || "—",
          lvlName || "—",
          s.is_active ? (ar ? "نشط" : "Active") : (ar ? "معطل" : "Deactivated"),
          s.created_at ? new Date(s.created_at).toLocaleDateString() : "—",
        ];
      });
      filename = ar ? "تقرير_الطلاب" : "students_report";
    } else if (type === "courses") {
      let q = db
        .from("courses")
        .select(`
          id,
          code,
          name,
          attendance_enabled,
          departments (name, name_en),
          academic_levels (name, name_en),
          academic_terms (name, name_en)
        `)
        .order("code");

      if (deptFilter) q = q.eq("department_id", deptFilter);
      const { data: courses } = await q;

      const courseIds = (courses || []).map((c) => c.id);
      const [enrollRes, lectRes] = await Promise.all([
        db.from("course_enrollments").select("course_id").in("course_id", courseIds),
        db.from("lecture_sessions").select("course_id").in("course_id", courseIds),
      ]);

      const enrollMap: Record<string, number> = {};
      const lectMap: Record<string, number> = {};

      for (const e of enrollRes.data || []) {
        enrollMap[e.course_id] = (enrollMap[e.course_id] || 0) + 1;
      }
      for (const l of lectRes.data || []) {
        lectMap[l.course_id] = (lectMap[l.course_id] || 0) + 1;
      }

      headers = ar
        ? ["رمز المقرر", "اسم المقرر", "القسم", "المستوى", "الفصل الدراسي", "حالة الحضور", "الطلاب المسجلون", "المحاضرات"]
        : ["Course Code", "Course Name", "Department", "Level", "Term", "Attendance Status", "Enrolled Students", "Lectures"];

      rows = (courses || []).map((c) => {
        const dept = c.departments as unknown as { name?: string } | { name?: string }[] | null;
        const deptName = localName(dept, locale);
        const lvl = c.academic_levels as unknown as { name?: string } | { name?: string }[] | null;
        const lvlName = localName(lvl, locale);
        const term = c.academic_terms as unknown as { name?: string } | { name?: string }[] | null;
        const termName = localName(term, locale);
        return [
          c.code,
          c.name,
          deptName || "—",
          lvlName || "—",
          termName || "—",
          c.attendance_enabled ? (ar ? "مفعل" : "Enabled") : (ar ? "معطل" : "Disabled"),
          enrollMap[c.id] || 0,
          lectMap[c.id] || 0,
        ];
      });
      filename = ar ? "تقرير_المقررات" : "courses_report";
    } else if (type === "lectures") {
      let q = db
        .from("lecture_sessions")
        .select(`
          id,
          title,
          scheduled_at,
          duration_minutes,
          late_after_minutes,
          state,
          courses (name, code),
          profiles!lecture_sessions_created_by_fkey (full_name)
        `)
        .order("scheduled_at", { ascending: false })
        .limit(1000);

      if (courseFilter) q = q.eq("course_id", courseFilter);
      if (fromFilter) q = q.gte("scheduled_at", `${fromFilter}T00:00:00Z`);
      if (toFilter) q = q.lte("scheduled_at", `${toFilter}T23:59:59.999Z`);

      const { data: lectures } = await q;

      headers = ar
        ? ["عنوان المحاضرة", "المقرر", "المحاضر", "التاريخ والوقت", "المدة (د)", "الحالة"]
        : ["Lecture Title", "Course", "Lecturer", "Date & Time", "Duration (min)", "Status"];

      const stateLabels: Record<string, string> = {
        scheduled: "مجدولة",
        active: "نشطة",
        closed: "مغلقة",
        cancelled: "ملغاة",
      };

      rows = (lectures || []).map((l) => {
        const crs = l.courses as unknown as { code?: string; name?: string } | null;
        const prof = l.profiles as unknown as { full_name?: string } | null;
        return [
          l.title,
          crs ? `${crs.code || ""} - ${crs.name || ""}` : "—",
          prof?.full_name || "—",
          new Date(l.scheduled_at).toLocaleString(),
          l.duration_minutes,
          ar ? stateLabels[l.state] || l.state : l.state,
        ];
      });
      filename = ar ? "تقرير_المحاضرات" : "lectures_report";
    } else {
      // student_attendance or attendance_summary
      let q = db
        .from("attendance_records")
        .select(`
          id,
          status,
          method,
          recorded_at,
          profiles!attendance_records_student_id_fkey (full_name, university_id),
          lecture_sessions (
            title,
            scheduled_at,
            courses (code, name)
          )
        `)
        .order("recorded_at", { ascending: false })
        .limit(1000);

      if (fromFilter) q = q.gte("recorded_at", `${fromFilter}T00:00:00Z`);
      if (toFilter) q = q.lte("recorded_at", `${toFilter}T23:59:59.999Z`);

      const { data: records } = await q;

      headers = ar
        ? ["اسم الطالب", "الرقم الجامعي", "المقرر", "المحاضرة", "الحالة", "طريقة التسجيل", "وقت التسجيل"]
        : ["Student Name", "University ID", "Course", "Lecture", "Status", "Method", "Recorded At"];

      const statusLabels: Record<string, string> = {
        present: "حاضر",
        late: "متأخر",
        absent: "غائب",
        excused: "بعذر",
      };

      rows = (records || []).map((r) => {
        const student = r.profiles as unknown as { full_name?: string; university_id?: string } | null;
        const lect = r.lecture_sessions as unknown as {
          title?: string;
          courses?: { code?: string; name?: string } | null;
        } | null;
        return [
          student?.full_name || "—",
          student?.university_id || "—",
          lect?.courses?.name || "—",
          lect?.title || "—",
          ar ? statusLabels[r.status] || r.status : r.status,
          r.method,
          new Date(r.recorded_at).toLocaleString(),
        ];
      });
      filename = ar ? "تقرير_سجلات_الحضور" : "attendance_report";
    }

    if (format === "csv") {
      return new Response(
        csvDocument([headers, ...rows]),
        {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${filename}.csv"`,
            "Cache-Control": "no-store",
          },
        },
      );
    }

    if (format === "xlsx") {
      const book = new ExcelJS.Workbook();
      const sheet = book.addWorksheet(ar ? "التقرير" : "Report", { views: [{ rightToLeft: ar }] });

      sheet.addRow(headers);
      rows.forEach((row) => sheet.addRow(row));

      sheet.columns.forEach((col) => {
        col.width = 24;
      });

      sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF163B70" } };

      const buffer = await book.xlsx.writeBuffer();
      return new Response(new Uint8Array(buffer), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${filename}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({ headers, rows, count: rows.length });
  } catch (e) {
    return apiError(e);
  }
}
