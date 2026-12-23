import Link from "next/link";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { teacherSections } from "@/lib/queries";
import { Badge, Card, Empty, Markdown, PageHeader, fmtDate } from "@/components/ui";
import { ChildSwitcher } from "@/components/child-switcher";
import { parentChildren } from "@/lib/school";
import { ActionForm, Submit } from "@/components/form-bits";
import { createAssignment } from "./actions";

export default async function Assignments({ searchParams }: { searchParams: Promise<{ child?: string }> }) {
  const u = await requireUser("teacher", "hod", "principal", "student", "parent");
  if (u.role === "parent") return <ParentList child={(await searchParams).child} />;
  return u.role === "student" ? <StudentList /> : <StaffList />;
}

/** Parents follow homework: deadlines, whether it was handed in, marks and the teacher's comments (never integrity flags). */
async function ParentList({ child }: { child?: string }) {
  const u = await requireUser("parent");
  const data = await db(u, async (tx) => {
    const fam = await parentChildren(u, tx, child);
    if (!fam.child) return null;
    const rows = await tx.q<{ id: string; title: string; subject: string; instructions: string; due_at: string | null; status: string; max_marks: number; sub_status: string | null; submitted_at: string | null; late: boolean | null; marks: number | null; feedback: string | null; overdue: boolean }>(
      `select a.id, a.title, sub.name as subject, a.instructions, a.due_at, a.status, a.max_marks, x.status as sub_status, x.submitted_at, x.late,
              case when x.status = 'returned' then x.marks end as marks, case when x.status = 'returned' then x.feedback end as feedback,
              coalesce(a.due_at < now(), false) as overdue
       from assignments a join subjects sub on sub.id = a.subject_id
       left join submissions x on x.assignment_id = a.id and x.student_id = $2
       where a.section_id = $1 and a.status <> 'draft' order by a.due_at desc nulls last, a.created_at desc limit 60`, [fam.child.section_id, fam.child.id]);
    return { ...fam, rows };
  });
  if (!data) return <Empty title="No student linked to your account yet." />;
  const pending = data.rows.filter((r) => !r.sub_status && r.status === "published");
  return (
    <>
      <PageHeader title="Homework & assignments" subtitle={`${data.child!.name} · ${data.child!.section}`} />
      <ChildSwitcher kids={data.kids} active={data.child!.id} path="/app/assignments" />
      {pending.length > 0 && <div className="mb-4 rounded-xl bg-accent-100/60 px-4 py-3 text-sm"><b>{pending.length} not handed in yet</b>{pending.some((p) => p.overdue) ? ", including overdue work" : ""}.</div>}
      <Card>
        {data.rows.length === 0 ? <Empty title="No assignments yet." /> : (
          <ul className="divide-y divide-slate-100">
            {data.rows.map((r) => (
              <li key={r.id} className="py-3">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="min-w-48 flex-1"><span className="font-medium">{r.title}</span> <span className="text-xs text-slate-500">· {r.subject}{r.due_at ? ` · due ${fmtDate(r.due_at)}` : ""}</span></span>
                    {r.sub_status === "returned" ? <Badge tone="green">Marked {Number(r.marks)}/{Number(r.max_marks)}</Badge>
                      : r.sub_status === "submitted" ? <Badge tone="blue">Handed in{r.late ? " (late)" : ""}</Badge>
                      : r.status === "closed" ? <Badge tone="red">Not handed in</Badge>
                      : <Badge tone={r.overdue ? "red" : "amber"}>{r.overdue ? "Overdue" : "To do"}</Badge>}
                  </summary>
                  <div className="mt-2 grid gap-2 rounded-lg bg-slate-50 p-3 text-sm">
                    <div><div className="label">Task</div><Markdown text={r.instructions} /></div>
                    {r.feedback && <div><div className="label">Teacher&apos;s comments</div><Markdown text={r.feedback} /></div>}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

async function StaffList() {
  const u = await requireUser("teacher", "hod", "principal");
  const data = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    const targets = await teacherSections(u, tx);
    const rows = await tx.q<{ id: string; title: string; subject: string; section: string; due_at: string | null; status: string; max_marks: number; students: number; submitted: number; to_review: number; flagged: number; avg: number | null }>(
      `select a.id, a.title, sub.name as subject, s.grade || ' ' || s.name as section, a.due_at, a.status, a.max_marks,
              (select count(*) from student_profiles sp where sp.section_id = a.section_id)::int as students,
              count(x.id)::int as submitted,
              count(x.id) filter (where x.status = 'submitted')::int as to_review,
              count(x.id) filter (where x.ai_level = 'high' or x.similarity >= 0.5)::int as flagged,
              round(avg(coalesce(x.marks, x.auto_marks)) * 100 / a.max_marks)::int as avg
       from assignments a join subjects sub on sub.id = a.subject_id join sections s on s.id = a.section_id
       left join submissions x on x.assignment_id = a.id
       where a.section_id = any($1::uuid[]) ${u.role === "teacher" ? "and a.created_by = $2" : "and $2::uuid is not null"}
       group by a.id, sub.name, s.grade, s.name order by a.created_at desc limit 100`, [ids, u.id]);
    return { targets, rows };
  });
  return (
    <>
      <PageHeader title="Assignments" subtitle="Students type their answer or upload a photo of their notebook. Every submission is marked automatically and checked for AI-written text and copying; you confirm the marks." />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Your assignments" className="xl:col-span-2">
          {data.rows.length === 0 ? <Empty title="No assignments yet." /> : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead><tr><th className="th">Assignment</th><th className="th">Due</th><th className="th">Handed in</th><th className="th">To review</th><th className="th">Flags</th><th className="th">Avg</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.rows.map((r) => (
                    <tr key={r.id}>
                      <td className="td"><Link href={`/app/assignments/${r.id}`} className="font-medium text-brand-700 hover:underline">{r.title}</Link>
                        <div className="text-xs text-slate-500">{r.subject} · {r.section} · {Number(r.max_marks)} marks {r.status === "closed" && <Badge>closed</Badge>}</div></td>
                      <td className="td whitespace-nowrap text-sm">{r.due_at ? fmtDate(r.due_at) : "–"}</td>
                      <td className="td tabular-nums">{r.submitted}/{r.students}</td>
                      <td className="td tabular-nums">{r.to_review ? <Badge tone="amber">{r.to_review}</Badge> : "–"}</td>
                      <td className="td">{r.flagged ? <Badge tone="red">{r.flagged} flagged</Badge> : <span className="text-slate-400">–</span>}</td>
                      <td className="td tabular-nums">{r.avg == null ? "–" : `${r.avg}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="New assignment">
          {data.targets.length === 0 ? <p className="text-sm text-slate-600">You need a class and subject assigned before you can set work.</p> : (
            <ActionForm action={createAssignment} className="grid gap-3">
              <div><label className="label">Class & subject</label>
                <select name="target" className="input">{data.targets.map((t) => <option key={`${t.id}|${t.subject_id}`} value={`${t.id}|${t.subject_id}`}>{t.subject} · {t.label}</option>)}</select></div>
              <div><label className="label">Title</label><input name="title" required className="input" placeholder="e.g. Explain the water cycle" /></div>
              <div><label className="label">Instructions / questions</label><textarea name="instructions" required rows={4} className="input" placeholder="What should students write? Include every question." /></div>
              <div><label className="label">Marking key (used for automatic marking)</label><textarea name="model_answer" rows={4} className="input" placeholder="Points you expect, e.g. evaporation (1), condensation (1), precipitation (1), diagram (2)…" /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="label">Max marks</label><input name="max_marks" type="number" min={1} max={200} defaultValue={10} className="input" /></div>
                <div><label className="label">Due date</label><input name="due" type="date" className="input" /></div>
              </div>
              <Submit pending="Creating…">Set assignment</Submit>
            </ActionForm>
          )}
        </Card>
      </div>
    </>
  );
}

async function StudentList() {
  const u = await requireUser("student");
  const rows = await db(u, (tx) => tx.q<{ id: string; title: string; subject: string; due_at: string | null; status: string; max_marks: number; sub_status: string | null; marks: number | null; overdue: boolean }>(
    `select a.id, a.title, sub.name as subject, a.due_at, a.status, a.max_marks, x.status as sub_status, x.marks, coalesce(a.due_at < now(), false) as overdue
     from assignments a join subjects sub on sub.id = a.subject_id join student_profiles sp on sp.section_id = a.section_id and sp.user_id = $1
     left join submissions x on x.assignment_id = a.id and x.student_id = $1
     where a.status <> 'draft' order by (x.id is null and a.status = 'published') desc, a.due_at nulls last, a.created_at desc limit 100`, [u.id]));
  return (
    <>
      <PageHeader title="Assignments" subtitle="Type your answer, or take a clear photo of your notebook and upload it." />
      <Card>
        {rows.length === 0 ? <Empty title="No assignments yet." /> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div><Link href={`/app/assignments/${r.id}`} className="font-medium hover:underline">{r.title}</Link>
                  <div className="text-xs text-slate-500">{r.subject} · {Number(r.max_marks)} marks{r.due_at ? ` · due ${fmtDate(r.due_at)}` : ""}</div></div>
                {r.sub_status === "returned" ? <Badge tone="green">{Number(r.marks)}/{Number(r.max_marks)}</Badge>
                  : r.sub_status === "submitted" ? <Badge tone="blue">Handed in</Badge>
                  : r.status === "closed" ? <Badge>Closed</Badge>
                  : <Link href={`/app/assignments/${r.id}`} className={r.overdue ? "btn-secondary" : "btn-primary"}>{r.overdue ? "Hand in late" : "Hand in"}</Link>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
