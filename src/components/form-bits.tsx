"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";

export function Submit({ children, pending = "Working…", className = "btn-primary" }: { children: React.ReactNode; pending?: string; className?: string }) {
  const { pending: p } = useFormStatus();
  return <button disabled={p} className={className}>{p ? pending : children}</button>;
}

type State = { error?: string; message?: string } | null;

/** A <form> bound to a server action with inline error/success display. */
export function ActionForm({ action, children, className }: {
  action: (prev: State, form: FormData) => Promise<State>;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, run] = useActionState(action, null);
  return (
    <form action={run} className={className}>
      {children}
      {state?.error && <p className="mt-2 text-sm text-red-600">{state.error}</p>}
      {state?.message && <p className="mt-2 text-sm text-emerald-700">{state.message}</p>}
    </form>
  );
}
