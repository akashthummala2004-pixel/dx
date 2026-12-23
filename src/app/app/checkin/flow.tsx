"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import jsQR from "jsqr";
import { checkIn, type CheckinResult } from "./actions";

type Step = "idle" | "selfie" | "scan" | "sending" | "done";
type Geo = { lat: number; lng: number; accuracy: number } | null;

const deviceId = () => {
  try {
    let id = localStorage.getItem("mm-device");
    if (!id) { id = crypto.randomUUID(); localStorage.setItem("mm-device", id); }
    return id;
  } catch { return ""; }
};

function stop(stream: MediaStream | null) { stream?.getTracks().forEach((t) => t.stop()); }

function cameraError(e: unknown) {
  const n = (e as { name?: string })?.name;
  if (n === "NotAllowedError") return "Camera permission was refused. Allow the camera for this site in your browser settings, then try again.";
  if (n === "NotFoundError") return "No camera found on this device.";
  if (!window.isSecureContext) return "The camera only works on the secure (https) site.";
  return "Couldn't start the camera. Close other apps using it and try again.";
}

/** Parse the projector QR: a link to /app/checkin?s=<session>&t=<rotating token>. */
function parseCode(text: string) {
  try {
    const u = new URL(text, window.location.origin);
    const s = u.searchParams.get("s"), t = u.searchParams.get("t");
    return s && t ? { s, t } : null;
  } catch { return null; }
}

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };

