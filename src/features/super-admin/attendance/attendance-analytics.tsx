"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, BookOpen, CheckCircle2, Clock, HelpCircle, School, TrendingUp, XCircle } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ResourceTable, type Column } from "@/components/data-table";
import { Alert, Card, EmptyState, PageHeader, Progress, StatCard, rateTone } from "@/components/ui/primitives";
import { ChartTooltip, axisProps, chartMargin, gridProps, useReducedMotion } from "@/components/ui/chart";
import { formatNumber } from "@/lib/format";

export interface DepartmentRate {
  id: string;
  name: string;
  total_records: number;
  attendance_rate: number;
  present_count: number;
  late_count: number;
  absent_count: number;
}

export interface CourseRate {
  id: string;
  code: string;
  name: string;
  department_name: string;
  total_lectures: number;
  attended_count: number;
  absent_count: number;
  attendance_rate: number | null;
}

export interface LowAttendanceStudent {
  id: string;
  full_name: string;
  university_id: string;
  department_name: string;
  attended_count: number;
  absent_count: number;
  attendance_rate: number;
}

type Tab = "departments" | "courses" | "low_attendance";

function RateCell({ rate, threshold, label }: { rate: number | null; threshold: number; label: string }) {
  if (rate === null) return <span className="subtle">—</span>;
  return (
    <div className="row row-nowrap" style={{ gap: 8, minWidth: 120 }}>
      <Progress value={rate} tone={rateTone(rate, threshold)} label={label} />
      <span className="num text-sm strong">{rate}%</span>
    </div>
  );
}

