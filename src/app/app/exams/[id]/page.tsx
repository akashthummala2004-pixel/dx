import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { sectionResults } from "@/lib/results";
import { gradingScale } from "@/lib/school";
import { Badge, Card, PageHeader, Stat, fmtDate } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { ActionForm, Submit } from "@/components/form-bits";
import { deleteExam, saveSchedule, setExamPublished, unlockPaper } from "../actions";

export default async function Exam({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("management", "principal", "hod", "teacher");
  if (u.role === "teacher") redirect("/app/exams");
  const { id } = await params;
  const data = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    const exam = await tx.one<{ id: string; name: string; academic_year: string; start_date: string | null; end_date: string | null; status: string; published_at: string | null; branch_id: string | null }>(
      "select id, name, academic_year, start_date, end_date, status, published_at, branch_id from exams where id = $1", [id]);
    if (!exam) return null;
    const papers = await tx.q<{ id: string; section_id: string; section: string; subject: string; teacher: string | null; exam_date: string | null; start_time: string | null; max_marks: number; submitted_at: string | null; entered: number; students: number }>(
      `select p.id, p.section_id, s.grade || ' ' || s.name || ' · ' || b.name as section, sub.name as subject,
              (select string_agg(t.name, ', ') from teacher_assignments ta join users t on t.id = ta.teacher_id where ta.section_id = p.section_id and ta.subject_id = p.subject_id) as teacher,
              to_char(p.exam_date, 'YYYY-MM-DD') as exam_date, to_char(p.start_time, 'HH24:MI') as start_time, p.max_marks, p.submitted_at,
              (select count(*) from exam_marks m where m.paper_id = p.id and (m.marks is not null or m.absent))::int as entered,
              (select count(*) from student_profiles sp join users su on su.id = sp.user_id where sp.section_id = p.section_id and su.active)::int as students
       from exam_papers p join sections s on s.id = p.section_id join branches b on b.id = s.branch_id join subjects sub on sub.id = p.subject_id
       where p.exam_id = $1 and p.section_id = any($2::uuid[]) order by b.name, s.grade, s.name, sub.name`, [id, ids]);
    if (!papers.length) return null;
    const scale = await gradingScale(tx);
    const sectionIds = [...new Set(papers.map((p) => p.section_id))];
    const summaries = await Promise.all(sectionIds.map(async (sid) => ({ sid, ...(await sectionResults(tx, id, sid, scale)).summary })));
    return { exam, papers, summaries };
  });
  if (!data) notFound();
  const { exam, papers } = data;
  const admin = u.role === "management" || (u.role === "principal" && exam.branch_id === u.branchId);
  const submitted = papers.filter((p) => p.submitted_at).length;
  const sections = [...new Map(papers.map((p) => [p.section_id, p.section])).entries()];
  const done = data.summaries.filter((s) => s.avg != null);
  return (
    <>
      <PageHeader title={exam.name} subtitle={`${exam.academic_year}${exam.start_date ? ` · ${fmtDate(exam.start_date)} – ${fmtDate(exam.end_date)}` : ""}${exam.status === "published" ? ` · results published ${fmtDate(exam.published_at)}` : ""}`}
        actions={<>
          <Link href="/app/exams" className="btn-ghost">← Examinations</Link>
          {admin && (exam.status === "published"
            ? <ActionButton action={setExamPublished.bind(null, exam.id, false)} confirm="Hide these results from parents?">Unpublish</ActionButton>
            : <ActionButton action={setExamPublished.bind(null, exam.id, true)} className="btn-primary" pending="Publishing…" confirm="Publish results and report cards to parents?">Publish results</ActionButton>)}
          {admin && exam.status !== "published" && <ActionButton action={deleteExam.bind(null, exam.id)} className="btn-ghost text-red-700" confirm={`Delete ${exam.name} and all its marks?`}>Delete</ActionButton>}
        </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Papers" value={papers.length} hint={`${sections.length} classes`} />
        <Stat label="Marks submitted" value={`${submitted}/${papers.length}`} tone={submitted === papers.length ? "good" : "warn"} />
        <Stat label="Average" value={done.length ? `${Math.round(done.reduce((s, x) => s + x.avg! * x.complete, 0) / Math.max(1, done.reduce((s, x) => s + x.complete, 0)))}%` : "–"} />
        <Stat label="Pass rate" value={done.length ? `${Math.round(done.reduce((s, x) => s + (x.passPct ?? 0) * x.complete, 0) / Math.max(1, done.reduce((s, x) => s + x.complete, 0)))}%` : "–"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="grid content-start gap-4 xl:col-span-2">
          {sections.map(([sid, label]) => {
            const sum = data.summaries.find((s) => s.sid === sid)!;
            return (
              <Card key={sid} title={label} actions={<Link href={`/app/exams/${exam.id}/section/${sid}`} className="text-sm font-medium text-brand-700 hover:underline">Result sheet →</Link>}>
                <table className="w-full">
                  <thead><tr><th className="th">Subject</th><th className="th">Teacher</th><th className="th">Entered</th><th className="th">Class avg</th><th className="th" /></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {papers.filter((p) => p.section_id === sid).map((p) => {
                      const s = sum.subjects.find((x) => x.id === p.id);
                      return (
                        <tr key={p.id}>
                          <td className="td"><Link href={`/app/exams/${exam.id}/paper/${p.id}`} className="font-medium hover:underline">{p.subject}</Link><div className="text-xs text-slate-500">{p.exam_date ? fmtDate(p.exam_date) : "no date"} · /{Number(p.max_marks)}</div></td>
                          <td className="td text-sm">{p.teacher ?? <span className="text-slate-400">unassigned</span>}</td>
                          <td className="td tabular-nums">{p.entered}/{p.students} {p.submitted_at ? <Badge tone="green">submitted</Badge> : <Badge tone="amber">open</Badge>}</td>
                          <td className="td tabular-nums">{s?.avg == null ? "–" : `${s.avg}%`}</td>
                          <td className="td text-right">{admin && p.submitted_at && <ActionButton action={unlockPaper.bind(null, p.id)} className="btn-ghost !py-1 text-xs" confirm={`Unlock ${p.subject} marks for correction?`}>Unlock</ActionButton>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Card>
            );
          })}
        </div>
        {admin && (
          <Card title="Schedule" className="content-start self-start">
            <ActionForm action={saveSchedule.bind(null, exam.id)} className="grid gap-3">
              <div className="max-h-[36rem] overflow-y-auto">
                {sections.map(([sid, label]) => (
                  <div key={sid} className="mb-3">
                    <div className="label">{label}</div>
                    {papers.filter((p) => p.section_id === sid).map((p) => (
                      <div key={p.id} className="mb-1.5 grid grid-cols-[1fr_auto_auto_4.5rem] items-center gap-1.5 text-sm">
                        <span className="truncate">{p.subject}</span>
                        <input type="date" name={`d_${p.id}`} defaultValue={p.exam_date ?? ""} className="input !px-1.5 !py-1 text-xs" />
                        <input type="time" name={`t_${p.id}`} defaultValue={p.start_time ?? ""} className="input !px-1.5 !py-1 text-xs" />
                        <input type="number" name={`m_${p.id}`} min={1} defaultValue={Number(p.max_marks)} className="input !px-1.5 !py-1 text-xs" title="Maximum marks" />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              <Submit pending="Saving…">Save schedule</Submit>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
