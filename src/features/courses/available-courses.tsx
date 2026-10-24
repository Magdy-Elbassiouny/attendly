"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { BookOpen, Lock, Plus } from "lucide-react";
import { toast } from "sonner";
import { post } from "@/lib/http-client";
import { Card, EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";

export interface AvailableCourse {
  id: string;
  code: string;
  name: string;
  details: string;
  open: boolean;
}

/** Courses a student can join: open ones have an Enroll button, closed ones say so. */
export function AvailableCourses({ courses }: { courses: AvailableCourse[] }) {
  const t = useTranslations();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function enroll(course: AvailableCourse) {
    setBusy(course.id);
    try {
      await post("/api/enrollments", { course_id: course.id });
      toast.success(t("enrolledIn", { course: course.name }));
      router.refresh();
    } catch (e) {
      const code = e instanceof Error ? e.message : "SERVER_ERROR";
      toast.error(t(`errors.${code === "ENROLLMENT_CLOSED" ? code : "SERVER_ERROR"}`));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card flush title={t("availableCourses")} description={t("availableCoursesHint")}>
      {courses.length === 0 ? (
        <EmptyState compact icon={BookOpen} title={t("noAvailableCourses")} />
      ) : (
        <ul className="list catalog">
          {courses.map((c) => (
            <li key={c.id} className="catalog-item">
              <div className="catalog-main">
                <span className="code-tag">{c.code}</span>
                <strong className="catalog-name">{c.name}</strong>
                {c.details && <span className="catalog-details">{c.details}</span>}
              </div>
              <span className={`badge badge-dot ${c.open ? "badge-success" : "badge-neutral"}`}>
                {c.open ? t("registrationOpen") : t("registrationClosed")}
              </span>
              {c.open ? (
                <Button size="sm" loading={busy === c.id} disabled={!!busy} onClick={() => enroll(c)}>
                  <Plus size={14} aria-hidden />
                  {t("enrollAction")}
                </Button>
              ) : (
                <Button size="sm" variant="outline" disabled aria-label={`${t("enrollAction")}: ${t("registrationClosed")}`}>
                  <Lock size={14} aria-hidden />
                  {t("enrollAction")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
