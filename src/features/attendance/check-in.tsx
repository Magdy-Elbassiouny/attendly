"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  BadgeCheck,
  CheckCircle2,
  Clock,
  Lock,
  QrCode,
  RotateCcw,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  TimerOff,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { post } from "@/lib/http-client";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/controls";
import { formatDateTime } from "@/lib/format";

type Outcome = { icon: LucideIcon; tone: "success" | "warning" | "danger" | "info"; title: string; body: string; retry?: boolean; rescan?: boolean };

export function CheckIn({
  token,
  endpoint = "/api/attendance",
  scanHref = "/student/scan",
  homeHref = "/student/dashboard",
}: {
  token: string;
  endpoint?: string;
  scanHref?: string;
  homeHref?: string;
}) {
  const t = useTranslations(),
    locale = useLocale(),
    [lecture, setLecture] = useState<{ title: string; course: string; closes_at?: string; ticket?: string } | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState<{ status: string; recorded_at?: string } | null>(null),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    post<{ title: string; course: string; closes_at?: string; ticket?: string }>(endpoint, { token, preview: true, action: "preview" })
      .then((v) => {
        if (alive) {
          setLecture(v);
          setError("");
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [token, attempt, endpoint]);
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      // The preview's ticket keeps "Confirm" working for a minute after the code rotates.
      const data = await post<{ status: string; recorded_at?: string }>(
        endpoint,
        lecture?.ticket ? { ticket: lecture.ticket, action: "check-in" } : { token, action: "check-in" },
      );
      setResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "SERVER_ERROR");
    } finally {
      setBusy(false);
    }
  }
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const outcomes: Record<string, Outcome> = {
    ALREADY_RECORDED: { icon: BadgeCheck, tone: "info", title: t("alreadyRecordedTitle"), body: t("errors.ALREADY_RECORDED") },
    INVALID_QR: { icon: TimerOff, tone: "warning", title: t("expiredQrTitle"), body: t("errors.INVALID_QR"), rescan: true },
    SESSION_CLOSED: { icon: Lock, tone: "warning", title: t("sessionClosedTitle"), body: t("errors.SESSION_CLOSED") },
    NOT_ENROLLED: { icon: ShieldAlert, tone: "danger", title: t("notEnrolledTitle"), body: t("errors.NOT_ENROLLED") },
    FORBIDDEN: { icon: ShieldAlert, tone: "danger", title: t("unauthorizedTitle"), body: t("errors.FORBIDDEN") },
    ACCOUNT_DEACTIVATED: { icon: ShieldAlert, tone: "danger", title: t("accountDeactivatedTitle"), body: t("accountDeactivatedBody") },
    COURSE_ATTENDANCE_DISABLED: { icon: Lock, tone: "warning", title: t("attendanceDisabledTitle"), body: t("errors.COURSE_ATTENDANCE_DISABLED") },
    UNAUTHENTICATED: { icon: ShieldAlert, tone: "danger", title: t("unauthorizedTitle"), body: t("errors.UNAUTHENTICATED") },
    RATE_LIMIT: { icon: Clock, tone: "warning", title: t("slowDownTitle"), body: t("errors.RATE_LIMIT"), retry: true },
    DEVICE_MISMATCH: { icon: Smartphone, tone: "danger", title: t("deviceMismatchTitle"), body: t("errors.DEVICE_MISMATCH") },
    DEVICE_IN_USE: { icon: Smartphone, tone: "danger", title: t("deviceInUseTitle"), body: t("errors.DEVICE_IN_USE") },
    NETWORK_ERROR: { icon: WifiOff, tone: "danger", title: t("connectionTitle"), body: t("errors.NETWORK_ERROR"), retry: true },
  };
  const failure = error ? (outcomes[error] ?? { icon: ShieldAlert, tone: "danger", title: t("errorTitle"), body: t("errors.SERVER_ERROR"), retry: true }) : null;

  if (result) {
    return (
      <section className="card result tone-success" role="status" aria-live="polite">
        <span className="result-icon" aria-hidden>
          <CheckCircle2 size={38} />
        </span>
        <div className="stack-xs">
          <h1>{t("confirmed")}</h1>
          <p>{t("confirmedBody")}</p>
        </div>
        <dl className="kv">
          <div>
            <dt>{t("course_id")}</dt>
            <dd>{lecture?.course || "—"}</dd>
          </div>
          <div>
            <dt>{t("lecture")}</dt>
            <dd>{lecture?.title || "—"}</dd>
          </div>
          <div>
            <dt>{t("recorded_at")}</dt>
            <dd className="num">{result.recorded_at ? formatDateTime(result.recorded_at, locale, tz) : "—"}</dd>
          </div>
          <div>
            <dt>{t("status")}</dt>
            <dd>
              <StatusBadge status={result.status} />
            </dd>
          </div>
        </dl>
        <div className="row">
          <Button asChild>
            <Link href={homeHref}>{t("goToDashboard")}</Link>
          </Button>
        </div>
      </section>
    );
  }
  if (failure) {
    const Icon = failure.icon;
    return (
      <section
        className={`card result tone-${failure.tone === "info" ? "success" : failure.tone}`}
        role="alert"
      >
        <span className="result-icon" aria-hidden>
          <Icon size={34} />
        </span>
        <div className="stack-xs">
          <h1>{failure.title}</h1>
          <p>{failure.body}</p>
        </div>
        {lecture && (
          <div className="subject-box" style={{ width: "100%", textAlign: "start" }}>
            <strong>{lecture.title}</strong>
            <span className="muted">{lecture.course}</span>
          </div>
        )}
        {error === "DEVICE_MISMATCH" && <DeviceRequest />}
        <div className="row">
          {failure.retry && (
            <Button onClick={() => (lecture ? confirm() : setAttempt((v) => v + 1))} loading={busy}>
              <RotateCcw size={16} aria-hidden />
              {t("retry")}
            </Button>
          )}
          {(failure.rescan || !failure.retry) && error !== "ALREADY_RECORDED" && (
            <Button asChild variant={failure.retry ? "outline" : "default"}>
              <Link href={scanHref}>
                <ScanLine size={16} aria-hidden />
                {t("scanAgain")}
              </Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <Link href={homeHref}>{t("goToDashboard")}</Link>
          </Button>
        </div>
      </section>
    );
  }
  return (
    <section className="card result" aria-busy={!lecture}>
      <span className="result-icon" aria-hidden>
        {lecture ? <ShieldCheck size={34} /> : <QrCode size={34} />}
      </span>
      <div className="stack-xs">
        <h1>{t("checkIn")}</h1>
        <p>{t("checkInDescription")}</p>
      </div>
      {lecture ? (
        <>
          <dl className="kv">
            <div>
              <dt>{t("course_id")}</dt>
              <dd>{lecture.course}</dd>
            </div>
            <div>
              <dt>{t("lecture")}</dt>
              <dd>{lecture.title}</dd>
            </div>
            {lecture.closes_at && (
              <div>
                <dt>{t("acceptingUntil")}</dt>
                <dd className="num">{formatDateTime(lecture.closes_at, locale, tz, { timeStyle: "short" })}</dd>
              </div>
            )}
          </dl>
          <Button size="xl" className="btn-block" loading={busy} onClick={confirm}>
            <CheckCircle2 size={20} aria-hidden />
            {t(busy ? "recording" : "checkIn")}
          </Button>
          <p className="note">{t("checkInPrivacy")}</p>
        </>
      ) : (
        <div className="stack-sm" style={{ width: "100%" }}>
          <span className="skeleton" style={{ height: 64 }} />
          <span className="skeleton" style={{ height: 52 }} />
          <span className="sr-only">{t("loading")}</span>
        </div>
      )}
    </section>
  );
}

/** Lets a student on a new phone ask the administration to move their account to it. */
function DeviceRequest() {
  const t = useTranslations(),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false),
    [error, setError] = useState("");
  if (sent) {
    return (
      <p className="subject-box" role="status" style={{ width: "100%", textAlign: "start" }}>
        {t("deviceRequestSent")}
      </p>
    );
  }
  return (
    <form
      className="stack-sm"
      style={{ width: "100%", textAlign: "start" }}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await post("/api/attendance/device-request", { reason });
          setSent(true);
        } catch (err) {
          setError(err instanceof Error ? err.message : "SERVER_ERROR");
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="field">
        <span>
          {t("deviceRequestReason")}
          <span className="optional"> · {t("optional")}</span>
        </span>
        <textarea
          className="input"
          rows={2}
          maxLength={500}
          value={reason}
          placeholder={t("deviceRequestPlaceholder")}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {error && (
        <small className="field-error" role="alert">
          {t(`errors.${error}`)}
        </small>
      )}
      <Button type="submit" loading={busy}>
        <Smartphone size={16} aria-hidden />
        {t("requestDeviceChange")}
      </Button>
    </form>
  );
}
