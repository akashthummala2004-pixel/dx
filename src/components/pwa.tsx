"use client";

import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

/** Registers the service worker. Production only: in development it would cache changing chunks. */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }, []);
  return null;
}

const standalone = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

/**
 * "Install app" button. Android / desktop Chrome & Edge get the native install prompt;
 * iPhone / iPad (no prompt API) get Share → Add to Home Screen instructions.
 * Hidden once installed.
 */
export function InstallButton({ className = "", tone = "dark" }: { className?: string; tone?: "dark" | "light" }) {
  const [evt, setEvt] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [help, setHelp] = useState(false);
  const [done, setDone] = useState(true);

  useEffect(() => {
    // read browser-only state after mount; the server render always starts hidden
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDone(standalone());
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as InstallEvent); };
    const onInstalled = () => { setDone(true); setEvt(null); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  if (done || (!evt && !ios)) return null;
  const style = tone === "dark" ? "bg-accent-500 text-slate-900 hover:bg-accent-400" : "bg-brand-700 text-white hover:bg-brand-800";
  return (
    <>
      <button type="button" className={`btn ${style} ${className}`}
        onClick={async () => {
          if (evt) { await evt.prompt(); const r = await evt.userChoice; if (r.outcome === "accepted") setDone(true); setEvt(null); }
          else setHelp(true);
        }}>
        Install app
      </button>
      {help && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={() => setHelp(false)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-slate-900 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="font-display text-lg font-semibold">Install on iPhone / iPad</div>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
              <li>Tap the <b>Share</b> button <span aria-hidden>⎙</span> in Safari&apos;s toolbar.</li>
              <li>Scroll and tap <b>Add to Home Screen</b>.</li>
              <li>Tap <b>Add</b>. Mind Masters opens full-screen like an app.</li>
            </ol>
            <button type="button" className="btn-primary mt-4 w-full" onClick={() => setHelp(false)}>Got it</button>
          </div>
        </div>
      )}
    </>
  );
}
