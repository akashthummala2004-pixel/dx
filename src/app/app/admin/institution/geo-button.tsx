"use client";

import { useState } from "react";

/** Fills a branch's latitude/longitude inputs with this device's current position (stand in the campus centre). */
export function UseMyLocation({ latName, lngName }: { latName: string; lngName: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={(e) => {
        const form = (e.currentTarget as HTMLButtonElement).form;
        if (!("geolocation" in navigator)) { setMsg("Location not available"); return; }
        setMsg("Locating…");
        navigator.geolocation.getCurrentPosition((p) => {
          const set = (n: string, v: number) => { const el = form?.elements.namedItem(n) as HTMLInputElement | null; if (el) el.value = v.toFixed(6); };
          set(latName, p.coords.latitude); set(lngName, p.coords.longitude);
          setMsg(`±${Math.round(p.coords.accuracy)} m`);
        }, () => setMsg("Location blocked"), { enableHighAccuracy: true, timeout: 15000 });
      }}>📍 Use my location</button>
      {msg && <span className="text-xs text-slate-500">{msg}</span>}
    </span>
  );
}
