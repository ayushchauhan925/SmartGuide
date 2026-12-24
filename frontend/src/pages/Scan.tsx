import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import jsQR from "jsqr";
import { Camera, ImageUp, Loader2, ScanLine, TriangleAlert } from "lucide-react";
import { SiteHeader } from "@/components/visitor/SiteHeader";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

/** Pull the artefact id out of any SmartGuide QR link, whatever host it was printed with. */
function artefactIdFrom(text: string): string | null {
  return /\/a\/([A-Za-z0-9-]{6,})/.exec(text)?.[1] ?? null;
}

/** Decode one region: the centred `crop` fraction of the source, scaled so its long side is at most `maxSide`. */
function decodeRegion(
  source: CanvasImageSource, width: number, height: number, canvas: HTMLCanvasElement, crop: number, maxSide: number
): string | null {
  const sw = width * crop;
  const sh = height * crop;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, (width - sw) / 2, (height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(data, canvas.width, canvas.height, { inversionAttempts: "attemptBoth" })?.data ?? null;
}

// Photos: phone cameras shoot ~4000px wide and the code is often a small part of the frame,
// so try the whole picture at two sizes, then zoom into the middle where people aim.
const PHOTO_PASSES: [crop: number, maxSide: number][] = [[1, 1000], [1, 1600], [0.6, 1000], [0.4, 800]];
// Live video: frames are small; alternate whole frame and centre so each tick stays fast.
const LIVE_PASSES: [crop: number, maxSide: number][] = [[1, 720], [0.6, 640]];

interface Detector { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> }

/** The browser's built-in barcode reader (Chrome on Android, HTTPS only) is far better than jsQR. */
async function nativeDetector(): Promise<Detector | null> {
  const BD = (window as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector;
  if (!BD) return null;
  try {
    return (await BD.getSupportedFormats()).includes("qr_code") ? new BD({ formats: ["qr_code"] }) : null;
  } catch {
    return null;
  }
}

async function decode(
  source: CanvasImageSource, width: number, height: number, canvas: HTMLCanvasElement,
  passes: [number, number][], detector: Detector | null
): Promise<string | null> {
  if (detector) {
    try {
      const found = await detector.detect(source);
      if (found[0]?.rawValue) return found[0].rawValue;
    } catch { /* fall back to jsQR */ }
  }
  for (const [crop, maxSide] of passes) {
    const text = decodeRegion(source, width, height, canvas, crop, maxSide);
    if (text) return text;
  }
  return null;
}

export default function ScanPage() {
  useDocumentTitle("Scan a QR code");
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Live camera needs HTTPS (or localhost); over plain http on Wi-Fi we fall back to taking a photo.
  const canStream = typeof window !== "undefined" && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

  const handleResult = useCallback(
    (text: string) => {
      const id = artefactIdFrom(text);
      if (id) navigate(`/a/${id}`);
      else setError(`This QR code isn't a SmartGuide exhibit code. It contains: ${text.slice(0, 120)}`);
    },
    [navigate]
  );

  useEffect(() => {
    if (!canStream) return;
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then(async (s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        const video = videoRef.current!;
        video.srcObject = s;
        video.play().catch(() => {});
        setLive(true);
        const detector = await nativeDetector();
        let frame = 0;
        const tick = async () => {
          if (stopped) return;
          if (video.readyState >= 2 && canvasRef.current) {
            const pass = LIVE_PASSES[frame++ % LIVE_PASSES.length];
            const text = await decode(video, video.videoWidth, video.videoHeight, canvasRef.current, [pass], detector);
            if (text && !stopped) {
              stopped = true;
              handleResult(text);
              return;
            }
          }
          timer = window.setTimeout(tick, 200);
        };
        tick();
      })
      .catch(() => setLive(false));

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [canStream, handleResult]);

  const onFile = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy(true);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      // Let the "Reading code…" spinner paint before the (synchronous) jsQR passes run
      await new Promise((r) => setTimeout(r, 30));
      const text = canvasRef.current
        ? await decode(img, img.naturalWidth, img.naturalHeight, canvasRef.current, PHOTO_PASSES, await nativeDetector())
        : null;
      URL.revokeObjectURL(url);
      setBusy(false);
      if (text) handleResult(text);
      else setError("Couldn't find a QR code in that photo. Hold the phone closer so the code fills about half the screen, avoid glare, and try again.");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setBusy(false);
      setError("That file couldn't be opened as an image.");
    };
    img.src = url;
  };

  return (
    <div className="sg-visitor min-h-screen" style={{ background: "var(--sg-paper)", color: "var(--sg-text)" }}>
      <section className="sg-hero-bg sg-grain min-h-screen text-white">
        <SiteHeader tone="dark" />
        <div className="mx-auto flex max-w-md flex-col items-center px-6 pb-16 pt-10 text-center">
          <p className="sg-reveal sg-eyebrow" style={{ color: "#E2C27A" }}>Beside every exhibit</p>
          <h1
            className="sg-reveal mt-3 font-display font-bold tracking-tight"
            style={{ fontSize: "clamp(2.2rem, 8vw, 3.2rem)", ["--d" as string]: "60ms" }}
          >
            Scan a <em className="sg-gold-text italic">QR code</em>
          </h1>

          {/* Viewfinder: live camera when allowed, otherwise an illustrated frame */}
          <div
            className="sg-reveal relative mt-8 aspect-square w-full max-w-[300px] overflow-hidden rounded-3xl"
            style={{ ["--d" as string]: "120ms", background: "rgba(255,255,255,0.04)", boxShadow: "inset 0 0 0 1px rgba(226,194,122,0.25)" }}
          >
            <video ref={videoRef} playsInline muted className={`h-full w-full object-cover ${live ? "" : "hidden"}`} />
            {!live && (
              <div className="flex h-full w-full items-center justify-center">
                <ScanLine className="h-20 w-20" style={{ color: "#E2C27A" }} strokeWidth={1.2} />
              </div>
            )}
            {/* corner brackets */}
            {["left-4 top-4 border-l-2 border-t-2", "right-4 top-4 border-r-2 border-t-2", "bottom-4 left-4 border-b-2 border-l-2", "bottom-4 right-4 border-b-2 border-r-2"].map((c) => (
              <span key={c} className={`absolute h-8 w-8 rounded-[6px] ${c}`} style={{ borderColor: "#E2C27A" }} />
            ))}
          </div>

          <p className="sg-reveal mt-5 text-sm text-stone-400" style={{ ["--d" as string]: "180ms" }}>
            {live
              ? "Point your camera at the code. It opens automatically."
              : "Take a photo of the code beside the exhibit and we'll open its story."}
          </p>

          {busy && (
            <p className="mt-4 flex items-center gap-2 text-sm text-stone-300">
              <Loader2 className="h-4 w-4 animate-spin" /> Reading code…
            </p>
          )}

          {error && (
            <p className="mt-4 flex items-start gap-2 rounded-xl bg-red-500/10 px-4 py-3 text-left text-sm text-red-200">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> <span className="break-all">{error}</span>
            </p>
          )}

          <div className="sg-reveal mt-7 flex w-full flex-col gap-3" style={{ ["--d" as string]: "240ms" }}>
            <label className="sg-btn-gold w-full cursor-pointer justify-center">
              <Camera className="h-4 w-4" /> {live ? "Take a photo instead" : "Open camera"}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }}
              />
            </label>
            <label className="sg-btn-ghost w-full cursor-pointer justify-center">
              <ImageUp className="h-4 w-4" /> Choose from gallery
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }}
              />
            </label>
          </div>

          <p className="mt-6 text-xs text-stone-500">Your phone's own camera app can scan the codes too.</p>
        </div>
      </section>
      <canvas ref={canvasRef} className="hidden" />
    </div>
  );
}
