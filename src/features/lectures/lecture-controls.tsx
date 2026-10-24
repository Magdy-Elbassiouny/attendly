"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Ban, Download, Pause, Play, PlayCircle, QrCode, StopCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { post } from "@/lib/http-client";
import type { Lecture } from "@/types/domain";
type Action = "start" | "pause" | "resume" | "close" | "cancel";
const ICONS = { start: PlayCircle, pause: Pause, resume: Play, close: StopCircle, cancel: Ban };
/**
 * Lecture lifecycle actions. Calls `act` when provided (local demo) or the
 * lecture API; destructive transitions are confirmed first.
 */
export function LectureControls({
  lecture,
  role,
  act,
  basePath = "",
  showReport = true,
  startBlocked = false,
}: {
  lecture: Lecture;
  role: string;
  act?: (action: Action) => Promise<unknown>;
  basePath?: string;
  showReport?: boolean;
  /** The course's attendance is switched off, so starting would be refused. */
  startBlocked?: boolean;
}) {
  const t = useTranslations(),
    router = useRouter(),
    [busy, setBusy] = useState<Action | null>(null),
    [confirming, setConfirming] = useState<"close" | "cancel" | null>(null);
  async function run(action: Action) {
    setBusy(action);
    try {
      if (act) await act(action);
      else {
        await post(`/api/lectures/${lecture.id}`, { action });
        router.refresh();
      }
      setConfirming(null);
      if (action === "start") toast.success(t("sessionStarted"));
      if (action === "close") toast.success(t("sessionTerminated"));
      if (action === "cancel") toast.success(t("sessionCancelled"));
    } catch (e) {
      toast.error(t(`errors.${e instanceof Error ? e.message : "SERVER_ERROR"}`));
    } finally {
      setBusy(null);
    }
  }
  const primary: Action[] =
    lecture.state === "scheduled" ? ["start"] : lecture.state === "active" ? [lecture.paused ? "resume" : "pause"] : [];
  const canClose = lecture.state === "active";
  const canCancel = lecture.state === "scheduled" || lecture.state === "active";
  return (
    <div className="row" style={{ gap: 8 }}>
      {lecture.state === "active" && !lecture.paused && (
        <Button asChild>
          <Link href={`${basePath}/${role}/lectures/${lecture.id}/qr`}>
            <QrCode size={16} aria-hidden />
            {t("qr")}
          </Link>
        </Button>
      )}
      {primary.map((a) => {
        const Icon = ICONS[a];
        return (
          <Button
            key={a}
            variant={a === "start" ? "default" : "outline"}
            loading={busy === a}
            disabled={!!busy || (a === "start" && startBlocked)}
            title={a === "start" && startBlocked ? t("attendanceDisabledTitle") : undefined}
            onClick={() => run(a)}
          >
            <Icon size={16} aria-hidden />
            {t(a)}
          </Button>
        );
      })}
      {canClose && (
        <Button variant="outline" disabled={!!busy} onClick={() => setConfirming("close")}>
          <StopCircle size={16} aria-hidden />
          {t("close")}
        </Button>
      )}
      {showReport && (
        <Button asChild variant="ghost">
          <Link href={`${basePath}/${role}/reports?lecture=${lecture.id}`}>
            <Download size={16} aria-hidden />
            {t("exportReport")}
          </Link>
        </Button>
      )}
      {canCancel && (
        <Button variant="destructive-ghost" disabled={!!busy} onClick={() => setConfirming("cancel")}>
          <Ban size={16} aria-hidden />
          {t("cancel")}
        </Button>
      )}
      <ConfirmDialog
        open={!!confirming}
        onClose={() => setConfirming(null)}
        onConfirm={() => confirming && run(confirming)}
        busy={!!busy}
        tone={confirming === "cancel" ? "danger" : "warning"}
        title={confirming === "cancel" ? t("cancel") : t("close")}
        description={confirming === "cancel" ? t("confirmCancelSession") : t("confirmClose")}
        confirmLabel={confirming === "cancel" ? t("cancel") : t("close")}
      >
        <div className="subject-box">
          <strong>{lecture.title}</strong>
        </div>
      </ConfirmDialog>
    </div>
  );
}
