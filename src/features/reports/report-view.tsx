"use client";
import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, Clock, Download, Filter, Printer, TrendingUp, UserX, X } from "lucide-react";
import { DataTable, type TableRow } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { Card, StatCard, rateTone } from "@/components/ui/primitives";
import { Pagination } from "@/components/ui/controls";
import { formatNumber } from "@/lib/format";
import { toast } from "sonner";
export function ReportView({
  rows,
  count,
  page,
  courses,
  students,
  departments,
  summary,
}: {
  rows: TableRow[];
  count: number;
  page: number;
  courses: { id: string; name: string }[];
  students: { id: string; name: string }[];
  departments: { id: string; name: string }[];
  summary: Record<string, number | null>;
}) {
  const t = useTranslations(),
    locale = useLocale(),
    params = useSearchParams(),
    [downloading, setDownloading] = useState("");
  async function download(format: string) {
    setDownloading(format);
    try {
      const query = new URLSearchParams(params);
      query.delete("page");
      query.set("format", format);
      query.set("locale", locale);
      const response = await fetch(`/api/reports?${query}`);
      if (!response.ok) {
        const e = await response.json();
        throw new Error(e.error);
      }
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `attendance.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(t(`errors.${e instanceof Error ? e.message : "SERVER_ERROR"}`));
    } finally {
      setDownloading("");
    }
  }
  const n = (v: number | null | undefined) => formatNumber(v, locale);
  const active = ["course", "student", "department", "status", "from", "to", "lecture"].filter((k) => params.get(k));
  const query = Object.fromEntries(params.entries());
  const rate = summary.percentage;
  return (
    <div className="stack">
      <h1 className="report-heading">{t("reportTitle")}</h1>
      <section className="kpi-grid cols-4" aria-label={t("summary")}>
        <StatCard
          label={t("percentage")}
          value={rate === null || rate === undefined ? "—" : `${rate}%`}
          icon={TrendingUp}
          tone={rate === null || rate === undefined ? "neutral" : (rateTone(rate) ?? "neutral")}
          meta={t("studentsLectures", { students: n(summary.students), lectures: n(summary.lectures) })}
        />
        <StatCard label={t("present")} value={n(summary.present)} icon={CheckCircle2} tone="success" />
        <StatCard label={t("late")} value={n(summary.late)} icon={Clock} tone="warning" />
        <StatCard
          label={t("absent")}
          value={n(summary.absent)}
          icon={UserX}
          tone="danger"
          meta={`${t("excused")}: ${n(summary.excused)}`}
        />
      </section>
      <Card
        title={t("filters")}
        description={t("reportHint")}
        className="no-print"
        action={
          active.length > 0 && (
            <Link className="btn btn-ghost btn-sm" href="?">
              <X size={14} aria-hidden />
              {t("clearFilters")}
            </Link>
          )
        }
      >
        <form className="report-filters">
          {[
            { key: "course", label: "course_id", items: courses },
            { key: "student", label: "student_id", items: students },
            { key: "department", label: "department_id", items: departments },
          ]
            .filter((f) => f.items.length > 0)
            .map((f) => (
              <label key={f.key} className="field">
                {t(f.label)}
                <select name={f.key} defaultValue={params.get(f.key) || ""}>
                  <option value="">{t("all")}</option>
                  {f.items.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          <label className="field">
            {t("status")}
            <select name="status" defaultValue={params.get("status") || ""}>
              <option value="">{t("all")}</option>
              {["present", "late", "absent", "excused"].map((s) => (
                <option value={s} key={s}>
                  {t(s)}
                </option>
              ))}
            </select>
          </label>
          {["from", "to"].map((k) => (
            <label className="field" key={k}>
              {t(k)}
              <input name={k} type="date" defaultValue={params.get(k) || ""} />
            </label>
          ))}
          {params.get("lecture") && <input type="hidden" name="lecture" value={params.get("lecture")!} />}
          <Button type="submit">
            <Filter size={15} aria-hidden />
            {t("filter")}
          </Button>
        </form>
      </Card>
      <Card
        flush
        title={t("records")}
        description={params.get("lecture") ? t("filteredToLecture") : undefined}
        action={
          <div className="row no-print" style={{ gap: 6 }}>
            <Button variant="outline" size="sm" loading={downloading === "xlsx"} onClick={() => download("xlsx")}>
              <Download size={14} aria-hidden />
              {t("exportExcel")}
            </Button>
            <Button variant="outline" size="sm" loading={downloading === "csv"} onClick={() => download("csv")}>
              <Download size={14} aria-hidden />
              {t("exportCsv")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.open(`/reports/print?${params.toString()}`, "_blank", "noopener,noreferrer")}
            >
              <Printer size={14} aria-hidden />
              {t("exportPdf")}
            </Button>
          </div>
        }
      >
        <DataTable
          rows={rows}
          columns={[
            { key: "name", label: "name" },
            { key: "student", label: "university_id" },
            { key: "course", label: "course_id" },
            { key: "lecture", label: "title" },
            { key: "time", label: "recorded_at" },
            { key: "status", label: "status" },
          ]}
          footer={<Pagination page={page} count={count} query={query} />}
        />
      </Card>
      <p className="note">{t("policy")}</p>
    </div>
  );
}
