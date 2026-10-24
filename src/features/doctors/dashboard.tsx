"use client";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  Activity,
  ArrowRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  PlayCircle,
  Plus,
  QrCode,
  Radio,
  ScanLine,
  TrendingUp,
  UserX,
  BarChart3,
  PieChart as PieIcon,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Lecture, Profile } from "@/types/domain";
import { Button } from "@/components/ui/button";
import {
  Avatar,
  Card,
  DateTile,
  EmptyState,
  PageHeader,
  Progress,
  StatCard,
  rateTone,
} from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/controls";
import {
  ChartLegend,
  ChartTooltip,
  SERIES,
  STATUS_COLORS,
  axisProps,
  chartMargin,
  formatDateKey,
  gridProps,
  useReducedMotion,
} from "@/components/ui/chart";
import { formatDateTime, formatNumber, percent } from "@/lib/format";

export interface Stats {
  courses: number;
  students: number;
  lectures: number;
  today: number;
  active: number;
  totals: {
    present: number;
    late: number;
    absent: number;
    excused: number;
    percentage: number | null;
    /** Lectures and sections are separate rates; each has to meet the minimum. */
    lecture_percentage?: number | null;
    section_percentage?: number | null;
    section_records?: number;
  };
  trend: ChartRow[];
  weekly: ChartRow[];
  comparison: ChartRow[];
  low: { name: string; percentage: number; kind?: "lecture" | "section" }[];
}
interface ChartRow {
  name: string;
  attended: number;
  absent: number;
  lecture_attended?: number;
  lecture_absent?: number;
  section_attended?: number;
  section_absent?: number;
}
export interface RecentRecord {
  id: string;
  title: string;
  course?: string;
  recorded_at: string;
  status: string;
}
type CourseLite = { id: string; code: string; name: string };

export function Dashboard(props: {
  stats: Stats;
  lectures: Lecture[];
  profile: Profile;
  timezone: string;
  basePath?: string;
  upcoming?: Lecture[];
  courses?: CourseLite[];
  recent?: RecentRecord[];
  meta?: { department?: string | null; level?: string | null };
}) {
  return props.profile.role === "student" ? <StudentDashboard {...props} /> : <DoctorDashboard {...props} />;
}

/** First name for greetings, keeping a leading title such as "Dr." or "د." with it. */
function greetingName(full: string) {
  const parts = full.trim().split(/\s+/);
  return /\.$/.test(parts[0] ?? "") && parts[1] ? `${parts[0]} ${parts[1]}` : (parts[0] ?? "");
}

function useHelpers(timezone: string) {
  const t = useTranslations();
  const locale = useLocale();
  return {
    t,
    locale,
    n: (v: number | null | undefined) => formatNumber(v, locale),
    date: (v: string, o?: Intl.DateTimeFormatOptions) => formatDateTime(v, locale, timezone, o),
  };
}

function LectureRow({
  lecture,
  course,
  href,
  action,
  timezone,
}: {
  lecture: Lecture;
  course?: CourseLite;
  href?: string;
  action?: React.ReactNode;
  timezone: string;
}) {
  const { t, locale, date } = useHelpers(timezone);
  const title = href ? (
    <Link href={href} className="strong">
      {lecture.title}
    </Link>
  ) : (
    lecture.title
  );
  return (
    <div className="lecture-row">
      <DateTile date={lecture.scheduled_at} locale={locale} timeZone={timezone} />
      <div style={{ minWidth: 0 }}>
        <h3>{title}</h3>
        <span className="text-xs muted row" style={{ gap: 6 }}>
          {course && <span className="code-tag">{course.code}</span>}
          <span className="num">{date(lecture.scheduled_at, { timeStyle: "short" })}</span>
        </span>
      </div>
      {lecture.state === "active" && lecture.paused ? (
        <StatusBadge status="paused" label={t("pausedState")} />
      ) : (
        <StatusBadge status={lecture.state} live={lecture.state === "active"} />
      )}
      <div>{action}</div>
    </div>
  );
}

