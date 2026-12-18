import Link from "next/link";
import { requireUser, db } from "@/lib/auth";
import { authorSubjects } from "@/lib/queries";
import { BLOOMS } from "@/lib/qgen";
import { LANGUAGES } from "@/lib/ai";
import { BLOOM_TONE, Badge, Card, Empty, Notice, PageHeader } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { ActionForm, Submit } from "@/components/form-bits";
import { ncertChapters, ncertMatch } from "@/lib/ncert";
import { importNcert } from "./ncert-actions";
import { Collapsible } from "@/components/collapsible";
import { approveQuestion, approveAll, deleteQuestion, translateQuestion, updateQuestion, createQuestion } from "./actions";

type Q = {
  id: string; type: string; stem: string; options: string[] | null; answer: string; explanation: string | null; bloom: string;
  difficulty: number; status: string; source: string; language: string; topic_id: string | null; topic: string | null; chapter: string | null;
  co: string | null; subject: string; subject_id: string;
};

export default async function Questions({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser("teacher", "hod", "principal");
  const sp = await searchParams;
  const data = await db(u, async (tx) => {
    const subjects = await authorSubjects(u, tx);
    const subjectId = sp.subject ?? (sp.material ? undefined : subjects[0]?.id);
    const qs = await tx.q<Q>(
      `select q.id, q.type, q.stem, q.options, q.answer, q.explanation, q.bloom, q.difficulty, q.status, q.source, q.language,
              q.topic_id, t.name as topic, c.name as chapter, co.code as co, s.name as subject, s.id as subject_id
       from questions q join subjects s on s.id = q.subject_id
       left join topics t on t.id = q.topic_id left join topics c on c.id = t.parent_id
       left join course_outcomes co on co.id = q.co_id
       where q.subject_id = any($1::uuid[])
         and ($2::uuid is null or q.subject_id = $2) and ($3::text is null or q.status = $3)
         and ($4::text is null or q.bloom = $4) and ($5::uuid is null or q.material_id = $5)
       order by q.created_at desc, c.position, t.position limit 200`,
      [subjects.map((s) => s.id), subjectId ?? null, sp.status ?? null, sp.bloom ?? null, sp.material ?? null],
    );
    const topics = await tx.q<{ id: string; label: string; subject_id: string }>(
      `select t.id, c.name || ' › ' || t.name as label, t.subject_id from topics t join topics c on c.id = t.parent_id
       where t.subject_id = any($1::uuid[]) order by c.position, t.position`, [subjects.map((s) => s.id)]);
    return { subjects, subjectId, qs, topics };
  });
  const current = data.subjects.find((s) => s.id === data.subjectId);
  const match = current ? ncertMatch(current.name, current.grade) : null;
  const chapters = match ? ncertChapters(match.cls, match.subjects) : [];
  const drafts = data.qs.filter((q) => q.status === "draft").map((q) => q.id);
  const qp = (k: string, v?: string) => {
    const p = new URLSearchParams(Object.entries({ ...sp, [k]: v }).filter(([, x]) => x) as [string, string][]);
    return `/app/questions?${p}`;
  };
  return (
    <>
      <PageHeader title="Question bank" subtitle="Every question tagged by sub-topic, Bloom's level, difficulty and CO. Approve drafts before they reach students."
        actions={<>{drafts.length > 0 && <ActionButton action={approveAll.bind(null, drafts)} className="btn-primary">Approve {drafts.length} shown drafts</ActionButton>}<Link href="/app/assessments/new" className="btn-secondary">Build assessment</Link></>} />
      {sp.offline && <div className="mb-3"><Notice tone="amber">Generated in offline mode (fill-in-the-blank heuristics). Connect Groq for Bloom-tagged, exam-quality questions.</Notice></div>}
      <div className="no-print mb-4 flex flex-wrap gap-2 text-sm">
        {data.subjects.map((s) => <Link key={s.id} href={qp("subject", s.id)} className={`rounded-full px-3 py-1 ${s.id === data.subjectId ? "bg-brand-600 text-white" : "bg-white ring-1 ring-slate-300"}`}>{s.name}</Link>)}
        <span className="mx-1 text-slate-300">|</span>
        {["draft", "approved"].map((s) => <Link key={s} href={qp("status", sp.status === s ? undefined : s)} className={`rounded-full px-3 py-1 ${sp.status === s ? "bg-slate-800 text-white" : "bg-white ring-1 ring-slate-300"}`}>{s}</Link>)}
        <span className="mx-1 text-slate-300">|</span>
        {BLOOMS.map((b) => <Link key={b} href={qp("bloom", sp.bloom === b ? undefined : b)} className={`rounded-full px-3 py-1 capitalize ${sp.bloom === b ? "bg-slate-800 text-white" : "bg-white ring-1 ring-slate-300"}`}>{b}</Link>)}
        {sp.material && <Link href={qp("material", undefined)} className="rounded-full bg-amber-100 px-3 py-1">From one material ✕</Link>}
      </div>
      {data.subjectId && chapters.length > 0 && (
        <Collapsible className="card no-print mb-4 p-4" initiallyOpen={data.qs.length === 0}
          summary={<>NCERT question bank: {chapters.reduce((n, c) => n + c.count, 0).toLocaleString("en-IN")} ready-made questions for {current!.name} (Class {match!.cls})</>}>
          <ActionForm action={importNcert.bind(null, data.subjectId)} className="mt-3 grid gap-3">
            <p className="text-sm text-slate-600">Pick chapters to add as <b>drafts</b>. Model answers were machine-written from NCERT textbooks and some contain errors, so check each one before approving. Questions are matched to your syllabus sub-topics automatically.</p>
            <div className="grid max-h-72 gap-x-4 overflow-y-auto rounded-lg border border-slate-200 p-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {chapters.map((c) => (
                <label key={c.id} className="flex items-center gap-2 py-0.5">
                  <input type="checkbox" name="chapter" value={c.id} />
                  <span className="flex-1">{match!.subjects.length > 1 && <span className="text-xs text-slate-500">{c.subject} · </span>}{c.name}</span>
                  <span className="text-xs tabular-nums text-slate-500">{c.count}</span>
                </label>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="add_syllabus" defaultChecked={data.topics.every((t) => t.subject_id !== data.subjectId)} /> Also add these chapters to the syllabus if they are missing</label>
            <div><Submit pending="Importing…">Import selected chapters</Submit></div>
          </ActionForm>
        </Collapsible>
      )}
      <div className="grid gap-3">
        {data.qs.length === 0 && <Empty title="No questions match">Upload a PDF to generate questions, or add one below.</Empty>}
        {data.qs.map((q, i) => (
          <div key={q.id} className={`card p-4 ${q.status === "draft" ? "border-amber-300" : ""}`}>
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500">Q{i + 1}</span>
              <Badge tone={q.status === "draft" ? "amber" : "green"}>{q.status}</Badge>
              <Badge>{q.type.replace("_", "/")}</Badge>
              <Badge tone={BLOOM_TONE[q.bloom]}>{q.bloom}</Badge>
              <Badge>{"●".repeat(q.difficulty)}{"○".repeat(3 - q.difficulty)}</Badge>
              {q.topic ? <Badge tone="blue">{q.chapter} › {q.topic}</Badge> : <Badge tone="red">no sub-topic</Badge>}
              {q.co && <Badge tone="purple">{q.co}</Badge>}
              {q.language !== "en" && <Badge tone="purple">{LANGUAGES[q.language] ?? q.language}</Badge>}
              {q.source === "ai" && <Badge tone="blue">AI</Badge>}
              {q.source === "ncert" && <Badge tone="purple">NCERT bank</Badge>}
              <div className="ml-auto flex gap-1">
                {q.status === "draft" && <ActionButton action={approveQuestion.bind(null, q.id)} className="btn-primary !py-1">Approve</ActionButton>}
                <ActionButton action={translateQuestion.bind(null, q.id, "te")} className="btn-ghost !py-1" pending="Translating…">తెలుగు</ActionButton>
                <ActionButton action={translateQuestion.bind(null, q.id, "hi")} className="btn-ghost !py-1" pending="Translating…">हिंदी</ActionButton>
                <ActionButton action={deleteQuestion.bind(null, q.id)} className="btn-danger !py-1" confirm="Delete this question?">Delete</ActionButton>
              </div>
            </div>
            <div className="font-medium">{q.stem}</div>
            {q.options && (
              <ol className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                {q.options.map((o, k) => (
                  <li key={k} className={`rounded-md px-2 py-1 ${o === q.answer ? "bg-emerald-50 font-medium text-emerald-800 ring-1 ring-emerald-200" : "bg-slate-50"}`}>{String.fromCharCode(65 + k)}. {o}</li>
                ))}
              </ol>
            )}
            {q.type === "short" && <div className="mt-2 rounded-md bg-emerald-50 px-2 py-1 text-sm text-emerald-900"><b>Model answer:</b> {q.answer}</div>}
            {q.explanation && <div className="mt-2 text-sm text-slate-600"><b>Why:</b> {q.explanation}</div>}
            <details className="mt-2">
              <summary className="cursor-pointer text-sm text-brand-700">Edit</summary>
              <form action={updateQuestion.bind(null, q.id)} className="mt-2 grid gap-2">
                <textarea name="stem" defaultValue={q.stem} rows={2} className="input" />
                {q.options && <textarea name="options" defaultValue={q.options.join("\n")} rows={4} className="input" title="One option per line" />}
                <div className="grid gap-2 sm:grid-cols-4">
                  <input name="answer" defaultValue={q.answer} className="input sm:col-span-2" title="Correct answer (must match an option exactly)" />
                  <select name="bloom" defaultValue={q.bloom} className="input">{BLOOMS.map((b) => <option key={b}>{b}</option>)}</select>
                  <select name="difficulty" defaultValue={q.difficulty} className="input"><option value={1}>Easy</option><option value={2}>Medium</option><option value={3}>Hard</option></select>
                </div>
                <select name="topic_id" defaultValue={q.topic_id ?? ""} className="input">
                  <option value="">(no sub-topic)</option>
                  {data.topics.filter((t) => t.subject_id === q.subject_id).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
                <textarea name="explanation" defaultValue={q.explanation ?? ""} rows={2} className="input" placeholder="Explanation" />
                <div><Submit>Save</Submit></div>
              </form>
            </details>
          </div>
        ))}
      </div>
      {data.subjectId && (
        <div className="mt-6">
          <Card title="Add a question manually">
            <form action={createQuestion} className="grid gap-2">
              <input type="hidden" name="subject_id" value={data.subjectId} />
              <textarea name="stem" required rows={2} className="input" placeholder="Question" />
              <textarea name="options" rows={4} className="input" placeholder={"Options, one per line (leave empty for a short-answer question)"} />
              <div className="grid gap-2 sm:grid-cols-3">
                <input name="answer" required className="input" placeholder="Correct option text / model answer" />
                <select name="bloom" className="input" defaultValue="understand">{BLOOMS.map((b) => <option key={b}>{b}</option>)}</select>
                <select name="topic_id" className="input" defaultValue="">
                  <option value="">(sub-topic)</option>
                  {data.topics.filter((t) => t.subject_id === data.subjectId).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </div>
              <div><Submit>Add as approved</Submit></div>
            </form>
          </Card>
        </div>
      )}
    </>
  );
}
