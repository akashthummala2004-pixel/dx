"use client";

import { useActionState } from "react";
import { Credentials } from "@/components/admin-form";
import { Submit } from "@/components/form-bits";
type Credential = { name: string; role: string; login: string; password: string };
type State = { error?: string; message?: string; credentials?: Credential[] } | null;

/**
 * Admit form whose result outlives the page refresh that follows admission:
 * the one-time login details must stay on screen after the enquiry turns "Admitted".
 */
export function AdmitPanel({ title, action, admitted, children }: {
  title: string;
  action: (prev: never, f: FormData) => Promise<State>;
  /** shown instead of the form (already admitted, or admission not possible yet) */
  admitted: React.ReactNode | null;
  children: React.ReactNode;
}) {
  const [state, run] = useActionState((prev: State, f: FormData) => action(prev as never, f), null);
  return (
    <section className="card min-w-0">
      <div className="border-b border-slate-100 px-4 py-3"><h2 className="font-semibold text-slate-900">{title}</h2></div>
      <div className="p-4">
      {state?.credentials?.length ? (
        <>
          <p className="text-sm text-emerald-700">{state.message}</p>
          <Credentials creds={state.credentials} />
        </>
      ) : null}
      {admitted ?? (
        <form action={run} className="grid gap-2">
          {children}
          <Submit>Admit &amp; create logins</Submit>
          {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
        </form>
      )}
      </div>
    </section>
  );
}
