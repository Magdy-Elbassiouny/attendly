"use client";
import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { CalendarDays, Plus, QrCode } from "lucide-react";
import type { Lecture } from "@/types/domain";
import { ResourceTable, type Column } from "@/components/data-table";
import { EmptyState } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";

type CourseLite = { id: string; code: string; name: string };
const STATES = ["all", "active", "scheduled", "closed", "cancelled"] as const;

/** Lecture table with status tabs, search and quick actions. */
export function LectureList({
  lectures,
  courses,
  role,
  timezone,
  basePath = "",
  footer,
  showCourse = true,
}: {
  lectures: Lecture[];
  courses: CourseLite[];
  role: string;
  timezone: string;
  basePath?: string;
  footer?: React.ReactNode;
  showCourse?: boolean;
}) {
  const t = useTranslations(),
    locale = useLocale();
  const [state, setState] = useState<(typeof STATES)[number]>("all");
  const byId = new Map(courses.map((c) => [c.id, c]));
  const base = `${basePath}/${role}/lectures`;
  const manage = role !== "student";
  const rows = state === "all" ? lectures : lectures.filter((l) => l.state === state);
  const columns: Column<Lecture>[] = [
    {
      id: "title",
      header: t("lecture"),
      lead: true,
      sortValue: (l) => l.title,
      cell: (l) => (
        <div style={{ minWidth: 0 }}>
          {manage ? (
            <Link href={`${base}/${l.id}`} className="strong truncate" style={{ display: "block", maxWidth: 320 }}>
              {l.title}
            </Link>
          ) : (
            <strong className="strong">{l.title}</strong>
          )}
          <span className="cell-sub">
            {l.kind === "section" && <span className="badge badge-info" style={{ marginInlineEnd: 6 }}>{t("kind_section")}</span>}
            {t("durationLate", { duration: String(l.duration_minutes), late: String(l.late_after_minutes) })}
          </span>
        </div>
      ),
    },
    ...(showCourse
      ? [
          {
            id: "course",
            header: t("course_id"),
            label: t("course_id"),
            sortValue: (l: Lecture) => byId.get(l.course_id)?.code,
            cell: (l: Lecture) => {
              const c = byId.get(l.course_id);
              return c ? (
                <div className="cell-primary">
                  <span className="code-tag">{c.code}</span>
                  <span className="cell-sub hide-sm" style={{ maxWidth: 200 }}>
                    {c.name}
                  </span>
                </div>
              ) : (
                "—"
              );
            },
          },
        ]
      : []),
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
    ...(manage
      ? [
          {
            id: "actions",
            header: <span className="sr-only">{t("actions")}</span>,
            className: "actions",
            cell: (l: Lecture) => (
              <div className="row-actions" style={{ gap: 6 }}>
                {l.state === "active" && !l.paused && (
                  <Button asChild size="sm">
                    <Link href={`${base}/${l.id}/qr`}>
                      <QrCode size={14} aria-hidden />
                      {t("qr")}
                    </Link>
                  </Button>
                )}
                <Button asChild size="sm" variant="outline">
                  <Link href={`${base}/${l.id}`}>{l.state === "scheduled" ? t("start") : t("manage")}</Link>
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];
  return (
    <>
      <div className="toolbar" style={{ borderBottom: 0, paddingBottom: 0 }}>
        <div className="segmented" role="tablist" aria-label={t("status")}>
          {STATES.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={state === s} onClick={() => setState(s)}>
              {s === "all" ? t("all") : t(s)}
              <span className="num subtle">
                {s === "all" ? lectures.length : lectures.filter((l) => l.state === s).length}
              </span>
            </button>
          ))}
        </div>
      </div>
      <ResourceTable
        columns={columns}
        rows={rows}
        rowKey={(l) => l.id}
        caption={t("lectures")}
        searchText={(l) => `${l.title} ${byId.get(l.course_id)?.code || ""} ${byId.get(l.course_id)?.name || ""}`}
        searchPlaceholder={t("searchLectureCourse")}
        scopeNote={footer ? t("pageScopeNote") : undefined}
        empty={
          <EmptyState
            icon={CalendarDays}
            title={lectures.length ? t("noLecturesInState") : t("noLecturesYet")}
            description={lectures.length ? undefined : manage ? t("noLecturesHint") : t("noLecturesStudentHint")}
            action={
              manage &&
              !lectures.length && (
                <Button asChild size="sm">
                  <Link href={`${base}/new`}>
                    <Plus size={14} aria-hidden />
                    {t("newLecture")}
                  </Link>
                </Button>
              )
            }
          />
        }
        footer={footer}
      />
    </>
  );
}
