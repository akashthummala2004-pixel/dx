"use client";

import { useEffect, useRef, useState } from "react";
import { Submit } from "@/components/form-bits";

export function TakeForm({ action, questions, minutes }: {
  action: (form: FormData) => Promise<void>;
  questions: { id: string; type: string; stem: string; options: string[] | null }[];
  minutes: number;
}) {
  const [left, setLeft] = useState(minutes * 60);
  const [answered, setAnswered] = useState<Set<string>>(new Set());
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const t = setInterval(() => setLeft((s) => {
      if (s <= 1) { clearInterval(t); formRef.current?.requestSubmit(); return 0; }
      return s - 1;
    }), 1000);
    return () => clearInterval(t);
  }, []);
  const mark = (id: string, v: string) => setAnswered((a) => { const n = new Set(a); if (v) n.add(id); else n.delete(id); return n; });
  return (
    <form ref={formRef} action={action} className="grid gap-3 pb-24">
      {questions.map((q, i) => (
        <fieldset key={q.id} className="card p-4">
          <legend className="sr-only">Question {i + 1}</legend>
          <div className="mb-2 font-medium"><span className="mr-2 text-slate-500">{i + 1}.</span>{q.stem}</div>
          {q.options ? (
            <div className="grid gap-1.5 sm:grid-cols-2">
              {q.options.map((o, k) => (
                <label key={k} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50">
                  <input type="radio" name={`q_${q.id}`} value={o} onChange={() => mark(q.id, o)} /> {String.fromCharCode(65 + k)}. {o}
                </label>
              ))}
            </div>
          ) : (
            <textarea name={`q_${q.id}`} rows={3} className="input" placeholder="Write your answer in your own words" onChange={(e) => mark(q.id, e.target.value.trim())} />
          )}
        </fieldset>
      ))}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:left-60">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <span className="text-sm text-slate-600">{answered.size}/{questions.length} answered</span>
          <span className={`font-mono text-lg tabular-nums ${left < 60 ? "text-red-600" : ""}`}>{String(Math.floor(left / 60)).padStart(2, "0")}:{String(left % 60).padStart(2, "0")}</span>
          <Submit pending="Submitting…">Submit test</Submit>
        </div>
      </div>
    </form>
  );
}
