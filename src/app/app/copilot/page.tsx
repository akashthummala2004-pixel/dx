import Link from "next/link";
import { requireUser, db } from "@/lib/auth";
import { authorSubjects } from "@/lib/queries";
import { COPILOT_KINDS } from "@/lib/copilot";
import { LANGUAGES } from "@/lib/ai";
import { Card, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { runCopilotAction } from "./actions";

export default async function Copilot({ searchParams }: { searchParams: Promise<{ kind?: string; subject?: string; topic?: string }> }) {
  const u = await requireUser("teacher", "hod", "principal");
  const sp = await searchParams;
  const { subjects, topics, docs } = await db(u, async (tx) => {
    const subjects = await authorSubjects(u, tx);
    const topics = await tx.q<{ name: string; subject_id: string }>(
      "select t.name, t.subject_id from topics t where t.subject_id = any($1::uuid[]) order by t.parent_id nulls first, t.position", [subjects.map((s) => s.id)]);
    const docs = await tx.q<{ id: string; kind: string; title: string; language: string; created_at: string }>(
      "select id, kind, title, language, created_at from copilot_docs where author_id = $1 and kind <> 'hpc_remarks' order by created_at desc limit 30", [u.id]);
    return { subjects, topics, docs };
  });
  const kind = sp.kind && sp.kind in COPILOT_KINDS ? sp.kind : "lesson_plan";
  return (
    <>
      <PageHeader title="Teacher Co-Pilot" subtitle="Zero prompts. Pick what you need and it's written to your syllabus, grade and board in seconds." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Create" className="lg:col-span-2">
          <ActionForm action={runCopilotAction} className="grid gap-4">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(COPILOT_KINDS).map(([k, v]) => (
                <label key={k} className="flex cursor-pointer gap-2 rounded-lg border border-slate-200 p-3 text-sm has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50">
                  <input type="radio" name="kind" value={k} defaultChecked={k === kind} className="mt-0.5" />
                  <span><b>{v.label}</b><span className="block text-xs text-slate-600">{v.hint}</span></span>
                </label>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label">Subject</label>
                <select name="subject_id" className="input" defaultValue={sp.subject}>
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.grade}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Topic</label>
                <input name="topic" required list="topics" className="input" defaultValue={sp.topic} placeholder="Chapter or sub-topic" />
                <datalist id="topics">{topics.map((t, i) => <option key={i} value={t.name} />)}</datalist>
              </div>
              <div>
                <label className="label">Duration / length</label>
                <input name="duration" className="input" placeholder="e.g. 40 minutes, 2 periods, 12 slides" />
              </div>
              <div>
                <label className="label">Output language</label>
                <select name="language" className="input" defaultValue="en">
                  {Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="label">Anything specific? (optional)</label>
              <textarea name="notes" rows={2} className="input" placeholder="e.g. mixed-ability class, include a cricket example, no lab available" />
            </div>
            <div><Submit pending="Writing… (≈10–20 s)">Generate</Submit></div>
          </ActionForm>
        </Card>
        <Card title="My documents">
          <ul className="grid gap-1.5">
            {docs.map((d) => (
              <li key={d.id}>
                <Link href={`/app/copilot/${d.id}`} className="block rounded-md px-2 py-1 text-sm hover:bg-slate-50">
                  <div className="truncate font-medium">{d.title}</div>
                  <div className="text-xs text-slate-500">{COPILOT_KINDS[d.kind as keyof typeof COPILOT_KINDS]?.label ?? d.kind} · {LANGUAGES[d.language]} · {fmtDate(d.created_at)}</div>
                </Link>
              </li>
            ))}
            {docs.length === 0 && <li className="text-sm text-slate-500">Nothing yet.</li>}
          </ul>
        </Card>
      </div>
    </>
  );
}
