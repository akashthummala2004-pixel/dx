import { requireUser, db, isStaff, visibleSectionIds } from "@/lib/auth";
import { Badge, Card, Empty, Markdown, PageHeader, fmtDate } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { ActionForm, Submit } from "@/components/form-bits";
import { deleteNotice, postNotice } from "./actions";

export default async function Notices() {
  const u = await requireUser();
  const staff = isStaff(u.role);
  const data = await db(u, async (tx) => {
    let notices;
    if (staff) {
      const ids = await visibleSectionIds(u, tx);
      notices = await tx.q<{ id: string; title: string; body: string; audience: string; created_at: string; author: string | null; created_by: string | null; scope: string | null }>(
        `select n.id, n.title, n.body, n.audience, n.created_at, a.name as author, n.created_by,
                coalesce(s.grade || ' ' || s.name, b.name) as scope
         from notices n left join users a on a.id = n.created_by left join sections s on s.id = n.section_id left join branches b on b.id = n.branch_id
         where $1 = 'management' or (n.section_id is null and (n.branch_id is null or n.branch_id = $2)) or n.section_id = any($3::uuid[])
         order by n.created_at desc limit 100`, [u.role, u.branchId, ids]);
    } else {
      const aud = u.role === "student" ? "students" : "parents";
      notices = await tx.q<{ id: string; title: string; body: string; audience: string; created_at: string; author: string | null; created_by: string | null; scope: string | null }>(
        `select n.id, n.title, n.body, n.audience, n.created_at, a.name as author, n.created_by, null as scope
         from notices n left join users a on a.id = n.created_by
         where n.audience in ('all', $1)
           and exists (select 1 from student_profiles sp join sections s on s.id = sp.section_id
                       where (sp.user_id = $2 or sp.guardian_id = $2)
                         and (n.section_id is null or n.section_id = s.id) and (n.branch_id is null or n.branch_id = s.branch_id))
         order by n.created_at desc limit 100`, [aud, u.id]);
    }
    const targets = staff ? await tx.q<{ value: string; label: string }>(
      u.role === "teacher"
        ? `select 'section:' || s.id as value, s.grade || ' ' || s.name || ' · ' || b.name as label from sections s join branches b on b.id = s.branch_id where s.id = any($1::uuid[]) order by 2`
        : `select 'branch:' || b.id as value, 'Whole ' || b.name as label from branches b where $2::uuid is null or b.id = $2
           union all select 'section:' || s.id, s.grade || ' ' || s.name || ' · ' || b.name from sections s join branches b on b.id = s.branch_id where s.id = any($1::uuid[]) order by 2`,
      u.role === "teacher" ? [await visibleSectionIds(u, tx)] : [await visibleSectionIds(u, tx), u.role === "management" ? null : u.branchId]) : [];
    return { notices, targets };
  });
  return (
    <>
      <PageHeader title="Notices" subtitle={staff ? "Circulars for staff, students and parents. Parents can also get them on WhatsApp in their language." : "Announcements from school"} />
      <div className={`grid gap-4 ${staff ? "lg:grid-cols-3" : ""}`}>
        <div className="grid content-start gap-3 lg:col-span-2">
          {data.notices.length === 0 && <Empty title="No notices yet" />}
          {data.notices.map((n) => (
            <Card key={n.id} title={n.title} actions={staff && (n.created_by === u.id || u.role === "management") ? <ActionButton action={deleteNotice.bind(null, n.id)} className="btn-ghost !py-1 text-xs" confirm="Delete this notice?">Delete</ActionButton> : undefined}>
              <div className="mb-2 flex flex-wrap gap-2 text-xs text-slate-500">
                <span>{fmtDate(n.created_at)}</span>{n.author && <span>· {n.author}</span>}
                {staff && <Badge tone="blue">{n.audience}</Badge>}{staff && <Badge>{n.scope ?? "Whole institution"}</Badge>}
              </div>
              <Markdown text={n.body} />
            </Card>
          ))}
        </div>
        {staff && (
          <Card title="Post a notice">
            <ActionForm action={postNotice} className="grid gap-2">
              <input name="title" className="input" placeholder="Title" required />
              <textarea name="body" rows={6} className="input" placeholder="Message (markdown supported)" required />
              <select name="audience" className="input"><option value="all">Everyone</option><option value="parents">Parents</option><option value="students">Students</option><option value="staff">Staff</option></select>
              <select name="target" className="input">
                {u.role === "management" && <option value="">Whole institution</option>}
                {data.targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="whatsapp" /> Also send to parents on WhatsApp (translated)</label>
              <Submit pending="Posting…">Post</Submit>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
