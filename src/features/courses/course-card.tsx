"use client";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, BookOpen, Plus } from "lucide-react";
import { Progress, rateTone } from "@/components/ui/primitives";
import { formatDateTime, formatNumber } from "@/lib/format";
import { AttendanceSwitch } from "./attendance-switch";

export interface CourseSummary {
  id: string;
  code: string;
  name: string;
  department?: string | null;
  students: number | null;
  rate: number | null;
  /** Section attendance, shown apart from the lecture rate. */
  sectionRate?: number | null;
  lastLecture: { title: string; scheduled_at: string } | null;
  lectureCount: number;
  attendanceOpen?: boolean;
}

/** Course overview card: identity, roster size, attendance, last lecture, quick actions. */
export function CourseCard({
  course,
  role,
  timezone,
  basePath = "",
}: {
  course: CourseSummary;
  role: string;
  timezone: string;
  basePath?: string;
}) {
  const t = useTranslations(),
    locale = useLocale();
  const base = `${basePath}/${role}`;
  const student = role === "student";
  return (
    <article className="card card-interactive course-card">
      <div className="course-card-head">
        <div style={{ minWidth: 0 }}>
          <span className="course-code">{course.code}</span>
          <h3>
            <Link href={`${base}/courses/${course.id}`}>{course.name}</Link>
          </h3>
          {course.department && <p className="text-xs muted">{course.department}</p>}
          {student && course.attendanceOpen !== undefined && (
            <span
              className={`badge badge-dot ${course.attendanceOpen ? "badge-success" : "badge-neutral"}`}
              style={{ marginTop: 6 }}
            >
              {course.attendanceOpen ? t("attendanceOpen") : t("attendanceClosed")}
            </span>
          )}
        </div>
        <span className="stat-icon" aria-hidden>
          <BookOpen size={16} />
        </span>
      </div>
      <dl className="course-stats" style={student ? { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" } : undefined}>
        {!student && (
          <div>
            <dt>{t("students")}</dt>
            <dd>{formatNumber(course.students, locale)}</dd>
          </div>
        )}
        <div>
          <dt>{t(role === "assistant" ? "sectionRate" : "lectureRate")}</dt>
          <dd>{course.rate === null ? "—" : `${course.rate}%`}</dd>
        </div>
        <div>
          <dt>{t("lectures")}</dt>
          <dd>{formatNumber(course.lectureCount, locale)}</dd>
        </div>
      </dl>
      {course.rate !== null && <Progress value={course.rate} tone={rateTone(course.rate)} label={t("percentage")} />}
      {course.sectionRate != null && (
        <p className="text-xs muted">
          {t("sectionRate")}: <strong className="num">{course.sectionRate}%</strong>
        </p>
      )}
      <p className="text-xs muted truncate">
        {course.lastLecture
          ? t("lastLectureOn", {
              title: course.lastLecture.title,
              date: formatDateTime(course.lastLecture.scheduled_at, locale, timezone, { dateStyle: "medium" }),
            })
          : t("noLecturesYet")}
      </p>
      <div className="course-card-foot">
        <Link className="text-link" href={`${base}/courses/${course.id}`}>
          {t("viewCourse")}
          <ArrowRight size={14} className="flip-rtl" aria-hidden />
        </Link>
        {role === "doctor" && course.attendanceOpen !== undefined && (
          <AttendanceSwitch courseId={course.id} enabled={course.attendanceOpen} />
        )}
        {(role === "doctor" || role === "assistant") && (
          <Link className="btn btn-outline btn-sm" href={`${base}/lectures/new?course=${course.id}`}>
            <Plus size={14} aria-hidden />
            {t(role === "assistant" ? "newSection" : "newLecture")}
          </Link>
        )}
      </div>
    </article>
  );
}
