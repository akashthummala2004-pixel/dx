import { requireUser, db } from "@/lib/auth";
import { adminBranch } from "@/lib/people";
import { Card, PageHeader } from "@/components/ui";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { Submit } from "@/components/form-bits";
import { AdminTabs } from "../tabs";
import { addAssignment, removeAssignment } from "../actions";

export default async function Assignments() {
  const u = await requireUser("management", "principal", "hod");
  const scope = adminBranch(u);
  const data = await db(u, async (tx) => ({
    rows: await tx.q<{ teacher_id: string; teacher: string; section_id: string; section: string; subject_id: string; subject: string }>(
      `select ta.teacher_id, t.name as teacher, ta.section_id, s.grade || ' ' || s.name || ' · ' || b.name as section, ta.subject_id, sub.name as subject
       from teacher_assignments ta join users t on t.id = ta.teacher_id join sections s on s.id = ta.section_id join branches b on b.id = s.branch_id
       join subjects sub on sub.id = ta.subject_id where $1::uuid is null or s.branch_id = $1 order by b.name, s.grade, s.name, sub.name`, [scope]),
    teachers: await tx.q<{ id: string; name: string }>("select id, name from users where role in ('teacher','hod','principal') and active and ($1::uuid is null or branch_id = $1) order by name", [scope]),
    sections: await tx.q<{ id: string; label: string; grade: string }>(
      "select s.id, s.grade || ' ' || s.name || ' · ' || b.name as label, s.grade from sections s join branches b on b.id = s.branch_id where $1::uuid is null or s.branch_id = $1 order by b.name, s.grade, s.name", [scope]),
    subjects: await tx.q<{ id: string; name: string; grade: string }>("select id, name, grade from subjects order by grade, name"),
  }));
  const bySection = Object.entries(data.rows.reduce<Record<string, typeof data.rows>>((a, r) => ((a[r.section] ??= []).push(r), a), {}));
  return (
    <>
      <PageHeader title="Administration" subtitle="Who teaches what, where. This drives each teacher's sections, heatmaps and question banks." />
      <AdminTabs u={u} active="assignments" />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Assign" className="xl:order-2">
          <AdminForm action={addAssignment} className="grid gap-2">
            <select name="teacher_id" className="input" required><option value="">Teacher…</option>{data.teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            <select name="section_id" className="input" required><option value="">Section…</option>{data.sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
            <select name="subject_id" className="input" required><option value="">Subject…</option>{data.subjects.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.grade}</option>)}</select>
            <Submit>Assign</Submit>
          </AdminForm>
        </Card>
        <Card title={`Assignments (${data.rows.length})`} className="xl:col-span-2">
          {bySection.length === 0 && <p className="text-sm text-slate-500">Nothing assigned yet.</p>}
          {bySection.map(([section, rows]) => (
            <div key={section} className="mb-3">
              <div className="text-sm font-semibold">{section}</div>
              <ul className="mt-1 flex flex-wrap gap-2">
                {rows.map((r) => (
                  <li key={r.teacher_id + r.subject_id} className="flex items-center gap-1 rounded-lg border border-slate-200 py-0.5 pl-2 text-sm">
                    {r.subject}: <b>{r.teacher}</b>
                    <AdminButton action={removeAssignment.bind(null, r.teacher_id, r.section_id, r.subject_id)} confirm={`Remove ${r.teacher} from ${r.subject} in ${section}?`}>✕</AdminButton>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}
