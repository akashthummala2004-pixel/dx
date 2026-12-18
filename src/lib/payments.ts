import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { system, type Tx } from "./db";
import { decrypt } from "./secrets";

/**
 * Razorpay integration. Each institution connects its own Razorpay account, so fees
 * settle directly to the school. Flow: create order → Checkout in browser →
 * verify signature server-side → mark invoice paid. The webhook is a backstop for
 * payments whose browser callback never arrives.
 */

export async function gateway(tx: Tx, institutionId: string) {
  const r = await tx.one<{ razorpay_key_id: string | null; razorpay_key_secret_enc: string | null; razorpay_webhook_secret_enc: string | null }>(
    "select razorpay_key_id, razorpay_key_secret_enc, razorpay_webhook_secret_enc from institutions where id = $1", [institutionId]);
  const secret = decrypt(r?.razorpay_key_secret_enc);
  if (!r?.razorpay_key_id || !secret) return null;
  return { keyId: r.razorpay_key_id, secret, webhookSecret: decrypt(r.razorpay_webhook_secret_enc) };
}

export async function createRazorpayOrder(keyId: string, secret: string, amountRupees: number, receipt: string, notes: Record<string, string>) {
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { authorization: "Basic " + Buffer.from(`${keyId}:${secret}`).toString("base64"), "content-type": "application/json" },
    body: JSON.stringify({ amount: Math.round(amountRupees * 100), currency: "INR", receipt: receipt.slice(0, 40), notes }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; error?: { description?: string } };
  if (!res.ok || !body.id) throw new Error(`Razorpay: ${body.error?.description ?? res.status}`);
  return body.id;
}

const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export const validCheckoutSignature = (orderId: string, paymentId: string, signature: string, secret: string) =>
  safeEq(createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex"), signature);

export const validWebhookSignature = (raw: string, signature: string, secret: string) =>
  safeEq(createHmac("sha256", secret).update(raw).digest("hex"), signature);

/** Idempotently records a captured payment and settles its invoice. Returns true if it changed anything. */
export async function settle(orderId: string, paymentId: string, institutionId: string) {
  return system(async (tx) => {
    const p = await tx.one<{ id: string; invoice_id: string; status: string }>(
      "select id, invoice_id, status from payments where order_id = $1 and institution_id = $2 for update", [orderId, institutionId]);
    if (!p || p.status === "paid") return false;
    await tx.q("update payments set status = 'paid', payment_id = $2, paid_at = now() where id = $1", [p.id, paymentId]);
    await tx.q("update fee_invoices set status = 'paid', paid_at = now(), payment_method = 'online', payment_ref = $2 where id = $1", [p.invoice_id, paymentId]);
    await tx.q("insert into audit_log (institution_id, action, detail) values ($1, 'fee.paid_online', $2)", [institutionId, JSON.stringify({ orderId, paymentId })]);
    return true;
  });
}
