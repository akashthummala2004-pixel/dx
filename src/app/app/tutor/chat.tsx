"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { sendTutorMessage } from "./actions";

type Msg = { id: string; role: "student" | "tutor"; content: string };

const STARTERS = [
  "I don't understand a concept from today's class. Can you help me break it down?",
  "I'm stuck on a problem. Can we solve it step by step?",
  "Quiz me on my weakest topic",
];

export function Chat({ sessionId, subjects, initial }: { sessionId: string | null; subjects: { id: string; name: string }[]; initial: Msg[] }) {
  const router = useRouter();
  const [messages, setMessages] = useState<Msg[]>(initial);
  const [text, setText] = useState("");
  const [subject, setSubject] = useState(subjects[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, pending]);

  const send = (value: string) => {
    const v = value.trim();
    if (!v || pending) return;
    setError(null);
    setMessages((m) => [...m, { id: `tmp-${Date.now()}`, role: "student", content: v }]);
    setText("");
    start(async () => {
      const r = await sendTutorMessage(sessionId, subject || null, v);
      if (r.error) setError(r.error);
      if (!sessionId && r.sessionId) router.replace(`/app/tutor?session=${r.sessionId}`);
      else router.refresh();
    });
  };

  return (
    <div className="card flex h-[70vh] flex-col">
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 && (
          <div className="mx-auto max-w-md py-8 text-center">
            <div className="text-4xl">🧑‍🏫</div>
            <p className="mt-2 font-medium">What are you stuck on?</p>
            {!sessionId && subjects.length > 0 && (
              <select value={subject} onChange={(e) => setSubject(e.target.value)} className="input mx-auto mt-3 !w-auto">
                {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
            <div className="mt-4 grid gap-2">
              {STARTERS.map((s) => <button key={s} onClick={() => send(s)} className="rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:border-brand-500">{s}</button>)}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === "student" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm ${m.role === "student" ? "rounded-br-sm bg-brand-600 text-white" : "rounded-bl-sm bg-slate-100 text-slate-900"}`}>{m.content}</div>
          </div>
        ))}
        {pending && <div className="text-sm text-slate-500">Guru is thinking…</div>}
        <div ref={end} />
      </div>
      {error && <div className="px-4 pb-2 text-sm text-red-600">{error}</div>}
      <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="flex gap-2 border-t border-slate-200 p-3">
        <input value={text} onChange={(e) => setText(e.target.value)} className="input" placeholder="Ask about a concept or share your step…" maxLength={2000} />
        <button className="btn-primary" disabled={pending || !text.trim()}>Send</button>
      </form>
    </div>
  );
}
