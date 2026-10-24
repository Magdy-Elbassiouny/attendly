"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { CalendarDays, ChevronLeft, ChevronRight, Clock, MapPin, Repeat } from "lucide-react";
import { Card, EmptyState } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/controls";
import { addDays, addMonths, monthGrid, startOfWeek, zoned } from "@/lib/schedule";
import { SeriesDialog } from "./series-dialog";

export interface ScheduleItem {
  id: string;
  course_id: string;
  course_code: string;
  course_name: string;
  title: string;
  scheduled_at: string;
  duration_minutes: number;
  state: "scheduled" | "active" | "closed" | "cancelled";
  room: string | null;
  recurring: boolean;
  /** Students only: their recorded status for this lecture, if any. */
  attendance?: string | null;
  lecturers?: string;
}

type View = "week" | "month" | "list";

/**
 * Timetable for lecturers and students: week, month and list views over real lectures, placed on
 * days in the university timezone. Navigation uses the URL (?view=&date=) so views are shareable.
 */
export function ScheduleView({
  items,
  view,
  anchor,
  today,
  timezone,
  role,
  courses,
}: {
  items: ScheduleItem[];
  view: View;
  anchor: string;
  today: string;
  timezone: string;
  role: "doctor" | "assistant" | "student" | "admin";
  courses: { id: string; code: string; name: string }[];
}) {
  const t = useTranslations();
  const locale = useLocale();
  const [course, setCourse] = useState("");
  const shown = useMemo(() => items.filter((i) => !course || i.course_id === course), [items, course]);

  const byDay = useMemo(() => {
    const map = new Map<string, (ScheduleItem & { day: string; time: string; end: string })[]>();
    for (const i of shown) {
      const z = zoned(i.scheduled_at, timezone);
      const end = zoned(new Date(new Date(i.scheduled_at).getTime() + i.duration_minutes * 60_000), timezone).time;
      const list = map.get(z.date) || [];
      list.push({ ...i, day: z.date, time: z.time, end });
      map.set(z.date, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.time.localeCompare(b.time));
    return map;
  }, [shown, timezone]);

  const dayName = (day: string, style: "short" | "long" = "short") =>
    new Intl.DateTimeFormat(locale, { weekday: style, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  const dayLabel = (day: string) =>
    new Intl.DateTimeFormat(`${locale}-u-nu-latn`, { day: "numeric", month: "short", timeZone: "UTC" }).format(
      new Date(`${day}T12:00:00Z`),
    );
  const monthLabel = new Intl.DateTimeFormat(`${locale}-u-nu-latn`, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${anchor.slice(0, 7)}-15T12:00:00Z`),
  );
  const href = (v: View, date: string) => `?view=${v}&date=${date}`;
  const prev = view === "month" ? addMonths(anchor, -1) : addDays(anchor, -7);
  const next = view === "month" ? addMonths(anchor, 1) : addDays(anchor, 7);
  const lectureHref = (i: ScheduleItem) =>
    role === "student" ? `/student/courses/${i.course_id}` : `/${role}/lectures/${i.id}`;

  const weekStart = startOfWeek(anchor);
  const weekDays = Array.from({ length: 7 }, (_, n) => addDays(weekStart, n));
  const rangeTitle =
    view === "month" ? monthLabel : view === "week" ? `${dayLabel(weekDays[0])} – ${dayLabel(weekDays[6])}` : t("allLectures");

  const card = (i: ScheduleItem & { time: string; end: string }) => (
    <Link key={i.id} href={lectureHref(i)} className={`schedule-card state-${i.state}`}>
      <span className="schedule-card-time num" dir="ltr">
        <Clock size={12} aria-hidden /> {i.time}–{i.end}
      </span>
      <strong className="schedule-card-title">{i.course_code} · {i.title}</strong>
      {i.room && (
        <span className="schedule-card-meta">
          <MapPin size={12} aria-hidden /> {i.room}
        </span>
      )}
      {i.lecturers && <span className="schedule-card-meta">{i.lecturers}</span>}
      <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <StatusBadge status={i.state} live={i.state === "active"} />
        {i.attendance && <StatusBadge status={i.attendance} />}
        {i.recurring && (
          <span className="badge badge-neutral" title={t("recurringLecture")}>
            <Repeat size={11} aria-hidden /> {t("weeklyBadge")}
          </span>
        )}
      </span>
    </Link>
  );

  const listSections = (() => {
    const all = [...byDay.values()].flat().sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
    return [
      { key: "todayLectures", items: all.filter((i) => i.day === today && i.state !== "cancelled") },
      { key: "upcomingLectures", items: all.filter((i) => i.day > today && i.state === "scheduled") },
      { key: "completedLectures", items: all.filter((i) => i.state === "closed").reverse() },
      { key: "cancelledLectures", items: all.filter((i) => i.state === "cancelled").reverse() },
    ];
  })();

  return (
    <div className="stack">
      <div className="schedule-toolbar">
        <div className="segmented" role="group" aria-label={t("calendarView")}>
          {(["week", "month", "list"] as View[]).map((v) => (
            <Link key={v} href={href(v, anchor)} aria-current={view === v ? "true" : undefined}>
              {t(`view_${v}`)}
            </Link>
          ))}
        </div>
        {view !== "list" && (
          <div className="row" style={{ gap: 6 }}>
            <Link className="btn btn-outline btn-sm btn-icon-sm" href={href(view, prev)} aria-label={t("previous")}>
              <ChevronLeft size={16} className="flip-rtl" aria-hidden />
            </Link>
            <Link className="btn btn-outline btn-sm" href={href(view, today)}>
              {t("todayShort")}
            </Link>
            <Link className="btn btn-outline btn-sm btn-icon-sm" href={href(view, next)} aria-label={t("next")}>
              <ChevronRight size={16} className="flip-rtl" aria-hidden />
            </Link>
            <strong className="schedule-range">{rangeTitle}</strong>
          </div>
        )}
        <div className="row grow" style={{ gap: 8, justifyContent: "flex-end" }}>
          <select className="select schedule-filter" value={course} onChange={(e) => setCourse(e.target.value)} aria-label={t("course_id")}>
            <option value="">{t("allCourses")}</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.name}
              </option>
            ))}
          </select>
          {(role === "doctor" || role === "assistant") && courses.length > 0 && (
            <SeriesDialog courses={courses} today={today} assistant={role === "assistant"} />
          )}
        </div>
      </div>

      {view === "week" && (
        <div className="schedule-week">
          {weekDays.map((day) => {
            const list = byDay.get(day) || [];
            return (
              <section key={day} className={`schedule-day ${day === today ? "is-today" : ""}`} aria-label={`${dayName(day, "long")} ${dayLabel(day)}`}>
                <header>
                  <span>{dayName(day)}</span>
                  <strong className="num">{dayLabel(day)}</strong>
                </header>
                {list.length ? list.map(card) : <span className="schedule-empty">—</span>}
              </section>
            );
          })}
        </div>
      )}

      {view === "month" && (
        <Card flush>
          <div className="schedule-month" role="grid" aria-label={monthLabel}>
            {monthGrid(anchor)
              .slice(0, 7)
              .map((d) => (
                <div key={`h-${d}`} className="schedule-month-head" role="columnheader">
                  {dayName(d)}
                </div>
              ))}
            {monthGrid(anchor).map((day) => {
              const list = byDay.get(day) || [];
              const out = day.slice(0, 7) !== anchor.slice(0, 7);
              return (
                <Link
                  key={day}
                  role="gridcell"
                  href={href("week", day)}
                  className={`schedule-month-cell ${out ? "is-out" : ""} ${day === today ? "is-today" : ""}`}
                  aria-label={`${dayLabel(day)}: ${list.length}`}
                >
                  <span className="num">{Number(day.slice(8))}</span>
                  {list.slice(0, 3).map((i) => (
                    <span key={i.id} className={`schedule-chip state-${i.state}`} dir="ltr">
                      {i.time} {i.course_code}
                    </span>
                  ))}
                  {list.length > 3 && <span className="schedule-more">+{list.length - 3}</span>}
                  {list.length > 0 && <span className="schedule-dot" aria-hidden />}
                </Link>
              );
            })}
          </div>
        </Card>
      )}

      {view === "list" &&
        (listSections.every((s) => !s.items.length) ? (
          <Card>
            <EmptyState icon={CalendarDays} title={t("noLecturesScheduled")} description={t(role === "student" ? "noLecturesStudentHint" : "noLecturesDoctorHint")} />
          </Card>
        ) : (
          listSections.map(
            (s) =>
              s.items.length > 0 && (
                <Card key={s.key} title={t(s.key)} action={<span className="badge badge-neutral num">{s.items.length}</span>}>
                  <div className="schedule-list">
                    {s.items.map((i) => (
                      <div key={i.id} className="schedule-list-row">
                        <span className="schedule-list-day">
                          <span>{dayName(i.day)}</span>
                          <strong className="num">{dayLabel(i.day)}</strong>
                        </span>
                        {card(i)}
                      </div>
                    ))}
                  </div>
                </Card>
              ),
          )
        ))}

      {view !== "list" && shown.length === 0 && (
        <p className="note">{t(role === "student" ? "noLecturesStudentHint" : "noLecturesDoctorHint")}</p>
      )}
    </div>
  );
}
