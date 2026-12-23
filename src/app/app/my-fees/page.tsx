import Link from "next/link";
import { requireUser, db } from "@/lib/auth";
import { Badge, Card, Empty, PageHeader, fmtDate, inr } from "@/components/ui";
import { PayButton } from "../pay/pay-button";

/** A parent's fees for each of their children: pay what's due, download receipts for what's paid. */
export default async function MyFees() {
  const u = await requireUser("parent");
  const kids = await db(u, async (tx) => {
    const children = await tx.q<{ id: string; name: string }>(
      "select u.id, u.name from student_profiles sp join users u on u.id = sp.user_id where sp.guardian_id = $1 order by u.name", [u.id]);
    return Promise.all(children.map(async (c) => ({
      ...c,
      fees: await tx.q<{ id: string; title: string; amount: number; discount: number; due_date: string; status: string }>(
        "select id, title, amount, discount, due_date, status from fee_invoices where student_id = $1 order by due_date", [c.id]),
    })));
  });
  if (!kids.length) return <Empty title="No student is linked to your account yet." />;
  return (
    <>
      <PageHeader title="Fees" subtitle="Pay securely by UPI, card or net-banking through Razorpay. Receipts appear here as soon as a payment goes through." />
      <div className="grid gap-4">
        {kids.map((k) => {
          const net = (f: (typeof k.fees)[0]) => Number(f.amount) - Number(f.discount);
          const due = k.fees.filter((f) => f.status === "due");
          const paid = k.fees.filter((f) => f.status === "paid");
          return (
            <Card key={k.id} title={k.name}
              actions={<span className="text-sm text-slate-600">Due <b className="tabular-nums text-slate-900">{inr(due.reduce((s, f) => s + net(f), 0))}</b> · Paid <b className="tabular-nums text-slate-900">{inr(paid.reduce((s, f) => s + net(f), 0))}</b></span>}>
              {k.fees.length === 0 ? <p className="text-sm text-slate-600">No fees raised yet.</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead><tr><th className="th">Fee</th><th className="th">Due date</th><th className="th">Amount</th><th className="th">Status</th><th className="th"></th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {k.fees.map((f) => (
                        <tr key={f.id}>
                          <td className="td">{f.title}</td>
                          <td className="td whitespace-nowrap">{fmtDate(f.due_date)}</td>
                          <td className="td whitespace-nowrap tabular-nums">{inr(net(f))}{Number(f.discount) > 0 && <div className="text-xs text-emerald-700">concession {inr(Number(f.discount))}</div>}</td>
                          <td className="td">{f.status === "paid" ? <Badge tone="green">Paid</Badge> : new Date(f.due_date) < new Date() ? <Badge tone="red">Overdue</Badge> : <Badge tone="amber">Due</Badge>}</td>
                          <td className="td whitespace-nowrap text-right">{f.status === "due" ? <PayButton invoiceId={f.id} label="Pay now" /> : <Link href={`/app/fees/receipt/${f.id}`} className="text-sm text-brand-700 hover:underline">Receipt</Link>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}
