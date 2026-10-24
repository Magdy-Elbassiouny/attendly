"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Camera, CameraOff, ChevronDown, Link2, ScanLine, X, ZoomIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Card } from "@/components/ui/primitives";
import type { Html5Qrcode } from "html5-qrcode";
type Phase = "idle" | "starting" | "scanning";
type Problem = "" | "denied" | "insecure" | "camera" | "invalid";
type ZoomFeature = ReturnType<ReturnType<Html5Qrcode["getRunningTrackCameraCapabilities"]>["zoomFeature"]>;
/** Zoom steps offered to students sitting far from the screen. */
const ZOOM_LEVELS = [1, 1.5, 2, 3, 4];
export function Scanner({ checkInPath = "/attendance/check-in" }: { checkInPath?: string } = {}) {
  const t = useTranslations(),
    scanner = useRef<Html5Qrcode | null>(null),
    [problem, setProblem] = useState<Problem>(""),
    [url, setUrl] = useState(""),
    [phase, setPhase] = useState<Phase>("idle"),
    [redirecting, setRedirecting] = useState(false),
    [zoom, setZoom] = useState(1),
    [maxZoom, setMaxZoom] = useState(ZOOM_LEVELS[ZOOM_LEVELS.length - 1]),
    [zooming, setZooming] = useState(false);
  const mounted = useRef(true);
  // Android Chrome can zoom the real camera; elsewhere (e.g. iPhone Safari) zoom is digital.
  const nativeZoom = useRef<ZoomFeature | null>(null);
  // Camera aspect (width / height). html5-qrcode maps the scan box assuming the video fills the
  // element without cropping, so the viewport must take the stream's shape or codes get squashed.
  const aspect = useRef<number | null>(null);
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
    el.style.width = ratio ? `min(100%, calc(62dvh * ${ratio.toFixed(4)}))` : "";
    el.style.marginInline = ratio ? "auto" : "";
  }
  function sizeReader(level: number) {
    // html5-qrcode sets its own inline position on #qr-reader, so size a wrapper instead.
    const el = document.getElementById("qr-zoom");
    if (el) el.style.inset = `${(-(level - 1) * 50).toFixed(2)}%`;
  }
  async function launch(level: number) {
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      if (!mounted.current) return;
      nativeZoom.current = null;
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
            const size = Math.floor((Math.min(w, h) * 0.68) / level);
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
      else if (!aspect.current) {
        // First run: learn the camera's shape, then restart once with a matching viewport.
        // Read the playing video (not the track settings, which can ignore rotation on iOS) and
        // wait for playback so stopping doesn't interrupt the library's play() call.
        const video = document.querySelector<HTMLVideoElement>("#qr-reader video");
        for (let i = 0; i < 40 && video && (!video.videoWidth || video.paused); i++)
          await new Promise((r) => setTimeout(r, 50));
        const w = video?.videoWidth || s.getRunningTrackSettings().width,
          h = video?.videoHeight || s.getRunningTrackSettings().height;
        aspect.current = w && h ? w / h : 1;
        await s.stop().catch(() => {});
        await launch(level);
        return;
      } else {
        try {
          const feature = s.getRunningTrackCameraCapabilities().zoomFeature();
          if (feature.isSupported() && feature.max() > feature.min()) {
            nativeZoom.current = feature;
            setMaxZoom(Math.min(feature.max(), ZOOM_LEVELS[ZOOM_LEVELS.length - 1]));
          } else setMaxZoom(ZOOM_LEVELS[ZOOM_LEVELS.length - 1]);
        } catch {
          setMaxZoom(ZOOM_LEVELS[ZOOM_LEVELS.length - 1]);
        }
        setPhase("scanning");
      }
    } catch (e) {
      setPhase("idle");
      setProblem(/NotAllowed|Permission/i.test(String(e)) ? "denied" : "camera");
    }
  }
  async function stop() {
    const s = scanner.current;
    if (s?.isScanning) await s.stop().catch(() => {});
    sizeReader(1);
    shapeViewport(null);
    setZoom(1);
    setPhase("idle");
  }
  async function changeZoom(level: number) {
    if (level === zoom || zooming) return;
    setZoom(level);
    const feature = nativeZoom.current;
    if (feature) {
      await feature.apply(Math.max(feature.min(), Math.min(feature.max(), level))).catch(() => {});
      return;
    }
    // Digital zoom: restart the reader at the new size (keeps the "scanning" state).
    setZooming(true);
    const s = scanner.current;
    if (s?.isScanning) await s.stop().catch(() => {});
    await launch(level);
    if (mounted.current) setZooming(false);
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
          <div className="segmented" role="group" aria-label={t("zoom")}>
            {ZOOM_LEVELS.filter((z) => z <= maxZoom + 0.01).map((z) => (
              <button
                key={z}
                type="button"
                aria-pressed={zoom === z}
                disabled={zooming}
                onClick={() => void changeZoom(z)}
              >
                {z}×
              </button>
            ))}
          </div>
          <span className="field-hint" style={{ flexBasis: "100%" }}>
            {t("zoomHint")}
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
