"use client";

import { useEffect, useState, useCallback } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Ban, Clock, GraduationCap, Pause, Play, QrCode, RefreshCw, StopCircle } from "lucide-react";
import { get, post } from "@/lib/http-client";
import { supabase } from "@/lib/supabase/client";
import { toast } from "sonner";
import { Card, EmptyState, PageHeader, Progress, StatCard } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/controls";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatNumber, percent } from "@/lib/format";

export interface LiveSession {
  id: string;
  title: string;
  scheduled_at: string;
  started_at: string | null;
  closes_at: string | null;
  state: string;
  paused: boolean;
  qr_version: number;
  courses: { id: string; name: string; code: string } | null;
  profiles: { id: string; full_name: string; email: string } | null;
  check_ins: number;
  roster_count: number;
}

function Countdown({ closesAt }: { closesAt: string | null }) {
  const [timeLeft, setTimeLeft] = useState<string>("--:--");

  useEffect(() => {
    if (!closesAt) return;
    const target = new Date(closesAt).getTime();

    function update() {
      const diff = Math.max(0, target - Date.now());
      const mins = Math.floor(diff / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      setTimeLeft(`${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`);
    }

    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [closesAt]);

  return (
    <span className="num" dir="ltr">
      {timeLeft}
    </span>
  );
}

type Action = "close" | "cancel" | "pause" | "resume";

export function LiveQrSessions({
  initialSessions,
  timezone = "UTC",
}: {
  initialSessions: LiveSession[];
  timezone?: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const [sessions, setSessions] = useState<LiveSession[]>(initialSessions);
  const [loading, setLoading] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [pendingAction, setPendingAction] = useState<{ session: LiveSession; action: Action } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fetchLive = useCallback(async () => {
    try {
      const res = await get<{ sessions: LiveSession[] }>("/api/super-admin/sessions");
      setSessions(res.sessions || []);
      setLastSync(new Date());
      return true;
    } catch {
      // Background poll failure is silent; the next poll or realtime event retries.
      return false;
    }
  }, []);

  // Realtime subscription + 10s auto-refresh fallback
  useEffect(() => {
    const client = supabase();
    const channel = client
      .channel("live-qr-monitor")
      .on("postgres_changes", { event: "*", schema: "public", table: "attendance_records" }, () => fetchLive())
      .on("postgres_changes", { event: "*", schema: "public", table: "lecture_sessions" }, () => fetchLive())
      .subscribe();

    const interval = setInterval(fetchLive, 10000);

    return () => {
      channel.unsubscribe();
      clearInterval(interval);
    };
  }, [fetchLive]);

  async function handleAction() {
    if (!pendingAction) return;
    setSubmitting(true);
    const { session, action } = pendingAction;
    try {
      await post("/api/super-admin/sessions", { session_id: session.id, action });
      if (action === "close" || action === "cancel") {
        setSessions((prev) => prev.filter((s) => s.id !== session.id));
        toast.success(action === "close" ? t("sessionTerminated") : t("sessionCancelled"));
      } else {
        setSessions((prev) => prev.map((s) => (s.id === session.id ? { ...s, paused: action === "pause" } : s)));
        toast.success(action === "pause" ? t("sessionPaused") : t("sessionResumed"));
      }
      setPendingAction(null);
    } catch {
      toast.error(t("errors.SERVER_ERROR"));
    } finally {
      setSubmitting(false);
    }
  }

  const n = (v: number) => formatNumber(v, locale);
  const totalCheckIns = sessions.reduce((acc, s) => acc + s.check_ins, 0);
  const totalRoster = sessions.reduce((acc, s) => acc + s.roster_count, 0);
  const pausedCount = sessions.filter((s) => s.paused).length;
  const actionLabel: Record<Action, string> = {
    close: t("closeSession"),
    cancel: t("cancelSession"),
    pause: t("pause"),
    resume: t("resume"),
  };

  return (
    <div className="stack">
      <PageHeader
        eyebrow={t("navAcademics")}
        title={t("qrSessions")}
        description={t("liveSessionsDescription")}
        actions={
          <>
            <span className="badge badge-success badge-live">{t("live")}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={async () => {
                setLoading(true);
                const ok = await fetchLive();
                setLoading(false);
                if (ok) toast.success(t("refreshed"));
                else toast.error(t("errors.NETWORK_ERROR"));
              }}
            >
              <RefreshCw size={14} className={loading ? "spin" : undefined} aria-hidden />
              {t("refresh")}
            </Button>
          </>
        }
      />

      <div className="kpi-grid cols-4">
        <StatCard label={t("activeSessions")} value={n(sessions.length)} icon={QrCode} tone="primary" />
        <StatCard label={t("liveCheckIns")} value={n(totalCheckIns)} icon={Clock} />
        <StatCard
          label={t("participation")}
          value={totalRoster ? `${percent(totalCheckIns, totalRoster)}%` : "—"}
          icon={GraduationCap}
          meta={t("ofRoster", { total: n(totalRoster) })}
        />
        <StatCard label={t("pausedSessions")} value={n(pausedCount)} icon={Pause} tone={pausedCount ? "warning" : "neutral"} />
      </div>

      {sessions.length === 0 ? (
        <Card>
          <EmptyState icon={QrCode} title={t("noActiveQrSessions")} description={t("noActiveQrSessionsHint")} />
        </Card>
      ) : (
        <div className="grid grid-2" aria-live="polite">
          {sessions.map((session) => {
            const pct = percent(session.check_ins, session.roster_count) ?? 0;
            return (
              <Card as="article" key={session.id} className="live-card">
                <div className="row between row-nowrap" style={{ alignItems: "flex-start" }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 8, marginBottom: 6 }}>
                      {session.courses?.code && <span className="code-tag">{session.courses.code}</span>}
                      {session.paused ? (
                        <StatusBadge status="paused" label={t("pausedState")} />
                      ) : (
                        <StatusBadge status="active" live label={t("acceptingCheckIns")} />
                      )}
                    </div>
                    <h3 className="truncate">{session.title}</h3>
                    <p className="text-sm muted truncate">
                      {session.profiles?.full_name || "—"} · {session.courses?.name}
                    </p>
                  </div>
                  <div className="stack-xs" style={{ alignItems: "flex-end", flexShrink: 0 }}>
                    <span className="text-xs muted">{t("remainingTime")}</span>
                    <strong className="text-lg">
                      <Countdown closesAt={session.closes_at} />
                    </strong>
                  </div>
                </div>

                <div className="stack-xs">
                  <div className="row between text-sm">
                    <span>
                      {t("checkedInOf", { count: n(session.check_ins), total: n(session.roster_count) })}
                    </span>
                    <strong className="num">{pct}%</strong>
                  </div>
                  <Progress value={pct} size="lg" label={t("participation")} />
                </div>

                <div className="row between" style={{ paddingTop: 12, borderTop: "1px solid var(--border)" }}>
                  <span className="text-xs muted">
                    {session.started_at
                      ? t("startedAt", {
                          time: formatDateTime(session.started_at, locale, timezone, {
                            timeStyle: "short",
                          }),
                        })
                      : null}
                    {lastSync && ` · ${t("synced")}`}
                  </span>
                  <div className="row" style={{ gap: 6 }}>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPendingAction({ session, action: session.paused ? "resume" : "pause" })}
                    >
                      {session.paused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}
                      {session.paused ? t("resume") : t("pause")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setPendingAction({ session, action: "close" })}>
                      <StopCircle size={14} aria-hidden />
                      {t("closeSession")}
                    </Button>
                    <Button
                      variant="destructive-ghost"
                      size="icon-sm"
                      onClick={() => setPendingAction({ session, action: "cancel" })}
                      aria-label={`${t("cancelSession")}: ${session.title}`}
                      title={t("cancelSession")}
                    >
                      <Ban size={14} />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={!!pendingAction}
        onClose={() => setPendingAction(null)}
        onConfirm={handleAction}
        busy={submitting}
        tone={
          pendingAction?.action === "cancel" ? "danger" : pendingAction?.action === "close" ? "warning" : "primary"
        }
        title={pendingAction ? actionLabel[pendingAction.action] : ""}
        description={
          pendingAction?.action === "close"
            ? t("confirmCloseSession")
            : pendingAction?.action === "cancel"
              ? t("confirmCancelSession")
              : pendingAction?.action === "pause"
                ? t("confirmPauseSession")
                : t("confirmResumeSession")
        }
        confirmLabel={pendingAction ? actionLabel[pendingAction.action] : ""}
      >
        {pendingAction && (
          <div className="subject-box">
            <strong>{pendingAction.session.title}</strong>
            <span className="muted">
              {pendingAction.session.courses?.code} · {pendingAction.session.courses?.name}
            </span>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
