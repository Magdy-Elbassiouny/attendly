"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  Activity,
  BookOpen,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  GraduationCap,
  Layers,
  QrCode,
  RefreshCw,
  TrendingUp,
  UserCheck,
  Users,
  BarChart3,
  PieChart as PieIcon,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SuperAdminStats } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, PageHeader, Progress, StatCard, rateTone } from "@/components/ui/primitives";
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
import { formatNumber, percent } from "@/lib/format";

export function SuperAdminDashboard({
  stats,
  days,
  timezone,
  todayCheckIns,
  doctorActivity,
}: {
  stats: SuperAdminStats;
  days: number;
  timezone: string;
  todayCheckIns: number | null;
  doctorActivity: { name: string; lectures: number }[] | null;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const reduced = useReducedMotion();
  const anim = { isAnimationActive: !reduced, animationDuration: 500 };
  const n = (v: number | null | undefined) => formatNumber(v, locale);
  const kpi = stats.kpi;

  const dist = (["present", "late", "absent", "excused"] as const).map((k) => ({
    key: k,
    name: t(k),
    value: stats.status_distribution?.[k] || 0,
    color: STATUS_COLORS[k],
  }));
  const distTotal = dist.reduce((a, d) => a + d.value, 0);
  const daily = (stats.daily || []).map((d) => ({ ...d, label: formatDateKey(d.date, locale) }));
  const monthly = (stats.monthly || []).map((m) => ({
    ...m,
    label: formatDateKey(m.month, locale, "month"),
  }));
  const registrationsByDate = new Map<string, { label: string; students: number; doctors: number }>();
  for (const r of stats.student_registrations || [])
    registrationsByDate.set(r.date, { label: formatDateKey(r.date, locale), students: r.count, doctors: 0 });
  for (const r of stats.doctor_registrations || []) {
    const e = registrationsByDate.get(r.date) || { label: formatDateKey(r.date, locale), students: 0, doctors: 0 };
    e.doctors = r.count;
    registrationsByDate.set(r.date, e);
  }
  const registrations = [...registrationsByDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, v]) => v);
  const courses = (stats.active_courses || []).filter((c) => c.sessions > 0 || c.attended > 0).slice(0, 6);
  const departments = (stats.department_attendance || []).filter((d) => d.total_records > 0);
  const maxDoctor = Math.max(1, ...(doctorActivity || []).map((d) => d.lectures));

  const activeDoctorsPct = percent(kpi.active_doctors, kpi.total_doctors);
  const enrolledPct = percent(kpi.students_in_active_courses, kpi.total_students);
  const enabledCoursesPct = percent(kpi.courses_attendance_enabled, kpi.total_courses);
  const rangeLabel = t(days === 7 ? "last7Days" : days === 90 ? "last90Days" : "last30Days");

  return (
    <div className="stack">
      <PageHeader
        eyebrow={t("super_admin")}
        title={t("platformOverview")}
        description={t("platformOverviewDescription")}
        actions={
          <>
            <nav className="segmented" aria-label={t("dateRange")}>
              {[7, 30, 90].map((d) => (
                <Link
                  key={d}
                  href={`?days=${d}`}
                  aria-current={days === d ? "true" : undefined}
                  scroll={false}
                >
                  {t(d === 7 ? "last7Days" : d === 90 ? "last90Days" : "last30Days")}
                </Link>
              ))}
            </nav>
            <Button
              variant="outline"
              size="sm"
              onClick={() => startRefresh(() => router.refresh())}
              disabled={refreshing}
            >
              <RefreshCw size={14} className={refreshing ? "spin" : undefined} aria-hidden />
              {t(refreshing ? "refreshing" : "refresh")}
            </Button>
          </>
        }
      />

      <section aria-labelledby="kpi-heading" className="stack-sm">
        <h2 id="kpi-heading" className="sr-only">
          {t("keyMetrics")}
        </h2>
        <div className="kpi-grid">
          <StatCard
            label={t("totalRegisteredDoctors")}
            value={n(kpi.total_doctors)}
            icon={GraduationCap}
            tone="primary"
            href="/super-admin/doctors"
            meta={t("lecturerAccounts")}
          />
          <StatCard
            label={t("activeDoctors")}
            value={n(kpi.active_doctors)}
            icon={UserCheck}
            meta={
              activeDoctorsPct === null ? (
                t("noDataYet")
              ) : (
                <>
                  <Progress value={activeDoctorsPct} label={t("activeDoctors")} />
                  <span className="num">{activeDoctorsPct}%</span>
                </>
              )
            }
          />
          <StatCard
            label={t("totalRegisteredStudents")}
            value={n(kpi.total_students)}
            icon={Users}
            tone="primary"
            href="/super-admin/students"
            meta={t("studentAccounts")}
          />
          <StatCard
            label={t("studentsInActiveCourses")}
            value={n(kpi.students_in_active_courses)}
            icon={ClipboardCheck}
            meta={
              enrolledPct === null ? (
                t("noDataYet")
              ) : (
                <>
                  <Progress value={enrolledPct} label={t("studentsInActiveCourses")} />
                  <span className="num">{enrolledPct}%</span>
                </>
              )
            }
          />
          <StatCard
            label={t("totalCourses")}
            value={n(kpi.total_courses)}
            icon={BookOpen}
            tone="primary"
            href="/super-admin/courses"
            meta={t("inCatalog")}
          />
          <StatCard
            label={t("coursesWithAttendance")}
            value={n(kpi.courses_attendance_enabled)}
            icon={Layers}
            meta={
              enabledCoursesPct === null ? (
                t("noDataYet")
              ) : (
                <>
                  <Progress value={enabledCoursesPct} label={t("coursesWithAttendance")} />
                  <span className="num">{enabledCoursesPct}%</span>
                </>
              )
            }
          />
          <StatCard
            label={t("totalLectures")}
            value={n(kpi.total_lectures)}
            icon={CalendarDays}
            tone="primary"
            href="/super-admin/lectures"
            meta={t("scheduledToday", { count: n(kpi.today_lectures) })}
          />
          <StatCard
            label={t("activeQrSessions")}
            value={n(kpi.active_qr_sessions)}
            icon={QrCode}
            tone={kpi.active_qr_sessions > 0 ? "success" : "neutral"}
            href="/super-admin/qr-sessions"
            meta={
              kpi.active_qr_sessions > 0 ? (
                <span className="badge badge-success badge-live">{t("acceptingCheckIns")}</span>
              ) : (
                t("noLiveSessions")
              )
            }
          />
          <StatCard
            label={t("todayAttendance")}
            value={todayCheckIns === null ? "—" : n(todayCheckIns)}
            icon={Activity}
            meta={todayCheckIns === null ? t("unavailable") : t("checkInsSinceMidnight", { tz: timezone })}
          />
          <StatCard
            label={t("overallAttendanceRate")}
            value={
              kpi.total_attendance_records > 0 ? (
                <>
                  {kpi.overall_attendance_rate}
                  <small>%</small>
                </>
              ) : (
                "—"
              )
            }
            icon={TrendingUp}
            tone={kpi.total_attendance_records > 0 ? (rateTone(kpi.overall_attendance_rate) ?? "neutral") : "neutral"}
            meta={t("closedLecturesOnly")}
          />
        </div>
      </section>

      <div className="grid grid-3">
        <Card
          className="span-2"
          title={t("attendanceTrends")}
          description={`${t("dailyCheckInsByStatus")} · ${rangeLabel}`}
          action={
            <ChartLegend
              items={(["present", "late", "absent"] as const).map((k) => ({
                label: t(k),
                color: STATUS_COLORS[k],
              }))}
            />
          }
        >
          {daily.length ? (
            <div className="chart chart-lg">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={daily} margin={chartMargin} barCategoryGap="28%">
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} minTickGap={16} />
                  <YAxis {...axisProps} allowDecimals={false} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--surface-2)" }} />
                  <Bar dataKey="present" name={t("present")} stackId="a" fill={STATUS_COLORS.present} {...anim} />
                  <Bar dataKey="late" name={t("late")} stackId="a" fill={STATUS_COLORS.late} {...anim} />
                  <Bar
                    dataKey="absent"
                    name={t("absent")}
                    stackId="a"
                    fill={STATUS_COLORS.absent}
                    radius={[3, 3, 0, 0]}
                    {...anim}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState compact icon={BarChart3} title={t("noAttendanceYet")} description={t("chartEmptyHint")} />
          )}
        </Card>

        <Card title={t("attendanceDistribution")} description={rangeLabel}>
          {distTotal > 0 ? (
            <div className="stack-sm">
              <div className="donut-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={dist.filter((d) => d.value > 0)}
                      dataKey="value"
                      nameKey="name"
                      innerRadius="68%"
                      outerRadius="92%"
                      paddingAngle={2}
                      stroke="var(--surface)"
                      strokeWidth={2}
                      {...anim}
                    >
                      {dist
                        .filter((d) => d.value > 0)
                        .map((d) => (
                          <Cell key={d.key} fill={d.color} />
                        ))}
                    </Pie>
                    <Tooltip content={<ChartTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="donut-center">
                  <strong>{n(distTotal)}</strong>
                  <span>{t("records")}</span>
                </div>
              </div>
              <ul className="legend-list">
                {dist.map((d) => (
                  <li key={d.key}>
                    <span className="legend-swatch" style={{ background: d.color }} />
                    <span>{d.name}</span>
                    <span className="num">{n(d.value)}</span>
                    <span className="pct num">{percent(d.value, distTotal) ?? 0}%</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <EmptyState compact icon={PieIcon} title={t("noAttendanceYet")} description={t("chartEmptyHint")} />
          )}
        </Card>
      </div>

      <div className="grid grid-2">
        <Card title={t("courseActivity")} description={t("courseActivityHint")}>
          {courses.length ? (
            <div className="chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={courses} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }} barSize={14}>
                  <CartesianGrid {...gridProps} vertical horizontal={false} />
                  <XAxis type="number" {...axisProps} allowDecimals={false} />
                  <YAxis type="category" dataKey="code" {...axisProps} width={84} />
                  <Tooltip
                    content={<ChartTooltip />}
                    cursor={{ fill: "var(--surface-2)" }}
                  />
                  <Bar dataKey="attended" name={t("checkIns")} fill={SERIES[0]} radius={[0, 3, 3, 0]} {...anim} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState compact icon={BookOpen} title={t("noCourseActivity")} description={t("chartEmptyHint")} />
          )}
        </Card>

        <Card title={t("doctorActivity")} description={`${t("lecturesRunPerDoctor")} · ${rangeLabel}`}>
          {doctorActivity === null ? (
            <EmptyState compact tone="danger" icon={GraduationCap} title={t("unavailable")} />
          ) : doctorActivity.length ? (
            <ol className="rank-list">
              {doctorActivity.map((d, i) => (
                <li key={`${d.name}-${i}`}>
                  <div className="rank-head">
                    <span className="truncate">{d.name}</span>
                    <strong>{t("lectureCount", { count: n(d.lectures) })}</strong>
                  </div>
                  <Progress value={(d.lectures * 100) / maxDoctor} label={d.name} />
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState compact icon={GraduationCap} title={t("noLecturesInRange")} />
          )}
        </Card>
      </div>

      <div className="grid grid-3">
        <Card
          title={t("registrationTrends")}
          description={rangeLabel}
          action={
            <ChartLegend
              items={[
                { label: t("students"), color: SERIES[0] },
                { label: t("doctors"), color: SERIES[2] },
              ]}
            />
          }
        >
          {registrations.length ? (
            <div className="chart chart-sm">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={registrations} margin={chartMargin} barGap={2}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} minTickGap={12} />
                  <YAxis {...axisProps} allowDecimals={false} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--surface-2)" }} />
                  <Bar dataKey="students" name={t("students")} fill={SERIES[0]} radius={[3, 3, 0, 0]} {...anim} />
                  <Bar dataKey="doctors" name={t("doctors")} fill={SERIES[2]} radius={[3, 3, 0, 0]} {...anim} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState compact icon={Users} title={t("noRegistrationsInRange")} />
          )}
        </Card>

        <Card title={t("monthlyAttendanceTrends")} description={t("last12Months")}>
          {monthly.length ? (
            <div className="chart chart-sm">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthly} margin={chartMargin}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} />
                  <YAxis {...axisProps} domain={[0, 100]} unit="%" />
                  <Tooltip content={<ChartTooltip suffix="%" />} />
                  <Line
                    type="monotone"
                    dataKey="rate"
                    name={t("percentage")}
                    stroke={SERIES[0]}
                    strokeWidth={2}
                    dot={{ r: 3, fill: "var(--surface)", strokeWidth: 2 }}
                    activeDot={{ r: 5 }}
                    {...anim}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState compact icon={TrendingUp} title={t("noAttendanceYet")} />
          )}
        </Card>

        <Card title={t("attendanceByDepartment")} description={t("closedLecturesOnly")}>
          {departments.length ? (
            <ol className="rank-list">
              {departments.slice(0, 6).map((d) => (
                <li key={d.id}>
                  <div className="rank-head">
                    <span className="truncate">{d.name}</span>
                    <strong>{d.attendance_rate}%</strong>
                  </div>
                  <Progress value={d.attendance_rate} tone={rateTone(d.attendance_rate)} label={d.name} />
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState compact icon={Layers} title={t("noAttendanceYet")} />
          )}
        </Card>
      </div>

      <Card flush title={t("quickAccess")} description={t("quickAccessHint")}>
        <ul className="link-list">
          {[
            { href: "/super-admin/qr-sessions", icon: QrCode, label: t("qrSessions"), value: kpi.active_qr_sessions },
            { href: "/super-admin/lectures", icon: CalendarDays, label: t("lectureMonitoring"), value: kpi.total_lectures },
            { href: "/super-admin/attendance", icon: TrendingUp, label: t("attendanceAnalytics"), value: null },
            { href: "/super-admin/reports", icon: BarChart3, label: t("reportsCenter"), value: null },
          ].map((l) => (
            <li key={l.href}>
              <Link href={l.href}>
                <span className="link-icon" aria-hidden>
                  <l.icon size={15} />
                </span>
                <span className="grow">{l.label}</span>
                {l.value !== null && <span className="badge badge-neutral num">{n(l.value)}</span>}
                <ChevronRight size={15} className="muted flip-rtl" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