function DistributionCard({ stats, title }: { stats: Stats; title: string }) {
  const { t, n } = useHelpers("UTC");
  const reduced = useReducedMotion();
  const dist = (["present", "late", "absent", "excused"] as const).map((k) => ({
    key: k,
    name: t(k),
    value: stats.totals[k] || 0,
    color: STATUS_COLORS[k],
  }));
  const total = dist.reduce((a, d) => a + d.value, 0);
  return (
    <Card title={title} description={t("closedLecturesOnly")}>
      {total ? (
        <div className="stack-sm">
          <div className="donut-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={dist.filter((d) => d.value)}
                  dataKey="value"
                  nameKey="name"
                  innerRadius="68%"
                  outerRadius="92%"
                  paddingAngle={2}
                  stroke="var(--surface)"
                  strokeWidth={2}
                  isAnimationActive={!reduced}
                >
                  {dist
                    .filter((d) => d.value)
                    .map((d) => (
                      <Cell key={d.key} fill={d.color} />
                    ))}
                </Pie>
                <Tooltip content={<ChartTooltip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="donut-center">
              <strong>{stats.totals.percentage === null ? "—" : `${stats.totals.percentage}%`}</strong>
              <span>{t("percentage")}</span>
            </div>
          </div>
          <ul className="legend-list">
            {dist.map((d) => (
              <li key={d.key}>
                <span className="legend-swatch" style={{ background: d.color }} />
                <span>{d.name}</span>
                <span className="num">{n(d.value)}</span>
                <span className="pct num">{percent(d.value, total) ?? 0}%</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <EmptyState compact icon={PieIcon} title={t("noAttendanceYet")} description={t("chartEmptyHint")} />
      )}
    </Card>
  );
}

function AttendedChart({
  title,
  description,
  data,
  labels = "name",
}: {
  title: string;
  description?: string;
  data: ChartRow[];
  labels?: "name" | "week";
}) {
  const { t, locale } = useHelpers("UTC");
  const reduced = useReducedMotion();
  const rows =
    labels === "week"
      ? [...data].reverse().map((r) => ({ ...r, name: formatDateKey(r.name, locale) }))
      : [...data].reverse();
  return (
    <Card
      title={title}
      description={description}
      action={
        <ChartLegend
          items={[
            { label: t("attended"), color: SERIES[0] },
            { label: t("absent"), color: STATUS_COLORS.absent },
          ]}
        />
      }
    >
      {rows.length ? (
        <div className="chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={chartMargin} barGap={2} barCategoryGap="24%">
              <CartesianGrid {...gridProps} />
              <XAxis
                dataKey="name"
                {...axisProps}
                minTickGap={8}
                tickFormatter={(v: string) => (v.length > 12 ? `${v.slice(0, 11)}…` : v)}
              />
              <YAxis {...axisProps} allowDecimals={false} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--surface-2)" }} />
              <Bar dataKey="attended" name={t("attended")} fill={SERIES[0]} radius={[3, 3, 0, 0]} isAnimationActive={!reduced} />
              <Bar dataKey="absent" name={t("absent")} fill={STATUS_COLORS.absent} radius={[3, 3, 0, 0]} isAnimationActive={!reduced} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <EmptyState compact icon={BarChart3} title={t("noAttendanceYet")} description={t("chartEmptyHint")} />
      )}
    </Card>
  );
}

function DoctorDashboard({
  stats,
  lectures,
  profile,
  timezone,
  basePath = "",
  upcoming = [],
  courses = [],
}: Parameters<typeof Dashboard>[0]) {
  const { t, n, date } = useHelpers(timezone);
  const role = profile.role;
  const base = `${basePath}/${role}`;
  const byId = new Map(courses.map((c) => [c.id, c]));
  const live = upcoming.filter((l) => l.state === "active");
  const nextScheduled = upcoming.find((l) => l.state === "scheduled");
  const startHref = live[0]
    ? `${base}/lectures/${live[0].id}${live[0].paused ? "" : "/qr"}`
    : nextScheduled
      ? `${base}/lectures/${nextScheduled.id}`
      : `${base}/lectures/new`;
  const assistant = role === "assistant";
  const rate = assistant ? (stats.totals.section_percentage ?? null) : (stats.totals.lecture_percentage ?? stats.totals.percentage);
  const sectionRate = !assistant && stats.totals.section_records ? (stats.totals.section_percentage ?? null) : null;
  const today = date(new Date().toISOString(), { weekday: "long", day: "numeric", month: "long" });
  return (
    <div className="stack">
      <PageHeader
        eyebrow={<span suppressHydrationWarning>{today}</span>}
        title={t("welcomeName", { name: greetingName(profile.full_name) })}
        description={t("doctorDashboardDescription")}
        actions={
          (role === "doctor" || assistant) && (
            <>
              <Button asChild variant="outline">
                <Link href={`${base}/lectures/new`}>
                  <Plus size={16} aria-hidden />
                  {t(assistant ? "newSection" : "newLecture")}
                </Link>
              </Button>
              <Button asChild>
                <Link href={startHref}>
                  <PlayCircle size={16} aria-hidden />
                  {live[0] ? t("openLiveSession") : t("startAttendanceSession")}
                </Link>
              </Button>
            </>
          )
        }
      />

      {live.length > 0 && (
        <Card flush title={t("liveNow")} description={t("liveNowHint")} action={<span className="badge badge-success badge-live">{t("live")}</span>}>
          {live.map((l) => (
            <LectureRow
              key={l.id}
              lecture={l}
              course={byId.get(l.course_id)}
              timezone={timezone}
              href={`${base}/lectures/${l.id}`}
              action={
                !l.paused && (
                  <Button asChild size="sm">
                    <Link href={`${base}/lectures/${l.id}/qr`}>
                      <QrCode size={14} aria-hidden />
                      {t("qr")}
                    </Link>
                  </Button>
                )
              }
            />
          ))}
        </Card>
      )}

      <div className="kpi-grid cols-4">
        <StatCard label={t("assignedCourses")} value={n(stats.courses)} icon={BookOpen} tone="primary" href={`${base}/courses`} meta={t("enrolledStudentsCount", { count: n(stats.students) })} />
        <StatCard label={t("today")} value={n(stats.today)} icon={CalendarDays} href={`${base}/lectures`} meta={t("lecturesTotal", { count: n(stats.lectures) })} />
        <StatCard
          label={t("activeSessions")}
          value={n(stats.active)}
          icon={Radio}
          tone={stats.active ? "success" : "neutral"}
          meta={stats.active ? <span className="badge badge-success badge-live">{t("acceptingCheckIns")}</span> : t("noLiveSessions")}
        />
        <StatCard
          label={t(assistant ? "sectionRate" : "lectureRate")}
          value={rate === null ? "—" : `${rate}%`}
          icon={TrendingUp}
          tone={rate === null ? "neutral" : (rateTone(rate) ?? "neutral")}
          meta={
            sectionRate !== null
              ? `${t("sectionRate")}: ${sectionRate}%`
              : rate === null
                ? t("noPercentage")
                : <Progress value={rate} tone={rateTone(rate)} label={t("percentage")} />
          }
        />
      </div>

      <div className="kpi-grid cols-3">
        <StatCard className="stat-card-compact" label={t("present")} value={n(stats.totals.present)} icon={CheckCircle2} tone="success" />
        <StatCard className="stat-card-compact" label={t("late")} value={n(stats.totals.late)} icon={Clock} tone="warning" />
        <StatCard className="stat-card-compact" label={t("absent")} value={n(stats.totals.absent)} icon={UserX} tone="danger" />
      </div>

      <div className="grid grid-3">
        <Card
          flush
          className="span-2"
          title={t("upcomingAndRecent")}
          action={
            <Link className="text-link" href={`${base}/lectures`}>
              {t("viewAll")}
              <ArrowRight size={14} className="flip-rtl" aria-hidden />
            </Link>
          }
        >
          {upcoming.filter((l) => l.state === "scheduled").length + lectures.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title={t("noLecturesYet")}
              description={t("noLecturesHint")}
              action={
                role === "doctor" && (
                  <Button asChild size="sm">
                    <Link href={`${base}/lectures/new`}>
                      <Plus size={14} aria-hidden />
                      {t("newLecture")}
                    </Link>
                  </Button>
                )
              }
            />
          ) : (
            [...upcoming.filter((l) => l.state === "scheduled"), ...lectures.filter((l) => l.state !== "scheduled")]
              .slice(0, 6)
              .map((l) => (
                <LectureRow
                  key={l.id}
                  lecture={l}
                  course={byId.get(l.course_id)}
                  timezone={timezone}
                  href={`${base}/lectures/${l.id}`}
                  action={
                    <Link className="text-link" href={`${base}/lectures/${l.id}`}>
                      {t("manage")}
                    </Link>
                  }
                />
              ))
          )}
        </Card>
        <DistributionCard stats={stats} title={t("distribution")} />
      </div>

      <div className="grid grid-2">
        <AttendedChart title={t("trend")} description={t("last12ClosedLectures")} data={stats.trend} />
        <AttendedChart title={t("weekly")} description={t("last8Weeks")} data={stats.weekly} labels="week" />
      </div>

      <div className="grid grid-2">
        <Card title={t("comparison")} description={t("closedLecturesOnly")}>
          {stats.comparison.some((c) => c.attended + c.absent > 0) ? (
            <ol className="rank-list">
              {stats.comparison
                .filter((c) => c.attended + c.absent > 0)
                .slice(0, 8)
                .map((c) => {
                  const r = percent(c.attended, c.attended + c.absent) ?? 0;
                  return (
                    <li key={c.name}>
                      <div className="rank-head">
                        <span className="truncate">{c.name}</span>
                        <strong>{r}%</strong>
                      </div>
                      <Progress value={r} tone={rateTone(r)} label={c.name} />
                    </li>
                  );
                })}
            </ol>
          ) : (
            <EmptyState compact icon={BookOpen} title={t("noAttendanceYet")} />
          )}
        </Card>
        <Card flush title={t("lowAttendance")} description={t("lowAttendanceHint")}>
          {stats.low.length ? (
            <ul className="list">
              {stats.low.map((p, i) => (
                <li key={`${p.name}-${i}`}>
                  <Avatar name={p.name} size="sm" />
                  <span className="grow truncate">{p.name}</span>
                  {p.kind === "section" && <span className="badge badge-info">{t("kind_section")}</span>}
                  <span className={`badge badge-dot ${p.percentage < 60 ? "badge-danger" : "badge-warning"}`}>{p.percentage}%</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact icon={CheckCircle2} title={t("noLowAttendance")} description={t("noLowAttendanceHint")} />
          )}
        </Card>
      </div>
      <p className="note">{t("policy")}</p>
    </div>
  );
}

function StudentDashboard({
  stats,
  profile,
  timezone,
  basePath = "",
  upcoming = [],
  courses = [],
  recent,
  meta,
}: Parameters<typeof Dashboard>[0]) {
  const { t, n, date } = useHelpers(timezone);
  const base = `${basePath}/student`;
  const rate = stats.totals.lecture_percentage ?? stats.totals.percentage;
  const sectionRate = stats.totals.section_records ? (stats.totals.section_percentage ?? null) : null;
  const live = upcoming.filter((l) => l.state === "active" && !l.paused);
  const byId = new Map(courses.map((c) => [c.id, c]));
  const rateByCourse = new Map(
    stats.comparison.map((c) => [c.name, percent(c.lecture_attended ?? c.attended, (c.lecture_attended ?? c.attended) + (c.lecture_absent ?? c.absent))]),
  );
  return (
    <div className="stack">
      <header className="profile-hero">
        <Avatar name={profile.full_name} size="lg" />
        <div style={{ minWidth: 0 }}>
          <span className="eyebrow">{t("welcome")}</span>
          <h1 className="truncate">{profile.full_name}</h1>
          <p className="text-sm muted truncate">
            {[profile.university_id, meta?.department, meta?.level].filter(Boolean).join(" · ")}
          </p>
        </div>
      </header>

      <section className="callout">
        <div>
          <h2>{live.length ? t("lectureLiveNow") : t("scanCard")}</h2>
          <p>{live.length ? t("lectureLiveNowHint", { title: live[0].title }) : t("scanDescription")}</p>
        </div>
        <Button asChild size="xl">
          <Link href={`${base}/scan`}>
            <ScanLine size={20} aria-hidden />
            {t("scan")}
          </Link>
        </Button>
      </section>

      <div className="grid grid-3">
        <Card title={t("myAttendance")} description={t("closedLecturesOnly")}>
          <div className="row row-nowrap" style={{ gap: 20 }}>
            <div
              className="rate-ring"
              style={
                {
                  "--value": rate ?? 0,
                  "--tone": `var(--${rateTone(rate) === "danger" ? "danger" : rateTone(rate) === "warning" ? "warning" : "primary"})`,
                } as React.CSSProperties
              }
              role="img"
              aria-label={`${t("percentage")}: ${rate === null ? t("noPercentage") : `${rate}%`}`}
            >
              <strong>{rate === null ? "—" : `${rate}%`}</strong>
            </div>
            <ul className="legend-list grow">
              {(["present", "late", "absent"] as const).map((k) => (
                <li key={k} style={{ gridTemplateColumns: "auto 1fr auto" }}>
                  <span className="legend-swatch" style={{ background: STATUS_COLORS[k] }} />
                  <span>{t(k)}</span>
                  <span className="num">{n(stats.totals[k])}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-sm" style={{ marginTop: 12 }}>
            {t("lectureRate")}: <strong className="num">{rate === null ? "—" : `${rate}%`}</strong>
            {sectionRate !== null && (
              <>
                {" · "}
                {t("sectionRate")}: <strong className="num">{`${sectionRate}%`}</strong>
              </>
            )}
          </p>
          {rate === null && <p className="note" style={{ marginTop: 12 }}>{t("noPercentageHint")}</p>}
        </Card>
        <StatCard label={t("totalCourses")} value={n(stats.courses)} icon={BookOpen} tone="primary" href={`${base}/courses`} meta={t("approvedEnrollments")} />
        <StatCard label={t("totalLectures")} value={n(stats.lectures)} icon={CalendarDays} meta={t("scheduledToday", { count: n(stats.today) })} />
      </div>

      <div className="grid grid-2">
        <Card
          flush
          title={t("enrolledCourses")}
          action={
            <Link className="text-link" href={`${base}/courses`}>
              {t("viewAll")}
              <ArrowRight size={14} className="flip-rtl" aria-hidden />
            </Link>
          }
        >
          {courses.length ? (
            <ul className="list">
              {courses.slice(0, 6).map((c) => {
                const r = rateByCourse.get(c.name) ?? null;
                return (
                  <li key={c.id}>
                    <span className="code-tag">{c.code}</span>
                    <span className="grow truncate">{c.name}</span>
                    {r === null ? (
                      <span className="text-xs subtle">—</span>
                    ) : (
                      <span className={`badge badge-dot ${r >= 75 ? "badge-success" : r >= 60 ? "badge-warning" : "badge-danger"}`}>{r}%</span>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              compact
              icon={BookOpen}
              title={t("noEnrollments")}
              description={t("enrollFromAvailable")}
              action={
                <Link className="btn btn-outline btn-sm" href={`${base}/courses`}>
                  {t("browseCourses")}
                </Link>
              }
            />
          )}
        </Card>

        <Card
          flush
          title={t("recentActivity")}
          action={
            <Link className="text-link" href={`${base}/attendance`}>
              {t("attendanceHistory")}
              <ArrowRight size={14} className="flip-rtl" aria-hidden />
            </Link>
          }
        >
          {recent?.length ? (
            <ul className="list">
              {recent.slice(0, 6).map((r) => (
                <li key={r.id}>
                  <span className={`activity-dot ${r.status}`} aria-hidden>
                    {r.status === "absent" ? <UserX size={15} /> : r.status === "late" ? <Clock size={15} /> : <CheckCircle2 size={15} />}
                  </span>
                  <span className="grow" style={{ minWidth: 0 }}>
                    <strong className="truncate" style={{ display: "block", fontWeight: 550 }}>
                      {r.title}
                    </strong>
                    <span className="text-xs muted num">
                      {[r.course, date(r.recorded_at)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <StatusBadge status={r.status} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact icon={Activity} title={t("noActivityYet")} description={t("noActivityHint")} />
          )}
        </Card>
      </div>

      {upcoming.filter((l) => l.state === "scheduled").length > 0 && (
        <Card flush title={t("upcomingLectures")}>
          {upcoming
            .filter((l) => l.state === "scheduled")
            .slice(0, 4)
            .map((l) => (
              <LectureRow key={l.id} lecture={l} course={byId.get(l.course_id)} timezone={timezone} />
            ))}
        </Card>
      )}

      <p className="note">{t("policy")}</p>
      <Link className="btn btn-primary btn-lg scan-fab" href={`${base}/scan`}>
        <ScanLine size={18} aria-hidden />
        {t("scan")}
      </Link>
    </div>
  );
}
