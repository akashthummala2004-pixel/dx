import { requireUser, db } from "@/lib/auth";
import { adminBranch } from "@/lib/people";
import { Badge, Card, PageHeader, fmtDate } from "@/components/ui";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { Submit } from "@/components/form-bits";
import { emailConfigured } from "@/lib/mail";
import { AdminTabs } from "../tabs";
import { addStaff, importStaff, resetUserPassword, setActive, updateStaff } from "../actions";

const ROLE_LABEL: Record<string, string> = { management: "Management", principal: "Principal", hod: "HOD", teacher: "Teacher" };

export default async function Staff({ searchParams }: { searchParams: Promise<{ q?: string; inactive?: string }> }) {
  const u = await requireUser("management", "principal", "hod");
  const sp = await searchParams;
  const scope = adminBranch(u);
  const { staff, branches } = await db(u, async (tx) => ({
    staff: await tx.q<{ id: string; name: string; role: string; email: string | null; phone: string | null; branch_id: string | null; branch: string | null; active: boolean; last_login_at: string | null; classes: number }>(
      `select u.id, u.name, u.role, u.email, u.phone, u.branch_id, b.name as branch, u.active, u.last_login_at,
              (select count(*) from teacher_assignments ta where ta.teacher_id = u.id)::int as classes
       from users u left join branches b on b.id = u.branch_id
       where u.role in ('management','principal','hod','teacher') and ($1::uuid is null or u.branch_id = $1)
         and ($2::text is null or u.name ilike '%' || $2 || '%' or u.email ilike '%' || $2 || '%' or u.phone like '%' || $2 || '%')
         and (u.active or $3)
       order by u.active desc, case u.role when 'management' then 0 when 'principal' then 1 when 'hod' then 2 else 3 end, u.name`,
      [scope, sp.q || null, !!sp.inactive]),
    branches: await tx.q<{ id: string; name: string }>("select id, name from branches where $1::uuid is null or id = $1 order by name", [scope]),
  }));
  const roleOptions = (u.role === "management" ? ["teacher", "hod", "principal", "management"] : ["teacher", "hod"]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>);
  return (
    <>
      <PageHeader title="Administration" subtitle="Staff accounts" />
      <AdminTabs u={u} active="staff" />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title={`Staff (${staff.length})`} className="xl:col-span-2"
          actions={<form className="flex gap-2"><input name="q" defaultValue={sp.q} className="input !py-1" placeholder="Search" /><label className="flex items-center gap-1 text-xs"><input type="checkbox" name="inactive" defaultChecked={!!sp.inactive} /> inactive</label><button className="btn-secondary !py-1">Go</button></form>}>
          <ul className="divide-y divide-slate-100">
            {staff.map((s) => (
              <li key={s.id} className={`py-2 ${s.active ? "" : "opacity-60"}`}>
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                    <b>{s.name}</b><Badge tone="blue">{ROLE_LABEL[s.role]}</Badge>{s.branch && <span className="text-xs text-slate-500">{s.branch}</span>}
                    {!s.active && <Badge tone="red">inactive</Badge>}
                    <span className="ml-auto text-xs text-slate-500">{s.role === "teacher" ? `${s.classes} classes · ` : ""}{s.last_login_at ? `last sign-in ${fmtDate(s.last_login_at)}` : "never signed in"}</span>
                  </summary>
                  <AdminForm action={updateStaff.bind(null, s.id)} className="mt-2 grid gap-2 sm:grid-cols-5">
                    <input name="name" defaultValue={s.name} className="input" required />
                    <select name="role" defaultValue={s.role} className="input">{roleOptions}</select>
                    <select name="branch_id" defaultValue={s.branch_id ?? ""} className="input"><option value="">(none)</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                    <input name="email" defaultValue={s.email ?? ""} className="input" placeholder="Email" />
                    <input name="phone" defaultValue={s.phone ?? ""} className="input" placeholder="Mobile" />
                    <div className="flex flex-wrap gap-2 sm:col-span-5">
                      <Submit className="btn-secondary !py-1">Save</Submit>
                      <AdminButton action={resetUserPassword.bind(null, s.id, "/app/admin/staff")} className="btn-ghost !py-1" confirm={`Create a new temporary password for ${s.name}?`}>Reset password</AdminButton>
                      {s.id !== u.id && <AdminButton action={setActive.bind(null, s.id, !s.active, "/app/admin/staff")} className={s.active ? "btn-danger !py-1" : "btn-secondary !py-1"} confirm={s.active ? `Deactivate ${s.name}? They will be signed out.` : undefined}>{s.active ? "Deactivate" : "Re-activate"}</AdminButton>}
                    </div>
                  </AdminForm>
                </details>
              </li>
            ))}
          </ul>
        </Card>
        <div className="grid content-start gap-4">
          <Card title="Add staff member">
            <AdminForm action={addStaff} className="grid gap-2" resetOnSuccess>
              <input name="name" className="input" placeholder="Full name" required />
              <select name="role" className="input">{roleOptions}</select>
              <select name="branch_id" className="input">{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              <input name="email" type="email" className="input" placeholder="Email (recommended)" />
              <input name="phone" type="tel" className="input" placeholder="Mobile" />
              <Submit>Add</Submit>
              <p className="text-xs text-slate-500">{emailConfigured() ? "Staff with an email also receive an invite link." : "You'll get a temporary password to hand over. Connect email (RESEND_API_KEY) to send invites automatically."}</p>
            </AdminForm>
          </Card>
          <Card title="Import staff (CSV)">
            <AdminForm action={importStaff} className="grid gap-2">
              <input type="file" name="file" accept=".csv,text/csv" className="input" required />
              <p className="text-xs text-slate-500">Columns: <code>name, role, branch, email, phone</code>. Role is teacher, hod or principal; branch must match a {u.institutionKind === "college" ? "department" : "branch"} name.</p>
              <Submit pending="Importing…">Import</Submit>
            </AdminForm>
          </Card>
        </div>
      </div>
    </>
  );
}
