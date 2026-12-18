"use client";

import { useActionState, useState, useTransition } from "react";

type Credential = { name: string; role: string; login: string; password: string };
type State = { error?: string; message?: string; credentials?: Credential[] } | null;

function download(creds: Credential[]) {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const csv = ["name,role,login,temporary_password", ...creds.map((c) => [c.name, c.role, c.login, c.password].map(esc).join(","))].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv" }));
  a.download = `credentials-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

function printSlips(creds: Credential[]) {
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(`<html><head><title>Login slips</title><style>
    body{font-family:system-ui,sans-serif;display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:10px}
    .s{border:1px dashed #888;padding:10px;break-inside:avoid;font-size:13px} b{font-size:15px} code{font-size:14px}
  </style></head><body>${creds.map((c) => `<div class="s"><b>${c.name}</b> (${c.role})<br>Sign in at: ${location.origin}/login<br>Login: <code>${c.login}</code><br>Temporary password: <code>${c.password}</code><br><small>You'll be asked to choose your own password.</small></div>`).join("")}</body></html>`);
  w.document.close();
  w.print();
}

export function Credentials({ creds }: { creds: Credential[] }) {
  return (
    <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
      <div className="mb-2 font-semibold text-amber-900">One-time login details: save or print them now, they won&apos;t be shown again.</div>
      <div className="max-h-48 overflow-y-auto">
        <table className="w-full text-xs">
          <tbody>
            {creds.map((c, i) => (
              <tr key={i} className="border-t border-amber-200"><td className="py-1 pr-2">{c.name}</td><td className="pr-2">{c.role}</td><td className="pr-2 font-mono">{c.login}</td><td className="font-mono">{c.password}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" className="btn-secondary !py-1" onClick={() => download(creds)}>Download CSV</button>
        <button type="button" className="btn-secondary !py-1" onClick={() => printSlips(creds)}>Print login slips</button>
      </div>
    </div>
  );
}

export function AdminForm({ action, children, className, resetOnSuccess }: {
  action: (prev: never, f: FormData) => Promise<State>;
  children: React.ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
}) {
  const [state, run] = useActionState(async (prev: (State & { v?: number }) | null, f: FormData) => {
    const r = await action(prev as never, f);
    return r ? { ...r, v: (prev?.v ?? 0) + 1 } : r;
  }, null);
  // remount (clear inputs) after a successful save when asked
  return (
    <form action={run} className={className} key={resetOnSuccess && state?.message && !state.error ? state.v : undefined}>
      {children}
      {state?.error && <p className="mt-2 text-sm text-red-600 sm:col-span-full">{state.error}</p>}
      {state?.message && <p className="mt-2 text-sm text-emerald-700 sm:col-span-full">{state.message}</p>}
      {state?.credentials?.length ? <div className="sm:col-span-full"><Credentials creds={state.credentials} /></div> : null}
    </form>
  );
}

/** Small button running a bound admin action; shows errors and any credentials it returns. */
export function AdminButton({ action, children, className = "btn-ghost !py-1 text-xs", confirm }: {
  action: () => Promise<State>;
  children: React.ReactNode;
  className?: string;
  confirm?: string;
}) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<State>(null);
  return (
    <span className="inline-flex flex-col">
      <button type="button" disabled={pending} className={className}
        onClick={() => { if (confirm && !window.confirm(confirm)) return; start(async () => setState(await action())); }}>
        {pending ? "…" : children}
      </button>
      {state?.error && <span className="text-xs text-red-600">{state.error}</span>}
      {state?.credentials?.length ? <Credentials creds={state.credentials} /> : null}
    </span>
  );
}
