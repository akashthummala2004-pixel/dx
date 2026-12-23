import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { SCAN_TYPES } from "@/lib/assignments";
import { visionProvider } from "@/lib/ai";
import type { Tx } from "@/lib/db";
import { Badge, Card, Markdown, Notice, PageHeader, Stat, fmtDate } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { ActionForm, Submit } from "@/components/form-bits";
import { AiBadge, CopyBadge } from "../badges";
import { returnAllAuto, setAssignmentStatus, submitForStudent, submitOwnWork } from "../actions";

type A = { id: string; title: string; instructions: string; model_answer: string | null; max_marks: number; due_at: string | null; status: string; section_id: string; subject: string; section: string; overdue: boolean };

async function load(id: string, uid: string, role: string, tx: Tx) {
  return tx.one<A>(
    `select a.id, a.title, a.instructions, a.model_answer, a.max_marks, a.due_at, a.status, a.section_id, sub.name as subject,
            s.grade || ' ' || s.name as section, coalesce(a.due_at < now(), false) as overdue
     from assignments a join subjects sub on sub.id = a.subject_id join sections s on s.id = a.section_id
     where a.id = $1 and ($3 <> 'student' or exists (select 1 from student_profiles sp where sp.user_id = $2 and sp.section_id = a.section_id))`,
    [id, uid, role]);
}

