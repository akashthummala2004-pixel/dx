"use server";

import { revalidatePath } from "next/cache";
import { requireUser, db, audit } from "@/lib/auth";
import { dispatch, localize, queue } from "@/lib/notify";
import { inr } from "@/components/ui";

type State = { error?: string; message?: string } | null;

/** Record an office payment (cash / UPI / cheque / bank transfer) with its reference. */
export async function recordPayment(invoiceId: string, _: State, f: FormData): Promise<State> {
  const u = await requireUser("management", "principal");
  const method = String(f.get("method") ?? "cash");
  if (!["cash", "upi", "cheque", "bank_transfer", "card"].includes(method)) return { error: "Choose a payment method." };
  const ref = String(f.get("ref") ?? "").trim() || null;
  if (method !== "cash" && !ref) return { error: "Enter the transaction / cheque reference." };
  await db(u, async (tx) => {
    await tx.q("update fee_invoices set status = 'paid', paid_at = now(), payment_method = $2, payment_ref = $3 where id = $1 and status = 'due'", [invoiceId, method, ref]);
    await audit(u, tx, "fee.record_payment", { invoiceId, method, ref });
  });
  revalidatePath("/app/fees");
  return { message: "Payment recorded." };
}

export async function setConcession(invoiceId: string, _: State, f: FormData): Promise<State> {
  const u = await requireUser("management", "principal");
  const amount = Number(f.get("discount") ?? 0);
  const note = String(f.get("notes") ?? "").trim() || null;
  return db(u, async (tx) => {
    const inv = await tx.one<{ amount: number }>("select amount from fee_invoices where id = $1 and status = 'due'", [invoiceId]);
    if (!inv) return { error: "Only unpaid invoices can be changed." };
    if (!(amount >= 0 && amount <= Number(inv.amount))) return { error: "Concession must be between 0 and the invoice amount." };
    await tx.q("update fee_invoices set discount = $2, notes = $3 where id = $1", [invoiceId, amount, note]);
    await audit(u, tx, "fee.concession", { invoiceId, amount, note });
    revalidatePath("/app/fees");
    return { message: "Concession saved." };
  });
}

/** Raise one invoice per active student in the chosen sections. */
export async function raiseInvoices(_: State, f: FormData): Promise<State> {
  const u = await requireUser("management", "principal");
  const title = String(f.get("title") ?? "").trim();
  const amount = Number(f.get("amount"));
  const due = String(f.get("due_date") ?? "");
  const sections = f.getAll("sections").map(String);
  if (!title || !(amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: "Title, a positive amount and a due date are required." };
  if (!sections.length) return { error: "Choose at least one section." };
  return db(u, async (tx) => {
    const r = await tx.q<{ id: string }>(
      `insert into fee_invoices (institution_id, student_id, title, amount, due_date)
       select $1, sp.user_id, $2, $3, $4::date from student_profiles sp join users su on su.id = sp.user_id join sections s on s.id = sp.section_id
       where sp.section_id = any($5::uuid[]) and su.active and ($6::uuid is null or s.branch_id = $6)
         and not exists (select 1 from fee_invoices x where x.student_id = sp.user_id and x.title = $2 and x.due_date = $4::date)
       returning id`,
      [u.institutionId, title, amount, due, sections, u.role === "principal" ? u.branchId : null],
    );
    await audit(u, tx, "fee.raise", { title, amount, count: r.length });
    revalidatePath("/app/fees");
    return { message: `${r.length} invoices raised. Students already billed for “${title}” on that date were skipped.` };
  });
}

export async function sendFeeReminders(invoiceIds: string[]) {
  const u = await requireUser("management", "principal");
  const rows = await db(u, (tx) =>
    tx.q<{ guardian_id: string; lang: string; student: string; title: string; amount: number; due_date: string }>(
      `select sp.guardian_id, coalesce(g.preferred_language, 'en') as lang, s.name as student, f.title, f.amount - f.discount as amount, to_char(f.due_date, 'DD Mon YYYY') as due_date
       from fee_invoices f join student_profiles sp on sp.user_id = f.student_id join users s on s.id = f.student_id join users g on g.id = sp.guardian_id
       where f.id = any($1::uuid[]) and f.status = 'due'`, [invoiceIds]),
  );
  // translate once per language+template shape, then fill names (keeps AI calls low for large batches)
  const cache = new Map<string, string>();
  const TEMPLATE = "Dear parent, a gentle reminder that {TITLE} of {AMOUNT} for {NAME} was due on {DATE}. Please pay via the school app (UPI / card) or at the office. Ignore if already paid. Thank you.";
  for (const lang of new Set(rows.map((r) => r.lang))) cache.set(lang, await localize(TEMPLATE, lang));
  await db(u, async (tx) => {
    for (const r of rows) {
      const body = cache.get(r.lang)!.replaceAll("{TITLE}", r.title).replaceAll("{AMOUNT}", inr(Number(r.amount))).replaceAll("{NAME}", r.student.split(" ")[0]).replaceAll("{DATE}", r.due_date);
      await queue(tx, { institutionId: u.institutionId, recipientId: r.guardian_id, channel: "whatsapp", language: r.lang, subject: "Fee reminder", body });
    }
    await audit(u, tx, "fee.reminders", { count: rows.length });
  });
  const n = await dispatch(u.institutionId);
  revalidatePath("/app/notifications");
  return { message: `${rows.length} reminders queued, ${n} dispatched.` };
}
