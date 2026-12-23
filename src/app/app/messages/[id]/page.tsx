import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db } from "@/lib/auth";
import { Card, PageHeader } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { reply } from "../actions";

export default async function Thread({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("parent", "teacher", "principal", "management", "hod");
  const { id } = await params;
  const data = await db(u, async (tx) => {
    const t = await tx.one<{ id: string; subject: string; parent_id: string; staff_id: string; student: string; section: string; parent: string; staff: string }>(
      `select t.id, t.subject, t.parent_id, t.staff_id, s.name as student, sc.grade || ' ' || sc.name as section, p.name as parent, st.name as staff
       from message_threads t join users s on s.id = t.student_id join student_profiles sp on sp.user_id = t.student_id join sections sc on sc.id = sp.section_id
       join users p on p.id = t.parent_id join users st on st.id = t.staff_id where t.id = $1`, [id]);
    if (!t || (t.parent_id !== u.id && t.staff_id !== u.id)) return null;
    await tx.q(`update message_threads set ${t.parent_id === u.id ? "parent_unread" : "staff_unread"} = 0 where id = $1`, [id]);
    const msgs = await tx.q<{ id: string; body: string; created_at: string; sender_id: string | null }>(
      "select id, body, created_at, sender_id from messages where thread_id = $1 order by created_at", [id]);
    return { t, msgs };
  });
  if (!data) notFound();
  const { t, msgs } = data;
  const name = (sid: string | null) => (sid === t.parent_id ? t.parent : sid === t.staff_id ? t.staff : "School");
  return (
    <>
      <PageHeader title={t.subject} subtitle={`About ${t.student} (${t.section}) · ${t.parent} ↔ ${t.staff}`} actions={<Link href="/app/messages" className="btn-ghost">← Messages</Link>} />
      <Card className="mx-auto max-w-3xl">
        <div className="grid gap-3">
          {msgs.map((m) => {
            const mine = m.sender_id === u.id;
            return (
              <div key={m.id} className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${mine ? "ml-auto bg-brand-700 text-white" : "bg-slate-100 text-slate-900"}`}>
                <div className={`text-xs ${mine ? "text-brand-100" : "text-slate-500"}`}>{mine ? "You" : name(m.sender_id)} · {new Date(m.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</div>
                <div className="whitespace-pre-wrap text-sm">{m.body}</div>
              </div>
            );
          })}
        </div>
        <ActionForm action={reply.bind(null, t.id)} className="mt-4 grid gap-2 border-t border-slate-100 pt-4">
          <textarea name="body" rows={3} required className="input" placeholder="Write a reply" />
          <div><Submit pending="Sending…">Reply</Submit></div>
        </ActionForm>
      </Card>
    </>
  );
}
