"use client";
import { useState } from "react";
import Link from "next/link";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { AlertCircle, BookOpen, CalendarClock, ChevronDown, Globe, Info, Plus, Trash2 } from "lucide-react";
import type { Course } from "@/types/domain";
import { post } from "@/lib/http-client";
import { Button } from "@/components/ui/button";
import { Alert, Card, EmptyState } from "@/components/ui/primitives";

const MAX_SLOTS = 12;

/** Marks a required field; screen readers get aria-required on the control instead. */
const Required = () => (
  <span className="required" aria-hidden>
    {" *"}
  </span>
);

/** Today's date with the next five-minute mark, as a datetime-local value. */
function nextStartToday() {
  const d = new Date(Math.ceil(Date.now() / 300_000) * 300_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * A week's lecture: one start time per group. Each time becomes its own session with its own
 * QR code; students check in once in any of them and absence is counted once for the week.
 */
export function LectureForm({
  courses,
  role,
  defaultCourse,
  nextWeeks = {},
  onCreate,
  cancelHref,
}: {
  courses: Pick<Course, "id" | "code" | "name">[];
  role: string;
  defaultCourse?: string;
  /** Suggested week number per course (the week after its latest one). */
  nextWeeks?: Record<string, number>;
  /** Alternative submit handler (local demo); returns the first new lecture id. */
  onCreate?: (values: Record<string, unknown>) => Promise<string | null>;
  cancelHref?: string;
}) {
  const t = useTranslations(),
    router = useRouter(),
    [error, setError] = useState("");
  const firstCourse = courses.some((c) => c.id === defaultCourse) ? defaultCourse! : courses[0]?.id || "";
  const {
    register,
    control,
    handleSubmit,
    setValue,
    getValues,
    formState: { isSubmitting, errors },
  } = useForm({
    defaultValues: {
      course_id: firstCourse,
      week_number: nextWeeks[firstCourse] ?? 1,
      topic: "",
      room: "",
      description: "",
      slots: [{ scheduled_at: "" }],
      duration_minutes: 60,
      late_after_minutes: 10,
      kind: role === "assistant" ? "section" : "lecture",
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "slots" });
  const week = useWatch({ control, name: "week_number" });
  const topic = useWatch({ control, name: "topic" });
  const kind = useWatch({ control, name: "kind" });
  const slots = useWatch({ control, name: "slots" });
  if (!courses.length)
    return (
      <Card>
        <EmptyState icon={BookOpen} title={t("noAssignedCourses")} description={t("noCoursesForLecture")} />
      </Card>
    );
  const titleFor = (i: number, count: number) =>
    [
      kind === "section" ? t("sectionLabel") : null,
      t("weekN", { week: String(week || 1) }),
      count > 1 ? t("groupN", { group: String(i + 1) }) : null,
    ]
      .filter(Boolean)
      .join(" · ") + (topic?.trim() ? ` — ${topic.trim()}` : "");
  const invalid = (k: "week_number" | "duration_minutes" | "late_after_minutes") => (errors[k] ? true : undefined);
  return (
    <Card title={t("lectureDetails")} description={t("weeklyLectureHint")} className="stack lecture-form">
      <form
        className="stack-sm"
        noValidate
        onSubmit={handleSubmit(async (values) => {
          try {
            setError("");
            const payload = {
              course_id: values.course_id,
              kind: values.kind,
              week_number: values.week_number,
              duration_minutes: values.duration_minutes,
              late_after_minutes: values.late_after_minutes,
              room: values.room.trim(),
              description: values.description.trim(),
              slots: values.slots.map((s, i) => ({
                title: titleFor(i, values.slots.length),
                scheduled_at: new Date(s.scheduled_at).toISOString(),
              })),
            };
            if (onCreate) {
              const newId = await onCreate(payload);
              if (newId) router.push(`/demo/${role}/lectures`);
              return;
            }
            const data = await post<{ id: string; ids?: string[] }>("/api/lectures", payload);
            // One slot: go straight to it. Several: the list shows the whole week.
            router.push(data.ids && data.ids.length > 1 ? `/${role}/lectures` : `/${role}/lectures/${data.id}`);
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
        <p className="field-hint">
          <Required />
          {t("requiredHint")}
        </p>
        <div className="form-grid">
          <label className="field wide">
            <span>
              {t("course_id")}
              <Required />
            </span>
            <select
              aria-required
              {...register("course_id", {
                required: true,
                onChange: (e) => setValue("week_number", nextWeeks[e.target.value] ?? 1),
              })}
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>
              {t("weekNumber")}
              <Required />
            </span>
            <input
              type="number"
              inputMode="numeric"
              aria-required
              min={1}
              max={60}
              {...register("week_number", { valueAsNumber: true, required: true, min: 1, max: 60 })}
              aria-invalid={invalid("week_number")}
            />
            {errors.week_number ? (
              <small>{t("errors.validation")}</small>
            ) : (
              <span className="field-hint">{t("weekNumberHint")}</span>
            )}
          </label>
          {role !== "assistant" && (
            <label className="field">
              <span>
                {t("sessionKind")}
                <Required />
              </span>
              <select aria-required {...register("kind")}>
                <option value="lecture">{t("kind_lecture")}</option>
                <option value="section">{t("kind_section")}</option>
              </select>
            </label>
          )}
        </div>

        <fieldset className="stack-sm" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="field-label" style={{ marginBottom: 6 }}>
            {t("groupTimes")}
          </legend>
          {fields.map((field, i) => (
            <div key={field.id} className="row row-nowrap" style={{ gap: 8, alignItems: "flex-start" }}>
              <label className="field grow" style={{ minWidth: 0 }}>
                <span className="row" style={{ gap: 6 }}>
                  <CalendarClock size={15} className="muted" aria-hidden />
                  {fields.length > 1 ? t("groupN", { group: String(i + 1) }) : t("scheduled_at")}
                  <Required />
                </span>
                <input
                  type="datetime-local"
                  aria-required
                  {...register(`slots.${i}.scheduled_at` as const, { required: true })}
                  aria-invalid={errors.slots?.[i]?.scheduled_at ? true : undefined}
                />
                {errors.slots?.[i]?.scheduled_at ? (
                  <small>{t("errors.validation")}</small>
                ) : (
                  !slots?.[i]?.scheduled_at && <span className="field-hint">{t("dateTimeHint")}</span>
                )}
              </label>
              {!slots?.[i]?.scheduled_at && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  style={{ marginTop: 28, flexShrink: 0 }}
                  onClick={() =>
                    setValue(`slots.${i}.scheduled_at` as const, nextStartToday(), { shouldDirty: true, shouldValidate: true })
                  }
                >
                  {t("todayShortcut")}
                </Button>
              )}
              {fields.length > 1 && (
                <Button
                  type="button"
                  variant="destructive-ghost"
                  size="icon-sm"
                  style={{ marginTop: 26 }}
                  onClick={() => remove(i)}
                  aria-label={`${t("removeTime")}: ${t("groupN", { group: String(i + 1) })}`}
                  title={t("removeTime")}
                >
                  <Trash2 size={14} />
                </Button>
              )}
            </div>
          ))}
          <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={fields.length >= MAX_SLOTS}
              onClick={() => {
                // Start the next group from the previous time, so only the hour needs changing.
                const last = getValues(`slots.${fields.length - 1}.scheduled_at` as const);
                append({ scheduled_at: last || "" });
              }}
            >
              <Plus size={14} aria-hidden />
              {t("addGroupTime")}
            </Button>
            <span className="field-hint row" style={{ gap: 4 }} suppressHydrationWarning>
              <Globe size={12} aria-hidden />
              {t("browserTimezone", { tz: Intl.DateTimeFormat().resolvedOptions().timeZone })}
            </span>
          </div>
        </fieldset>

        <div className="form-grid">
          {(["duration_minutes", "late_after_minutes"] as const).map((key) => (
            <label className="field" key={key}>
              <span>
                {t(key)}
                <Required />
              </span>
              <input
                type="number"
                inputMode="numeric"
                aria-required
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

        <details className="disclosure">
          <summary>
            <span>
              {t("additionalDetails")}
              <span className="optional"> · {t("optional")}</span>
            </span>
            <ChevronDown size={16} aria-hidden />
          </summary>
          <div className="form-grid">
            <label className="field">
              {t("lectureTopic")}
              <input {...register("topic", { maxLength: 150 })} placeholder={t("lectureTopicPlaceholder")} autoComplete="off" />
            </label>
            <label className="field">
              {t("room")}
              <input {...register("room", { maxLength: 80 })} placeholder={t("roomPlaceholder")} autoComplete="off" />
            </label>
            <label className="field wide">
              {t("lectureDescription")}
              <textarea {...register("description", { maxLength: 1000 })} autoComplete="off" />
            </label>
          </div>
        </details>

        <div className="subject-box row row-nowrap" style={{ gap: 10, alignItems: "flex-start", textAlign: "start" }}>
          <Info size={16} className="muted" aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
          <span className="stack-xs" style={{ minWidth: 0 }}>
            <span className="text-sm">{t("weeklyLectureRule")}</span>
            <span className="text-xs muted">
              {fields.map((_, i) => titleFor(i, fields.length)).join(" | ")}
            </span>
          </span>
        </div>

        <div className="row end" style={{ paddingTop: 8 }}>
          {cancelHref && (
            <Button asChild variant="outline">
              <Link href={cancelHref}>{t("cancelAction")}</Link>
            </Button>
          )}
          <Button type="submit" loading={isSubmitting}>
            {fields.length > 1 ? t("createWeekLectures", { count: String(fields.length) }) : t("createLecture")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