export function AttendanceAnalytics({
  overallRate,
  totals,
  departmentRates,
  courseRates,
  lowStudents,
  threshold,
}: {
  overallRate: number;
  totals: { present: number; late: number; absent: number; excused: number };
  departmentRates: DepartmentRate[];
  courseRates: CourseRate[];
  lowStudents: LowAttendanceStudent[];
  threshold: number;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const reduced = useReducedMotion();
  const [activeTab, setActiveTab] = useState<Tab>("departments");
  const n = (v: number) => formatNumber(v, locale);
  const hasRecords = totals.present + totals.late + totals.absent + totals.excused > 0;
  const deptWithData = departmentRates.filter((d) => d.total_records > 0);

  const deptColumns: Column<DepartmentRate>[] = [
    { id: "name", header: t("department_id"), lead: true, sortValue: (d) => d.name, cell: (d) => <strong className="strong">{d.name}</strong> },
    { id: "present", header: t("present"), label: t("present"), className: "num", sortValue: (d) => d.present_count, cell: (d) => n(d.present_count) },
    { id: "late", header: t("late"), label: t("late"), className: "num", sortValue: (d) => d.late_count, cell: (d) => n(d.late_count) },
    { id: "absent", header: t("absent"), label: t("absent"), className: "num", sortValue: (d) => d.absent_count, cell: (d) => n(d.absent_count) },
    { id: "total", header: t("records"), label: t("records"), className: "num", sortValue: (d) => d.total_records, cell: (d) => n(d.total_records) },
    {
      id: "rate",
      header: t("percentage"),
      label: t("percentage"),
      sortValue: (d) => (d.total_records ? d.attendance_rate : null),
      cell: (d) => <RateCell rate={d.total_records ? d.attendance_rate : null} threshold={threshold} label={d.name} />,
    },
  ];
  const courseColumns: Column<CourseRate>[] = [
    {
      id: "course",
      header: t("course_id"),
      lead: true,
      sortValue: (c) => c.code,
      cell: (c) => (
        <div className="cell-primary">
          <span className="code-tag">{c.code}</span>
          <div style={{ minWidth: 0 }}>
            <strong>{c.name}</strong>
            <span className="cell-sub">{c.department_name}</span>
          </div>
        </div>
      ),
    },
    { id: "lectures", header: t("closedLectures"), label: t("closedLectures"), className: "num", sortValue: (c) => c.total_lectures, cell: (c) => n(c.total_lectures) },
    { id: "attended", header: t("attended"), label: t("attended"), className: "num", sortValue: (c) => c.attended_count, cell: (c) => n(c.attended_count) },
    { id: "absent", header: t("absent"), label: t("absent"), className: "num", sortValue: (c) => c.absent_count, cell: (c) => n(c.absent_count) },
    {
      id: "rate",
      header: t("percentage"),
      label: t("percentage"),
      sortValue: (c) => c.attendance_rate,
      cell: (c) => <RateCell rate={c.attendance_rate} threshold={threshold} label={c.code} />,
    },
  ];
  const lowColumns: Column<LowAttendanceStudent>[] = [
    {
      id: "student",
      header: t("student"),
      lead: true,
      sortValue: (s) => s.full_name,
      cell: (s) => (
        <div style={{ minWidth: 0 }}>
          <strong className="strong">{s.full_name}</strong>
          <span className="cell-sub">{s.university_id} · {s.department_name}</span>
        </div>
      ),
    },
    { id: "attended", header: t("attended"), label: t("attended"), className: "num", sortValue: (s) => s.attended_count, cell: (s) => n(s.attended_count) },
    { id: "absent", header: t("absent"), label: t("absent"), className: "num", sortValue: (s) => s.absent_count, cell: (s) => n(s.absent_count) },
    {
      id: "rate",
      header: t("percentage"),
      label: t("percentage"),
      sortValue: (s) => s.attendance_rate,
      cell: (s) => <RateCell rate={s.attendance_rate} threshold={threshold} label={s.full_name} />,
    },
  ];

  const tabs: { id: Tab; label: string; icon: typeof School; count: number }[] = [
    { id: "departments", label: t("attendanceByDepartment"), icon: School, count: deptWithData.length },
    { id: "courses", label: t("comparison"), icon: BookOpen, count: courseRates.length },
    { id: "low_attendance", label: t("lowAttendanceStudents"), icon: AlertTriangle, count: lowStudents.length },
  ];

  return (
    <div className="stack">
      <PageHeader eyebrow={t("navInsights")} title={t("attendanceAnalytics")} description={t("policy")} />

      <div className="kpi-grid">
        <StatCard
          label={t("overallAttendanceRate")}
          value={hasRecords ? `${overallRate}%` : "—"}
          icon={TrendingUp}
          tone={hasRecords ? (rateTone(overallRate, threshold) ?? "neutral") : "neutral"}
          meta={hasRecords ? <Progress value={overallRate} tone={rateTone(overallRate, threshold)} label={t("overallAttendanceRate")} /> : t("noDataYet")}
        />
        <StatCard label={t("present")} value={n(totals.present)} icon={CheckCircle2} tone="success" />
        <StatCard label={t("late")} value={n(totals.late)} icon={Clock} tone="warning" />
        <StatCard label={t("absent")} value={n(totals.absent)} icon={XCircle} tone="danger" />
        <StatCard label={t("excused")} value={n(totals.excused)} icon={HelpCircle} meta={t("excusedExcluded")} />
      </div>

      <Card flush>
        <div className="tabs" role="tablist" aria-label={t("attendanceAnalytics")}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={activeTab === tab.id}
              aria-controls={`panel-${tab.id}`}
              className="tab"
              onClick={() => setActiveTab(tab.id)}
            >
              <tab.icon size={15} aria-hidden />
              {tab.label}
              <span className="count">{n(tab.count)}</span>
            </button>
          ))}
        </div>

        <div role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`}>
          {activeTab === "departments" && (
            <>
              {deptWithData.length > 0 && (
                <div className="card-body">
                  <div className="chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={deptWithData} margin={chartMargin} barSize={28}>
                        <CartesianGrid {...gridProps} />
                        <XAxis dataKey="name" {...axisProps} interval={0} tickFormatter={(v: string) => (v.length > 14 ? `${v.slice(0, 13)}…` : v)} />
                        <YAxis {...axisProps} domain={[0, 100]} unit="%" />
                        <Tooltip content={<ChartTooltip suffix="%" />} cursor={{ fill: "var(--surface-2)" }} />
                        <Bar dataKey="attendance_rate" name={t("percentage")} radius={[3, 3, 0, 0]} isAnimationActive={!reduced}>
                          {deptWithData.map((d) => (
                            <Cell
                              key={d.id}
                              fill={d.attendance_rate >= threshold ? "var(--chart-1)" : "var(--status-late)"}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
              <ResourceTable
                columns={deptColumns}
                rows={departmentRates}
                rowKey={(d) => d.id}
                hideToolbar
                empty={<EmptyState icon={School} title={t("noDepartmentsYet")} />}
              />
            </>
          )}

          {activeTab === "courses" && (
            <ResourceTable
              columns={courseColumns}
              rows={courseRates}
              rowKey={(c) => c.id}
              searchText={(c) => `${c.code} ${c.name} ${c.department_name}`}
              searchPlaceholder={t("searchCodeName")}
              empty={<EmptyState icon={BookOpen} title={t("noCoursesYet")} />}
            />
          )}

          {activeTab === "low_attendance" && (
            <>
              <div className="card-body" style={{ paddingBottom: 0 }}>
                <Alert tone="warning" icon={AlertTriangle}>
                  {t("lowAttendanceExplain", { threshold: String(threshold) })}
                </Alert>
              </div>
              <ResourceTable
                columns={lowColumns}
                rows={lowStudents}
                rowKey={(s) => s.id}
                searchText={(s) => `${s.full_name} ${s.university_id}`}
                searchPlaceholder={t("searchNameId")}
                empty={
                  <EmptyState
                    icon={CheckCircle2}
                    title={t("allStudentsMeetThreshold")}
                    description={t("allStudentsMeetThresholdHint", { threshold: String(threshold) })}
                  />
                }
              />
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
