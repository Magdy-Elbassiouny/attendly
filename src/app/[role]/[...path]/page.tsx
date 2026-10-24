import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import Link from "next/link";
import {
  Lock,
  ArrowLeft,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  GraduationCap,
  Plus,
  TrendingUp,
  Users,
  UserX,
} from "lucide-react";
import { Shell } from "@/components/shell";
import { identity, redirectForAuthError } from "@/lib/auth/session";
import { portalData } from "@/features/portal/data";
import { Dashboard, type Stats, type RecentRecord } from "@/features/doctors/dashboard";
import { LectureForm } from "@/features/lectures/lecture-form";
import { LectureControls } from "@/features/lectures/lecture-controls";
import { ScheduleView, type ScheduleItem } from "@/features/schedule/schedule-view";
import { NotificationCenter } from "@/features/notifications/notification-center";
import type { NotificationRow } from "@/lib/notifications/render";
import { emailConfigured } from "@/lib/notifications/email";
import { InsightsView, type Insights } from "@/features/insights/insights-view";
import { aiConfigured } from "@/lib/insights/summary";
import { EditLecture } from "@/features/schedule/edit-lecture";
import { addDays, isDay, monthGrid, startOfWeek, zoned } from "@/lib/schedule";
import { ManualCheckIn, type ManualCandidate } from "@/features/lectures/manual-check-in";
import { LectureList } from "@/features/lectures/lecture-list";
import { CourseCard, type CourseSummary } from "@/features/courses/course-card";
import { QrDisplay } from "@/features/attendance/qr-display";
import { Scanner } from "@/features/attendance/scanner";
import { Realtime } from "@/features/attendance/realtime";
import { ManageForm, EnrollmentImport, type Field } from "@/features/admin/manage-form";
import { DataTable, type TableRow } from "@/components/data-table";
import { ReportView } from "@/features/reports/report-view";
import { reportData } from "@/features/reports/data";
import { AttendanceSwitch } from "@/features/courses/attendance-switch";
import { AvailableCourses, type AvailableCourse } from "@/features/courses/available-courses";
import { EditRecord } from "@/features/admin/edit-record";
import { Preferences } from "@/components/preferences";
import { Pagination, StatusBadge } from "@/components/ui/controls";
import { Alert, Avatar, Card, EmptyState, PageHeader, Progress, StatCard, rateTone } from "@/components/ui/primitives";
import { en, ar } from "@/i18n/messages";
import { formatDateTime, formatNumber, percent } from "@/lib/format";
import type { Lecture, Role } from "@/types/domain";
export const dynamic = "force-dynamic";
type Params = { role: string; path: string[] };
type Messages = typeof en;
const SECTION_COPY: Record<string, { title: keyof Messages; description?: keyof Messages; eyebrow?: keyof Messages }> = {
  courses: { title: "courses", description: "coursesDescription", eyebrow: "navTeaching" },
  lectures: { title: "lectures", description: "lecturesDescription", eyebrow: "navTeaching" },
  schedule: { title: "schedule", description: "scheduleDescription", eyebrow: "navTeaching" },
  notifications: { title: "notifications", eyebrow: "navAccount" },
  "ai-insights": { title: "aiInsights", description: "aiInsightsDescription", eyebrow: "navInsights" },
  attendance: { title: "attendance", description: "attendanceDescription", eyebrow: "navInsights" },
  reports: { title: "reports", description: "reportsDescription", eyebrow: "navInsights" },
  settings: { title: "settings", description: "settingsPersonalHint", eyebrow: "navAccount" },
  profile: { title: "profile", description: "profileDescription", eyebrow: "navAccount" },
  scan: { title: "scan", description: "scanPageDescription" },
  doctors: { title: "doctors", eyebrow: "navPeople" },
  students: { title: "students", eyebrow: "navPeople" },
  enrollments: { title: "enrollments", description: "enrollmentsDescription", eyebrow: "navPeople" },
  departments: { title: "departments", description: "departmentsDescription", eyebrow: "navAcademics" },
  "audit-logs": { title: "audit-logs", eyebrow: "navSystem" },
};
export default async function Portal({
  params,
  searchParams,
}: {
  params: Promise<Params>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { role, path } = await params;
  if (!["doctor", "assistant", "student", "admin"].includes(role) || path.length > 3) notFound();
  let auth;
  try {
    auth = await identity([role as Role]);
  } catch (e) {
    redirectForAuthError(e);
  }
  const data = await portalData(),
    { db, profile, courses, departments, levels, terms, settings } = data;
  const locale = (await cookies()).get("locale")?.value === "ar" ? "ar" : "en",
    messages = locale === "ar" ? ar : en;
  const t = (key: string, vars: Record<string, string> = {}) =>
    String(messages[key as keyof typeof messages] || key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
  const section = path[0],
    id = path[1],
    query = await searchParams,
    page = Math.max(0, Math.floor(Number(query.page) || 0));
  const tz = settings?.timezone || "Africa/Cairo";
  const date = (value: string) => formatDateTime(value, locale, tz);
  const n = (v: number | null | undefined) => formatNumber(v, locale);
  const options = (rows: { id: string; name: string }[]) =>
    rows.map((r) => ({ value: r.id, label: r.name }));
  const courseField: Field = { key: "course_id", options: options(courses) };
  const courseLite = courses.map((c) => ({ id: c.id, code: c.code, name: c.name }));
  const nameOf = (rows: { id: string; name: string }[], rid: string | null | undefined) =>
    rows.find((r) => r.id === rid)?.name;
  const pagination = (count: number) => <Pagination page={page} count={count} query={query} />;
  let header: React.ReactNode = null;
  let content: React.ReactNode;
  if (section === "dashboard" && !id) {
    const [stats, lectures, upcoming] = await Promise.all([
      db.rpc("dashboard_stats"),
      db.from("lecture_sessions").select("*").order("scheduled_at", { ascending: false }).limit(6),
      db
        .from("lecture_sessions")
        .select("*")
        .in("state", ["active", "scheduled"])
        .order("scheduled_at", { ascending: true })
        .limit(8),
    ]);
    if (stats.error || lectures.error) throw new Error("SERVER_ERROR");
    let recent: RecentRecord[] | undefined;
    if (role === "student") {
      const { data: records } = await db
        .from("attendance_records")
        .select("id,status,recorded_at,lecture_sessions(title,courses(name))")
        .eq("student_id", profile.id)
        .order("recorded_at", { ascending: false })
        .limit(6)
        .returns<
          {
            id: string;
            status: string;
            recorded_at: string;
            lecture_sessions: { title: string; courses: { name: string } | null } | null;
          }[]
        >();
      recent = (records || []).map((r) => ({
        id: r.id,
        status: r.status,
        recorded_at: r.recorded_at,
        title: r.lecture_sessions?.title || "—",
        course: r.lecture_sessions?.courses?.name,
      }));
    }
    content = (
      <>
        <div className="sr-only">
          <Realtime />
        </div>
        <Dashboard
          stats={stats.data as Stats}
          lectures={lectures.data as Lecture[]}
          upcoming={(upcoming.data || []) as Lecture[]}
          courses={courseLite}
          recent={recent}
          meta={{
            department: nameOf(departments, profile.department_id),
            level: nameOf(levels, profile.academic_level_id),
          }}
          profile={{ ...profile, locale }}
          timezone={tz}
        />
      </>
    );
  } else if (section === "scan" && role === "student" && !id) {
    content = <Scanner />;
  } else if (section === "courses") {
    if (id) {
      const course = courses.find((c) => c.id === id);
      if (!course) notFound();
      const lecturers = await db.rpc("course_lecturers", { p_course: id });
      if (lecturers.error) throw new Error("SERVER_ERROR");
      const {
        data: lectures,
        error,
        count,
      } = await db
        .from("lecture_sessions")
        .select("*", { count: "exact" })
        .eq("course_id", id)
        .order("scheduled_at", { ascending: false })
        .range(page * 25, page * 25 + 24);
      if (error) throw new Error("SERVER_ERROR");
      const roster =
        role === "student"
          ? null
          : await db
              .from("course_enrollments")
              .select("approved,profiles(full_name,university_id)", { count: "exact" })
              .eq("course_id", id)
              .order("student_id")
              .range(page * 25, page * 25 + 24)
              .returns<
                {
                  approved: boolean;
                  profiles: { full_name: string; university_id: string } | null;
                }[]
              >();
      if (roster?.error) throw new Error("SERVER_ERROR");
      const stats = await db.rpc("dashboard_stats");
      const cmp = ((stats.data as Stats | null)?.comparison || []).filter((c) => c.name === course.name);
      const kindRate = (k: "lecture" | "section") =>
        cmp.length === 1 ? percent(cmp[0][`${k}_attended`] ?? 0, (cmp[0][`${k}_attended`] ?? 0) + (cmp[0][`${k}_absent`] ?? 0)) : null;
      const rate = kindRate("lecture");
      const sectionRate = kindRate("section");
      const { data: assistantRows } = await db.rpc("course_assistant_names", { p_course: course.id });
      const assistantNames = ((assistantRows || []) as { full_name: string }[]).map((p) => p.full_name);
      const lecturerNames = (lecturers.data as { full_name: string }[]).map((p) => p.full_name);
      header = (
        <PageHeader
          back={
            <Link className="back-link" href={`/${role}/courses`}>
              <ArrowLeft size={15} className="flip-rtl" aria-hidden />
              {t("backToCourses")}
            </Link>
          }
          eyebrow={course.code}
          title={course.name}
          description={[nameOf(departments, course.department_id), nameOf(levels, course.academic_level_id), nameOf(terms, course.term_id)]
            .filter(Boolean)
            .join(" · ")}
          actions={
            (role === "doctor" || role === "assistant") && (
              <div className="row" style={{ gap: 12 }}>
                {role === "doctor" && <AttendanceSwitch courseId={course.id} enabled={course.attendance_enabled ?? true} />}
                <Link className="btn btn-primary" href={`/${role}/lectures/new?course=${course.id}`}>
                  <Plus size={16} aria-hidden />
                  {t(role === "assistant" ? "newSection" : "newLecture")}
                </Link>
              </div>
            )
          }
        />
      );
      content = (
        <div className="stack">
          <div className="kpi-grid cols-4">
            {roster && (
              <StatCard label={t("totalStudents")} value={n(roster.count)} icon={Users} tone="primary" />
            )}
            <StatCard label={t("totalLectures")} value={n(count)} icon={CalendarDays} />
            {role !== "assistant" && (
              <StatCard
                label={t(role === "student" ? "myLectureRate" : "lectureRate")}
                value={rate === null ? "—" : `${rate}%`}
                icon={TrendingUp}
                tone={rate === null ? "neutral" : (rateTone(rate) ?? "neutral")}
                meta={rate === null ? t("noPercentage") : <Progress value={rate} tone={rateTone(rate)} label={t("lectureRate")} />}
              />
            )}
            {(sectionRate !== null || role === "assistant") && (
              <StatCard
                label={t(role === "student" ? "mySectionRate" : "sectionRate")}
                value={sectionRate === null ? "—" : `${sectionRate}%`}
                icon={TrendingUp}
                tone={sectionRate === null ? "neutral" : (rateTone(sectionRate) ?? "neutral")}
                meta={sectionRate === null ? t("noPercentage") : <Progress value={sectionRate} tone={rateTone(sectionRate)} label={t("sectionRate")} />}
              />
            )}
            <StatCard
              label={t("lecturers")}
              value={n(lecturerNames.length)}
              icon={GraduationCap}
              meta={<span className="truncate">{lecturerNames.join(" · ") || "—"}</span>}
            />
            {assistantNames.length > 0 && (
              <StatCard
                label={t("assistants")}
                value={n(assistantNames.length)}
                icon={Users}
                meta={<span className="truncate">{assistantNames.join(" · ")}</span>}
              />
            )}
          </div>
          <Card flush title={t(role === "assistant" ? "sections" : "lectures")}>
            <LectureList
              lectures={(lectures || []) as Lecture[]}
              courses={courseLite}
              role={role}
              timezone={tz}
              showCourse={false}
              footer={pagination(count || 0)}
            />
          </Card>
          {roster && (
            <Card flush title={t("roster")} description={t("rosterHint")}>
              <DataTable
                rows={(roster.data || []).map((r) => ({
                  name: r.profiles?.full_name || "",
                  university_id: r.profiles?.university_id || "",
                  approved: t(r.approved ? "yes" : "no"),
                }))}
                columns={[
                  { key: "name", label: "name" },
                  { key: "university_id", label: "university_id" },
                  { key: "approved", label: "approved" },
                ]}
                footer={pagination(roster.count || 0)}
              />
            </Card>
          )}
        </div>
      );
    } else {
      const shown = courses.slice(0, 60);
      const [sessions, stats, counts, catalog] = await Promise.all([
        db
          .from("lecture_sessions")
          .select("course_id,title,scheduled_at,state")
          .neq("state", "cancelled")
          .order("scheduled_at", { ascending: false })
          .limit(1000),
        db.rpc("dashboard_stats"),
        role === "student"
          ? Promise.resolve([] as (number | null)[])
          : Promise.all(
              shown.map(async (c) => {
                const { count, error } = await db
                  .from("course_enrollments")
                  .select("course_id", { count: "exact", head: true })
                  .eq("course_id", c.id)
                  .eq("approved", true);
                return error ? null : (count ?? 0);
              }),
            ),
        role === "student" ? db.rpc("available_courses") : Promise.resolve({ data: [] }),
      ]);
      type Catalog = {
        id: string;
        code: string;
        name: string;
        department_id: string;
        academic_level_id: string | null;
        term_id: string;
        attendance_enabled: boolean;
        enrolled: boolean;
      };
      const available: AvailableCourse[] = ((catalog.data || []) as Catalog[])
        .filter((c) => !c.enrolled)
        .map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          details: [
            nameOf(departments, c.department_id),
            c.academic_level_id ? nameOf(levels, c.academic_level_id) : t("allLevels"),
            nameOf(terms, c.term_id),
          ]
            .filter(Boolean)
            .join(" · "),
          open: c.attendance_enabled,
        }));
      const comparison = (stats.data as Stats | null)?.comparison || [];
      const summaries: CourseSummary[] = courses.map((c, i) => {
        const own = (sessions.data || []).filter((s) => s.course_id === c.id);
        const cmp = comparison.filter((x) => x.name === c.name);
        return {
          id: c.id,
          code: c.code,
          name: c.name,
          department: nameOf(departments, c.department_id),
          students: role === "student" ? null : ((counts as (number | null)[])[i] ?? null),
          rate:
            cmp.length === 1
              ? role === "assistant"
                ? percent(cmp[0].section_attended ?? 0, (cmp[0].section_attended ?? 0) + (cmp[0].section_absent ?? 0))
                : percent(cmp[0].lecture_attended ?? 0, (cmp[0].lecture_attended ?? 0) + (cmp[0].lecture_absent ?? 0))
              : null,
          sectionRate:
            cmp.length === 1 && role !== "assistant" && (cmp[0].section_attended || cmp[0].section_absent)
              ? percent(cmp[0].section_attended ?? 0, (cmp[0].section_attended ?? 0) + (cmp[0].section_absent ?? 0))
              : null,
          lastLecture: own[0] ? { title: own[0].title, scheduled_at: own[0].scheduled_at } : null,
          lectureCount: own.length,
          attendanceOpen: c.attendance_enabled ?? true,
        };
      });
      content = (
        <div className="stack">
          {courses.length ? (
            <div className="course-grid">
              {summaries.map((c) => (
                <CourseCard key={c.id} course={c} role={role} timezone={tz} />
              ))}
            </div>
          ) : (
            <Card>
              <EmptyState
                icon={BookOpen}
                title={t(role === "student" ? "noEnrollments" : "noAssignedCourses")}
                description={t(role === "student" ? "enrollFromAvailable" : "noAssignedCoursesHint")}
              />
            </Card>
          )}
          {role === "student" && <AvailableCourses courses={available} />}
          {role === "admin" && (
            <div className="grid grid-2">
              <ManageForm
                resource="courses"
                title={t("newCourse")}
                fields={[
                  { key: "code" },
                  { key: "name" },
                  { key: "department_id", options: options(departments) },
                  { key: "academic_level_id", options: options(levels) },
                  { key: "term_id", options: options(terms) },
                ]}
              />
              <EditRecord
                resource="courses"
                rows={courses}
                fields={[
                  { key: "code" },
                  { key: "name" },
                  { key: "department_id", options: options(departments) },
                  { key: "academic_level_id", options: options(levels) },
                  { key: "term_id", options: options(terms) },
                ]}
              />
            </div>
          )}
        </div>
      );
    }
  } else if (section === "ai-insights" && !id && role === "doctor") {
    const { data: insights, error } = await db.rpc("attendance_insights");
    if (error) throw new Error("SERVER_ERROR");
    content = (
      <InsightsView data={insights as Insights} scope="doctor" lectureHrefBase="/doctor/lectures" timezone={tz} aiAvailable={aiConfigured()} />
    );
  } else if (section === "notifications" && !id) {
    const [{ data: list }, { data: prefs }] = await Promise.all([
      db.from("notifications").select("id, kind, params, link, created_at, read_at").order("created_at", { ascending: false }).limit(100),
      db.from("notification_preferences").select("lecture_reminders, lecture_changes, attendance_updates, email").maybeSingle(),
    ]);
    content = (
      <NotificationCenter
        items={(list || []) as NotificationRow[]}
        preferences={prefs || { lecture_reminders: true, lecture_changes: true, attendance_updates: true, email: false }}
        emailAvailable={emailConfigured()}
        timezone={tz}
      />
    );
  } else if (section === "schedule" && !id) {
    // Timetable: lectures in the visible range, placed on days in the university timezone.
    const view = query.view === "month" || query.view === "list" ? query.view : "week";
    const today = zoned(new Date(), tz).date;
    const anchor = isDay(query.date) ? query.date : today;
    const grid = monthGrid(anchor);
    const [from, to] =
      view === "month"
        ? [grid[0], addDays(grid[41], 1)]
        : view === "week"
          ? [startOfWeek(anchor), addDays(startOfWeek(anchor), 7)]
          : [addDays(today, -30), addDays(today, 60)];
    // A day of padding on each side covers lectures whose UTC date differs from the local one.
    const { data: rows, error } = await db
      .from("lecture_sessions")
      .select("id, course_id, title, scheduled_at, duration_minutes, state, room, series_id")
      .gte("scheduled_at", `${addDays(from, -1)}T00:00:00Z`)
      .lt("scheduled_at", `${addDays(to, 1)}T00:00:00Z`)
      .order("scheduled_at")
      .limit(2000);
    if (error) throw new Error("SERVER_ERROR");
    const lectures = rows || [];
    const statuses = new Map<string, string>();
    const lecturerNames = new Map<string, string>();
    if (role === "student" && lectures.length) {
      const { data: mine } = await db
        .from("attendance_records")
        .select("session_id, status")
        .eq("student_id", profile.id)
        .in("session_id", lectures.map((l) => l.id));
      for (const r of mine || []) statuses.set(r.session_id, r.status);
      await Promise.all(
        courses.map(async (c) => {
          const { data } = await db.rpc("course_lecturers", { p_course: c.id });
          const names = ((data || []) as { full_name: string }[]).map((l) => l.full_name).join("، ");
          if (names) lecturerNames.set(c.id, names);
        }),
      );
    }
    const courseById = new Map(courses.map((c) => [c.id, c]));
    const items: ScheduleItem[] = lectures
      .filter((l) => {
        const day = zoned(l.scheduled_at, tz).date;
        return day >= from && day < to;
      })
      .map((l) => ({
        id: l.id,
        course_id: l.course_id,
        course_code: courseById.get(l.course_id)?.code || "",
        course_name: courseById.get(l.course_id)?.name || "",
        title: l.title,
        scheduled_at: l.scheduled_at,
        duration_minutes: l.duration_minutes,
        state: l.state,
        room: l.room,
        recurring: !!l.series_id,
        attendance: role === "student" ? statuses.get(l.id) ?? null : undefined,
        lecturers: role === "student" ? lecturerNames.get(l.course_id) : undefined,
      }));
    content = (
      <ScheduleView
        items={items}
        view={view}
        anchor={anchor}
        today={today}
        timezone={tz}
        role={role as "doctor" | "assistant" | "student" | "admin"}
        courses={courseLite}
      />
    );
  } else if (section === "lectures" && role !== "student") {
    if (id === "new") {
      header = (
        <PageHeader
          back={
            <Link className="back-link" href={`/${role}/lectures`}>
              <ArrowLeft size={15} className="flip-rtl" aria-hidden />
              {t("backToLectures")}
            </Link>
          }
          title={t("newLecture")}
          description={t("newLectureDescription")}
        />
      );
      // Suggest the week after each course's latest weekly lecture.
      const { data: weeks } = await db
        .from("lecture_sessions")
        .select("course_id, week_number")
        .not("week_number", "is", null)
        .limit(5000);
      const nextWeeks: Record<string, number> = {};
      for (const w of weeks || [])
        nextWeeks[w.course_id] = Math.min(60, Math.max(nextWeeks[w.course_id] ?? 1, (w.week_number as number) + 1));
      content = (
        <LectureForm
          courses={courses}
          role={role}
          defaultCourse={query.course}
          nextWeeks={nextWeeks}
          cancelHref={`/${role}/lectures`}
        />
      );
    } else if (id) {
      const { data: lecture, error } = await db
        .from("lecture_sessions")
        .select("*")
        .eq("id", id)
        .single();
      if (error || !lecture) notFound();
      const course = courses.find((c) => c.id === lecture.course_id);
      const [{ count: roster }, { count: attended }] = await Promise.all([
        db.from("session_roster").select("*", { head: true, count: "exact" }).eq("session_id", id),
        db
          .from("attendance_records")
          .select("*", { head: true, count: "exact" })
          .eq("session_id", id)
          .in("status", ["present", "late"]),
      ]);
      if (path[2] === "qr") {
        header = null;
        content = (
          <QrDisplay
            id={id}
            title={lecture.title}
            course={course ? { code: course.code, name: course.name } : null}
            checkedIn={attended ?? 0}
            roster={roster ?? null}
            closesAt={lecture.closes_at}
            backHref={`/${role}/lectures/${id}`}
            live={<Realtime sessionId={id} />}
          />
        );
      } else {
        const params = new URLSearchParams();
        params.set("lecture", id);
        params.set("page", String(page));
        const report = await reportData(params);
        const s = report.summary;
        const rate = roster ? percent(attended || 0, roster) : null;
        header = (
          <PageHeader
            back={
              <Link className="back-link" href={`/${role}/lectures`}>
                <ArrowLeft size={15} className="flip-rtl" aria-hidden />
                {t("backToLectures")}
              </Link>
            }
            eyebrow={course ? `${course.code} · ${course.name}` : undefined}
            title={lecture.title}
            description={[
              date(lecture.scheduled_at),
              t("durationLate", {
                duration: String(lecture.duration_minutes),
                late: String(lecture.late_after_minutes),
              }),
              lecture.room ? `${t("room")}: ${lecture.room}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            actions={
              <div className="row" style={{ gap: 8 }}>
                {lecture.state === "active" && lecture.paused ? (
                  <StatusBadge status="paused" label={t("pausedState")} />
                ) : (
                  <StatusBadge status={lecture.state} live={lecture.state === "active"} />
                )}
                <Realtime sessionId={id} />
              </div>
            }
          />
        );
        const startBlocked = lecture.state === "scheduled" && course?.attendance_enabled === false;
        // Enrolled students not yet recorded (this lecture, or any slot of its week) can be marked by hand.
        let manualCandidates: ManualCandidate[] = [];
        if (lecture.state === "active" || lecture.state === "closed") {
          const weekIds = lecture.lecture_group
            ? ((
                await db.from("lecture_sessions").select("id").eq("lecture_group", lecture.lecture_group)
              ).data || []).map((w) => w.id as string)
            : [id];
          const [{ data: enrolled }, { data: recorded }] = await Promise.all([
            db
              .from("course_enrollments")
              .select("student_id, profiles (id, full_name, university_id)")
              .eq("course_id", lecture.course_id)
              .eq("approved", true)
              .limit(2000),
            db
              .from("attendance_records")
              .select("student_id")
              .in("session_id", weekIds)
              .in("status", ["present", "late", "excused"]),
          ]);
          const done = new Set((recorded || []).map((r) => r.student_id));
          manualCandidates = (enrolled || [])
            .map((e) => e.profiles as unknown as ManualCandidate | null)
            .filter((p): p is ManualCandidate => !!p && !done.has(p.id))
            .sort((a, b) => a.full_name.localeCompare(b.full_name));
        }
        content = (
          <div className="stack">
            {startBlocked && (
              <Alert
                tone="warning"
                icon={Lock}
                title={t("attendanceDisabledTitle")}
                action={course && <AttendanceSwitch courseId={course.id} enabled={false} />}
              >
                {t(role === "doctor" ? "attendanceOffDoctorHint" : "attendanceOffAdminHint")}
              </Alert>
            )}
            <Card>
              <div className="row between">
                <div className="stack-xs">
                  <strong>{t(`lectureState_${lecture.state}`)}</strong>
                  <span className="text-sm muted">
                    {lecture.state === "active" && lecture.closes_at
                      ? t("closesAt", { time: date(lecture.closes_at) })
                      : t(`lectureStateHint_${lecture.state}`)}
                  </span>
                </div>
                <div className="row" style={{ gap: 8 }}>
                  {lecture.state === "scheduled" && <EditLecture lecture={lecture} />}
                  {(lecture.state === "active" || lecture.state === "closed") && (
                    <ManualCheckIn sessionId={id} students={manualCandidates} />
                  )}
                  <LectureControls lecture={lecture as Lecture} role={role} startBlocked={startBlocked} />
                </div>
              </div>
            </Card>
            <div className="kpi-grid">
              <StatCard
                label={t("checkedIn")}
                value={
                  <>
                    {n(attended || 0)}
                    <small> / {n(roster || 0)}</small>
                  </>
                }
                icon={Users}
                tone="primary"
                meta={rate === null ? t("rosterFrozenOnStart") : <Progress value={rate} label={t("participation")} />}
              />
              <StatCard label={t("present")} value={n(s.present)} icon={CheckCircle2} tone="success" />
              <StatCard label={t("late")} value={n(s.late)} icon={Clock} tone="warning" />
              <StatCard
                label={t("absent")}
                value={n(s.absent)}
                icon={UserX}
                tone="danger"
                meta={lecture.state === "closed" ? undefined : t("absencesOnClose")}
              />
              <StatCard
                label={t("percentage")}
                value={rate === null ? "—" : `${rate}%`}
                icon={TrendingUp}
                tone={rate === null ? "neutral" : (rateTone(rate) ?? "neutral")}
              />
            </div>
            <Card flush title={t("attendanceRecords")} description={t("attendanceRecordsHint")}>
              <DataTable
                rows={report.rows.map((r) => ({
                  name: r.profiles?.full_name || "",
                  student: r.profiles?.university_id || "",
                  time: date(r.recorded_at),
                  status: r.status,
                  method:
                    r.method === "manual"
                      ? t("methodManual")
                      : r.method === "adjustment"
                        ? t("methodAdjusted")
                        : r.method === "qr"
                          ? "QR"
                          : t("methodSystem"),
                }))}
                columns={[
                  { key: "name", label: "name" },
                  { key: "student", label: "university_id" },
                  { key: "time", label: "recorded_at" },
                  { key: "status", label: "status" },
                  { key: "method", label: "method" },
                ]}
                footer={pagination(report.count)}
              />
            </Card>
          </div>
        );
      }
    } else {
      const {
        data: lectures,
        error,
        count,
      } = await db
        .from("lecture_sessions")
        .select("*", { count: "exact" })
        .order("scheduled_at", { ascending: false })
        .range(page * 25, page * 25 + 24);
      if (error) throw new Error("SERVER_ERROR");
      header = (
        <PageHeader
          eyebrow={t("navTeaching")}
          title={t("lectures")}
          description={t("lecturesDescription")}
          actions={
            <Link className="btn btn-primary" href={`/${role}/lectures/new`}>
              <Plus size={16} aria-hidden />
              {t("newLecture")}
            </Link>
          }
        />
      );
      content = (
        <Card flush>
          <LectureList
            lectures={(lectures || []) as Lecture[]}
            courses={courseLite}
            role={role}
            timezone={tz}
            footer={pagination(count || 0)}
          />
        </Card>
      );
    }
  } else if (["attendance", "reports"].includes(section) && !id) {
    const report = await reportData(
      new URLSearchParams(
        Object.entries(query).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      ),
    );
    const { data: students } =
      role === "student"
        ? { data: [] as { id: string; full_name: string }[] }
        : await db.from("profiles").select("id,full_name").eq("role", "student").limit(1000);
    if (role === "student" && section === "attendance") {
      header = (
        <PageHeader eyebrow={t("navLearning")} title={t("attendanceHistory")} description={t("attendanceHistoryDescription")} />
      );
    }
    content = (
      <div className="stack">
        <div className="sr-only">
          <Realtime />
        </div>
        <ReportView
          summary={report.summary}
          rows={report.rows.map((r) => ({
            name: r.profiles?.full_name || "",
            student: r.profiles?.university_id || "",
            course: r.lecture_sessions?.courses?.name || "",
            lecture: r.lecture_sessions?.title || "",
            time: date(r.recorded_at),
            status: r.status,
          }))}
          count={report.count}
          page={report.page}
          courses={courses}
          students={(students || []).map((s) => ({ id: s.id, name: s.full_name }))}
          departments={role === "student" ? [] : departments}
        />
        {role !== "student" && (
          <ManageForm
            resource="adjustments"
            description={t("adjustmentsHint")}
            fields={[
              {
                key: "record_id",
                options: report.rows.map((r) => ({
                  value: r.id,
                  label: `${r.profiles?.full_name} · ${r.lecture_sessions?.title}`,
                })),
              },
              {
                key: "status",
                options: ["present", "late", "absent", "excused"].map((s) => ({
                  value: s,
                  label: t(s),
                })),
              },
              { key: "reason" },
            ]}
          />
        )}
      </div>
    );
  } else if ((section === "profile" || section === "settings") && !id) {
    content = (
      <div className="stack">
        <Card flush>
          <div className="settings-section">
            <div>
              <h2>{t("account")}</h2>
              <p>{t("accountHint")}</p>
            </div>
            <div className="stack">
              <div className="profile-hero">
                <Avatar name={profile.full_name} size="lg" />
                <div style={{ minWidth: 0 }}>
                  <strong className="truncate" style={{ display: "block" }}>
                    {profile.full_name}
                  </strong>
                  <span className="text-sm muted">
                    {t(profile.role)} · {profile.email}
                  </span>
                </div>
              </div>
              <dl className="kv">
                <div>
                  <dt>{t("university_id")}</dt>
                  <dd>{profile.university_id || "—"}</dd>
                </div>
                <div>
                  <dt>{t("department_id")}</dt>
                  <dd>{nameOf(departments, profile.department_id) || "—"}</dd>
                </div>
                {role === "student" && (
                  <div>
                    <dt>{t("academic_level_id")}</dt>
                    <dd>{nameOf(levels, profile.academic_level_id) || "—"}</dd>
                  </div>
                )}
                <div>
                  <dt>{t("timezone")}</dt>
                  <dd>{tz}</dd>
                </div>
              </dl>
            </div>
          </div>
          {role === "student" && !profile.university_id && (
            <div className="settings-section">
              <div>
                <h2>{t("addUniversityId")}</h2>
                <p>{t("addUniversityIdHint")}</p>
              </div>
              <ManageForm resource="my_university_id" bare fields={[{ key: "university_id" }]} />
            </div>
          )}
          <div className="settings-section">
            <div>
              <h2>{t("profileDetails")}</h2>
              <p>{t("profileDetailsHint")}</p>
            </div>
            <ManageForm
              resource="profile"
              bare
              defaults={{ full_name: profile.full_name, locale: profile.locale }}
              fields={[
                { key: "full_name" },
                {
                  key: "locale",
                  options: [
                    { value: "en", label: "English" },
                    { value: "ar", label: "العربية" },
                  ],
                },
              ]}
            />
          </div>
          <div className="settings-section">
            <div>
              <h2>{t("settingsPersonalTitle")}</h2>
              <p>{t("appearanceHint")}</p>
            </div>
            <div>
              <Preferences />
            </div>
          </div>
        </Card>
        {role === "admin" && (
          <ManageForm
            resource="system_settings"
            title={t("systemSettings")}
            defaults={{
              university_name: settings.university_name,
              timezone: settings.timezone,
              qr_ttl_seconds: settings.qr_ttl_seconds,
              allowed_email_domains: settings.allowed_email_domains.join(","),
            }}
            fields={[
              { key: "university_name" },
              { key: "timezone" },
              { key: "qr_ttl_seconds", type: "number" },
              { key: "allowed_email_domains" },
            ]}
          />
        )}
        <p className="note">{t("policy")}</p>
      </div>
    );
  } else if (role === "admin" && !id) {
    if (section === "departments") {
      content = (
        <div className="stack">
          {[
            { resource: "departments", rows: departments, fields: [{ key: "name" }] },
            { resource: "academic_levels", rows: levels, fields: [{ key: "name" }] },
            {
              resource: "academic_terms",
              rows: terms,
              fields: [{ key: "name" }, { key: "academic_year" }],
            },
          ].map((group) => (
            <section className="stack-sm" key={group.resource}>
              <h2 className="section-title">{t(group.resource)}</h2>
              <div className="grid grid-3">
                <Card flush>
                  <DataTable
                    rows={group.rows.map((r) => ({ name: r.name }))}
                    columns={[{ key: "name", label: "name" }]}
                  />
                </Card>
                <ManageForm resource={group.resource} title={t("addRecord")} fields={group.fields} />
                <EditRecord
                  resource={group.resource}
                  rows={group.rows.map((r) => ({ ...r, name: r.name_ar }))}
                  fields={group.fields}
                />
              </div>
            </section>
          ))}
        </div>
      );
    } else if (section === "doctors" || section === "students") {
      const {
        data: people,
        error,
        count,
      } = await db
        .from("profiles")
        .select("*", { count: "exact" })
        .eq("role", section === "doctors" ? "doctor" : "student")
        .order("full_name")
        .range(page * 25, page * 25 + 24);
      if (error) throw new Error("SERVER_ERROR");
      content = (
        <div className="stack">
          <Card flush>
            <DataTable
              rows={(people || []).map((p) => ({
                name: p.full_name,
                university_id: p.university_id,
                email: p.email,
                role: p.role,
              }))}
              columns={[
                { key: "name", label: "name" },
                { key: "university_id", label: "university_id" },
                { key: "email", label: "email" },
                { key: "role", label: "role" },
              ]}
              footer={pagination(count || 0)}
            />
          </Card>
          <div className="grid grid-2">
            <ManageForm
              resource="roles"
              description={t("rolesHint")}
              fields={[
                {
                  key: "user_id",
                  options: (people || [])
                    .filter((p) => p.id !== auth.user.id)
                    .map((p) => ({ value: p.id, label: `${p.full_name} · ${p.university_id}` })),
                },
                {
                  key: "role",
                  options: ["student", "doctor", "admin"].map((r) => ({ value: r, label: t(r) })),
                },
              ]}
            />
            {section === "doctors" && (
              <ManageForm
                resource="doctor_course_assignments"
                fields={[
                  {
                    key: "doctor_id",
                    options: (people || []).map((p) => ({ value: p.id, label: p.full_name })),
                  },
                  courseField,
                ]}
              />
            )}
          </div>
        </div>
      );
    } else if (section === "enrollments") {
      const [students, enrollments] = await Promise.all([
        db.from("profiles").select("id,full_name,university_id").eq("role", "student").limit(1000),
        db
          .from("course_enrollments")
          .select("*,profiles(full_name,university_id),courses(name)", { count: "exact" })
          .order("created_at", { ascending: false })
          .range(page * 25, page * 25 + 24),
      ]);
      if (students.error || enrollments.error) throw new Error("SERVER_ERROR");
      content = (
        <div className="stack">
          <Card flush>
            <DataTable
              rows={
                (enrollments.data || []).map((e) => ({
                  name: e.profiles?.full_name,
                  university_id: e.profiles?.university_id,
                  course: e.courses?.name,
                  approved: t(e.approved ? "yes" : "no"),
                })) as TableRow[]
              }
              columns={[
                { key: "name", label: "name" },
                { key: "university_id", label: "university_id" },
                { key: "course", label: "course_id" },
                { key: "approved", label: "approved" },
              ]}
              footer={pagination(enrollments.count || 0)}
            />
          </Card>
          <div className="grid grid-2">
            <ManageForm
              resource="course_enrollments"
              description={t("enrollmentFormHint")}
              fields={[
                {
                  key: "student_id",
                  options: (students.data || []).map((p) => ({
                    value: p.id,
                    label: `${p.full_name} · ${p.university_id}`,
                  })),
                },
                courseField,
                {
                  key: "approved",
                  options: [
                    { value: "true", label: t("yes") },
                    { value: "false", label: t("no") },
                  ],
                },
              ]}
              defaults={{ approved: "true" }}
            />
            <EnrollmentImport />
          </div>
        </div>
      );
    } else if (section === "audit-logs") {
      const {
        data: logs,
        error,
        count,
      } = await db
        .from("audit_logs")
        .select("id,actor_id,action,resource,created_at", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(page * 25, page * 25 + 24);
      if (error) throw new Error("SERVER_ERROR");
      content = (
        <Card flush>
          <DataTable
            rows={(logs || []).map((l) => ({
              name: `${l.action} · ${l.resource}`,
              actor: l.actor_id,
              time: date(l.created_at),
            }))}
            columns={[
              { key: "name", label: "name" },
              { key: "actor", label: "user_id" },
              { key: "time", label: "recorded_at" },
            ]}
            footer={pagination(count || 0)}
          />
        </Card>
      );
    } else notFound();
  } else notFound();
  const copy = SECTION_COPY[section];
  if (header === undefined || (header === null && section !== "dashboard" && !(section === "lectures" && path[2] === "qr"))) {
    // Students see their learning view of "courses", not the lecturer's teaching copy.
    const studentCourses = role === "student" && section === "courses";
    header = copy ? (
      <PageHeader
        eyebrow={role === "student" && (studentCourses || section === "schedule") ? t("navLearning") : copy.eyebrow ? t(copy.eyebrow) : undefined}
        title={t(role === "admin" && section === "courses" ? "coursesAll" : copy.title)}
        description={
          studentCourses ? t("studentCoursesDescription") : copy.description ? t(copy.description) : undefined
        }
      />
    ) : null;
  }
  return (
    <Shell profile={profile}>
      {header}
      {section === "dashboard" && query.verified === "1" && (
        <div style={{ marginBottom: 16 }}>
          <Alert tone="success" icon={CheckCircle2} title={t("emailVerifiedTitle")}>
            {t("emailVerifiedBody")}
          </Alert>
        </div>
      )}
      {content}
    </Shell>
  );
}
