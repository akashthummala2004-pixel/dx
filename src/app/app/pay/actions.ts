"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db } from "@/lib/auth";
import { createRazorpayOrder, gateway, settle, validCheckoutSignature } from "@/lib/payments";

export async function startPayment(invoiceId: string) {
  const u = await requireUser("parent", "student");
  const ctx = await db(u, async (tx) => {
    // RLS limits this to the parent's own children / the student's own invoices
    const inv = await tx.one<{ id: string; student_id: string; student: string; title: string; amount: number; discount: number; status: string }>(
      `select f.id, f.student_id, s.name as student, f.title, f.amount, f.discount, f.status
       from fee_invoices f join users s on s.id = f.student_id where f.id = $1`, [invoiceId]);
    const gw = await gateway(tx, u.institutionId);
    const inst = await tx.one<{ name: string }>("select name from institutions where id = $1", [u.institutionId]);
    const me = await tx.one<{ email: string | null; phone: string | null }>("select email, phone from users where id = $1", [u.id]);
    return { inv, gw, inst, me };
  });
  if (!ctx.inv) return { error: "Invoice not found." };
  if (ctx.inv.status === "paid") return { error: "This invoice is already paid." };
  if (!ctx.gw) return { error: "Online payment isn't enabled by your school yet. Please pay at the office." };
  const amount = Number(ctx.inv.amount) - Number(ctx.inv.discount);
  let orderId: string;
  try {
    orderId = await createRazorpayOrder(ctx.gw.keyId, ctx.gw.secret, amount, `inv_${ctx.inv.id.slice(0, 8)}_${Date.now()}`, { invoice_id: ctx.inv.id, student: ctx.inv.student });
  } catch (e) {
    return { error: (e as Error).message };
  }
  await db(u, (tx) =>
    tx.q("insert into payments (institution_id, invoice_id, student_id, order_id, amount, created_by) values ($1,$2,$3,$4,$5,$6)",
      [u.institutionId, ctx.inv!.id, ctx.inv!.student_id, orderId, amount, u.id]),
  );
  return {
    ok: true as const, keyId: ctx.gw.keyId, orderId, amount: Math.round(amount * 100),
    name: ctx.inst?.name ?? "School fees", description: `${ctx.inv.title}: ${ctx.inv.student}`,
    prefill: { name: u.name, email: ctx.me?.email ?? undefined, contact: ctx.me?.phone ?? undefined },
  };
}

export async function confirmPayment(orderId: string, paymentId: string, signature: string) {
  const u = await requireUser("parent", "student");
  const gw = await db(u, (tx) => gateway(tx, u.institutionId));
  if (!gw || !validCheckoutSignature(orderId, paymentId, signature, gw.secret)) return { error: "Payment could not be verified. If money was debited it will be confirmed automatically within a few minutes." };
  await settle(orderId, paymentId, u.institutionId);
  revalidatePath("/app");
  revalidatePath("/app/my-fees");
  return { message: "Payment received. Thank you!" };
}
