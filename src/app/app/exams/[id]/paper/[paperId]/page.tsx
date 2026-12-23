import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { Badge, Card, Notice, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm } from "@/components/form-bits";
import { MarksButtons } from "./buttons";
import { saveMarks } from "../../../actions";

export default async function Paper({ params }: { params: Promise<{ id: string; paperId: string }> }) {
  const u = await requireUser("management", "principal", "hod", "teacher");
  const { id, paperId } = await params;
  const data = await db(u, async (tx) => {
    const p = await tx.one<{ id: string; exam: string; status: string; section_id: string; subject_id: string; section: string; subject: string; exam_date: string | null; max_marks: number; pass_marks: number; submitted_at: string | null; submitter: string | null }>(
      `select p.id, e.name as exam, e.status, p.section_id, p.subject_id, s.grade || ' ' || s.name as section, sub.name as subject, p.exam_date, p.max_marks, p.pass_marks,
              p.submitted_at, su.name as submitter
       from exam_papers p join exams e on e.id = p.exam_id join sections s on s.id = p.section_id join subjects sub on sub.id = p.subject_id
       left join users su on su.id = p.submitted_by where p.id = $1 and p.exam_id = $2`, [paperId, id]);
    if (!p) return null;
    const teaches = !!(await tx.one("select 1 from teacher_assignments where teacher_id = $1 and section_id = $2 and subject_id = $3", [u.id, p.section_id, p.subject_id]));
    const sees = u.role === "teacher" ? teaches : (await visibleSectionIds(u, tx)).includes(p.section_id);
    if (!sees) return null;
    const roster = await tx.q<{ id: string; name: string; roll_no: string; marks: number | null; absent: boolean | null; remarks: string | null }>(
      `select u.id, u.name, sp.roll_no, m.marks, m.absent, m.remarks from student_profiles sp join users u on u.id = sp.user_id
       left join exam_marks m on m.paper_id = $2 and m.student_id = u.id where sp.section_id = $1 and u.active order by sp.roll_no`, [p.section_id, paperId]);
    return { p, roster };
  });
  if (!data) notFound();
  const { p, roster } = data;
  const admin = u.role === "management" || u.role === "principal";
  const editable = admin || (u.role === "teacher" && !p.submitted_at);
  const max = Number(p.max_marks);
  return (
    <>
      <PageHeader title={`${p.subject} · ${p.section}`} subtitle={`${p.exam} · ${fmtDate(p.exam_date)} · out of ${max}, pass ${Number(p.pass_marks)}`}
        actions={<Link href={u.role === "teacher" ? "/app/exams" : `/app/exams/${id}`} className="btn-ghost">← Back</Link>} />
      {p.submitted_at && <div className="mb-3"><Notice tone={admin ? "amber" : "green"}>Submitted {fmtDate(p.submitted_at)}{p.submitter ? ` by ${p.submitter}` : ""}. {admin ? "You can still correct marks; every change is recorded in the audit log." : "Locked. Ask the principal to unlock it if a correction is needed."}</Notice></div>}
      {p.status === "published" && admin && <div className="mb-3"><Notice tone="red">Results are already published: parents will see any correction immediately.</Notice></div>}
      <Card>
        <ActionForm action={saveMarks.bind(null, paperId)}>
          <table className="w-full">
            <thead><tr><th className="th w-14">Roll</th><th className="th">Student</th><th className="th w-32">Marks / {max}</th><th className="th w-20">Absent</th><th className="th">Remarks</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {roster.map((r) => (
                <tr key={r.id}>
                  <td className="td tabular-nums">{r.roll_no}</td>
                  <td className="td">{r.name} {r.marks != null && Number(r.marks) < Number(p.pass_marks) && <Badge tone="red">below pass</Badge>}</td>
                  <td className="py-1"><input name={`m_${r.id}`} type="number" step="0.5" min={0} max={max} defaultValue={r.marks == null ? "" : Number(r.marks)} disabled={!editable} className="input !py-1 tabular-nums" /></td>
                  <td className="td"><input name={`a_${r.id}`} type="checkbox" defaultChecked={!!r.absent} disabled={!editable} /></td>
                  <td className="py-1"><input name={`r_${r.id}`} defaultValue={r.remarks ?? ""} disabled={!editable} className="input !py-1" placeholder="optional" /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {editable && <MarksButtons teacher={u.role === "teacher"} />}
        </ActionForm>
      </Card>
    </>
  );
}
