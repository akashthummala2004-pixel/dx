"use client";

import { useState, useTransition } from "react";

type Result = { ok?: boolean; message?: string; error?: string } | void;

/** Button that runs a bound server action and shows its result message. */
export function ActionButton({ action, children, className = "btn-secondary", pending = "Working…", confirm }: {
  action: () => Promise<Result>;
  children: React.ReactNode;
  className?: string;
  pending?: string;
  confirm?: string;
}) {
  const [isPending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  return (
    <span className="inline-flex flex-col items-end">
      <button
        className={className}
        disabled={isPending}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          setMsg(null);
          start(async () => {
            try {
              const r = await action();
              if (r && (r.message || r.error)) setMsg({ text: r.error ?? r.message!, error: !!r.error });
            } catch (e) {
              if ((e as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw e;
              setMsg({ text: (e as Error).message || "Something went wrong", error: true });
            }
          });
        }}
      >
        {isPending ? pending : children}
      </button>
      {msg && <span className={`mt-1 max-w-xs text-right text-xs ${msg.error ? "text-red-600" : "text-emerald-700"}`}>{msg.text}</span>}
    </span>
  );
}
