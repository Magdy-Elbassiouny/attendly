"use client";

import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Download, Eye, Pencil, Power, Search, Users, X, BookOpen } from "lucide-react";
import { post } from "@/lib/http-client";
import { toast } from "sonner";
import { ResourceTable, type Column } from "@/components/data-table";
import {
  Alert,
  Avatar,
  Card,
  EmptyState,
  PageHeader,
  Progress,
  rateTone,
} from "@/components/ui/primitives";
import { FormField, Pagination, StatusBadge } from "@/components/ui/controls";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatNumber } from "@/lib/format";

export interface StudentRecord {
  id: string;
  full_name: string;
  email: string;
  university_id: string;
  phone: string | null;
  is_active: boolean;
  department_id: string | null;
  academic_level_id: string | null;
  departments: { name: string } | null;
  academic_levels: { name: string } | null;
  enrolled_courses: { id: string; code: string; name: string }[];
  total_lectures: number;
  attended_count: number;
  absent_count: number;
  attendance_rate: number | null;
  created_at: string;
}

export function StudentsManagement({
  initialStudents,
  departments,
  levels,
  totalCount,
  currentPage,
  query = {},
}: {
  initialStudents: StudentRecord[];
  departments: { id: string; name: string }[];
  levels: { id: string; name: string }[];
  totalCount: number;
  currentPage: number;
  query?: Record<string, string | undefined>;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const [students, setStudents] = useState<StudentRecord[]>(initialStudents);
  const [deptFilter, setDeptFilter] = useState("");
  const [levelFilter, setLevelFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");

  const [selectedStudent, setSelectedStudent] = useState<StudentRecord | null>(null);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [confirmToggle, setConfirmToggle] = useState<StudentRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editName, setEditName] = useState("");
  const [editUnivId, setEditUnivId] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editDeptId, setEditDeptId] = useState("");
  const [editLevelId, setEditLevelId] = useState("");

  function openEdit(stu: StudentRecord) {
    setEditingStudent(stu);
    setEditName(stu.full_name);
    setEditUnivId(stu.university_id);
    setEditPhone(stu.phone || "");
    setEditDeptId(stu.department_id || "");
    setEditLevelId(stu.academic_level_id || "");
  }

  async function handleToggleActive(stu: StudentRecord) {
    setSubmitting(true);
    try {
      await post("/api/super-admin/users", {
        action: "toggle_active",
        user_id: stu.id,
        active: !stu.is_active,
      });
      setStudents((prev) =>
        prev.map((s) => (s.id === stu.id ? { ...s, is_active: !stu.is_active } : s)),
      );
      toast.success(stu.is_active ? t("accountDeactivated") : t("accountActivated"));
      setConfirmToggle(null);
    } catch {
      toast.error(t("errors.SERVER_ERROR"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStudent) return;
    setSubmitting(true);
    try {
      await post("/api/super-admin/users", {
        action: "update_profile",
        user_id: editingStudent.id,
        full_name: editName,
        university_id: editUnivId,
        phone: editPhone,
        department_id: editDeptId || null,
        academic_level_id: editLevelId || null,
      });
      const selectedDept = departments.find((d) => d.id === editDeptId);
      const selectedLvl = levels.find((l) => l.id === editLevelId);
      setStudents((prev) =>
        prev.map((s) =>
          s.id === editingStudent.id
            ? {
                ...s,
                full_name: editName,
                university_id: editUnivId,
                phone: editPhone.replace(/[\s-]/g, "") || null,
                department_id: editDeptId || null,
                academic_level_id: editLevelId || null,
                departments: selectedDept ? { name: selectedDept.name } : null,
                academic_levels: selectedLvl ? { name: selectedLvl.name } : null,
              }
            : s,
        ),
      );
      toast.success(t("saved"));
      setEditingStudent(null);
    } catch {
      toast.error(t("errors.INVALID_INPUT"));
    } finally {
      setSubmitting(false);
    }
  }

  const filtered = students.filter((stu) => {
    const matchesDept = !deptFilter || stu.department_id === deptFilter;
    const matchesLevel = !levelFilter || stu.academic_level_id === levelFilter;
    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "active" && stu.is_active) ||
      (statusFilter === "inactive" && !stu.is_active);
    return matchesDept && matchesLevel && matchesStatus;
  });

  const n = (v: number) => formatNumber(v, locale);
  const columns: Column<StudentRecord>[] = [
    {
      id: "name",
      header: t("student"),
      lead: true,
      sortValue: (s) => s.full_name,
      cell: (s) => (
        <div className="cell-primary">
          <Avatar name={s.full_name} />
          <div style={{ minWidth: 0 }}>
            <strong>{s.full_name}</strong>
            <span className="cell-sub">{s.email}</span>
          </div>
        </div>
      ),
    },
    {
      id: "uid",
      header: t("university_id"),
      label: t("university_id"),
      sortValue: (s) => s.university_id,
      cell: (s) => <span className="code-tag">{s.university_id}</span>,
    },
    {
      id: "dept",
      header: t("department_id"),
      label: t("department_id"),
      sortValue: (s) => s.departments?.name,
      cell: (s) => (
        <div style={{ minWidth: 0 }}>
          <span>{s.departments?.name || "—"}</span>
          <span className="cell-sub">{s.academic_levels?.name || ""}</span>
        </div>
      ),
    },
    {
      id: "courses",
      header: t("enrolledCourses"),
      label: t("enrolledCourses"),
      className: "num",
      sortValue: (s) => s.enrolled_courses.length,
      cell: (s) => n(s.enrolled_courses.length),
    },
    {
      id: "attended",
      header: t("attended"),
      label: t("attended"),
      className: "num",
      sortValue: (s) => s.attended_count,
      cell: (s) => n(s.attended_count),
    },
    {
      id: "absent",
      header: t("absent"),
      label: t("absent"),
      className: "num",
      sortValue: (s) => s.absent_count,
      cell: (s) => n(s.absent_count),
    },
    {
      id: "rate",
      header: t("percentage"),
      label: t("percentage"),
      sortValue: (s) => s.attendance_rate,
      cell: (s) =>
        s.attendance_rate === null ? (
          <span className="subtle">{t("noClosedLectures")}</span>
        ) : (
          <div className="row row-nowrap" style={{ gap: 8, minWidth: 110 }}>
            <Progress value={s.attendance_rate} tone={rateTone(s.attendance_rate)} label={t("percentage")} />
            <span className="num text-sm strong">{s.attendance_rate}%</span>
          </div>
        ),
    },
    {
      id: "status",
      header: t("status"),
      label: t("status"),
      sortValue: (s) => (s.is_active ? 1 : 0),
      cell: (s) => (
        <StatusBadge
          status={s.is_active ? "active" : "inactive"}
          label={s.is_active ? t("activeStatus") : t("inactiveStatus")}
        />
      ),
    },
    {
      id: "actions",
      header: <span className="sr-only">{t("actions")}</span>,
      className: "actions",
      cell: (s) => (
        <div className="row-actions">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setSelectedStudent(s)}
            aria-label={`${t("viewDetails")}: ${s.full_name}`}
            title={t("viewDetails")}
          >
            <Eye size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => openEdit(s)}
            aria-label={`${t("editProfile")}: ${s.full_name}`}
            title={t("editProfile")}
          >
            <Pencil size={14} />
          </Button>
          <Button
            variant={s.is_active ? "destructive-ghost" : "ghost"}
            size="sm"
            onClick={() => setConfirmToggle(s)}
          >
            <Power size={14} aria-hidden />
            {s.is_active ? t("deactivate") : t("activate")}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="stack">
      <PageHeader
        eyebrow={t("navPeople")}
        title={t("students")}
        description={t("studentsPageDescription", { total: n(totalCount) })}
        actions={
          <>
            <a
              className="btn btn-outline btn-sm"
              href={`/api/super-admin/reports?type=students&format=csv&locale=${locale}`}
              download
            >
              <Download size={14} aria-hidden />
              {t("exportCsv")}
            </a>
            <a
              className="btn btn-outline btn-sm"
              href={`/api/super-admin/reports?type=students&format=xlsx&locale=${locale}`}
              download
            >
              <Download size={14} aria-hidden />
              {t("exportExcel")}
            </a>
          </>
        }
      />

      {query.search && (
        <Alert
          icon={Search}
          action={
            <Link className="btn btn-ghost btn-sm" href="/super-admin/students">
              <X size={14} aria-hidden />
              {t("clearSearch")}
            </Link>
          }
        >
          {t("searchResultsFor", { query: query.search })}
        </Alert>
      )}

      <Card flush>
        <ResourceTable
          columns={columns}
          rows={filtered}
          rowKey={(s) => s.id}
          caption={t("students")}
          searchText={(s) => `${s.full_name} ${s.email} ${s.university_id} ${s.phone || ""}`}
          searchPlaceholder={t("searchNameIdEmail")}
          filters={
            <>
              <select
                className="select"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                aria-label={t("department_id")}
              >
                <option value="">{t("allDepartments")}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <select
                className="select"
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
                aria-label={t("academic_level_id")}
              >
                <option value="">{t("allLevels")}</option>
                {levels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              <select
                className="select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "inactive")}
                aria-label={t("status")}
              >
                <option value="all">{t("allStatuses")}</option>
                <option value="active">{t("activeStatus")}</option>
                <option value="inactive">{t("inactiveStatus")}</option>
              </select>
            </>
          }
          empty={
            <EmptyState
              icon={Users}
              title={students.length ? t("noMatches") : t("noStudentsYet")}
              description={students.length ? t("noMatchesHint") : t("noStudentsHint")}
            />
          }
          scopeNote={t("pageScopeNote")}
          footer={<Pagination page={currentPage} count={totalCount} query={query} />}
        />
      </Card>

      <Dialog
        open={!!selectedStudent}
        onClose={() => setSelectedStudent(null)}
        title={selectedStudent?.full_name ?? ""}
        description={selectedStudent?.email}
        size="lg"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                const s = selectedStudent;
                setSelectedStudent(null);
                if (s) openEdit(s);
              }}
            >
              <Pencil size={14} aria-hidden />
              {t("editProfile")}
            </Button>
            <Button onClick={() => setSelectedStudent(null)}>{t("done")}</Button>
          </>
        }
      >
        {selectedStudent && (
          <>
            <dl className="kv">
              <div>
                <dt>{t("university_id")}</dt>
                <dd>{selectedStudent.university_id}</dd>
              </div>
              <div>
                <dt>{t("phone")}</dt>
                <dd dir="ltr">
                  {selectedStudent.phone ? (
                    <a href={`tel:${selectedStudent.phone}`}>{selectedStudent.phone}</a>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div>
                <dt>{t("status")}</dt>
                <dd>
                  <StatusBadge
                    status={selectedStudent.is_active ? "active" : "inactive"}
                    label={selectedStudent.is_active ? t("activeStatus") : t("inactiveStatus")}
                  />
                </dd>
              </div>
              <div>
                <dt>{t("department_id")}</dt>
                <dd>{selectedStudent.departments?.name || "—"}</dd>
              </div>
              <div>
                <dt>{t("academic_level_id")}</dt>
                <dd>{selectedStudent.academic_levels?.name || "—"}</dd>
              </div>
              <div>
                <dt>{t("registrationDate")}</dt>
                <dd>{formatDateTime(selectedStudent.created_at, locale, "UTC", { dateStyle: "medium" })}</dd>
              </div>
            </dl>
            <dl className="live-card-metrics">
              <div className="metric-tile">
                <dt>{t("attended")}</dt>
                <dd>{n(selectedStudent.attended_count)}</dd>
              </div>
              <div className="metric-tile">
                <dt>{t("absent")}</dt>
                <dd>{n(selectedStudent.absent_count)}</dd>
              </div>
              <div className="metric-tile">
                <dt>{t("percentage")}</dt>
                <dd>{selectedStudent.attendance_rate !== null ? `${selectedStudent.attendance_rate}%` : "—"}</dd>
              </div>
            </dl>
            <div className="stack-sm">
              <h3 className="section-title">{t("enrolledCourses")}</h3>
              {selectedStudent.enrolled_courses.length === 0 ? (
                <EmptyState compact icon={BookOpen} title={t("noApprovedEnrollments")} />
              ) : (
                <ul className="list">
                  {selectedStudent.enrolled_courses.map((c) => (
                    <li key={c.id}>
                      <span className="code-tag">{c.code}</span>
                      <span className="grow truncate">{c.name}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </Dialog>

      <Dialog
        open={!!editingStudent}
        onClose={() => setEditingStudent(null)}
        title={t("editProfile")}
        description={editingStudent?.email}
        busy={submitting}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditingStudent(null)} disabled={submitting}>
              {t("cancelAction")}
            </Button>
            <Button type="submit" form="edit-student" loading={submitting}>
              {t("save")}
            </Button>
          </>
        }
      >
        <form id="edit-student" onSubmit={handleSaveEdit} className="stack-sm">
          <FormField label={t("full_name")} htmlFor="stu-name">
            <input
              id="stu-name"
              className="input"
              required
              minLength={2}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
          </FormField>
          <FormField label={t("university_id")} htmlFor="stu-uid">
            <input
              id="stu-uid"
              className="input"
              required
              minLength={2}
              value={editUnivId}
              onChange={(e) => setEditUnivId(e.target.value)}
            />
          </FormField>
          <FormField label={t("phone")} htmlFor="stu-phone">
            <input
              id="stu-phone"
              className="input"
              type="tel"
              inputMode="tel"
              pattern="\+?[0-9\s\-]{8,20}"
              title={t("errors.invalidPhone")}
              placeholder={t("phonePlaceholder")}
              dir="ltr"
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
            />
          </FormField>
          <div className="form-grid">
            <FormField label={t("department_id")} htmlFor="stu-dept" optional>
              <select
                id="stu-dept"
                className="select"
                value={editDeptId}
                onChange={(e) => setEditDeptId(e.target.value)}
              >
                <option value="">{t("noDepartment")}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t("academic_level_id")} htmlFor="stu-level" optional>
              <select
                id="stu-level"
                className="select"
                value={editLevelId}
                onChange={(e) => setEditLevelId(e.target.value)}
              >
                <option value="">{t("noLevel")}</option>
                {levels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={!!confirmToggle}
        onClose={() => setConfirmToggle(null)}
        onConfirm={() => confirmToggle && handleToggleActive(confirmToggle)}
        busy={submitting}
        tone={confirmToggle?.is_active ? "danger" : "primary"}
        title={confirmToggle?.is_active ? t("deactivateAccount") : t("activateAccount")}
        description={confirmToggle?.is_active ? t("deactivateStudentWarning") : t("activateAccountHint")}
        confirmLabel={confirmToggle?.is_active ? t("deactivate") : t("activate")}
      >
        {confirmToggle && (
          <div className="subject-box">
            <strong>{confirmToggle.full_name}</strong>
            <span className="muted">
              {confirmToggle.university_id} · {confirmToggle.email}
            </span>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