export default async function Assignment({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("teacher", "hod", "principal", "student");
  const { id } = await params;
  return u.role === "student" ? <StudentView id={id} /> : <StaffView id={id} />;
}

async function StaffView({ id }: { id: string }) {
  const u = await requireUser("teacher", "hod", "principal");
  const data = await db(u, async (tx) => {
    const a = await load(id, u.id, u.role, tx);
    if (!a || !(await visibleSectionIds(u, tx)).includes(a.section_id)) return null;
    const roster = await tx.q<{ student_id: string; name: string; roll_no: string; sid: string | null; source: string | null; submitted_at: string | null; late: boolean; auto_marks: number | null; marks: number | null; status: string | null; ai_level: string | null; ai_score: number | null; similarity: number | null; similar_name: string | null }>(
      `select u.id as student_id, u.name, sp.roll_no, x.id as sid, x.source, x.submitted_at, x.late, x.auto_marks, x.marks, x.status,
              x.ai_level, x.ai_score, x.similarity, ou.name as similar_name
       from student_profiles sp join users u on u.id = sp.user_id
       left join submissions x on x.student_id = u.id and x.assignment_id = $1
       left join submissions o on o.id = x.similar_to left join users ou on ou.id = o.student_id
       where sp.section_id = $2 and u.active order by sp.roll_no`, [id, a.section_id]);
    return { a, roster };
  });
  if (!data) notFound();
  const { a, roster } = data;
  const handed = roster.filter((r) => r.sid);
  const toReview = handed.filter((r) => r.status === "submitted");
  const flagged = handed.filter((r) => r.ai_level === "high" || Number(r.similarity) >= 0.5);
  const avg = handed.length ? Math.round((100 * handed.reduce((s, r) => s + Number(r.marks ?? r.auto_marks ?? 0), 0)) / handed.length / Number(a.max_marks)) : null;
  const canAuto = toReview.length > 0;
  return (
    <>
      <PageHeader title={a.title} subtitle={`${a.subject} · ${a.section} · ${Number(a.max_marks)} marks${a.due_at ? ` · due ${fmtDate(a.due_at)}` : ""}`}
        actions={<>
          <Link href="/app/assignments" className="btn-ghost">← All assignments</Link>
          {canAuto && <ActionButton action={returnAllAuto.bind(null, a.id)} className="btn-primary" pending="Returning…" confirm="Return every unflagged submission with its automatic mark? Flagged ones stay for your review.">Return unflagged with auto marks</ActionButton>}
          {a.status === "published"
            ? <ActionButton action={setAssignmentStatus.bind(null, a.id, "closed")}>Close submissions</ActionButton>
            : <ActionButton action={setAssignmentStatus.bind(null, a.id, "published")}>Re-open</ActionButton>}
        </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Handed in" value={`${handed.length}/${roster.length}`} hint={`${handed.filter((r) => r.source === "scan").length} scanned · ${handed.filter((r) => r.late).length} late`} />
        <Stat label="Waiting for review" value={toReview.length} tone={toReview.length ? "warn" : "good"} />
        <Stat label="Flagged" value={flagged.length} hint="likely AI-written or copied" tone={flagged.length ? "bad" : "good"} />
        <Stat label="Class average" value={avg == null ? "–" : `${avg}%`} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Class" className="xl:col-span-2">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr><th className="th">Roll</th><th className="th">Student</th><th className="th">Handed in</th><th className="th">Marks</th><th className="th">AI-written?</th><th className="th">Copying</th><th className="th"></th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {roster.map((r) => (
                  <tr key={r.student_id} className={r.ai_level === "high" || Number(r.similarity) >= 0.5 ? "bg-red-50/40" : ""}>
                    <td className="td w-12 tabular-nums">{r.roll_no}</td>
                    <td className="td">{r.name}</td>
                    <td className="td text-sm">{r.sid ? <>{fmtDate(r.submitted_at)} {r.source === "scan" && <Badge tone="purple">scan</Badge>} {r.late && <Badge tone="amber">late</Badge>}</> : <span className="text-slate-400">not yet</span>}</td>
                    <td className="td tabular-nums">{r.sid ? (r.status === "returned" ? <b>{Number(r.marks)}</b> : <span className="text-slate-500" title="Automatic mark, not yet confirmed">{r.auto_marks == null ? "–" : `${Number(r.auto_marks)}?`}</span>) : ""}</td>
                    <td className="td">{r.sid && <AiBadge level={r.ai_level} score={r.ai_score} />}</td>
                    <td className="td">{r.sid && <CopyBadge similarity={r.similarity} name={r.similar_name} />}</td>
                    <td className="td text-right">{r.sid && <Link href={`/app/assignments/${a.id}/s/${r.sid}`} className={r.status === "submitted" ? "btn-secondary !py-1" : "text-sm text-brand-700 hover:underline"}>{r.status === "submitted" ? "Review" : "View"}</Link>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <div className="grid content-start gap-4">
          <Card title="Scan a paper copy">
            <ActionForm action={submitForStudent.bind(null, a.id)} className="grid gap-2">
              <select name="student_id" className="input" required>
                <option value="">Choose student…</option>
                {roster.map((r) => <option key={r.student_id} value={r.student_id}>{r.roll_no} · {r.name}{r.sid ? " (replace)" : ""}</option>)}
              </select>
              <input type="file" name="file" accept={SCAN_TYPES} className="input" />
              <details className="text-sm"><summary className="cursor-pointer text-slate-600">…or type it in</summary><textarea name="text" rows={4} className="input mt-2" /></details>
              <Submit pending="Reading handwriting & marking…">Read & mark</Submit>
              <p className="text-xs text-slate-500">{visionProvider() ? "Photos and scanned PDFs are read with AI vision, then marked against your key." : "Reading handwriting needs an AI provider with vision (GEMINI_API_KEY). Typed answers and text PDFs work now."}</p>
            </ActionForm>
          </Card>
          <Card title="Instructions">
            <Markdown text={a.instructions} />
            {a.model_answer && <><div className="label mt-3">Marking key</div><Markdown text={a.model_answer} /></>}
          </Card>
          <Notice tone="amber">AI-writing and copying flags are signals to start a conversation, not proof. Detectors make mistakes, especially on short answers and on careful writers. Read the work and talk to the student before acting.</Notice>
        </div>
      </div>
    </>
  );
}

async function StudentView({ id }: { id: string }) {
  const u = await requireUser("student");
  const data = await db(u, async (tx) => {
    const a = await load(id, u.id, u.role, tx);
    if (!a || a.status === "draft") return null;
    const sub = await tx.one<{ content: string; source: string; submitted_at: string; late: boolean; status: string; marks: number | null; feedback: string | null }>(
      "select content, source, submitted_at, late, status, marks, feedback from submissions where assignment_id = $1 and student_id = $2", [id, u.id]);
    return { a, sub };
  });
  if (!data) notFound();
  const { a, sub } = data;
  const open = a.status === "published" && sub?.status !== "returned";
  return (
    <>
      <PageHeader title={a.title} subtitle={`${a.subject} · ${Number(a.max_marks)} marks${a.due_at ? ` · due ${fmtDate(a.due_at)}` : ""}`} actions={<Link href="/app/assignments" className="btn-ghost">← Assignments</Link>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="What to do"><Markdown text={a.instructions} /></Card>
        <div className="grid content-start gap-4">
          {sub?.status === "returned" && (
            <Card title={<span className="flex items-center gap-2">Marked <Badge tone="green">{Number(sub.marks)}/{Number(a.max_marks)}</Badge></span>}>
              {sub.feedback ? <Markdown text={sub.feedback} /> : <p className="text-sm text-slate-600">No written feedback.</p>}
            </Card>
          )}
          {sub && (
            <Card title={`Your answer · handed in ${fmtDate(sub.submitted_at)}${sub.late ? " (late)" : ""}`}>
              {sub.source === "scan" && <p className="mb-2 text-xs text-slate-500">Read from your uploaded answer sheet.</p>}
              <div className="whitespace-pre-wrap text-sm">{sub.content}</div>
            </Card>
          )}
          {open ? (
            <Card title={sub ? "Change your answer" : "Hand in"}>
              {a.overdue && <p className="mb-2 text-sm text-amber-700">The due date has passed: this will be marked late.</p>}
              <ActionForm action={submitOwnWork.bind(null, a.id)} className="grid gap-3">
                <div><label className="label">Type your answer</label><textarea name="text" rows={8} className="input" defaultValue={sub?.source === "typed" ? sub.content : ""} /></div>
                <div><label className="label">…or upload a photo / PDF of your notebook</label><input type="file" name="file" accept={SCAN_TYPES} className="input" />
                  <p className="mt-1 text-xs text-slate-500">Good light, whole page in the frame, one page per photo (use a PDF for several pages).</p></div>
                <Submit pending="Handing in…">{sub ? "Hand in again" : "Hand in"}</Submit>
              </ActionForm>
            </Card>
          ) : !sub && <Card><p className="text-sm text-slate-600">This assignment is closed.</p></Card>}
        </div>
      </div>
    </>
  );
}
