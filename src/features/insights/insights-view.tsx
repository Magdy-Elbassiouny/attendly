"use client";

import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertTriangle,
  BookOpen,
  CalendarX2,
  Info,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  UserRoundX,
  Users,
} from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { ResourceTable, type Column } from "@/components/data-table";
import { Alert, Card, EmptyState, PageHeader, Progress, StatCard, rateTone } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { ChartTooltip, SERIES, axisProps, chartMargin, gridProps, useReducedMotion } from "@/components/ui/chart";
import { post } from "@/lib/http-client";
import { formatDateTime, formatNumber } from "@/lib/format";

export interface InsightStudent {
  student_id: string;
  full_name: string;
  university_id: string | null;
  course_id: string;
  course_code: string;
  eligible: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  rate: number;
  recent_absent: number;
  remaining: number;
  best_possible: number;
  status: "breach" | "at_risk";
}
export interface Insights {
  generated_at: string;
  threshold: number;
  totals: { students: number; breach: number; at_risk: number; insufficient: number; cannot_reach: number; rate: number | null; eligible: number };
  students: InsightStudent[];
  courses: { id: string; code: string; name: string; lectures: number; eligible: number; rate: number | null; late_share: number | null; breaches: number; at_risk: number }[];
  weekly: { week: string; present: number; late: number; absent: number; rate: number | null }[];
  lectures: { id: string; title: string; scheduled_at: string; code: string; roster: number; absent: number; absence_rate: number }[];
  rejected: { student_id: string; full_name: string; university_id: string | null; total: number; invalid_qr: number; device: number; last_at: string }[];
  spikes: { session_id: string; title: string; code: string; scheduled_at: string; qr: number; peak: number }[];
}

/** Plain-language summary derived only from the numbers on the page (no model involved). */
export function deterministicSummary(data: Insights, t: ReturnType<typeof useTranslations>) {
  const lines: string[] = [];
  const { totals, threshold } = data;
  if (!totals.eligible) return [t("ins_sumNoData")];
  lines.push(t("ins_sumRate", { rate: String(totals.rate ?? 0), threshold: String(threshold) }));
  if (totals.breach) lines.push(t("ins_sumBreach", { count: String(totals.breach), threshold: String(threshold) }));
  if (totals.at_risk) lines.push(t("ins_sumRisk", { count: String(totals.at_risk) }));
  if (totals.cannot_reach) lines.push(t("ins_sumCannot", { count: String(totals.cannot_reach) }));
  const lowest = data.courses.find((c) => c.rate !== null && c.rate < threshold);
  if (lowest) lines.push(t("ins_sumLowestCourse", { code: lowest.code, rate: String(lowest.rate) }));
  const w = data.weekly.filter((x) => x.rate !== null);
  if (w.length >= 2) {
    const diff = (w[w.length - 1].rate ?? 0) - (w[w.length - 2].rate ?? 0);
    if (Math.abs(diff) >= 5) lines.push(t(diff > 0 ? "ins_sumTrendUp" : "ins_sumTrendDown", { points: String(Math.abs(diff)) }));
  }
  if (!totals.breach && !totals.at_risk) lines.push(t("ins_sumAllGood"));
  return lines;
}

function RateCell({ rate, threshold, label }: { rate: number | null; threshold: number; label: string }) {
  if (rate === null) return <span className="subtle">—</span>;
  return (
    <div className="row row-nowrap" style={{ gap: 8, minWidth: 120 }}>
      <Progress value={rate} tone={rateTone(rate, threshold)} label={label} />
      <span className="num text-sm strong">{rate}%</span>
    </div>
  );
}

/**
 * Attendance insights: confirmed breaches, rule-based risk prompts, patterns and (for admins)
 * review signals. Every number links back to a rule explained on the page; nothing is predicted.
 */
