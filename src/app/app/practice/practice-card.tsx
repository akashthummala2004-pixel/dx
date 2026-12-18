"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { answerPractice, type PracticeResult } from "./actions";

export function PracticeCard({ q, topic, level }: { q: { id: string; stem: string; options: string[] }; topic: string; level: number }) {
  const router = useRouter();
  const [choice, setChoice] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [result, setResult] = useState<PracticeResult | null>(null);
  const [wrong, setWrong] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const finished = result?.status === "correct" || result?.status === "wrong";

  const submit = () =>
    choice &&
    start(async () => {
      const n = tries + 1;
      const r = await answerPractice(q.id, choice, n);
      setTries(n);
      setResult(r);
      if (r.status === "hint") { setWrong((w) => new Set(w).add(choice)); setChoice(null); }
    });

  return (
    <div className="card p-5">
      <div className="mb-3 flex items-center justify-between text-xs text-slate-500">
        <span>{topic}</span>
        <span>Level {"●".repeat(level)}{"○".repeat(3 - level)}</span>
      </div>
      <div className="mb-4 text-lg font-medium">{q.stem}</div>
      <div className="grid gap-2">
        {q.options.map((o, i) => {
          const isWrong = wrong.has(o) || (result?.status === "wrong" && o === choice);
          const isRight = (result?.status === "correct" && o === choice) || (result?.status === "wrong" && o === result.answer);
          return (
            <button key={o} type="button" disabled={finished || wrong.has(o) || pending} onClick={() => setChoice(o)}
              className={`rounded-lg border px-4 py-2.5 text-left text-sm transition ${isRight ? "border-emerald-500 bg-emerald-50 font-medium" : isWrong ? "border-red-300 bg-red-50 text-red-800 line-through" : choice === o ? "border-brand-500 bg-brand-50" : "border-slate-200 hover:border-slate-400"}`}>
              {String.fromCharCode(65 + i)}. {o}
            </button>
          );
        })}
      </div>
      {result?.status === "hint" && <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">💡 <b>Hint:</b> {result.hint}</div>}
      {result?.status === "correct" && <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">✅ <b>{tries === 1 ? "Correct!" : "Got it on the second try!"}</b> {result.explanation}</div>}
      {result?.status === "wrong" && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">The answer is <b>{result.answer}</b>. {result.explanation} Ask the AI tutor if you want to understand why.</div>}
      <div className="mt-4 flex justify-end gap-2">
        {!finished ? (
          <button className="btn-primary" disabled={!choice || pending} onClick={submit}>{pending ? "Checking…" : tries ? "Try again" : "Check answer"}</button>
        ) : (
          <button className="btn-primary" onClick={() => router.refresh()}>Next question →</button>
        )}
      </div>
    </div>
  );
}
