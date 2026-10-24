"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CalendarX2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { post } from "@/lib/http-client";
import { FormField } from "@/components/ui/controls";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface EditableLecture {
  id: string;
  title: string;
  scheduled_at: string;
  duration_minutes: number;
  late_after_minutes: number;
  room: string | null;
  description: string | null;
  series_id: string | null;
}

/** "YYYY-MM-DDTHH:MM" for a datetime-local input, in the browser's timezone. */
function localInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Edit a scheduled lecture (or it and the following lectures of its weekly schedule), or cancel the rest of the schedule. */
export function EditLecture({ lecture }: { lecture: EditableLecture }) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    title: lecture.title,
    when: localInput(lecture.scheduled_at),
    duration: lecture.duration_minutes,
    late: lecture.late_after_minutes,
    room: lecture.room || "",
    description: lecture.description || "",
    scope: "one" as "one" | "following",
  });
  const set = (k: keyof typeof form, v: string | number) => setForm((f) => ({ ...f, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await post(`/api/lectures/${lecture.id}`, {
        action: "update",
        title: form.title,
        scheduled_at: new Date(form.when).toISOString(),
        duration_minutes: form.duration,
        late_after_minutes: form.late,
        room: form.room,
        description: form.description,
        scope: form.scope,
      });
      toast.success(t("lectureUpdated"));
      setOpen(false);
      router.refresh();
    } catch (err) {
      const code = err instanceof Error ? err.message : "SERVER_ERROR";
      setError(`errors.${["INVALID_INPUT", "INVALID_TRANSITION", "FORBIDDEN"].includes(code) ? code : "SERVER_ERROR"}`);
    } finally {
      setBusy(false);
    }
  }

  async function cancelFollowing() {
    setBusy(true);
    try {
      await post(`/api/lectures/${lecture.id}`, { action: "cancel_following" });
      toast.success(t("followingCancelled"));
      setConfirmCancel(false);
      router.refresh();
    } catch {
      toast.error(t("errors.SERVER_ERROR"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Pencil size={15} aria-hidden />
        {t("editLecture")}
      </Button>
      {lecture.series_id && (
        <Button variant="destructive-ghost" onClick={() => setConfirmCancel(true)}>
          <CalendarX2 size={15} aria-hidden />
          {t("cancelFollowing")}
        </Button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t("editLecture")}
        icon={Pencil}
        busy={busy}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              {t("cancelAction")}
            </Button>
            <Button type="submit" form="edit-lecture" loading={busy}>
              {t("save")}
            </Button>
          </>
        }
      >
        <form id="edit-lecture" className="stack-sm" onSubmit={save}>
          {error && (
            <p className="field-error" role="alert">
              {t(error)}
            </p>
          )}
          <div className="form-grid">
            <FormField label={t("title")} htmlFor="el-title" className="wide">
              <input id="el-title" className="input" required maxLength={200} value={form.title} onChange={(e) => set("title", e.target.value)} />
            </FormField>
            <FormField label={t("scheduled_at")} htmlFor="el-when" className="wide">
              <input id="el-when" className="input" type="datetime-local" required value={form.when} onChange={(e) => set("when", e.target.value)} />
            </FormField>
            <FormField label={t("duration_minutes")} htmlFor="el-dur">
              <input id="el-dur" className="input" type="number" min={1} max={480} required value={form.duration} onChange={(e) => set("duration", Number(e.target.value))} />
            </FormField>
            <FormField label={t("late_after_minutes")} htmlFor="el-late">
              <input id="el-late" className="input" type="number" min={0} max={480} required value={form.late} onChange={(e) => set("late", Number(e.target.value))} />
            </FormField>
            <FormField label={t("room")} htmlFor="el-room" optional className="wide">
              <input id="el-room" className="input" maxLength={80} value={form.room} onChange={(e) => set("room", e.target.value)} />
            </FormField>
            <FormField label={t("lectureDescription")} htmlFor="el-desc" optional className="wide">
              <textarea id="el-desc" className="input" rows={2} maxLength={1000} value={form.description} onChange={(e) => set("description", e.target.value)} />
            </FormField>
          </div>
          {lecture.series_id && (
            <fieldset className="stack-xs" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="field-label">{t("applyChanges")}</legend>
              {(["one", "following"] as const).map((s) => (
                <label key={s} className="checkbox-row">
                  <input type="radio" name="scope" checked={form.scope === s} onChange={() => set("scope", s)} />
                  <span>
                    <strong>{t(s === "one" ? "onlyThisLecture" : "thisAndFollowing")}</strong>
                    {s === "following" && <span>{t("thisAndFollowingHint")}</span>}
                  </span>
                </label>
              ))}
            </fieldset>
          )}
        </form>
      </Dialog>
      <ConfirmDialog
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        onConfirm={cancelFollowing}
        busy={busy}
        title={t("cancelFollowing")}
        description={t("cancelFollowingConfirm")}
        confirmLabel={t("cancelFollowing")}
      />
    </>
  );
}
