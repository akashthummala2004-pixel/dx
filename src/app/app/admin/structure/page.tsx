import { requireUser, db } from "@/lib/auth";
import { adminBranch } from "@/lib/people";
import { Card, PageHeader } from "@/components/ui";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { Submit } from "@/components/form-bits";
import { AdminTabs } from "../tabs";
import { deleteBranch, deleteSection, saveBranch, saveSection } from "../actions";

export default async function Structure() {
  const u = await requireUser("management", "principal", "hod");
  const scope = adminBranch(u);
  const { branches, sections } = await db(u, async (tx) => ({
    branches: await tx.q<{ id: string; name: string; city: string | null; kind: string; sections: number; students: number }>(
      `select b.id, b.name, b.city, b.kind, (select count(*) from sections s where s.branch_id = b.id)::int as sections,
              (select count(*) from student_profiles sp join sections s on s.id = sp.section_id where s.branch_id = b.id)::int as students
       from branches b where $1::uuid is null or b.id = $1 order by b.name`, [scope]),
    sections: await tx.q<{ id: string; branch_id: string; grade: string; name: string; academic_year: string; students: number }>(
      `select s.id, s.branch_id, s.grade, s.name, s.academic_year, (select count(*) from student_profiles sp where sp.section_id = s.id)::int as students
       from sections s where $1::uuid is null or s.branch_id = $1 order by s.grade, s.name`, [scope]),
  }));
  const college = u.institutionKind === "college";
  const unit = college ? "Department" : "Branch";
  return (
    <>
      <PageHeader title="Administration" subtitle={`${unit}s and sections`} />
      <AdminTabs u={u} active="structure" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={college ? "Departments" : "Branches"}>
          <ul className="mb-4 grid gap-2">
            {branches.map((b) => (
              <li key={b.id}>
                <details className="rounded-lg border border-slate-200 p-2">
                  <summary className="cursor-pointer"><b>{b.name}</b> <span className="text-xs text-slate-500">{b.city} · {b.sections} sections · {b.students} students</span></summary>
                  {u.role === "management" && (
                    <AdminForm action={saveBranch} className="mt-2 grid gap-2">
                      <input type="hidden" name="id" value={b.id} />
                      <input name="name" defaultValue={b.name} className="input" required />
                      <input name="city" defaultValue={b.city ?? ""} className="input" placeholder="City" />
                      <select name="kind" defaultValue={b.kind} className="input"><option value="campus">Campus / branch</option><option value="department">Department</option></select>
                      <div className="flex gap-2"><Submit className="btn-secondary !py-1">Save</Submit>
                        <AdminButton action={deleteBranch.bind(null, b.id)} className="btn-danger !py-1" confirm={`Delete ${b.name}?`}>Delete</AdminButton></div>
                    </AdminForm>
                  )}
                </details>
              </li>
            ))}
          </ul>
          {u.role === "management" && (
            <AdminForm action={saveBranch} className="grid gap-2 border-t border-slate-100 pt-3" resetOnSuccess>
              <div className="label">Add {unit.toLowerCase()}</div>
              <input name="name" className="input" placeholder={college ? "Computer Science & Engg." : "Kukatpally campus"} required />
              <input name="city" className="input" placeholder="City" />
              <input type="hidden" name="kind" value={college ? "department" : "campus"} />
              <Submit>Add</Submit>
            </AdminForm>
          )}
        </Card>
        <Card title="Sections" className="lg:col-span-2">
          {branches.map((b) => {
            const rows = sections.filter((s) => s.branch_id === b.id);
            return (
              <div key={b.id} className="mb-5">
                <div className="mb-1 font-semibold">{b.name}</div>
                {rows.length === 0 ? <p className="text-sm text-slate-500">No sections yet.</p> : (
                  <table className="w-full">
                    <thead><tr><th className="th">{college ? "Programme · semester" : "Class"}</th><th className="th">Section</th><th className="th">Year</th><th className="th">Students</th><th className="th" /></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.map((s) => (
                        <tr key={s.id}>
                          <td className="td">{s.grade}</td><td className="td">{s.name}</td><td className="td">{s.academic_year}</td><td className="td tabular-nums">{s.students}</td>
                          <td className="td text-right"><AdminButton action={deleteSection.bind(null, s.id)} confirm={`Delete ${s.grade} ${s.name}?`}>Delete</AdminButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
          <AdminForm action={saveSection} className="grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-5" resetOnSuccess>
            <div className="label sm:col-span-5">Add section</div>
            <select name="branch_id" className="input" required>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            <input name="grade" className="input" placeholder={college ? "B.Tech CSE · Sem 3" : "Class 8"} required />
            <input name="name" className="input" placeholder="A" required />
            <input name="academic_year" className="input" defaultValue="2026-27" />
            <Submit>Add section</Submit>
          </AdminForm>
        </Card>
      </div>
    </>
  );
}
