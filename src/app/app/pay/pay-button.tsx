"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmPayment, startPayment } from "./actions";

type RazorpayCtor = new (o: Record<string, unknown>) => { open(): void; on(e: string, cb: (r: unknown) => void): void };

function loadCheckout(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("Checkout failed to load")));
    s.onerror = () => reject(new Error("Couldn't reach Razorpay. Check your connection."));
    document.body.appendChild(s);
  });
}

export function PayButton({ invoiceId, label }: { invoiceId: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ t: string; err?: boolean } | null>(null);
  return (
    <span className="inline-flex flex-col items-end">
      <button className="btn-primary !py-1 text-xs" disabled={pending} onClick={() => start(async () => {
        setMsg(null);
        const o = await startPayment(invoiceId);
        if ("error" in o) { setMsg({ t: o.error!, err: true }); return; }
        try {
          const Razorpay = await loadCheckout();
          const rz = new Razorpay({
            key: o.keyId, order_id: o.orderId, amount: o.amount, currency: "INR", name: o.name, description: o.description, prefill: o.prefill,
            theme: { color: "#2952e3" },
            handler: async (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
              const v = await confirmPayment(r.razorpay_order_id, r.razorpay_payment_id, r.razorpay_signature);
              setMsg("error" in v ? { t: v.error!, err: true } : { t: v.message! });
              router.refresh();
            },
          });
          rz.on("payment.failed", () => setMsg({ t: "Payment failed or was cancelled. No money was taken.", err: true }));
          rz.open();
        } catch (e) { setMsg({ t: (e as Error).message, err: true }); }
      })}>{pending ? "Opening…" : label}</button>
      {msg && <span className={`mt-1 text-xs ${msg.err ? "text-red-600" : "text-emerald-700"}`}>{msg.t}</span>}
    </span>
  );
}
