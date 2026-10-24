"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Repeat } from "lucide-react";
import { toast } from "sonner";
import { post } from "@/lib/http-client";
import { addDays } from "@/lib/schedule";
import { FormField } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

// Saturday-first, as university weeks in Egypt run Saturday to Friday.
const WEEK = [6, 0, 1, 2, 3, 4, 5];

/** Lets a lecturer create a weekly recurring schedule for one of their courses. */
export function SeriesDialog({
  courses,
  today,
  assistant = false,
}: {
  courses: { id: string; code: string; name: string }[];
  today: string;
  /** Teaching assistants schedule sections only. */
  assistant?: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [courseId, setCourseId] = useState(courses[0]?.id || "");
  const [title, setTitle] = useState(courses[0]?.name || "");
  const [days, setDays] = useState<number[]>([]);
  const [start, setStart] = useState("10:00");
  const [duration, setDuration] = useState(90);
  const [late, setLate] = useState(15);
  const [room, setRoom] = useState("");
  const [kind, setKind] = useState<"lecture" | "section">(assistant ? "section" : "lecture");
  const [description, setDescription] = useState("");
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState(addDays(today, 7 * 14));

  // Any date in 2023 starting on Sunday 1 Jan gives localized weekday names.
  const weekday = (d: number) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2023, 0, 1 + d, 12)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!days.length) {
      setError("pickWeekdays");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await post("/api/schedules", {
        course_id: courseId,
        kind,
        title,
        weekdays: days,
        start_time: start,
        duration_minutes: duration,
        late_after_minutes: late,
        room,
        description,
        starts_on: startsOn,
        ends_on: endsOn,
      });
      toast.success(t("scheduleCreated"));
      setOpen(false);
      router.refresh();
    } catch (err) {
      const code = err instanceof Error ? err.message : "SERVER_ERROR";
      setError(code === "INVALID_INPUT" ? "scheduleInvalid" : `errors.${code === "FORBIDDEN" ? "FORBIDDEN" : "SERVER_ERROR"}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Repeat size={15} aria-hidden />
        {t("newWeeklySchedule")}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t("newWeeklySchedule")}
        description={t("newWeeklyScheduleHint")}
        icon={Repeat}
        busy={busy}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              {t("cancelAction")}
            </Button>
            <Button type="submit" form="series-form" loading={busy}>
              {t("createSchedule")}
            </Button>
          </>
        }
      >
        <form id="series-form" className="stack-sm" onSubmit={submit}>
          {error && (
            <p className="field-error" role="alert">
              {t(error)}
            </p>
          )}
          <div className="form-grid">
            <FormField label={t("course_id")} htmlFor="series-course" className="wide">
              <select
                id="series-course"
                className="select"
                value={courseId}
                onChange={(e) => {
                  setCourseId(e.target.value);
                  setTitle(courses.find((c) => c.id === e.target.value)?.name || title);
                }}
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t("title")} htmlFor="series-title" className="wide">
              <input id="series-title" className="input" required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
            </FormField>
            {!assistant && (
              <FormField label={t("sessionKind")} htmlFor="series-kind">
                <select id="series-kind" className="select" value={kind} onChange={(e) => setKind(e.target.value as "lecture" | "section")}>
                  <option value="lecture">{t("kind_lecture")}</option>
                  <option value="section">{t("kind_section")}</option>
                </select>
              </FormField>
            )}
          </div>
          <fieldset className="stack-xs" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="field-label">{t("repeatsOn")}</legend>
            <div className="segmented" role="group">
              {WEEK.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={days.includes(d)}
                  onClick={() => setDays((v) => (v.includes(d) ? v.filter((x) => x !== d) : [...v, d]))}
                >
                  {weekday(d)}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="form-grid">
            <FormField label={t("startTime")} htmlFor="series-start">
              <input id="series-start" className="input" type="time" required value={start} onChange={(e) => setStart(e.target.value)} />
            </FormField>
            <FormField label={t("duration_minutes")} htmlFor="series-duration">
              <input id="series-duration" className="input" type="number" min={1} max={480} required value={duration} onChange={(e) => setDuration(Number(e.target.value))} />
            </FormField>
            <FormField label={t("late_after_minutes")} htmlFor="series-late">
              <input id="series-late" className="input" type="number" min={0} max={480} required value={late} onChange={(e) => setLate(Number(e.target.value))} />
            </FormField>
            <FormField label={t("room")} htmlFor="series-room" optional>
              <input id="series-room" className="input" maxLength={80} value={room} placeholder={t("roomPlaceholder")} onChange={(e) => setRoom(e.target.value)} />
            </FormField>
            <FormField label={t("firstDay")} htmlFor="series-from">
              <input id="series-from" className="input" type="date" required value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
            </FormField>
            <FormField label={t("lastDay")} htmlFor="series-to" hint={t("scheduleRangeHint")}>
              <input id="series-to" className="input" type="date" required min={startsOn} value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
            </FormField>
            <FormField label={t("lectureDescription")} htmlFor="series-desc" className="wide" optional>
              <textarea id="series-desc" className="input" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
            </FormField>
          </div>
        </form>
      </Dialog>
    </>
  );
}
