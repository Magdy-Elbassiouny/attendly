"use client";
import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { AlertCircle, BookOpen, Globe } from "lucide-react";
import type { Course } from "@/types/domain";
import { post } from "@/lib/http-client";
import { Button } from "@/components/ui/button";
import { Alert, Card, EmptyState } from "@/components/ui/primitives";
export function LectureForm({
  courses,
  role,
  defaultCourse,
  onCreate,
  cancelHref,
}: {
  courses: Pick<Course, "id" | "code" | "name">[];
  role: string;
  defaultCourse?: string;
  /** Alternative submit handler (local demo); returns the new lecture id. */
  onCreate?: (values: Record<string, unknown>) => Promise<string | null>;
  cancelHref?: string;
}) {
  const t = useTranslations(),
    router = useRouter(),
    [error, setError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { isSubmitting, errors },
  } = useForm({
    defaultValues: {
      course_id: courses.some((c) => c.id === defaultCourse) ? defaultCourse! : courses[0]?.id || "",
      title: "",
      scheduled_at: "",
      duration_minutes: 60,
      late_after_minutes: 10,
    },
  });
  if (!courses.length)
    return (
      <Card>
        <EmptyState icon={BookOpen} title={t("noAssignedCourses")} description={t("noCoursesForLecture")} />
      </Card>
    );
  const invalid = (k: keyof typeof errors) => (errors[k] ? true : undefined);
  return (
    <Card title={t("lectureDetails")} description={t("lectureFormHint")} className="stack" style={{ maxWidth: 760 }}>
      <form
        className="stack-sm"
        noValidate
        onSubmit={handleSubmit(async (values) => {
          try {
            setError("");
            const payload = { ...values, scheduled_at: new Date(values.scheduled_at).toISOString() };
            if (onCreate) {
              const newId = await onCreate(payload);
              if (newId) router.push(`/demo/${role}/lectures/${newId}`);
              return;
            }
            const data = await post<{ id: string }>("/api/lectures", payload);
            router.push(`/${role}/lectures/${data.id}`);
          } catch (e) {
            setError(e instanceof Error ? e.message : "SERVER_ERROR");
          }
        })}
      >
        {error && (
          <Alert tone="danger" icon={AlertCircle}>
            {t(`errors.${error}`)}
          </Alert>
        )}
        <div className="form-grid">
          <label className="field wide">
            {t("course_id")}
            <select {...register("course_id", { required: true })} aria-invalid={invalid("course_id")}>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field wide">
            {t("title")}
            <input
              {...register("title", { required: true, maxLength: 200 })}
              aria-invalid={invalid("title")}
              placeholder={t("lectureTitlePlaceholder")}
              autoComplete="off"
            />
            {errors.title && <small>{t("errors.validation")}</small>}
          </label>
          <label className="field wide">
            {t("scheduled_at")}
            <input
              type="datetime-local"
              {...register("scheduled_at", { required: true })}
              aria-invalid={invalid("scheduled_at")}
            />
            {errors.scheduled_at ? (
              <small>{t("errors.validation")}</small>
            ) : (
              <span className="field-hint row" style={{ gap: 4 }} suppressHydrationWarning>
                <Globe size={12} aria-hidden />
                {t("browserTimezone", { tz: Intl.DateTimeFormat().resolvedOptions().timeZone })}
              </span>
            )}
          </label>
          {(["duration_minutes", "late_after_minutes"] as const).map((key) => (
            <label className="field" key={key}>
              {t(key)}
              <input
                type="number"
                inputMode="numeric"
                min={key === "duration_minutes" ? 1 : 0}
                max={480}
                {...register(key, {
                  valueAsNumber: true,
                  required: true,
                  min: key === "duration_minutes" ? 1 : 0,
                  max: 480,
                })}
                aria-invalid={invalid(key)}
              />
              {errors[key] ? (
                <small>{t("errors.validation")}</small>
              ) : (
                <span className="field-hint">{t(key === "duration_minutes" ? "durationHint" : "lateHint")}</span>
              )}
            </label>
          ))}
        </div>
        <div className="row end" style={{ paddingTop: 8 }}>
          {cancelHref && (
            <Button asChild variant="outline">
              <Link href={cancelHref}>{t("cancelAction")}</Link>
            </Button>
          )}
          <Button type="submit" loading={isSubmitting}>
            {t("createLecture")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
