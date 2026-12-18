import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db, isStaff, visibleSectionIds } from "@/lib/auth";
import { BLOOM_TONE, Badge, Card, MasteryCell, Notice, PageHeader, Stat, fmtDate } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { removeFromAssessment, setStatus } from "../actions";

type QRow = { id: string; position: number; type: string; stem: string; options: string[] | null; answer: string; bloom: string; difficulty: number; topic: string | null; co: string | null; correct_pct: number | null; answered: number };

export default async function AssessmentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ submitted?: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  const { submitted } = await searchParams;
  const data = await db(u, async (tx) => {
    const a = await tx.one<{ id: string; title: string; status: string; duration_min: number; due_at: string | null; section_id: string; section: string; subject: string; author: string }>(
      `select a.id, a.title, a.status, a.duration_min, a.due_at, a.section_id, sec.grade || ' ' || sec.name || ' · ' || b.name as section, s.name as subject, u.name as author
       from assessments a join subjects s on s.id = a.subject_id join sections sec on sec.id = a.section_id join branches b on b.id = sec.branch_id
       join users u on u.id = a.created_by where a.id = $1`, [id]);
    if (!a) return null;
    if (isStaff(u.role) && !(await visibleSectionIds(u, tx)).includes(a.section_id)) return null;
    const qs = await tx.q<QRow>(
      `select q.id, aq.position, q.type, q.stem, q.options, q.answer, q.bloom, q.difficulty, t.name as topic, co.code as co,
              (select round(100.0 * avg(case when r.is_correct then 1 else 0 end)) from responses r join attempts at on at.id = r.attempt_id
               where at.assessment_id = aq.assessment_id and r.question_id = q.id)::int as correct_pct,
              (select count(*) from responses r join attempts at on at.id = r.attempt_id where at.assessment_id = aq.assessment_id and r.question_id = q.id)::int as answered
       from assessment_questions aq join questions q on q.id = aq.question_id left join topics t on t.id = q.topic_id left join course_outcomes co on co.id = q.co_id
       where aq.assessment_id = $1 order by aq.position`, [id]);
    const results = await tx.q<{ student_id: string; name: string; roll_no: string; score: number | null; max_score: number | null; submitted_at: string | null }>(
      `select sp.user_id as student_id, u.name, sp.roll_no, t.score, t.max_score, t.submitted_at
       from student_profiles sp join users u on u.id = sp.user_id
       left join attempts t on t.student_id = sp.user_id and t.assessment_id = $1 and t.submitted_at is not null
       where sp.section_id = $2 ${u.role === "student" ? "and sp.user_id = $3" : ""} order by sp.roll_no`,
      u.role === "student" ? [id, a.section_id, u.id] : [id, a.section_id]);
    const mine = u.role === "student"
      ? await tx.q<{ question_id: string; response: string | null; is_correct: boolean; score: number; max_score: number; feedback: string | null }>(
          `select r.question_id, r.response, r.is_correct, r.score, r.max_score, r.feedback from responses r join attempts t on t.id = r.attempt_id
           where t.assessment_id = $1 and t.student_id = $2`, [id, u.id])
      : [];
    return { a, qs, results, mine };
  });
  if (!data) notFound();
  const { a, qs, results, mine } = data;
  const staff = isStaff(u.role);
  const done = results.filter((r) => r.submitted_at);
  const avg = done.length ? Math.round(done.reduce((s, r) => s + (100 * Number(r.score)) / Number(r.max_score || 1), 0) / done.length) : null;
  const canEdit = staff && u.role !== "management";
  const myResult = results[0];

  if (!staff) {
    if (!myResult?.submitted_at)
      return (
        <>
          <PageHeader title={a.title} subtitle={`${a.subject} · ${qs.length} questions · ${a.duration_min} min`} />
          {a.status === "published" ? <Link href={`/app/assessments/${a.id}/take`} className="btn-primary">Start test</Link> : <Notice>This test is {a.status}.</Notice>}
        </>
      );
    const byQ = new Map(mine.map((m) => [m.question_id, m]));
    return (
      <>
        <PageHeader title={a.title} subtitle={`${a.subject} · submitted ${fmtDate(myResult.submitted_at)}`} actions={<Link href="/app/practice" className="btn-primary">Practise my weak topics</Link>} />
        {submitted && <div className="mb-4"><Notice tone="green">Submitted! Your results are below. Questions you missed feed your adaptive practice.</Notice></div>}
        <div className="mb-4 grid grid-cols-3 gap-3">
          <Stat label="Score" value={`${Number(myResult.score)}/${Number(myResult.max_score)}`} />
          <Stat label="Percentage" value={`${Math.round((100 * Number(myResult.score)) / Number(myResult.max_score || 1))}%`} />
          <Stat label="Correct" value={`${mine.filter((m) => m.is_correct).length}/${qs.length}`} />
        </div>
        <div className="grid gap-3">
          {qs.map((q) => {
            const r = byQ.get(q.id);
            return (
              <div key={q.id} className={`card border-l-4 p-4 ${r?.is_correct ? "border-l-emerald-500" : "border-l-red-400"}`}>
                <div className="mb-1 text-xs text-slate-500">Q{q.position} · {q.topic}</div>
                <div className="font-medium">{q.stem}</div>
                <div className="mt-2 text-sm">Your answer: <b className={r?.is_correct ? "text-emerald-700" : "text-red-700"}>{r?.response || "(blank)"}</b></div>
                {!r?.is_correct && q.type !== "short" && <div className="text-sm">Correct answer: <b>{q.answer}</b></div>}
                {r?.feedback && <div className="mt-1 text-sm text-slate-600">{r.feedback}</div>}
              </div>
            );
          })}
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={a.title}
        subtitle={<>{a.subject} · {a.section} · {a.duration_min} min · due {fmtDate(a.due_at)} · by {a.author} · <Badge tone={a.status === "published" ? "green" : a.status === "draft" ? "amber" : "slate"}>{a.status}</Badge></>}
        actions={canEdit ? (
          <>
            {a.status === "draft" && <ActionButton action={setStatus.bind(null, a.id, "published")} className="btn-primary" confirm="Publish to students now? They'll get an in-app notification.">Publish to students</ActionButton>}
            {a.status === "published" && <ActionButton action={setStatus.bind(null, a.id, "closed")} className="btn-secondary">Close</ActionButton>}
            {a.status === "closed" && <ActionButton action={setStatus.bind(null, a.id, "published")} className="btn-secondary">Re-open</ActionButton>}
          </>
        ) : undefined}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Questions" value={qs.length} />
        <Stat label="Submitted" value={`${done.length}/${results.length}`} />
        <Stat label="Class average" value={avg == null ? "–" : `${avg}%`} tone={avg != null && avg < 60 ? "warn" : "default"} />
        <Stat label="Bloom spread" value={<span className="flex flex-wrap gap-1 text-sm">{Object.entries(qs.reduce<Record<string, number>>((m, q) => ((m[q.bloom] = (m[q.bloom] ?? 0) + 1), m), {})).map(([b, n]) => <Badge key={b} tone={BLOOM_TONE[b]}>{b} {n}</Badge>)}</span>} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Questions & item analysis" className="xl:col-span-2">
          <ol className="grid gap-3">
            {qs.map((q) => (
              <li key={q.id} className="rounded-lg border border-slate-200 p-3">
                <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs">
                  <b>Q{q.position}</b><Badge tone={BLOOM_TONE[q.bloom]}>{q.bloom}</Badge>{q.topic && <Badge tone="blue">{q.topic}</Badge>}{q.co && <Badge tone="purple">{q.co}</Badge>}
                  {q.answered > 0 && <span className="ml-auto flex items-center gap-1">correct <span className="w-12"><MasteryCell value={q.correct_pct} /></span></span>}
                  {a.status === "draft" && canEdit && <span className="ml-auto"><ActionButton action={removeFromAssessment.bind(null, a.id, q.id)} className="btn-ghost !py-0.5 text-xs">Remove</ActionButton></span>}
                </div>
                <div className="text-sm font-medium">{q.stem}</div>
                {q.options && <div className="mt-1 text-xs text-slate-600">{q.options.map((o, i) => <span key={i} className={`mr-3 ${o === q.answer ? "font-semibold text-emerald-700" : ""}`}>{String.fromCharCode(65 + i)}. {o}</span>)}</div>}
              </li>
            ))}
          </ol>
        </Card>
        <Card title="Results">
          <table className="w-full">
            <tbody className="divide-y divide-slate-100">
              {results.map((r) => (
                <tr key={r.student_id}>
                  <td className="td"><Link href={`/app/students/${r.student_id}`} className="hover:underline">{r.roll_no}. {r.name}</Link></td>
                  <td className="td text-right tabular-nums">{r.submitted_at ? `${Number(r.score)}/${Number(r.max_score)}` : <span className="text-slate-400">pending</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
