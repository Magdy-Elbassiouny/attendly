"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  BookOpen,
  Download,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Pencil,
  Plus,
  Power,
  Trash2,
  UserPlus,
} from "lucide-react";
import { post } from "@/lib/http-client";
import { toast } from "sonner";
import { ResourceTable, type Column } from "@/components/data-table";
import { Card, EmptyState, PageHeader, Avatar } from "@/components/ui/primitives";
import { Pagination, StatusBadge, FormField } from "@/components/ui/controls";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatNumber } from "@/lib/format";

export interface DoctorRecord {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  is_active: boolean;
  department_id: string | null;
  departments: { name: string } | null;
  assigned_courses: { id: string; code: string; name: string }[];
  student_count: number;
  total_lectures: number;
  last_activity: string | null;
  created_at: string;
}

const ASSISTANT_KEYS: Record<string, string> = {
  doctors: "assistants",
  doctor: "assistant",
  addDoctor: "addAssistant",
  addDoctorHint: "addAssistantHint",
  addFirstDoctor: "addFirstAssistant",
  createDoctor: "createAssistant",
  doctorCreated: "assistantCreated",
  doctorsPageDescription: "assistantsPageDescription",
  noDoctorsYet: "noAssistantsYet",
  noDoctorsHint: "noAssistantsHint",
  deactivateDoctorWarning: "deactivateAssistantWarning",
  totalLectures: "totalSections",
};

