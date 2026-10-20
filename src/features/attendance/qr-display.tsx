"use client";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Maximize, Minimize, PauseCircle, RefreshCw, ShieldAlert, StopCircle, Users } from "lucide-react";
import { toast } from "sonner";
import { post } from "@/lib/http-client";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/controls";
import { formatNumber, percent } from "@/lib/format";

function useCountdown(target: string | null | undefined) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!target) return;
    const end = new Date(target).getTime();
    const tick = () => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [target]);
  return left;
}
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

export function QrDisplay({
  id,
  title,
  endpoint,
  course,
  checkedIn,
  roster,
  closesAt,
  backHref,
  live,
}: {
  id: string;
  title: string;
  endpoint?: string;
  course?: { code: string; name: string } | null;
  checkedIn?: number | null;
  roster?: number | null;
  closesAt?: string | null;
  backHref?: string;
  live?: React.ReactNode;
}) {
  const t = useTranslations(),
    locale = useLocale(),
    router = useRouter(),
    panel = useRef<HTMLDivElement>(null),
    [image, setImage] = useState(""),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [left, setLeft] = useState(0),
    [ttl, setTtl] = useState(0),
    [fullscreen, setFullscreen] = useState(false),
    [confirmClose, setConfirmClose] = useState(false),
    [closing, setClosing] = useState(false);
  const sessionLeft = useCountdown(closesAt);
  useEffect(() => {
    let stopped = false,
      timer: ReturnType<typeof setTimeout>,
      expiry = 0;
    async function refresh() {
      setImage("");
      setError("");
      try {
        const result = await post<{ url: string; ttl: number }>(endpoint || `/api/lectures/${id}`, {
          action: "qr",
          id,
        });
        const png = await QRCode.toDataURL(result.url, {
          width: 650,
          margin: 2,
          errorCorrectionLevel: "M",
        });
        if (stopped) return;
        setImage(png);
        expiry = Date.now() + result.ttl * 1000;
        setLeft(result.ttl);
        setTtl(result.ttl);
        timer = setTimeout(refresh, result.ttl * 1000);
      } catch (e) {
        if (stopped) return;
        setError(e instanceof Error ? e.message : "SERVER_ERROR");
      }
    }
    void refresh();
    const tick = setInterval(() => {
      const n = Math.max(0, Math.ceil((expiry - Date.now()) / 1000));
      setLeft(n);
      if (n === 0) setImage("");
    }, 1000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [id, retry, endpoint]);
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === panel.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  async function closeSession() {
    setClosing(true);
    try {
      if (endpoint) await post(endpoint, { action: "close", id });
      else await post(`/api/lectures/${id}`, { action: "close" });
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      toast.success(t("sessionTerminated"));
      setConfirmClose(false);
      if (backHref) router.push(backHref);
      else router.refresh();
    } catch (e) {
      toast.error(t(`errors.${e instanceof Error ? e.message : "SERVER_ERROR"}`));
    } finally {
      setClosing(false);
    }
  }

  const closed = error === "SESSION_CLOSED";
  const rate = checkedIn != null && roster ? percent(checkedIn, roster) : null;
  const n = (v: number | null | undefined) => formatNumber(v, locale);

  return (
    <div className="qr-presentation" ref={panel}>
      <div className="stack-sm hide-fullscreen" style={{ marginBottom: 16 }}>
        {backHref && (
          <Link className="back-link" href={backHref}>
            <ArrowLeft size={15} className="flip-rtl" aria-hidden />
            {t("backToLecture")}
          </Link>
        )}
      </div>
      <div className="qr-stage">
        <section className="card qr-stage-main" aria-label={t("qrCode")}>
          <div className={`qr-frame ${!image ? "is-stale" : ""}`}>
            {image && <Image unoptimized src={image} width={650} height={650} alt={t("qrAlt", { title })} />}
            {!image && (
              <div className="qr-overlay-state" role={error ? "alert" : "status"}>
                {closed ? (
                  <>
                    <PauseCircle size={40} aria-hidden />
                    <strong>{t("sessionNotAccepting")}</strong>
                    <span className="text-sm">{t("errors.SESSION_CLOSED")}</span>
                  </>
                ) : error ? (
                  <>
                    <ShieldAlert size={40} aria-hidden />
                    <strong>{t("qrUnavailable")}</strong>
                    <span className="text-sm">{t(`errors.${error}`)}</span>
                  </>
                ) : (
                  <>
                    <RefreshCw size={32} className="spin" aria-hidden />
                    <span className="text-sm">{t("generatingQr")}</span>
                  </>
                )}
              </div>
            )}
          </div>
          {image && ttl > 0 && (
            <div className="qr-countdown" aria-live="off">
              <RefreshCw size={14} aria-hidden />
              <span className="grow">
                <Progress value={(left / ttl) * 100} label={t("qrRefresh")} />
              </span>
              <strong>{left}s</strong>
            </div>
          )}
          <p className="text-sm muted" style={{ maxWidth: 440 }}>
            {t("qrHint")}
          </p>
          {error && !closed && (
            <Button onClick={() => setRetry((v) => v + 1)}>
              <RefreshCw size={15} aria-hidden />
              {t("retry")}
            </Button>
          )}
        </section>

        <aside className="card qr-side">
          <div className="stack-sm">
            <div className="row" style={{ gap: 8 }}>
              {closed ? (
                <StatusBadge status="closed" label={t("notAccepting")} />
              ) : (
                <StatusBadge status="active" live label={t("acceptingCheckIns")} />
              )}
              {live}
            </div>
            {course && (
              <span className="row text-sm muted" style={{ gap: 8 }}>
                <span className="code-tag">{course.code}</span>
                <span className="truncate">{course.name}</span>
              </span>
            )}
            <h1>{title}</h1>
          </div>

          {checkedIn != null && (
            <div className="stack-sm">
              <span className="row text-sm muted" style={{ gap: 6 }}>
                <Users size={15} aria-hidden />
                {t("studentsCheckedIn")}
              </span>
              <div className="qr-big-number" aria-live="polite">
                {n(checkedIn)}
                {roster != null && <small> / {n(roster)}</small>}
              </div>
              {rate !== null && (
                <>
                  <Progress value={rate} size="lg" label={t("participation")} />
                  <span className="text-sm muted">{t("ofRosterPresent", { rate: String(rate) })}</span>
                </>
              )}
            </div>
          )}

          {sessionLeft !== null && (
            <dl className="kv">
              <div>
                <dt>{t("remainingTime")}</dt>
                <dd className="num text-lg" dir="ltr">
                  {mmss(sessionLeft)}
                </dd>
              </div>
              <div>
                <dt>{t("qrValidity")}</dt>
                <dd className="num text-lg">{ttl ? `${ttl}s` : "—"}</dd>
              </div>
            </dl>
          )}

          <div className="stack-sm" style={{ marginTop: "auto" }}>
            <Button
              variant="outline"
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen();
                else void panel.current?.requestFullscreen();
              }}
            >
              {fullscreen ? <Minimize size={16} aria-hidden /> : <Maximize size={16} aria-hidden />}
              {t(fullscreen ? "exitFullscreen" : "fullscreen")}
            </Button>
            {!closed && (
              <Button variant="destructive-ghost" onClick={() => setConfirmClose(true)}>
                <StopCircle size={16} aria-hidden />
                {t("close")}
              </Button>
            )}
            <p className="note hide-fullscreen">{t("qrWarning")}</p>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        onConfirm={closeSession}
        busy={closing}
        tone="warning"
        title={t("close")}
        description={t("confirmClose")}
        confirmLabel={t("close")}
      />
    </div>
  );
}
