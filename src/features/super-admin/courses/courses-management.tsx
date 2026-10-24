"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BookOpen, Download, GraduationCap, Pencil, Plus, Trash2, Users } from "lucide-react";
import { post } from "@/lib/http-client";
import { toast } from "sonner";
import { ResourceTable, type Column } from "@/components/data-table";
import { Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { FormField, Switch } from "@/components/ui/controls";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CourseStudentsDialog } from "./course-students-dialog";
import { formatNumber } from "@/lib/format";

export interface CourseRecord {
  id: string;
  code: string;
  name: string;
  attendance_enabled: boolean;
  department_id: string;
  academic_level_id: string | null;
  term_id: string;
  departments: { name: string } | null;
  academic_levels: { name: string } | null;
  academic_terms: { name: string } | null;
  assigned_doctors: { id: string; full_name: string }[];
  assigned_assistants: { id: string; full_name: string }[];
  enrolled_count: number;
  lecture_count: number;
}

export function CoursesManagement({
  initialCourses,
  departments,
  levels,
  terms,
  doctors,
  assistants,
}: {
  initialCourses: CourseRecord[];
  departments: { id: string; name: string }[];
  levels: { id: string; name: string }[];
  terms: { id: string; name: string }[];
  doctors: { id: string; full_name: string }[];
  assistants: { id: string; full_name: string }[];
}) {
  const t = useTranslations();
  const locale = useLocale();
  const [courses, setCourses] = useState<CourseRecord[]>(initialCourses);
  const [deptFilter, setDeptFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "enabled" | "disabled">("all");

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingCourse, setEditingCourse] = useState<CourseRecord | null>(null);
  const [managingDoctorsCourse, setManagingDoctorsCourse] = useState<CourseRecord | null>(null);
  const [deletingCourse, setDeletingCourse] = useState<CourseRecord | null>(null);
  const [studentsCourse, setStudentsCourse] = useState<CourseRecord | null>(null);
  const [doctorToAssign, setDoctorToAssign] = useState("");
  const [assistantToAssign, setAssistantToAssign] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);

  const [formCode, setFormCode] = useState("");
  const [formName, setFormName] = useState("");
  const [formDeptId, setFormDeptId] = useState("");
  const [formLevelId, setFormLevelId] = useState("");
  const [formTermId, setFormTermId] = useState("");
  const [formAttendanceEnabled, setFormAttendanceEnabled] = useState(true);

  function openCreate() {
    setFormCode("");
    setFormName("");
    setFormDeptId(departments[0]?.id || "");
    setFormLevelId("");
    setFormTermId(terms[0]?.id || "");
    setFormAttendanceEnabled(true);
    setShowCreateModal(true);
  }

  function openEdit(c: CourseRecord) {
    setEditingCourse(c);
    setFormCode(c.code);
    setFormName(c.name);
    setFormDeptId(c.department_id);
    setFormLevelId(c.academic_level_id || "");
    setFormTermId(c.term_id);
    setFormAttendanceEnabled(c.attendance_enabled);
  }

  function closeForm() {
    setShowCreateModal(false);
    setEditingCourse(null);
  }

  async function handleToggleAttendance(course: CourseRecord) {
    const updatedStatus = !course.attendance_enabled;
    setToggling(course.id);
    // Optimistic update
    setCourses((prev) =>
      prev.map((c) => (c.id === course.id ? { ...c, attendance_enabled: updatedStatus } : c)),
    );

    try {
      await post("/api/super-admin/courses", {
        action: "toggle_attendance",
        course_id: course.id,
        enabled: updatedStatus,
      });
      toast.success(t("attendanceToggled"));
    } catch {
      // Rollback
      setCourses((prev) =>
        prev.map((c) => (c.id === course.id ? { ...c, attendance_enabled: !updatedStatus } : c)),
      );
      toast.error(t("errors.SERVER_ERROR"));
    } finally {
      setToggling(null);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const newCourse = await post<CourseRecord>("/api/super-admin/courses", {
        action: "create_course",
        code: formCode,
        name: formName,
        department_id: formDeptId,
        academic_level_id: formLevelId || null,
        term_id: formTermId,
        attendance_enabled: formAttendanceEnabled,
      });
      const selectedDept = departments.find((d) => d.id === formDeptId);
      const selectedLvl = levels.find((l) => l.id === formLevelId);
      const selectedTerm = terms.find((tr) => tr.id === formTermId);

      setCourses((prev) => [
        {
          ...newCourse,
          departments: selectedDept ? { name: selectedDept.name } : null,
          academic_levels: selectedLvl ? { name: selectedLvl.name } : null,
          academic_terms: selectedTerm ? { name: selectedTerm.name } : null,
          assigned_doctors: [],
          assigned_assistants: [],
          enrolled_count: 0,
          lecture_count: 0,
        },
        ...prev,
      ]);
      toast.success(t("saved"));
      setShowCreateModal(false);
    } catch {
      toast.error(t("errors.INVALID_INPUT"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCourse) return;
    setSubmitting(true);
    try {
      await post("/api/super-admin/courses", {
        action: "update_course",
        id: editingCourse.id,
        code: formCode,
        name: formName,
        department_id: formDeptId,
        academic_level_id: formLevelId || null,
        term_id: formTermId,
        attendance_enabled: formAttendanceEnabled,
      });
      const selectedDept = departments.find((d) => d.id === formDeptId);
      const selectedLvl = levels.find((l) => l.id === formLevelId);
      const selectedTerm = terms.find((tr) => tr.id === formTermId);

      setCourses((prev) =>
        prev.map((c) =>
          c.id === editingCourse.id
            ? {
                ...c,
                code: formCode,
                name: formName,
                department_id: formDeptId,
                academic_level_id: formLevelId || null,
                term_id: formTermId,
                attendance_enabled: formAttendanceEnabled,
                departments: selectedDept ? { name: selectedDept.name } : null,
                academic_levels: selectedLvl ? { name: selectedLvl.name } : null,
                academic_terms: selectedTerm ? { name: selectedTerm.name } : null,
              }
            : c,
        ),
      );
      toast.success(t("saved"));
      setEditingCourse(null);
    } catch {
      toast.error(t("errors.INVALID_INPUT"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(courseId: string) {
    setSubmitting(true);
    try {
      await post("/api/super-admin/courses", {
        action: "delete_course",
        id: courseId,
      });
      setCourses((prev) => prev.filter((c) => c.id !== courseId));
      toast.success(t("courseDeleted"));
      setDeletingCourse(null);
    } catch {
      toast.error(t("courseDeleteBlocked"));
    } finally {
      setSubmitting(false);
    }
  }

  // Lecturers and teaching assistants are assigned separately (different account types).
  async function handleAssign(role: "doctor" | "assistant") {
    const person = role === "doctor" ? doctorToAssign : assistantToAssign;
    if (!managingDoctorsCourse || !person) return;
    const field = role === "doctor" ? "assigned_doctors" : "assigned_assistants";
    setSubmitting(true);
    try {
      await post("/api/super-admin/users", {
        action: "assign_doctor_course",
        role,
        doctor_id: person,
        course_id: managingDoctorsCourse.id,
      });
      const doc = (role === "doctor" ? doctors : assistants).find((d) => d.id === person);
      if (doc) {
        const updated = [...managingDoctorsCourse[field], doc];
        setManagingDoctorsCourse({ ...managingDoctorsCourse, [field]: updated });
        setCourses((prev) => prev.map((c) => (c.id === managingDoctorsCourse.id ? { ...c, [field]: updated } : c)));
      }
      if (role === "doctor") setDoctorToAssign("");
      else setAssistantToAssign("");
      toast.success(t("saved"));
    } catch {
      toast.error(t("errors.SERVER_ERROR"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemove(role: "doctor" | "assistant", personId: string) {
    if (!managingDoctorsCourse) return;
    const field = role === "doctor" ? "assigned_doctors" : "assigned_assistants";
    setSubmitting(true);
    try {
      await post("/api/super-admin/users", {
        action: "remove_doctor_course",
        role,
        doctor_id: personId,
        course_id: managingDoctorsCourse.id,
      });
      const updated = managingDoctorsCourse[field].filter((d) => d.id !== personId);
      setManagingDoctorsCourse({ ...managingDoctorsCourse, [field]: updated });
      setCourses((prev) => prev.map((c) => (c.id === managingDoctorsCourse.id ? { ...c, [field]: updated } : c)));
      toast.success(t("saved"));
    } catch {
      toast.error(t("errors.SERVER_ERROR"));
    } finally {
      setSubmitting(false);
    }
  }


  const filtered = courses.filter((c) => {
    const matchesDept = !deptFilter || c.department_id === deptFilter;
    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "enabled" && c.attendance_enabled) ||
      (statusFilter === "disabled" && !c.attendance_enabled);
    return matchesDept && matchesStatus;
  });
  const n = (v: number) => formatNumber(v, locale);

  const columns: Column<CourseRecord>[] = [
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
            <span className="cell-sub">{c.academic_terms?.name || ""}</span>
          </div>
        </div>
      ),
    },
    {
      id: "dept",
      header: t("department_id"),
      label: t("department_id"),
      sortValue: (c) => c.departments?.name,
      cell: (c) => (
        <div style={{ minWidth: 0 }}>
          <span>{c.departments?.name || "—"}</span>
          <span className="cell-sub">{c.academic_levels?.name || t("allLevels")}</span>
        </div>
      ),
    },
    {
      id: "doctors",
      header: t("doctors"),
      label: t("doctors"),
      sortValue: (c) => c.assigned_doctors.length,
      cell: (c) => (
        <Button variant="ghost" size="sm" onClick={() => setManagingDoctorsCourse(c)}>
          <GraduationCap size={14} aria-hidden />
          {c.assigned_doctors.length || c.assigned_assistants.length
            ? [
                c.assigned_doctors.length ? t("doctorCount", { count: n(c.assigned_doctors.length) }) : null,
                c.assigned_assistants.length ? t("assistantCount", { count: n(c.assigned_assistants.length) }) : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : t("assignDoctor")}
        </Button>
      ),
    },
    {
      id: "students",
      header: t("totalStudents"),
      label: t("totalStudents"),
      className: "num",
      sortValue: (c) => c.enrolled_count,
      cell: (c) => (
        <Button variant="ghost" size="sm" onClick={() => setStudentsCourse(c)}>
          <Users size={14} aria-hidden />
          {n(c.enrolled_count)}
        </Button>
      ),
    },
    {
      id: "lectures",
      header: t("totalLectures"),
      label: t("totalLectures"),
      className: "num",
      sortValue: (c) => c.lecture_count,
      cell: (c) => n(c.lecture_count),
    },
    {
      id: "attendance",
      header: t("attendance"),
      label: t("attendance"),
      sortValue: (c) => (c.attendance_enabled ? 1 : 0),
      cell: (c) => (
        <Switch
          checked={c.attendance_enabled}
          disabled={toggling === c.id}
          onChange={() => handleToggleAttendance(c)}
          label={c.attendance_enabled ? t("enabled") : t("disabled")}
        />
      ),
    },
    {
      id: "actions",
      header: <span className="sr-only">{t("actions")}</span>,
      className: "actions",
      cell: (c) => (
        <div className="row-actions">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => openEdit(c)}
            aria-label={`${t("editCourse")}: ${c.code}`}
            title={t("editCourse")}
          >
            <Pencil size={14} />
          </Button>
          <Button
            variant="destructive-ghost"
            size="icon-sm"
            onClick={() => setDeletingCourse(c)}
            aria-label={`${t("deleteCourse")}: ${c.code}`}
            title={t("deleteCourse")}
          >
            <Trash2 size={14} />
          </Button>
        </div>
      ),
    },
  ];

  const formOpen = showCreateModal || !!editingCourse;

  return (
    <div className="stack">
      <PageHeader
        eyebrow={t("navAcademics")}
        title={t("coursesAll")}
        description={t("coursesPageDescription", {
          total: n(courses.length),
          enabled: n(courses.filter((c) => c.attendance_enabled).length),
        })}
        actions={
          <>
            <a
              className="btn btn-outline btn-sm"
              href={`/api/super-admin/reports?type=courses&format=xlsx&locale=${locale}`}
              download
            >
              <Download size={14} aria-hidden />
              {t("exportExcel")}
            </a>
            <Button size="sm" onClick={openCreate}>
              <Plus size={15} aria-hidden />
              {t("newCourse")}
            </Button>
          </>
        }
      />

      <Card flush>
        <ResourceTable
          columns={columns}
          rows={filtered}
          rowKey={(c) => c.id}
          caption={t("coursesAll")}
          searchText={(c) => `${c.code} ${c.name} ${c.departments?.name || ""}`}
          searchPlaceholder={t("searchCodeName")}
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
                onChange={(e) => setStatusFilter(e.target.value as "all" | "enabled" | "disabled")}
                aria-label={t("attendance")}
              >
                <option value="all">{t("allStatuses")}</option>
                <option value="enabled">{t("attendanceEnabled")}</option>
                <option value="disabled">{t("attendanceDisabled")}</option>
              </select>
            </>
          }
          empty={
            <EmptyState
              icon={BookOpen}
              title={courses.length ? t("noMatches") : t("noCoursesYet")}
              description={courses.length ? t("noMatchesHint") : t("noCoursesHint")}
              action={
                !courses.length && (
                  <Button size="sm" onClick={openCreate}>
                    <Plus size={15} aria-hidden />
                    {t("newCourse")}
                  </Button>
                )
              }
            />
          }
        />
      </Card>

      <Dialog
        open={formOpen}
        onClose={closeForm}
        title={editingCourse ? t("editCourse") : t("newCourse")}
        description={editingCourse ? `${editingCourse.code} · ${editingCourse.name}` : t("newCourseHint")}
        icon={BookOpen}
        busy={submitting}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={closeForm} disabled={submitting}>
              {t("cancelAction")}
            </Button>
            <Button type="submit" form="course-form" loading={submitting}>
              {editingCourse ? t("save") : t("createCourse")}
            </Button>
          </>
        }
      >
        <form id="course-form" onSubmit={editingCourse ? handleUpdate : handleCreate} className="stack-sm">
          <div className="form-grid">
            <FormField label={t("code")} htmlFor="course-code">
              <input
                id="course-code"
                className="input"
                required
                maxLength={30}
                value={formCode}
                onChange={(e) => setFormCode(e.target.value)}
                placeholder="CS101"
                dir="ltr"
              />
            </FormField>
            <FormField label={t("name")} htmlFor="course-name">
              <input
                id="course-name"
                className="input"
                required
                minLength={2}
                maxLength={120}
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
              />
            </FormField>
            <FormField label={t("department_id")} htmlFor="course-dept">
              <select
                id="course-dept"
                className="select"
                required
                value={formDeptId}
                onChange={(e) => setFormDeptId(e.target.value)}
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t("academic_level_id")} htmlFor="course-level">
              <select
                id="course-level"
                className="select"
                value={formLevelId}
                onChange={(e) => setFormLevelId(e.target.value)}
              >
                <option value="">{t("allLevels")}</option>
                {levels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t("term_id")} htmlFor="course-term" className="wide">
              <select
                id="course-term"
                className="select"
                required
                value={formTermId}
                onChange={(e) => setFormTermId(e.target.value)}
              >
                {terms.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={formAttendanceEnabled}
              onChange={(e) => setFormAttendanceEnabled(e.target.checked)}
            />
            <span>
              <strong>{t("attendanceEnabled")}</strong>
              <span>{t("attendanceEnabledHint")}</span>
            </span>
          </label>
        </form>
      </Dialog>

      <Dialog
        open={!!managingDoctorsCourse}
        onClose={() => setManagingDoctorsCourse(null)}
        title={t("courseStaff")}
        description={managingDoctorsCourse ? `${managingDoctorsCourse.code} · ${managingDoctorsCourse.name}` : undefined}
        icon={GraduationCap}
        busy={submitting}
        footer={
          <Button variant="outline" onClick={() => setManagingDoctorsCourse(null)}>
            {t("done")}
          </Button>
        }
      >
        {managingDoctorsCourse &&
          ([
            ["doctor", t("lecturers"), managingDoctorsCourse.assigned_doctors, doctors, doctorToAssign, setDoctorToAssign, t("noAssignedLecturers"), t("selectLecturer")],
            ["assistant", t("assistants"), managingDoctorsCourse.assigned_assistants, assistants, assistantToAssign, setAssistantToAssign, t("noAssignedAssistants"), t("selectAssistant")],
          ] as const).map(([role, heading, assigned, pool, value, setValue, empty, placeholder]) => (
            <div key={role} className="stack-sm" style={{ marginBottom: 16 }}>
              <h3 className="text-sm strong">{heading}</h3>
              {assigned.length === 0 ? (
                <p className="text-sm muted">{empty}</p>
              ) : (
                <ul className="list">
                  {assigned.map((d) => (
                    <li key={d.id}>
                      {role === "doctor" ? <GraduationCap size={15} className="muted" aria-hidden /> : <Users size={15} className="muted" aria-hidden />}
                      <span className="grow truncate">{d.full_name}</span>
                      <Button
                        variant="destructive-ghost"
                        size="icon-sm"
                        onClick={() => handleRemove(role, d.id)}
                        disabled={submitting}
                        aria-label={t("unassign") + ": " + d.full_name}
                        title={t("unassign")}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="row row-nowrap">
                <select aria-label={placeholder} className="select grow" value={value} onChange={(e) => setValue(e.target.value)}>
                  <option value="">{placeholder}</option>
                  {pool
                    .filter((d) => !assigned.some((ad) => ad.id === d.id))
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.full_name}
                      </option>
                    ))}
                </select>
                <Button disabled={!value} loading={submitting} onClick={() => handleAssign(role)}>
                  <Plus size={15} aria-hidden />
                  {t("assign")}
                </Button>
              </div>
            </div>
          ))}
      </Dialog>

      <CourseStudentsDialog
        key={studentsCourse?.id ?? "closed"}
        course={studentsCourse}
        levels={levels}
        onClose={() => setStudentsCourse(null)}
        onCountChange={(courseId, count) =>
          setCourses((prev) => prev.map((c) => (c.id === courseId ? { ...c, enrolled_count: count } : c)))
        }
      />

      <ConfirmDialog
        open={!!deletingCourse}
        onClose={() => setDeletingCourse(null)}
        onConfirm={() => deletingCourse && handleDelete(deletingCourse.id)}
        busy={submitting}
        title={t("deleteCourse")}
        description={t("removeConfirm")}
        confirmLabel={t("deleteCourse")}
      >
        {deletingCourse && (
          <div className="subject-box">
            <strong>
              {deletingCourse.code} · {deletingCourse.name}
            </strong>
            <span className="muted">
              {t("courseImpact", {
                students: n(deletingCourse.enrolled_count),
                lectures: n(deletingCourse.lecture_count),
              })}
            </span>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
