import { requireUser, db } from "@/lib/auth";
import { adminBranch } from "@/lib/people";
import { LANGUAGES } from "@/lib/ai";
import { Badge, Card, PageHeader } from "@/components/ui";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { Submit } from "@/components/form-bits";
import { AdminTabs } from "../tabs";
import { addStudent, importStudents, resetUserPassword, setActive, updateStudent } from "../actions";

export default async function Students({ searchParams }: { searchParams: Promise<{ section?: string; q?: string }> }) {
  const u = await requireUser("management", "principal", "hod");
  const sp = await searchParams;
  const scope = adminBranch(u);
  const data = await db(u, async (tx) => {
    const sections = await tx.q<{ id: string; label: string; branch_id: string; n: number }>(
      `select s.id, s.grade || ' ' || s.name || ' · ' || b.name as label, s.branch_id, (select count(*) from student_profiles sp where sp.section_id = s.id)::int as n
       from sections s join branches b on b.id = s.branch_id where $1::uuid is null or s.branch_id = $1 order by b.name, s.grade, s.name`, [scope]);
    const branches = await tx.q<{ id: string; name: string }>("select id, name from branches where $1::uuid is null or id = $1 order by name", [scope]);
    const sectionId = sections.find((s) => s.id === sp.section)?.id ?? (sp.q ? null : sections[0]?.id ?? null);
    const students = await tx.q<{
      id: string; name: string; username: string | null; active: boolean; section_id: string; roll_no: string; admission_no: string | null; gender: string | null;
      date_of_birth: string | null; guardian_id: string | null; guardian: string | null; guardian_phone: string | null; guardian_lang: string | null; guardian_active: boolean | null;
    }>(
      `select u.id, u.name, u.username, u.active, sp.section_id, sp.roll_no, sp.admission_no, sp.gender, to_char(sp.date_of_birth, 'YYYY-MM-DD') as date_of_birth,
              g.id as guardian_id, g.name as guardian, g.phone as guardian_phone, g.preferred_language as guardian_lang, g.active as guardian_active
       from student_profiles sp join users u on u.id = sp.user_id join sections s on s.id = sp.section_id left join users g on g.id = sp.guardian_id
       where ($1::uuid is null or sp.section_id = $1) and ($2::uuid is null or s.branch_id = $2)
         and ($3::text is null or u.name ilike '%' || $3 || '%' or sp.admission_no ilike $3 || '%' or g.phone like '%' || $3 || '%')
       order by sp.roll_no limit 500`,
      [sectionId, scope, sp.q || null]);
    return { sections, branches, sectionId, students };
  });
  return (
    <>
      <PageHeader title="Administration" subtitle="Students and their parents / guardians" />
      <AdminTabs u={u} active="students" />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title={`Students (${data.students.length})`}
          actions={<form className="flex gap-2">
            <select name="section" defaultValue={data.sectionId ?? ""} className="input !py-1">{data.sections.map((s) => <option key={s.id} value={s.id}>{s.label} ({s.n})</option>)}</select>
            <input name="q" defaultValue={sp.q} className="input !py-1" placeholder="Name, admission no., mobile" />
            <button className="btn-secondary !py-1">Go</button></form>}>
          <ul className="divide-y divide-slate-100">
            {data.students.map((s) => (
              <li key={s.id} className={`py-2 ${s.active ? "" : "opacity-60"}`}>
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                    <span className="w-8 tabular-nums text-slate-500">{s.roll_no}</span><b>{s.name}</b>
                    <span className="text-xs text-slate-500">{s.admission_no} · login <code>{s.username}</code></span>
                    {!s.active && <Badge tone="red">inactive</Badge>}
                    <span className="ml-auto text-xs text-slate-500">{s.guardian ? `${s.guardian} · ${s.guardian_phone ?? ""} · ${LANGUAGES[s.guardian_lang ?? "en"]}` : "no guardian linked"}</span>
                  </summary>
                  <AdminForm action={updateStudent.bind(null, s.id)} className="mt-2 grid gap-2 sm:grid-cols-6">
                    <input name="name" defaultValue={s.name} className="input sm:col-span-2" required />
                    <select name="section_id" defaultValue={s.section_id} className="input sm:col-span-2">{data.sections.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
                    <input name="roll_no" defaultValue={s.roll_no} className="input" placeholder="Roll" />
                    <select name="gender" defaultValue={s.gender ?? ""} className="input"><option value="">–</option><option value="M">M</option><option value="F">F</option><option value="O">Other</option></select>
                    <input name="admission_no" defaultValue={s.admission_no ?? ""} className="input sm:col-span-2" placeholder="Admission no." />
                    <input name="date_of_birth" type="date" defaultValue={s.date_of_birth ?? ""} className="input sm:col-span-2" />
                    <div className="flex flex-wrap gap-2 sm:col-span-6">
                      <Submit className="btn-secondary !py-1">Save</Submit>
                      <AdminButton action={resetUserPassword.bind(null, s.id, "/app/admin/students")} className="btn-ghost !py-1" confirm={`New temporary password for ${s.name}?`}>Reset student password</AdminButton>
                      {s.guardian_id && <AdminButton action={resetUserPassword.bind(null, s.guardian_id, "/app/admin/students")} className="btn-ghost !py-1" confirm={`New temporary password for ${s.guardian}?`}>Reset parent password</AdminButton>}
                      <AdminButton action={setActive.bind(null, s.id, !s.active, "/app/admin/students")} className={s.active ? "btn-danger !py-1" : "btn-secondary !py-1"} confirm={s.active ? `Mark ${s.name} as left / inactive?` : undefined}>{s.active ? "Deactivate (left school)" : "Re-activate"}</AdminButton>
                    </div>
                  </AdminForm>
                </details>
              </li>
            ))}
            {data.students.length === 0 && <li className="py-6 text-center text-sm text-slate-500">No students here yet. Add one or import a CSV.</li>}
          </ul>
        </Card>
        <div className="grid content-start gap-4">
          <Card title="Import students (CSV)">
            <AdminForm action={importStudents} className="grid gap-2">
              {data.branches.length > 1 && (
                <select name="branch_id" className="input"><option value="">All branches (class + section must be unique)</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              )}
              <input type="file" name="file" accept=".csv,text/csv" className="input" required />
              <details className="text-xs text-slate-600">
                <summary className="cursor-pointer text-brand-700">CSV format</summary>
                <p className="mt-1">Header row, then one student per row:</p>
                <code className="block whitespace-pre-wrap rounded bg-slate-50 p-2">admission_no,name,gender,date_of_birth,class,section,roll_no,guardian_name,guardian_phone,guardian_email,guardian_language{"\n"}1024,Aarav Reddy,M,2013-04-12,Class 8,A,1,Venkat Reddy,9876543210,,te</code>
                <p className="mt-1">Students sign in as <code>&lt;code&gt;-&lt;admission_no&gt;</code>; parents sign in with their mobile number. Siblings with the same parent mobile share one parent account. If any row is invalid, nothing is imported.</p>
              </details>
              <Submit pending="Importing…">Import</Submit>
            </AdminForm>
          </Card>
          <Card title="Enrol one student">
            <AdminForm action={addStudent} className="grid gap-2" resetOnSuccess>
              <input name="name" className="input" placeholder="Student full name" required />
              <div className="grid grid-cols-2 gap-2">
                <input name="admission_no" className="input" placeholder="Admission no." required />
                <input name="roll_no" className="input" placeholder="Roll no." />
                <select name="gender" className="input"><option value="">Gender</option><option value="M">Male</option><option value="F">Female</option><option value="O">Other</option></select>
                <input name="date_of_birth" type="date" className="input" />
              </div>
              <select name="section_id" defaultValue={data.sectionId ?? undefined} className="input" required>{data.sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
              <div className="label mt-1">Parent / guardian</div>
              <input name="guardian_name" className="input" placeholder="Name" />
              <div className="grid grid-cols-2 gap-2">
                <input name="guardian_phone" type="tel" className="input" placeholder="Mobile (login)" />
                <select name="guardian_language" className="input">{Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              </div>
              <input name="guardian_email" type="email" className="input" placeholder="Email (optional)" />
              <Submit>Enrol</Submit>
            </AdminForm>
          </Card>
        </div>
      </div>
    </>
  );
}
