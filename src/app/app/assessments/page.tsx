import Link from "next/link";
import { requireUser, db, isStaff, visibleSectionIds } from "@/lib/auth";
import { Badge, Card, Empty, PageHeader, fmtDate } from "@/components/ui";

export default async function Assessments() {
  const u = await requireUser();
  if (u.role === "parent") return <Empty title="Not available for parents" />;
  const rows = await db(u, async (tx) => {
    if (isStaff(u.role)) {
      const ids = await visibleSectionIds(u, tx);
      return tx.q<{ id: string; title: string; status: string; subject: string; section: string; due_at: string | null; n: number; submitted: number; students: number; avg: number | null }>(
        `select a.id, a.title, a.status, s.name as subject, sec.grade || ' ' || sec.name || ' · ' || b.name as section, a.due_at,
                (select count(*) from assessment_questions aq where aq.assessment_id = a.id)::int as n,
                (select count(*) from attempts t where t.assessment_id = a.id and t.submitted_at is not null)::int as submitted,
                (select count(*) from student_profiles sp where sp.section_id = a.section_id)::int as students,
                (select round(avg(100 * t.score / nullif(t.max_score, 0))) from attempts t where t.assessment_id = a.id and t.submitted_at is not null)::int as avg
         from assessments a join subjects s on s.id = a.subject_id join sections sec on sec.id = a.section_id join branches b on b.id = sec.branch_id
         where a.section_id = any($1::uuid[]) order by a.created_at desc limit 100`,
        [ids],
      );
    }
    return tx.q<{ id: string; title: string; status: string; subject: string; section: string; due_at: string | null; n: number; submitted: number; students: number; avg: number | null }>(
      `select a.id, a.title, a.status, s.name as subject, '' as section, a.due_at,
              (select count(*) from assessment_questions aq where aq.assessment_id = a.id)::int as n,
              (select count(*) from attempts t where t.assessment_id = a.id and t.student_id = $1 and t.submitted_at is not null)::int as submitted,
              1 as students,
              (select round(100 * t.score / nullif(t.max_score, 0)) from attempts t where t.assessment_id = a.id and t.student_id = $1 and t.submitted_at is not null limit 1)::int as avg
       from assessments a join subjects s on s.id = a.subject_id
       where a.section_id = (select section_id from student_profiles where user_id = $1) and a.status in ('published', 'closed')
       order by a.created_at desc`,
      [u.id],
    );
  });
  const staff = isStaff(u.role);
  return (
    <>
      <PageHeader title={staff ? "Assessments" : "My tests"} actions={staff && u.role !== "management" ? <Link href="/app/assessments/new" className="btn-primary">New assessment</Link> : undefined} />
      <Card>
        {rows.length === 0 ? <Empty title="No assessments yet" /> : (
          <div className="overflow-x-auto"><table className="w-full">
            <thead><tr><th className="th">Title</th><th className="th">Subject</th>{staff && <th className="th">Section</th>}<th className="th">Status</th><th className="th">Questions</th><th className="th">{staff ? "Submitted" : "Done"}</th><th className="th">{staff ? "Avg score" : "My score"}</th><th className="th">Due</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="td"><Link href={!staff && a.status === "published" && !a.submitted ? `/app/assessments/${a.id}/take` : `/app/assessments/${a.id}`} className="font-medium text-brand-700 hover:underline">{a.title}</Link></td>
                  <td className="td">{a.subject}</td>
                  {staff && <td className="td">{a.section}</td>}
                  <td className="td"><Badge tone={a.status === "published" ? "green" : a.status === "draft" ? "amber" : "slate"}>{a.status}</Badge></td>
                  <td className="td tabular-nums">{a.n}</td>
                  <td className="td tabular-nums">{staff ? `${a.submitted}/${a.students}` : a.submitted ? "✓" : a.status === "published" ? <Link className="btn-primary !py-1" href={`/app/assessments/${a.id}/take`}>Start</Link> : "–"}</td>
                  <td className="td tabular-nums">{a.avg == null ? "–" : `${a.avg}%`}</td>
                  <td className="td whitespace-nowrap">{fmtDate(a.due_at)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>
    </>
  );
}
