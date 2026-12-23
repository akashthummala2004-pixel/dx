import Link from "next/link";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { contactsFor, parentChildren } from "@/lib/school";
import { Badge, Card, Empty, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { startThread } from "./actions";

export default async function Messages({ searchParams }: { searchParams: Promise<{ child?: string; student?: string }> }) {
  const u = await requireUser("parent", "teacher", "principal", "management", "hod");
  const sp = await searchParams;
  const parent = u.role === "parent";
  const data = await db(u, async (tx) => {
    const threads = await tx.q<{ id: string; subject: string; student: string; other: string; other_role: string; last_at: string; unread: number; preview: string }>(
      `select t.id, t.subject, s.name as student, o.name as other, o.role as other_role, t.last_at,
              ${parent ? "t.parent_unread" : "t.staff_unread"} as unread,
              (select m.body from messages m where m.thread_id = t.id order by m.created_at desc limit 1) as preview
       from message_threads t join users s on s.id = t.student_id join users o on o.id = ${parent ? "t.staff_id" : "t.parent_id"}
       where ${parent ? "t.parent_id" : "t.staff_id"} = $1 order by t.last_at desc limit 100`, [u.id]);
    if (parent) {
      const fam = await parentChildren(u, tx, sp.child);
      return { threads, fam, contacts: fam.child ? await contactsFor(tx, fam.child.id) : [], students: [] };
    }
    const ids = await visibleSectionIds(u, tx);
    const students = await tx.q<{ id: string; label: string }>(
      `select u.id, u.name || ' · ' || s.grade || ' ' || s.name || ' (' || g.name || ')' as label from student_profiles sp join users u on u.id = sp.user_id
       join sections s on s.id = sp.section_id join users g on g.id = sp.guardian_id where sp.section_id = any($1::uuid[]) and u.active order by s.grade, s.name, sp.roll_no`, [ids]);
    return { threads, fam: null, contacts: [], students };
  });
  return (
    <>
      <PageHeader title="Messages" subtitle={parent ? "Write to your child's teachers or the principal. Replies arrive here and in your notifications." : "Conversations with parents."} />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Conversations" className="xl:col-span-2">
          {data.threads.length === 0 ? <Empty title="No conversations yet." /> : (
            <ul className="divide-y divide-slate-100">
              {data.threads.map((t) => (
                <li key={t.id}>
                  <Link href={`/app/messages/${t.id}`} className="flex items-start gap-3 rounded-lg px-2 py-2.5 hover:bg-slate-50">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2"><span className={t.unread ? "font-semibold" : "font-medium"}>{t.subject}</span>{t.unread > 0 && <Badge tone="amber">{t.unread} new</Badge>}</div>
                      <div className="text-xs text-slate-500">{parent ? `${t.other} · ${t.other_role === "teacher" ? "teacher" : t.other_role}` : `${t.other} (parent)`} · about {t.student}</div>
                      <div className="truncate text-sm text-slate-600">{t.preview}</div>
                    </div>
                    <span className="shrink-0 text-xs text-slate-500">{fmtDate(t.last_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="New message" className="content-start self-start">
          {parent ? (!data.fam?.child ? <p className="text-sm text-slate-600">No child linked yet.</p> : (
            <>
              {data.fam.kids.length > 1 && (
                <form className="mb-2 flex gap-2"><select name="child" defaultValue={data.fam.child.id} className="input">{data.fam.kids.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select><button className="btn-secondary">Switch</button></form>
              )}
              <ActionForm action={startThread} className="grid gap-2">
                <input type="hidden" name="student_id" value={data.fam.child.id} />
                <select name="staff_id" required className="input">{data.contacts.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.detail}</option>)}</select>
                <input name="subject" required className="input" placeholder="Subject, e.g. Request a meeting" />
                <textarea name="body" required rows={4} className="input" placeholder="Your message" />
                <Submit>Send</Submit>
              </ActionForm>
            </>
          )) : data.students.length === 0 ? <p className="text-sm text-slate-600">No students with linked parents in your classes.</p> : (
            <ActionForm action={startThread} className="grid gap-2">
              <select name="student_id" required defaultValue={sp.student} className="input">{data.students.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
              <input name="subject" required className="input" placeholder="Subject" />
              <textarea name="body" required rows={4} className="input" placeholder="Message to the parent" />
              <Submit>Send</Submit>
            </ActionForm>
          )}
        </Card>
      </div>
    </>
  );
}
