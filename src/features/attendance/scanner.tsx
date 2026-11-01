"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Camera, CameraOff, ChevronDown, Link2, Minus, Plus, ScanLine, X, ZoomIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Card } from "@/components/ui/primitives";
import type { Html5Qrcode } from "html5-qrcode";
type Phase = "idle" | "starting" | "scanning";
type Problem = "" | "denied" | "insecure" | "camera" | "invalid";
type ZoomFeature = ReturnType<ReturnType<Html5Qrcode["getRunningTrackCameraCapabilities"]>["zoomFeature"]>;
/** Zoom range offered to students sitting far from the screen. */
const MAX_ZOOM = 6;
const ZOOM_BUTTON_STEP = 0.5;
/** Digital zoom restarts the camera, so wait for the slider to settle first. */
const ZOOM_SETTLE_MS = 300;
/** Share of the viewport's shorter side read for codes; .scanner-frame in globals.css matches it. */
const SCAN_BOX = 0.92;
/** How long a scan can run before suggesting ways to help it along. */
const SLOW_SCAN_MS = 12_000;
/** Remembered per orientation, so later visits open the camera once instead of twice. */
function aspectKey() {
  return `attendly:camera-aspect:${matchMedia("(orientation: portrait)").matches ? "portrait" : "landscape"}`;
}
function rememberedAspect() {
  try {
    return Number(localStorage.getItem(aspectKey())) || null;
  } catch {
    return null;
  }
}
function rememberAspect(ratio: number) {
  try {
    localStorage.setItem(aspectKey(), String(ratio));
  } catch {
    /* The camera simply opens twice next time. */
  }
}
export function Scanner({ checkInPath = "/attendance/check-in" }: { checkInPath?: string } = {}) {
  const t = useTranslations(),
    scanner = useRef<Html5Qrcode | null>(null),
    [problem, setProblem] = useState<Problem>(""),
    [url, setUrl] = useState(""),
    [phase, setPhase] = useState<Phase>("idle"),
    [redirecting, setRedirecting] = useState(false),
    [zoom, setZoom] = useState(1),
    [maxZoom, setMaxZoom] = useState(MAX_ZOOM),
    [slowScan, setSlowScan] = useState(false);
  const mounted = useRef(true);
  // Android Chrome can zoom the real camera; elsewhere (e.g. iPhone Safari) zoom is digital.
  const nativeZoom = useRef<ZoomFeature | null>(null);
  // Camera aspect (width / height). html5-qrcode maps the scan box assuming the video fills the
  // element without cropping, so the viewport must take the stream's shape or codes get squashed.
  const aspect = useRef<number | null>(null);
  // The decoder can report the same code again before stop() finishes.
  const decoded = useRef(false);
  // Digital zoom: the level the camera runs at, the level asked for, and the pending restart.
  const runningZoom = useRef(1);
  const wantedZoom = useRef(1);
  const zoomTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const zoomRestarting = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(zoomTimer.current);
      const s = scanner.current;
      if (s?.isScanning) void s.stop().catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (phase !== "scanning") return;
    const timer = setTimeout(() => setSlowScan(true), SLOW_SCAN_MS);
    return () => clearTimeout(timer);
  }, [phase]);
  function attendanceTarget(value: string) {
    try {
      const target = new URL(value.trim());
      return target.origin === location.origin &&
        target.pathname === checkInPath &&
        target.searchParams.get("token")
        ? target
        : null;
    } catch {
      return null;
    }
  }
  function open(value: string) {
    const target = attendanceTarget(value);
    if (!target) {
      setPhase("idle");
      setProblem("invalid");
      return;
    }
    setRedirecting(true);
    location.assign(target.pathname + target.search);
  }
  async function start() {
    setProblem("");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setProblem("insecure");
      return;
    }
    setPhase("starting");
    setSlowScan(false);
    aspect.current = rememberedAspect() || aspect.current;
    await launch(1);
  }
  /**
   * Digital zoom enlarges the reader element around the viewport's centre. html5-qrcode reads
   * the scan box at on-screen size, so a larger video gives the decoder genuinely more pixels
   * of the code, not just a magnified preview.
   */
  function shapeViewport(ratio: number | null) {
    const el = document.getElementById("scanner-viewport");
    if (!el) return;
    el.style.aspectRatio = ratio ? String(ratio) : "";
    // Tall phone streams would push the controls off-screen: cap the height, keep the shape.
    el.style.width = ratio ? `min(100%, calc(74dvh * ${ratio.toFixed(4)}))` : "";
    el.style.marginInline = ratio ? "auto" : "";
  }
  function sizeReader(level: number) {
    // html5-qrcode sets its own inline position on #qr-reader, so size a wrapper instead.
    const el = document.getElementById("qr-zoom");
    if (el) el.style.inset = `${(-(level - 1) * 50).toFixed(2)}%`;
  }
  async function launch(level: number, reshaped = false) {
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      if (!mounted.current) return;
      nativeZoom.current = null;
      decoded.current = false;
      shapeViewport(aspect.current);
      sizeReader(level);
      const s = new Html5Qrcode("qr-reader", {
        verbose: false,
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      });
      scanner.current = s;
      await s.start(
        { facingMode: "environment" },
        {
          fps: 12,
          // Ask for a high-resolution stream: distant codes need the extra pixels.
          videoConstraints: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
          // Keep the box the same size on screen whatever the digital zoom.
          qrbox: (w, h) => {
            const size = Math.floor((Math.min(w, h) * SCAN_BOX) / level);
            return { width: size, height: size };
          },
        },
        (text) => {
          if (decoded.current) return;
          // Another QR code in view shouldn't end the scan: say so and keep looking.
          if (!attendanceTarget(text)) {
            setProblem("invalid");
            return;
          }
          decoded.current = true;
          setProblem("");
          navigator.vibrate?.(60);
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
      else {
        // Learn the camera's shape, and restart once if the viewport doesn't match it.
        // Read the playing video (not the track settings, which can ignore rotation on iOS) and
        // wait for playback so stopping doesn't interrupt the library's play() call.
        const video = document.querySelector<HTMLVideoElement>("#qr-reader video");
        for (let i = 0; i < 40 && video && (!video.videoWidth || video.paused); i++)
          await new Promise((r) => setTimeout(r, 50));
        const w = video?.videoWidth || s.getRunningTrackSettings().width,
          h = video?.videoHeight || s.getRunningTrackSettings().height,
          measured = w && h ? w / h : 1;
        if (!reshaped && (!aspect.current || Math.abs(aspect.current - measured) > 0.02)) {
          aspect.current = measured;
          rememberAspect(measured);
          await s.stop().catch(() => {});
          await launch(level, true);
          return;
        }
        // The stream can change shape after it starts (iOS reports landscape, then rotates). The
        // video is stretched to the viewport, so the viewport must follow or the picture squashes.
        video?.addEventListener("resize", () => {
          if (!video.videoWidth || !video.videoHeight) return;
          const ratio = video.videoWidth / video.videoHeight;
          if (aspect.current && Math.abs(aspect.current - ratio) <= 0.02) return;
          aspect.current = ratio;
          rememberAspect(ratio);
          shapeViewport(ratio);
        });
        // Keeps distant codes sharp where the browser allows it (Android Chrome).
        void Promise.resolve()
          .then(() => s.applyVideoConstraints({ advanced: [{ focusMode: "continuous" }] } as unknown as MediaTrackConstraints))
          .catch(() => {});
        try {
          const feature = s.getRunningTrackCameraCapabilities().zoomFeature();
          if (feature.isSupported() && feature.max() > feature.min()) {
            nativeZoom.current = feature;
            setMaxZoom(Math.min(feature.max(), MAX_ZOOM));
          } else setMaxZoom(MAX_ZOOM);
        } catch {
          setMaxZoom(MAX_ZOOM);
        }
        setPhase("scanning");
      }
    } catch (e) {
      setPhase("idle");
      setProblem(/NotAllowed|Permission/i.test(String(e)) ? "denied" : "camera");
    }
  }
  // Phones freeze or end the stream in the background, and rotating swaps its shape and the scan
  // box's position: reopen the camera in both cases.
  useEffect(() => {
    if (phase !== "scanning") return;
    let stopping: Promise<unknown> | null = null;
    const release = () => {
      const s = scanner.current;
      stopping = s?.isScanning ? s.stop().catch(() => {}) : Promise.resolve();
    };
    const reopen = async () => {
      await stopping;
      stopping = null;
      aspect.current = rememberedAspect() || aspect.current;
      resetZoom();
      await launch(1);
    };
    const onVisibility = () => {
      if (document.hidden) release();
      else if (stopping) void reopen();
    };
    const onRotate = () => {
      if (document.hidden) return;
      release();
      void reopen();
    };
    const orientation = matchMedia("(orientation: portrait)");
    document.addEventListener("visibilitychange", onVisibility);
    orientation.addEventListener("change", onRotate);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      orientation.removeEventListener("change", onRotate);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- launch only reads refs and setters.
  }, [phase]);
  async function stop() {
    const s = scanner.current;
    if (s?.isScanning) await s.stop().catch(() => {});
    resetZoom();
    sizeReader(1);
    shapeViewport(null);
    setProblem("");
    setSlowScan(false);
    setPhase("idle");
  }
  function resetZoom() {
    clearTimeout(zoomTimer.current);
    runningZoom.current = wantedZoom.current = 1;
    setZoom(1);
  }
  function changeZoom(value: number) {
    const level = Math.round(Math.max(1, Math.min(maxZoom, value)) * 10) / 10;
    if (level === zoom) return;
    setZoom(level);
    const feature = nativeZoom.current;
    if (feature) {
      void feature.apply(Math.max(feature.min(), Math.min(feature.max(), level))).catch(() => {});
      return;
    }
    // Digital zoom: the preview follows at once; the reader restarts at the new size once settled.
    sizeReader(level);
    wantedZoom.current = level;
    clearTimeout(zoomTimer.current);
    zoomTimer.current = setTimeout(() => void restartAtWantedZoom(), ZOOM_SETTLE_MS);
  }
  async function restartAtWantedZoom() {
    if (zoomRestarting.current) return;
    zoomRestarting.current = true;
    while (mounted.current && runningZoom.current !== wantedZoom.current) {
      runningZoom.current = wantedZoom.current;
      const s = scanner.current;
      if (s?.isScanning) await s.stop().catch(() => {});
      await launch(runningZoom.current);
    }
    zoomRestarting.current = false;
  }
  const problemCopy: Record<Exclude<Problem, "">, { title: string; body: string }> = {
    denied: { title: t("cameraDeniedTitle"), body: t("cameraDeniedBody") },
    insecure: { title: t("cameraInsecureTitle"), body: t("cameraInsecureBody") },
    camera: { title: t("cameraErrorTitle"), body: t("cameraError") },
    invalid: { title: t("invalidCodeTitle"), body: t("invalidUrl") },
  };
  return (
    <div className="scanner">
      <div id="scanner-viewport" className="scanner-viewport" aria-live="polite">
        <div id="qr-zoom" className="qr-zoom">
          <div id="qr-reader" className="qr-reader" />
        </div>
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

      {phase === "scanning" && (
        <div className="scanner-zoom">
          <span className="row text-sm muted" style={{ gap: 6 }}>
            <ZoomIn size={15} aria-hidden />
            {t("zoom")}
          </span>
          <strong className="text-sm" dir="ltr">
            {zoom.toFixed(1)}×
          </strong>
          <div className="scanner-zoom-control" dir="ltr">
            <button
              type="button"
              aria-label={t("zoomOut")}
              disabled={zoom <= 1}
              onClick={() => changeZoom(zoom - ZOOM_BUTTON_STEP)}
            >
              <Minus size={18} aria-hidden />
            </button>
            <input
              type="range"
              aria-label={t("zoom")}
              min={1}
              max={maxZoom}
              step={0.1}
              value={zoom}
              onChange={(e) => changeZoom(Number(e.target.value))}
            />
            <button
              type="button"
              aria-label={t("zoomIn")}
              disabled={zoom >= maxZoom}
              onClick={() => changeZoom(zoom + ZOOM_BUTTON_STEP)}
            >
              <Plus size={18} aria-hidden />
            </button>
          </div>
          <span className="field-hint" role="status" style={{ flexBasis: "100%" }}>
            {t(slowScan ? "scanSlowHint" : "zoomHint")}
          </span>
        </div>
      )}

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