export function InsightsView({
  data,
  scope,
  lectureHrefBase,
  timezone,
  aiAvailable,
  header = false,
}: {
  data: Insights;
  scope: "platform" | "doctor";
  lectureHrefBase: string;
  timezone: string;
  aiAvailable: boolean;
  /** Render the page header here (for server pages without translations). */
  header?: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const reduced = useReducedMotion();
  const n = (v: number) => formatNumber(v, locale);
  const fmt = (iso: string) => formatDateTime(iso, locale, timezone, { dateStyle: "medium", timeStyle: "short" });
  const [ai, setAi] = useState<{ text: string; model: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { totals, threshold } = data;
  const summary = deterministicSummary(data, t);

  async function generate() {
    setBusy(true);
    try {
      const res = await post<{ summary: string; model: string }>("/api/insights/summary", { locale });
      setAi({ text: res.summary, model: res.model });
    } catch (e) {
      const code = e instanceof Error ? e.message : "SERVER_ERROR";
      toast.error(code === "RATE_LIMIT" ? t("ins_aiRateLimited") : t("ins_aiFailed"));
    } finally {
      setBusy(false);
    }
  }

  const studentColumns: Column<InsightStudent>[] = [
    {
      id: "student",
      header: t("student"),
      lead: true,
      sortValue: (s) => s.full_name,
      cell: (s) => (
        <div style={{ minWidth: 0 }}>
          <strong className="strong">{s.full_name}</strong>
          <span className="cell-sub">
            {s.university_id ? `${s.university_id} · ` : ""}
            {s.course_code}
          </span>
        </div>
      ),
    },
    {
      id: "status",
      header: t("status"),
      label: t("status"),
      sortValue: (s) => (s.status === "breach" ? 0 : 1),
      cell: (s) => <span className={`badge ${s.status === "breach" ? "badge-danger" : "badge-warning"}`}>{t(s.status === "breach" ? "ins_breach" : "ins_atRisk")}</span>,
    },
    { id: "rate", header: t("percentage"), label: t("percentage"), sortValue: (s) => s.rate, cell: (s) => <RateCell rate={s.rate} threshold={threshold} label={s.full_name} /> },
    {
      id: "counts",
      header: t("ins_attendedOf"),
      label: t("ins_attendedOf"),
      className: "num",
      sortValue: (s) => s.absent,
      cell: (s) => `${n(s.present + s.late)} / ${n(s.eligible)}`,
    },
    { id: "recent", header: t("ins_recentAbsent"), label: t("ins_recentAbsent"), className: "num", sortValue: (s) => s.recent_absent, cell: (s) => `${n(s.recent_absent)} / 3` },
    {
      id: "best",
      header: t("ins_bestPossible"),
      label: t("ins_bestPossible"),
      sortValue: (s) => s.best_possible,
      cell: (s) => (
        <span className={`num text-sm ${s.best_possible < threshold ? "text-danger strong" : ""}`} title={t("ins_bestPossibleHint", { remaining: String(s.remaining) })}>
          {s.best_possible}%{s.best_possible < threshold ? ` · ${t("ins_cannotReach")}` : ""}
        </span>
      ),
    },
  ];
  const courseColumns: Column<Insights["courses"][number]>[] = [
    {
      id: "course",
      header: t("course_id"),
      lead: true,
      sortValue: (c) => c.code,
      cell: (c) => (
        <div className="cell-primary">
          <span className="code-tag">{c.code}</span>
          <strong>{c.name}</strong>
        </div>
      ),
    },
    { id: "lectures", header: t("closedLectures"), label: t("closedLectures"), className: "num", sortValue: (c) => c.lectures, cell: (c) => n(c.lectures) },
    { id: "rate", header: t("percentage"), label: t("percentage"), sortValue: (c) => c.rate, cell: (c) => <RateCell rate={c.rate} threshold={threshold} label={c.code} /> },
    { id: "late", header: t("ins_lateShare"), label: t("ins_lateShare"), className: "num", sortValue: (c) => c.late_share, cell: (c) => (c.late_share === null ? "—" : `${c.late_share}%`) },
    { id: "breach", header: t("ins_breach"), label: t("ins_breach"), className: "num", sortValue: (c) => c.breaches, cell: (c) => n(c.breaches) },
    { id: "risk", header: t("ins_atRisk"), label: t("ins_atRisk"), className: "num", sortValue: (c) => c.at_risk, cell: (c) => n(c.at_risk) },
  ];

  return (
    <div className="stack">
      {header && <PageHeader eyebrow={t("navInsights")} title={t("aiInsights")} description={t("aiInsightsDescription")} />}
      <div className="kpi-grid">
        <StatCard
          label={t("overallAttendanceRate")}
          value={totals.rate === null ? "—" : `${totals.rate}%`}
          icon={TrendingUp}
          tone={totals.rate === null ? "neutral" : (rateTone(totals.rate, threshold) ?? "neutral")}
          meta={t("ins_thresholdMeta", { threshold: String(threshold) })}
        />
        <StatCard label={t("ins_breach")} value={n(totals.breach)} icon={UserRoundX} tone={totals.breach ? "danger" : "neutral"} meta={t("ins_breachMeta", { threshold: String(threshold) })} />
        <StatCard label={t("ins_atRisk")} value={n(totals.at_risk)} icon={AlertTriangle} tone={totals.at_risk ? "warning" : "neutral"} meta={t("ins_atRiskMeta")} />
        <StatCard label={t("ins_cannotReach")} value={n(totals.cannot_reach)} icon={CalendarX2} tone={totals.cannot_reach ? "danger" : "neutral"} meta={t("ins_cannotReachMeta")} />
        <StatCard label={t("ins_insufficient")} value={n(totals.insufficient)} icon={Users} meta={t("ins_insufficientMeta")} />
      </div>

      <Card
        title={t("ins_summary")}
        description={t("ins_summaryHint")}
        action={
          aiAvailable && (
            <Button variant="outline" size="sm" onClick={generate} disabled={busy || !totals.eligible}>
              <Sparkles size={14} aria-hidden />
              {busy ? t("ins_aiWorking") : t("ins_aiGenerate")}
            </Button>
          )
        }
      >
        <ul className="insight-summary">
          {summary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {ai && (
          <div className="insight-ai">
            <span className="eyebrow">
              <Sparkles size={12} aria-hidden /> {t("ins_aiLabel")}
            </span>
            {ai.text.split(/\n+/).filter(Boolean).map((p) => (
              <p key={p}>{p}</p>
            ))}
            <span className="text-xs muted">{t("ins_aiDisclaimer")}</span>
          </div>
        )}
      </Card>

      <Card title={t("ins_weeklyTrend")} description={t("ins_weeklyTrendHint")}>
        {data.weekly.length < 2 ? (
          <EmptyState compact icon={TrendingUp} title={t("noDataYet")} description={t("ins_trendNeedsWeeks")} />
        ) : (
          <div className="chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.weekly} margin={chartMargin}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="week" {...axisProps} tickFormatter={(v: string) => formatDateTime(`${v}T12:00:00Z`, locale, "UTC", { day: "numeric", month: "short" })} />
                <YAxis {...axisProps} domain={[0, 100]} unit="%" />
                <Tooltip content={<ChartTooltip suffix="%" />} />
                <Line type="monotone" dataKey="rate" name={t("percentage")} stroke={SERIES[0]} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={!reduced} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <Card flush title={t("ins_followUp")} description={t("ins_followUpHint")}>
        <ResourceTable
          columns={studentColumns}
          rows={data.students}
          rowKey={(s) => `${s.student_id}-${s.course_id}`}
          searchText={(s) => `${s.full_name} ${s.university_id ?? ""} ${s.course_code}`}
          searchPlaceholder={t("searchStudents")}
          empty={<EmptyState icon={Users} title={t("ins_noFollowUp")} description={t("ins_noFollowUpHint")} />}
        />
      </Card>

      <Card flush title={t("ins_courses")} description={t("ins_coursesHint")}>
        <ResourceTable
          columns={courseColumns}
          rows={data.courses}
          rowKey={(c) => c.id}
          hideToolbar
          empty={<EmptyState icon={BookOpen} title={t("noDataYet")} />}
        />
      </Card>

      <Card title={t("ins_highAbsence")} description={t("ins_highAbsenceHint")}>
        {data.lectures.length === 0 ? (
          <p className="text-sm muted">{t("ins_noHighAbsence")}</p>
        ) : (
          <ul className="insight-list">
            {data.lectures.map((l) => (
              <li key={l.id}>
                <Link href={`${lectureHrefBase}/${l.id}`}>
                  <span className="code-tag">{l.code}</span>
                  <span className="grow">
                    <strong>{l.title}</strong>
                    <span className="cell-sub">{fmt(l.scheduled_at)}</span>
                  </span>
                  <span className="num text-sm strong text-danger">{l.absence_rate}%</span>
                  <span className="text-xs muted">{t("ins_absentOf", { absent: n(l.absent), roster: n(l.roster) })}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {scope === "platform" && (
        <Card title={t("ins_review")} description={t("ins_reviewHint")}>
          <div className="stack-sm">
            <Alert tone="info" icon={ShieldAlert}>
              {t("ins_reviewDisclaimer")}
            </Alert>
            <h3 className="text-sm strong">{t("ins_rejected")}</h3>
            {data.rejected.length === 0 ? (
              <p className="text-sm muted">{t("ins_noRejected")}</p>
            ) : (
              <ul className="insight-list">
                {data.rejected.map((r) => (
                  <li key={r.student_id}>
                    <div>
                      <span className="grow">
                        <strong>{r.full_name}</strong>
                        <span className="cell-sub">{r.university_id ?? "—"} · {fmt(r.last_at)}</span>
                      </span>
                      <span className="text-xs muted">{t("ins_rejectedCounts", { total: n(r.total), qr: n(r.invalid_qr), device: n(r.device) })}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <h3 className="text-sm strong">{t("ins_spikes")}</h3>
            {data.spikes.length === 0 ? (
              <p className="text-sm muted">{t("ins_noSpikes")}</p>
            ) : (
              <ul className="insight-list">
                {data.spikes.map((s) => (
                  <li key={s.session_id}>
                    <Link href={`${lectureHrefBase}/${s.session_id}`}>
                      <span className="code-tag">{s.code}</span>
                      <span className="grow">
                        <strong>{s.title}</strong>
                        <span className="cell-sub">{fmt(s.scheduled_at)}</span>
                      </span>
                      <span className="text-xs muted">{t("ins_spikeCounts", { peak: n(s.peak), total: n(s.qr) })}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      )}

      <Card title={t("ins_how")}>
        <ul className="insight-how">
          <li><Info size={14} aria-hidden /> {t("ins_howRate")}</li>
          <li><Info size={14} aria-hidden /> {t("ins_howBreach", { threshold: String(threshold) })}</li>
          <li><Info size={14} aria-hidden /> {t("ins_howRisk", { threshold: String(threshold), upper: String(threshold + 10) })}</li>
          <li><Info size={14} aria-hidden /> {t("ins_howBest")}</li>
          <li><Info size={14} aria-hidden /> {t("ins_howNoPrediction")}</li>
        </ul>
        <p className="text-xs muted" style={{ marginTop: 8 }}>{t("ins_generatedAt", { time: fmt(data.generated_at) })}</p>
      </Card>
    </div>
  );
}
