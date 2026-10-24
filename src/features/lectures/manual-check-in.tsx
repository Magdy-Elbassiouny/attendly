"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Search, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { post } from "@/lib/http-client";
import { Avatar, EmptyState } from "@/components/ui/primitives";
import { FormField } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export interface ManualCandidate {
  id: string;
  full_name: string;
  university_id: string | null;
}

const REASONS = ["manualReasonInternet", "manualReasonPhone", "manualReasonAccount"] as const;

/**
 * Lets a lecturer record attendance by hand for an enrolled student who couldn't scan
 * (no internet, phone or account problems). The reason is kept in the audit trail.
 */
export function ManualCheckIn({ sessionId, students }: { sessionId: string; students: ManualCandidate[] }) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [studentId, setStudentId] = useState("");
  const [status, setStatus] = useState<"present" | "late">("present");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students
      .filter((s) => !q || s.full_name.toLowerCase().includes(q) || (s.university_id || "").toLowerCase().includes(q))
      .slice(0, 50);
  }, [students, query]);
  const chosen = students.find((s) => s.id === studentId);

  function reset() {
    setQuery("");
    setStudentId("");
    setStatus("present");
    setReason("");
    setError("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!chosen) return;
    if (reason.trim().length < 5) {
      setError("manualReasonRequired");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await post("/api/attendance/manual", { session_id: sessionId, student_id: chosen.id, status, reason: reason.trim() });
      toast.success(t("manualRecorded", { name: chosen.full_name }));
      setOpen(false);
      reset();
      router.refresh();
    } catch (err) {
      const code = err instanceof Error ? err.message : "SERVER_ERROR";
      setError(["ALREADY_RECORDED", "NOT_ENROLLED", "INVALID_TRANSITION"].includes(code) ? `errors.${code}` : "errors.SERVER_ERROR");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          reset();
          setOpen(true);
        }}
      >
        <UserCheck size={16} aria-hidden />
        {t("manualCheckIn")}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t("manualCheckIn")}
        description={t("manualCheckInHint")}
        icon={UserCheck}
        busy={busy}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              {t("cancelAction")}
            </Button>
            <Button type="submit" form="manual-check-in" loading={busy} disabled={!chosen}>
              {t("recordAttendance")}
            </Button>
          </>
        }
      >
        <form id="manual-check-in" className="stack-sm" onSubmit={submit}>
          {error && (
            <p className="field-error" role="alert">
              {t(error)}
            </p>
          )}
          {chosen ? (
            <div className="subject-box row row-nowrap" style={{ gap: 10, textAlign: "start" }}>
              <Avatar name={chosen.full_name} />
              <span className="grow" style={{ minWidth: 0 }}>
                <strong className="truncate" style={{ display: "block" }}>
                  {chosen.full_name}
                </strong>
                <span className="text-xs muted">{chosen.university_id || "—"}</span>
              </span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setStudentId("")}>
                {t("change")}
              </Button>
            </div>
          ) : (
            <FormField label={t("student")} htmlFor="manual-search">
              <div className="input-wrap">
                <Search size={15} className="input-icon" aria-hidden />
                <input
                  id="manual-search"
                  type="search"
                  className="search"
                  value={query}
                  autoComplete="off"
                  placeholder={t("searchNameOrId")}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              {students.length === 0 ? (
                <EmptyState compact icon={UserCheck} title={t("manualNoStudents")} />
              ) : (
                <ul className="list" style={{ maxHeight: 240, overflowY: "auto" }}>
                  {matches.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        className="row row-nowrap grow"
                        style={{ gap: 10, background: "none", border: 0, padding: 0, color: "inherit", textAlign: "start", cursor: "pointer" }}
                        onClick={() => setStudentId(s.id)}
                      >
                        <Avatar name={s.full_name} />
                        <span style={{ minWidth: 0 }}>
                          <strong className="truncate" style={{ display: "block", fontWeight: 550 }}>
                            {s.full_name}
                          </strong>
                          <span className="text-xs muted">{s.university_id || "—"}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                  {matches.length === 0 && <li className="muted text-sm">{t("noStudentsFound")}</li>}
                </ul>
              )}
            </FormField>
          )}

          <div className="segmented" role="group" aria-label={t("status")}>
            {(["present", "late"] as const).map((s) => (
              <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
                {t(s)}
              </button>
            ))}
          </div>

          <FormField label={t("manualReason")} htmlFor="manual-reason" hint={t("manualReasonHint")}>
            <div className="row" style={{ gap: 6, marginBottom: 6 }}>
              {REASONS.map((k) => (
                <Button key={k} type="button" variant="outline" size="sm" onClick={() => setReason(t(k))}>
                  {t(k)}
                </Button>
              ))}
            </div>
            <textarea
              id="manual-reason"
              className="input"
              rows={2}
              maxLength={500}
              required
              minLength={5}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </FormField>
        </form>
      </Dialog>
    </>
  );
}
