"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Check, Download, Eye, Pencil, Power, Search, Smartphone, Users, X, BookOpen } from "lucide-react";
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
import { AddStudent } from "./add-student";

export interface StudentRecord {
  id: string;
  full_name: string;
  email: string;
  university_id: string | null;
  phone: string | null;
  device: { label: string | null; bound_at: string; last_seen_at: string } | null;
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

export interface DeviceRequest {
  id: string;
  student_id: string;
  full_name: string;
  email: string;
  university_id: string | null;
  label: string | null;
  reason: string | null;
  created_at: string;
  current_label: string | null;
}

export function StudentsManagement({
  deviceRequests = [],
  timezone = "Africa/Cairo",
  initialStudents,
  departments,
  levels,
  totalCount,
  currentPage,
  query = {},
}: {
  deviceRequests?: DeviceRequest[];
  timezone?: string;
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
  const router = useRouter();
  const [requests, setRequests] = useState<DeviceRequest[]>(deviceRequests);
  const [confirmReset, setConfirmReset] = useState<StudentRecord | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);

  const [editName, setEditName] = useState("");
  const [editUnivId, setEditUnivId] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editDeptId, setEditDeptId] = useState("");
  const [editLevelId, setEditLevelId] = useState("");

  function openEdit(stu: StudentRecord) {
    setEditingStudent(stu);
    setEditName(stu.full_name);
    setEditUnivId(stu.university_id || "");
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

  async function handleResetDevice(stu: StudentRecord) {
    setSubmitting(true);
    try {
      await post("/api/super-admin/users", { action: "reset_device", user_id: stu.id });
      setStudents((prev) => prev.map((s) => (s.id === stu.id ? { ...s, device: null } : s)));
      setSelectedStudent((cur) => (cur && cur.id === stu.id ? { ...cur, device: null } : cur));
      setRequests((prev) => prev.filter((r) => r.student_id !== stu.id));
      toast.success(t("deviceReset"));
      setConfirmReset(null);
    } catch {
      toast.error(t("errors.SERVER_ERROR"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecide(request: DeviceRequest, approve: boolean) {
    setDeciding(request.id);
    try {
      await post("/api/super-admin/users", {
        action: "decide_device_request",
        request_id: request.id,
        approve,
      });
      setRequests((prev) => prev.filter((r) => r.id !== request.id));
      toast.success(approve ? t("deviceRequestApproved") : t("deviceRequestRejected"));
      router.refresh();
    } catch (e) {
      const code = e instanceof Error ? e.message : "SERVER_ERROR";
      toast.error(t(`errors.${code === "DEVICE_IN_USE" ? code : "SERVER_ERROR"}`));
    } finally {
      setDeciding(null);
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
        university_id: editUnivId.trim() || undefined,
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
                university_id: editUnivId.trim() || null,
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
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      toast.error(t(code === "UNIVERSITY_ID_TAKEN" || code === "FORBIDDEN" ? `errors.${code}` : "errors.INVALID_INPUT"));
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
      cell: (s) =>
        s.university_id ? (
          <span className="code-tag">{s.university_id}</span>
        ) : (
          <span className="subtle">—</span>
        ),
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
            <AddStudent departments={departments} levels={levels} />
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

      {requests.length > 0 && (
        <Card
          flush
          title={t("deviceRequests")}
          description={t("deviceRequestsHint")}
          action={<span className="badge badge-warning num">{n(requests.length)}</span>}
        >
          <ul className="list">
            {requests.map((r) => (
              <li key={r.id}>
                <Avatar name={r.full_name} />
                <span className="grow" style={{ minWidth: 0 }}>
                  <strong className="truncate" style={{ display: "block", fontWeight: 550 }}>
                    {r.full_name}
                  </strong>
                  <span className="text-xs muted" style={{ display: "block" }}>
                    {[r.university_id, r.email].filter(Boolean).join(" · ")}
                  </span>
                  <span className="text-sm" style={{ display: "block", marginTop: 4 }}>
                    {t("currentDevice")}: {r.current_label || "—"} → {t("requestedDevice")}: {r.label || "—"}
                  </span>
                  {r.reason && (
                    <span className="text-sm muted" style={{ display: "block" }}>
                      “{r.reason}”
                    </span>
                  )}
                  <span className="text-xs subtle" style={{ display: "block" }}>
                    {formatDateTime(r.created_at, locale, timezone, { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                </span>
                <Button
                  size="sm"
                  loading={deciding === r.id}
                  disabled={!!deciding}
                  onClick={() => handleDecide(r, true)}
                >
                  <Check size={14} aria-hidden />
                  {t("approve")}
                </Button>
                <Button
                  size="sm"
                  variant="destructive-ghost"
                  disabled={!!deciding}
                  onClick={() => handleDecide(r, false)}
                >
                  <X size={14} aria-hidden />
                  {t("reject")}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card flush>
        <ResourceTable
          columns={columns}
          rows={filtered}
          rowKey={(s) => s.id}
          caption={t("students")}
          searchText={(s) => `${s.full_name} ${s.email} ${s.university_id || ""} ${s.phone || ""}`}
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
                <dd>{selectedStudent.university_id || "—"}</dd>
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
            <div className="subject-box" style={{ textAlign: "start" }}>
              <div className="row" style={{ justifyContent: "space-between", gap: 12 }}>
                <span style={{ minWidth: 0 }}>
                  <strong className="row" style={{ gap: 6 }}>
                    <Smartphone size={15} aria-hidden />
                    {t("linkedDevice")}
                  </strong>
                  <span className="text-sm muted" style={{ display: "block" }}>
                    {selectedStudent.device
                      ? `${selectedStudent.device.label || "—"} · ${t("deviceLinkedSince", {
                          date: formatDateTime(selectedStudent.device.bound_at, locale, timezone, {
                            dateStyle: "medium",
                          }),
                          last: formatDateTime(selectedStudent.device.last_seen_at, locale, timezone, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          }),
                        })}`
                      : t("noLinkedDevice")}
                  </span>
                </span>
                {selectedStudent.device && (
                  <Button variant="outline" size="sm" onClick={() => setConfirmReset(selectedStudent)}>
                    {t("resetDevice")}
                  </Button>
                )}
              </div>
            </div>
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
              {[confirmToggle.university_id, confirmToggle.email].filter(Boolean).join(" · ")}
            </span>
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={!!confirmReset}
        onClose={() => setConfirmReset(null)}
        onConfirm={() => confirmReset && handleResetDevice(confirmReset)}
        busy={submitting}
        title={t("resetDevice")}
        description={t("resetDeviceConfirm")}
        confirmLabel={t("resetDevice")}
      >
        {confirmReset && (
          <div className="subject-box">
            <strong>{confirmReset.full_name}</strong>
            <span className="muted">{confirmReset.device?.label || "—"}</span>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
