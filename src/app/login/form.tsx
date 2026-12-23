"use client";

import { useActionState } from "react";
import { loginAction } from "./actions";

export function LoginForm({ quick }: { quick?: { role: string; email: string } }) {
  const [state, action, pending] = useActionState(loginAction, null);
  if (quick)
    return (
      <form action={action}>
        <input type="hidden" name="email" value={quick.email} />
        <input type="hidden" name="password" value="demo1234" />
        <button disabled={pending} className="flex w-full flex-col rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-sm transition hover:border-brand-500 hover:bg-brand-50">
          <span className="font-semibold text-slate-800">{quick.role}</span>
          <span className="text-xs text-slate-500">{pending ? "Signing in…" : quick.email}</span>
        </button>
        {state?.error && <p className="mt-1 text-xs text-red-600">{state.error}</p>}
      </form>
    );
  return (
    <form action={action} className="grid gap-3">
      <div>
        <label className="label" htmlFor="email">Email, username or mobile</label>
        <input id="email" name="email" required className="input" autoComplete="username" />
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input id="password" name="password" type="password" required className="input" autoComplete="current-password" />
      </div>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      <button disabled={pending} className="btn-primary py-2.5">{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
