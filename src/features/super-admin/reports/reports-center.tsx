"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Activity,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  GraduationCap,
  Printer,
  Users,
} from "lucide-react";
import { get } from "@/lib/http-client";
import { toast } from "sonner";
import { Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { FormField } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";

type Filter = "department" | "course" | "dates";
const REPORT_TYPES: { id: string; labelKey: string; descKey: string; icon: typeof Users; filters: Filter[] }[] = [
  { id: "doctors", labelKey: "doctorsReport", descKey: "doctorsReportDesc", icon: GraduationCap, filters: ["department"] },
  { id: "students", labelKey: "studentsReport", descKey: "studentsReportDesc", icon: Users, filters: ["department"] },
  { id: "courses", labelKey: "coursesReport", descKey: "coursesReportDesc", icon: BookOpen, filters: ["department"] },
  { id: "lectures", labelKey: "lecturesReport", descKey: "lecturesReportDesc", icon: CalendarDays, filters: ["course", "dates"] },
  { id: "attendance_summary", labelKey: "attendanceSummaryReport", descKey: "attendanceSummaryReportDesc", icon: Activity, filters: ["dates"] },
  { id: "student_attendance", labelKey: "studentAttendanceReport", descKey: "studentAttendanceReportDesc", icon: CheckCircle2, filters: ["dates"] },
];

type Preview = { headers: string[]; rows: (string | number | null | undefined)[][] };

export function ReportsCenter({
  departments,
  courses,
  locale,
}: {
  departments: { id: string; name: string }[];
  courses: { id: string; code: string; name: string }[];
  locale: string;
}) {
  const t = useTranslations();
  const [selectedType, setSelectedType] = useState<string>("doctors");
  const [selectedDept, setSelectedDept] = useState<string>("");
  const [selectedCourse, setSelectedCourse] = useState<string>("");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [previewData, setPreviewData] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const type = REPORT_TYPES.find((r) => r.id === selectedType)!;
  const has = (f: Filter) => type.filters.includes(f);

  function getQueryString(format = "json") {
    const params = new URLSearchParams();
    params.set("type", selectedType);
    params.set("format", format);
    params.set("locale", locale);
    if (selectedDept && has("department")) params.set("department", selectedDept);
    if (selectedCourse && has("course")) params.set("course", selectedCourse);
    if (fromDate && has("dates")) params.set("from", fromDate);
    if (toDate && has("dates")) params.set("to", toDate);
    return params.toString();
  }

  async function loadPreview() {
    setLoading(true);
    setError("");
    try {
      const data = await get<Preview>(`/api/super-admin/reports?${getQueryString("json")}`);
      setPreviewData(data);
    } catch (e) {
      const code = e instanceof Error ? e.message : "SERVER_ERROR";
      setError(code);
      toast.error(t(`errors.${["RATE_LIMIT", "FORBIDDEN", "NETWORK_ERROR"].includes(code) ? code : "SERVER_ERROR"}`));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="stack">
      <PageHeader eyebrow={t("navInsights")} title={t("reportsCenter")} description={t("reportsCenterDescription")} />

      <section aria-labelledby="report-type-heading" className="stack-sm">
        <h2 id="report-type-heading" className="section-title">
          {t("chooseReport")}
        </h2>
        <div className="report-type-grid">
          {REPORT_TYPES.map((rt) => {
            const Icon = rt.icon;
            return (
              <button
                key={rt.id}
                type="button"
                className="report-type"
                aria-pressed={selectedType === rt.id}
                onClick={() => {
                  setSelectedType(rt.id);
                  setPreviewData(null);
                  setError("");
                }}
              >
                <span className="stat-icon" aria-hidden>
                  <Icon size={16} />
                </span>
                <span>
                  <strong>{t(rt.labelKey)}</strong>
                  <span>{t(rt.descKey)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <Card title={t("filtersAndExport")} description={t("exportLimitHint")} className="no-print">
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void loadPreview();
          }}
        >
          <div className="report-filters">
            {has("department") && (
              <FormField label={t("department_id")} htmlFor="rep-dept">
                <select id="rep-dept" className="select" value={selectedDept} onChange={(e) => setSelectedDept(e.target.value)}>
                  <option value="">{t("allDepartments")}</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </FormField>
            )}
            {has("course") && (
              <FormField label={t("course_id")} htmlFor="rep-course">
                <select id="rep-course" className="select" value={selectedCourse} onChange={(e) => setSelectedCourse(e.target.value)}>
                  <option value="">{t("allCourses")}</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              </FormField>
            )}
            {has("dates") && (
              <>
                <FormField label={t("from")} htmlFor="rep-from">
                  <input id="rep-from" type="date" className="input" value={fromDate} max={toDate || undefined} onChange={(e) => setFromDate(e.target.value)} />
                </FormField>
                <FormField label={t("to")} htmlFor="rep-to">
                  <input id="rep-to" type="date" className="input" value={toDate} min={fromDate || undefined} onChange={(e) => setToDate(e.target.value)} />
                </FormField>
              </>
            )}
          </div>
          <div className="row between">
            <Button type="submit" variant="outline" loading={loading}>
              <Eye size={15} aria-hidden />
              {t("previewReport")}
            </Button>
            <div className="row" style={{ gap: 8 }}>
              <a className="btn btn-outline" href={`/api/super-admin/reports?${getQueryString("csv")}`} download>
                <Download size={15} aria-hidden />
                {t("exportCsv")}
              </a>
              <a className="btn btn-primary" href={`/api/super-admin/reports?${getQueryString("xlsx")}`} download>
                <Download size={15} aria-hidden />
                {t("exportExcel")}
              </a>
              <Button type="button" variant="outline" onClick={() => window.print()} disabled={!previewData?.rows.length}>
                <Printer size={15} aria-hidden />
                {t("printPdf")}
              </Button>
            </div>
          </div>
        </form>
      </Card>

      <Card flush className="print-report-area">
        <div className="card-header">
          <div className="grow">
            <h2 className="card-title">{t(type.labelKey)}</h2>
            <p className="card-description">
              {previewData
                ? t("resultsCount", { count: String(previewData.rows.length) })
                : t("previewHint")}
            </p>
          </div>
        </div>
        <div className="print-only" style={{ padding: "0 24px" }}>
          <p className="muted" suppressHydrationWarning>
            {t("brand")} · {new Date().toLocaleString(locale)}
          </p>
        </div>
        {loading ? (
          <div className="card-body stack-sm" aria-busy="true">
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i} className="skeleton" style={{ height: 18 }} />
            ))}
          </div>
        ) : error ? (
          <EmptyState
            tone="danger"
            icon={FileSpreadsheet}
            title={t("previewFailed")}
            description={t(`errors.${["RATE_LIMIT", "FORBIDDEN", "NETWORK_ERROR"].includes(error) ? error : "SERVER_ERROR"}`)}
            action={
              <Button size="sm" variant="outline" onClick={loadPreview}>
                {t("retry")}
              </Button>
            }
          />
        ) : previewData ? (
          previewData.rows.length === 0 ? (
            <EmptyState icon={FileSpreadsheet} title={t("noRecordsForFilters")} description={t("noMatchesHint")} />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {previewData.headers.map((h, i) => (
                      <th key={i} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {previewData.rows.map((row, rIndex) => (
                    <tr key={rIndex}>
                      {row.map((cell, cIndex) => (
                        <td key={cIndex} className={typeof cell === "number" ? "num" : undefined}>
                          {cell !== null && cell !== undefined ? String(cell) : "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <EmptyState icon={FileSpreadsheet} title={t("previewEmptyTitle")} description={t("previewEmptyHint")} />
        )}
      </Card>
    </div>
  );
}