export function DoctorsManagement({
  initialDoctors,
  departments,
  allCourses,
  totalCount,
  currentPage,
  query = {},
  staff = "doctor",
}: {
  initialDoctors: DoctorRecord[];
  departments: { id: string; name: string }[];
  allCourses: { id: string; code: string; name: string }[];
  totalCount: number;
  currentPage: number;
  query?: Record<string, string | undefined>;
  /** Lecturers or teaching assistants: the same screen for two separate account types. */
  staff?: "doctor" | "assistant";
}) {
  const tr = useTranslations();
  // Assistant pages swap in their own wording for the lecturer-specific labels.
  const t = ((key: string, vars?: Record<string, string>) =>
    tr((staff === "assistant" && ASSISTANT_KEYS[key] ? ASSISTANT_KEYS[key] : key) as never, vars as never)) as typeof tr;
  const locale = useLocale();
  const [doctors, setDoctors] = useState<DoctorRecord[]>(initialDoctors);
  const [deptFilter, setDeptFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");

  const [editingDoctor, setEditingDoctor] = useState<DoctorRecord | null>(null);
  const [coursesDoctor, setCoursesDoctor] = useState<DoctorRecord | null>(null);
  const [courseToAdd, setCourseToAdd] = useState("");
  const [confirmToggle, setConfirmToggle] = useState<DoctorRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editDeptId, setEditDeptId] = useState("");

  const emptyNewDoctor = {
    full_name: "",
    email: "",
    phone: "",
    department_id: "",
    password: "",
  };
  const [creating, setCreating] = useState(false);
  const [newDoctor, setNewDoctor] = useState(emptyNewDoctor);
  const [showPassword, setShowPassword] = useState(false);
  const [createError, setCreateError] = useState("");

  function generatePassword() {
    setNewDoctor((v) => ({ ...v, password: randomPassword() }));
    setShowPassword(true);
  }

  const [passwordDoctor, setPasswordDoctor] = useState<DoctorRecord | null>(null);
  const [nextPassword, setNextPassword] = useState("");
  const [showNextPassword, setShowNextPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");

  function openPassword(d: DoctorRecord) {
    setPasswordDoctor(d);
    setNextPassword("");
    setShowNextPassword(false);
    setPasswordError("");
  }

  async function handleSetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordDoctor) return;
    if (nextPassword.length < 12) {
      setPasswordError("errors.passwordHint");
      return;
    }
    setSubmitting(true);
    setPasswordError("");
    try {
      await post("/api/super-admin/users", {
        action: "set_password",
        user_id: passwordDoctor.id,
        password: nextPassword,
      });
      toast.success(t("passwordChangedFor", { name: passwordDoctor.full_name }));
      setPasswordDoctor(null);
    } catch {
      setPasswordError("errors.SERVER_ERROR");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateDoctor(e: React.FormEvent) {
    e.preventDefault();
    setCreateError("");
    if (newDoctor.password.length < 12) {
      setCreateError("errors.passwordHint");
      return;
    }
    setSubmitting(true);
    try {
      const result = await post<{ id: string }>("/api/super-admin/users", {
        action: "create_doctor",
        role: staff,
        full_name: newDoctor.full_name,
        email: newDoctor.email,
        phone: newDoctor.phone,
        department_id: newDoctor.department_id || null,
        password: newDoctor.password,
      });
      const dept = departments.find((d) => d.id === newDoctor.department_id);
      const email = newDoctor.email.trim().toLowerCase();
      setDoctors((prev) => [
        {
          id: result.id,
          full_name: newDoctor.full_name.trim(),
          email,
          phone: newDoctor.phone.replace(/[\s-]/g, ""),
          is_active: true,
          department_id: newDoctor.department_id || null,
          departments: dept ? { name: dept.name } : null,
          assigned_courses: [],
          student_count: 0,
          total_lectures: 0,
          last_activity: null,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
      toast.success(t("doctorCreated", { email }));
      setCreating(false);
      setNewDoctor(emptyNewDoctor);
      setShowPassword(false);
    } catch (err) {
      const code = err instanceof Error ? err.message : "SERVER_ERROR";
      const known = [
        "EMAIL_DOMAIN_NOT_ALLOWED",
        "EMAIL_EXISTS",
        "INVALID_INPUT",
        "RATE_LIMIT",
        "FORBIDDEN",
        "NETWORK_ERROR",
      ];
      setCreateError(known.includes(code) ? `errors.${code}` : "errors.SERVER_ERROR");
    } finally {
      setSubmitting(false);
    }
  }

  function openEdit(doc: DoctorRecord) {
    setEditingDoctor(doc);
    setEditName(doc.full_name);
    setEditPhone(doc.phone || "");
    setEditDeptId(doc.department_id || "");
  }

  async function handleToggleActive(doc: DoctorRecord) {
    setSubmitting(true);
    try {
      await post("/api/super-admin/users", {
        action: "toggle_active",
        user_id: doc.id,
        active: !doc.is_active,
      });
      setDoctors((prev) =>
        prev.map((d) => (d.id === doc.id ? { ...d, is_active: !doc.is_active } : d)),
      );
      toast.success(doc.is_active ? t("accountDeactivated") : t("accountActivated"));
      setConfirmToggle(null);
    } catch {
      toast.error(t("errors.SERVER_ERROR"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingDoctor) return;
    setSubmitting(true);
    try {
      await post("/api/super-admin/users", {
        action: "update_profile",
        user_id: editingDoctor.id,
        full_name: editName,
        phone: editPhone,
        department_id: editDeptId || null,
      });
      const selectedDept = departments.find((d) => d.id === editDeptId);
      setDoctors((prev) =>
        prev.map((d) =>
          d.id === editingDoctor.id
            ? {
                ...d,
                full_name: editName,
                phone: editPhone.replace(/[\s-]/g, "") || null,
                department_id: editDeptId || null,
                departments: selectedDept ? { name: selectedDept.name } : null,
              }
            : d,
        ),
      );
      toast.success(t("saved"));
      setEditingDoctor(null);
    } catch {
      toast.error(t("errors.INVALID_INPUT"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAssignCourse() {
    if (!coursesDoctor || !courseToAdd) return;
    setSubmitting(true);
    try {
      await post("/api/super-admin/users", {
        action: "assign_doctor_course",
        role: staff,
        doctor_id: coursesDoctor.id,
        course_id: courseToAdd,
      });
      const courseObj = allCourses.find((c) => c.id === courseToAdd);
      if (courseObj) {
        const updatedCourses = [...coursesDoctor.assigned_courses, courseObj];
        setCoursesDoctor({ ...coursesDoctor, assigned_courses: updatedCourses });
        setDoctors((prev) =>
          prev.map((d) =>
            d.id === coursesDoctor.id ? { ...d, assigned_courses: updatedCourses } : d,
          ),
        );
      }
      setCourseToAdd("");
      toast.success(t("saved"));
    } catch {
      toast.error(t("errors.SERVER_ERROR"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemoveCourse(courseId: string) {
    if (!coursesDoctor) return;
    setSubmitting(true);
    try {
      await post("/api/super-admin/users", {
        action: "remove_doctor_course",
        role: staff,
        doctor_id: coursesDoctor.id,
        course_id: courseId,
      });
      const updatedCourses = coursesDoctor.assigned_courses.filter((c) => c.id !== courseId);
      setCoursesDoctor({ ...coursesDoctor, assigned_courses: updatedCourses });
      setDoctors((prev) =>
        prev.map((d) =>
          d.id === coursesDoctor.id ? { ...d, assigned_courses: updatedCourses } : d,
        ),
      );
      toast.success(t("saved"));
    } catch {
      toast.error(t("errors.SERVER_ERROR"));
    } finally {
      setSubmitting(false);
    }
  }

  const filtered = doctors.filter((doc) => {
    const matchesDept = !deptFilter || doc.department_id === deptFilter;
    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "active" && doc.is_active) ||
      (statusFilter === "inactive" && !doc.is_active);
    return matchesDept && matchesStatus;
  });

  const columns: Column<DoctorRecord>[] = [
    {
      id: "name",
      header: t("doctor"),
      lead: true,
      sortValue: (d) => d.full_name,
      cell: (d) => (
        <div className="cell-primary">
          <Avatar name={d.full_name} />
          <div style={{ minWidth: 0 }}>
            <strong>{d.full_name}</strong>
            <span className="cell-sub">{d.email}</span>
          </div>
        </div>
      ),
    },
    {
      id: "phone",
      header: t("phone"),
      label: t("phone"),
      sortValue: (d) => d.phone,
      cell: (d) =>
        d.phone ? (
          <a className="code-tag" href={`tel:${d.phone}`} dir="ltr">
            {d.phone}
          </a>
        ) : (
          <span className="subtle">—</span>
        ),
    },
    {
      id: "dept",
      header: t("department_id"),
      label: t("department_id"),
      sortValue: (d) => d.departments?.name,
      cell: (d) => d.departments?.name || <span className="subtle">—</span>,
    },
    {
      id: "courses",
      header: t("assignedCourses"),
      label: t("assignedCourses"),
      sortValue: (d) => d.assigned_courses.length,
      cell: (d) => (
        <Button variant="ghost" size="sm" onClick={() => setCoursesDoctor(d)}>
          <BookOpen size={14} aria-hidden />
          {t("courseCount", { count: formatNumber(d.assigned_courses.length, locale) })}
        </Button>
      ),
    },
    {
      id: "students",
      header: t("students"),
      label: t("students"),
      className: "num",
      sortValue: (d) => d.student_count,
      cell: (d) => formatNumber(d.student_count, locale),
    },
    {
      id: "lectures",
      header: t("totalLectures"),
      label: t("totalLectures"),
      className: "num",
      sortValue: (d) => d.total_lectures,
      cell: (d) => formatNumber(d.total_lectures, locale),
    },
    {
      id: "activity",
      header: t("lastActivity"),
      label: t("lastActivity"),
      sortValue: (d) => d.last_activity,
      cell: (d) =>
        d.last_activity ? (
          <span className="text-sm">
            {formatDateTime(d.last_activity, locale, "UTC", { dateStyle: "medium" })}
          </span>
        ) : (
          <span className="subtle">{t("never")}</span>
        ),
    },
    {
      id: "status",
      header: t("status"),
      label: t("status"),
      sortValue: (d) => (d.is_active ? 1 : 0),
      cell: (d) => (
        <StatusBadge
          status={d.is_active ? "active" : "inactive"}
          label={d.is_active ? t("activeStatus") : t("inactiveStatus")}
        />
      ),
    },
    {
      id: "actions",
      header: <span className="sr-only">{t("actions")}</span>,
      className: "actions",
      cell: (d) => (
        <div className="row-actions">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => openEdit(d)}
            aria-label={`${t("editProfile")}: ${d.full_name}`}
            title={t("editProfile")}
          >
            <Pencil size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => openPassword(d)}
            aria-label={`${t("changePassword")}: ${d.full_name}`}
            title={t("changePassword")}
          >
            <KeyRound size={14} />
          </Button>
          <Button
            variant={d.is_active ? "destructive-ghost" : "ghost"}
            size="sm"
            onClick={() => setConfirmToggle(d)}
          >
            <Power size={14} aria-hidden />
            {d.is_active ? t("deactivate") : t("activate")}
          </Button>
        </div>
      ),
    },
  ];

  function openCreate() {
    setNewDoctor(emptyNewDoctor);
    setCreateError("");
    setShowPassword(false);
    setCreating(true);
  }
  const hasDoctors = totalCount > 0 || doctors.length > 0;

  return (
    <div className="stack">
      <PageHeader
        eyebrow={t("navPeople")}
        title={t("doctors")}
        description={t("doctorsPageDescription", { total: formatNumber(totalCount, locale) })}
        actions={
          <>
            {hasDoctors && (
              <>
                <a
                  className="btn btn-outline btn-sm"
                  href={`/api/super-admin/reports?type=${staff === "assistant" ? "assistants" : "doctors"}&format=csv&locale=${locale}`}
                  download
                >
                  <Download size={14} aria-hidden />
                  {t("exportCsv")}
                </a>
                <a
                  className="btn btn-outline btn-sm"
                  href={`/api/super-admin/reports?type=${staff === "assistant" ? "assistants" : "doctors"}&format=xlsx&locale=${locale}`}
                  download
                >
                  <Download size={14} aria-hidden />
                  {t("exportExcel")}
                </a>
              </>
            )}
            <Button size="sm" onClick={openCreate}>
              <UserPlus size={15} aria-hidden />
              {t("addDoctor")}
            </Button>
          </>
        }
      />

      <Card flush>
        <ResourceTable
          columns={columns}
          rows={filtered}
          rowKey={(d) => d.id}
          caption={t("doctors")}
          searchText={(d) => `${d.full_name} ${d.email} ${d.phone || ""}`}
          searchPlaceholder={t("searchNamePhoneEmail")}
          hideToolbar={!hasDoctors}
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
            hasDoctors ? (
              <EmptyState
                icon={GraduationCap}
                title={t("noMatches")}
                description={t("noMatchesHint")}
              />
            ) : (
              <EmptyState
                icon={GraduationCap}
                title={t("noDoctorsYet")}
                description={t("noDoctorsHint")}
                action={
                  <Button onClick={openCreate}>
                    <UserPlus size={15} aria-hidden />
                    {t("addFirstDoctor")}
                  </Button>
                }
              />
            )
          }
          scopeNote={t("pageScopeNote")}
          footer={<Pagination page={currentPage} count={totalCount} query={query} />}
        />
      </Card>

      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title={t("addDoctor")}
        description={t("addDoctorHint")}
        icon={UserPlus}
        busy={submitting}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreating(false)} disabled={submitting}>
              {t("cancelAction")}
            </Button>
            <Button type="submit" form="create-doctor" loading={submitting}>
              <UserPlus size={15} aria-hidden />
              {t("createDoctor")}
            </Button>
          </>
        }
      >
        <form id="create-doctor" onSubmit={handleCreateDoctor} className="stack-sm">
          {createError && (
            <div className="alert alert-danger" role="alert">
              {t(createError)}
            </div>
          )}
          <div className="form-grid">
            <FormField label={t("full_name")} htmlFor="new-doc-name">
              <input
                id="new-doc-name"
                className="input"
                required
                minLength={2}
                maxLength={120}
                autoComplete="off"
                value={newDoctor.full_name}
                onChange={(e) => setNewDoctor((v) => ({ ...v, full_name: e.target.value }))}
              />
            </FormField>
            <FormField label={t("email")} htmlFor="new-doc-email" hint={t("doctorEmailHint")}>
              <input
                id="new-doc-email"
                className="input"
                type="email"
                required
                dir="ltr"
                autoComplete="off"
                value={newDoctor.email}
                onChange={(e) => setNewDoctor((v) => ({ ...v, email: e.target.value }))}
              />
            </FormField>
            <FormField label={t("phone")} htmlFor="new-doc-phone">
              <input
                id="new-doc-phone"
                className="input"
                type="tel"
                inputMode="tel"
                required
                pattern="\+?[0-9\s\-]{8,20}"
                title={t("errors.invalidPhone")}
                placeholder={t("phonePlaceholder")}
                dir="ltr"
                autoComplete="off"
                value={newDoctor.phone}
                onChange={(e) => setNewDoctor((v) => ({ ...v, phone: e.target.value }))}
              />
            </FormField>
            <FormField label={t("department_id")} htmlFor="new-doc-dept" optional>
              <select
                id="new-doc-dept"
                className="select"
                value={newDoctor.department_id}
                onChange={(e) => setNewDoctor((v) => ({ ...v, department_id: e.target.value }))}
              >
                <option value="">{t("noDepartment")}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField
              label={t("password")}
              htmlFor="new-doc-pass"
              className="wide"
              hint={t("doctorPasswordHint")}
            >
              <div className="row row-nowrap" style={{ gap: 8 }}>
                <div className="input-wrap grow">
                  <input
                    id="new-doc-pass"
                    className="input"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={12}
                    maxLength={128}
                    dir="ltr"
                    autoComplete="new-password"
                    value={newDoctor.password}
                    onChange={(e) => setNewDoctor((v) => ({ ...v, password: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="input-action"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={t(showPassword ? "hidePassword" : "showPassword")}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? (
                      <EyeOff size={16} aria-hidden />
                    ) : (
                      <Eye size={16} aria-hidden />
                    )}
                  </button>
                </div>
                <Button type="button" variant="outline" onClick={generatePassword}>
                  <KeyRound size={15} aria-hidden />
                  {t("generatePassword")}
                </Button>
              </div>
            </FormField>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={!!passwordDoctor}
        onClose={() => setPasswordDoctor(null)}
        title={t("changePassword")}
        description={passwordDoctor ? `${passwordDoctor.full_name} · ${passwordDoctor.email}` : undefined}
        icon={KeyRound}
        busy={submitting}
        footer={
          <>
            <Button variant="outline" onClick={() => setPasswordDoctor(null)} disabled={submitting}>
              {t("cancelAction")}
            </Button>
            <Button type="submit" form="set-doctor-password" loading={submitting}>
              {t("savePassword")}
            </Button>
          </>
        }
      >
        <form id="set-doctor-password" onSubmit={handleSetPassword} className="stack-sm">
          {passwordError && (
            <p className="field-error" role="alert">
              {t(passwordError)}
            </p>
          )}
          <FormField label={t("newPassword")} htmlFor="set-doc-pass" hint={t("changePasswordHint")}>
            <div className="row row-nowrap" style={{ gap: 8 }}>
              <div className="input-wrap grow">
                <input
                  id="set-doc-pass"
                  className="input"
                  type={showNextPassword ? "text" : "password"}
                  required
                  minLength={12}
                  maxLength={128}
                  dir="ltr"
                  autoComplete="new-password"
                  value={nextPassword}
                  onChange={(e) => setNextPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="input-action"
                  onClick={() => setShowNextPassword((v) => !v)}
                  aria-label={t(showNextPassword ? "hidePassword" : "showPassword")}
                  aria-pressed={showNextPassword}
                >
                  {showNextPassword ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
                </button>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setNextPassword(randomPassword());
                  setShowNextPassword(true);
                }}
              >
                <KeyRound size={15} aria-hidden />
                {t("generatePassword")}
              </Button>
            </div>
          </FormField>
        </form>
      </Dialog>

      <Dialog
        open={!!editingDoctor}
        onClose={() => setEditingDoctor(null)}
        title={t("editProfile")}
        description={editingDoctor?.email}
        busy={submitting}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditingDoctor(null)} disabled={submitting}>
              {t("cancelAction")}
            </Button>
            <Button type="submit" form="edit-doctor" loading={submitting}>
              {t("save")}
            </Button>
          </>
        }
      >
        <form id="edit-doctor" onSubmit={handleSaveEdit} className="stack-sm">
          <FormField label={t("full_name")} htmlFor="doc-name">
            <input
              id="doc-name"
              className="input"
              required
              minLength={2}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
          </FormField>
          <FormField label={t("phone")} htmlFor="doc-phone">
            <input
              id="doc-phone"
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
          <FormField label={t("department_id")} htmlFor="doc-dept" optional>
            <select
              id="doc-dept"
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
        </form>
      </Dialog>

      <Dialog
        open={!!coursesDoctor}
        onClose={() => setCoursesDoctor(null)}
        title={t("assignedCourses")}
        description={coursesDoctor?.full_name}
        icon={BookOpen}
        busy={submitting}
        footer={
          <Button variant="outline" onClick={() => setCoursesDoctor(null)}>
            {t("done")}
          </Button>
        }
      >
        {coursesDoctor && (
          <>
            {coursesDoctor.assigned_courses.length === 0 ? (
              <EmptyState
                compact
                icon={BookOpen}
                title={t("noAssignedCourses")}
                description={t("noAssignedCoursesHint")}
              />
            ) : (
              <ul className="list">
                {coursesDoctor.assigned_courses.map((c) => (
                  <li key={c.id}>
                    <span className="code-tag">{c.code}</span>
                    <span className="grow truncate">{c.name}</span>
                    <Button
                      variant="destructive-ghost"
                      size="icon-sm"
                      onClick={() => handleRemoveCourse(c.id)}
                      disabled={submitting}
                      aria-label={`${t("removeCourse")}: ${c.code}`}
                      title={t("removeCourse")}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <FormField label={t("assignCourse")} htmlFor="assign-course">
              <div className="row row-nowrap">
                <select
                  id="assign-course"
                  className="select grow"
                  value={courseToAdd}
                  onChange={(e) => setCourseToAdd(e.target.value)}
                >
                  <option value="">{t("selectCourse")}</option>
                  {allCourses
                    .filter((c) => !coursesDoctor.assigned_courses.some((ac) => ac.id === c.id))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                </select>
                <Button disabled={!courseToAdd} loading={submitting} onClick={handleAssignCourse}>
                  <Plus size={15} aria-hidden />
                  {t("assign")}
                </Button>
              </div>
            </FormField>
          </>
        )}
      </Dialog>

      <ConfirmDialog
        open={!!confirmToggle}
        onClose={() => setConfirmToggle(null)}
        onConfirm={() => confirmToggle && handleToggleActive(confirmToggle)}
        busy={submitting}
        tone={confirmToggle?.is_active ? "danger" : "primary"}
        title={confirmToggle?.is_active ? t("deactivateAccount") : t("activateAccount")}
        description={
          confirmToggle?.is_active ? t("deactivateDoctorWarning") : t("activateAccountHint")
        }
        confirmLabel={confirmToggle?.is_active ? t("deactivate") : t("activate")}
      >
        {confirmToggle && (
          <div className="subject-box">
            <strong>{confirmToggle.full_name}</strong>
            <span className="muted">{confirmToggle.email}</span>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}

/** A random 16-character password (no look-alike characters). */
export function randomPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#%";
  const bytes = crypto.getRandomValues(new Uint32Array(16));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}
