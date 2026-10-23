"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Search, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { post } from "@/lib/http-client";
import { Avatar, EmptyState } from "@/components/ui/primitives";
import { FormField } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface Student {
  id: string;
  full_name: string;
  email: string;
  university_id: string | null;
  academic_level_id: string | null;
}

/** Enroll students of any level in a course, and remove them. Keyed by course, so state resets per course. */
export function CourseStudentsDialog({
  course,
  levels,
  onClose,
  onCountChange,
}: {
  course: { id: string; code: string; name: string } | null;
  levels: { id: string; name: string }[];
  onClose: () => void;
  onCountChange: (courseId: string, count: number) => void;
}) {
  const t = useTranslations();
  const [enrolled, setEnrolled] = useState<Student[] | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Student[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const courseId = course?.id;

  useEffect(() => {
    if (!courseId) return;
    let alive = true;
    post<{ students: Student[] }>("/api/super-admin/courses", {
      action: "list_enrollments",
      course_id: courseId,
    })
      .then((r) => alive && setEnrolled(r.students))
      .catch(() => alive && setEnrolled([]));
    return () => {
      alive = false;
    };
  }, [courseId]);

  // Search as the admin types, after a short pause.
  useEffect(() => {
    if (!courseId || !query.trim()) return;
    let alive = true;
    const timer = setTimeout(() => {
      post<{ students: Student[] }>("/api/super-admin/courses", {
        action: "search_students",
        course_id: courseId,
        q: query.trim(),
      })
        .then((r) => alive && setResults(r.students))
        .catch(() => alive && setResults([]))
        .finally(() => alive && setSearching(false));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, courseId]);

  const levelName = (id: string | null) => levels.find((l) => l.id === id)?.name;
  const meta = (s: Student) =>
    [s.university_id, levelName(s.academic_level_id)].filter(Boolean).join(" · ");

  async function change(student: Student, enroll: boolean) {
    if (!courseId) return;
    setBusy(student.id);
    try {
      await post("/api/super-admin/courses", {
        action: enroll ? "enroll_student" : "unenroll_student",
        course_id: courseId,
        student_id: student.id,
      });
      const next = enroll
        ? [...(enrolled || []), student].sort((a, b) => a.full_name.localeCompare(b.full_name))
        : (enrolled || []).filter((s) => s.id !== student.id);
      setEnrolled(next);
      if (enroll) setResults((prev) => prev.filter((s) => s.id !== student.id));
      onCountChange(courseId, next.length);
      toast.success(enroll ? t("studentEnrolled") : t("studentUnenrolled"));
    } catch {
      toast.error(t("errors.SERVER_ERROR"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog
      open={!!course}
      onClose={onClose}
      title={t("enrolledStudents")}
      description={course ? `${course.code} · ${course.name}` : undefined}
      icon={Users}
      footer={
        <Button variant="outline" onClick={onClose}>
          {t("done")}
        </Button>
      }
    >
      <FormField label={t("enrollStudent")} htmlFor="enroll-search" hint={t("courseStudentsHint")}>
        <div className="input-wrap">
          <Search size={15} className="input-icon" aria-hidden />
          <input
            id="enroll-search"
            type="search"
            className="search"
            value={query}
            placeholder={t("searchStudentToEnroll")}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value);
              setSearching(!!e.target.value.trim());
            }}
          />
        </div>
      </FormField>
      {query.trim() && (
        <ul className="list" aria-busy={searching}>
          {results.length === 0 && !searching ? (
            <li className="muted text-sm">{t("noStudentsFound")}</li>
          ) : (
            results.map((s) => (
              <li key={s.id}>
                <Avatar name={s.full_name} />
                <span className="grow" style={{ minWidth: 0 }}>
                  <strong className="truncate" style={{ display: "block", fontWeight: 550 }}>
                    {s.full_name}
                  </strong>
                  <span className="text-xs muted">{meta(s) || s.email}</span>
                </span>
                <Button
                  size="sm"
                  loading={busy === s.id}
                  disabled={!!busy}
                  onClick={() => change(s, true)}
                >
                  <Plus size={14} aria-hidden />
                  {t("enrollAction")}
                </Button>
              </li>
            ))
          )}
        </ul>
      )}

      <h3 className="section-title" style={{ marginTop: 8 }}>
        {t("enrolledStudents")} {enrolled ? `(${enrolled.length})` : ""}
      </h3>
      {enrolled === null ? (
        <p className="muted text-sm">{t("loading")}</p>
      ) : enrolled.length === 0 ? (
        <EmptyState compact icon={Users} title={t("noEnrolledStudents")} />
      ) : (
        <ul className="list">
          {enrolled.map((s) => (
            <li key={s.id}>
              <Avatar name={s.full_name} />
              <span className="grow" style={{ minWidth: 0 }}>
                <strong className="truncate" style={{ display: "block", fontWeight: 550 }}>
                  {s.full_name}
                </strong>
                <span className="text-xs muted">{meta(s) || s.email}</span>
              </span>
              <Button
                variant="destructive-ghost"
                size="icon-sm"
                disabled={!!busy}
                onClick={() => change(s, false)}
                aria-label={`${t("unenroll")}: ${s.full_name}`}
                title={t("unenroll")}
              >
                <Trash2 size={14} />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
