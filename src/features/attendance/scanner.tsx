"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Camera, CameraOff, ChevronDown, Link2, ScanLine, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Card } from "@/components/ui/primitives";
import type { Html5Qrcode } from "html5-qrcode";
type Phase = "idle" | "starting" | "scanning";
type Problem = "" | "denied" | "insecure" | "camera" | "invalid";
export function Scanner({ checkInPath = "/attendance/check-in" }: { checkInPath?: string } = {}) {
  const t = useTranslations(),
    scanner = useRef<Html5Qrcode | null>(null),
    [problem, setProblem] = useState<Problem>(""),
    [url, setUrl] = useState(""),
    [phase, setPhase] = useState<Phase>("idle"),
    [redirecting, setRedirecting] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const s = scanner.current;
      if (s?.isScanning) void s.stop().catch(() => {});
    };
  }, []);
  function open(value: string) {
    try {
      const target = new URL(value.trim());
      if (
        target.origin !== location.origin ||
        target.pathname !== checkInPath ||
        !target.searchParams.get("token")
      )
        throw new Error();
      setRedirecting(true);
      location.assign(target.pathname + target.search);
    } catch {
      setPhase("idle");
      setProblem("invalid");
    }
  }
  async function start() {
    setProblem("");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setProblem("insecure");
      return;
    }
    setPhase("starting");
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      if (!mounted.current) return;
      const s = new Html5Qrcode("qr-reader");
      scanner.current = s;
      await s.start(
        { facingMode: "environment" },
        {
          fps: 10,
          qrbox: (w, h) => {
            const size = Math.floor(Math.min(w, h) * 0.68);
            return { width: size, height: size };
          },
        },
        (text) => {
          void s
            .stop()
            .then(() => {
              setPhase("idle");
              open(text);
            })
            .catch(() => {
              setPhase("idle");
              setProblem("camera");
            });
        },
        () => {},
      );
      if (!mounted.current && s.isScanning) await s.stop();
      else setPhase("scanning");
    } catch (e) {
      setPhase("idle");
      setProblem(/NotAllowed|Permission/i.test(String(e)) ? "denied" : "camera");
    }
  }
  async function stop() {
    const s = scanner.current;
    if (s?.isScanning) await s.stop().catch(() => {});
    setPhase("idle");
  }
  const problemCopy: Record<Exclude<Problem, "">, { title: string; body: string }> = {
    denied: { title: t("cameraDeniedTitle"), body: t("cameraDeniedBody") },
    insecure: { title: t("cameraInsecureTitle"), body: t("cameraInsecureBody") },
    camera: { title: t("cameraErrorTitle"), body: t("cameraError") },
    invalid: { title: t("invalidCodeTitle"), body: t("invalidUrl") },
  };
  return (
    <div className="scanner">
      <div className="scanner-viewport" aria-live="polite">
        <div id="qr-reader" className="qr-reader" />
        {phase === "scanning" && (
          <div className="scanner-frame" aria-hidden>
            <span />
            <div className="scanner-line" />
          </div>
        )}
        {phase !== "scanning" && (
          <div className="scanner-idle">
            {phase === "starting" || redirecting ? (
              <>
                <span className="spinner" style={{ width: 28, height: 28 }} aria-hidden />
                <p>{t(redirecting ? "openingAttendance" : "startingCamera")}</p>
              </>
            ) : problem && problem !== "invalid" ? (
              <>
                <CameraOff size={36} aria-hidden />
                <strong>{problemCopy[problem].title}</strong>
                <p>{problemCopy[problem].body}</p>
              </>
            ) : (
              <>
                <ScanLine size={40} aria-hidden />
                <strong>{t("scanReadyTitle")}</strong>
                <p>{t("cameraHint")}</p>
              </>
            )}
          </div>
        )}
      </div>

      {problem === "invalid" && (
        <Alert tone="danger" icon={AlertTriangle} title={problemCopy.invalid.title}>
          {problemCopy.invalid.body}
        </Alert>
      )}

      {phase === "scanning" ? (
        <Button variant="outline" size="lg" className="btn-block" onClick={stop}>
          <X size={18} aria-hidden />
          {t("stopCamera")}
        </Button>
      ) : (
        <Button size="xl" className="btn-block" onClick={start} loading={phase === "starting"} disabled={redirecting}>
          <Camera size={20} aria-hidden />
          {t(problem && problem !== "invalid" ? "retryCamera" : problem === "invalid" ? "scanAgain" : "camera")}
        </Button>
      )}

      <Card>
        <ol className="steps">
          <li>{t("scanStep1")}</li>
          <li>{t("scanStep2")}</li>
          <li>{t("scanStep3")}</li>
        </ol>
      </Card>

      <details className="disclosure">
        <summary>
          <span className="row" style={{ gap: 8 }}>
            <Link2 size={15} aria-hidden />
            {t("manualUrlTitle")}
          </span>
          <ChevronDown size={16} aria-hidden />
        </summary>
        <div>
          <form
            className="stack-sm"
            onSubmit={(e) => {
              e.preventDefault();
              open(url);
            }}
          >
            <label className="field">
              {t("manualUrl")}
              <input
                required
                type="url"
                inputMode="url"
                dir="ltr"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={`https://…${checkInPath}?token=…`}
              />
              <span className="field-hint">{t("manualUrlHint")}</span>
            </label>
            <Button type="submit" variant="outline" disabled={!url || redirecting}>
              {t("openUrl")}
            </Button>
          </form>
        </div>
      </details>
    </div>
  );
}
