import Link from "next/link";
import { requireUser, db } from "@/lib/auth";
import { Card, PageHeader } from "@/components/ui";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { Submit } from "@/components/form-bits";
import { AdminTabs } from "../tabs";
import { deleteSubject, saveSubject } from "../actions";

export default async function Subjects() {
  const u = await requireUser("management", "principal", "hod");
  const { subjects, grades } = await db(u, async (tx) => ({
    subjects: await tx.q<{ id: string; name: string; code: string | null; grade: string; chapters: number; subtopics: number; questions: number; teachers: number }>(
      `select s.id, s.name, s.code, s.grade,
              (select count(*) from topics t where t.subject_id = s.id and t.parent_id is null)::int as chapters,
              (select count(*) from topics t where t.subject_id = s.id and t.parent_id is not null)::int as subtopics,
              (select count(*) from questions q where q.subject_id = s.id and q.status = 'approved')::int as questions,
              (select count(distinct teacher_id) from teacher_assignments ta where ta.subject_id = s.id)::int as teachers
       from subjects s order by s.grade, s.name`),
    grades: (await tx.q<{ grade: string }>("select distinct grade from sections order by grade")).map((g) => g.grade),
  }));
  const college = u.institutionKind === "college";
  return (
    <>
      <PageHeader title="Administration" subtitle="Subjects and their syllabus (chapters → sub-topics)" />
      <AdminTabs u={u} active="subjects" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Subjects" className="lg:col-span-2">
          <table className="w-full">
            <thead><tr><th className="th">Subject</th><th className="th">{college ? "Programme" : "Class"}</th><th className="th">Syllabus</th><th className="th">Question bank</th><th className="th">Teachers</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {subjects.map((s) => (
                <tr key={s.id}>
                  <td className="td"><Link href={`/app/admin/subjects/${s.id}`} className="font-medium text-brand-700 hover:underline">{s.name}</Link> <span className="text-xs text-slate-500">{s.code}</span></td>
                  <td className="td">{s.grade}</td>
                  <td className={`td ${s.subtopics ? "" : "font-medium text-amber-700"}`}>{s.subtopics ? `${s.chapters} chapters · ${s.subtopics} sub-topics` : "Not loaded yet →"}</td>
                  <td className="td tabular-nums">{s.questions}</td>
                  <td className="td tabular-nums">{s.teachers}</td>
                  <td className="td text-right">{u.role !== "hod" && <AdminButton action={deleteSubject.bind(null, s.id)} confirm={`Delete ${s.name} and its syllabus?`}>Delete</AdminButton>}</td>
                </tr>
              ))}
              {subjects.length === 0 && <tr><td className="td text-slate-500" colSpan={6}>No subjects yet.</td></tr>}
            </tbody>
          </table>
        </Card>
        <Card title="Add subject">
          <AdminForm action={saveSubject} className="grid gap-2" resetOnSuccess>
            <input name="name" className="input" placeholder={college ? "Data Structures" : "Mathematics"} required />
            <input name="code" className="input" placeholder={college ? "CS301" : "MATH8 (optional)"} />
            <input name="grade" className="input" list="grades" placeholder={college ? "B.Tech CSE · Sem 3" : "Class 8"} required />
            <datalist id="grades">{grades.map((g) => <option key={g} value={g} />)}</datalist>
            <p className="text-xs text-slate-500">Use the same class/programme name as your sections so teachers can be assigned.</p>
            <Submit>Add subject</Submit>
          </AdminForm>
        </Card>
      </div>
    </>
  );
}
