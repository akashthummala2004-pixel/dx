import "server-only";
import { system, type Tx } from "./db";
import { translate } from "./ai";

/**
 * Notification outbox. Messages are written to `notifications` inside the caller's
 * transaction, then dispatched:
 *   WhatsApp → WasenderAPI (WASENDER_API_KEY)
 *   Email    → Resend      (RESEND_API_KEY, RESEND_FROM)
 * Without keys, messages are marked "simulated" so the flow can still be demoed.
 */

export interface Outgoing {
  institutionId: string;
  recipientId: string;
  channel: "whatsapp" | "email" | "app";
  subject?: string;
  body: string;
  language?: string;
}

/** Bilingual body: regional language first, English below. Call OUTSIDE db transactions. */
export async function localize(body: string, lang: string) {
  return lang === "en" ? body : `${await translate(body, lang)}\n\n(English) ${body}`;
}

/** Queue an already-localized message inside the caller's transaction. */
export async function queue(tx: Tx, m: Outgoing) {
  const r = await tx.one<{ id: string }>(
    `insert into notifications (institution_id, recipient_id, channel, language, subject, body)
     values ($1,$2,$3,$4,$5,$6) returning id`,
    [m.institutionId, m.recipientId, m.channel, m.language ?? "en", m.subject ?? null, m.body],
  );
  return r!.id;
}

/** Send everything queued for an institution. Safe to call repeatedly. */
export async function dispatch(institutionId: string) {
  const pending = await system((tx) =>
    tx.q<{ id: string; channel: string; subject: string | null; body: string; email: string; phone: string | null }>(
      `select n.id, n.channel, n.subject, n.body, u.email, u.phone
       from notifications n join users u on u.id = n.recipient_id
       where n.institution_id = $1 and n.status = 'queued' order by n.created_at limit 200`,
      [institutionId],
    ),
  );
  let sent = 0;
  for (const n of pending) {
    let status: "sent" | "simulated" | "failed" = "simulated";
    let error: string | null = null;
    try {
      if (n.channel === "whatsapp" && process.env.WASENDER_API_KEY && n.phone) {
        const r = await fetch("https://www.wasenderapi.com/api/send-message", {
          method: "POST",
          headers: { authorization: `Bearer ${process.env.WASENDER_API_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({ to: n.phone, text: n.subject ? `*${n.subject}*\n${n.body}` : n.body }),
        });
        if (!r.ok) throw new Error(`WasenderAPI ${r.status}`);
        status = "sent";
      } else if (n.channel === "email" && process.env.RESEND_API_KEY) {
        const r = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({
            from: process.env.RESEND_FROM ?? "Mind Masters <noreply@mindmastersai.services>",
            to: [n.email],
            subject: n.subject ?? "School update",
            text: n.body,
          }),
        });
        if (!r.ok) throw new Error(`Resend ${r.status}`);
        status = "sent";
      } else if (n.channel === "app") {
        status = "sent";
      }
    } catch (e) {
      status = "failed";
      error = (e as Error).message;
    }
    await system((tx) => tx.q("update notifications set status = $2, error = $3 where id = $1", [n.id, status, error]));
    sent++;
  }
  return sent;
}
