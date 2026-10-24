"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Ban, CalendarDays, Download, StopCircle, Trash2 } from "lucide-react";
import { post } from "@/lib/http-client";
import { toast } from "sonner";
import type { SessionState } from "@/types/domain";
import { ResourceTable, type Column } from "@/components/data-table";
import { Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { Pagination, StatusBadge } from "@/components/ui/controls";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatNumber } from "@/lib/format";

export interface LectureItem {
  id: string;
  title: string;
  scheduled_at: string;
  duration_minutes: number;
  late_after_minutes: number;
  state: SessionState;
  paused: boolean;
  closes_at: string | null;
  courses: { id: string; code: string; name: string } | null;
  doctors: { id: string; full_name: string } | null;
  present_count: number;
  late_count: number;
  absent_count: number;
  total_enrolled: number;
}

export function LectureMonitoring({
  initialLectures,
  courses,
  doctors,
  totalCount,
  currentPage,
  timezone = "UTC",
}: {
  initialLectures: LectureItem[];
  courses: { id: string; code: string; name: string }[];
  doctors: { id: string; full_name: string }[];
  totalCount: number;
  currentPage: number;
  timezone?: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const [lectures, setLectures] = useState<LectureItem[]>(initialLectures);
  const [courseFilter, setCourseFilter] = useState("");
  const [doctorFilter, setDoctorFilter] = useState("");
  const [stateFilter, setStateFilter] = useState<string>("all");

  const [pendingAction, setPendingAction] = useState<{
    lecture: LectureItem;
    action: "close" | "cancel" | "delete";
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function executeAction() {
    if (!pendingAction) return;
    setSubmitting(true);
    const { lecture, action } = pendingAction;
    try {
      await post("/api/super-admin/sessions", {
        session_id: lecture.id,
        action,
      });
      if (action === "delete") {
        setLectures((prev) => prev.filter((l) => l.id !== lecture.id));
        toast.success(t("lectureDeleted"));
      } else {
        const newState: SessionState = action === "close" ? "closed" : "cancelled";
        setLectures((prev) =>
          prev.map((l) => (l.id === lecture.id ? { ...l, state: newState, paused: false } : l)),
        );
        toast.success(action === "close" ? t("sessionTerminated") : t("sessionCancelled"));
      }
      setPendingAction(null);
    } catch (e) {
      toast.error(t(`errors.${e instanceof Error && e.message === "INVALID_TRANSITION" ? "INVALID_TRANSITION" : "SERVER_ERROR"}`));
    } finally {
      setSubmitting(false);
    }
  }

  const filtered = lectures.filter((l) => {
    const matchesCourse = !courseFilter || l.courses?.id === courseFilter;
    const matchesDoctor = !doctorFilter || l.doctors?.id === doctorFilter;
    const matchesState = stateFilter === "all" || l.state === stateFilter;
    return matchesCourse && matchesDoctor && matchesState;
  });
  const n = (v: number) => formatNumber(v, locale);

  const columns: Column<LectureItem>[] = [
    {
      id: "title",
      header: t("lecture"),
      lead: true,
      sortValue: (l) => l.title,
      cell: (l) => (
        <div style={{ minWidth: 0 }}>
          <strong className="strong truncate" style={{ display: "block", maxWidth: 280 }}>
            {l.title}
          </strong>
          <span className="cell-sub">
            {t("durationLate", { duration: n(l.duration_minutes), late: n(l.late_after_minutes) })}
          </span>
        </div>
      ),
    },
    {
      id: "course",
      header: t("course_id"),
      label: t("course_id"),
      sortValue: (l) => l.courses?.code,
      cell: (l) =>
        l.courses ? (
          <div className="cell-primary">
            <span className="code-tag">{l.courses.code}</span>
            <span className="cell-sub hide-sm" style={{ maxWidth: 180 }}>
              {l.courses.name}
            </span>
          </div>
        ) : (
          "—"
        ),
    },
    {
      id: "doctor",
      header: t("doctor_id"),
      label: t("doctor_id"),
      sortValue: (l) => l.doctors?.full_name,
      cell: (l) => l.doctors?.full_name || <span className="subtle">—</span>,
    },
    {
      id: "date",
      header: t("scheduled_at"),
      label: t("scheduled_at"),
      sortValue: (l) => l.scheduled_at,
      cell: (l) => <span className="num text-sm">{formatDateTime(l.scheduled_at, locale, timezone)}</span>,
    },
    {
      id: "state",
      header: t("status"),
      label: t("status"),
      sortValue: (l) => l.state,
      cell: (l) =>
        l.state === "active" && l.paused ? (
          <StatusBadge status="paused" label={t("pausedState")} />
        ) : (
          <StatusBadge status={l.state} live={l.state === "active"} />
        ),
    },
    {
      id: "present",
      header: t("present"),
      label: t("present"),
      className: "num",
      sortValue: (l) => l.present_count,
      cell: (l) => <span className="text-success strong">{n(l.present_count)}</span>,
    },
    {
      id: "late",
      header: t("late"),
      label: t("late"),
      className: "num",
      sortValue: (l) => l.late_count,
      cell: (l) => <span className="text-warning strong">{n(l.late_count)}</span>,
    },
    {
      id: "absent",
      header: t("absent"),
      label: t("absent"),
      className: "num",
      sortValue: (l) => l.absent_count,
      cell: (l) => <span className="text-danger strong">{n(l.absent_count)}</span>,
    },
    {
      id: "actions",
      header: <span className="sr-only">{t("actions")}</span>,
      className: "actions",
      cell: (l) => (
        <div className="row-actions">
          {l.state === "active" && (
            <Button variant="outline" size="sm" onClick={() => setPendingAction({ lecture: l, action: "close" })}>
              <StopCircle size={14} aria-hidden />
              {t("closeSession")}
            </Button>
          )}
          {(l.state === "active" || l.state === "scheduled") && (
            <Button
              variant="destructive-ghost"
              size="icon-sm"
              onClick={() => setPendingAction({ lecture: l, action: "cancel" })}
              aria-label={`${t("cancelSession")}: ${l.title}`}
              title={t("cancelSession")}
            >
              <Ban size={14} />
            </Button>
          )}
          <Button
            variant="destructive-ghost"
            size="icon-sm"
            onClick={() => setPendingAction({ lecture: l, action: "delete" })}
            aria-label={`${t("deleteLecture")}: ${l.title}`}
            title={t("deleteLecture")}
          >
            <Trash2 size={14} />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="stack">
      <PageHeader
        eyebrow={t("navAcademics")}
        title={t("lectureMonitoring")}
        description={t("lecturesPageDescription", { total: n(totalCount) })}
        actions={
          <a
            className="btn btn-outline btn-sm"
            href={`/api/super-admin/reports?type=lectures&format=xlsx&locale=${locale}`}
            download
          >
            <Download size={14} aria-hidden />
            {t("exportExcel")}
          </a>
        }
      />

      <Card flush>
        <ResourceTable
          columns={columns}
          rows={filtered}
          rowKey={(l) => l.id}
          caption={t("lectureMonitoring")}
          searchText={(l) => `${l.title} ${l.courses?.code || ""} ${l.courses?.name || ""}`}
          searchPlaceholder={t("searchLectureCourse")}
          filters={
            <>
              <select
                className="select"
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                aria-label={t("course_id")}
              >
                <option value="">{t("allCourses")}</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}
                  </option>
                ))}
              </select>
              <select
                className="select"
                value={doctorFilter}
                onChange={(e) => setDoctorFilter(e.target.value)}
                aria-label={t("doctor_id")}
              >
                <option value="">{t("allLecturers")}</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name}
                  </option>
                ))}
              </select>
              <select
                className="select"
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                aria-label={t("status")}
              >
                <option value="all">{t("allStatuses")}</option>
                {["active", "scheduled", "closed", "cancelled"].map((s) => (
                  <option key={s} value={s}>
                    {t(s)}
                  </option>
                ))}
              </select>
            </>
          }
          empty={
            <EmptyState
              icon={CalendarDays}
              title={lectures.length ? t("noMatches") : t("noLecturesYet")}
              description={lectures.length ? t("noMatchesHint") : t("noLecturesAdminHint")}
            />
          }
          scopeNote={t("pageScopeNote")}
          footer={<Pagination page={currentPage} count={totalCount} />}
        />
      </Card>

      <ConfirmDialog
        open={!!pendingAction}
        onClose={() => setPendingAction(null)}
        onConfirm={executeAction}
        busy={submitting}
        tone={pendingAction?.action === "close" ? "warning" : "danger"}
        title={
          pendingAction?.action === "close"
            ? t("closeSession")
            : pendingAction?.action === "delete"
              ? t("deleteLecture")
              : t("cancelSession")
        }
        description={
          pendingAction?.action === "close"
            ? t("confirmCloseSession")
            : pendingAction?.action === "delete"
              ? t("confirmDeleteLecture")
              : t("confirmCancelSession")
        }
        confirmLabel={
          pendingAction?.action === "close"
            ? t("closeSession")
            : pendingAction?.action === "delete"
              ? t("deleteLecture")
              : t("cancelSession")
        }
      >
        {pendingAction && (
          <div className="subject-box">
            <strong>{pendingAction.lecture.title}</strong>
            <span className="muted">
              {pendingAction.lecture.courses?.code} · {pendingAction.lecture.courses?.name}
            </span>
            {pendingAction.action === "delete" && (
              <span className="text-sm text-danger">
                {t("deleteLectureImpact", {
                  count: n(
                    pendingAction.lecture.present_count +
                      pendingAction.lecture.late_count +
                      pendingAction.lecture.absent_count,
                  ),
                })}
              </span>
            )}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
