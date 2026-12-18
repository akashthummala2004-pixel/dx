import { system } from "@/lib/db";
import { gateway, settle, validWebhookSignature } from "@/lib/payments";

/** Razorpay webhook (payment.captured / order.paid). One URL per institution, signed with its webhook secret. */
export async function POST(req: Request, { params }: { params: Promise<{ institution: string }> }) {
  const { institution } = await params;
  if (!/^[0-9a-f-]{36}$/.test(institution)) return new Response("not found", { status: 404 });
  const raw = await req.text();
  const sig = req.headers.get("x-razorpay-signature") ?? "";
  const gw = await system((tx) => gateway(tx, institution));
  if (!gw?.webhookSecret || !validWebhookSignature(raw, sig, gw.webhookSecret)) return new Response("invalid signature", { status: 401 });
  const evt = JSON.parse(raw) as { event: string; payload?: { payment?: { entity?: { id: string; order_id: string; status: string } } } };
  const pay = evt.payload?.payment?.entity;
  if ((evt.event === "payment.captured" || evt.event === "order.paid") && pay?.order_id) await settle(pay.order_id, pay.id, institution);
  return Response.json({ ok: true });
}