export function CheckinFlow({ scanned }: { scanned: { sessionId: string; pass: string } | null }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(scanned ? "selfie" : "idle");
  const [error, setError] = useState<string | null>(null);
  const [selfie, setSelfie] = useState<string | null>(null);
  const [result, setResult] = useState<Extract<CheckinResult, { ok: true }> | null>(null);
  const [geoState, setGeoState] = useState<"waiting" | "ok" | "denied" | "unavailable">("waiting");
  const geo = useRef<Geo>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const busy = useRef(false);
  // the <video> is re-created when switching views; re-attach the live stream whenever it mounts
  const attach = useCallback((el: HTMLVideoElement | null) => {
    video.current = el;
    if (el && stream.current && el.srcObject !== stream.current) { el.srcObject = stream.current; void el.play().catch(() => {}); }
  }, []);

  // location: ask once the student starts, keep the most accurate fix
  useEffect(() => {
    if (step === "idle" || step === "done") return;
    if (!("geolocation" in navigator)) { const t = setTimeout(() => setGeoState("unavailable"), 0); return () => clearTimeout(t); }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        if (!geo.current || p.coords.accuracy < geo.current.accuracy) geo.current = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
        setAccuracy(Math.round(geo.current.accuracy));
        setGeoState("ok");
      },
      (e) => setGeoState(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [step === "idle" || step === "done"]); // eslint-disable-line react-hooks/exhaustive-deps

  const openCamera = useCallback(async (facing: "user" | "environment") => {
    stop(stream.current);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      stream.current = s;
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); }
    } catch (e) { setError(cameraError(e)); }
  }, []);

  useEffect(() => {
    if (step !== "selfie" && step !== "scan") { stop(stream.current); stream.current = null; return; }
    const t = setTimeout(() => void openCamera(step === "selfie" ? "user" : "environment"), 0);
    return () => clearTimeout(t);
  }, [step, openCamera]);
  useEffect(() => () => stop(stream.current), []);

  const submit = useCallback(async (code: { token?: string; pass?: string; sessionId: string }) => {
    if (!selfie || busy.current) return;
    busy.current = true;
    setStep("sending");
    try {
      const r = await checkIn({ ...code, selfie, lat: geo.current?.lat ?? null, lng: geo.current?.lng ?? null, accuracy: geo.current?.accuracy ?? null, device: deviceId() });
      if (r.ok) { setResult(r); setStep("done"); router.refresh(); }
      else { setError(r.error); setStep(r.retry && !scanned ? "scan" : "selfie"); }
    } catch { setError("Network problem. Check your connection and scan again."); setStep(scanned ? "selfie" : "scan"); }
    finally { busy.current = false; }
  }, [selfie, scanned, router]);

  // QR scanning loop (native BarcodeDetector where available, jsQR everywhere else, e.g. iPhone)
  useEffect(() => {
    if (step !== "scan") return;
    let raf = 0, alive = true;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    const native = BD ? new BD({ formats: ["qr_code"] }) : null;
    const tick = async () => {
      if (!alive) return;
      const v = video.current;
      if (v && v.readyState >= 2 && v.videoWidth && ctx) {
        let text: string | null = null;
        if (native) { try { text = (await native.detect(v))[0]?.rawValue ?? null; } catch { /* fall back below */ } }
        if (!text) {
          const w = 640, h = Math.round((v.videoHeight / v.videoWidth) * w);
          canvas.width = w; canvas.height = h;
          ctx.drawImage(v, 0, 0, w, h);
          text = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" })?.data ?? null;
        }
        const code = text ? parseCode(text) : null;
        if (code && alive) { alive = false; void submit({ sessionId: code.s, token: code.t }); return; }
        if (text && !code) setError("That's not an attendance code. Scan the QR on the classroom screen.");
      }
      raf = requestAnimationFrame(() => void tick());
    };
    raf = requestAnimationFrame(() => void tick());
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [step, submit]);

  const takeSelfie = () => {
    const v = video.current;
    if (!v || !v.videoWidth) { setError("Camera isn't ready yet."); return; }
    const w = 360, h = Math.round((v.videoHeight / v.videoWidth) * w);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const x = c.getContext("2d")!;
    x.translate(w, 0); x.scale(-1, 1); // mirror, as the student saw it
    x.drawImage(v, 0, 0, w, h);
    setSelfie(c.toDataURL("image/jpeg", 0.72));
    setError(null);
    if (scanned) return; // camera-link flow submits from the confirm button
    setStep("scan");
  };

  if (step === "idle")
    return (
      <div className="mt-1 flex flex-col items-start gap-2 border-t border-slate-100 pt-3">
        <button className="btn-primary text-base" onClick={() => setStep("selfie")}>Mark attendance</button>
        <p className="text-xs text-slate-500">You&apos;ll take a selfie, then point your camera at the QR code on the classroom screen. Allow camera and location when asked.</p>
      </div>
    );

  if (step === "done" && result)
    return (
      <div className={`rounded-xl px-4 py-5 text-center ${result.status === "present" ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>
        <div className="text-4xl" aria-hidden>{result.status === "present" ? "✅" : "⏳"}</div>
        <div className="mt-1 text-lg font-semibold">{result.status === "present" ? "You're marked present" : "Sent to your lecturer for review"}</div>
        <div className="text-sm">{result.subject} · {result.kind} · {result.teacher} · {new Date(result.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</div>
        {result.reasons.length > 0 && <div className="mt-1 text-xs">Reason: {result.reasons.join(", ")}</div>}
      </div>
    );

  const steps = scanned ? ["Selfie", "Confirm"] : ["Selfie", "Scan QR"];
  const at = step === "selfie" && !(scanned && selfie) ? 0 : 1;
  return (
    <div className="mt-1 border-t border-slate-100 pt-3">
      <ol className="mb-3 flex items-center gap-2 text-xs">
        {steps.map((s, i) => (
          <li key={s} className={`flex items-center gap-1.5 ${i <= at ? "font-semibold text-brand-800" : "text-slate-400"}`}>
            <span className={`grid h-5 w-5 place-items-center rounded-full text-[11px] ${i < at ? "bg-emerald-600 text-white" : i === at ? "bg-brand-700 text-white" : "bg-slate-200"}`}>{i < at ? "✓" : i + 1}</span>{s}
            {i < steps.length - 1 && <span className="mx-1 h-px w-6 bg-slate-300" />}
          </li>
        ))}
        <li className="ml-auto text-slate-500">
          📍 {geoState === "ok" ? `Location ✓${accuracy != null ? ` (±${accuracy} m)` : ""}` : geoState === "waiting" ? "Finding location…" : geoState === "denied" ? "Location blocked: you may be sent for review" : "No location"}
        </li>
      </ol>

      {error && <p className="mb-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {step === "sending" ? (
        <div className="py-10 text-center text-sm text-slate-600">Marking your attendance…</div>
      ) : scanned && selfie ? (
        <div className="flex flex-col items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={selfie} alt="Your selfie" className="w-48 rounded-xl ring-1 ring-slate-200" />
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => setSelfie(null)}>Retake</button>
            <button className="btn-primary" onClick={() => void submit({ sessionId: scanned.sessionId, pass: scanned.pass })}>Mark me present</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3">
          <div className="relative w-full max-w-sm overflow-hidden rounded-2xl bg-black">
            <video ref={attach} playsInline muted className={`aspect-[3/4] w-full object-cover ${step === "selfie" ? "-scale-x-100" : ""}`} />
            {step === "selfie" && <div className="pointer-events-none absolute inset-[12%] rounded-[45%] border-2 border-white/70" aria-hidden />}
            {step === "scan" && <div className="pointer-events-none absolute inset-[18%] rounded-xl border-4 border-accent-400/90" aria-hidden />}
          </div>
          {step === "selfie" ? (
            <>
              <p className="text-sm text-slate-600">Fit your face in the oval, in good light.</p>
              <button className="btn-primary text-base" onClick={takeSelfie}>Take selfie</button>
            </>
          ) : (
            <>
              <p className="text-sm text-slate-600">Point the camera at the QR code on the screen. It scans automatically.</p>
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {selfie && <img src={selfie} alt="Your selfie" className="h-12 w-12 rounded-full object-cover ring-2 ring-emerald-500" />}
                <button className="btn-ghost text-sm" onClick={() => { setSelfie(null); setStep("selfie"); }}>Retake selfie</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
