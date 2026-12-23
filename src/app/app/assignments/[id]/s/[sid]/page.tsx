import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, db, visibleSectionIds } from "@/lib/auth";
import { Badge, Card, Markdown, PageHeader, fmtDate } from "@/components/ui";
import { ActionForm, Submit } from "@/components/form-bits";
import { AiBadge, CopyBadge } from "../../../badges";
import { returnSubmission } from "../../../actions";

export default async function Review({ params }: { params: Promise<{ id: string; sid: string }> }) {
  const u = await requireUser("teacher", "hod", "principal");
  const { id, sid } = await params;
  const s = await db(u, async (tx) => {
    const s = await tx.one<{
      id: string; content: string; source: string; filename: string | null; pages: number | null; submitted_at: string; late: boolean;
      auto_marks: number | null; auto_feedback: string | null; ai_score: number | null; ai_level: string | null; ai_signals: string[];
      similarity: number | null; similar_to: string | null; marks: number | null; feedback: string | null; status: string;
      student: string; roll_no: string; title: string; max_marks: number; section_id: string; reviewer: string | null; returned_at: string | null;
      other_content: string | null; other_name: string | null; by_teacher: boolean;
    }>(
      `select x.id, x.content, x.source, x.filename, x.pages, x.submitted_at, x.late, x.auto_marks, x.auto_feedback, x.ai_score, x.ai_level, x.ai_signals,
              x.similarity, x.similar_to, x.marks, x.feedback, x.status, u.name as student, sp.roll_no, a.title, a.max_marks, a.section_id,
              r.name as reviewer, x.returned_at, o.content as other_content, ou.name as other_name, x.submitted_by <> x.student_id as by_teacher
       from submissions x join assignments a on a.id = x.assignment_id join users u on u.id = x.student_id
       join student_profiles sp on sp.user_id = x.student_id left join users r on r.id = x.reviewed_by
       left join submissions o on o.id = x.similar_to left join users ou on ou.id = o.student_id
       where x.id = $1 and x.assignment_id = $2`, [sid, id]);
    return s && (await visibleSectionIds(u, tx)).includes(s.section_id) ? s : null;
  });
  if (!s) notFound();
  const max = Number(s.max_marks);
  return (
    <>
      <PageHeader title={`${s.student} · Roll ${s.roll_no}`} subtitle={`${s.title} · handed in ${fmtDate(s.submitted_at)}${s.late ? " (late)" : ""}${s.source === "scan" ? ` · scanned${s.by_teacher ? " by teacher" : ""}${s.filename ? ` from ${s.filename}` : ""}` : " · typed"}`}
        actions={<Link href={`/app/assignments/${id}`} className="btn-ghost">← Class</Link>} />
      <div className="grid gap-4 xl:grid-cols-5">
        <Card title={s.source === "scan" ? "Answer (read from the scan)" : "Answer"} className="xl:col-span-3">
          <div className="whitespace-pre-wrap text-[15px] leading-relaxed">{s.content}</div>
          {s.other_content && Number(s.similarity) >= 0.25 && (
            <details className="mt-5 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
              <summary className="cursor-pointer text-sm font-medium">Compare with {s.other_name}&apos;s answer ({Math.round(Number(s.similarity) * 100)}% overlap)</summary>
              <div className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{s.other_content}</div>
            </details>
          )}
        </Card>
        <div className="grid content-start gap-4 xl:col-span-2">
          <Card title={<span className="flex items-center gap-2">Integrity check <AiBadge level={s.ai_level} score={s.ai_score} /> <CopyBadge similarity={s.similarity} name={s.other_name} /></span>}>
            <div className="text-sm">
              <div className="font-medium">{s.ai_level === "high" ? "This reads like AI-generated text." : s.ai_level === "medium" ? "Some features of AI-generated text." : s.ai_level === "low" ? "Reads like the student's own writing." : "Too short to judge."}</div>
              {s.ai_signals.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">{s.ai_signals.map((x, i) => <li key={i}>{x}</li>)}</ul>}
              <div className="mt-3 font-medium">{Number(s.similarity) >= 0.5 ? `Large overlap with ${s.other_name ?? "a classmate"}.` : Number(s.similarity) >= 0.25 ? `Some overlap with ${s.other_name ?? "a classmate"}.` : "No significant overlap with classmates."}</div>
              <p className="mt-3 text-xs text-slate-500">These are signals, not proof. Ask the student to explain their answer in their own words before deciding anything.</p>
            </div>
          </Card>
          <Card title={s.status === "returned" ? <span className="flex items-center gap-2">Returned <Badge tone="green">{Number(s.marks)}/{max}</Badge></span> : "Mark & return"}>
            {s.auto_marks != null && (
              <div className="mb-3 rounded-lg bg-brand-50 p-3 text-sm">
                <div className="font-medium">Automatic mark: {Number(s.auto_marks)}/{max}</div>
                {s.auto_feedback && <div className="mt-1 text-slate-700"><Markdown text={s.auto_feedback} /></div>}
              </div>
            )}
            {s.status === "returned" && <p className="mb-2 text-xs text-slate-500">Returned {fmtDate(s.returned_at)}{s.reviewer ? ` by ${s.reviewer}` : ""}. You can change it.</p>}
            <ActionForm action={returnSubmission.bind(null, s.id)} className="grid gap-2">
              <div className="flex items-center gap-2"><input name="marks" type="number" step="0.5" min={0} max={max} required defaultValue={Number(s.marks ?? s.auto_marks ?? 0)} className="input !w-28" /><span className="text-sm text-slate-600">/ {max}</span></div>
              <textarea name="feedback" rows={5} className="input" defaultValue={s.feedback ?? s.auto_feedback ?? ""} />
              <Submit pending="Returning…">{s.status === "returned" ? "Update" : "Return to student"}</Submit>
            </ActionForm>
          </Card>
        </div>
      </div>
    </>
  );
}
