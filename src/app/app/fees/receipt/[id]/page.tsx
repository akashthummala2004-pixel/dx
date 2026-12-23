import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { fmtDate, inr } from "@/components/ui";
import { PrintButton } from "@/components/print-button";
import { LogoMark } from "@/components/logo";

const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", cheque: "Cheque", bank_transfer: "Bank transfer", card: "Card", razorpay: "Online (Razorpay)" };

/** Printable fee receipt for a paid invoice. */
export default async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("management", "principal", "parent");
  const { id } = await params;
  const r = await db(u, async (tx) => {
    const r = await tx.one<{ id: string; title: string; amount: number; discount: number; notes: string | null; due_date: string; paid_at: string; payment_method: string | null; payment_ref: string | null;
      student: string; admission_no: string | null; roll_no: string; section_id: string; section: string; guardian_id: string | null; guardian: string | null;
      institution: string; address: string | null; phone: string | null; online_ref: string | null }>(
      `select f.id, f.title, f.amount, f.discount, f.notes, f.due_date, f.paid_at, f.payment_method, f.payment_ref,
              u.name as student, sp.admission_no, sp.roll_no, sp.section_id, s.grade || ' ' || s.name as section, sp.guardian_id, g.name as guardian,
              i.name as institution, i.address, i.contact_phone as phone,
              (select p.payment_id from payments p where p.invoice_id = f.id and p.status = 'paid' order by p.paid_at desc limit 1) as online_ref
       from fee_invoices f join users u on u.id = f.student_id join student_profiles sp on sp.user_id = f.student_id join sections s on s.id = sp.section_id
       join institutions i on i.id = f.institution_id left join users g on g.id = sp.guardian_id
       where f.id = $1 and f.status = 'paid'`, [id]);
    if (!r) return null;
    const ok = u.role === "parent" ? r.guardian_id === u.id : (await visibleSectionIds(u, tx)).includes(r.section_id);
    return ok ? r : null;
  });
  if (!r) notFound();
  const net = Number(r.amount) - Number(r.discount);
  const no = `R-${new Date(r.paid_at).getFullYear()}-${r.id.slice(0, 8).toUpperCase()}`;
  const method = r.online_ref ? "razorpay" : r.payment_method ?? "";
  return (
    <>
      <div className="no-print mb-4 flex justify-between"><Link href={u.role === "parent" ? "/app/my-fees" : "/app/fees?view=paid"} className="btn-ghost">← Back</Link><PrintButton /></div>
      <div className="card mx-auto max-w-2xl p-8">
        <div className="flex items-center gap-4 border-b-2 border-brand-800 pb-4">
          <LogoMark size={40} />
          <div className="flex-1"><div className="font-display text-xl font-semibold text-brand-800">{r.institution}</div><div className="text-xs text-slate-600">{[r.address, r.phone].filter(Boolean).join(" · ")}</div></div>
          <div className="text-right"><div className="font-semibold">FEE RECEIPT</div><div className="text-xs text-slate-500">{no}</div></div>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 py-4 text-sm">
          <div><span className="text-slate-500">Received from:</span> {r.guardian ?? "Parent / guardian"}</div>
          <div><span className="text-slate-500">Date:</span> {fmtDate(r.paid_at)}</div>
          <div><span className="text-slate-500">Student:</span> <b>{r.student}</b></div>
          <div><span className="text-slate-500">Class:</span> {r.section} · Roll {r.roll_no}</div>
          <div><span className="text-slate-500">Admission no:</span> {r.admission_no ?? "–"}</div>
          <div><span className="text-slate-500">Mode:</span> {METHOD[method] ?? method}{(r.online_ref ?? r.payment_ref) ? ` · ${r.online_ref ?? r.payment_ref}` : ""}</div>
        </div>
        <table className="w-full border border-slate-200 text-sm">
          <thead className="bg-slate-50"><tr><th className="border border-slate-200 px-3 py-2 text-left">Particulars</th><th className="border border-slate-200 px-3 py-2 text-right">Amount</th></tr></thead>
          <tbody>
            <tr><td className="border border-slate-200 px-3 py-2">{r.title} <span className="text-xs text-slate-500">(due {fmtDate(r.due_date)})</span></td><td className="border border-slate-200 px-3 py-2 text-right tabular-nums">{inr(Number(r.amount))}</td></tr>
            {Number(r.discount) > 0 && <tr><td className="border border-slate-200 px-3 py-2">Concession{r.notes ? `: ${r.notes}` : ""}</td><td className="border border-slate-200 px-3 py-2 text-right tabular-nums">− {inr(Number(r.discount))}</td></tr>}
            <tr className="font-semibold"><td className="border border-slate-200 px-3 py-2">Total paid</td><td className="border border-slate-200 px-3 py-2 text-right tabular-nums">{inr(net)}</td></tr>
          </tbody>
        </table>
        <p className="mt-6 text-xs text-slate-500">This is a computer-generated receipt and does not need a signature.</p>
      </div>
    </>
  );
}
