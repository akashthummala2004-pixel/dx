"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import QRCode from "qrcode";
import { endSession, extendSession, markManually, reviewCheckin } from "../actions";

type Checkin = { id: string; student_id: string; name: string; roll_no: string | null; checked_at: string; status: "present" | "review" | "rejected"; reasons: string[]; method: string; distance_m: number | null; has_selfie: boolean };
type Live = { open: boolean; endsAt: string; roster: number; token: string | null; slotMs: number; nextAt: number; checkins: Checkin[] };

const time = (d: string) => new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit" });

export function LiveSession({ id, title, kind, roster }: { id: string; title: string; kind: string; roster: { id: string; name: string; roll_no: string | null }[] }) {
  const [live, setLive] = useState<Live | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [projector, setProjector] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [tab, setTab] = useState<"in" | "missing">("in");
  const panel = useRef<HTMLDivElement>(null);
  const lastToken = useRef<string | null>(null);

  const poll = useCallback(async () => {
    try {
      const r = await fetch(`/api/checkin/${id}`, { cache: "no-store" });
      if (r.ok) setLive(await r.json());
    } catch { /* keep the last good state; the next poll retries */ }
  }, [id]);

  // poll every 2.5 s, and again right when the code rotates
  useEffect(() => {
    const first = setTimeout(() => void poll(), 0);
    const i = setInterval(() => void poll(), 2500);
    return () => { clearTimeout(first); clearInterval(i); };
  }, [poll]);
  useEffect(() => {
    if (!live?.open) return;
    const t = setTimeout(() => void poll(), Math.max(200, live.nextAt - Date.now() + 150));
    return () => clearTimeout(t);
  }, [live?.nextAt, live?.open, poll]);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(i); }, []);

  useEffect(() => {
    if (!live?.token || live.token === lastToken.current) return;
    lastToken.current = live.token;
    const url = `${window.location.origin}/app/checkin?s=${id}&t=${encodeURIComponent(live.token)}`;
    QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 1, width: 640, color: { dark: "#0b2f2c", light: "#ffffff" } }).then(setQr).catch(() => setQr(null));
  }, [live?.token, id]);

  useEffect(() => {
    const onFs = () => setProjector(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const run = (fn: () => Promise<{ error?: string; message?: string } | null | void>) => start(async () => {
    const r = await fn();
    setMsg(r ? r.error ?? r.message ?? null : null);
    await poll();
  });

  const present = live?.checkins.filter((c) => c.status === "present") ?? [];
  const review = live?.checkins.filter((c) => c.status === "review") ?? [];
  const seen = new Set(live?.checkins.filter((c) => c.status !== "rejected").map((c) => c.student_id));
  const missing = roster.filter((s) => !seen.has(s.id));
  const leftMs = live ? new Date(live.endsAt).getTime() - now : 0;
  const rotateIn = live ? Math.max(0, Math.ceil((live.nextAt - now) / 1000)) : 0;

  const toggleProjector = async () => {
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    else if (panel.current?.requestFullscreen) await panel.current.requestFullscreen().catch(() => setProjector((p) => !p));
    else setProjector((p) => !p);
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-5">
      {/* QR panel: this is what goes on the projector. Names and selfies are never shown here. */}
      <div ref={panel} className={`card flex flex-col items-center gap-3 p-5 lg:col-span-3 ${projector ? "fixed inset-0 z-50 justify-center !rounded-none bg-white" : ""}`}>
        {projector && <div className="text-center"><div className="font-display text-3xl font-semibold">{title}</div><div className="text-lg text-slate-600">{kind}</div></div>}
        {!live ? <div className="py-24 text-slate-500">Loading…</div> : live.open ? (
          <>
            <div className={`relative ${projector ? "w-[min(70vh,80vw)]" : "w-full max-w-sm"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {qr ? <img src={qr} alt="Attendance QR code" className="aspect-square w-full rounded-xl ring-1 ring-slate-200" /> : <div className="aspect-square w-full animate-pulse rounded-xl bg-slate-100" />}
            </div>
            <div className={`flex flex-wrap items-center justify-center gap-x-6 gap-y-1 ${projector ? "text-2xl" : "text-sm"}`}>
              <span><b className="tabular-nums">{present.length + review.length}</b> / {live.roster} checked in</span>
              <span className="text-slate-500">New code in {rotateIn}s</span>
              <span className={leftMs < 60_000 ? "text-red-600" : "text-slate-500"}>Closes in {Math.floor(Math.max(0, leftMs) / 60000)}:{String(Math.floor((Math.max(0, leftMs) % 60000) / 1000)).padStart(2, "0")}</span>
            </div>
            <p className={`text-center text-slate-600 ${projector ? "text-xl" : "text-xs"}`}>Open Mind Masters → <b>Class attendance</b> → Mark attendance → take a selfie → scan this code</p>
          </>
        ) : (
          <div className="py-16 text-center">
            <div className="text-lg font-semibold">Attendance closed</div>
            <div className="text-sm text-slate-600">{present.length} present · {review.length} to review · {missing.length} absent</div>
          </div>
        )}
        <div className="no-print flex flex-wrap justify-center gap-2">
          <button className="btn-secondary" onClick={() => void toggleProjector()}>{projector ? "Exit projector mode" : "Projector mode"}</button>
          {live?.open ? (
            <>
              <button className="btn-ghost" disabled={pending} onClick={() => run(() => extendSession(id, 5))}>+5 min</button>
              <button className="btn-primary" disabled={pending} onClick={() => { if (confirm("Close attendance for this class?")) run(() => endSession(id)); }}>End attendance</button>
            </>
          ) : live && <button className="btn-ghost" disabled={pending} onClick={() => run(() => extendSession(id, 5))}>Reopen for 5 min</button>}
        </div>
        {msg && <p className="text-sm text-slate-600">{msg}</p>}
      </div>

      {/* Lecturer's list: on the laptop, not the projector */}
      {!projector && (
        <div className="card min-w-0 p-4 lg:col-span-2">
          {review.length > 0 && (
            <div className="mb-4 rounded-lg bg-amber-50 p-3 ring-1 ring-amber-200">
              <div className="mb-2 text-sm font-semibold text-amber-900">Needs your review ({review.length})</div>
              <ul className="grid gap-2">
                {review.map((c) => (
                  <li key={c.id} className="flex items-center gap-2">
                    {c.has_selfie && <Selfie id={c.id} />}
                    <div className="min-w-0 flex-1 text-sm"><div className="truncate font-medium">{c.roll_no ? `${c.roll_no} · ` : ""}{c.name}</div><div className="text-xs text-amber-800">{c.reasons.join(" · ")}</div></div>
                    <button className="btn-secondary !px-2 !py-1 text-xs" disabled={pending} onClick={() => run(() => reviewCheckin(c.id, true))}>Approve</button>
                    <button className="btn-ghost !px-2 !py-1 text-xs text-red-700" disabled={pending} onClick={() => run(() => reviewCheckin(c.id, false))}>Reject</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mb-3 flex gap-1.5">
            <button onClick={() => setTab("in")} className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${tab === "in" ? "bg-brand-700 text-white ring-brand-700" : "ring-slate-200"}`}>Present ({present.length})</button>
            <button onClick={() => setTab("missing")} className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${tab === "missing" ? "bg-brand-700 text-white ring-brand-700" : "ring-slate-200"}`}>Not yet ({missing.length})</button>
          </div>
          {tab === "in" ? (
            present.length === 0 ? <p className="text-sm text-slate-500">No one yet. Students appear here as they scan.</p> : (
              <ul className="grid max-h-[28rem] gap-1.5 overflow-y-auto">
                {present.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 text-sm">
                    {c.has_selfie ? <Selfie id={c.id} /> : <span className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-xs">✍️</span>}
                    <div className="min-w-0 flex-1"><div className="truncate">{c.roll_no ? `${c.roll_no} · ` : ""}{c.name}</div>
                      <div className="text-xs text-slate-500">{time(c.checked_at)}{c.method === "manual" ? " · marked by you" : ""}{c.distance_m != null ? ` · ${c.distance_m >= 1000 ? `${(c.distance_m / 1000).toFixed(1)} km` : `${c.distance_m} m`} from campus` : ""}</div></div>
                    <button className="btn-ghost !px-2 !py-1 text-xs" disabled={pending} title="Remove" onClick={() => run(() => markManually(id, c.student_id, false))}>✕</button>
                  </li>
                ))}
              </ul>
            )
          ) : (
            missing.length === 0 ? <p className="text-sm text-emerald-700">Everyone has checked in.</p> : (
              <ul className="grid max-h-[28rem] gap-1 overflow-y-auto">
                {missing.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate">{s.roll_no ? `${s.roll_no} · ` : ""}{s.name}</span>
                    <button className="btn-ghost !px-2 !py-1 text-xs" disabled={pending} onClick={() => run(() => markManually(id, s.id, true))}>Mark present</button>
                  </li>
                ))}
              </ul>
            )
          )}
          <p className="mt-3 text-xs text-slate-500">&quot;Mark present&quot; is for students without a phone. Check-ins from outside campus or from a phone already used by someone else wait in review.</p>
        </div>
      )}
    </div>
  );
}

function Selfie({ id }: { id: string }) {
  const [big, setBig] = useState(false);
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/checkin/selfie/${id}`} alt="Check-in selfie" onClick={() => setBig(true)} className="h-9 w-9 shrink-0 cursor-zoom-in rounded-full object-cover ring-1 ring-slate-200" />
      {big && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-6" onClick={() => setBig(false)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/checkin/selfie/${id}`} alt="Check-in selfie" className="max-h-[80vh] rounded-2xl" />
        </div>
      )}
    </>
  );
}
