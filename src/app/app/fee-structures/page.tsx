import Link from "next/link";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { Badge, Card, PageHeader, inr } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { ActionForm, Submit } from "@/components/form-bits";
import { applyStructure, deleteStructure, saveStructure } from "./actions";

const ROWS = 12; // keep in step with MAX_ROWS in actions.ts
const year = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1;
const ay = `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
const STARTER = [
  { head: "Admission / annual fee", due: `${year}-04-10` },
  { head: "Tuition · Term 1", due: `${year}-04-30` },
  { head: "Tuition · Term 2", due: `${year}-09-30` },
  { head: "Tuition · Term 3", due: `${year + 1}-01-15` },
  { head: "Books & uniform", due: `${year}-05-31` },
  { head: "Transport", due: `${year}-06-15` },
  { head: "Exam fee", due: `${year}-11-30` },
];

type Item = { head: string; amount: number; due_date: string };

export default async function FeeStructures({ searchParams }: { searchParams: Promise<{ id?: string; new?: string }> }) {
  const u = await requireUser("management", "principal");
  const sp = await searchParams;
  const data = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    const structures = await tx.q<{ id: string; name: string; grade: string | null; academic_year: string; branch_id: string | null; branch: string | null; total: number; heads: number; billed: number; collected: number }>(
      `select f.id, f.name, f.grade, f.academic_year, f.branch_id, b.name as branch,
              coalesce((select sum(amount) from fee_structure_items i where i.structure_id = f.id), 0)::int as total,
              (select count(*) from fee_structure_items i where i.structure_id = f.id)::int as heads,
              (select count(distinct student_id) from fee_invoices v where v.structure_id = f.id)::int as billed,
              coalesce((select round(100 * sum(case when v.status = 'paid' then v.amount - v.discount else 0 end) / nullif(sum(v.amount - v.discount), 0)) from fee_invoices v where v.structure_id = f.id), 0)::int as collected
       from fee_structures f left join branches b on b.id = f.branch_id
       where $1::uuid is null or f.branch_id is null or f.branch_id = $1
       order by f.academic_year desc, f.grade nulls last, f.name`, [u.role === "principal" ? u.branchId : null]);
    const sections = await tx.q<{ id: string; grade: string; label: string; students: number }>(
      `select s.id, s.grade, s.grade || ' ' || s.name || ' · ' || b.name as label,
              (select count(*) from student_profiles p join users su on su.id = p.user_id where p.section_id = s.id and su.active)::int as students
       from sections s join branches b on b.id = s.branch_id where s.id = any($1::uuid[]) order by b.name, s.grade, s.name`, [ids]);
    const branches = u.role === "management" ? await tx.q<{ id: string; name: string }>("select id, name from branches order by name") : [];
    const current = sp.id ? structures.find((s) => s.id === sp.id) ?? null : null;
    const items = current ? await tx.q<Item>("select head, amount, to_char(due_date, 'YYYY-MM-DD') as due_date from fee_structure_items where structure_id = $1 order by position", [current.id]) : [];
    return { structures, sections, branches, current, items };
  });
  const grades = [...new Set(data.sections.map((s) => s.grade))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const c = data.current;
  const editing = !!c || sp.new === "1";
  const rows: { head: string; amount: string; due: string }[] = Array.from({ length: ROWS }, (_, i) => {
    const it = data.items[i];
    if (it) return { head: it.head, amount: String(Number(it.amount)), due: it.due_date };
    const st = !c ? STARTER[i] : undefined;
    return { head: st?.head ?? "", amount: "", due: st?.due ?? "" };
  });
  const canEdit = !c || u.role === "management" || c.branch_id === u.branchId;
  return (
    <>
      <PageHeader title="Fee structures" subtitle="Set fee heads and instalment due dates once per class, then bill whole sections in one step."
        actions={<><Link href="/app/fees" className="btn-ghost">← Fees</Link><Link href="/app/fee-structures?new=1" className="btn-primary">New structure</Link></>} />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Structures">
          <ul className="grid gap-1">
            {data.structures.map((s) => (
              <li key={s.id}>
                <Link href={`/app/fee-structures?id=${s.id}`} className={`block rounded-lg px-3 py-2 ${c?.id === s.id ? "bg-brand-50 ring-1 ring-brand-200" : "hover:bg-slate-50"}`}>
                  <div className="flex items-center justify-between gap-2"><span className="font-medium">{s.name}</span><span className="tabular-nums font-semibold">{inr(s.total)}</span></div>
                  <div className="text-xs text-slate-500">{s.grade ?? "Any class"} · {s.academic_year} · {s.branch ?? "All branches"} · {s.heads} heads</div>
                  {s.billed > 0 && <div className="mt-1 text-xs text-slate-600">{s.billed} students billed · {s.collected}% collected</div>}
                </Link>
              </li>
            ))}
            {data.structures.length === 0 && <li className="text-sm text-slate-500">No structures yet. Create one per class (e.g. one for Class 8, one for Class 9).</li>}
          </ul>
        </Card>

        {editing ? (
          <div className="grid content-start gap-4 xl:col-span-2">
            <Card title={c ? `Edit · ${c.name}` : "New fee structure"} actions={c && canEdit ? <ActionButton action={deleteStructure.bind(null, c.id)} className="btn-ghost text-red-700" confirm={`Delete “${c.name}”? Invoices already raised stay as they are.`}>Delete</ActionButton> : undefined}>
              <ActionForm action={saveStructure.bind(null, c?.id ?? null)} className="grid gap-4">
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-2"><label className="label">Name</label><input name="name" required defaultValue={c?.name ?? ""} className="input" placeholder={`Class 8 · ${ay}`} /></div>
                  <div><label className="label">Class</label>
                    <select name="grade" defaultValue={c?.grade ?? ""} className="input"><option value="">Any class</option>{grades.map((g) => <option key={g} value={g}>{g}</option>)}</select></div>
                  <div><label className="label">Academic year</label><input name="academic_year" defaultValue={c?.academic_year ?? ay} className="input" /></div>
                  {u.role === "management" && (
                    <div className="sm:col-span-2"><label className="label">Branch</label>
                      <select name="branch_id" defaultValue={c?.branch_id ?? ""} className="input"><option value="">All branches</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead><tr><th className="th">Fee head / instalment</th><th className="th w-36">Amount ₹</th><th className="th w-44">Due date</th></tr></thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={i}>
                          <td className="py-1 pr-2"><input name={`head_${i}`} defaultValue={r.head} className="input" placeholder={i < 3 ? "e.g. Lab fee" : ""} /></td>
                          <td className="py-1 pr-2"><input name={`amount_${i}`} type="number" min={1} step="1" defaultValue={r.amount} className="input tabular-nums" /></td>
                          <td className="py-1"><input name={`due_${i}`} type="date" defaultValue={r.due} className="input" /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-1 text-xs text-slate-500">Rows without an amount are ignored. Each row becomes a separate invoice, so parents can pay term by term.</p>
                </div>
                {canEdit ? <div><Submit pending="Saving…">{c ? "Save changes" : "Create structure"}</Submit></div> : <p className="text-sm text-slate-500">This structure belongs to management; you can apply it to your sections.</p>}
              </ActionForm>
            </Card>

            {c && (
              <Card title={`Bill students · ${inr(data.items.reduce((s, i) => s + Number(i.amount), 0))} per student`}>
                <ActionForm action={applyStructure.bind(null, c.id)} className="grid gap-3">
                  <div className="grid max-h-56 gap-1 overflow-y-auto rounded-lg border border-slate-200 p-2 text-sm sm:grid-cols-2">
                    {data.sections.map((s) => (
                      <label key={s.id} className="flex items-center gap-2 py-0.5">
                        <input type="checkbox" name="sections" value={s.id} defaultChecked={!!c.grade && s.grade === c.grade} />
                        {s.label} <span className="text-xs text-slate-500">({s.students})</span>
                        {!!c.grade && s.grade === c.grade && <Badge tone="blue">matches</Badge>}
                      </label>
                    ))}
                  </div>
                  <div><Submit pending="Raising invoices…">Raise invoices for selected sections</Submit></div>
                  <p className="text-xs text-slate-500">One invoice per fee head per active student. Running it again only bills students who don&apos;t have that head yet, such as new admissions.</p>
                </ActionForm>
              </Card>
            )}
          </div>
        ) : (
          <Card className="xl:col-span-2"><p className="text-sm text-slate-600">Pick a structure to edit or bill students, or create a new one. Concessions and payments are recorded per invoice on the <Link href="/app/fees" className="text-brand-700 hover:underline">Fees</Link> page.</p></Card>
        )}
      </div>
    </>
  );
}
