import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db } from "@/lib/auth";
import { adminBranch } from "@/lib/people";
import { LANGUAGES } from "@/lib/ai";
import { todayIST } from "@/lib/school";
import { ENQUIRY_SOURCE, ENQUIRY_STATUS, type EnquiryStatus } from "@/lib/admissions";
import { Badge, Card, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { AdminButton } from "@/components/admin-form";
import { AdmitPanel } from "./admit-panel";
import { addEnquiryNote, admitEnquiry, deleteEnquiry, updateEnquiry } from "../actions";

export default async function Enquiry({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("management", "principal");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const scope = adminBranch(u);
  const data = await db(u, async (tx) => {
    const e = await tx.one<{
      id: string; student_name: string; grade: string | null; parent_name: string | null; phone: string | null; email: string | null;
      source: keyof typeof ENQUIRY_SOURCE; status: EnquiryStatus; next_follow_up: string | null; notes: string | null; lost_reason: string | null;
      branch_id: string | null; branch: string | null; created_at: string; creator: string | null; student_id: string | null; admission_no: string | null;
    }>(
      `select e.id, e.student_name, e.grade, e.parent_name, e.phone, e.email, e.source, e.status, to_char(e.next_follow_up, 'YYYY-MM-DD') as next_follow_up,
              e.notes, e.lost_reason, e.branch_id, b.name as branch, e.created_at, c.name as creator, e.student_id, sp.admission_no
       from enquiries e left join branches b on b.id = e.branch_id left join users c on c.id = e.created_by left join student_profiles sp on sp.user_id = e.student_id
       where e.id = $1 and ($2::uuid is null or e.branch_id = $2 or e.branch_id is null)`, [id, scope]);
    if (!e) return null;
    const activity = await tx.q<{ id: string; body: string; author: string | null; created_at: string }>(
      "select a.id, a.body, w.name as author, a.created_at from enquiry_activity a left join users w on w.id = a.author_id where a.enquiry_id = $1 order by a.created_at desc", [id]);
    const sections = await tx.q<{ id: string; label: string; grade: string }>(
      `select s.id, s.grade || ' ' || s.name || ' · ' || b.name as label, s.grade from sections s join branches b on b.id = s.branch_id
       where ($1::uuid is null or s.branch_id = $1) order by (s.grade = $2) desc, b.name, s.grade, s.name`, [e.branch_id ?? scope, e.grade ?? ""]);
    return { e, activity, sections };
  });
  if (!data) notFound();
  const { e } = data;
  const today = todayIST();
  const open = e.status !== "admitted" && e.status !== "lost";

  return (
    <>
      <PageHeader
        title={e.student_name}
        subtitle={<span className="flex flex-wrap items-center gap-2">{e.grade ? `Class ${e.grade}` : "Class not given"}<Badge tone={ENQUIRY_STATUS[e.status].tone}>{ENQUIRY_STATUS[e.status].label}</Badge></span>}
        actions={<Link href="/app/admissions" className="btn-secondary">All enquiries</Link>}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid min-w-0 content-start gap-4 lg:col-span-2">
          <Card title="Add a follow-up note">
            <ActionForm action={addEnquiryNote.bind(null, e.id)} className="grid gap-2">
              <textarea name="body" rows={2} required className="input" placeholder="e.g. Called the father. Visiting the campus on Saturday with the elder son." />
              <div className="flex flex-wrap items-end gap-2">
                <div><label className="label">Next follow-up</label><input type="date" name="next_follow_up" min={today} className="input" /></div>
                <Submit>Save note</Submit>
              </div>
            </ActionForm>
          </Card>
          <Card title="History">
            <ol className="grid gap-3">
              {data.activity.map((a) => (
                <li key={a.id} className="border-l-2 border-brand-200 pl-3">
                  <div className="whitespace-pre-wrap text-sm text-slate-800">{a.body}</div>
                  <div className="text-xs text-slate-500">{a.author ?? "Office"} · {new Date(a.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</div>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="grid min-w-0 content-start gap-4">
          <Card title="Contact">
            <dl className="grid gap-1.5 text-sm">
              <div><dt className="inline text-slate-500">Parent: </dt><dd className="inline">{e.parent_name ?? "–"}</dd></div>
              {e.phone && <div><dt className="inline text-slate-500">Mobile: </dt><dd className="inline"><a href={`tel:${e.phone}`} className="text-brand-700 hover:underline">{e.phone}</a> · <a href={`https://wa.me/${e.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="text-emerald-700 hover:underline">WhatsApp</a></dd></div>}
              {e.email && <div><dt className="inline text-slate-500">Email: </dt><dd className="inline break-all">{e.email}</dd></div>}
              <div><dt className="inline text-slate-500">Source: </dt><dd className="inline">{ENQUIRY_SOURCE[e.source]}</dd></div>
              {e.branch && <div><dt className="inline text-slate-500">Branch: </dt><dd className="inline">{e.branch}</dd></div>}
              <div><dt className="inline text-slate-500">Received: </dt><dd className="inline">{fmtDate(e.created_at)}{e.creator ? ` by ${e.creator}` : ""}</dd></div>
              {e.notes && <div className="mt-1 rounded-md bg-slate-50 p-2 text-slate-700">{e.notes}</div>}
              {e.lost_reason && <div className="mt-1 rounded-md bg-red-50 p-2 text-red-800">Lost: {e.lost_reason}</div>}
            </dl>
          </Card>

          {e.status !== "admitted" && (
            <Card title="Stage & follow-up">
              <ActionForm action={updateEnquiry.bind(null, e.id)} className="grid gap-2">
                <select name="status" defaultValue={e.status} className="input">
                  {(Object.keys(ENQUIRY_STATUS) as EnquiryStatus[]).filter((s) => s !== "admitted").map((s) => <option key={s} value={s}>{ENQUIRY_STATUS[s].label}</option>)}
                </select>
                <input name="grade" defaultValue={e.grade ?? ""} placeholder="Class applying for" className="input" />
                <div><label className="label">Next follow-up</label><input type="date" name="next_follow_up" defaultValue={e.next_follow_up ?? ""} className="input" /></div>
                <input name="lost_reason" defaultValue={e.lost_reason ?? ""} placeholder="If lost: reason (joined other school, fees…)" className="input" />
                <Submit className="btn-secondary">Update</Submit>
              </ActionForm>
            </Card>
          )}
          {/* kept in one place in the tree so the login details survive the refresh after admitting */}
          {(e.status === "admitted" || open) && (
            <AdmitPanel title={e.status === "admitted" ? "Admitted" : "Admit student"} action={admitEnquiry.bind(null, e.id)} admitted={e.status === "admitted" ? (
              <div>
                <p className="text-sm text-slate-700">Enrolled{e.admission_no ? ` with admission no. ${e.admission_no}` : ""}.</p>
                {e.student_id && <Link href={`/app/students/${e.student_id}`} className="btn-secondary mt-3">Open student profile</Link>}
              </div>
            ) : data.sections.length === 0 ? <p className="text-sm text-slate-600">Create classes and sections first (Administration → Structure).</p> : null}>
              <input name="name" defaultValue={e.student_name} required className="input" placeholder="Full name as in records" />
              <select name="section_id" required className="input">{data.sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
              <div className="grid grid-cols-2 gap-2">
                <input name="admission_no" required placeholder="Admission no." className="input" />
                <input name="roll_no" placeholder="Roll no." className="input" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select name="gender" className="input"><option value="">Gender</option><option value="M">Boy</option><option value="F">Girl</option><option value="O">Other</option></select>
                <input type="date" name="date_of_birth" className="input" />
              </div>
              <select name="guardian_language" defaultValue="en" className="input">{Object.entries(LANGUAGES).map(([k, v]) => <option key={k} value={k}>Parent messages in {v}</option>)}</select>
              <p className="text-xs text-slate-500">Creates the student&apos;s login and a parent login for {e.phone ?? e.email} (or links the existing parent account for siblings).</p>
            </AdmitPanel>
          )}
          {e.status !== "admitted" && <div><AdminButton action={deleteEnquiry.bind(null, e.id)} className="btn-ghost !py-1 text-xs text-red-700" confirm="Delete this enquiry and its history?">Delete enquiry</AdminButton></div>}
        </div>
      </div>
    </>
  );
}
