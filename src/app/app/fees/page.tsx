import Link from "next/link";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { Badge, Card, PageHeader, Stat, Tabs, fmtDate, inr } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { ActionForm, Submit } from "@/components/form-bits";
import { raiseInvoices, recordPayment, sendFeeReminders, setConcession } from "./actions";

type Inv = { id: string; student_id: string; student: string; admission_no: string | null; section: string; branch: string; title: string; amount: number; discount: number; due_date: string; days: number; status: string; paid_at: string | null; payment_method: string | null; payment_ref: string | null; notes: string | null };

export default async function Fees({ searchParams }: { searchParams: Promise<{ branch?: string; view?: string; q?: string }> }) {
  const u = await requireUser("management", "principal");
  const sp = await searchParams;
  const view = ["overdue", "due", "paid"].includes(sp.view ?? "") ? sp.view! : "overdue";
  const data = await db(u, async (tx) => {
    const ids = await visibleSectionIds(u, tx);
    const byBranch = await tx.q<{ id: string; name: string; billed: number; collected: number; overdue: number; overdue_n: number }>(
      `select b.id, b.name, sum(f.amount - f.discount)::int as billed, sum(case when f.status = 'paid' then f.amount - f.discount else 0 end)::int as collected,
              sum(case when f.status = 'due' and f.due_date < current_date then f.amount - f.discount else 0 end)::int as overdue,
              count(distinct case when f.status = 'due' and f.due_date < current_date then f.student_id end)::int as overdue_n
       from fee_invoices f join student_profiles sp on sp.user_id = f.student_id join sections s on s.id = sp.section_id join branches b on b.id = s.branch_id
       where sp.section_id = any($1::uuid[]) and f.due_date <= current_date + 60
       group by b.id, b.name order by b.name`, [ids]);
    const invoices = await tx.q<Inv>(
      `select f.id, u.id as student_id, u.name as student, sp.admission_no, s.grade || ' ' || s.name as section, b.name as branch, f.title, f.amount, f.discount, f.due_date,
              (current_date - f.due_date)::int as days, f.status, f.paid_at, f.payment_method, f.payment_ref, f.notes
       from fee_invoices f join users u on u.id = f.student_id join student_profiles sp on sp.user_id = u.id join sections s on s.id = sp.section_id join branches b on b.id = s.branch_id
       where sp.section_id = any($1::uuid[]) and ($2::uuid is null or b.id = $2)
         and case $3 when 'overdue' then f.status = 'due' and f.due_date < current_date
                     when 'due' then f.status = 'due' and f.due_date >= current_date
                     else f.status = 'paid' end
         and ($4::text is null or u.name ilike '%' || $4 || '%' or sp.admission_no ilike $4 || '%')
       order by ${view === "paid" ? "f.paid_at desc" : "f.due_date, b.name, u.name"} limit 300`, [ids, sp.branch ?? null, view, sp.q || null]);
    const sections = await tx.q<{ id: string; label: string }>(
      "select s.id, s.grade || ' ' || s.name || ' · ' || b.name as label from sections s join branches b on b.id = s.branch_id where s.id = any($1::uuid[]) order by b.name, s.grade, s.name", [ids]);
    return { byBranch, invoices, sections };
  });
  const t = data.byBranch.reduce((a, b) => ({ billed: a.billed + b.billed, collected: a.collected + b.collected, overdue: a.overdue + b.overdue, n: a.n + b.overdue_n }), { billed: 0, collected: 0, overdue: 0, n: 0 });
  const qs = (v: string) => `/app/fees?view=${v}${sp.branch ? `&branch=${sp.branch}` : ""}`;
  return (
    <>
      <PageHeader title="Fees" subtitle="Invoices due up to 60 days ahead. Reminders go to parents on WhatsApp in their own language."
        actions={<>
          <Link href="/app/fee-structures" className="btn-secondary">Fee structures</Link>
          {view === "overdue" && data.invoices.length > 0 && <ActionButton action={sendFeeReminders.bind(null, data.invoices.map((o) => o.id))} className="btn-primary" pending="Translating & sending…" confirm={`Send WhatsApp reminders for ${data.invoices.length} overdue invoices?`}>Remind {data.invoices.length} overdue</ActionButton>}
        </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Billed" value={inr(t.billed)} />
        <Stat label="Collected" value={inr(t.collected)} hint={t.billed ? `${Math.round((100 * t.collected) / t.billed)}% recovery` : undefined} tone="good" />
        <Stat label="Overdue" value={inr(t.overdue)} tone={t.overdue ? "bad" : "good"} />
        <Stat label="Families at risk" value={t.n} tone={t.n ? "warn" : "good"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="grid content-start gap-4">
          <Card title="By branch">
            <table className="w-full">
              <tbody className="divide-y divide-slate-100">
                {data.byBranch.map((b) => (
                  <tr key={b.id} className={sp.branch === b.id ? "bg-brand-50" : ""}>
                    <td className="td"><Link href={`/app/fees?view=${view}&branch=${b.id}`} className="font-medium text-brand-700 hover:underline">{b.name}</Link><div className="text-xs text-slate-500">{Math.round((100 * b.collected) / Math.max(1, b.billed))}% collected</div></td>
                    <td className="td text-right tabular-nums text-red-700">{b.overdue ? inr(b.overdue) : "–"}<div className="text-xs text-slate-500">{b.overdue_n} students</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {sp.branch && <Link href={`/app/fees?view=${view}`} className="mt-2 inline-block text-sm text-brand-700">Show all branches</Link>}
          </Card>
          <Card title="Raise a one-off invoice">
            <ActionForm action={raiseInvoices} className="grid gap-2">
              <input name="title" className="input" placeholder="e.g. Term 3 tuition" required />
              <div className="grid grid-cols-2 gap-2">
                <input name="amount" type="number" min={1} step="1" className="input" placeholder="Amount ₹" required />
                <input name="due_date" type="date" className="input" required />
              </div>
              <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 p-2 text-sm">
                {data.sections.map((s) => <label key={s.id} className="flex items-center gap-2 py-0.5"><input type="checkbox" name="sections" value={s.id} /> {s.label}</label>)}
              </div>
              <Submit pending="Raising…">Raise for selected sections</Submit>
              <p className="text-xs text-slate-500">One invoice per active student. Parents see it immediately and can pay online if Razorpay is connected.</p>
            </ActionForm>
          </Card>
        </div>
        <Card className="xl:col-span-2" title={<span className="flex items-center gap-3">Invoices<form className="inline"><input type="hidden" name="view" value={view} /><input name="q" defaultValue={sp.q} className="input !w-48 !py-1 font-normal" placeholder="Student or admission no." /></form></span>}>
          <Tabs active={view} items={[{ key: "overdue", label: "Overdue", href: qs("overdue") }, { key: "due", label: "Upcoming", href: qs("due") }, { key: "paid", label: "Paid", href: qs("paid") }]} />
          <div className="max-h-[40rem] overflow-y-auto">
            <ul className="divide-y divide-slate-100">
              {data.invoices.map((o) => (
                <li key={o.id} className="py-2">
                  <details>
                    <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 text-sm">
                      <span className="min-w-48 flex-1"><b>{o.student}</b> <span className="text-xs text-slate-500">{o.admission_no} · {o.section} · {o.branch}</span></span>
                      <span>{o.title}</span>
                      <span className="tabular-nums font-semibold">{inr(Number(o.amount) - Number(o.discount))}</span>
                      {Number(o.discount) > 0 && <Badge tone="green">−{inr(Number(o.discount))}</Badge>}
                      {o.status === "paid"
                        ? <span className="text-xs text-slate-500">paid {fmtDate(o.paid_at)} · {o.payment_method ?? "–"} {o.payment_ref} · <Link href={`/app/fees/receipt/${o.id}`} className="text-brand-700 hover:underline">receipt</Link></span>
                        : <span className={`text-xs ${o.days > 30 ? "font-semibold text-red-700" : "text-slate-500"}`}>{o.days > 0 ? `${o.days} days overdue` : `due ${fmtDate(o.due_date)}`}</span>}
                    </summary>
                    {o.status === "due" && (
                      <div className="mt-2 grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
                        <ActionForm action={recordPayment.bind(null, o.id)} className="grid gap-2">
                          <div className="label">Record payment at office</div>
                          <div className="flex gap-2">
                            <select name="method" className="input"><option value="cash">Cash</option><option value="upi">UPI</option><option value="cheque">Cheque</option><option value="bank_transfer">Bank transfer</option><option value="card">Card (POS)</option></select>
                            <input name="ref" className="input" placeholder="Txn / cheque no." />
                          </div>
                          <Submit className="btn-secondary !py-1">Mark paid</Submit>
                        </ActionForm>
                        <ActionForm action={setConcession.bind(null, o.id)} className="grid gap-2">
                          <div className="label">Concession / scholarship</div>
                          <div className="flex gap-2">
                            <input name="discount" type="number" min={0} max={Number(o.amount)} defaultValue={Number(o.discount)} className="input !w-28" />
                            <input name="notes" defaultValue={o.notes ?? ""} className="input" placeholder="Reason" />
                          </div>
                          <Submit className="btn-secondary !py-1">Save concession</Submit>
                        </ActionForm>
                      </div>
                    )}
                  </details>
                </li>
              ))}
              {data.invoices.length === 0 && <li className="py-6 text-center text-sm text-slate-500">Nothing here.</li>}
            </ul>
          </div>
        </Card>
      </div>
    </>
  );
}
